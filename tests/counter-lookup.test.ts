import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { GET as lookupGet } from "../src/app/api/admin/customer-lookup/route";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { knownCustomers, typedPrefixes } from "../src/lib/counter-lookup";
import { setCustomerNote } from "../src/lib/customer-notes";
import { getDb } from "../src/lib/db";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createResources } from "../src/lib/resources";
import { createBooking, createVenue, searchBookings } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import type { Court } from "../src/lib/types";

/**
 * Finding a regular by number at the counter (docs/features/venue-operations.md#a-walk-in-at-the-counter):
 * only this venue's own customers (ADR 0057), from six digits, with the venue's note, strikes and
 * waiver; counted against the staff account. And the day list's search by part of a number, today first.
 */

let here: number;
let there: number;
let court: Court;
let otherCourt: Court;
let deskCookie: string;
const day = (n: number) => addDays(todayISO(), n);

async function book(c: Court, date: string, start: number, name: string, phone: string, email?: string) {
  const made = await createBooking({ courtId: c.id, date, start, end: start + 60, name, phone, ...(email ? { email } : {}) });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

const get = (url: string, phone: string, cookie = deskCookie) => new NextRequest(`http://localhost${url}`, { headers: { cookie, "X-Booking-Phone": encodeURIComponent(phone), "x-forwarded-for": "203.0.113.20" } });

beforeAll(async () => {
  const a = await createVenue({ name: "Kelab Raket", area: "Ampang", address: "1 Jalan Raket", phone: "0312341111", openMin: 7 * 60, closeMin: 23 * 60 });
  const b = await createVenue({ name: "Dewan Lain", area: "Ampang", address: "2 Jalan Raket", phone: "0312342222", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!a.ok || !b.ok) throw new Error("venue");
  here = a.venue.id;
  there = b.venue.id;
  const c1 = await createResources({ venueId: here, sport: "badminton", count: 1, offPeakRate: 20, peakRate: 20 });
  const c2 = await createResources({ venueId: there, sport: "badminton", count: 1, offPeakRate: 20, peakRate: 20 });
  if (!c1.ok || !c2.ok) throw new Error("courts");
  court = c1.courts[0];
  otherCourt = c2.courts[0];

  // Siti has booked here twice, the latest with her email; somebody else only at the other venue.
  await book(court, day(2), 9 * 60, "Siti Aminah", "012-345 6789");
  const latest = await book(court, day(5), 9 * 60, "Siti Aminah", "0123456789", "siti@example.test");
  await book(otherCourt, day(2), 9 * 60, "Somebody Else", "0123459999");
  await book(court, day(3), 9 * 60, "Ravi Kumar", "0198887777");
  await setCustomerNote(here, "0123456789", "Prefers court 1", null);
  // A no-show here counts as a strike where the venue counts them (three, here).
  await getDb().prepare("UPDATE venues SET strike_limit = 3 WHERE id = ?").run(here);
  await getDb().prepare("UPDATE bookings SET no_show = 1 WHERE id = ?").run(latest.id);

  const d = await createAdmin({ name: "Desk Raket", email: "desk@raket.test", password: "a long enough password", venueId: here, role: "desk" });
  if (!d.ok) throw new Error("admin");
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(d.admin.id)).token}`;
});

afterEach(async () => {
  await resetRateLimits();
});

describe("the counter's lookup by number", () => {
  it("reads a number however it is typed, from six digits", () => {
    expect(typedPrefixes("01234")).toEqual([]);
    expect(typedPrefixes("012345")).toContain("012345");
    expect(typedPrefixes("+60 12 345")).toContain("012345");
    expect(typedPrefixes("12 3456")).toContain("0123456");
  });

  it("offers only this venue's own customers, with the venue's note, strikes and waiver", async () => {
    const found = await knownCustomers(here, "012345");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "Siti Aminah", phone: "0123456789", email: "siti@example.test", lastDate: day(5), note: "Prefers court 1", strikes: { count: 1, limit: 3 }, waiverSigned: true });
    // The other venue's customer on a number with the same beginning is not this venue's to see.
    expect((await knownCustomers(here, "0123459999")).map((c) => c.name)).toEqual([]);
    expect((await knownCustomers(there, "012345")).map((c) => c.name)).toEqual(["Somebody Else"]);
    expect(await knownCustomers(here, "+60 12-345")).toHaveLength(1);
    expect(await knownCustomers(here, "01234")).toEqual([]);
  });

  it("answers staff of the venue only, and counts every lookup against the staff account", async () => {
    const res = await lookupGet(get(`/api/admin/customer-lookup?venueId=${here}`, "0198887"));
    expect(res.status).toBe(200);
    expect((await res.json()).customers.map((c: { name: string }) => c.name)).toEqual(["Ravi Kumar"]);
    expect((await lookupGet(get(`/api/admin/customer-lookup?venueId=${there}`, "012345"))).status).toBe(403);
    expect((await lookupGet(get(`/api/admin/customer-lookup?venueId=${here}`, "012345", ""))).status).toBe(401);
    for (let i = 0; i < 239; i++) await lookupGet(get(`/api/admin/customer-lookup?venueId=${here}`, "0170000000"));
    expect((await lookupGet(get(`/api/admin/customer-lookup?venueId=${here}`, "0170000000"))).status).toBe(429);
  });
});

describe("the day list's search by number", () => {
  it("finds part of a number, today's bookings first, then the days to come soonest first, then those gone by", async () => {
    const today = await book(court, day(1), 11 * 60, "Siti Aminah", "0123456789");
    const past = await book(court, day(1), 13 * 60, "Siti Aminah", "0123456789");
    await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(todayISO(), today.id);
    await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(day(-3), past.id);
    const hits = await searchBookings("3456789", [here]);
    expect(hits.map((h) => h.date)).toEqual([todayISO(), day(2), day(5), day(-3)]);
    // Only the venues given.
    expect((await searchBookings("3459999", [here])).length).toBe(0);
    expect((await searchBookings("3459999", [there])).length).toBe(1);
    // As typed with the country code too.
    expect((await searchBookings("+60 12 345 6789", [here])).length).toBe(4);
  });
});
