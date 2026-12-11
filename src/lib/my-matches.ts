import { getDb } from "./db";
import { myEntries, myLeagueTeams, myPlaces as mySidePlaces, openChallengesOf, openFixturesOf, openLeagueMatchesOf, tournamentMatchesOf } from "./my-sides";
import { localDateOf, todayISO } from "./time";
import { venueZoneOf } from "./zones";

/**
 * "Your matches" (docs/features/tournaments.md#your-matches): in one list, soonest first, every match this account
 * plays or answers for that is still to be played or settled, each with what is waiting on it and a link to it:
 *
 * - a tournament's scheduled matches, of its own entry, an entry it made for somebody it still acts for, and a pair's
 *   entry it is the partner on (lib/entry-partners.ts);
 * - a box league's unplayed and reported matches in the season being played, of its own place, those it holds for
 *   people it acts for, and a pair's place it is the partner on (lib/place-partners.ts);
 * - a ladder's open challenges, of the same places, and of a team it captains on a ladder of teams;
 * - a team league's fixtures not yet settled, of the teams it is on or a child it acts for now is on.
 *
 * Which sides and which matches are the account's is lib/my-sides.ts's answer, the same the agenda takes. What the list
 * shows of each is read for those matches only, together, never through each competition's whole detail (B145): the
 * other side as the public sees them, by the competitions' own naming functions (lib/public-names.ts `publicEntryNames`,
 * lib/leagues.ts `publicLeagueNamesOf`, lib/ladders.ts `shownPlayers`; a team by its team name), a report waiting on a
 * tournament match (lib/match-reports.ts `openReportsOf`), a challenge's court hold or booking, and the day a reported
 * result stands, on the venue's clock. Each kind of competition is read in a fixed number of queries however many
 * competitions the account plays in (`tests/my-matches-reads.test.ts` counts them, and checks the answer is the one
 * each competition's own detail gives). The person the account acts for is named to it alone (`forName`). Nothing
 * here changes anything.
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

const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");

/** The venue's day on which a result reported at `at` (a stored UTC instant) stands, the other side saying nothing: `days` whole days after it. */
const standsOn = (at: string, days: number, zone: string) => localDateOf(plusHours(at, days * 24), zone);

/** An instant stored as "YYYY-MM-DD HH:MM:SS" (UTC), plus hours, as ISO. */
const plusHours = (at: string, hours: number) => new Date(Date.parse(`${at.replace(" ", "T").slice(0, 19)}Z`) + hours * 3_600_000).toISOString();

type Zoned = { timeZone: string | null; lat: number | null; lng: number | null };
const zoneOf = (r: Zoned) => venueZoneOf({ time_zone: r.timeZone, lat: r.lat, lng: r.lng });

/** A drawn tournament's scheduled matches of the account's entries: the tournaments, the other sides' public names and the reports waiting, read together. */
async function tournamentMatches(userId: number): Promise<MyMatch[]> {
  const [{ tournamentsByIds }, { publicEntryNames }, { openReportsOf, REPORT_STANDS_HOURS }] = await Promise.all([import("./tournaments"), import("./public-names"), import("./match-reports")]);
  const mine = await myEntries(userId);
  // A match between two entries this account answers for is the venue's to settle, and is listed for neither.
  const open = (await tournamentMatchesOf([...mine.keys()])).filter((m) => (m.entryA !== null && mine.has(m.entryA)) !== (m.entryB !== null && mine.has(m.entryB)));
  if (open.length === 0) return [];
  const tournaments = await tournamentsByIds(open.map((m) => m.tournamentId));
  const otherOf = (m: (typeof open)[number]) => (m.entryA !== null && mine.has(m.entryA) ? m.entryB : m.entryA);
  const [names, reports] = await Promise.all([
    // The other side as the public sees them, as on the tournament's page; a notice's shortening of everybody does not apply.
    publicEntryNames(open.flatMap((m) => (otherOf(m) === null ? [] : [otherOf(m)!])), tournaments, { everybody: false }),
    openReportsOf(open.filter((m) => tournaments.get(m.tournamentId)?.resultsBy === "players").map((m) => m.id)),
  ]);
  const out: MyMatch[] = [];
  for (const m of open) {
    const d = tournaments.get(m.tournamentId);
    if (!d || d.status !== "drawn") continue;
    const zone = zoneOf(m);
    const today = todayISO(zone);
    const onA = m.entryA !== null && mine.has(m.entryA);
    const side = onA ? m.entryA! : m.entryB!;
    const other = otherOf(m);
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
      startMin: m.startMin,
      minutes: m.minutes,
      court: m.court,
      action,
      link: `/tournaments/${d.id}#match-${m.id}`,
    });
  }
  return out;
}

/** A box league's matches to play or settle in the season being played, of the account's places: the other sides' public names read together. */
async function leagueMatches(userId: number): Promise<MyMatch[]> {
  const { publicLeagueNamesOf, CONFIRM_DAYS } = await import("./leagues");
  // Its places, and a pair's place it is the partner on: listed as partner, and the child's place of somebody else never by the child's name.
  const mine = await mySidePlaces(userId, "league");
  // A match between two of its places is listed for neither.
  const open = (await openLeagueMatchesOf([...mine.keys()])).filter((m) => mine.has(m.playerA) !== mine.has(m.playerB));
  if (open.length === 0) return [];
  const others = [...new Set(open.map((m) => (mine.has(m.playerA) ? m.playerB : m.playerA)))];
  // The other side as the league's page names them: a player still in it, or placed in the season being played.
  const rows = (await getDb()
    .prepare(
      `SELECT p.id, p.league_id, p.name, p.participant_id, l.venue_id FROM league_players p JOIN leagues l ON l.id = p.league_id
        WHERE p.id IN (${marks(others.length)})
          AND (p.status = 'active' OR EXISTS (SELECT 1 FROM league_places x JOIN league_seasons s ON s.id = x.season_id WHERE x.player_id = p.id AND s.league_id = p.league_id AND s.status = 'running'))`
    )
    .all(...others)) as { id: number; league_id: number; name: string; participant_id: number | null; venue_id: number }[];
  const names = await publicLeagueNamesOf(rows.map((r) => ({ id: r.id, leagueId: r.league_id, venueId: r.venue_id, name: r.name, participant_id: r.participant_id })));
  return open.map((m) => {
    const zone = zoneOf(m);
    const onA = mine.has(m.playerA);
    const side = onA ? m.playerA : m.playerB;
    const action: MatchAction =
      m.status === "disputed"
        ? { kind: "disputed" }
        : m.status === "reported"
          ? m.reportedBy === side
            ? { kind: "waiting" }
            : { kind: "confirm", by: m.reportedAt ? standsOn(m.reportedAt, CONFIRM_DAYS, zone) : null }
          : { kind: "arrange", by: m.endsOn };
    const p = mine.get(side)!;
    return {
      key: `league-${m.id}`,
      kind: "league" as const,
      event: m.name,
      venueName: m.venue,
      timeZone: zone,
      forName: p.name,
      asPartner: p.asPartner,
      opponent: names.get(onA ? m.playerB : m.playerA) ?? null,
      date: null,
      startMin: null,
      minutes: null,
      court: null,
      action,
      link: `/leagues/${m.leagueId}#match-${m.id}`,
    };
  });
}

/** A ladder's open challenges of the account's places: the ladders, what waits on each, its court and the other sides' names, read together. */
async function ladderChallenges(userId: number): Promise<MyMatch[]> {
  const [{ laddersByIds, liveBookings, shownPlayers, CONFIRM_DAYS }, { holdViews }] = await Promise.all([import("./ladders"), import("./ladder-holds")]);
  // Its own places and those it acts for, and a pair's place it is the partner on (which answers no challenge, only results).
  const places = await mySidePlaces(userId, "ladder");
  const open = await openChallengesOf([...places.keys()]);
  if (open.length === 0) return [];
  const ids = open.map((c) => c.id);
  const [ladders, holds, carried, more, names] = await Promise.all([
    laddersByIds(open.map((c) => c.ladderId)),
    holdViews(ids),
    liveBookings(ids),
    getDb()
      .prepare(`SELECT id, awaiting, respond_by, play_by, reported_by, reported_at FROM ladder_challenges WHERE id IN (${marks(ids.length)})`)
      .all(...ids) as Promise<{ id: number; awaiting: "challenged" | "challenger"; respond_by: string | null; play_by: string | null; reported_by: number | null; reported_at: string | null }[]>,
    shownPlayers(open.flatMap((c) => [c.challenger, c.challenged].filter((p) => !places.has(p) || places.has(c.challenger) === places.has(c.challenged)))),
  ]);
  const rowOf = new Map(more.map((r) => [r.id, r]));
  const out: MyMatch[] = [];
  for (const c of open) {
    const ladder = ladders.get(c.ladderId);
    const row = rowOf.get(c.id);
    if (!ladder?.season || !row) continue;
    const zone = zoneOf(c);
    // Each of its places in the challenge: those it holds first, then one it is the partner on.
    const sides = [c.challenger, c.challenged].filter((p) => places.has(p)).sort((a, b) => Number(places.get(a)!.asPartner) - Number(places.get(b)!.asPartner) || a - b);
    for (const playerId of sides) {
      const place = places.get(playerId)!;
      const iChallenged = c.challenger === playerId;
      const mine = iChallenged ? "challenger" : "challenged";
      const action: MatchAction =
        c.status === "disputed"
          ? { kind: "disputed" }
          : c.status === "reported"
            ? row.reported_by === playerId
              ? { kind: "waiting" }
              : { kind: "confirm", by: row.reported_at ? standsOn(row.reported_at, CONFIRM_DAYS, zone) : null }
            : c.status === "pending"
              ? row.awaiting === mine && !place.asPartner
                ? { kind: "respond", by: row.respond_by }
                : { kind: "waiting" }
              : { kind: "arrange", by: row.play_by };
      // When and where, as far as known: the booking attached, the court the venue holds, or the day and time agreed.
      const booking = carried.get(c.id);
      const hold = holds.get(c.id);
      const when = booking
        ? { date: booking.date as string | null, startMin: booking.startMin as number | null, minutes: (booking.endMin - booking.startMin) as number | null, court: booking.court as string | null }
        : hold
          ? { date: hold.date, startMin: hold.startMin, minutes: ladder.courtTime.matchMinutes, court: hold.court as string | null }
          : { date: c.agreedOn, startMin: c.agreedMin, minutes: c.agreedMin !== null ? ladder.courtTime.matchMinutes : null, court: null };
      out.push({
        key: `ladder-${c.id}`,
        kind: "ladder",
        event: ladder.name,
        venueName: ladder.venueName,
        timeZone: zone,
        forName: place.asPartner ? null : place.name,
        asPartner: place.asPartner,
        opponent: names.get(iChallenged ? c.challenged : c.challenger) ?? "",
        ...when,
        action: action.kind === "arrange" && when.date ? { kind: "play" } : action,
        link: `/ladders/${ladder.id}#challenge-${c.id}`,
      });
    }
  }
  return out;
}

/** A league of teams' fixtures not yet settled, of the teams the account is on or a child it acts for now is on (S41, ADR 0102): the teams' names and its captaincies read together. */
async function teamFixtures(userId: number): Promise<MyMatch[]> {
  const { CONFIRM_DAYS } = await import("./team-leagues");
  // On a team themself, or only through a child they act for now (then the child's name, to them).
  const forOf = new Map<number, string | null>();
  for (const [id, team] of await myLeagueTeams(userId))
    forOf.set(id, team.people.some((p) => p.participantId === null) ? null : team.people.map((p) => p.name ?? "").join(", ") || null);
  // A fixture between two of its teams is listed for neither.
  const open = (await openFixturesOf([...forOf.keys()])).filter((f) => forOf.has(f.home) !== forOf.has(f.away));
  if (open.length === 0) return [];
  const ids = open.map((f) => f.id);
  const sides = [...new Set(open.map((f) => (forOf.has(f.home) ? f.home : f.away)))];
  const [more, captains] = await Promise.all([
    // A team is shown by its team name, to everybody, its members never.
    getDb()
      .prepare(
        `SELECT f.id, f.reported_by, f.reported_at, h.name AS home_name, a.name AS away_name FROM team_fixtures f
           LEFT JOIN team_league_teams h ON h.id = f.home_team LEFT JOIN team_league_teams a ON a.id = f.away_team WHERE f.id IN (${marks(ids.length)})`
      )
      .all(...ids) as Promise<{ id: number; reported_by: number | null; reported_at: string | null; home_name: string | null; away_name: string | null }[]>,
    // The account's teams it captains: a captain reports and confirms; a member waits for them.
    getDb()
      .prepare(`SELECT x.id FROM team_league_teams x JOIN teams t ON t.id = x.team_id WHERE x.id IN (${marks(sides.length)}) AND t.captain_user_id = ?`)
      .all(...sides, userId) as Promise<{ id: number }[]>,
  ]);
  const rowOf = new Map(more.map((r) => [r.id, r]));
  const captained = new Set(captains.map((r) => r.id));
  return open.map((f) => {
    const row = rowOf.get(f.id);
    const zone = zoneOf(f);
    const today = todayISO(zone);
    const home = forOf.has(f.home);
    const side = home ? f.home : f.away;
    const captain = captained.has(side);
    const action: MatchAction =
      f.status === "disputed"
        ? { kind: "disputed" }
        : f.status === "reported"
          ? row?.reported_by === side || !captain
            ? { kind: "waiting" }
            : { kind: "confirm", by: row?.reported_at ? standsOn(row.reported_at, CONFIRM_DAYS, zone) : null }
          : captain && f.date <= today
            ? { kind: "report" }
            : { kind: "play" };
    return {
      key: `team_league-${f.id}`,
      kind: "team_league" as const,
      event: f.name,
      venueName: f.venue,
      timeZone: zone,
      forName: forOf.get(side) ?? null,
      asPartner: false,
      opponent: (home ? row?.away_name : row?.home_name) ?? "",
      date: f.date,
      startMin: f.startMin,
      minutes: f.minutes,
      court: f.court,
      action,
      link: `/team-leagues/${f.leagueId}#fixture-${f.id}`,
    };
  });
}

/** The day a match is listed by: its own, else the day it is due by, else last. */
function sortDay(m: MyMatch): string {
  if (m.date) return m.date;
  const by = "by" in m.action ? m.action.by : null;
  return by ? by.slice(0, 10) : "9999-12-31";
}

/** Every match this account plays or answers for that is still to be played or settled, soonest first. */
export async function myMatches(userId: number): Promise<MyMatch[]> {
  const kinds = await Promise.all([tournamentMatches(userId), leagueMatches(userId), ladderChallenges(userId), teamFixtures(userId)]);
  const all = kinds.flat();
  return all.sort((a, b) => sortDay(a).localeCompare(sortDay(b)) || (a.startMin ?? 24 * 60) - (b.startMin ?? 24 * 60) || a.key.localeCompare(b.key));
}
