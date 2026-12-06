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
 * 2. the person's own recent play: the sport they played most over the last
 *    half year, games joined or hosted, competitions entered and courts
 *    booked, once it is at least `PLAY_HISTORY_MIN` times;
 * 3. the last sport they chose by hand on Play or Games (the `ms_play_sport`
 *    cookie, lib/play-sport-cookie.ts), or "all";
 * 4. all sports.
 *
 * Every candidate is checked against the sports the install offers there and
 * skipped if it is not one of them. Nothing is stored: there is no favourite
 * sport, and the history is read afresh each time. It personalises where the
 * page starts, never which sports are offered.
 */

export type PlaySportSource = "url" | "history" | "chosen" | "all";
/** `sport` null: all sports. */
export interface PlaySportDefault {
  sport: Sport | null;
  source: PlaySportSource;
}

/** How far back the person's own play counts, in days (as lib/usual.ts looks back). */
export const PLAY_HISTORY_DAYS = 183;
/** How far ahead a game, booking or event already arranged counts, in days. */
export const PLAY_HISTORY_AHEAD_DAYS = 60;
/** How many times a sport must have been played to be "established". */
export const PLAY_HISTORY_MIN = 2;

export interface PlayedSport {
  sport: Sport;
  /** How many games, bookings and entries it is from. */
  times: number;
  /** The latest day among them. */
  latest: string;
}

/**
 * What a person has played lately, sport by sport, most first (the latest on
 * a tie), at most 20: their own court bookings that were not cancelled
 * (classes and lessons apart, and none made for somebody they look after),
 * the games they joined (a game they host is its booking), and the
 * tournaments, box leagues, ladders and team leagues they entered themselves.
 * A pure read, bounded in time and rows.
 */
export async function recentPlaySports(userId: number): Promise<PlayedSport[]> {
  const today = todayISO();
  const since = addDays(today, -PLAY_HISTORY_DAYS);
  const until = addDays(today, PLAY_HISTORY_AHEAD_DAYS);
  const rows = (await getDb()
    .prepare(
      `SELECT sport, COUNT(*)::int AS times, MAX(day) AS latest FROM (
         SELECT 'b' || b.id AS k, b.sport, b.date AS day FROM bookings b
          WHERE b.user_id = ? AND b.status = 'confirmed' AND b.class_id IS NULL AND b.coach_id IS NULL AND b.participant_id IS NULL
            AND b.date >= ? AND b.date <= ?
         UNION
         SELECT 'b' || b.id AS k, b.sport, b.date AS day FROM open_game_players p
           JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id
          WHERE p.user_id = ? AND p.status = 'accepted' AND g.status <> 'cancelled' AND b.status = 'confirmed' AND b.date >= ? AND b.date <= ?
         UNION
         SELECT 'b' || b.id AS k, b.sport, b.date AS day FROM open_games g JOIN bookings b ON b.id = g.booking_id
          WHERE g.host_id = ? AND g.status <> 'cancelled' AND b.status = 'confirmed' AND b.date >= ? AND b.date <= ?
         UNION
         SELECT 't' || e.id AS k, t.sport, t.starts_on AS day FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id
          WHERE e.user_id = ? AND e.participant_id IS NULL AND e.status <> 'withdrawn' AND t.status <> 'cancelled'
            AND t.ends_on >= ? AND t.starts_on <= ?
         UNION
         SELECT 'l' || lp.id AS k, l.sport, substr(lp.joined_at, 1, 10) AS day FROM league_players lp JOIN leagues l ON l.id = lp.league_id
          WHERE lp.user_id = ? AND lp.participant_id IS NULL AND (lp.status = 'active' OR lp.left_at >= ?)
         UNION
         SELECT 'd' || dp.id AS k, d.sport, substr(dp.joined_at, 1, 10) AS day FROM ladder_players dp JOIN ladders d ON d.id = dp.ladder_id
          WHERE dp.user_id = ? AND dp.participant_id IS NULL AND (dp.status = 'active' OR dp.left_at >= ?)
         UNION
         SELECT 'x' || x.id AS k, tl.sport, tl.starts_on AS day FROM team_members m
           JOIN team_league_teams x ON x.team_id = m.team_id AND x.status = 'entered' JOIN team_leagues tl ON tl.id = x.league_id
          WHERE m.user_id = ? AND m.status = 'member' AND tl.ends_on >= ? AND tl.starts_on <= ?
       ) played
       GROUP BY sport ORDER BY times DESC, latest DESC, sport LIMIT 20`
    )
    .all(
      userId, since, until,
      userId, since, until,
      userId, since, until,
      userId, since, until,
      userId, since,
      userId, since,
      userId, since, until
    )) as { sport: Sport; times: number; latest: string }[];
  return rows.map((r) => ({ sport: r.sport, times: Number(r.times), latest: r.latest }));
}

/** The sport a person has established lately, of those offered: the most played, at least `PLAY_HISTORY_MIN` times; else null. */
export async function establishedSport(userId: number, offered: readonly Sport[]): Promise<Sport | null> {
  const here = new Set(offered);
  if (here.size === 0) return null;
  return (await recentPlaySports(userId)).find((p) => here.has(p.sport) && p.times >= PLAY_HISTORY_MIN)?.sport ?? null;
}

/**
 * Where Play and Games start, in the order above. `url` is the address's
 * `?sport=` (undefined or null: not given; "" or "all": all sports, chosen);
 * `viewerId` the signed-in person, if any; `cookie` the `ms_play_sport`
 * cookie's value; `offered` the sports offered where the page lists.
 */
export async function playSportDefault(input: {
  url?: string | null;
  viewerId?: number | null;
  cookie?: string | null;
  offered: readonly Sport[];
}): Promise<PlaySportDefault> {
  const offered = new Set(input.offered);
  if (input.url !== undefined && input.url !== null) {
    if (input.url.trim() === "" || input.url.trim() === PLAY_SPORT_ALL) return { sport: null, source: "url" };
    const asked = readPlaySportCookie(input.url);
    if (asked && offered.has(asked)) return { sport: asked, source: "url" };
  }
  if (input.viewerId !== undefined && input.viewerId !== null) {
    const usual = await establishedSport(input.viewerId, input.offered);
    if (usual) return { sport: usual, source: "history" };
  }
  const chosen = readPlaySportCookie(input.cookie);
  if (chosen === PLAY_SPORT_ALL) return { sport: null, source: "chosen" };
  if (chosen && offered.has(chosen)) return { sport: chosen, source: "chosen" };
  return { sport: null, source: "all" };
}
