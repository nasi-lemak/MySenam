import { apiBooking, apiBookingReduced, apiParticipantsOf } from "./api-keys";
import type { CourtLink } from "./court-links";
import { getDb } from "./db";
import { findBookingByCode, findBookingsByIds } from "./store";
import type { Booking, Court, CourtAvailability, Venue } from "./types";

/**
 * What the public API (`/api/v1`, lib/api-keys.ts) reads, for one venue at a
 * time: its bookings between two dates, a page at a time, or one by its code;
 * and the booking as webhooks send it (lib/webhooks.ts), the same shape.
 */

export const MAX_RANGE_DAYS = 31;
/** The most bookings one page of `GET /bookings` holds, and how many it holds when not asked (as before paging, so nothing changes). */
export const MAX_PAGE = 1000;

export interface BookingsQuery {
  from: string;
  to: string;
  /** 1 to MAX_PAGE; MAX_PAGE when not given. */
  limit?: number;
  /** The `next` of the page before: the page goes on after the booking it names. */
  after?: string | null;
  /** Only this court's (one of the venue's). */
  courtId?: number | null;
  /** Only these courts' (a gateway's occupancy key, ADR 0106): none is no booking at all. Null: every court's. */
  courtIds?: number[] | null;
  /** Only confirmed, or only cancelled, bookings. */
  status?: "confirmed" | "cancelled" | null;
  /** False for a key that sees nobody (an occupancy key): each booking without anything personal (`apiBookingReduced`). */
  personal?: boolean;
}

/**
 * Where a page stopped, as an opaque string: the last booking's date, start and id, in the order pages are read (date, start, id), so a
 * booking made or moved between two pages never makes the next one skip or repeat a booking that stayed where it was.
 */
export function pageCursor(b: { date: string; startMin: number; id: number }): string {
  return Buffer.from(`${b.date}|${b.startMin}|${b.id}`, "utf8").toString("base64url");
}

/** A cursor read back, or null for one this API did not give. */
export function readCursor(raw: string): { date: string; startMin: number; id: number } | null {
  const m = /^(\d{4}-\d{2}-\d{2})\|(-?\d{1,5})\|(\d{1,12})$/.exec(Buffer.from(raw, "base64url").toString("utf8"));
  return m ? { date: m[1], startMin: Number(m[2]), id: Number(m[3]) } : null;
}

/**
 * One page of the venue's bookings between two dates (both included), cancelled ones too unless `status` says, in date and start order,
 * and `next` to ask for the page after it (null when this is the last). Read in four queries whatever the page's size: the page's ids,
 * the bookings, their courts, and who takes part.
 */
export async function bookingsPage(venueId: number, q: BookingsQuery): Promise<{ bookings: Record<string, unknown>[]; next: string | null }> {
  const limit = Math.max(1, Math.min(MAX_PAGE, Math.floor(q.limit ?? MAX_PAGE)));
  const after = q.after ? readCursor(q.after) : null;
  const where = ["c.venue_id = ?", "b.demo = 0", "b.date BETWEEN ? AND ?"];
  const args: unknown[] = [venueId, q.from, q.to];
  if (q.courtId) {
    where.push("b.court_id = ?");
    args.push(q.courtId);
  }
  if (q.courtIds) {
    if (q.courtIds.length === 0) return { bookings: [], next: null };
    where.push(`b.court_id IN (${q.courtIds.map(() => "?").join(",")})`);
    args.push(...q.courtIds);
  }
  if (q.status) {
    where.push("b.status = ?");
    args.push(q.status);
  }
  if (after) {
    where.push("(b.date, b.start_min, b.id) > (?, ?, ?)");
    args.push(after.date, after.startMin, after.id);
  }
  const rows = (await getDb()
    .prepare(`SELECT b.id FROM bookings b JOIN courts c ON c.id = b.court_id WHERE ${where.join(" AND ")} ORDER BY b.date, b.start_min, b.id LIMIT ?`)
    .all(...args, limit + 1)) as { id: number }[];
  const more = rows.length > limit;
  const page = await findBookingsByIds(rows.slice(0, limit).map((r) => r.id));
  const last = page[page.length - 1];
  const full = await apiBookingsOf(venueId, page);
  const idOf = new Map(page.map((b) => [b.code, b.id]));
  const bookings = q.personal === false ? full.map((b) => apiBookingReduced(b, idOf.get(b.code as string)!)) : full;
  return { bookings, next: more && last ? pageCursor(last) : null };
}

/** The first page of bookings between two dates, as the MCP server's `my_bookings` reads them (up to MAX_PAGE). */
export async function bookingsBetween(venueId: number, from: string, to: string): Promise<Record<string, unknown>[]> {
  return (await bookingsPage(venueId, { from, to })).bookings;
}

/**
 * Bookings as the API gives them, and as webhooks send them: each with its court's name and who takes part, read together
 * (one query for the courts, one for the people, however many bookings). Only this venue's: a booking on another venue's court is left out.
 */
export async function apiBookingsOf(venueId: number, bookings: Booking[]): Promise<Record<string, unknown>[]> {
  if (bookings.length === 0) return [];
  const courtIds = [...new Set(bookings.map((b) => b.courtId))];
  const courts = (await getDb()
    .prepare(`SELECT id, name, venue_id FROM courts WHERE id IN (${courtIds.map(() => "?").join(",")})`)
    .all(...courtIds)) as { id: number; name: string; venue_id: number }[];
  const courtOf = new Map(courts.filter((c) => c.venue_id === venueId).map((c) => [c.id, c]));
  const mine = bookings.filter((b) => courtOf.has(b.courtId));
  // Who takes part, where it names somebody other than its customer (additive; ADR 0023).
  const people = await apiParticipantsOf(mine.map((b) => b.id));
  return mine.map((b) => {
    const court = courtOf.get(b.courtId)!;
    // `sport` is what was booked: on a court offering several activities, the one this booking is for, not the court's first.
    return { ...apiBooking({ ...b, courtName: court.name }), participants: people.get(b.id) ?? [] };
  });
}

/** A booking by its code, only if it is at this venue. */
export async function bookingForVenue(venueId: number, code: string): Promise<Record<string, unknown> | null> {
  const b = await findBookingByCode(code);
  if (!b) return null;
  return (await apiBookingsOf(venueId, [b]))[0] ?? null;
}

/** Days between two dates, inclusive of both. */
export function spanDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** The key's venue as `GET /api/v1/venue` and the MCP server's `my_venue` give it: its details, hours and courts with their rates. */
export function apiVenue(
  v: Venue & { courts: Court[] },
  /**
   * The courts taking entries with no set time (lib/entries.ts `entryResources`), shown on each as `entry`: its
   * walk-in price, longest stay and whether customers check themselves in. Read only: nobody is let in through the API.
   */
  entries: { courtId: number; price: number | null; maxStay: number; selfCheckIn: boolean }[] = [],
  /** The venue's linked courts (lib/court-links.ts `courtLinks`): one floor sold more than one way. */
  links: CourtLink[] = []
): Record<string, unknown> {
  const { staffedFromMin: from, staffedToMin: to } = v;
  return {
    id: v.id,
    name: v.name,
    area: v.area,
    address: v.address,
    phone: v.phone,
    timeZone: v.timeZone,
    // Usual hours in minutes of the business day (and in hours).
    openMin: v.openMin,
    closeMin: v.closeMin,
    openHour: v.openHour,
    closeHour: v.closeHour,
    // Weekdays with their own hours, or closed; null when every day keeps the usual ones.
    weekHours: v.weekHours ?? null,
    // When somebody is behind the counter, in minutes of the business day (migration 0365): both null is always staffed, equal is
    // never, a start after the end a window across midnight. `unstaffedHours` says whether any minute of the day is outside it; a court
    // with `unmanned` may be used then. Read only: nobody is let in through the API.
    staffedFromMin: from,
    staffedToMin: to,
    unstaffedHours: from !== null && to !== null && (from >= to || from > 0 || to < 1440),
    courts: v.courts.map((c) => {
      const entry = entries.find((e) => e.courtId === c.id);
      const parts = links.filter((l) => l.wholeId === c.id).map((l) => l.partId);
      const partOf = links.filter((l) => l.partId === c.id).map((l) => l.wholeId);
      // Every court a booking of this one takes too, and is taken by: its parts, what it is part of, and the other wholes over the
      // same parts (a futsal pitch and a netball court over the same badminton courts). Two parts of one whole do not share.
      const shares = new Set([...parts, ...partOf, ...links.filter((l) => parts.includes(l.partId) && l.wholeId !== c.id).map((l) => l.wholeId)]);
      return {
        id: c.id,
        name: c.name,
        sport: c.sport,
        offPeakRate: c.offPeakRate,
        peakRate: c.peakRate,
        capacity: c.capacity,
        unmanned: c.unmanned,
        sharesFloorWith: [...shares].sort((a, b) => a - b),
        parts,
        partOf,
        ...(entry ? { entry: { price: entry.price, maxStayMinutes: entry.maxStay, selfCheckIn: entry.selfCheckIn } } : {}),
      };
    }),
  };
}

/** Each court's day as `GET /api/v1/availability` and the MCP server's `my_availability` give it. */
export function apiCourtDays(grid: CourtAvailability[]): Record<string, unknown>[] {
  return grid.map((g) => ({
    id: g.court.id,
    name: g.court.name,
    sport: g.court.sport,
    policy: g.policy,
    starts: g.starts,
    grid: g.grid,
    unit: g.unit,
    slots: g.slots.map((s) => ({ minute: s.minute, hour: s.hour, rate: s.rate, available: s.available, partly: s.partly ?? false, booked: s.booked, capacity: s.capacity })),
  }));
}
