import { getDb } from "./db";
import { ACTS_FOR, TEAM_MEMBER_FOR, teamMemberArgs } from "./participants";
import { localDateOf, todayISO } from "./time";
import { venueHours } from "./store";

/**
 * "Your matches" (docs/features/tournaments.md#your-matches): in one list, soonest first, every match this account
 * plays or answers for that is still to be played or settled, each with what is waiting on it and a link to it:
 *
 * - a tournament's scheduled matches, of its own entry, an entry it made for somebody it still acts for, and a pair's
 *   entry it is the partner on (lib/entry-partners.ts);
 * - a box league's unplayed and reported matches in the season being played, of its own place, those it holds for
 *   people it acts for, and a pair's place it is the partner on (lib/place-partners.ts);
 * - a ladder's open challenges, of the same places, and of a team it captains on a ladder of teams;
 * - a team league's fixtures not yet settled, of the teams it is on or has put a child on.
 *
 * Read from each competition's own functions, as its pages read them: the other side is named as the public sees them
 * (lib/public-names.ts); the person the account acts for is named to it alone (`forName`). Nothing here changes anything.
 */

export type MatchKind = "tournament" | "league" | "ladder" | "team_league";

/** What a match is waiting on, for this account. `by`: a date (YYYY-MM-DD) or an instant (ISO) it is due by, where there is one. */
export type MatchAction =
  | { kind: "confirm"; by: string | null }
  | { kind: "waiting" }
  | { kind: "report" }
  | { kind: "respond"; by: string | null }
  | { kind: "arrange"; by: string | null }
  | { kind: "disputed" }
  | { kind: "play" };

export interface MyMatch {
  /** Unique in the list, and the calendar entry's id: "tournament-12". */
  key: string;
  kind: MatchKind;
  event: string;
  venueName: string;
  /** The venue's time zone, which the times are in. */
  timeZone: string;
  /** The person this account acts for who plays it (their name, to this account only), or null for its own. */
  forName: string | null;
  /** On a pair's entry held by somebody else, as the partner who accepted. */
  asPartner: boolean;
  /** The other side, as the public sees them; null while not known. */
  opponent: string | null;
  date: string | null;
  startMin: number | null;
  minutes: number | null;
  court: string | null;
  action: MatchAction;
  /** The page it is answered on, at the match. */
  link: string;
}

const zones = new Map<number, string>();
async function zoneOf(venueId: number): Promise<string> {
  if (!zones.has(venueId)) zones.set(venueId, (await venueHours(venueId)).zone);
  return zones.get(venueId)!;
}

/** The venue's day on which a result reported at `at` (a stored UTC instant) stands, the other side saying nothing: `days` whole days after it. */
const standsOn = (at: string, days: number, zone: string) => localDateOf(plusHours(at, days * 24), zone);

/** The day a reported result stands by (a row's `reported_at`; see `standsOn`). */
async function reportedPlus(sql: string, id: number, days: number, zone: string): Promise<string | null> {
  const row = (await getDb().prepare(sql).get(id)) as { reported_at: string | null } | undefined;
  return row?.reported_at ? standsOn(row.reported_at, days, zone) : null;
}

/** An instant stored as "YYYY-MM-DD HH:MM:SS" (UTC), plus hours, as ISO. */
const plusHours = (at: string, hours: number) => new Date(Date.parse(`${at.replace(" ", "T").slice(0, 19)}Z`) + hours * 3_600_000).toISOString();

async function tournamentMatches(userId: number): Promise<MyMatch[]> {
  const db = getDb();
  const { tournamentDetail } = await import("./tournaments");
  const { namedForThePublic } = await import("./public-names");
  const { openReports, REPORT_STANDS_HOURS } = await import("./match-reports");
  const { partneredEntries } = await import("./entry-partners");
  const held = (await db
    .prepare(
      `SELECT e.id, e.tournament_id, e.participant_id, p.display_name FROM tournament_entries e
         JOIN tournaments t ON t.id = e.tournament_id LEFT JOIN participants p ON p.id = e.participant_id
        WHERE t.status = 'drawn' AND e.status <> 'withdrawn' AND e.user_id = ? AND (e.participant_id IS NULL OR ${ACTS_FOR("p")})`
    )
    .all(userId, userId, userId)) as { id: number; tournament_id: number; participant_id: number | null; display_name: string | null }[];
  const mine = new Map(held.map((e) => [e.id, { tournamentId: e.tournament_id, forName: e.participant_id !== null ? e.display_name : null, asPartner: false }]));
  for (const p of await partneredEntries(userId))
    if (!mine.has(p.entryId)) mine.set(p.entryId, { tournamentId: p.tournamentId, forName: p.childName, asPartner: true });
  const out: MyMatch[] = [];
  for (const tournamentId of new Set([...mine.values()].map((e) => e.tournamentId))) {
    const d = await tournamentDetail(tournamentId);
    if (!d || d.status !== "drawn") continue;
    const names = new Map((await namedForThePublic(d, { everybody: false })).entries.map((e) => [e.id, e.name]));
    const reports = d.resultsBy === "players" ? await openReports(d.id) : [];
    const zone = await zoneOf(d.venueId);
    const today = todayISO(zone);
    for (const m of d.matches) {
      if (m.status !== "scheduled" || (m.stage !== "group" && m.stage !== "knockout")) continue;
      const onA = m.a !== null && mine.has(m.a);
      const onB = m.b !== null && mine.has(m.b);
      // A match between two entries this account answers for is the venue's to settle, and is listed for neither.
      if (onA === onB) continue;
      const side = onA ? m.a! : m.b!;
      const other = onA ? m.b : m.a;
      const report = reports.find((r) => r.matchId === m.id);
      const action: MatchAction =
        d.resultsBy === "players" && other !== null
          ? report?.status === "disputed"
            ? { kind: "disputed" }
            : report && report.entryId === side
              ? { kind: "waiting" }
              : report
                ? { kind: "confirm", by: plusHours(report.createdAt, REPORT_STANDS_HOURS) }
                : m.date !== null && m.date <= today
                  ? { kind: "report" }
                  : { kind: "play" }
          : { kind: "play" };
      const e = mine.get(side)!;
      out.push({
        key: `tournament-${m.id}`,
        kind: "tournament",
        event: d.name,
        venueName: d.venueName,
        timeZone: zone,
        forName: e.forName,
        asPartner: e.asPartner,
        opponent: other === null ? null : (names.get(other) ?? null),
        date: m.date,
        startMin: m.minute,
        minutes: m.minutes,
        court: m.courtName,
        action,
        link: `/tournaments/${d.id}#match-${m.id}`,
      });
    }
  }
  return out;
}

async function leagueMatches(userId: number): Promise<MyMatch[]> {
  const db = getDb();
  const { leagueDetail, CONFIRM_DAYS } = await import("./leagues");
  const { partneredPlaces } = await import("./place-partners");
  const held = (await db
    .prepare(
      `SELECT lp.id, lp.league_id, lp.name, lp.participant_id FROM league_players lp LEFT JOIN participants p ON p.id = lp.participant_id
        WHERE lp.user_id = ? AND lp.status = 'active' AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})`
    )
    .all(userId, userId, userId)) as { id: number; league_id: number; name: string; participant_id: number | null; asPartner?: boolean }[];
  // A pair's place it is the partner on: listed as partner, and the child's place of somebody else never by the child's name.
  for (const p of await partneredPlaces(userId, "league"))
    if (!held.some((h) => h.id === p.playerId)) held.push({ id: p.playerId, league_id: p.eventId, name: "", participant_id: null, asPartner: true });
  const mine = new Map(held.map((p) => [p.id, p]));
  const out: MyMatch[] = [];
  for (const leagueId of new Set(held.map((p) => p.league_id))) {
    const d = await leagueDetail(leagueId);
    if (!d?.viewing || d.viewing.status !== "running") continue;
    const names = new Map(d.people.map((p) => [p.id, p.name]));
    const zone = await zoneOf(d.venueId);
    for (const m of d.matches) {
      if (m.status !== "unplayed" && m.status !== "reported" && m.status !== "disputed") continue;
      const onA = mine.has(m.a);
      const onB = mine.has(m.b);
      if (onA === onB) continue;
      const side = onA ? m.a : m.b;
      const action: MatchAction =
        m.status === "disputed"
          ? { kind: "disputed" }
          : m.status === "reported"
            ? m.reportedBy === side
              ? { kind: "waiting" }
              : { kind: "confirm", by: m.reportedAt ? standsOn(m.reportedAt, CONFIRM_DAYS, zone) : null }
            : { kind: "arrange", by: d.viewing.endsOn };
      const p = mine.get(side)!;
      out.push({
        key: `league-${m.id}`,
        kind: "league",
        event: d.name,
        venueName: d.venueName,
        timeZone: zone,
        forName: p.participant_id !== null ? p.name : null,
        asPartner: p.asPartner === true,
        opponent: names.get(onA ? m.b : m.a) ?? null,
        date: null,
        startMin: null,
        minutes: null,
        court: null,
        action,
        link: `/leagues/${d.id}#match-${m.id}`,
      });
    }
  }
  return out;
}

async function ladderChallenges(userId: number): Promise<MyMatch[]> {
  const db = getDb();
  const { ladderById, myPlaces, partnerPlaces, CONFIRM_DAYS } = await import("./ladders");
  const { partneredPlaces } = await import("./place-partners");
  const ids = (await db
    .prepare(
      `SELECT DISTINCT lp.ladder_id FROM ladder_players lp LEFT JOIN participants p ON p.id = lp.participant_id LEFT JOIN teams tm ON tm.id = lp.team_id
        WHERE lp.status = 'active'
          AND ((lp.user_id = ? AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})) OR (lp.team_id IS NOT NULL AND tm.captain_user_id = ? AND tm.status = 'active'))`
    )
    .all(userId, userId, userId, userId)) as { ladder_id: number }[];
  for (const p of await partneredPlaces(userId, "ladder")) if (!ids.some((i) => i.ladder_id === p.eventId)) ids.push({ ladder_id: p.eventId });
  const out: MyMatch[] = [];
  for (const { ladder_id } of ids) {
    const ladder = await ladderById(ladder_id);
    if (!ladder) continue;
    const zone = await zoneOf(ladder.venueId);
    // Its own places and those it acts for, then a pair's place it is the partner on (which answers no challenge, only results).
    for (const place of [...(await myPlaces(userId, ladder_id)), ...(await partnerPlaces(userId, ladder_id))])
      for (const c of place.open) {
        const iChallenged = c.challenger === place.playerId;
        const mine = iChallenged ? "challenger" : "challenged";
        const action: MatchAction =
          c.status === "disputed"
            ? { kind: "disputed" }
            : c.status === "reported"
              ? c.reportedBy === place.playerId
                ? { kind: "waiting" }
                : { kind: "confirm", by: await reportedPlus(`SELECT reported_at FROM ladder_challenges WHERE id = ?`, c.id, CONFIRM_DAYS, zone) }
              : c.status === "pending"
                ? c.awaiting === mine && !place.asPartner
                  ? { kind: "respond", by: c.respondBy }
                  : { kind: "waiting" }
                : { kind: "arrange", by: c.playBy };
        // When and where, as far as known: the booking attached, the court the venue holds, or the day and time agreed.
        const when = c.booking
          ? { date: c.booking.date, startMin: c.booking.startMin, minutes: c.booking.endMin - c.booking.startMin, court: c.booking.court as string | null }
          : c.hold
            ? { date: c.hold.date, startMin: c.hold.startMin, minutes: ladder.courtTime.matchMinutes, court: c.hold.court as string | null }
            : { date: c.agreedOn, startMin: c.agreedMin, minutes: c.agreedMin !== null ? ladder.courtTime.matchMinutes : null, court: null };
        out.push({
          key: `ladder-${c.id}`,
          kind: "ladder",
          event: ladder.name,
          venueName: ladder.venueName,
          timeZone: zone,
          forName: place.participantId !== null && !place.asPartner ? place.name : null,
          asPartner: place.asPartner === true,
          opponent: iChallenged ? c.challengedName : c.challengerName,
          ...when,
          action: action.kind === "arrange" && when.date ? { kind: "play" } : action,
          link: `/ladders/${ladder.id}#challenge-${c.id}`,
        });
      }
  }
  return out;
}

/** A league of teams' scheduled fixtures, of the teams the account is on or has put a child on whom it still acts for (S41). */
async function teamFixtures(userId: number): Promise<MyMatch[]> {
  const db = getDb();
  const { teamLeagueDetail, CONFIRM_DAYS } = await import("./team-leagues");
  const rows = (await db
    .prepare(
      `SELECT DISTINCT x.league_id, x.id AS league_team_id, m.user_id, p.display_name
         FROM team_league_teams x JOIN teams t ON t.id = x.team_id JOIN team_leagues l ON l.id = x.league_id
         JOIN team_members m ON m.team_id = t.id AND m.status = 'member' LEFT JOIN participants p ON p.id = m.participant_id
        WHERE x.status = 'entered' AND l.status = 'scheduled' AND ${TEAM_MEMBER_FOR("m")}`
    )
    .all(...teamMemberArgs(userId))) as { league_id: number; league_team_id: number; user_id: number | null; display_name: string | null }[];
  // On a team themself, or only through a child they put on it (then the child's name, to them).
  const forOf = new Map<number, string | null>();
  for (const r of rows) {
    const own = r.user_id === userId;
    const before = forOf.get(r.league_team_id);
    if (own || before === null) forOf.set(r.league_team_id, null);
    else forOf.set(r.league_team_id, before ? `${before}, ${r.display_name ?? ""}` : (r.display_name ?? null));
  }
  const out: MyMatch[] = [];
  for (const leagueId of new Set(rows.map((r) => r.league_id))) {
    const d = await teamLeagueDetail(leagueId, { viewerId: userId });
    if (!d) continue;
    const zone = await zoneOf(d.venueId);
    const today = todayISO(zone);
    const captained = new Set((d.mine ?? []).filter((m) => m.captain).map((m) => m.leagueTeamId));
    for (const f of d.fixtures) {
      if (f.status !== "scheduled" && f.status !== "reported" && f.status !== "disputed") continue;
      const home = forOf.has(f.home.id);
      const away = forOf.has(f.away.id);
      if (home === away) continue;
      const side = home ? f.home.id : f.away.id;
      const captain = captained.has(side);
      const action: MatchAction =
        f.status === "disputed"
          ? { kind: "disputed" }
          : f.status === "reported"
            ? f.reportedBy === side || !captain
              ? { kind: "waiting" }
              : { kind: "confirm", by: await reportedPlus("SELECT reported_at FROM team_fixtures WHERE id = ?", f.id, CONFIRM_DAYS, zone) }
            : captain && f.date <= today
              ? { kind: "report" }
              : { kind: "play" };
      out.push({
        key: `team_league-${f.id}`,
        kind: "team_league",
        event: d.name,
        venueName: d.venueName,
        timeZone: zone,
        forName: forOf.get(side) ?? null,
        asPartner: false,
        opponent: home ? f.away.name : f.home.name,
        date: f.date,
        startMin: f.startMin,
        minutes: f.minutes,
        court: f.courtName,
        action,
        link: `/team-leagues/${d.id}#fixture-${f.id}`,
      });
    }
  }
  return out;
}

/** The day a match is listed by: its own, else the day it is due by, else last. */
function sortDay(m: MyMatch): string {
  if (m.date) return m.date;
  const by = "by" in m.action ? m.action.by : null;
  return by ? by.slice(0, 10) : "9999-12-31";
}

/** Every match this account plays or answers for that is still to be played or settled, soonest first. */
export async function myMatches(userId: number): Promise<MyMatch[]> {
  const all = [...(await tournamentMatches(userId)), ...(await leagueMatches(userId)), ...(await ladderChallenges(userId)), ...(await teamFixtures(userId))];
  return all.sort((a, b) => sortDay(a).localeCompare(sortDay(b)) || (a.startMin ?? 24 * 60) - (b.startMin ?? 24 * 60) || a.key.localeCompare(b.key));
}
