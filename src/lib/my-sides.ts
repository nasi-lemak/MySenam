import { getDb } from "./db";
import { ACTS_FOR, TEAM_MEMBER_FOR, teamMemberArgs } from "./participants";

/**
 * Which competition matches are an account's (B145): the one answer *Your matches* (lib/my-matches.ts) and the agenda
 * (lib/agenda-reads.ts) both take, so the two cannot drift. Each kind is read in a fixed number of queries however many
 * competitions there are:
 *
 * - the sides the account answers for: a tournament entry or box-league or ladder place it holds, holds for somebody it
 *   still acts for (`ACTS_FOR`), captains (a team's ladder place), or is the accepted partner on (lib/entry-partners.ts,
 *   lib/place-partners.ts); a league of teams' team it is on, or a child it acts for now is on, whoever enrolled them
 *   (`TEAM_MEMBER_FOR`, S41);
 * - the matches of those sides still to be played or settled: a drawn tournament's scheduled group and knockout matches,
 *   a box league's unplayed, reported and disputed matches in its season being played, a ladder's open challenges
 *   (pending, accepted, reported, disputed) in its season under way, a league of teams' fixtures scheduled, reported or
 *   disputed.
 *
 * Each reader then says what it needs of them: the agenda those with a day and a time to come, *Your matches* what is
 * waiting on each. Nothing here names the other side, and a child's name is the account's own to see.
 */

const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");

/** One side the account answers for: its own (`participantId` null, unless held as the partner of a child's), or a person it acts for. */
export interface MySide {
  participantId: number | null;
  /** The person's name, to this account alone; null for its own. */
  name: string | null;
  /** On a pair's entry or place held by somebody else, as the partner who accepted. */
  asPartner: boolean;
}

/** The tournament entries in drawn tournaments the account answers for, by entry. */
export async function myEntries(userId: number): Promise<Map<number, MySide & { tournamentId: number }>> {
  const { partneredEntries } = await import("./entry-partners");
  const [held, partnered] = await Promise.all([
    getDb()
      .prepare(
        `SELECT e.id, e.tournament_id, e.participant_id, p.display_name FROM tournament_entries e
           JOIN tournaments t ON t.id = e.tournament_id LEFT JOIN participants p ON p.id = e.participant_id
          WHERE t.status = 'drawn' AND e.status <> 'withdrawn' AND e.user_id = ? AND (e.participant_id IS NULL OR ${ACTS_FOR("p")})`
      )
      .all(userId, userId, userId) as Promise<{ id: number; tournament_id: number; participant_id: number | null; display_name: string | null }[]>,
    partneredEntries(userId),
  ]);
  const out = new Map<number, MySide & { tournamentId: number }>(
    held.map((e) => [e.id, { tournamentId: e.tournament_id, participantId: e.participant_id, name: e.participant_id !== null ? e.display_name : null, asPartner: false }])
  );
  for (const p of partnered)
    if (!out.has(p.entryId)) out.set(p.entryId, { tournamentId: p.tournamentId, participantId: p.participantId, name: p.childName, asPartner: true });
  return out;
}

/** The active places on box leagues (`league`) or ladders (`ladder`) the account answers for, by place. */
export async function myPlaces(userId: number, kind: "league" | "ladder"): Promise<Map<number, MySide & { eventId: number }>> {
  const { partneredPlaces } = await import("./place-partners");
  const sql =
    kind === "league"
      ? `SELECT lp.id, lp.league_id AS event_id, lp.participant_id, lp.name FROM league_players lp LEFT JOIN participants p ON p.id = lp.participant_id
          WHERE lp.user_id = ? AND lp.status = 'active' AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})`
      : `SELECT lp.id, lp.ladder_id AS event_id, lp.participant_id, lp.name FROM ladder_players lp LEFT JOIN participants p ON p.id = lp.participant_id LEFT JOIN teams tm ON tm.id = lp.team_id
          WHERE lp.status = 'active'
            AND ((lp.user_id = ? AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})) OR (lp.team_id IS NOT NULL AND tm.captain_user_id = ? AND tm.status = 'active'))`;
  const [held, partnered] = await Promise.all([
    getDb()
      .prepare(sql)
      .all(...(kind === "league" ? [userId, userId, userId] : [userId, userId, userId, userId])) as Promise<{ id: number; event_id: number; participant_id: number | null; name: string }[]>,
    partneredPlaces(userId, kind),
  ]);
  const out = new Map<number, MySide & { eventId: number }>(
    held.map((p) => [p.id, { eventId: p.event_id, participantId: p.participant_id, name: p.participant_id !== null ? p.name : null, asPartner: false }])
  );
  // A pair's place it is the partner on: as partner, never by the name of somebody else's child.
  for (const p of partnered) if (!out.has(p.playerId)) out.set(p.playerId, { eventId: p.eventId, participantId: null, name: null, asPartner: true });
  return out;
}

/** The teams entered in a league of teams being played that the account is on, or a child it acts for now is on (S41, ADR 0102), by league team: who of its own is on each. */
export async function myLeagueTeams(userId: number): Promise<Map<number, { leagueId: number; people: MySide[] }>> {
  const rows = (await getDb()
    .prepare(
      `SELECT x.id AS league_team_id, x.league_id, m.user_id, m.participant_id, p.display_name
         FROM team_league_teams x JOIN teams t ON t.id = x.team_id JOIN team_leagues l ON l.id = x.league_id
         JOIN team_members m ON m.team_id = t.id AND m.status = 'member' LEFT JOIN participants p ON p.id = m.participant_id
        WHERE x.status = 'entered' AND l.status = 'scheduled' AND ${TEAM_MEMBER_FOR("m")}
        ORDER BY x.id, m.id`
    )
    .all(...teamMemberArgs(userId))) as { league_team_id: number; league_id: number; user_id: number | null; participant_id: number | null; display_name: string | null }[];
  const out = new Map<number, { leagueId: number; people: MySide[] }>();
  for (const r of rows) {
    const own = r.user_id === userId;
    const side: MySide = own ? { participantId: null, name: null, asPartner: false } : { participantId: r.participant_id, name: r.display_name, asPartner: false };
    const team = out.get(r.league_team_id) ?? { leagueId: r.league_id, people: [] };
    if (!team.people.some((p) => p.participantId === side.participantId)) team.people.push(side);
    out.set(r.league_team_id, team);
  }
  return out;
}

/** A tournament match of the account's sides, still to be played. */
export interface MyTournamentMatch {
  id: number;
  tournamentId: number;
  entryA: number | null;
  entryB: number | null;
  date: string | null;
  startMin: number | null;
  minutes: number;
  court: string | null;
  name: string;
  sport: string;
  venue: string;
  timeZone: string | null;
  lat: number | null;
  lng: number | null;
}

/** A drawn tournament's scheduled group and knockout matches of these entries, in one query. */
export async function tournamentMatchesOf(entryIds: number[]): Promise<MyTournamentMatch[]> {
  if (entryIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, m.tournament_id, m.entry_a, m.entry_b, m.date, m.start_min, COALESCE(m.minutes, t.match_minutes, 60) AS minutes, c.name AS court,
              t.name, t.sport, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM tournament_matches m JOIN tournaments t ON t.id = m.tournament_id JOIN venues v ON v.id = t.venue_id LEFT JOIN courts c ON c.id = m.court_id
        WHERE t.status = 'drawn' AND m.status = 'scheduled' AND m.stage IN ('group', 'knockout')
          AND (m.entry_a IN (${marks(entryIds.length)}) OR m.entry_b IN (${marks(entryIds.length)}))
        ORDER BY m.id`
    )
    .all(...entryIds, ...entryIds)) as { id: number; tournament_id: number; entry_a: number | null; entry_b: number | null; date: string | null; start_min: number | null; minutes: number; court: string | null; name: string; sport: string; venue: string; time_zone: string | null; lat: number | null; lng: number | null }[];
  return rows.map((r) => ({
    id: r.id,
    tournamentId: r.tournament_id,
    entryA: r.entry_a,
    entryB: r.entry_b,
    date: r.date,
    startMin: r.start_min,
    minutes: Number(r.minutes),
    court: r.court,
    name: r.name,
    sport: r.sport,
    venue: r.venue,
    timeZone: r.time_zone,
    lat: r.lat,
    lng: r.lng,
  }));
}

/** A box league's match of the account's places, still to be played or settled. */
export interface MyLeagueMatch {
  id: number;
  leagueId: number;
  playerA: number;
  playerB: number;
  status: "unplayed" | "reported" | "disputed";
  reportedBy: number | null;
  reportedAt: string | null;
  /** The last day of the season being played. */
  endsOn: string;
  name: string;
  sport: string;
  venue: string;
  timeZone: string | null;
  lat: number | null;
  lng: number | null;
}

/** The matches of these box-league places unplayed, reported or disputed in their league's season being played (a league has one at most), in one query. */
export async function openLeagueMatchesOf(placeIds: number[]): Promise<MyLeagueMatch[]> {
  if (placeIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, s.league_id, m.player_a, m.player_b, m.status, m.reported_by, m.reported_at, s.ends_on, l.name, l.sport, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM league_matches m JOIN league_seasons s ON s.id = m.season_id AND s.status = 'running' JOIN leagues l ON l.id = s.league_id JOIN venues v ON v.id = l.venue_id
        WHERE m.status IN ('unplayed', 'reported', 'disputed')
          AND (m.player_a IN (${marks(placeIds.length)}) OR m.player_b IN (${marks(placeIds.length)}))
        ORDER BY m.id`
    )
    .all(...placeIds, ...placeIds)) as { id: number; league_id: number; player_a: number; player_b: number; status: MyLeagueMatch["status"]; reported_by: number | null; reported_at: string | null; ends_on: string; name: string; sport: string; venue: string; time_zone: string | null; lat: number | null; lng: number | null }[];
  return rows.map((r) => ({
    id: r.id,
    leagueId: r.league_id,
    playerA: r.player_a,
    playerB: r.player_b,
    status: r.status,
    reportedBy: r.reported_by,
    reportedAt: r.reported_at,
    endsOn: r.ends_on,
    name: r.name,
    sport: r.sport,
    venue: r.venue,
    timeZone: r.time_zone,
    lat: r.lat,
    lng: r.lng,
  }));
}

/** A ladder challenge of the account's places, still open. */
export interface MyChallenge {
  id: number;
  ladderId: number;
  challenger: number;
  challenged: number;
  status: "pending" | "accepted" | "reported" | "disputed";
  agreedOn: string | null;
  agreedMin: number | null;
  name: string;
  sport: string;
  venue: string;
  timeZone: string | null;
  lat: number | null;
  lng: number | null;
}

/** The open challenges (pending, accepted, reported, disputed) of these ladder places in their ladder's season under way, in one query. */
export async function openChallengesOf(placeIds: number[]): Promise<MyChallenge[]> {
  if (placeIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT c.id, c.ladder_id, c.challenger, c.challenged, c.status, c.agreed_on, c.agreed_min, l.name, l.sport, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM ladder_challenges c JOIN ladders l ON l.id = c.ladder_id JOIN venues v ON v.id = l.venue_id
         JOIN ladder_seasons s ON s.id = c.season_id AND s.ended_on IS NULL
        WHERE c.status IN ('pending', 'accepted', 'reported', 'disputed')
          AND (c.challenger IN (${marks(placeIds.length)}) OR c.challenged IN (${marks(placeIds.length)}))
        ORDER BY c.id`
    )
    .all(...placeIds, ...placeIds)) as { id: number; ladder_id: number; challenger: number; challenged: number; status: MyChallenge["status"]; agreed_on: string | null; agreed_min: number | null; name: string; sport: string; venue: string; time_zone: string | null; lat: number | null; lng: number | null }[];
  return rows.map((r) => ({
    id: r.id,
    ladderId: r.ladder_id,
    challenger: r.challenger,
    challenged: r.challenged,
    status: r.status,
    agreedOn: r.agreed_on,
    agreedMin: r.agreed_min,
    name: r.name,
    sport: r.sport,
    venue: r.venue,
    timeZone: r.time_zone,
    lat: r.lat,
    lng: r.lng,
  }));
}

/** A league of teams' fixture of the account's teams, not yet settled. */
export interface MyFixture {
  id: number;
  leagueId: number;
  home: number;
  away: number;
  status: "scheduled" | "reported" | "disputed";
  date: string;
  startMin: number;
  minutes: number;
  court: string | null;
  name: string;
  sport: string;
  venue: string;
  timeZone: string | null;
  lat: number | null;
  lng: number | null;
}

/** The fixtures of these league teams scheduled, reported or disputed, in one query. */
export async function openFixturesOf(leagueTeamIds: number[]): Promise<MyFixture[]> {
  if (leagueTeamIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT f.id, f.league_id, f.home_team, f.away_team, f.status, f.date, f.start_min, f.minutes, c.name AS court, l.name, l.sport, v.name AS venue, v.time_zone, v.lat, v.lng
         FROM team_fixtures f JOIN team_leagues l ON l.id = f.league_id JOIN venues v ON v.id = l.venue_id LEFT JOIN courts c ON c.id = f.court_id
        WHERE f.status IN ('scheduled', 'reported', 'disputed')
          AND (f.home_team IN (${marks(leagueTeamIds.length)}) OR f.away_team IN (${marks(leagueTeamIds.length)}))
        ORDER BY f.id`
    )
    .all(...leagueTeamIds, ...leagueTeamIds)) as { id: number; league_id: number; home_team: number; away_team: number; status: MyFixture["status"]; date: string; start_min: number; minutes: number; court: string | null; name: string; sport: string; venue: string; time_zone: string | null; lat: number | null; lng: number | null }[];
  return rows.map((r) => ({
    id: r.id,
    leagueId: r.league_id,
    home: r.home_team,
    away: r.away_team,
    status: r.status,
    date: r.date,
    startMin: r.start_min,
    minutes: Number(r.minutes),
    court: r.court,
    name: r.name,
    sport: r.sport,
    venue: r.venue,
    timeZone: r.time_zone,
    lat: r.lat,
    lng: r.lng,
  }));
}
