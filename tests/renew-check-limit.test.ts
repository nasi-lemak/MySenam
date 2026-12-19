import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { BOOKING_LINK_HEADER } from "../src/lib/booking-phone";
import { setHouseRules } from "../src/lib/house-rules";
import { createBookingSeries, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import * as renewRoute from "../src/app/api/bookings/renew/route";
import { withLink, withPhone } from "./helpers/booking-phone";

/**
 * B314 (the journey walk of 19 December 2026): My Booking's renewal check (`GET /api/bookings/renew`) counted in the booking
 * lookup's 20 per 10 minutes per address, so a family or a club on one Wi-Fi looking their bookings up used it up and the page
 * opened by the booking's own link silently showed no renewal. A request carrying the booking's own signed link, checked for
 * that code, counts in a bucket of its own (as many again); one without it, or with a link that does not check, still counts
 * in the lookup's, so guessing a code and number is held as before.
 */

let code: string;
let phone: string;
let n = 0;

beforeAll(async () => {
  const v = await createVenue({ name: "Renew Limit Hall", area: "Ampang", address: "x", phone: "0312977314", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error("venue");
  expect((await setHouseRules(v.venue.id, { aheadDays: 60, seriesWeeks: 26 })).ok).toBe(true);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20, capacity: 1 });
  if (!c.ok) throw new Error(c.error);
  phone = "0177314001";
  const made = await createBookingSeries({ courtId: c.court.id, date: addDays(todayISO("Asia/Kuala_Lumpur"), 1), weeks: 2, start: 600, end: 660, name: "Aisyah Rahman", phone });
  if (!made.ok) throw new Error(made.error);
  code = made.bookings[1].code;
});

const check = (address: string, how: "none" | "link" | "forged") => {
  const req = withPhone(new NextRequest(`http://localhost/api/bookings/renew?code=${code}`, { headers: { "x-forwarded-for": address } }), phone);
  if (how === "link") withLink(req, code);
  if (how === "forged") req.headers.set(BOOKING_LINK_HEADER, "zzzzzz.0123456789abcdef0123456789abcdef");
  return renewRoute.GET(req);
};

describe("the renewal check's rate limit", () => {
  it("by the booking's own link, is not used up by lookups from the same address", async () => {
    const address = `10.31.4.${++n}`;
    // Twenty lookups by code and number from this address: the lookup's budget is gone.
    for (let i = 0; i < 20; i++) expect((await check(address, "none")).status).toBe(403);
    expect((await check(address, "none")).status).toBe(429);
    expect((await check(address, "forged")).status).toBe(429);
    // The page opened by the booking's own link still finds out.
    const res = await check(address, "link");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { renewal: { code: string } }).renewal).toBeTruthy();
  });

  it("by the link, is held to a budget of its own, and does not lend it to lookups without one", async () => {
    const address = `10.31.4.${++n}`;
    for (let i = 0; i < 20; i++) expect((await check(address, "link")).status).toBe(200);
    expect((await check(address, "link")).status).toBe(429);
    // The lookup's budget is untouched by the link's, and is still twenty.
    expect((await check(address, "none")).status).toBe(403);
  });
});
