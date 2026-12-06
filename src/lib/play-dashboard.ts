import { getDb } from "./db";
import type { Phrase } from "./i18n";
import { hoursOf } from "./interval";
import { myMatches, type MyMatch } from "./my-matches";
import { addDays, isPastSlot, todayISO } from "./time";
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
 * - Groups (lib/groups.ts): a group's standing invitation to them, and, for an organiser, people asking to join.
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
  | "result_to_confirm"
  | "challenge_to_answer"
  | "match_to_arrange"
  | "result_to_report"
  | "group_invitation"
  | "group_requests"
  | "next_game"
  | "next_match"
  | "next_fixture";

export interface PlayItem {
  /** Unique in the list. */
  key: string;
  kind: PlayItemKind;
  /** The words, as a phrase and its variables: `t(item.label, item.vars)`. */
  label: Phrase;
  vars: Record<string, string | number>;
  /** The page it is answered or seen on. */
  link: string;
  /** Its day (the venue's), or the day it is due by; null where there is neither. */
  date: string | null;
  /** Minutes of that day it starts, where known. */
  startMin: number | null;
  sport: Sport | null;
  /** The person the account acts for that it is about (their name, to this account only), or null for its own. */
  forName: string | null;
  /** Needs an answer from them (`true`), or is only what comes next. */
  attention: boolean;
}

export interface PlayDashboard {
  items: PlayItem[];
  /** Some were left out to keep it short: the full lists are on the pages linked. */
  more: boolean;
}

/** Most items shown, and most rows any one query reads. */
export const PLAY_DASHBOARD_MAX = 8;
const ROWS = 5;

const LABEL: Record<PlayItemKind, Phrase> = {
  game_invitation: "pdash.gameInvitation",
  game_offer: "pdash.gameOffer",
  join_requests: "pdash.joinRequests",
  result_to_confirm: "pdash.resultToConfirm",
  challenge_to_answer: "pdash.challengeToAnswer",
  match_to_arrange: "pdash.matchToArrange",
  result_to_report: "pdash.resultToReport",
  group_invitation: "pdash.groupInvitation",
  group_requests: "pdash.groupRequests",
  next_game: "pdash.nextGame",
  next_match: "pdash.nextMatch",
  next_fixture: "pdash.nextFixture",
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

function gameItem(kind: PlayItemKind, r: GameRow, attention: boolean, vars: Record<string, string | number> = {}): PlayItem {
  return {
    key: `${kind}-${r.id}`,
    kind,
    label: LABEL[kind],
    vars: { venue: r.venue_name, ...vars },
    link: `/games?game=${r.id}`,
    date: r.date,
    startMin: r.start_min,
    sport: r.sport,
    forName: null,
    attention,
  };
}

async function gameItems(personId: number): Promise<PlayItem[]> {
  const db = getDb();
  const since = addDays(todayISO(), -1);
  const order = `ORDER BY COALESCE(g.was_date, b.date), COALESCE(g.was_start_min, b.start_min), g.id LIMIT ${ROWS}`;
  const [next, invited, offered, asking] = await Promise.all([
    // The next game they host or have a place in.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS} FROM ${GAME_FROM}
          WHERE g.status <> 'cancelled' AND b.status = 'confirmed' AND COALESCE(g.was_date, b.date) >= ?
            AND (g.host_id = ? OR EXISTS (SELECT 1 FROM open_game_players p WHERE p.game_id = g.id AND p.user_id = ? AND p.status = 'accepted'))
          ${order}`
      )
      .all(since, personId, personId) as Promise<GameRow[]>,
    // Invited, the invitation still standing.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS} FROM ${GAME_FROM} JOIN open_game_players p ON p.game_id = g.id
          WHERE p.user_id = ? AND p.status = 'invited' AND (p.expires_at IS NULL OR p.expires_at >= datetime('now'))
            AND g.status = 'open' AND COALESCE(g.was_date, b.date) >= ?
          ${order}`
      )
      .all(personId, since) as Promise<GameRow[]>,
    // A place freed and offered to them from the waiting list, while the offer stands.
    db
      .prepare(
        `SELECT ${GAME_COLUMNS} FROM ${GAME_FROM} JOIN open_game_players p ON p.game_id = g.id
          WHERE p.user_id = ? AND p.status = 'offered' AND p.expires_at >= datetime('now')
            AND g.status = 'open' AND COALESCE(g.was_date, b.date) >= ?
          ${order}`
      )
      .all(personId, since) as Promise<GameRow[]>,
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
  ]);
  const out: PlayItem[] = [];
  for (const r of toCome(invited)) out.push(gameItem("game_invitation", r, true));
  for (const r of toCome(offered)) out.push(gameItem("game_offer", r, true));
  for (const r of toCome(asking)) out.push(gameItem("join_requests", r, true, { n: Number(r.asking) }));
  const first = toCome(next)[0];
  if (first) out.push(gameItem("next_game", first, false));
  return out;
}

function matchItem(kind: PlayItemKind, m: MyMatch, attention: boolean): PlayItem {
  const by = "by" in m.action && m.action.by ? m.action.by.slice(0, 10) : null;
  return {
    key: `${kind}-${m.key}`,
    kind,
    label: LABEL[kind],
    vars: { event: m.event, venue: m.venueName },
    link: m.link,
    date: m.date ?? by,
    startMin: m.startMin,
    sport: null,
    forName: m.forName,
    attention,
  };
}

/** What waits on them in competitions, and the next match and fixture (myMatches: soonest first). */
async function competitionItems(personId: number): Promise<PlayItem[]> {
  const matches = await myMatches(personId);
  const out: PlayItem[] = [];
  let nextMatch = false;
  let nextFixture = false;
  for (const m of matches) {
    const a = m.action.kind;
    if (a === "confirm") out.push(matchItem("result_to_confirm", m, true));
    else if (a === "respond") out.push(matchItem("challenge_to_answer", m, true));
    else if (a === "arrange") out.push(matchItem("match_to_arrange", m, true));
    else if (a === "report") out.push(matchItem("result_to_report", m, true));
    else if (a === "play" && m.kind === "team_league" && !nextFixture) {
      nextFixture = true;
      out.push(matchItem("next_fixture", m, false));
    } else if (a === "play" && m.kind !== "team_league" && !nextMatch) {
      nextMatch = true;
      out.push(matchItem("next_match", m, false));
    }
  }
  return out;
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
    sport: g.sport,
    forName: null,
    attention: true,
  });
  return [...invited.map((g) => item("group_invitation", g)), ...asking.map((g) => item("group_requests", g, { n: Number(g.asking) }))];
}

/** Soonest first; what has no day after what has one. */
const byDay = (a: PlayItem, b: PlayItem) =>
  (a.date ?? "9999-12-31").localeCompare(b.date ?? "9999-12-31") || (a.startMin ?? 24 * 60) - (b.startMin ?? 24 * 60) || a.key.localeCompare(b.key);

/**
 * A person's "Your play": what needs their answer first, soonest first, then what comes next (the next game, match and
 * team fixture), at most `PLAY_DASHBOARD_MAX` in all. Empty when nothing waits and nothing is arranged.
 */
export async function playDashboard(personId: number): Promise<PlayDashboard> {
  const [games, competitions, groups] = await Promise.all([gameItems(personId), competitionItems(personId), groupItems(personId)]);
  const all = [...games, ...competitions, ...groups];
  const attention = all.filter((i) => i.attention).sort(byDay);
  const next = all.filter((i) => !i.attention).sort(byDay);
  const items = [...attention, ...next];
  return { items: items.slice(0, PLAY_DASHBOARD_MAX), more: items.length > PLAY_DASHBOARD_MAX };
}
