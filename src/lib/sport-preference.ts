import { preferredSport, type PlayerPreferences } from "./player-preferences";
import { getDb } from "./db";
import { PLAY_SPORT_ALL, readPlaySportCookie } from "./play-sport-cookie";
import { addDays, todayISO } from "./time";
import type { Sport } from "./types";

export { PLAY_SPORT_ALL, PLAY_SPORT_COOKIE, PLAY_SPORT_COOKIE_DAYS, playSportCookie, readPlaySportCookie } from "./play-sport-cookie";

/**
 * The sport Play and Games open on (docs/features/matchmaking.md#the-sport-play-and-games-open-on),
 * decided on the server so the page is drawn once, with nothing switching after it loads:
 *
 * 1. the address (`?sport=`): a sport, or "all" (or empty) for all sports;
 * 2. the person's own recent play of the activity shown (`kind`; B122, the
 *    owner's decision of 11 December 2026, which changes D2): games from the
 *    games they joined or hosted and their court bookings, tournaments from
 *    their entries, leagues from their box-league and team-league places,
 *    ladders from their ladder places; at least `PLAY_KIND_MIN` times;
 * 3. their recent play over every activity together, once a sport is at
 *    least `PLAY_HISTORY_MIN` times (D2 as it was);
 * 4. the last sport they chose by hand on Play or Games (the `ms_play_sport`
 *    cookie, lib/play-sport-cookie.ts), or "all";
 * 5. all sports.
 *
 * Every candidate is checked against the sports the install offers there and
 * skipped if it is not one of them. Nothing is stored: there is no favourite
 * sport, and the history is read afresh each time, in one query for every
 * activity. It personalises where the page starts, never which sports are
 * offered.
 */

export type PlaySportSource = "url" | "activity" | "history" | "chosen" | "preferred" | "all";
/** `sport` null: all sports. */
export interface PlaySportDefault {
  sport: Sport | null;
  source: PlaySportSource;
}

/** The activities whose own recent play decides where their view starts: Play's four (components/play/play-hub.ts `PLAY_MODES`). */
export const PLAY_KINDS = ["games", "tournaments", "leagues", "ladders"] as const;
export type PlayKind = (typeof PLAY_KINDS)[number];

/** How far back the person's own play counts, in days (as lib/usual.ts looks back). */
export const PLAY_HISTORY_DAYS = 183;
/** How far ahead a game, booking or event already arranged counts, in days. */
export const PLAY_HISTORY_AHEAD_DAYS = 60;
/** How many times a sport must have been played, over every activity, to be "established". */
export const PLAY_HISTORY_MIN = 2;
/**
 * How many times a sport must have been played in one activity for that activity's view to start on it: twice for
 * games and courts, as over every activity; once for a competition, whose one entry or place is itself weeks of play.
 */
export const PLAY_KIND_MIN: Record<PlayKind, number> = { games: PLAY_HISTORY_MIN, tournaments: 1, leagues: 1, ladders: 1 };

export interface PlayedSport {
  sport: Sport;
  /** How many games, bookings and entries it is from. */
  times: number;
  /** The latest day among them. */
  latest: string;
}

/** A person's recent play: over every activity together (`all`), and each activity's own (`byKind`); most first. */
export interface RecentPlay {
  all: PlayedSport[];
  byKind: Record<PlayKind, PlayedSport[]>;
}

const mostFirst = (a: PlayedSport, b: PlayedSport) => b.times - a.times || b.latest.localeCompare(a.latest) || a.sport.localeCompare(b.sport);

/**
 * What a person has played lately, sport by sport and activity by activity, most first (the latest on a tie), at most
 * 20 of each: their own court bookings that were not cancelled (classes and lessons apart, and none made for somebody
 * they look after) and the games they joined (a game they host is its booking), counted as games; the tournaments they
 * entered themselves; the box leagues and team leagues they play in; and the ladders they are on. One pure read,
 * bounded in time and rows; `all` adds the activities together, as D2 always counted.
 */
export async function recentPlay(userId: number): Promise<RecentPlay> {
  const today = todayISO();
  const since = addDays(today, -PLAY_HISTORY_DAYS);
  const until = addDays(today, PLAY_HISTORY_AHEAD_DAYS);
  const rows = (await getDb()
    .prepare(
      `SELECT kind, sport, COUNT(*)::int AS times, MAX(day) AS latest FROM (
         SELECT 'games' AS kind, 'b' || b.id AS k, b.sport, b.date AS day FROM bookings b
          WHERE b.user_id = ? AND b.status = 'confirmed' AND b.class_id IS NULL AND b.coach_id IS NULL AND b.participant_id IS NULL
            AND b.date >= ? AND b.date <= ?
         UNION
         SELECT 'games' AS kind, 'b' || b.id AS k, b.sport, b.date AS day FROM open_game_players p
           JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id
          WHERE p.user_id = ? AND p.status = 'accepted' AND g.status <> 'cancelled' AND b.status = 'confirmed' AND b.date >= ? AND b.date <= ?
         UNION
         SELECT 'games' AS kind, 'b' || b.id AS k, b.sport, b.date AS day FROM open_games g JOIN bookings b ON b.id = g.booking_id
          WHERE g.host_id = ? AND g.status <> 'cancelled' AND b.status = 'confirmed' AND b.date >= ? AND b.date <= ?
         UNION
         SELECT 'tournaments' AS kind, 't' || e.id AS k, t.sport, t.starts_on AS day FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id
          WHERE e.user_id = ? AND e.participant_id IS NULL AND e.status <> 'withdrawn' AND t.status <> 'cancelled'
            AND t.ends_on >= ? AND t.starts_on <= ?
         UNION
         SELECT 'leagues' AS kind, 'l' || lp.id AS k, l.sport, substr(lp.joined_at, 1, 10) AS day FROM league_players lp JOIN leagues l ON l.id = lp.league_id
          WHERE lp.user_id = ? AND lp.participant_id IS NULL AND (lp.status = 'active' OR lp.left_at >= ?)
         UNION
         SELECT 'ladders' AS kind, 'd' || dp.id AS k, d.sport, substr(dp.joined_at, 1, 10) AS day FROM ladder_players dp JOIN ladders d ON d.id = dp.ladder_id
          WHERE dp.user_id = ? AND dp.participant_id IS NULL AND (dp.status = 'active' OR dp.left_at >= ?)
         UNION
         SELECT 'leagues' AS kind, 'x' || x.id AS k, tl.sport, tl.starts_on AS day FROM team_members m
           JOIN team_league_teams x ON x.team_id = m.team_id AND x.status = 'entered' JOIN team_leagues tl ON tl.id = x.league_id
          WHERE m.user_id = ? AND m.status = 'member' AND tl.ends_on >= ? AND tl.starts_on <= ?
       ) played
       GROUP BY kind, sport ORDER BY times DESC, latest DESC, sport LIMIT 200`
    )
    .all(
      userId, since, until,
      userId, since, until,
      userId, since, until,
      userId, since, until,
      userId, since,
      userId, since,
      userId, since, until
    )) as { kind: PlayKind; sport: Sport; times: number; latest: string }[];
  const byKind = Object.fromEntries(PLAY_KINDS.map((k) => [k, [] as PlayedSport[]])) as Record<PlayKind, PlayedSport[]>;
  const all = new Map<Sport, PlayedSport>();
  for (const r of rows) {
    const one = { sport: r.sport, times: Number(r.times), latest: r.latest };
    byKind[r.kind]?.push(one);
    const sum = all.get(r.sport);
    all.set(r.sport, sum ? { sport: r.sport, times: sum.times + one.times, latest: one.latest > sum.latest ? one.latest : sum.latest } : { ...one });
  }
  for (const k of PLAY_KINDS) byKind[k] = byKind[k].sort(mostFirst).slice(0, 20);
  return { all: [...all.values()].sort(mostFirst).slice(0, 20), byKind };
}

/** What a person has played lately over every activity together, most first (`recentPlay`'s `all`). */
export async function recentPlaySports(userId: number): Promise<PlayedSport[]> {
  return (await recentPlay(userId)).all;
}

/** The first of `played` that is offered and played at least `least` times; else null. */
function firstOffered(played: PlayedSport[], offered: ReadonlySet<Sport>, least: number): Sport | null {
  return played.find((p) => offered.has(p.sport) && p.times >= least)?.sport ?? null;
}

/** The sport a person has established lately, of those offered: the most played, at least `PLAY_HISTORY_MIN` times; else null. */
export async function establishedSport(userId: number, offered: readonly Sport[]): Promise<Sport | null> {
  const here = new Set(offered);
  if (here.size === 0) return null;
  return firstOffered(await recentPlaySports(userId), here, PLAY_HISTORY_MIN);
}

/**
 * Where Play and Games start, in the order above. `url` is the address's
 * `?sport=` (undefined or null: not given; "" or "all": all sports, chosen);
 * `viewerId` the signed-in person, if any; `cookie` the `ms_play_sport`
 * cookie's value; `offered` the sports offered where the page lists; `kind`
 * the activity shown (none: every activity together, as D2 was).
 */
export async function playSportDefault(input: {
  url?: string | null;
  viewerId?: number | null;
  cookie?: string | null;
  offered: readonly Sport[];
  kind?: PlayKind;
  preferences?: PlayerPreferences;
}): Promise<PlaySportDefault> {
  const offered = new Set(input.offered);
  if (input.url !== undefined && input.url !== null) {
    if (input.url.trim() === "" || input.url.trim() === PLAY_SPORT_ALL) return { sport: null, source: "url" };
    const asked = readPlaySportCookie(input.url);
    if (asked && offered.has(asked)) return { sport: asked, source: "url" };
  }
  const preferred = input.preferences && preferredSport(input.preferences, input.offered);
  if (preferred) return { sport: preferred, source: "preferred" };
  if (input.preferences?.enabled !== false && input.viewerId !== undefined && input.viewerId !== null && offered.size > 0) {
    const played = await recentPlay(input.viewerId);
    const own = input.kind && PLAY_KINDS.includes(input.kind) ? firstOffered(played.byKind[input.kind], offered, PLAY_KIND_MIN[input.kind]) : null;
    if (own) return { sport: own, source: "activity" };
    const usual = firstOffered(played.all, offered, PLAY_HISTORY_MIN);
    if (usual) return { sport: usual, source: "history" };
  }
  const chosen = readPlaySportCookie(input.cookie);
  if (chosen === PLAY_SPORT_ALL) return { sport: null, source: "chosen" };
  if (chosen && offered.has(chosen)) return { sport: chosen, source: "chosen" };
  return { sport: null, source: "all" };
}
