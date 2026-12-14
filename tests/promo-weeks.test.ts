import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { authenticateAdmin, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { priceRefusal, readExpectedWeeks } from "../src/lib/booking-discounts";
import { getDb } from "../src/lib/db";
import { saveConcession } from "../src/lib/concessions";
import { setDiscountStacking } from "../src/lib/discounts";
import { concessionOff } from "../src/lib/pricing";
import { promoDiscount } from "../src/lib/promo-math";
import { createCourt, createPromoCode, createVenue, topUpWallet } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as quote } from "../src/app/api/quote/route";
import { POST as book } from "../src/app/api/bookings/route";

/**
 * A promo code on a weekly booking, checked on every week before booking (brief 9d): `GET /api/quote?weeks=N&promoCode=`
 * says for each week whether the code covers it and why not (its dates, weekdays and hours, its uses in turn, the
 * customer's own limit), the form shows the weeks it does not cover and the right total, and sends each week's price
 * (`expectedWeeks`); the booking then charges each week what was shown, never more.
 */

await ensureBootstrapAdmin();
const ADMIN_ID = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id;
const first = addDays(todayISO(), 3);
let venueId: number;
let courtId: number;
let ip = 0;

beforeAll(async () => {
  const v = await createVenue({ name: "Weeks Hall", area: "Ampang", address: "2 Jalan Minggu", phone: "0312340088", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  const c = await createCourt({ venueId, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  courtId = c.court.id;
  const codes: Parameters<typeof createPromoCode>[0][] = [
    // Runs out after the third week.
    { venueId, code: "MONTH10", description: "Ten percent this month", kind: "percent", value: 10, validFrom: todayISO(), validTo: addDays(first, 14), adminId: ADMIN_ID },
    { venueId, code: "STACK10", description: "Ten percent with concession", kind: "percent", value: 10, validFrom: todayISO(), validTo: addDays(first, 7), combinable: true, adminId: ADMIN_ID },
    // Once a customer (the form's default).
    { venueId, code: "ONCE5", description: "Five off once", kind: "amount", value: 5, validFrom: todayISO(), validTo: addDays(first, 90), maxPerCustomer: 1, adminId: ADMIN_ID },
    // Two uses left in all.
    { venueId, code: "TWO4", description: "Four off, two uses", kind: "amount", value: 4, validFrom: todayISO(), validTo: addDays(first, 90), maxUses: 2, adminId: ADMIN_ID },
  ];
  for (const one of codes) {
    const made = await createPromoCode(one);
    if (!made.ok) throw new Error(made.error);
  }
});

let people = 0;
async function signedIn() {
  const made = await registerUser({ name: "Weekly Player", email: `weekly${++people}@promo-weeks.test`, phone: `01299900${String(people).padStart(2, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { user: made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

type Week = { date: string; total: number; court: number; allowed: boolean; promo: { ok: boolean; discount?: number; code?: string; error?: string } | null };

const ask = async (query: string, cookie?: string) => {
  const res = await quote(new NextRequest(`http://localhost/api/quote?${query}`, { headers: { "x-forwarded-for": `198.51.100.${++ip}`, ...(cookie ? { cookie } : {}) } }));
  return { status: res.status, body: await res.json() };
};

const post = (body: Record<string, unknown>, cookie: string) =>
  book(
    new NextRequest("http://localhost/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${200 + ++ip}`, cookie },
      body: JSON.stringify(body),
    })
  );

/** Each week's price as the form shows it: the week's total less the code where it covers that week. */
const shown = (series: Week[]) => Object.fromEntries(series.map((w) => [w.date, Math.round((w.total - (w.promo?.ok ? (w.promo.discount ?? 0) : 0)) * 100)]));

describe("a code on a weekly booking, before booking", () => {
  it("is checked on every week: a code that runs out covers the weeks before, and says why not after", async () => {
    const { body } = await ask(`courtId=${courtId}&date=${first}&start=600&end=660&weeks=5&promoCode=MONTH10`);
    const series = body.series as Week[];
    expect(series.map((w) => w.promo?.ok)).toEqual([true, true, true, false, false]);
    expect(series[0].promo).toMatchObject({ ok: true, discount: 2 });
    expect(series[3].promo?.error).toContain("ran out");
  });

  it("counts a customer's own limit across the weeks: a code once a customer covers the first week only", async () => {
    const me = await signedIn();
    const { body } = await ask(`courtId=${courtId}&date=${first}&start=660&end=720&weeks=3&promoCode=ONCE5`, me.cookie);
    expect((body.series as Week[]).map((w) => (w.promo?.ok ? "ok" : w.promo?.code))).toEqual(["ok", "PROMO_YOUR_LIMIT", "PROMO_YOUR_LIMIT"]);
  });

  it("counts the code's uses left across the weeks", async () => {
    const { body } = await ask(`courtId=${courtId}&date=${first}&start=720&end=780&weeks=4&promoCode=TWO4`);
    expect((body.series as Week[]).map((w) => (w.promo?.ok ? "ok" : w.promo?.code))).toEqual(["ok", "ok", "STK_USED_UP", "STK_USED_UP"]);
  });
});

describe("the weekly booking then charges each week what was shown", () => {
  it("is booked at the preview's total, week by week, with the code only on the weeks it covers", async () => {
    const me = await signedIn();
    const { body } = await ask(`courtId=${courtId}&date=${first}&start=780&end=840&weeks=5&promoCode=MONTH10`, me.cookie);
    const expectedWeeks = shown(body.series);
    const res = await post({ courtId, date: first, start: 780, end: 840, weeks: 5, name: "Weekly Player", phone: me.user.phone, promoCode: "MONTH10", expectedWeeks }, me.cookie);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const made = (await res.json()) as { bookings: { date: string; totalPrice: number }[] };
    expect(Object.fromEntries(made.bookings.map((b) => [b.date, Math.round(b.totalPrice * 100)]))).toEqual(expectedWeeks);
    const total = made.bookings.reduce((s, b) => s + b.totalPrice, 0);
    expect(total).toBe(18 * 3 + 20 * 2);
  });

  it("settles from credit at the preview's total where the code covers only some weeks (not refused as a code refused)", async () => {
    const me = await signedIn();
    const topped = await topUpWallet({ userId: me.user.id, amount: 100, adminId: ADMIN_ID, venueId });
    expect(topped.ok).toBe(true);
    const { body } = await ask(`courtId=${courtId}&date=${first}&start=840&end=900&weeks=3&promoCode=ONCE5`, me.cookie);
    const expectedWeeks = shown(body.series);
    const res = await post(
      { courtId, date: first, start: 840, end: 900, weeks: 3, name: "Weekly Player", phone: me.user.phone, promoCode: "ONCE5", payFromWallet: true, expectedWeeks },
      me.cookie
    );
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const made = (await res.json()) as { bookings: { totalPrice: number; paymentStatus: string }[] };
    expect(made.bookings.map((b) => b.totalPrice)).toEqual([15, 20, 20]);
    expect(made.bookings.every((b) => b.paymentStatus === "paid")).toBe(true);
  });

  it("is refused with the price now, nothing kept, where a week would cost more than shown", async () => {
    const me = await signedIn();
    const { body } = await ask(`courtId=${courtId}&date=${first}&start=900&end=960&weeks=3&promoCode=ONCE5`, me.cookie);
    // A preview claiming the code on every week (as the form did before each week was checked).
    const wrong = Object.fromEntries((body.series as Week[]).map((w) => [w.date, Math.round((w.total - 5) * 100)]));
    const res = await post({ courtId, date: first, start: 900, end: 960, weeks: 3, name: "Weekly Player", phone: me.user.phone, promoCode: "ONCE5", expectedWeeks: wrong }, me.cookie);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "PRICE_CHANGED", vars: { cents: 5500 } });
    const kept = (await getDb().prepare("SELECT COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'confirmed'").get(me.user.id)) as { n: number | string };
    expect(Number(kept.n)).toBe(0);
  });

  it("settles a whole-booking concession and expiring code from credit at the shown weekly prices (B163)", async () => {
    const me = await signedIn();
    expect((await setDiscountStacking(venueId, "promotion")).ok).toBe(true);
    const concession = await saveConcession(venueId, { name: "Student weekly", percent: 25, proof: "student card", scope: "booking" });
    if (!concession.ok) throw new Error(concession.error);
    expect((await topUpWallet({ userId: me.user.id, amount: 100, adminId: ADMIN_ID, venueId })).ok).toBe(true);
    const { body } = await ask(`courtId=${courtId}&date=${first}&start=960&end=1020&weeks=3&promoCode=STACK10`, me.cookie);
    const expectedWeeks = Object.fromEntries((body.series as Week[]).map(w => {
      const off = concessionOff(w.court, 25);
      const code = w.promo?.ok ? promoDiscount({ kind: "percent", value: 10 }, w.court - off) : 0;
      return [w.date, Math.round((w.total - off - code) * 100)];
    }));
    const res = await post({ courtId, date: first, start: 960, end: 1020, weeks: 3, name: "Weekly Player", phone: me.user.phone, concessionId: concession.concession.id, promoCode: "STACK10", payFromWallet: true, expectedWeeks }, me.cookie);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const made = (await res.json()) as { bookings: { date: string; totalPrice: number; paymentStatus: string }[] };
    expect(Object.fromEntries(made.bookings.map(b => [b.date, Math.round(b.totalPrice * 100)]))).toEqual(expectedWeeks);
    expect(made.bookings.map(b => b.totalPrice)).toEqual([13.5, 13.5, 15]);
    expect(made.bookings.every(b => b.paymentStatus === "paid")).toBe(true);
  });

  it("honors the price ceiling when the venue chooses a court for the series", async () => {
    const me = await signedIn();
    const { body } = await ask(`venueId=${venueId}&sport=badminton&date=${first}&start=1020&end=1080&weeks=2&promoCode=MONTH10`, me.cookie);
    const expectedWeeks = shown(body.series);
    const res = await post({ venueId, sport: "badminton", date: first, start: 1020, end: 1080, weeks: 2, name: "Weekly Player", phone: me.user.phone, promoCode: "MONTH10", expectedWeeks }, me.cookie);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const made = (await res.json()) as { bookings: { date: string; totalPrice: number }[] };
    expect(Object.fromEntries(made.bookings.map(b => [b.date, Math.round(b.totalPrice * 100)]))).toEqual(expectedWeeks);
  });

  it("reads expectedWeeks strictly, and checks each week against its own price", () => {
    expect(readExpectedWeeks(undefined)).toBeNull();
    expect(readExpectedWeeks({ "2027-01-01": 1800 })?.get("2027-01-01")).toBe(1800);
    expect(readExpectedWeeks({ "2027-01-01": 18.5 })).toBeUndefined();
    expect(readExpectedWeeks({ tomorrow: 1800 })).toBeUndefined();
    expect(readExpectedWeeks({ "2027-02-30": 1800 })).toBeUndefined();
    expect(readExpectedWeeks([1800])).toBeUndefined();
    const weeks = new Map([
      ["2027-01-01", 1800],
      ["2027-01-08", 2000],
    ]);
    const none = { promoError: "This code ran out.", promoErrorCode: null, concessionError: null };
    // The second week at its price without the code, as shown: fine, even settling at once.
    expect(priceRefusal([{ date: "2027-01-01", totalPrice: 18 }, { date: "2027-01-08", totalPrice: 20 }], null, none, true, weeks)).toBeNull();
    expect(priceRefusal([{ date: "2027-01-15", totalPrice: 20 }], null, none, false, weeks)).toMatchObject({ code: "PRICE_CHANGED" });
    expect(priceRefusal([{ date: "2027-01-01", totalPrice: 9 }, { date: "2027-01-01", totalPrice: 9 }], null, none, false, weeks)).toMatchObject({ code: "PRICE_CHANGED" });
    // A week skipped: fine.
    expect(priceRefusal([{ date: "2027-01-01", totalPrice: 18 }], null, none, true, weeks)).toBeNull();
    // A week dearer than shown: refused with the price now.
    expect(priceRefusal([{ date: "2027-01-01", totalPrice: 20 }, { date: "2027-01-08", totalPrice: 20 }], null, none, true, weeks)).toMatchObject({ code: "PRICE_CHANGED", vars: { cents: 4000 } });
    // A concession refused still refuses where the booking settles at once.
    expect(priceRefusal([{ date: "2027-01-01", totalPrice: 18 }], null, { ...none, concessionError: { error: "No." } }, true, weeks)).toMatchObject({ code: "DISCOUNT_NOT_APPLIED" });
    // Without the weeks, as before: a code refused on a request that settles at once refuses.
    expect(priceRefusal([{ date: "2027-01-01", totalPrice: 20 }], null, none, true)).toMatchObject({ code: "DISCOUNT_NOT_APPLIED" });
  });
});
