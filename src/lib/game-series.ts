import { getDb } from "./db";
import { hoursOf } from "./interval";
import { venueZoneOf } from "./zones";
import { addDays, isPastSlot, todayISO } from "./time";
import { aheadFor, seriesWeeks } from "./house-rules";
import { cancelGame, gameById, gamesByIds, invitePlayer, openGame, type Level, type OpenGame, type Visibility } from "./games";
import type { Intensity } from "./player-profiles";
import { groupForRollCall, NOT_YOUR_GROUP, sendDueRollCalls } from "./roll-call";
import type { Who } from "./who";

/**
 * A weekly game: the host's own weekly booking (a booking series,
 * bookings.series_code), with an open game on each of its dates.
 *
 * Nothing here holds a court. A date the host has a booking for gets a game;
 * a date without one has none, and the series never books anything itself.
 * A weekly booking runs a few weeks at most, and each one booked is a booking
 * series of its own; the host carries the weekly game on into the next one
 * (carryOn), which keeps its settings and its group, and the weekly game
 * offers the booking to make (nextWeeks): the same court and time, from the
 * week after its last date. A date of a booking series it holds that had no
 * game (held until paid, say) gets one from the scheduler once it can
 * (extendSeries). Cancelling one date's booking calls off that date's game
 * only, as for any game.
 *
 * Players are never carried from one week to the next without being asked:
 * the host can invite last week's players to this week's game, and each says
 * yes or no as to any invitation. Or the host ties the weekly game to one of
 * their community groups, and each week's game sends the group a roll call
 * once it is near, each member answering in or out (lib/roll-call.ts).
 */

export interface Series {
  id: number;
  hostId: number;
  bookingSeriesCode: string;
  title: string | null;
  status: "active" | "ended";
  /** The group each week's roll call goes to; null: none. */
  group: { id: number; name: string } | null;
  games: OpenGame[];
  /** The booking that would carry it on: the same court and time from the week after its last date (nextWeeks). */
  next?: NextWeeks | null;
  /** One of the host's weekly bookings, not yet any weekly game's, that fits that: its first booking's code. */
  carryOn?: string | null;
}

/**
 * The booking that carries a weekly game on: `weeks` more of the same court and time, from `date`, the week after its
 * last date. `link` opens the venue page with that chosen (and the weeks), once `date` is within how far ahead the host
 * may book there; until then it is null and `from` says the day it can be booked.
 */
export interface NextWeeks {
  date: string;
  weeks: number;
  link: string | null;
  from: string | null;
}

/** A host's weekly booking that is not yet any weekly game's: what can be carried on into, or started as one. */
export interface WeeklyBooking {
  /** Its first booking still to come. */
  code: string;
  seriesCode: string;
  date: string;
  dates: number;
  venueName: string;
  courtName: string;
  startHour: number;
}

/** How long after its last date a weekly game that has run out is still shown, to carry it on. */
export const RUN_OUT_DAYS = 14;

export type SeriesSettings = {
  spots: number;
  level: Level | null;
  share: number;
  autoAccept: boolean;
  note?: string;
  who?: Who;
  visibility?: Visibility;
  waitlist?: boolean;
  intensity?: Intensity;
  adultsOnly?: boolean;
  /** Each date's title, format and what to bring (lib/game-details.ts); the weekly game's title is its dates' title too. */
  title?: string | null;
  format?: string | null;
  equipment?: string[];
};

/** The booking series a weekly game holds (game_series_codes), as SQL: one parameter, the weekly game. */
const CODES_OF = "SELECT UPPER(booking_series_code) FROM game_series_codes WHERE series_id = ?";

/** The upcoming confirmed bookings of every booking series a weekly game holds, soonest first. */
async function seriesBookings(seriesId: number): Promise<{ id: number; code: string; date: string; start_min: number; time_zone: string | null; lat: number | null; lng: number | null }[]> {
  return (await getDb()
    .prepare(
      `SELECT b.id, b.code, b.date, b.start_min, v.time_zone, v.lat, v.lng FROM bookings b
         JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE UPPER(b.series_code) IN (${CODES_OF}) AND b.status = 'confirmed' AND b.date >= ? ORDER BY b.date, b.start_min`
    )
    .all(seriesId, todayISO())) as { id: number; code: string; date: string; start_min: number; time_zone: string | null; lat: number | null; lng: number | null }[];
}

/** Whether a booking series is already a weekly game's, the one it was started on or one carried on into. */
async function inAWeeklyGame(code: string): Promise<boolean> {
  return Boolean(await getDb().prepare("SELECT 1 FROM game_series_codes WHERE UPPER(booking_series_code) = UPPER(?)").get(code));
}

async function settingsOf(seriesId: number): Promise<SeriesSettings | null> {
  // The newest game in the series carries its settings forward.
  const g = (await getDb()
    .prepare("SELECT id FROM open_games WHERE series_id = ? ORDER BY id DESC LIMIT 1")
    .get(seriesId)) as { id: number } | undefined;
  const game = g ? await gameById(g.id) : null;
  if (!game) return null;
  return {
    spots: game.spots,
    level: game.level,
    share: game.share,
    autoAccept: game.autoAccept,
    note: game.note ?? undefined,
    who: game.who,
    visibility: game.visibility,
    waitlist: game.waitlist,
    intensity: game.intensity,
    adultsOnly: game.adultsOnly,
    title: game.title ?? null,
    format: game.format ?? null,
    equipment: game.equipment ?? [],
  };
}

/** Open a game on every upcoming date of the series that has none yet. */
async function openMissing(
  seriesId: number,
  hostId: number,
  settings: SeriesSettings,
  groupId: number | null
): Promise<{ opened: number; skipped: { date: string; reason: string }[] }> {
  let opened = 0;
  const skipped: { date: string; reason: string }[] = [];
  // A group the host has since left, or that closed, gets no roll call: the dates are still opened.
  const group = groupId === null ? null : await groupForRollCall(hostId, groupId);
  for (const b of await seriesBookings(seriesId)) {
    if (isPastSlot(b.date, hoursOf(b.start_min), venueZoneOf(b))) continue;
    if (await getDb().prepare("SELECT 1 FROM open_games WHERE booking_id = ?").get(b.id)) continue;
    const made = await openGame(hostId, { ...settings, bookingCode: b.code, seriesId, rollCallGroupId: group?.id ?? null });
    if (made.ok) opened++;
    else skipped.push({ date: b.date, reason: made.error });
  }
  return { opened, skipped };
}

/**
 * Make one of the host's weekly bookings a weekly game: a game on each of its
 * upcoming dates with these settings. Dates that cannot take one (held until
 * paid, already a game) are skipped and said.
 */
export async function startSeries(
  hostId: number,
  input: SeriesSettings & { bookingCode: string; title?: string; groupId?: number | null }
): Promise<{ ok: true; series: Series; skipped: { date: string; reason: string }[] } | { ok: false; error: string; status?: number }> {
  const db = getDb();
  const groupId = input.groupId ?? null;
  if (groupId !== null && !(await groupForRollCall(hostId, groupId))) return { ok: false, error: NOT_YOUR_GROUP, status: 404 };
  const booking = (await db.prepare("SELECT user_id, series_code FROM bookings WHERE UPPER(code) = UPPER(?)").get(input.bookingCode.trim())) as
    | { user_id: number | null; series_code: string | null }
    | undefined;
  if (!booking || booking.user_id !== hostId) return { ok: false, error: "That is not one of your bookings.", status: 404 };
  if (!booking.series_code) return { ok: false, error: "That booking does not repeat. Book the court weekly first, then make it a weekly game." };
  if (await inAWeeklyGame(booking.series_code)) return { ok: false, error: ALREADY_WEEKLY };
  const made = await db
    .prepare("INSERT INTO game_series (host_id, booking_series_code, title, group_id) VALUES (?, ?, ?, ?)")
    .run(hostId, booking.series_code, input.title?.trim().slice(0, 80) || null, groupId);
  const seriesId = made.lastInsertRowid!;
  // One booking series in one weekly game: the unique index settles two hosts' tabs racing.
  const held = await db
    .prepare("INSERT INTO game_series_codes (series_id, booking_series_code) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING id")
    .get(seriesId, booking.series_code);
  if (!held) {
    await db.prepare("DELETE FROM game_series WHERE id = ?").run(seriesId);
    return { ok: false, error: ALREADY_WEEKLY };
  }
  const { opened, skipped } = await openMissing(seriesId, hostId, input, groupId);
  if (opened === 0) {
    await db.prepare("DELETE FROM game_series WHERE id = ?").run(seriesId);
    return { ok: false, error: skipped[0]?.reason ?? "None of those bookings is still to come." };
  }
  // This week's roll call, if this week's game is already near.
  if (groupId !== null) await sendDueRollCalls();
  return { ok: true, series: (await seriesView(hostId, seriesId))!, skipped };
}

const ALREADY_WEEKLY = "Those weekly bookings are already a weekly game.";

/**
 * Carry a weekly game on into another of the host's weekly bookings: a game on each of its upcoming dates with the
 * weekly game's settings (those of its newest date: places, share, level, note, who, and the rest) and its roll-call
 * group, the dates and players of the weeks before kept as they are. Nobody is carried over: each week's players
 * still answer as before. Dates that cannot take a game are skipped and said, as when it was started.
 */
export async function carryOn(
  hostId: number,
  seriesId: number,
  bookingCode: string
): Promise<{ ok: true; series: Series; skipped: { date: string; reason: string }[] } | { ok: false; error: string; status?: number }> {
  const db = getDb();
  const series = (await db.prepare("SELECT group_id FROM game_series WHERE id = ? AND host_id = ? AND status = 'active'").get(seriesId, hostId)) as
    | { group_id: number | null }
    | undefined;
  if (!series) return { ok: false, error: "Not found.", status: 404 };
  const booking = (await db.prepare("SELECT user_id, series_code FROM bookings WHERE UPPER(code) = UPPER(?)").get(bookingCode.trim())) as
    | { user_id: number | null; series_code: string | null }
    | undefined;
  if (!booking || booking.user_id !== hostId) return { ok: false, error: "That is not one of your bookings.", status: 404 };
  if (!booking.series_code) return { ok: false, error: "That booking does not repeat. Book the court weekly first, then make it a weekly game." };
  if (await inAWeeklyGame(booking.series_code)) return { ok: false, error: ALREADY_WEEKLY };
  const settings = await settingsOf(seriesId);
  if (!settings) return { ok: false, error: "Not found.", status: 404 };
  const held = (await db
    .prepare("INSERT INTO game_series_codes (series_id, booking_series_code) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING id")
    .get(seriesId, booking.series_code)) as { id: number } | undefined;
  if (!held) return { ok: false, error: ALREADY_WEEKLY };
  const { opened, skipped } = await openMissing(seriesId, hostId, settings, series.group_id);
  if (opened === 0) {
    await db.prepare("DELETE FROM game_series_codes WHERE id = ?").run(held.id);
    return { ok: false, error: skipped[0]?.reason ?? "None of those bookings is still to come." };
  }
  if (series.group_id !== null) await sendDueRollCalls();
  return { ok: true, series: (await seriesView(hostId, seriesId))!, skipped };
}

/** The host's weekly bookings with dates to come that are not yet any weekly game's. */
export async function weeklyBookings(hostId: number): Promise<WeeklyBooking[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT b.code, b.series_code, b.date, b.start_min, c.name AS court_name, v.name AS venue_name, v.time_zone, v.lat, v.lng,
              (SELECT COUNT(*)::int FROM bookings o WHERE o.series_code = b.series_code AND o.status = 'confirmed' AND o.date >= ?) AS dates
         FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE b.user_id = ? AND b.series_code IS NOT NULL AND b.status = 'confirmed' AND b.class_id IS NULL AND b.date >= ?
          AND NOT EXISTS (SELECT 1 FROM game_series_codes s WHERE UPPER(s.booking_series_code) = UPPER(b.series_code))
        ORDER BY b.series_code, b.date, b.start_min`
    )
    .all(todayISO(), hostId, todayISO())) as {
    code: string; series_code: string; date: string; start_min: number; court_name: string; venue_name: string; dates: number;
    time_zone: string | null; lat: number | null; lng: number | null;
  }[];
  const firsts = new Map<string, WeeklyBooking>();
  for (const r of rows) {
    if (firsts.has(r.series_code) || isPastSlot(r.date, hoursOf(r.start_min), venueZoneOf(r))) continue;
    firsts.set(r.series_code, {
      code: r.code,
      seriesCode: r.series_code,
      date: r.date,
      dates: r.dates,
      venueName: r.venue_name,
      courtName: r.court_name,
      startHour: hoursOf(r.start_min),
    });
  }
  return [...firsts.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The booking of a weekly game's last date: where and when the next weeks would be. */
async function lastBooking(seriesId: number) {
  return (await getDb()
    .prepare(
      `SELECT b.date, b.start_min, b.end_min, b.court_id, b.sport, c.venue_id FROM open_games g
         JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id
        WHERE g.series_id = ? ORDER BY b.date DESC, b.start_min DESC LIMIT 1`
    )
    .get(seriesId)) as { date: string; start_min: number; end_min: number; court_id: number; sport: string; venue_id: number } | undefined;
}

/**
 * The booking that would carry a weekly game on (NextWeeks): the same court and time as its last date, from the week
 * after it (or the first such week still to come), for as many weeks as the venue lets one weekly booking run.
 */
export async function nextWeeks(hostId: number, seriesId: number): Promise<NextWeeks | null> {
  const last = await lastBooking(seriesId);
  if (!last) return null;
  let date = addDays(last.date, 7);
  while (date < todayISO()) date = addDays(date, 7);
  const weeks = await seriesWeeks(last.venue_id);
  const ahead = await aheadFor(last.venue_id, hostId);
  const bookable = date <= addDays(todayISO(), ahead);
  const link = `/venue/${last.venue_id}?sport=${encodeURIComponent(last.sport)}&date=${date}&court=${last.court_id}&start=${last.start_min}&minutes=${
    last.end_min - last.start_min
  }&weeks=${weeks}`;
  return { date, weeks, link: bookable ? link : null, from: bookable ? null : addDays(date, -ahead) };
}

/** Which of the host's weekly bookings carries this weekly game on: the same court and time, starting after its last date. */
async function carryOnCode(seriesId: number, hostId: number): Promise<string | null> {
  const last = await lastBooking(seriesId);
  if (!last) return null;
  const rows = (await getDb()
    .prepare(
      `SELECT b.code, b.date FROM bookings b
        WHERE b.user_id = ? AND b.series_code IS NOT NULL AND b.status = 'confirmed' AND b.class_id IS NULL
          AND b.court_id = ? AND b.start_min = ? AND b.date > ? AND b.date >= ?
          AND NOT EXISTS (SELECT 1 FROM game_series_codes s WHERE UPPER(s.booking_series_code) = UPPER(b.series_code))
        ORDER BY b.date LIMIT 20`
    )
    .all(hostId, last.court_id, last.start_min, last.date, todayISO())) as { code: string; date: string }[];
  const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  return rows.find((r) => weekday(r.date) === weekday(last.date))?.code ?? null;
}

export async function seriesView(hostId: number, seriesId: number): Promise<Series | null> {
  const row = (await getDb()
    .prepare("SELECT s.*, cg.name AS group_name FROM game_series s LEFT JOIN community_groups cg ON cg.id = s.group_id WHERE s.id = ? AND s.host_id = ?")
    .get(seriesId, hostId)) as
    | { id: number; host_id: number; booking_series_code: string; title: string | null; status: "active" | "ended"; group_id: number | null; group_name: string | null }
    | undefined;
  if (!row) return null;
  const ids = (await getDb().prepare("SELECT id FROM open_games WHERE series_id = ? ORDER BY id").all(seriesId)) as { id: number }[];
  const games = (await gamesByIds(ids.map((g) => g.id))).sort((a, b) => a.date.localeCompare(b.date));
  return {
    id: row.id,
    hostId: row.host_id,
    bookingSeriesCode: row.booking_series_code,
    title: row.title,
    status: row.status,
    group: row.group_id !== null && row.group_name !== null ? { id: row.group_id, name: row.group_name } : null,
    games,
  };
}

/**
 * The host's weekly games still going: those with a date to come, and those that ran out in the last RUN_OUT_DAYS, to
 * carry on; each with the booking that would carry it on, and the host's weekly booking that fits it, if any. One ended,
 * or run out longer ago, is not listed.
 */
export async function mySeries(hostId: number): Promise<Series[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT s.id FROM game_series s
        WHERE s.host_id = ? AND s.status = 'active'
          AND EXISTS (SELECT 1 FROM open_games g JOIN bookings b ON b.id = g.booking_id WHERE g.series_id = s.id AND b.date >= ?)
        ORDER BY s.id`
    )
    .all(hostId, addDays(todayISO(), -RUN_OUT_DAYS))) as { id: number }[];
  const all = (await Promise.all(rows.map((r) => seriesView(hostId, r.id)))).filter((s): s is Series => s !== null);
  for (const s of all) {
    s.next = await nextWeeks(hostId, s.id);
    s.carryOn = await carryOnCode(s.id, hostId);
  }
  return all;
}

/** The weekly game a new weekly booking would carry on, as its confirmation offers it in one tap (B301). */
export interface CarryInto {
  seriesId: number;
  /** The booking of the new weekly booking that carries it on (carryOn takes it). */
  bookingCode: string;
  title: string | null;
  groupName: string | null;
}

/**
 * Which of the host's weekly games the weekly booking `seriesCode` (just made, as a renewal is) carries on: the one
 * whose `carryOn` booking is of it, by the same rule the host's weekly games list offers it (the same court and time,
 * starting after its last date). Null when it carries none on, or is somebody else's.
 */
export async function seriesToCarryInto(hostId: number, seriesCode: string): Promise<CarryInto | null> {
  const code = seriesCode.trim().toUpperCase();
  if (!code) return null;
  for (const s of await mySeries(hostId)) {
    if (!s.carryOn) continue;
    const of = (await getDb().prepare("SELECT series_code FROM bookings WHERE UPPER(code) = UPPER(?) AND user_id = ?").get(s.carryOn, hostId)) as
      | { series_code: string | null }
      | undefined;
    if (of?.series_code?.toUpperCase() === code) return { seriesId: s.id, bookingCode: s.carryOn, title: s.title, groupName: s.group?.name ?? null };
  }
  return null;
}

/**
 * The host ending the weekly game: no more dates get a game. With
 * `callOffUpcoming`, the games still to come are called off too (players
 * told, shares owed back); the court bookings stay the host's either way.
 */
export async function endSeries(hostId: number, seriesId: number, callOffUpcoming = false): Promise<{ ok: true; calledOff: number } | { ok: false; error: string; status: number }> {
  const done = await getDb().prepare("UPDATE game_series SET status = 'ended' WHERE id = ? AND host_id = ? AND status = 'active'").run(seriesId, hostId);
  if (done.changes === 0) return { ok: false, error: "Not found.", status: 404 };
  let calledOff = 0;
  if (callOffUpcoming) {
    const games = (await getDb().prepare("SELECT id FROM open_games WHERE series_id = ? AND status IN ('open', 'closed')").all(seriesId)) as { id: number }[];
    for (const g of games) if ((await cancelGame(hostId, g.id)).ok) calledOff++;
  }
  return { ok: true, calledOff };
}

/**
 * The host choosing the group each week's roll call goes to, or none (null): the dates whose roll call has not gone yet
 * follow; those whose has keep it. This week's goes at once if it is near.
 */
export async function setSeriesGroup(hostId: number, seriesId: number, groupId: number | null): Promise<{ ok: true; series: Series } | { ok: false; error: string; status: number }> {
  const db = getDb();
  if (groupId !== null && !(await groupForRollCall(hostId, groupId))) return { ok: false, error: NOT_YOUR_GROUP, status: 404 };
  const done = await db.prepare("UPDATE game_series SET group_id = ? WHERE id = ? AND host_id = ? AND status = 'active'").run(groupId, seriesId, hostId);
  if (done.changes === 0) return { ok: false, error: "Not found.", status: 404 };
  await db
    .prepare("UPDATE open_games SET roll_call_group_id = ? WHERE series_id = ? AND roll_call_at IS NULL AND status = 'open'")
    .run(groupId, seriesId);
  if (groupId !== null) await sendDueRollCalls();
  return { ok: true, series: (await seriesView(hostId, seriesId))! };
}

/**
 * Invite the players of the series' previous game to this one: each through
 * the ordinary invitation, so each still says yes or no, and the usual limits
 * and blocks apply.
 */
export async function inviteRegulars(hostId: number, gameId: number): Promise<{ ok: true; invited: number } | { ok: false; error: string; status: number }> {
  const game = await gameById(gameId);
  if (!game || game.hostId !== hostId || game.seriesId === null) return { ok: false, error: "Not found.", status: 404 };
  const previous = (await getDb()
    .prepare(
      `SELECT g.id FROM open_games g JOIN bookings b ON b.id = g.booking_id
        WHERE g.series_id = ? AND b.date < ? ORDER BY b.date DESC LIMIT 1`
    )
    .get(game.seriesId, game.date)) as { id: number } | undefined;
  if (!previous) return { ok: true, invited: 0 };
  const players = (await getDb()
    .prepare("SELECT user_id FROM open_game_players WHERE game_id = ? AND status = 'accepted' AND no_show = 0 ORDER BY id")
    .all(previous.id)) as { user_id: number }[];
  let invited = 0;
  for (const p of players) {
    const sent = await invitePlayer(hostId, gameId, p.user_id);
    if (sent.ok) invited++;
    else if (sent.status === 429) break;
  }
  return { ok: true, invited };
}

/** For the scheduler, once an hour: dates of a weekly game's bookings that have no game yet get theirs. */
export async function extendSeriesIfDue(now = new Date()): Promise<number> {
  const hour = now.toISOString().slice(0, 13);
  const last = (await getDb().prepare("SELECT value FROM settings WHERE key = 'game_series_last_run'").get()) as { value: string } | undefined;
  if (last?.value === hour) return 0;
  await getDb()
    .prepare("INSERT INTO settings (key, value) VALUES ('game_series_last_run', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .run(hour);
  const opened = await extendSeries();
  // Each week's roll call, once its game is near (lib/roll-call.ts).
  await sendDueRollCalls();
  return opened;
}

/** Dates of a weekly game's bookings that have no game yet (held until paid when it opened, say) get theirs. */
export async function extendSeries(): Promise<number> {
  const rows = (await getDb().prepare("SELECT id, host_id, booking_series_code, group_id FROM game_series WHERE status = 'active'").all()) as {
    id: number;
    host_id: number;
    booking_series_code: string;
    group_id: number | null;
  }[];
  let opened = 0;
  for (const s of rows) {
    const settings = await settingsOf(s.id);
    if (!settings) continue;
    opened += (await openMissing(s.id, s.host_id, settings, s.group_id)).opened;
  }
  return opened;
}
