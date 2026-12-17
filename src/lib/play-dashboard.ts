import { getDb } from "./db";
import type { Phrase } from "./i18n";
import { hoursOf } from "./interval";
import { myMatches, type MyMatch } from "./my-matches";
import { ACTS_FOR, TEAM_MEMBER_FOR, teamMemberArgs } from "./participants";
import { addDays, isPastSlot, todayISO, wallClock } from "./time";
import type { Sport } from "./types";
import { venueZoneOf } from "./zones";

/**
 * "Your play" (docs/features/matchmaking.md#your-play): for a signed-in person, only what waits on them or comes
 * next, never a whole account page. Each item names what it is (a phrase and its words), where it is answered (a
 * link to the page that already does it) and when.
 *
 * - Games (lib/games.ts): the next game they host or play in; an invitation to a game still standing; a freed place
 *   offered to them from a waiting list; and, for a host, a game with people asking to join. Read with queries of
 *   its own, each with a hard limit, rather than `myGames`, which loads every game of the last week with its players.
 * - Competitions (lib/my-matches.ts `myMatches`, as the account page reads them, with its rules on partners and the
 *   children an account acts for): results to confirm, ladder challenges to answer, matches to arrange or report,
 *   the next match and the next team fixture.
 * - Games, too: a change of a game's time they are asked about (lib/game-moves.ts): the host's new time, by when its
 *   hold runs out, or the venue's change to confirm, by the game's start; gone once answered.
 * - Groups (lib/groups.ts): a group's standing invitation to them, and, for an organiser, people asking to join.
 * - What they wait on others for, apart: their own asking to join or place in line, a result they reported for the
 *   other side to confirm, and the share they owe the venue for their next game.
 * - Their places in competitions (`myCompetitions`): tournament entries, box-league places, ladder places and teams in
 *   leagues of teams, their own, their children's and a pair's they are the partner on, with where each stands and
 *   what comes next.
 *   An invitation sent by email is a token for an address, never looked up against accounts (ADR 0080), so it is
 *   not listed here, as a team's or a doubles partner's is not.
 *
 * Nobody else is named: no opponent, no player asking; a child the account acts for is named to it alone (`forName`).
 * A match between two sides the account answers for is one item (B149), naming each child of its own there and marked
 * `bothSides`; one the venue settles is the next match as one to play is.
 * Blocks work as they do on the pages linked: a block already declines what is outstanding between the two
 * (lib/player-safety.ts). Nothing here changes anything; it is served `private, no-store` with the rest of an account.
 */

export type PlayItemKind =
  | "game_invitation"
  | "game_offer"
  | "join_requests"
  | "game_move"
  | "venue_change"
  | "result_to_confirm"
  | "challenge_to_answer"
  | "match_to_arrange"
  | "result_to_report"
  | "group_invitation"
  | "group_requests"
  | "next_game"
  | "next_match"
  | "next_fixture"
  | "game_asked"
  | "game_waitlisted"
  | "result_waiting"
  | "share_owed";

export interface PlayItem {
  /** Unique in the list. */
  key: string;
  kind: PlayItemKind;
  /** The words, as a phrase and its variables: `t(item.label, item.vars)`. */
  label: Phrase;
  vars: Record<string, string | number>;
  /** The page it is answered or seen on. */
  link: string;
  /** The day it happens (the venue's), where it has one: shown "at" its time. */
  date: string | null;
  /** Minutes of that day it starts, where known. */
  startMin: number | null;
  /** The day it is to be answered by (the venue's), where there is a deadline: shown "by" it. */
  dueDate: string | null;
  /** The minute of that day, where the deadline has one (a proposal's hold); null for the end of the day. */
  dueMin: number | null;
  sport: Sport | null;
  /** The person the account acts for that it is about (their name, to this account only), or null for its own. */
  forName: string | null;
  /** A match between two sides the account answers for (B149): `forName` names each person it acts for on either. */
  bothSides?: true;
  /** Needs an answer from them (`true`), or is only what comes next or what they wait on. */
  attention: boolean;
  /** A new time proposed for the game (its day and start), to keep a place at or leave. */
  newTime?: { date: string; startMin: number };
}

/**
 * Where the account's place in a competition stands, and what comes next, read from the competition's own functions
 * (lib/competition-status.ts for the competition, its own tables for the place): display only, it decides nothing.
 */
export type CompetitionPlace =
  /** A tournament still taking entries: entered, and the last day for entries. */
  | { kind: "entered"; closes: string }
  /** On a tournament's waiting list; the last day for entries. */
  | { kind: "waitlisted"; closes: string | null }
  /** Entries over (or drawn), not yet begun. */
  | { kind: "starts"; on: string }
  /** A tournament being played, to its last day. */
  | { kind: "playing"; ends: string }
  /** A box league's next season, forming. */
  | { kind: "season_starts"; season: number; on: string }
  /** A box league's season being played: their box, to its last day. Null box: joined during it, in a box at the next. */
  | { kind: "in_box"; box: number | null; ends: string }
  /** A box league with no season planned yet. */
  | { kind: "signed_up" }
  /** A ladder: their rank of how many, and how many above they may challenge now (or frozen until a day). */
  | { kind: "ranked"; rank: number; of: number; canChallenge: number; frozenUntil: string | null }
  /** On a ladder, not ranked yet. */
  | { kind: "on_ladder" }
  /** A team of theirs entered in a league of teams still forming: its first day. */
  | { kind: "team_entered"; team: string; starts: string }
  /** A team of theirs in a league of teams being played, to its last day. */
  | { kind: "team_playing"; team: string; ends: string };

export interface MyCompetition {
  /** "tournament-12": unique in the list. */
  key: string;
  kind: "tournament" | "league" | "ladder" | "team_league";
  /** The competition's id (its page is `link`). */
  id: number;
  name: string;
  venueName: string;
  sport: Sport;
  /** A child this account acts for whose place it is (their name, to this account only), or null for its own. */
  forName: string | null;
  /** A pair's entry or place held by somebody else, on which this account is the accepted partner. */
  asPartner: boolean;
  link: string;
  place: CompetitionPlace;
}

export interface PlayDashboard {
  items: PlayItem[];
  /** Some were left out to keep it short: the full lists are on the pages linked. */
  more: boolean;
  /** What they wait on others for: a request to join, a result the other side is to confirm, a share owed at the venue. */
  waiting: PlayItem[];
  /** Their current places in tournaments, box leagues, ladders and leagues of teams. */
  competitions: MyCompetition[];
  /** Whether the account page's *Your matches* has anything (so a link to it never leads to nothing). */
  hasMatches: boolean;
  /**
   * The last game they hosted that has been played (in the last AGAIN_DAYS days, not called off), for *Organise again*
   * (docs/features/matchmaking.md#organise-again); absent when there is none.
   */
  lastHosted?: { gameId: number; sport: Sport; venueName: string; date: string } | null;
}

/** How far back *Your play* looks for a game they hosted, to organise again. */
export const AGAIN_DAYS = 60;

/** Most items shown, and most rows any one query reads. */
export const PLAY_DASHBOARD_MAX = 8;
const ROWS = 5;
/** Most of each kind of competition place read. */
const PLACES = 6;

const LABEL: Record<PlayItemKind, Phrase> = {
  game_invitation: "pdash.gameInvitation",
  game_offer: "pdash.gameOffer",
  join_requests: "pdash.joinRequests",
  game_move: "pdash.gameMove",
  venue_change: "pdash.venueChange",
  result_to_confirm: "pdash.resultToConfirm",
  challenge_to_answer: "pdash.challengeToAnswer",
  match_to_arrange: "pdash.matchToArrange",
  result_to_report: "pdash.resultToReport",
  group_invitation: "pdash.groupInvitation",
  group_requests: "pdash.groupRequests",
  next_game: "pdash.nextGame",
  next_match: "pdash.nextMatch",
  next_fixture: "pdash.nextFixture",
  game_asked: "pdash.gameAsked",
  game_waitlisted: "pdash.gameWaitlisted",
  result_waiting: "pdash.resultWaiting",
  share_owed: "pdash.shareOwedVenue",
};

interface GameRow {
  id: number;
  sport: Sport;
  date: string;
  start_min: number;
  venue_name: string;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
}

/** A game's day and start as its players see them (a game being moved keeps its old time until the move is agreed, as lib/games.ts shows it). */
const GAME_COLUMNS = `g.id, b.sport, COALESCE(g.was_date, b.date) AS date, COALESCE(g.was_start_min, b.start_min) AS start_min,
  v.name AS venue_name, v.time_zone, v.lat, v.lng`;
const GAME_FROM = `open_games g JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id`;

/** Games still to start, of those read (which start no earlier than yesterday). */
const toCome = <R extends GameRow>(rows: R[]): R[] => rows.filter((r) => !isPastSlot(r.date, hoursOf(r.start_min), venueZoneOf(r)));

/** An instant as the venue's day and minute. */
function venueClock(at: string | Date, zone: string): { date: string; min: number } {
  const c = wallClock(new Date(at), zone);
  const two = (n: number) => String(n).padStart(2, "0");
  return { date: `${c.y}-${two(c.m)}-${two(c.d)}`, min: c.h * 60 + c.min };
}

function gameItem(kind: PlayItemKind, r: GameRow, attention: boolean, vars: Record<string, string | number> = {}, due: { date: string; min: number | null } | null = null): PlayItem {
  return {
    key: `${kind}-${r.id}`,
    kind,
    label: LABEL[kind],
    vars: { venue: r.venue_name, ...vars },
    link: kind === "join_requests" ? `/games/mine?game=${r.id}` : `/games?game=${r.id}`,
    date: r.date,
    startMin: r.start_min,
    dueDate: due?.date ?? null,
    dueMin: due?.min ?? null,
    sport: r.sport,
    forName: null,
    attention,
  };
}

async function gameItems(personId: number): Promise<{ items: PlayItem[]; waiting: PlayItem[] }> {
  const db = getDb();
  const since = addDays(todayISO(), -1);
  const order = `ORDER BY COALESCE(g.was_date, b.date), COALESCE(g.was_start_min, b.start_min), g.id LIMIT ${ROWS}`;
  const [next, invited, offered, asking, moved, asked] = await Promise.all([
    // The next game they host or have a place in, with what they owe the venue for it when they are a player.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS}, g.host_id, g.share::float AS share, mp.paid_at IS NOT NULL AS paid, (b.payment_status = 'paid') AS court_paid,
                EXISTS (SELECT 1 FROM venue_payment_accounts a WHERE a.venue_id = v.id AND a.enabled = 1) AS pay_online
           FROM ${GAME_FROM} LEFT JOIN open_game_players mp ON mp.game_id = g.id AND mp.user_id = ? AND mp.status = 'accepted'
          WHERE g.status <> 'cancelled' AND b.status = 'confirmed' AND COALESCE(g.was_date, b.date) >= ?
            AND (g.host_id = ? OR mp.id IS NOT NULL)
          ${order}`
      )
      .all(personId, since, personId) as Promise<(GameRow & { host_id: number; share: number; paid: boolean; court_paid: boolean; pay_online: boolean })[]>,
    // Invited, the invitation still standing.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS}, p.expires_at FROM ${GAME_FROM} JOIN open_game_players p ON p.game_id = g.id
          WHERE p.user_id = ? AND p.status = 'invited' AND (p.expires_at IS NULL OR p.expires_at >= datetime('now'))
            AND g.status = 'open' AND COALESCE(g.was_date, b.date) >= ?
          ${order}`
      )
      .all(personId, since) as Promise<(GameRow & { expires_at: string | null })[]>,
    // A place freed and offered to them from the waiting list, while the offer stands.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS}, p.expires_at FROM ${GAME_FROM} JOIN open_game_players p ON p.game_id = g.id
          WHERE p.user_id = ? AND p.status = 'offered' AND p.expires_at >= datetime('now')
            AND g.status = 'open' AND COALESCE(g.was_date, b.date) >= ?
          ${order}`
      )
      .all(personId, since) as Promise<(GameRow & { expires_at: string })[]>,
    // Games they host with people asking to join, and how many.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS}, (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status = 'requested') AS asking
           FROM ${GAME_FROM}
          WHERE g.host_id = ? AND g.status = 'open' AND COALESCE(g.was_date, b.date) >= ?
            AND EXISTS (SELECT 1 FROM open_game_players p WHERE p.game_id = g.id AND p.status = 'requested')
          ${order}`
      )
      .all(personId, since) as Promise<(GameRow & { asking: number })[]>,
    // A change of time they are asked about (lib/game-moves.ts): the host's new time to keep their place at or leave,
    // by when the hold on it runs out; or the venue's change to confirm they are still coming. Answered, it is gone.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS}, m.kind AS move_kind, m.expires_at, m.to_date, m.to_start_min
           FROM ${GAME_FROM} JOIN open_game_players p ON p.game_id = g.id JOIN game_moves m ON m.id = p.move_id
          WHERE p.user_id = ? AND p.status = 'accepted' AND g.status <> 'cancelled' AND COALESCE(g.was_date, b.date) >= ?
            AND ((m.kind = 'proposal' AND m.status = 'pending' AND m.expires_at > now()) OR (m.kind = 'venue' AND m.status = 'applied'))
          ${order}`
      )
      .all(personId, since) as Promise<(GameRow & { move_kind: "proposal" | "venue"; expires_at: Date | string | null; to_date: string; to_start_min: number })[]>,
    // Their own asking to join, or place in line, waiting on the host or a place.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS}, p.status FROM ${GAME_FROM} JOIN open_game_players p ON p.game_id = g.id
          WHERE p.user_id = ? AND p.status IN ('requested', 'waitlisted') AND g.status = 'open' AND COALESCE(g.was_date, b.date) >= ?
          ${order}`
      )
      .all(personId, since) as Promise<(GameRow & { status: "requested" | "waitlisted" })[]>,
  ]);
  const items: PlayItem[] = [];
  const zoneOf = (r: GameRow) => venueZoneOf(r);
  // An invitation or a held place lapses at its time; say it, on the venue's clock.
  const until = (r: GameRow & { expires_at: string | null }) => (r.expires_at ? venueClock(r.expires_at, zoneOf(r)) : null);
  for (const r of toCome(invited)) items.push(gameItem("game_invitation", r, true, {}, until(r)));
  for (const r of toCome(offered)) items.push(gameItem("game_offer", r, true, {}, until(r)));
  for (const r of toCome(asking)) items.push(gameItem("join_requests", r, true, { n: Number(r.asking) }));
  for (const r of toCome(moved)) {
    // A proposal: answer by the end of its hold, the new time named. The venue's change: confirm before the game starts.
    if (r.move_kind === "proposal") {
      const item = gameItem("game_move", r, true, {}, r.expires_at ? venueClock(r.expires_at, zoneOf(r)) : null);
      items.push({ ...item, newTime: { date: r.to_date, startMin: r.to_start_min } });
    } else items.push(gameItem("venue_change", r, true, {}, { date: r.date, min: r.start_min }));
  }
  const coming = toCome(next);
  if (coming[0]) {
    const game = coming[0];
    const item = gameItem("next_game", game, false);
    items.push(game.host_id === personId ? { ...item, link: `/games/mine?game=${game.id}` } : item);
  }

  const waiting: PlayItem[] = [];
  for (const r of toCome(asked)) waiting.push(gameItem(r.status === "requested" ? "game_asked" : "game_waitlisted", r, false));
  // The share they owe for the next game they play in (not host), unpaid: online or at the venue's counter. None once the
  // court is paid in full: the game takes no more shares (B113).
  const owed = coming.find((r) => r.host_id !== personId && !r.paid && !r.court_paid && Number(r.share) > 0);
  if (owed) waiting.push({ ...gameItem("share_owed", owed, false, { amount: Number(owed.share).toFixed(2) }), label: owed.pay_online ? "pdash.shareOwedOnline" : "pdash.shareOwedVenue" });
  return { items, waiting };
}

function matchItem(kind: PlayItemKind, m: MyMatch, attention: boolean): PlayItem {
  const by = "by" in m.action && m.action.by ? m.action.by : null;
  // A day (YYYY-MM-DD) is due by its end; an instant is on the venue's clock.
  const due = by === null ? null : by.length === 10 ? { date: by, min: null } : venueClock(by, m.timeZone);
  return {
    key: `${kind}-${m.key}`,
    kind,
    label: LABEL[kind],
    vars: { event: m.event, venue: m.venueName },
    link: m.link,
    date: m.date,
    startMin: m.startMin,
    dueDate: due?.date ?? null,
    dueMin: due?.min ?? null,
    sport: null,
    // Where both sides are the account's, each person it acts for on them, and never the other side's public name.
    forName: m.alsoFor ? [m.forName, m.alsoFor.forName].filter(Boolean).join(", ") || null : m.forName,
    ...(m.alsoFor ? { bothSides: true as const } : {}),
    attention,
  };
}

/** What waits on them in competitions, what they wait on others for, and the next match and fixture (myMatches: soonest first). */
async function competitionItems(personId: number): Promise<{ items: PlayItem[]; waiting: PlayItem[]; any: boolean }> {
  const matches = await myMatches(personId);
  const items: PlayItem[] = [];
  const waiting: PlayItem[] = [];
  let nextMatch = false;
  let nextFixture = false;
  for (const m of matches) {
    const a = m.action.kind;
    if (a === "confirm") items.push(matchItem("result_to_confirm", m, true));
    else if (a === "respond") items.push(matchItem("challenge_to_answer", m, true));
    else if (a === "arrange") items.push(matchItem("match_to_arrange", m, true));
    else if (a === "report") items.push(matchItem("result_to_report", m, true));
    else if (a === "waiting") waiting.push(matchItem("result_waiting", m, false));
    else if (a === "play" && m.kind === "team_league" && !nextFixture) {
      nextFixture = true;
      items.push(matchItem("next_fixture", m, false));
    } else if ((a === "play" || a === "venue") && m.kind !== "team_league" && !nextMatch) {
      nextMatch = true;
      items.push(matchItem("next_match", m, false));
    }
  }
  return { items, waiting, any: matches.length > 0 };
}

async function groupItems(personId: number): Promise<PlayItem[]> {
  const db = getDb();
  const [invited, asking] = await Promise.all([
    db
      .prepare(
        `SELECT g.id, g.name, g.sport FROM group_members m JOIN community_groups g ON g.id = m.group_id
          WHERE m.user_id = ? AND m.status = 'invited' AND g.status = 'active' ORDER BY m.id DESC LIMIT ${ROWS}`
      )
      .all(personId) as Promise<{ id: number; name: string; sport: Sport }[]>,
    db
      .prepare(
        `SELECT g.id, g.name, g.sport, (SELECT COUNT(*)::int FROM group_members r WHERE r.group_id = g.id AND r.status = 'requested') AS asking
           FROM community_groups g
          WHERE g.organiser_id = ? AND g.status = 'active'
            AND EXISTS (SELECT 1 FROM group_members r WHERE r.group_id = g.id AND r.status = 'requested')
          ORDER BY g.id DESC LIMIT ${ROWS}`
      )
      .all(personId) as Promise<{ id: number; name: string; sport: Sport; asking: number }[]>,
  ]);
  const item = (kind: PlayItemKind, g: { id: number; name: string; sport: Sport }, vars: Record<string, string | number> = {}): PlayItem => ({
    key: `${kind}-${g.id}`,
    kind,
    label: LABEL[kind],
    vars: { group: g.name, ...vars },
    link: `/games/groups/${g.id}`,
    date: null,
    startMin: null,
    dueDate: null,
    dueMin: null,
    sport: g.sport,
    forName: null,
    attention: true,
  });
  return [...invited.map((g) => item("group_invitation", g)), ...asking.map((g) => item("group_requests", g, { n: Number(g.asking) }))];
}

/**
 * Their current places in competitions (docs/features/matchmaking.md#your-play): each tournament entry not withdrawn in
 * one still to finish, each box-league place not left in a league still running, each ladder place on an open ladder,
 * and each team of theirs entered in a league of teams still forming or being played; their own, those held for a child
 * they act for (named to them alone), and a pair's entry or place they are the accepted partner on (`asPartner`; the
 * holder is not named, and a partner challenges nobody).
 *
 * Read in a fixed number of queries however many places there are (B126): the places of each kind in one query each
 * (at most `PLACES` of each), then the competitions together (`tournamentsByIds`, `leaguesByIds`, `teamLeaguesByIds`),
 * the boxes in one, and the ladders' standings by the ladders' own rules (`placeStandings`), where each place was read
 * through its own function before.
 */
export async function myCompetitions(personId: number): Promise<MyCompetition[]> {
  const db = getDb();
  const [{ tournamentsByIds }, { leaguesByIds }, { placeStandings }, { teamLeaguesByIds }, { tournamentStatus }, { partneredEntries }, { partneredPlaces }] = await Promise.all([
    import("./tournaments"),
    import("./leagues"),
    import("./ladders"),
    import("./team-leagues"),
    import("./competition-status"),
    import("./entry-partners"),
    import("./place-partners"),
  ]);
  const [entries, places, rungs, teams, entryPartners, leaguePartners, ladderPartners] = await Promise.all([
    db
      .prepare(
        `SELECT e.id, e.tournament_id, e.status, p.display_name, e.participant_id FROM tournament_entries e
           JOIN tournaments t ON t.id = e.tournament_id LEFT JOIN participants p ON p.id = e.participant_id
          WHERE e.user_id = ? AND e.status <> 'withdrawn' AND t.status IN ('open', 'closed', 'drawn')
            AND (e.participant_id IS NULL OR ${ACTS_FOR("p")})
          ORDER BY t.starts_on, e.id LIMIT ${PLACES}`
      )
      .all(personId, personId, personId) as Promise<{ id: number; tournament_id: number; status: "entered" | "waitlisted"; display_name: string | null; participant_id: number | null }[]>,
    db
      .prepare(
        `SELECT lp.id, lp.league_id, lp.name, lp.participant_id FROM league_players lp
           JOIN leagues l ON l.id = lp.league_id LEFT JOIN participants p ON p.id = lp.participant_id
          WHERE lp.user_id = ? AND lp.status = 'active' AND l.status = 'running' AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})
          ORDER BY lp.id LIMIT ${PLACES}`
      )
      .all(personId, personId, personId) as Promise<{ id: number; league_id: number; name: string; participant_id: number | null }[]>,
    db
      .prepare(
        `SELECT lp.id, lp.ladder_id, lp.name, lp.participant_id FROM ladder_players lp JOIN ladders l ON l.id = lp.ladder_id LEFT JOIN participants p ON p.id = lp.participant_id
          WHERE lp.user_id = ? AND lp.status = 'active' AND l.status = 'open' AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})
          ORDER BY lp.ladder_id, lp.id LIMIT ${PLACES}`
      )
      .all(personId, personId, personId) as Promise<{ id: number; ladder_id: number; name: string; participant_id: number | null }[]>,
    // A team of theirs in a league of teams, or one a child they act for now is on (then the child's name, to them).
    db
      .prepare(
        `SELECT x.id AS league_team_id, x.league_id, t.name AS team_name, m.user_id, p.display_name
           FROM team_league_teams x JOIN teams t ON t.id = x.team_id JOIN team_leagues l ON l.id = x.league_id
           JOIN team_members m ON m.team_id = t.id AND m.status = 'member' LEFT JOIN participants p ON p.id = m.participant_id
          WHERE x.status = 'entered' AND l.status IN ('forming', 'scheduled')
            AND ${TEAM_MEMBER_FOR("m")}
          ORDER BY x.league_id, x.id, m.id LIMIT ${PLACES * 4}`
      )
      .all(...teamMemberArgs(personId)) as Promise<{ league_team_id: number; league_id: number; team_name: string; user_id: number | null; display_name: string | null }[]>,
    partneredEntries(personId),
    partneredPlaces(personId, "league"),
    partneredPlaces(personId, "ladder"),
  ]);
  const heldEntries = new Set(entries.map((e) => e.id));
  const partnerEntries = entryPartners.filter((p) => !heldEntries.has(p.entryId)).slice(0, PLACES);
  const heldPlaces = new Set(places.map((p) => p.id));
  const partnerLeague = leaguePartners.filter((p) => !heldPlaces.has(p.playerId)).slice(0, PLACES);
  const heldRungs = new Set(rungs.map((p) => p.id));
  const partnerLadder = ladderPartners.filter((p) => !heldRungs.has(p.playerId)).slice(0, PLACES);
  // One row per team (a guardian with two children on it: both named).
  const forTeam = new Map<number, { leagueId: number; team: string; forName: string | null; own: boolean }>();
  for (const r of teams) {
    const had = forTeam.get(r.league_team_id);
    const own = r.user_id === personId;
    if (!had && forTeam.size >= PLACES) continue;
    if (!had) forTeam.set(r.league_team_id, { leagueId: r.league_id, team: r.team_name, forName: own ? null : r.display_name, own });
    else if (own) Object.assign(had, { own: true, forName: null });
    else if (!had.own && r.display_name && had.forName !== r.display_name) had.forName = had.forName ? `${had.forName}, ${r.display_name}` : r.display_name;
  }

  const leagueIds = [...places.map((p) => p.league_id), ...partnerLeague.map((p) => p.eventId)];
  const [tournaments, leagues, standings, teamLeagues] = await Promise.all([
    tournamentsByIds([...entries.map((e) => e.tournament_id), ...partnerEntries.map((p) => p.tournamentId)]),
    leaguesByIds(leagueIds),
    placeStandings([...rungs.map((p) => ({ playerId: p.id, ladderId: p.ladder_id })), ...partnerLadder.map((p) => ({ playerId: p.playerId, ladderId: p.eventId }))]),
    teamLeaguesByIds([...forTeam.values()].map((x) => x.leagueId)),
  ]);
  // The box of each place in its league's season being played, in one query.
  const boxed = [...places.map((p) => ({ id: p.id, league: p.league_id })), ...partnerLeague.map((p) => ({ id: p.playerId, league: p.eventId }))].flatMap((p) => {
    const season = leagues.get(p.league)?.current;
    return season?.status === "running" ? [{ season: season.id, player: p.id }] : [];
  });
  const boxes = new Map<number, number>();
  if (boxed.length > 0) {
    const rows = (await db
      .prepare(`SELECT player_id, box_no FROM league_places WHERE withdrawn_at IS NULL AND (season_id, player_id) IN (${boxed.map(() => "(?, ?)").join(", ")})`)
      .all(...boxed.flatMap((b) => [b.season, b.player]))) as { player_id: number; box_no: number }[];
    for (const r of rows) boxes.set(r.player_id, r.box_no);
  }

  const out: MyCompetition[] = [];
  const today = todayISO();
  const tournamentRows = [
    ...entries.map((e) => ({ key: e.id, tournamentId: e.tournament_id, waitlisted: e.status === "waitlisted", forName: e.participant_id !== null ? e.display_name : null, asPartner: false })),
    ...partnerEntries.map((p) => ({ key: p.entryId, tournamentId: p.tournamentId, waitlisted: false, forName: p.childName, asPartner: true })),
  ];
  for (const e of tournamentRows) {
    const t = tournaments.get(e.tournamentId);
    if (!t || !["open", "closed", "drawn"].includes(t.status)) continue;
    const s = tournamentStatus(t, today);
    if (s.state === "finished" || s.state === "cancelled") continue;
    const place: CompetitionPlace =
      s.state === "in_progress"
        ? { kind: "playing", ends: t.endsOn }
        : e.waitlisted
          ? { kind: "waitlisted", closes: s.dateIs === "closes" ? s.date : null }
          : s.dateIs === "closes" && s.date
            ? { kind: "entered", closes: s.date }
            : { kind: "starts", on: t.startsOn };
    out.push({ key: `tournament-${e.key}`, kind: "tournament", id: t.id, name: t.name, venueName: t.venueName, sport: t.sport, forName: e.forName, asPartner: e.asPartner, link: `/tournaments/${t.id}`, place });
  }
  const leagueRows = [
    ...places.map((p) => ({ id: p.id, leagueId: p.league_id, forName: p.participant_id !== null ? p.name : null, asPartner: false })),
    // A partner is never shown the holder's (perhaps a child's) name.
    ...partnerLeague.map((p) => ({ id: p.playerId, leagueId: p.eventId, forName: null, asPartner: true })),
  ];
  for (const p of leagueRows) {
    const l = leagues.get(p.leagueId);
    if (!l || l.status !== "running") continue;
    let place: CompetitionPlace = { kind: "signed_up" };
    if (l.current?.status === "forming") place = { kind: "season_starts", season: l.current.number, on: l.current.startsOn };
    else if (l.current?.status === "running") place = { kind: "in_box", box: boxes.get(p.id) ?? null, ends: l.current.endsOn };
    out.push({ key: `league-${p.id}`, kind: "league", id: l.id, name: l.name, venueName: l.venueName, sport: l.sport, forName: p.forName, asPartner: p.asPartner, link: `/leagues/${l.id}`, place });
  }
  const ladderRows = [
    ...rungs.map((p) => ({ id: p.id, forName: p.participant_id !== null ? p.name : null, asPartner: false })),
    ...partnerLadder.map((p) => ({ id: p.playerId, forName: null, asPartner: true })),
  ];
  for (const p of ladderRows) {
    const at = standings.get(p.id);
    if (!at || at.ladder.status !== "open") continue;
    const place: CompetitionPlace =
      at.rank === null
        ? { kind: "on_ladder" }
        : // A partner answers no challenge and makes none: that is the holder's.
          { kind: "ranked", rank: at.rank, of: at.ladder.players, canChallenge: at.frozenUntil || p.asPartner ? 0 : at.canChallenge, frozenUntil: at.frozenUntil };
    out.push({ key: `ladder-${p.id}`, kind: "ladder", id: at.ladder.id, name: at.ladder.name, venueName: at.ladder.venueName, sport: at.ladder.sport, forName: p.forName, asPartner: p.asPartner, link: `/ladders/${at.ladder.id}`, place });
  }
  for (const [leagueTeamId, x] of forTeam) {
    const l = teamLeagues.get(x.leagueId);
    if (!l || (l.status !== "forming" && l.status !== "scheduled")) continue;
    const place: CompetitionPlace = l.status === "forming" ? { kind: "team_entered", team: x.team, starts: l.startsOn } : { kind: "team_playing", team: x.team, ends: l.endsOn };
    out.push({ key: `team_league-${leagueTeamId}`, kind: "team_league", id: l.id, name: l.name, venueName: l.venueName, sport: l.sport as Sport, forName: x.forName, asPartner: false, link: `/team-leagues/${l.id}`, place });
  }
  return out;
}

/** When an item is: its deadline where it has one, else its day; what has neither after what has one. */
const dayOf = (i: PlayItem) => i.dueDate ?? i.date ?? "9999-12-31";
const minuteOf = (i: PlayItem) => (i.dueDate ? (i.dueMin ?? 24 * 60) : (i.startMin ?? 24 * 60));
/** Soonest first. */
const byDay = (a: PlayItem, b: PlayItem) => dayOf(a).localeCompare(dayOf(b)) || minuteOf(a) - minuteOf(b) || a.key.localeCompare(b.key);

/**
 * A person's "Your play": what needs their answer first, soonest first, then what comes next (the next game, match and
 * team fixture), at most `PLAY_DASHBOARD_MAX` in all; what they wait on others for, apart; their places in competitions.
 * Empty when nothing waits and nothing is arranged.
 */
/** The last game the person hosted that is over (before today, within AGAIN_DAYS), not called off: one row. */
async function lastHosted(personId: number): Promise<PlayDashboard["lastHosted"]> {
  const today = todayISO();
  const row = (await getDb()
    .prepare(
      `SELECT ${GAME_COLUMNS} FROM ${GAME_FROM}
        WHERE g.host_id = ? AND g.status <> 'cancelled' AND b.status = 'confirmed' AND b.class_id IS NULL AND b.date < ? AND b.date >= ?
        ORDER BY b.date DESC, b.start_min DESC, g.id DESC LIMIT 1`
    )
    .get(personId, today, addDays(today, -AGAIN_DAYS))) as GameRow | undefined;
  return row ? { gameId: Number(row.id), sport: row.sport, venueName: row.venue_name, date: row.date } : null;
}

export async function playDashboard(personId: number): Promise<PlayDashboard> {
  const [games, competitions, groups, places, hosted] = await Promise.all([
    gameItems(personId),
    competitionItems(personId),
    groupItems(personId),
    myCompetitions(personId),
    lastHosted(personId),
  ]);
  const all = [...games.items, ...competitions.items, ...groups];
  const attention = all.filter((i) => i.attention).sort(byDay);
  const next = all.filter((i) => !i.attention).sort(byDay);
  const items = [...attention, ...next];
  return {
    items: items.slice(0, PLAY_DASHBOARD_MAX),
    more: items.length > PLAY_DASHBOARD_MAX,
    waiting: [...games.waiting, ...competitions.waiting].sort(byDay).slice(0, PLAY_DASHBOARD_MAX),
    competitions: places,
    hasMatches: competitions.any,
    ...(hosted ? { lastHosted: hosted } : {}),
  };
}
