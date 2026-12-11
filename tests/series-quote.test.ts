import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { setCourtRates } from "../src/lib/dated-changes";
import { creditOverWeeks } from "../src/lib/pricing";
import { createCourt, createVenue, getCourt } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as quote } from "../src/app/api/quote/route";
import { POST as book } from "../src/app/api/bookings/route";

/**
 * A weekly booking priced week by week (B125): `GET /api/quote?…&weeks=N` prices the same court and time on each weekly
 * date with the booking's own pricing (`quoteFor`), so across a price changed from a date the weeks after it are at the
 * new price, and each equals what the booking then charges that week. What credit pays of the weeks is worked out week
 * by week, each whole or not at all, as the booking pays them (`creditOverWeeks`).
 */

let courtId: number;
const first = addDays(todayISO(), 3);
// The price changes from the third week.
const changeFrom = addDays(first, 14);
let ip = 0;

beforeAll(async () => {
  const v = await createVenue({ name: "Series Hall", area: "Ampang", address: "1 Jalan Minggu", phone: "0312340077", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  courtId = c.court.id;
  const changed = await setCourtRates((await getCourt(courtId))!, { from: changeFrom, offPeakRate: 32, peakRate: 32 });
  if (!changed.ok) throw new Error(changed.error);
});

const ask = async (query: string) => {
  const res = await quote(new NextRequest(`http://localhost/api/quote?${query}`, { headers: { "x-forwarded-for": `198.51.100.${++ip}` } }));
  return { status: res.status, body: await res.json() };
};

describe("a weekly booking's quote", () => {
  it("prices each week on its own date, across a dated price change", async () => {
    const { status, body } = await ask(`courtId=${courtId}&date=${first}&start=600&end=660&weeks=4`);
    expect(status).toBe(200);
    expect(body.total).toBe(20);
    expect(body.series.map((w: { date: string; total: number; allowed: boolean }) => [w.date, w.total, w.allowed])).toEqual([
      [first, 20, true],
      [addDays(first, 7), 20, true],
      [changeFrom, 32, true],
      [addDays(first, 21), 32, true],
    ]);
  });

  it("is what the booking then charges each week", async () => {
    const { body } = await ask(`courtId=${courtId}&date=${first}&start=720&end=780&weeks=4`);
    // A weekly booking is an account's.
    const made = await registerUser({ name: "Weekly Test", email: "weekly@series-quote.test", phone: "0129990077", password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    const cookie = `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}`;
    const res = await book(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.200", cookie },
        body: JSON.stringify({ courtId, date: first, start: 720, end: 780, weeks: 4, name: "Weekly Test", phone: "0129990077" }),
      })
    );
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const booked = (await res.json()) as { bookings: { date: string; totalPrice: number }[] };
    expect(booked.bookings.map((b) => [b.date, b.totalPrice])).toEqual(body.series.map((w: { date: string; total: number }) => [w.date, w.total]));
  });

  it("gives no weeks for one week, and refuses more weeks than any booking runs", async () => {
    expect((await ask(`courtId=${courtId}&date=${first}&start=600&end=660`)).body.series).toBeUndefined();
    expect((await ask(`courtId=${courtId}&date=${first}&start=600&end=660&weeks=27`)).status).toBe(400);
  });
});

describe("what credit pays of the weeks", () => {
  it("pays week by week in order, each whole or not at all, and says what the rest come to", () => {
    expect(creditOverWeeks([20, 20, 32, 32], 50)).toEqual({ covered: 2, left: 64 });
    // A week it cannot pay is left, and a cheaper one after it still paid.
    expect(creditOverWeeks([20, 32, 20], 45)).toEqual({ covered: 2, left: 32 });
    expect(creditOverWeeks([15, 15], 30)).toEqual({ covered: 2, left: 0 });
    expect(creditOverWeeks([15.1, 15.1], 30.2)).toEqual({ covered: 2, left: 0 });
  });
});
