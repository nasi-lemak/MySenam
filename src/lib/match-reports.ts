import crypto from "crypto";
import { getDb } from "./db";
import { flipScore, scoreRefusal } from "./brackets";
import { sentences } from "./outbox";
import { tellVenueStaffEach } from "./owner-alerts";
import { recordResult, tellEntry, tournamentById, tournamentDetail, type Result, type ResultInput, type TournamentDetail } from "./tournaments";
import { venueHours } from "./store";
import { addDays, isValidDateString, localDateOf, todayISO } from "./time";

/**
 * Results entered by the people on court, not only the venue's staff.
 *
 * **Players.** A tournament whose results are by the players (`results_by`)
 * lets either side of a match report it from the tournament's page; the other
 * side confirms it, and only then is it a result, through the same
 * `recordResult` staff use — the same score checks, the same progression and
 * corrections. A side that disagrees disputes it with a note, and the venue's
 * staff are told and enter the result themselves, which settles the report.
 * A result staff or an official enter at any time settles a report waiting
 * on the match.
 *
 * **Officials.** A referee or table official is given a link of their own,
 * for one tournament, made by staff and withdrawn by them. Whoever holds it
 * enters results as staff would, and each one is recorded with the
 * official's name (on the match and in the activity log). Only the SHA-256
 * of the link's secret is kept. For a climbing (counted performance) event the
 * link enters the counts of the event's open rounds and asks for corrections
 * to finished ones (lib/official-performances.ts), and after the event has
 * finished keeps working for `OFFICIAL_AFTER_FINISH_DAYS` days for one thing:
 * seeing the results and asking for a correction (`officialByToken`).
 */

/**
 * How many days after a climbing (counted performance) event finishes its official's link keeps working, for viewing the results and
 * for correction requests only (docs/features/tournaments.md#officials-and-counted-results). An install constant, not a setting. The
 * day it finished is the day of the last save to the event's rounds, in the venue's time (the event keeps no finish stamp: a correction
 * a manager applies is a save, and starts the days again).
 */
export const OFFICIAL_AFTER_FINISH_DAYS = 7;

export interface MatchReport {
  id: number;
  matchId: number;
  /** The side that reported it. */
  entryId: number;
  /** Null for a draw. */
  winner: number | null;
  score: string | null;
  walkover: boolean;
  status: "pending" | "confirmed" | "disputed" | "superseded";
  disputeNote: string | null;
  /** When it was reported (the evidence staff keep: who reported it is `entryId`, and when is this). */
  createdAt: string;
  /** When the silent side was reminded before it stood, if it was (a walkover only). */
  remindedAt: string | null;
  /** It stands because the other side said nothing for `REPORT_STANDS_HOURS`: not because they agreed. */
  stoodBySilence: boolean;
  /** When it stood or was answered. */
  answeredAt: string | null;
}

interface ReportRow {
  id: number;
  tournament_id: number;
  match_id: number;
  entry_id: number;
  winner: number | null;
  score: string | null;
  walkover: number;
  status: MatchReport["status"];
  dispute_note: string | null;
  created_at: string;
  reminded_at?: string | null;
  stood_by_silence?: boolean | null;
  answered_at?: string | null;
}

const toReport = (r: ReportRow): MatchReport => ({
  id: r.id,
  matchId: r.match_id,
  entryId: r.entry_id,
  winner: r.winner,
  score: r.score,
  walkover: r.walkover === 1,
  status: r.status,
  disputeNote: r.dispute_note,
  createdAt: r.created_at,
  remindedAt: r.reminded_at ?? null,
  stoodBySilence: r.stood_by_silence === true,
  answeredAt: r.answered_at ?? null,
});

/** Reports still waiting (pending) or disputed, for a tournament: for its staff, and for the players in them. */
export async function openReports(tournamentId: number): Promise<MatchReport[]> {
  const rows = (await getDb()
    .prepare("SELECT * FROM tournament_reports WHERE tournament_id = ? AND status IN ('pending', 'disputed') ORDER BY id")
    .all(tournamentId)) as ReportRow[];
  return rows.map(toReport);
}

/** `openReports` of these matches, of any number of tournaments, in one query (*Your matches*, lib/my-matches.ts). */
export async function openReportsOf(matchIds: number[]): Promise<MatchReport[]> {
  if (matchIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(`SELECT * FROM tournament_reports WHERE match_id IN (${matchIds.map(() => "?").join(",")}) AND status IN ('pending', 'disputed') ORDER BY id`)
    .all(...matchIds)) as ReportRow[];
  return rows.map(toReport);
}

/** The results that stood because the other side said nothing, newest first: who reported each and when stay in the record for staff (ADR 0059). */
export async function standingBySilence(tournamentId: number, limit = 20): Promise<MatchReport[]> {
  const rows = (await getDb()
    .prepare("SELECT * FROM tournament_reports WHERE tournament_id = ? AND stood_by_silence = true ORDER BY id DESC LIMIT ?")
    .all(tournamentId, limit)) as ReportRow[];
  return rows.map(toReport);
}

interface MatchSides {
  id: number;
  tournament_id: number;
  stage: string;
  status: string;
  entry_a: number | null;
  entry_b: number | null;
  /** The match's day, in the venue's time; null while it has none. */
  date: string | null;
  user_a: number | null;
  user_b: number | null;
  /** The accounts of each side's partner who accepted with their own (lib/entry-partners.ts). */
  partners_a: number[];
  partners_b: number[];
}

async function matchSides(matchId: number): Promise<MatchSides | undefined> {
  const m = (await getDb()
    .prepare(
      `SELECT m.id, m.tournament_id, m.stage, m.status, m.entry_a, m.entry_b, m.date,
              (SELECT e.user_id FROM tournament_entries e WHERE e.id = m.entry_a) AS user_a,
              (SELECT e.user_id FROM tournament_entries e WHERE e.id = m.entry_b) AS user_b
         FROM tournament_matches m WHERE m.id = ?`
    )
    .get(matchId)) as Omit<MatchSides, "partners_a" | "partners_b"> | undefined;
  if (!m) return undefined;
  const { partnerAccounts } = await import("./entry-partners");
  const partners = async (entry: number | null) => (entry === null ? [] : (await partnerAccounts(entry)).map((p) => p.userId));
  return { ...m, partners_a: await partners(m.entry_a), partners_b: await partners(m.entry_b) };
}

/**
 * The side this account plays in the match, or acts for (a participant it
 * entered, or the child it accepted a partner's place for), or null. An
 * account on both sides (a guardian whose two children meet) reports for
 * neither: staff enter that result.
 */
function sideOf(m: MatchSides, userId: number): number | null {
  const onA = m.user_a === userId || m.partners_a.includes(userId);
  const onB = m.user_b === userId || m.partners_b.includes(userId);
  if (onA && onB) return null;
  if (onA) return m.entry_a;
  if (onB) return m.entry_b;
  return null;
}

/** A player's report the other side says nothing about stands after this long: a tournament keeps moving. */
export const REPORT_STANDS_HOURS = 24;

/** A walkover a player reported is reminded to the silent side once, this long after it was reported, before it stands (half the time; ADR 0059). */
export const REPORT_REMIND_HOURS = REPORT_STANDS_HOURS / 2;

/**
 * Whether a match's day is still to come at the venue: a result for it cannot have been played, so a player does not
 * report one before it (a match brought forward is moved by a manager, which gives it today). A match with no day yet
 * is not refused by this. Staff, and an official, who enters results as staff would, enter one on any day.
 */
async function notYetPlayed(venueId: number, date: string | null): Promise<boolean> {
  return date !== null && date > todayISO((await venueHours(venueId)).zone);
}

/**
 * A player reports their match: who won, and the score (or a walkover), their
 * own points first — kept, as every score is, with the first-named side's
 * first. Only on or after the match's day, in the venue's time (`TN_REPORT_NOT_YET`): a result reported before it
 * is played, confirmed or left to stand, would settle the match on one side's word. It waits for the other side.
 * Reporting again replaces the side's own pending report; a report the other side made is confirmed or disputed instead.
 */
export async function reportResult(userId: number, matchId: number, input: { winner: number | null; score?: string; walkover?: boolean }): Promise<Result<MatchReport>> {
  const db = getDb();
  const m = await matchSides(matchId);
  if (!m) return { ok: false, error: "Match not found." };
  const t = (await tournamentById(m.tournament_id))!;
  if (t.resultsBy !== "players") return { ok: false, error: "The venue enters this tournament's results." };
  if (t.status !== "drawn") return { ok: false, error: "Results are not being taken." };
  const mine = sideOf(m, userId);
  if (mine === null) return { ok: false, error: "That is not your match." };
  if (m.status !== "scheduled" || m.entry_a === null || m.entry_b === null) return { ok: false, error: "That match is not waiting for a result." };
  if (await notYetPlayed(t.venueId, m.date))
    return { ok: false, error: `This match is played on ${m.date}: report its result on or after that day.`, code: "TN_REPORT_NOT_YET", vars: { date: m.date! } };
  const draw = input.winner === null;
  if (draw && !(t.rules.scoring.kind === "tally" && t.rules.scoring.draws && m.stage === "group" && !input.walkover))
    return { ok: false, error: "This match needs a winner." };
  if (!draw && input.winner !== m.entry_a && input.winner !== m.entry_b) return { ok: false, error: "The winner has to be one of the two." };
  const typed = input.score?.trim() || null;
  const score = typed && mine === m.entry_b ? flipScore(typed) : typed;
  if (!input.walkover) {
    if (!score) return { ok: false, error: "Give the score, or report a walkover." };
    const refusal = scoreRefusal(score, draw ? null : input.winner === m.entry_a, t.rules.scoring, { drawAllowed: draw });
    if (refusal) return { ok: false, error: refusal };
  }
  const open = (await db.prepare("SELECT * FROM tournament_reports WHERE match_id = ? AND status IN ('pending', 'disputed')").get(matchId)) as ReportRow | undefined;
  if (open?.status === "disputed") return { ok: false, error: "This result is disputed: the venue will enter it." };
  if (open && open.entry_id !== mine) return { ok: false, error: "The other side has reported it: confirm it, or say it is wrong." };
  if (open) await db.prepare("UPDATE tournament_reports SET status = 'superseded', answered_at = datetime('now') WHERE id = ?").run(open.id);
  const row = (await db
    .prepare(
      `INSERT INTO tournament_reports (tournament_id, match_id, entry_id, user_id, winner, score, walkover)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`
    )
    .get(m.tournament_id, matchId, mine, userId, input.winner, input.walkover ? null : score, input.walkover ? 1 : 0)) as ReportRow;
  // The other side is asked, and told that silence lets it stand.
  const theirs = mine === m.entry_a ? m.entry_b : m.entry_a;
  if (theirs !== null)
    await tellEntry(
      theirs,
      t,
      (tr) => tr("mail.report.s", { t: t.name }),
      (tr) =>
        sentences(
          tr,
          input.walkover || !score ? tr("mail.report.walkover", { t: t.name }) : tr("mail.report.score", { t: t.name, score }),
          tr("mail.report.ask", { hours: REPORT_STANDS_HOURS })
        ),
      undefined,
      matchId
    );
  return { ok: true, value: toReport(row) };
}

/**
 * Reports nobody answered in REPORT_STANDS_HOURS stand, recorded through the
 * same checks as any result. One that can no longer be recorded (the match
 * moved on meanwhile) goes to the venue's staff as disputed, never dropped.
 */
export async function standUnansweredReports(): Promise<number> {
  const db = getDb();
  await remindSilentSide();
  const due = (await db
    .prepare(
      `SELECT r.* FROM tournament_reports r JOIN tournaments t ON t.id = r.tournament_id
        WHERE r.status = 'pending' AND t.status = 'drawn' AND r.created_at < datetime('now', '-${REPORT_STANDS_HOURS} hours') ORDER BY r.id`
    )
    .all()) as ReportRow[];
  let stood = 0;
  for (const open of due) {
    // Claimed first, so two servers stand it once.
    const claimed = await db
      .prepare("UPDATE tournament_reports SET status = 'confirmed', answered_at = datetime('now'), stood_by_silence = true WHERE id = ? AND status = 'pending'")
      .run(open.id);
    if (claimed.changes !== 1) continue;
    const done = await recordResult(open.match_id, { winner: open.winner, score: open.score ?? undefined, walkover: open.walkover === 1 });
    if (!done.ok) {
      await db
        .prepare("UPDATE tournament_reports SET status = 'disputed', dispute_note = ? WHERE id = ?")
        .run(`Unanswered, and could not be recorded: ${done.error}`.slice(0, 500), open.id);
      const t = await tournamentById(open.tournament_id);
      if (t)
        await tellVenueStaffEach(t.venueId, (s) => ({
          subject: s("r9d.report.unrecorded.s", { t: t.name }),
          body: s("r9d.report.unrecorded.b", { t: t.name, error: s.err(done), place: s("sh.tab.tournaments") }),
        }));
      continue;
    }
    await db.prepare("UPDATE tournament_matches SET result_by = 'players' WHERE id = ?").run(open.match_id);
    stood++;
  }
  return stood;
}

/**
 * A walkover a player reported, which will stand in `REPORT_STANDS_HOURS - REPORT_REMIND_HOURS` hours of the other side's silence, is told to that side again, once,
 * before it stands (they were told when it was reported): out of a match, and with progression, on one side's word is the gravest thing silence can do, so the silent
 * side is asked twice, and the second is in good time to answer (ADR 0059). Claimed first (`reminded_at`), so a repeat or a second server tells nobody twice.
 */
async function remindSilentSide(): Promise<number> {
  const db = getDb();
  const due = (await db
    .prepare(
      `SELECT r.* FROM tournament_reports r JOIN tournaments t ON t.id = r.tournament_id
        WHERE r.status = 'pending' AND r.walkover = 1 AND r.reminded_at IS NULL AND t.status = 'drawn'
          AND r.created_at < datetime('now', '-${REPORT_REMIND_HOURS} hours') AND r.created_at >= datetime('now', '-${REPORT_STANDS_HOURS} hours') ORDER BY r.id`
    )
    .all()) as ReportRow[];
  let told = 0;
  for (const r of due) {
    const claimed = await db.prepare("UPDATE tournament_reports SET reminded_at = datetime('now') WHERE id = ? AND status = 'pending' AND reminded_at IS NULL").run(r.id);
    if (claimed.changes !== 1) continue;
    const m = await matchSides(r.match_id);
    const t = await tournamentById(r.tournament_id);
    if (!m || !t) continue;
    const theirs = r.entry_id === m.entry_a ? m.entry_b : m.entry_a;
    if (theirs === null) continue;
    await tellEntry(
      theirs,
      t,
      (tr) => tr("fx10.report.remind.s", { t: t.name }),
      (tr) => tr("fx10.report.remind.b", { t: t.name, hours: REPORT_STANDS_HOURS - REPORT_REMIND_HOURS }),
      `report-remind:${r.id}`,
      r.match_id
    );
    told++;
  }
  return told;
}

/**
 * The other side answers a report: confirmed, it is recorded as the result
 * (refused as staff's would be, and then left for staff); disputed, with a
 * note, the venue's staff are told and enter it themselves.
 */
export async function answerReport(
  userId: number,
  matchId: number,
  answer: { confirm: true } | { dispute: string }
): Promise<Result<TournamentDetail | MatchReport>> {
  const db = getDb();
  const m = await matchSides(matchId);
  if (!m) return { ok: false, error: "Match not found." };
  const mine = sideOf(m, userId);
  if (mine === null) return { ok: false, error: "That is not your match." };
  const open = (await db.prepare("SELECT * FROM tournament_reports WHERE match_id = ? AND status = 'pending'").get(matchId)) as ReportRow | undefined;
  if (!open) return { ok: false, error: "There is no result waiting for you on that match." };
  if (open.entry_id === mine) return { ok: false, error: "You reported it: the other side confirms it." };
  if ("dispute" in answer) {
    const note = answer.dispute.trim().slice(0, 500);
    if (note.length < 3) return { ok: false, error: "Say what is wrong with it." };
    const row = (await db
      .prepare("UPDATE tournament_reports SET status = 'disputed', dispute_note = ?, answered_at = datetime('now') WHERE id = ? AND status = 'pending' RETURNING *")
      .get(note, open.id)) as ReportRow | undefined;
    if (!row) return { ok: false, error: "That has been answered already." };
    const t = (await tournamentById(m.tournament_id))!;
    await tellVenueStaffEach(t.venueId, (s) => ({
      subject: s("r9d.report.disputed.s", { t: t.name }),
      body: s("r9d.report.disputed.b", { t: t.name, note, place: s("sh.tab.tournaments") }),
    }));
    return { ok: true, value: toReport(row) };
  }
  const input: ResultInput = { winner: open.winner, score: open.score ?? undefined, walkover: open.walkover === 1 };
  const done = await recordResult(matchId, input);
  if (!done.ok) return done;
  await db.prepare("UPDATE tournament_reports SET status = 'confirmed', answered_at = datetime('now') WHERE id = ?").run(open.id);
  await db.prepare("UPDATE tournament_matches SET result_by = 'players' WHERE id = ?").run(matchId);
  return { ok: true, value: (await tournamentDetail(m.tournament_id))! };
}

/** Mark who entered a result staff or an official recorded. */
export async function noteResultBy(matchId: number, by: string): Promise<void> {
  await getDb().prepare("UPDATE tournament_matches SET result_by = ? WHERE id = ?").run(by.slice(0, 80), matchId);
}

// ------------------------------------------------------------ officials

export interface Official {
  id: number;
  name: string;
  createdAt: string;
  revokedAt: string | null;
  /** The last day the link works, in the venue's time. */
  expiresOn: string | null;
}

const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/**
 * A link for an official to enter one tournament's results: 192 random bits,
 * of which only the SHA-256 is kept, so the link is shown once. It works
 * until the tournament's last day unless an earlier one is given, and stops
 * at once when withdrawn. An official has no account: the link is the whole
 * of their access, limited to entering results of this tournament's matches
 * still to be decided.
 */
export async function addOfficial(
  tournamentId: number,
  name: string,
  adminId: number | null,
  expiresOn?: string | null
): Promise<Result<{ official: Official; token: string }>> {
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 60) return { ok: false, error: "Give the official's name." };
  const t = await tournamentById(tournamentId);
  if (!t || t.status === "cancelled" || t.status === "finished") return { ok: false, error: "That tournament is not running." };
  // A climbing (counted) event's official enters its counts from their page (lib/official-performances.ts); a marks event's are staff's.
  if (t.format === "performance" && !t.rules.performance?.counted) return { ok: false, error: "A performance event's marks are entered by staff." };
  const until = expiresOn || t.endsOn;
  if (!isValidDateString(until) || until > t.endsOn || until < todayISO((await venueHours(t.venueId)).zone))
    return { ok: false, error: `The link can work until ${t.endsOn}, the last day, at the latest.` };
  const token = crypto.randomBytes(24).toString("base64url");
  const row = (await getDb()
    .prepare(
      "INSERT INTO tournament_officials (tournament_id, name, token_hash, created_by, expires_on) VALUES (?, ?, ?, ?, ?) RETURNING id, name, created_at, revoked_at, expires_on"
    )
    .get(tournamentId, clean, hash(token), adminId, until)) as { id: number; name: string; created_at: string; revoked_at: string | null; expires_on: string | null };
  return { ok: true, value: { official: { id: row.id, name: row.name, createdAt: row.created_at, revokedAt: row.revoked_at, expiresOn: row.expires_on }, token } };
}

export async function listOfficials(tournamentId: number): Promise<Official[]> {
  const rows = (await getDb()
    .prepare("SELECT id, name, created_at, revoked_at, expires_on FROM tournament_officials WHERE tournament_id = ? ORDER BY id")
    .all(tournamentId)) as { id: number; name: string; created_at: string; revoked_at: string | null; expires_on: string | null }[];
  return rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, revokedAt: r.revoked_at, expiresOn: r.expires_on }));
}

/** The link stops working at once. */
export async function revokeOfficial(tournamentId: number, officialId: number): Promise<boolean> {
  const done = await getDb()
    .prepare("UPDATE tournament_officials SET revoked_at = datetime('now') WHERE id = ? AND tournament_id = ? AND revoked_at IS NULL")
    .run(officialId, tournamentId);
  return done.changes > 0;
}

/** Whose link this is: `phase` "running" while the tournament runs, "finished" in the days after a climbing event has finished. */
export interface OfficialLink {
  official: Official;
  tournamentId: number;
  venueId: number;
  phase: "running" | "finished";
  /** For a finished event, the last day the link works (a correction request and the results only); else null. */
  until: string | null;
}

/**
 * Whose link this is, while it works and the tournament runs. With `afterFinish`, also the link of a climbing (counted performance)
 * event that has finished, for `OFFICIAL_AFTER_FINISH_DAYS` more days (`phase: "finished"`, `until`): only the callers that offer
 * what a finished event's link may do (see its results, ask for a correction) pass it; every other caller gets no link once the event
 * has finished, as before. A cancelled event and a withdrawn link end it at once, and a link that had run out before the event
 * finished does not come back.
 */
export async function officialByToken(token: string, opts: { afterFinish?: boolean } = {}): Promise<OfficialLink | null> {
  if (!token || token.length > 100) return null;
  const row = (await getDb()
    .prepare(
      `SELECT o.id, o.name, o.created_at, o.revoked_at, o.expires_on, o.tournament_id, t.venue_id, t.status FROM tournament_officials o JOIN tournaments t ON t.id = o.tournament_id
        WHERE o.token_hash = ? AND o.revoked_at IS NULL AND t.status IN ('open', 'closed', 'drawn'${opts.afterFinish ? ", 'finished'" : ""})`
    )
    .get(hash(token))) as { id: number; name: string; created_at: string; revoked_at: null; expires_on: string | null; tournament_id: number; venue_id: number; status: string } | undefined;
  if (!row) return null;
  const zone = (await venueHours(row.venue_id)).zone;
  const today = todayISO(zone);
  const official: Official = { id: row.id, name: row.name, createdAt: row.created_at, revokedAt: null, expiresOn: row.expires_on };
  if (row.status !== "finished") {
    // Past its last day, in the venue's time: it no longer works.
    if (row.expires_on && today > row.expires_on) return null;
    return { official, tournamentId: row.tournament_id, venueId: row.venue_id, phase: "running", until: null };
  }
  // A finished event: only a climbing (counted) event's link carries on, and only for the days given.
  const t = await tournamentById(row.tournament_id);
  if (!t || t.format !== "performance" || !t.rules.performance?.counted) return null;
  const last = (await getDb().prepare("SELECT MAX(updated_at) AS at FROM tournament_matches WHERE tournament_id = ?").get(row.tournament_id)) as { at: string | null };
  const finishedOn = last.at ? localDateOf(last.at, zone) : t.endsOn;
  if (row.expires_on && row.expires_on < finishedOn) return null;
  const until = addDays(finishedOn, OFFICIAL_AFTER_FINISH_DAYS);
  if (today > until) return null;
  return { official, tournamentId: row.tournament_id, venueId: row.venue_id, phase: "finished", until };
}

/** An official enters a result: as staff would, recorded with their name and in the activity log. */
export async function officialResult(token: string, matchId: number, input: ResultInput): Promise<Result<TournamentDetail>> {
  const who = await officialByToken(token);
  if (!who) return { ok: false, error: "This link no longer works." };
  const db = getDb();
  // A climbing event's link enters counts for its rounds, never a match result (lib/official-performances.ts).
  if ((await tournamentById(who.tournamentId))?.format === "performance") return { ok: false, error: "This link is for a climbing event's counts only.", code: "OFC_PERF_ONLY" };
  const m = (await db.prepare("SELECT tournament_id, status FROM tournament_matches WHERE id = ?").get(matchId)) as { tournament_id: number; status: string } | undefined;
  if (!m || m.tournament_id !== who.tournamentId) return { ok: false, error: "That match is not in this tournament." };
  // A result already in is corrected by the organiser, who sees what a correction changes.
  if (m.status !== "scheduled") return { ok: false, error: "That match has its result: ask the organiser to correct it." };
  // An official records results; taking a player out of the event stays with staff.
  const done = await recordResult(matchId, { ...input, outOfEvent: false });
  if (!done.ok) return done;
  await noteResultBy(matchId, `official: ${who.official.name}`);
  await db
    .prepare("INSERT INTO staff_actions (admin_id, admin_name, venue_id, action, detail) VALUES (NULL, ?, ?, 'tournament.result', ?)")
    .run(`Official: ${who.official.name}`, who.venueId, `${done.value.name}: match ${matchId}, ${input.walkover ? "walkover" : (input.score ?? "")}`.slice(0, 500));
  return { ok: true, value: (await tournamentDetail(who.tournamentId))! };
}
