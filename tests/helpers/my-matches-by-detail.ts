import { getDb } from "../../src/lib/db";
import { myEntries, myLeagueTeams, myPlaces as mySidePlaces, openChallengesOf, openFixturesOf, tournamentMatchesOf } from "../../src/lib/my-sides";
import { localDateOf, todayISO } from "../../src/lib/time";
import { venueHours } from "../../src/lib/store";

import type { MatchAction, MyMatch } from "../../src/lib/my-matches";

/**
 * *Your matches* as it was read before B145 was fixed: each competition with an open match of the account's through that
 * competition's own detail (`tournamentDetail` and `namedForThePublic`, `leagueDetail`, the ladder's `myPlaces` and
 * `partnerPlaces`, `teamLeagueDetail`), as the competition's pages read it. Kept for the tests only, as the reference the
 * batched reads of lib/my-matches.ts must give the same answer as (tests/my-matches-reads.test.ts): what the pages show
 * is the authority on who the other side is, how they are named and what waits on the match.
 */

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
  const { tournamentDetail } = await import("../../src/lib/tournaments");
  const { namedForThePublic } = await import("../../src/lib/public-names");
  const { openReports, REPORT_STANDS_HOURS } = await import("../../src/lib/match-reports");
  const mine = await myEntries(userId);
  // A match between two entries this account answers for is the venue's to settle, and is listed for neither.
  const open = (await tournamentMatchesOf([...mine.keys()])).filter((m) => (m.entryA !== null && mine.has(m.entryA)) !== (m.entryB !== null && mine.has(m.entryB)));
  const ids = new Set(open.map((m) => m.id));
  const out: MyMatch[] = [];
  for (const tournamentId of new Set(open.map((m) => m.tournamentId))) {
    const d = await tournamentDetail(tournamentId);
    if (!d || d.status !== "drawn") continue;
    const names = new Map((await namedForThePublic(d, { everybody: false })).entries.map((e) => [e.id, e.name]));
    const reports = d.resultsBy === "players" ? await openReports(d.id) : [];
    const zone = await zoneOf(d.venueId);
    const today = todayISO(zone);
    for (const m of d.matches) {
      if (!ids.has(m.id)) continue;
      const onA = m.a !== null && mine.has(m.a);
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
        forName: e.name,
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
  const { leagueDetail, CONFIRM_DAYS } = await import("../../src/lib/leagues");
  // Its places, and a pair's place it is the partner on: listed as partner, and the child's place of somebody else never by the child's name.
  const mine = await mySidePlaces(userId, "league");
  const out: MyMatch[] = [];
  for (const leagueId of new Set([...mine.values()].map((p) => p.eventId))) {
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
        forName: p.name,
        asPartner: p.asPartner,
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
  const { ladderById, myPlaces, partnerPlaces, CONFIRM_DAYS } = await import("../../src/lib/ladders");
  // The open challenges of its places: only their ladders are read, for what waits on each.
  const open = await openChallengesOf([...(await mySidePlaces(userId, "ladder")).keys()]);
  const ids = new Set(open.map((c) => c.id));
  const out: MyMatch[] = [];
  for (const ladder_id of new Set(open.map((c) => c.ladderId))) {
    const ladder = await ladderById(ladder_id);
    if (!ladder) continue;
    const zone = await zoneOf(ladder.venueId);
    // Its own places and those it acts for, then a pair's place it is the partner on (which answers no challenge, only results).
    for (const place of [...(await myPlaces(userId, ladder_id)), ...(await partnerPlaces(userId, ladder_id))])
      for (const c of place.open.filter((x) => ids.has(x.id))) {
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
  const { teamLeagueDetail, CONFIRM_DAYS } = await import("../../src/lib/team-leagues");
  // On a team themself, or only through a child they put on it (then the child's name, to them).
  const forOf = new Map<number, string | null>();
  for (const [id, team] of await myLeagueTeams(userId))
    forOf.set(id, team.people.some((p) => p.participantId === null) ? null : team.people.map((p) => p.name ?? "").join(", ") || null);
  // A fixture between two of its teams is listed for neither.
  const open = (await openFixturesOf([...forOf.keys()])).filter((f) => forOf.has(f.home) !== forOf.has(f.away));
  const ids = new Set(open.map((f) => f.id));
  const out: MyMatch[] = [];
  for (const leagueId of new Set(open.map((f) => f.leagueId))) {
    const d = await teamLeagueDetail(leagueId, { viewerId: userId });
    if (!d) continue;
    const zone = await zoneOf(d.venueId);
    const today = todayISO(zone);
    const captained = new Set((d.mine ?? []).filter((m) => m.captain).map((m) => m.leagueTeamId));
    for (const f of d.fixtures) {
      if (!ids.has(f.id)) continue;
      const home = forOf.has(f.home.id);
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
export async function myMatchesByDetail(userId: number): Promise<MyMatch[]> {
  const all = [...(await tournamentMatches(userId)), ...(await leagueMatches(userId)), ...(await ladderChallenges(userId)), ...(await teamFixtures(userId))];
  return all.sort((a, b) => sortDay(a).localeCompare(sortDay(b)) || (a.startMin ?? 24 * 60) - (b.startMin ?? 24 * 60) || a.key.localeCompare(b.key));
}
