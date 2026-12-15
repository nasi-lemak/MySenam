import { fitsAgenda, type BusyInterval } from "./routine-fit";
import { getDb } from "./db";
import { listRule } from "./listing";
import { searchAvailability } from "./store";
import { addDays, dayOfWeek, todayISO } from "./time";
import type { Sport } from "./types";

/**
 * Where an account usually plays (docs/features/booking.md#your-usual): from
 * its own bookings of the last half year that were not cancelled, classes and
 * lessons apart, grouped by venue and activity, most played first. Each
 * group's usual start and length are the ones booked most (the latest on a
 * tie), and its usual days the weekdays booked at least twice. Nothing is
 * stored or learned: it is worked out from the bookings each time, and
 * forgets what the account stops doing.
 */

export interface Usual {
  venueId: number;
  venueName: string;
  venueArea: string;
  sport: Sport;
  /** Minutes of the day the account usually starts, and for how long. */
  startMin: number;
  minutes: number;
  /** Weekdays (0 Sunday) booked at least twice; empty where there is no pattern. */
  weekdays: number[];
  /** How many bookings this is from. */
  times: number;
}

/** A free time near the usual one: the court the booking form opens on. */
export interface UsualOption {
  date: string;
  startMin: number;
  endMin: number;
  courtId: number;
  totalPrice: number;
}

/** How far back the bookings go, and how far ahead free times are looked for. */
export const USUAL_LOOKBACK_DAYS = 183;
export const USUAL_AHEAD_DAYS = 14;
/** How far from the usual start a free time still counts as near it, in minutes. */
export const USUAL_NEAR_MINUTES = 60;

/** The account's usual places, most played first (at most `limit`); only venues open to customers, on a storefront only its own. */
export async function usualFor(userId: number, opts: { limit?: number; venueIds?: number[] } = {}): Promise<Usual[]> {
  if (opts.venueIds && opts.venueIds.length === 0) return [];
  const since = addDays(todayISO(), -USUAL_LOOKBACK_DAYS);
  const rows = (await getDb()
    .prepare(
      `SELECT v.id AS venue_id, v.name AS venue_name, v.area AS venue_area, b.sport, b.date, b.start_min, b.end_min
         FROM bookings b
         JOIN courts c ON c.id = b.court_id
         JOIN venues v ON v.id = c.venue_id
        WHERE b.user_id = ? AND b.status = 'confirmed' AND b.class_id IS NULL AND b.coach_id IS NULL
          AND b.date >= ? AND b.date < ? AND ${listRule(opts.venueIds)}
          AND b.no_show = 0 AND b.demo = 0 AND NOT b.test
          AND COALESCE(b.released_unpaid, 0) = 0 AND (b.hold_until IS NULL OR b.payment_status = 'paid')
          AND b.participant_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM booking_participants bp WHERE bp.booking_id = b.id AND bp.takes_part_as = 'participant')
          ${opts.venueIds ? `AND v.id IN (${opts.venueIds.map(() => "?").join(",")})` : ""}
        ORDER BY b.date DESC, b.start_min DESC`
    )
    .all(userId, since, todayISO(), ...(opts.venueIds ?? []))) as {
    venue_id: number;
    venue_name: string;
    venue_area: string;
    sport: Sport;
    date: string;
    start_min: number;
    end_min: number;
  }[];
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${r.venue_id}:${r.sport}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const most = <T,>(values: T[]): T => {
    const counts = new Map<T, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    // Newest first, so on a tie the latest wins.
    return values.reduce((best, v) => (counts.get(v)! > counts.get(best)! ? v : best), values[0]);
  };
  const out: (Usual & { latest: string })[] = [];
  for (const list of groups.values()) {
    const first = list[0];
    const days = new Map<number, number>();
    for (const r of list) days.set(dayOfWeek(r.date), (days.get(dayOfWeek(r.date)) ?? 0) + 1);
    out.push({
      venueId: first.venue_id,
      venueName: first.venue_name,
      venueArea: first.venue_area,
      sport: first.sport,
      startMin: most(list.map((r) => r.start_min)),
      minutes: most(list.map((r) => r.end_min - r.start_min)),
      weekdays: [...days].filter(([, n]) => n >= 2).map(([d]) => d).sort((a, b) => a - b),
      times: list.length,
      latest: first.date,
    });
  }
  out.sort((a, b) => b.times - a.times || b.latest.localeCompare(a.latest) || a.venueName.localeCompare(b.venueName));
  return out.slice(0, opts.limit ?? 3).map(({ latest: _latest, ...u }) => u);
}

/**
 * The next free times near the usual one, on its usual days where it has
 * them, else any day, over the next two weeks: any of the venue's courts for
 * the activity, the usual length, the nearest start to the usual on each day,
 * as search finds them (its rules, buffers and notice), at most `max`.
 */
export async function usualOptions(u: Usual, max = 3, busy: readonly BusyInterval[] = [], maxPrice: number | null = null): Promise<UsualOption[]> {
  const out: UsualOption[] = [];
  for (let i = 0; i <= USUAL_AHEAD_DAYS && out.length < max; i++) {
    const date = addDays(todayISO(), i);
    if (u.weekdays.length > 0 && !u.weekdays.includes(dayOfWeek(date))) continue;
    const found = await searchAvailability({
      sport: u.sport,
      date,
      venueIds: [u.venueId],
      fromMin: Math.max(0, u.startMin - USUAL_NEAR_MINUTES),
      toMin: u.startMin + USUAL_NEAR_MINUTES,
      minutes: u.minutes,
    });
    const nearest = found.filter(o => (maxPrice === null || o.totalPrice <= maxPrice) && fitsAgenda(date, o.startHour, o.endHour, o.venue.timeZone ?? undefined, busy)).sort((a, b) => Math.abs(a.startMin - u.startMin) - Math.abs(b.startMin - u.startMin) || a.totalPrice - b.totalPrice)[0];
    if (nearest) out.push({ date, startMin: nearest.startMin, endMin: nearest.endMin, courtId: nearest.court.id, totalPrice: nearest.totalPrice });
  }
  return out;
}
