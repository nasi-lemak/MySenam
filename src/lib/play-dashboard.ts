import { getDb } from "./db";
import type { Phrase } from "./i18n";
import { hoursOf } from "./interval";
import { myMatches, type MyMatch } from "./my-matches";
import { ACTS_FOR } from "./participants";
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
 * - Their places in competitions (`myCompetitions`): tournament entries, box-league places and ladder places, with
 *   where each stands and what comes next.
 *   An invitation sent by email is a token for an address, never looked up against accounts (ADR 0080), so it is
 *   not listed here, as a team's or a doubles partner's is not.
 *
 * Nobody else is named: no opponent, no player asking; a child the account acts for is named to it alone (`forName`).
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
  | { kind: "on_ladder" };

export interface MyCompetition {
  /** "tournament-12": unique in the list. */
  key: string;
  kind: "tournament" | "league" | "ladder";
  /** The competition's id (its page is `link`). */
  id: number;
  name: string;
  venueName: string;
  sport: Sport;
  /** A child this account acts for whose place it is (their name, to this account only), or null for its own. */
  forName: string | null;
  link: string;
  place: CompetitionPlace;
}

export interface PlayDashboard {
  items: PlayItem[];
  /** Some were left out to keep it short: the full lists are on the pages linked. */
  more: boolean;
  /** What they wait on others for: a request to join, a result the other side is to confirm, a share owed at the venue. */
  waiting: PlayItem[];
  /** Their current places in tournaments, box leagues and ladders. */
  competitions: MyCompetition[];
  /** Whether the account page's *Your matches* has anything (so a link to it never leads to nothing). */
  hasMatches: boolean;
}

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
    link: `/games?game=${r.id}`,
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
        `SELECT ${GAME_COLUMNS}, g.host_id, g.share::float AS share, mp.paid_at IS NOT NULL AS paid,
                EXISTS (SELECT 1 FROM venue_payment_accounts a WHERE a.venue_id = v.id AND a.enabled = 1) AS pay_online
           FROM ${GAME_FROM} LEFT JOIN open_game_players mp ON mp.game_id = g.id AND mp.user_id = ? AND mp.status = 'accepted'
          WHERE g.status <> 'cancelled' AND b.status = 'confirmed' AND COALESCE(g.was_date, b.date) >= ?
            AND (g.host_id = ? OR mp.id IS NOT NULL)
          ${order}`
      )
      .all(personId, since, personId) as Promise<(GameRow & { host_id: number; share: number; paid: boolean; pay_online: boolean })[]>,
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
  if (coming[0]) items.push(gameItem("next_game", coming[0], false));

  const waiting: PlayItem[] = [];
  for (const r of toCome(asked)) waiting.push(gameItem(r.status === "requested" ? "game_asked" : "game_waitlisted", r, false));
  // The share they owe for the next game they play in (not host), unpaid: online or at the venue's counter.
  const owed = coming.find((r) => r.host_id !== personId && !r.paid && Number(r.share) > 0);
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
    forName: m.forName,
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
    } else if (a === "play" && m.kind !== "team_league" && !nextMatch) {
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
 * one still to finish, each box-league place not left in a league still running, each ladder place on an open ladder;
 * their own, and those held for a child they act for (named to them alone). Each read through the competition's own
 * functions (`tournamentById` and `tournamentStatus`, `leagueById`, the ladders' `myPlaces`), as its page reads it.
 */
export async function myCompetitions(personId: number): Promise<MyCompetition[]> {
  const db = getDb();
  const [{ tournamentById }, { leagueById }, { ladderById, myPlaces }, { tournamentStatus }] = await Promise.all([
    import("./tournaments"),
    import("./leagues"),
    import("./ladders"),
    import("./competition-status"),
  ]);
  const [entries, places, rungs] = await Promise.all([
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
        `SELECT DISTINCT lp.ladder_id FROM ladder_players lp JOIN ladders l ON l.id = lp.ladder_id LEFT JOIN participants p ON p.id = lp.participant_id
          WHERE lp.user_id = ? AND lp.status = 'active' AND l.status = 'open' AND (lp.participant_id IS NULL OR ${ACTS_FOR("p")})
          ORDER BY lp.ladder_id LIMIT ${PLACES}`
      )
      .all(personId, personId, personId) as Promise<{ ladder_id: number }[]>,
  ]);
  const out: MyCompetition[] = [];
  const today = todayISO();
  for (const e of entries) {
    const t = await tournamentById(e.tournament_id);
    if (!t) continue;
    const s = tournamentStatus(t, today);
    const place: CompetitionPlace =
      s.state === "in_progress"
        ? { kind: "playing", ends: t.endsOn }
        : e.status === "waitlisted"
          ? { kind: "waitlisted", closes: s.dateIs === "closes" ? s.date : null }
          : s.dateIs === "closes" && s.date
            ? { kind: "entered", closes: s.date }
            : { kind: "starts", on: t.startsOn };
    if (s.state === "finished" || s.state === "cancelled") continue;
    out.push({ key: `tournament-${e.id}`, kind: "tournament", id: t.id, name: t.name, venueName: t.venueName, sport: t.sport, forName: e.participant_id !== null ? e.display_name : null, link: `/tournaments/${t.id}`, place });
  }
  for (const p of places) {
    const l = await leagueById(p.league_id);
    if (!l || l.status !== "running") continue;
    let place: CompetitionPlace = { kind: "signed_up" };
    if (l.current?.status === "forming") place = { kind: "season_starts", season: l.current.number, on: l.current.startsOn };
    else if (l.current?.status === "running") {
      const box = (await db.prepare("SELECT box_no FROM league_places WHERE season_id = ? AND player_id = ? AND withdrawn_at IS NULL").get(l.current.id, p.id)) as { box_no: number } | undefined;
      place = { kind: "in_box", box: box?.box_no ?? null, ends: l.current.endsOn };
    }
    out.push({ key: `league-${p.id}`, kind: "league", id: l.id, name: l.name, venueName: l.venueName, sport: l.sport, forName: p.participant_id !== null ? p.name : null, link: `/leagues/${l.id}`, place });
  }
  for (const { ladder_id } of rungs) {
    const ladder = await ladderById(ladder_id);
    if (!ladder || ladder.status !== "open") continue;
    // A team's place, captained, is the team's (on its own page); a pair's partner's is the holder's to show.
    for (const p of (await myPlaces(personId, ladder_id)).filter((x) => !x.asPartner)) {
      const place: CompetitionPlace =
        p.rank === null
          ? { kind: "on_ladder" }
          : { kind: "ranked", rank: p.rank, of: ladder.players, canChallenge: p.frozenUntil ? 0 : p.targets.filter((x) => x.not === null).length, frozenUntil: p.frozenUntil };
      out.push({ key: `ladder-${p.playerId}`, kind: "ladder", id: ladder.id, name: ladder.name, venueName: ladder.venueName, sport: ladder.sport, forName: p.participantId !== null ? p.name : null, link: `/ladders/${ladder.id}`, place });
    }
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
export async function playDashboard(personId: number): Promise<PlayDashboard> {
  const [games, competitions, groups, places] = await Promise.all([gameItems(personId), competitionItems(personId), groupItems(personId), myCompetitions(personId)]);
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
  };
}
