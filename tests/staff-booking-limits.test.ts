import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { setHouseRules } from "../src/lib/house-rules";
import { POLICIES, rateLimitSubject, resetRateLimits } from "../src/lib/rate-limit";
import { createResources } from "../src/lib/resources";
import { createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import * as bookingsRoute from "../src/app/api/bookings/route";

/**
 * The limit on making bookings (B139; lib/booking-limit.ts, docs/architecture/security.md#rate-limiting): the venue's
 * own staff are counted per staff account and under a ceiling for the venue, never by the address they share; a
 * customer, nobody signed in, or a staff cookie that is not a valid session keeps the limit of 20 an hour per address.
 */

const ZONE = "Asia/Kuala_Lumpur";
const day = (k: number) => addDays(todayISO(ZONE), k);
let n = 0;
const phone = () => `0178${String(++n).padStart(6, "0")}`;

const post = async (body: Record<string, unknown>, address: string, cookie?: string) => {
  const res = await bookingsRoute.POST(
    new NextRequest("http://localhost/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": address, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    })
  );
  return res.status;
};
/** A free hour on the court: one a slot, over as many days as it takes (the venue is open 07:00 to 23:00). */
let next = 0;
const freeSlot = (courtId: number) => {
  const k = next++;
  const start = (7 + (k % 16)) * 60;
  return { courtId, date: day(2 + Math.floor(k / 16)), start, end: start + 60, name: "Walk In", phone: phone() };
};

let venue: number;
let court: number;
let otherCourt: number;
const staff: { id: number; cookie: string }[] = [];
let otherVenueStaff: string;

const staffAt = async (venueId: number, name: string) => {
  const made = await createAdmin({ name, email: `${name.toLowerCase().replace(/ /g, ".")}${++n}@limits.test`, password: "a long enough password", venueId, role: "desk" });
  if (!made.ok) throw new Error(made.error);
  return { id: made.admin.id, cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}` };
};

beforeAll(async () => {
  const make = async (name: string, ph: string) => {
    const v = await createVenue({ name, area: "Cheras", address: "x", phone: ph, openMin: 7 * 60, closeMin: 23 * 60 });
    if (!v.ok) throw new Error("venue");
    expect((await setHouseRules(v.venue.id, { aheadDays: 45 })).ok).toBe(true);
    const r = await createResources({ venueId: v.venue.id, sport: "badminton", name: "Court 1", offPeakRate: 20, peakRate: 20, capacity: 1 });
    if (!r.ok) throw new Error(r.error);
    return { venueId: v.venue.id, courtId: r.courts[0].id };
  };
  ({ venueId: venue, courtId: court } = await make("Limit Hall", "0312978001"));
  const other = await make("Other Hall", "0312978002");
  otherCourt = other.courtId;
  staff.push(await staffAt(venue, "Desk One"), await staffAt(venue, "Desk Two"));
  otherVenueStaff = (await staffAt(other.venueId, "Elsewhere Desk")).cookie;
});

beforeEach(async () => {
  await resetRateLimits();
});

describe("staff booking at their own venue (B139)", () => {
  it("25 bookings from one counter's address by two staff accounts all go through", async () => {
    const counter = "10.98.0.1";
    const answers: number[] = [];
    for (let i = 0; i < 25; i++) answers.push(await post(freeSlot(court), counter, staff[i % 2].cookie));
    expect(answers).toEqual(Array(25).fill(201));
  });

  it("a customer at that address is still held to 20 an hour, however many staff booked from it", async () => {
    const counter = "10.98.0.2";
    for (let i = 0; i < 22; i++) expect(await post(freeSlot(court), counter, staff[i % 2].cookie)).toBe(201);
    const answers: number[] = [];
    // The customer's own tries, refusals included, all count: 20 answered, the 21st refused.
    const wanted = freeSlot(court);
    for (let i = 0; i < 21; i++) answers.push(await post({ ...wanted, phone: phone() }, counter));
    expect(answers.slice(0, 20)).not.toContain(429);
    expect(answers[0]).toBe(201);
    expect(answers[20]).toBe(429);
    // Staff at the same address are not held by the customer's limit.
    expect(await post(freeSlot(court), counter, staff[0].cookie)).toBe(201);
  });

  it("a staff account over its own allowance is refused, while another staff account at the same counter goes on", async () => {
    for (let i = 0; i < POLICIES.staffBooking.limit; i++) expect(await rateLimitSubject("staffBooking", `admin:${staff[0].id}`)).toBeNull();
    const counter = "10.98.0.3";
    const refused = await bookingsRoute.POST(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": counter, cookie: staff[0].cookie },
        body: JSON.stringify(freeSlot(court)),
      })
    );
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(await post(freeSlot(court), counter, staff[1].cookie)).toBe(201);
  });

  it("the venue's ceiling holds every staff account of the venue, and no other venue's", async () => {
    for (let i = 0; i < POLICIES.venueBooking.limit; i++) expect(await rateLimitSubject("venueBooking", `venue:${venue}`)).toBeNull();
    expect(await post(freeSlot(court), "10.98.0.4", staff[0].cookie)).toBe(429);
    expect(await post(freeSlot(court), "10.98.0.5", staff[1].cookie)).toBe(429);
    // Another venue's staff, and customers at this one, are not held by it.
    expect(await post(freeSlot(otherCourt), "10.98.0.4", otherVenueStaff)).toBe(201);
    expect(await post(freeSlot(court), "10.98.0.6")).toBe(201);
  });

  it("the numbers are an hour's, the staff account's well above an address's and the venue's above both", () => {
    expect(POLICIES.staffBooking.windowMs).toBe(POLICIES.booking.windowMs);
    expect(POLICIES.venueBooking.windowMs).toBe(POLICIES.booking.windowMs);
    expect(POLICIES.staffBooking.limit).toBeGreaterThan(POLICIES.booking.limit);
    expect(POLICIES.venueBooking.limit).toBeGreaterThan(POLICIES.staffBooking.limit);
  });
});

describe("whoever is not staff of the venue booked keeps the public limit", () => {
  const twentyOneFrom = async (address: string, cookie?: string, courtId = court) => {
    const answers: number[] = [];
    const wanted = freeSlot(courtId);
    for (let i = 0; i < 21; i++) answers.push(await post({ ...wanted, phone: phone() }, address, cookie));
    return answers;
  };

  it("a forged staff cookie", async () => {
    const answers = await twentyOneFrom("10.98.1.1", `${ADMIN_SESSION_COOKIE}=${"f".repeat(64)}`);
    expect(answers.slice(0, 20)).not.toContain(429);
    expect(answers[20]).toBe(429);
  });

  it("an expired staff session", async () => {
    const lapsed = await staffAt(venue, "Lapsed Desk");
    await getDb().prepare("UPDATE admin_sessions SET expires_at = datetime('now', '-1 hour') WHERE admin_id = ?").run(lapsed.id);
    const answers = await twentyOneFrom("10.98.1.2", lapsed.cookie);
    expect(answers.slice(0, 20)).not.toContain(429);
    expect(answers[20]).toBe(429);
  });

  it("another venue's staff, booking here", async () => {
    const answers = await twentyOneFrom("10.98.1.3", otherVenueStaff);
    expect(answers.slice(0, 20)).not.toContain(429);
    expect(answers[20]).toBe(429);
  });
});
