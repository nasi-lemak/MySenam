import { getDb } from "./db";
import { DAY_MINUTES } from "./interval";
import { OPEN_TO_CUSTOMERS } from "./listing";
import { searchAvailability, type SearchResult } from "./store";
import { addDays, todayISO } from "./time";
import { MAX_COURT_HOURS } from "./types";
import { venueZoneOf } from "./zones";

/**
 * The next free time on a venue card (docs/features/discovery.md#the-next-free-time-on-a-card): for each venue on a
 * page, the earliest publicly bookable board start for one activity and one length, looked for over the venue's own today
 * and the days after it, so a card can say *Next available today 6:30 PM* and open the booking form with it picked.
 *
 * Nothing of its own: each answer is `searchAvailability`'s, so opening hours, closures, each court's hours, rules,
 * lengths, notice and the venue's booking window, buffers, claims and holds, places left, launch windows and supervision
 * are the search's, as is the price. A time needing a sign-off or a certification is passed over (not everybody may book
 * it). Only venues open to everybody: a members-only venue's times are its members', and a private venue is in no list,
 * so neither gets one. Nothing is held: the booking form checks the time again, as it does every time.
 *
 * Bounded: at most `NEXT_FREE_MAX_VENUES` venues and `NEXT_FREE_MAX_SEARCHES` searches a call, each search over every
 * venue still without a settled time for one activity and day, so a page of cards costs a few searches, not one a card.
 */

/** How many days are looked at: the venue's today and the six after it, each said as today, tomorrow or its weekday. */
export const NEXT_FREE_DAYS = 7;
/** The most venues one call answers for: a page of the front page's list. */
export const NEXT_FREE_MAX_VENUES = 24;
/** The most searches one call makes, whatever was asked; a venue not reached by then has no time to say. */
export const NEXT_FREE_MAX_SEARCHES = 14;

export interface NextFreeAsk {
  venueId: number;
  sport: string;
}

export interface NextFree {
  venueId: number;
  sport: string;
  /** The venue's business day and the start and end in its minutes (past midnight, a minute beyond 24 hours), as search gives them. */
  date: string;
  startMin: number;
  endMin: number;
  /** The cheapest resource free then, which the form opens on, and its price for anybody. */
  courtId: number;
  totalPrice: number;
  /** The calendar day it starts on (a start past midnight is the next day's) and how many days that is after the venue's today (0 today, 1 tomorrow), and the time of day then. */
  startsOn: string;
  days: number;
  clockMin: number;
}

/** Each venue asked for (up to the bound) → its next free time, or null where none was found in the days looked at. */
export async function nextFreeTimes(asks: NextFreeAsk[], opts: { minutes?: number; venueIds?: number[] } = {}): Promise<Map<number, NextFree | null>> {
  const out = new Map<number, NextFree | null>();
  const wanted: NextFreeAsk[] = [];
  for (const a of asks) {
    if (wanted.length >= NEXT_FREE_MAX_VENUES) break;
    if (!Number.isInteger(a.venueId) || a.venueId <= 0 || out.has(a.venueId)) continue;
    out.set(a.venueId, null);
    if (opts.venueIds && !opts.venueIds.includes(a.venueId)) continue;
    wanted.push(a);
  }
  if (wanted.length === 0) return out;
  const minutes = Math.min(Math.max(Math.round(opts.minutes ?? 60), 1), MAX_COURT_HOURS * 60);

  // Which of them anybody may book, and each one's own today.
  const rows = (await getDb()
    .prepare(
      `SELECT v.id, v.time_zone, v.lat, v.lng FROM venues v
        WHERE v.id = ANY(?::int[]) AND ${OPEN_TO_CUSTOMERS} AND v.closed_at IS NULL AND v.access = 'public'`
    )
    .all(wanted.map((a) => a.venueId))) as { id: number; time_zone: string | null; lat: number | null; lng: number | null }[];
  const todayOf = new Map(rows.map((r) => [r.id, todayISO(venueZoneOf(r))]));

  // One group per activity and today: each searched day by day, over the venues of it still without a time.
  const groups = new Map<string, { sport: string; today: string; ids: number[] }>();
  for (const a of wanted) {
    const today = todayOf.get(a.venueId);
    if (!today) continue;
    const key = `${a.sport}\n${today}`;
    if (!groups.has(key)) groups.set(key, { sport: a.sport, today, ids: [] });
    groups.get(key)!.ids.push(a.venueId);
  }

  let searches = 0;
  for (const g of groups.values()) {
    let checkedThrough: string | null = null;
    for (let day = 0; day < NEXT_FREE_DAYS && searches < NEXT_FREE_MAX_SEARCHES; day++) {
      const date = addDays(g.today, day);
      // A late start on the previous business date can fall on this calendar
      // date. Compare it with this date's own starts (possibly on other courts).
      const left = g.ids.filter((id) => {
        const current = out.get(id);
        return !current || current.startsOn >= date;
      });
      if (left.length === 0) break;
      searches++;
      const found = await searchAvailability({ sport: g.sport, date, venueIds: left, minutes, limit: NEXT_FREE_MAX_VENUES }, "venue-card");
      for (const r of found) {
        const candidate = said(r, g.sport, date, day);
        const current = out.get(r.venue.id);
        if (!current || candidate.startsOn < current.startsOn ||
            (candidate.startsOn === current.startsOn && (candidate.clockMin < current.clockMin ||
              (candidate.clockMin === current.clockMin && candidate.totalPrice < current.totalPrice)))) {
          out.set(r.venue.id, candidate);
        }
      }
      checkedThrough = date;
    }
    // Don't call a provisional overnight candidate the earliest if its own
    // calendar day was outside the horizon or wasn't searched within the cap.
    for (const id of g.ids) {
      const current = out.get(id);
      if (current && (!checkedThrough || current.startsOn > checkedThrough)) out.set(id, null);
    }
  }
  return out;
}

function said(r: SearchResult, sport: string, date: string, day: number): NextFree {
  return {
    venueId: r.venue.id,
    sport,
    date,
    startMin: r.startMin,
    endMin: r.endMin,
    courtId: r.court.id,
    totalPrice: r.totalPrice,
    startsOn: addDays(date, Math.floor(r.startMin / DAY_MINUTES)),
    days: day + Math.floor(r.startMin / DAY_MINUTES),
    clockMin: r.startMin % DAY_MINUTES,
  };
}
