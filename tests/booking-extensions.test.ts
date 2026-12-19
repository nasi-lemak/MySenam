import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { GET as extendGet, POST as extendPost } from "../src/app/api/admin/bookings/extend/route";
import { POST as checkInPost } from "../src/app/api/admin/check-in/route";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { updatePolicy } from "../src/lib/booking-policy";
import { getDb } from "../src/lib/db";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createResources } from "../src/lib/resources";
import { createBooking, createVenue, extendBooking, findBookingByCode, quoteFor, setPaymentStatus, venueHours } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import type { Court } from "../src/lib/types";

/**
 * Extending a booking by time at the desk (docs/features/venue-operations.md#more-time-on-a-booking):
 * 30 or 60 minutes more while the court is free after it, checked in or not; held on under the
 * claims as any booking (buffers included), the court's rules and hours enforced, the time priced
 * by the booking's own quote and added to what is owed, or taken by the method staff say. And
 * *In & paid*: checked in and paid by that method in one request.
 */

let venueId: number;
let courts: Court[];
let deskCookie: string;
let otherDeskCookie: string;
let allDay: number;
let allDayCourt: Court;
let secondAllDayCourt: Court;
const date = addDays(todayISO(), 4);
const SIX = 18 * 60;
let n = 0;
const phone = () => `0166${String(++n).padStart(6, "0")}`;

const req = (method: string, url: string, body?: unknown, cookie = deskCookie) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9", cookie },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

async function book(court: Court, start: number, end: number, day = date) {
  const made = await createBooking({ courtId: court.id, date: day, start, end, name: "Extender", phone: phone() });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

beforeAll(async () => {
  const v = await createVenue({ name: "Extension Arena", area: "Cheras", address: "1 Jalan Lanjut", phone: "0312340000", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  const made = await createResources({ venueId, sport: "badminton", count: 2, offPeakRate: 20, peakRate: 30 });
  if (!made.ok) throw new Error(made.error);
  courts = made.courts;
  // By the half hour, an hour to two and a half; a quarter of an hour kept free after each booking on the first court.
  expect((await updatePolicy({ venue: venueId, sport: "badminton" }, { startEvery: 30, lengthStep: 30, minLength: 60, maxLength: 150 })).ok).toBe(true);
  expect((await updatePolicy({ court: courts[0].id }, { bufferAfter: 15 })).ok).toBe(true);

  const all = await createVenue({ name: "All Hours Hall", area: "Cheras", address: "2 Jalan Lanjut", phone: "0312340001", openMin: 0, closeMin: 24 * 60 });
  if (!all.ok) throw new Error(all.error);
  allDay = all.venue.id;
  const c = await createResources({ venueId: allDay, sport: "badminton", count: 2, offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  allDayCourt = c.courts[0];
  secondAllDayCourt = c.courts[1];

  const d = await createAdmin({ name: "Dina Desk", email: "desk@extend.test", password: "a long enough password", venueId, role: "desk" });
  if (!d.ok) throw new Error("admin");
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(d.admin.id)).token}`;
  const o = await createAdmin({ name: "Hall Desk", email: "desk@allhours.test", password: "a long enough password", venueId: allDay, role: "desk" });
  if (!o.ok) throw new Error("admin");
  otherDeskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(o.admin.id)).token}`;
});

afterEach(async () => {
  await resetRateLimits();
});

describe("extending a booking by time", () => {
  it("prices the time added by the booking's own quote, previewed first with nothing kept", async () => {
    const b = await book(courts[1], SIX, SIX + 60);
    const preview = await extendBooking(b.code, 30, { preview: true });
    expect(preview).toMatchObject({ ok: true, preview: true, until: SIX + 90, added: 30 });
    // Nothing changed by a preview.
    expect(await findBookingByCode(b.code)).toMatchObject({ endMin: SIX + 60, totalPrice: b.totalPrice });

    // The whole new span quoted less the span it had: the same quote any booking of that time is given.
    const quote = async (end: number) => {
      const q = await quoteFor({ courtId: courts[1].id, date, start: SIX, end });
      if (!q.ok) throw new Error(q.error);
      return q.quote.total;
    };
    const difference = Math.round(((await quote(SIX + 90)) - (await quote(SIX + 60))) * 100) / 100;
    expect(difference).toBeGreaterThan(0);
    const done = await extendBooking(b.code, 30);
    expect(done).toMatchObject({ ok: true, preview: false, priceChange: difference, until: SIX + 90 });
    expect(await findBookingByCode(b.code)).toMatchObject({ endMin: SIX + 90, totalPrice: b.totalPrice + difference, paymentStatus: "unpaid" });
  });

  it("extends a booking already checked in", async () => {
    const b = await book(courts[1], SIX + 180, SIX + 240);
    await getDb().prepare("INSERT INTO check_ins (booking_id, source) VALUES (?, 'desk')").run(b.id);
    expect(await extendBooking(b.code, 60)).toMatchObject({ ok: true, until: SIX + 300 });
    expect(await findBookingByCode(b.code)).toMatchObject({ endMin: SIX + 300 });
  });

  it("is refused where the court is not free after it, its buffer counted by the database as for any booking", async () => {
    const day = addDays(date, 1);
    const first = await book(courts[0], SIX, SIX + 60, day);
    // The next booking an hour after it: with the quarter hour kept free, an hour more would run into it.
    await book(courts[0], SIX + 120, SIX + 180, day);
    expect(await extendBooking(first.code, 60)).toMatchObject({ ok: false, code: "EXTEND_TAKEN" });
    expect(await findBookingByCode(first.code)).toMatchObject({ endMin: SIX + 60 });
    // Half an hour leaves the quarter hour: allowed.
    expect(await extendBooking(first.code, 30)).toMatchObject({ ok: true, until: SIX + 90 });
  });

  it("keeps to the court's rules and hours: no longer than it sells, never past closing", async () => {
    const day = addDays(date, 2);
    const long = await book(courts[1], SIX, SIX + 120, day);
    expect(await extendBooking(long.code, 30)).toMatchObject({ ok: true, until: SIX + 150 });
    // Two and a half hours is the most: no more.
    expect(await extendBooking(long.code, 30)).toMatchObject({ ok: false, code: "MAX_HOURS" });
    const late = await book(courts[1], 22 * 60 - 60, 22 * 60 + 30, day);
    expect(await extendBooking(late.code, 60)).toMatchObject({ ok: false, code: "HOURS_OUTSIDE_OPENING" });
    // Only 30 or 60.
    expect(await extendBooking(late.code, 45)).toMatchObject({ ok: false, code: "EXTEND_MINUTES" });
  });

  it("is refused on a paid booking until staff say how the difference is paid, a method never assumed", async () => {
    const b = await book(courts[1], SIX, SIX + 60, addDays(date, 3));
    expect((await setPaymentStatus(b.code, true, "cash", "manager", null)).ok).toBe(true);
    expect(await extendBooking(b.code, 30)).toMatchObject({ ok: false, code: "EXTEND_PAID_METHOD" });
    expect(await findBookingByCode(b.code)).toMatchObject({ endMin: SIX + 60 });
  });
});

describe("the desk's routes", () => {
  it("previews, extends and takes the payment by the method said, all logged", async () => {
    const b = await book(courts[1], 9 * 60, 10 * 60, addDays(date, 5));
    const preview = await extendGet(req("GET", `/api/admin/bookings/extend?code=${b.code}&minutes=60`));
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ until: 11 * 60 });
    expect((await extendPost(req("POST", "/api/admin/bookings/extend", { code: b.code, minutes: 60, via: "bitcoin" }))).status).toBe(400);
    const res = await extendPost(req("POST", "/api/admin/bookings/extend", { code: b.code, minutes: 60, via: "transfer" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.booking).toMatchObject({ endMin: 11 * 60, paymentStatus: "paid", paidVia: "transfer" });
    const log = await listActivity([venueId], { bookingCode: b.code });
    expect(log.map((e) => e.action)).toEqual(expect.arrayContaining(["booking.extended", "payment.paid"]));
    // Another venue's desk cannot: to them the code is not found (OPS-17).
    expect((await extendPost(req("POST", "/api/admin/bookings/extend", { code: b.code, minutes: 30 }, otherDeskCookie))).status).toBe(404);
  });

  it("checks a booking in and takes its payment in one request (In & paid); a method is never assumed", async () => {
    const { zone } = await venueHours(allDay);
    const [h, m] = new Date().toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).split(":").map(Number);
    const start = Math.ceil((h * 60 + m + 1) / 60) * 60; // bookings here start on the hour
    // Too near midnight for a booking today to fit before the day ends: nothing to check in.
    if (start + 60 > 24 * 60) return;
    const today = todayISO(zone);
    const made = await createBooking({ courtId: allDayCourt.id, date: today, start, end: start + 60, name: "Walk In", phone: phone() });
    if (!made.ok) throw new Error(made.error);
    expect((await checkInPost(req("POST", "/api/admin/check-in", { code: made.booking.code, paidVia: "cheque" }, otherDeskCookie))).status).toBe(400);
    const res = await checkInPost(req("POST", "/api/admin/check-in", { code: made.booking.code, paidVia: "qr" }, otherDeskCookie));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.paymentError).toBeUndefined();
    expect(await findBookingByCode(made.booking.code)).toMatchObject({ paymentStatus: "paid", paidVia: "qr" });
    expect((await findBookingByCode(made.booking.code))?.checkedInAt).toBeTruthy();
    const log = await listActivity([allDay], { bookingCode: made.booking.code });
    expect(log.find((e) => e.action === "payment.paid")?.detail).toContain("on check-in");
  });

  it("In & paid takes only the amount the row showed: a share paid meanwhile refuses the payment, the check-in stands (B259)", async () => {
    const { zone } = await venueHours(allDay);
    const [h, m] = new Date().toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).split(":").map(Number);
    const start = Math.ceil((h * 60 + m + 1) / 60) * 60; // the next hour, within check-in's hour before
    if (start + 60 > 24 * 60) return;
    const made = await createBooking({ courtId: secondAllDayCourt.id, date: todayISO(zone), start, end: start + 60, name: "Walk In Late", phone: phone() });
    if (!made.ok) throw new Error(made.error);
    const shown = Math.round(made.booking.totalPrice * 100);
    // An amount without a method, or not a whole positive number of cents, is refused before anybody is checked in.
    expect((await checkInPost(req("POST", "/api/admin/check-in", { code: made.booking.code, expectedCounterCents: shown }, otherDeskCookie))).status).toBe(400);
    expect((await checkInPost(req("POST", "/api/admin/check-in", { code: made.booking.code, paidVia: "cash", expectedCounterCents: 12.5 }, otherDeskCookie))).status).toBe(400);
    expect((await findBookingByCode(made.booking.code))?.checkedInAt).toBeFalsy();
    // A player's share lands after the desk read the day list.
    await getDb().prepare("UPDATE bookings SET shares_paid = 5 WHERE id = ?").run(made.booking.id);
    const stale = await checkInPost(req("POST", "/api/admin/check-in", { code: made.booking.code, paidVia: "cash", expectedCounterCents: shown }, otherDeskCookie));
    expect(stale.status).toBe(200);
    expect((await stale.json()).paymentError).toMatchObject({ code: "COUNTER_AMOUNT_CHANGED" });
    const after = await findBookingByCode(made.booking.code);
    expect(after).toMatchObject({ paymentStatus: "unpaid" });
    expect(after?.checkedInAt).toBeTruthy();
    // Paid with the amount now due.
    const right = await setPaymentStatus(made.booking.code, true, "cash", "desk", undefined, allDay, shown - 500);
    expect(right.ok).toBe(true);
  });
});
