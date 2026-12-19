import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { getDb } from "../src/lib/db";
import { bookAgainLink, cancelBooking, createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { MAX_ADVANCE_DAYS } from "../src/lib/types";

/**
 * B312 (the journey walk of 19 December 2026): *Book again* on a booking whose day is at or past the end of the booking
 * window looked only at days after it within the window, found none, and landed on today's grid with nothing chosen. It
 * lands on the same weekday and time within the window instead.
 */

let court: number;
let venue: number;
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

beforeAll(async () => {
  const v = await createVenue({ name: "Again Window", area: "PJ", address: "1 Jalan", phone: "0312340312", openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  venue = v.venue.id;
  const c = await createCourt({ venueId: venue, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  court = c.court.id;
});

describe("book again from a booking beyond the booking window", () => {
  it("lands on the same weekday and time within the window, not today's grid", async () => {
    const made = await createBooking({ courtId: court, date: addDays(todayISO(), 2), hours: [19], name: "Bala", phone: "0123000312" });
    if (!made.ok) throw new Error(made.error);
    // Booked by the venue for a day further ahead than customers may book, then cancelled.
    const far = addDays(todayISO(), MAX_ADVANCE_DAYS + 9);
    await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(far, made.booking.id);
    expect((await cancelBooking(made.booking.code, made.booking.phone)).ok).toBe(true);
    const link = await bookAgainLink(made.booking.code);
    expect(link).not.toBe(`/venue/${venue}?sport=badminton`);
    const q = new URLSearchParams(link!.split("?")[1]);
    const date = q.get("date")!;
    expect(date <= addDays(todayISO(), MAX_ADVANCE_DAYS)).toBe(true);
    expect(weekday(date)).toBe(weekday(far));
    expect(q.get("start")).toBe(String(19 * 60));
    expect(q.get("court")).toBe(String(court));
  });
});
