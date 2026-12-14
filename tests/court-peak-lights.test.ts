import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { PATCH as courtPatch } from "../src/app/api/admin/courts/[id]/route";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { setCourtLights, setCourtOwnPeak } from "../src/lib/court-pricing";
import { getDb } from "../src/lib/db";
import { bookingSale } from "../src/lib/documents";
import { setPeakRules } from "../src/lib/peak";
import { priceBooking } from "../src/lib/pricing";
import { receiptLineText } from "../src/lib/receipts";
import { venueReport } from "../src/lib/reports";
import {
  applyPromo,
  cancelBooking,
  createBooking,
  createCourt,
  createPromoCode,
  createVenue,
  extendBooking,
  findBookingByCode,
  getCourt,
  getAvailability,
  quoteFor,
  rescheduleBooking,
  setPaymentStatus,
} from "../src/lib/store";
import { addDays, dayOfWeek, DEFAULT_PEAK, todayISO } from "../src/lib/time";
import { translator } from "../src/lib/i18n";
import type { Court } from "../src/lib/types";

/**
 * Peak hours per court and a lights fee (docs/features/pricing.md#a-courts-own-peak-hours and #lights; the team's
 * decisions of 23 November 2026): a court's own peak windows over the venue's, and so much an hour for the part of a
 * booking at or after a time of day, its own line in the quote, the receipt and the report, taxed as the court time is,
 * not discounted by a code or a member's price, and given back with the booking.
 */

let venueId: number;
let own: Court;
let plain: Court;
let managerCookie: string;
let adminId: number;
let n = 0;
const phone = () => `0177${String(++n).padStart(6, "0")}`;
const H = (h: number) => h * 60;

/** The next working day (Monday to Thursday) at least two days out, then the one a week after, and so on. */
function weekday(k = 0): string {
  let d = addDays(todayISO(), 2);
  while (![1, 2, 3, 4].includes(dayOfWeek(d))) d = addDays(d, 1);
  return addDays(d, 7 * k);
}

beforeAll(async () => {
  const v = await createVenue({ name: "Lit Arena", area: "PJ", address: "1 Jalan", phone: "0312345678" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  // The venue's peak: weekdays 18:00 to midnight, weekends all day.
  expect((await setPeakRules(venueId, { weekdayFrom: H(18), weekdayUntil: H(24), weekendDays: [0, 6], weekendFrom: 0, weekendUntil: H(24) })).ok).toBe(true);
  const a = await createCourt({ venueId, name: "Court A", sport: "badminton", offPeakRate: 20, peakRate: 40 });
  const b = await createCourt({ venueId, name: "Court B", sport: "badminton", offPeakRate: 20, peakRate: 40 });
  if (!a.ok || !b.ok) throw new Error("court");
  // Court A: peak from 17:00 on weekdays, and lights at RM10 an hour from 19:00.
  expect((await setCourtOwnPeak(a.court.id, { weekday: { from: H(17), until: H(22) }, weekend: null })).ok).toBe(true);
  expect((await setCourtLights(a.court.id, { perHour: 10, fromMin: H(19) })).ok).toBe(true);
  own = (await getCourt(a.court.id))!;
  plain = (await getCourt(b.court.id))!;
  const m = await createAdmin({ name: "Mona Manager", email: "manager@lit.test", password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error("admin");
  adminId = m.admin.id;
  managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(m.admin.id)).token}`;
});

describe("a court's own peak hours", () => {
  it("are kept on the court and checked", async () => {
    expect(own.ownPeak).toEqual({ weekday: { from: H(17), until: H(22) }, weekend: null });
    expect(plain.ownPeak).toBeNull();
    expect(await setCourtOwnPeak(plain.id, { weekday: { from: H(20), until: H(18) } })).toMatchObject({ ok: false });
    expect(await setCourtOwnPeak(plain.id, { weekday: { from: H(18), until: H(30) } })).toMatchObject({ ok: false });
  });

  it("price each court across the peak boundary by its own window, the venue's elsewhere", async () => {
    const date = weekday();
    // 16:00–18:00: an hour off-peak then an hour of peak on Court A (from 17:00); all off-peak on Court B (from 18:00).
    const a = await quoteFor({ courtId: own.id, date, start: H(16), end: H(18) });
    const b = await quoteFor({ courtId: plain.id, date, start: H(16), end: H(18) });
    if (!a.ok || !b.ok) throw new Error("quote");
    expect(a.quote.court).toBe(60);
    expect(b.quote.court).toBe(40);
    // 21:30–22:30 on Court A: half peak, half off-peak (its window ends at 22:00), plus the lights.
    const late = await quoteFor({ courtId: own.id, date, start: H(21.5), end: H(22.5) });
    if (!late.ok) throw new Error("quote");
    expect(late.quote.court).toBe(30);
    // The weekend keeps the venue's window: all day peak.
    expect(priceBooking({ court: own, date: "2026-12-05", span: { start: H(10), end: H(11) }, rules: { ...DEFAULT_PEAK, weekendDays: [0, 6] } }).court).toBe(40);
  });
});

describe("a lights fee", () => {
  it("includes mandatory lights once in the grid cell price, not just in the final quote", async () => {
    const date = weekday();
    const grid = (await getAvailability(venueId, date, "badminton")).find((row) => row.court.id === own.id)!;
    const before = grid.slots.find((s) => s.minute === H(18))!;
    const after = grid.slots.find((s) => s.minute === H(19))!;
    expect(before.available).toBe(true);
    expect(after.available).toBe(true);
    expect(before.rate).toBe(40 * grid.grid / 60);
    expect(after.rate).toBe(50 * grid.grid / 60);
  });

  it("is charged for the part of a booking at or after its time, as a line of its own, not per player", () => {
    const q = priceBooking({ court: own, date: weekday(), span: { start: H(18), end: H(20) }, rules: { ...DEFAULT_PEAK, weekdayFrom: H(18), weekdayUntil: H(24) } });
    expect(q.lights).toBe(10);
    expect(q.court).toBe(80);
    expect(q.total).toBe(90);
    expect(q.lines.find((l) => l.kind === "lights")).toMatchObject({ start: H(19), minutes: 60, rate: 10, amount: 10 });
    // Wholly before it: none.
    expect(priceBooking({ court: own, date: weekday(), span: { start: H(10), end: H(12) } }).lights).toBe(0);
    // Ninety minutes of it: fifteen.
    expect(priceBooking({ court: own, date: weekday(), span: { start: H(19), end: H(20.5) } }).lights).toBe(15);
    // Players do not multiply it.
    expect(priceBooking({ court: { ...own, perPlayer: true }, date: weekday(), span: { start: H(19), end: H(20) }, players: 4 }).lights).toBe(10);
    // A member's price is the court's; the lights stay as they are.
    const member = priceBooking({ court: { ...own, memberOffPeakRate: 10, memberPeakRate: 20 }, date: weekday(), span: { start: H(18), end: H(20) }, member: true });
    expect(member.lights).toBe(10);
  });

  it("is kept with the booking, on the receipt as its own line, in the report, and given back with it", async () => {
    const date = weekday(1);
    const made = await createBooking({ courtId: own.id, date, start: H(18), end: H(20), name: "Lina", phone: phone() });
    if (!made.ok) throw new Error(made.error);
    expect(made.booking.totalPrice).toBe(90);
    const stored = (await getDb().prepare("SELECT lights_fee::float AS lights FROM bookings WHERE id = ?").get(made.booking.id)) as { lights: number };
    expect(stored.lights).toBe(10);
    const sale = (await bookingSale(made.booking.id))!;
    const lights = sale.lines.find((l) => l.lights);
    expect(lights).toMatchObject({ amount: 10, description: "Lights from 7:00 PM" });
    expect(sale.lines[0].amount).toBe(80);
    expect(sale.lines.reduce((s, l) => s + l.amount, 0)).toBe(90);
    expect(receiptLineText(translator("ms"), lights!)).toBe("Lampu dari 7:00 PTG");
    expect((await venueReport(venueId, date, date))!.lights).toEqual({ bookings: 1, amount: 10 });

    // Paid at the counter, then cancelled in time: the whole price goes back, lights and all.
    expect((await setPaymentStatus(made.booking.code, true, "cash", "manager", null)).ok).toBe(true);
    expect((await cancelBooking(made.booking.code, made.booking.phone)).ok).toBe(true);
    const note = (await getDb()
      .prepare("SELECT n.total::float AS total FROM receipts n WHERE n.kind = 'credit_note' AND n.source = ?")
      .get(`booking:${made.booking.id}`)) as { total: number } | undefined;
    expect(note?.total).toBe(90);
    expect((await venueReport(venueId, date, date))!.lights).toEqual({ bookings: 0, amount: 0 });
  });

  it("keeps the sold lights threshold after the court changes it, without guessing legacy values (B165)", async () => {
    const made = await createBooking({ courtId: own.id, date: weekday(), start: H(21), end: H(22), name: "Lights history", phone: phone() });
    if (!made.ok) throw new Error(made.error);
    const db = getDb();
    expect(await db.prepare("SELECT lights_from_min FROM bookings WHERE id = ?").get(made.booking.id)).toMatchObject({ lights_from_min: H(19) });
    try {
      expect((await setCourtLights(own.id, { perHour: 10, fromMin: H(18) })).ok).toBe(true);
      const sale = (await bookingSale(made.booking.id))!;
      expect(sale.lines.find(l => l.lights)).toMatchObject({ amount: 10, description: "Lights from 7:00 PM", lights: { fromMin: H(19) } });
      expect(sale.lines.reduce((sum, l) => sum + l.amount, 0)).toBe(made.booking.totalPrice);
      // A pre-migration booking has no trustworthy threshold.
      await db.prepare("UPDATE bookings SET lights_from_min = NULL WHERE id = ?").run(made.booking.id);
      const legacy = (await bookingSale(made.booking.id))!.lines.find(l => l.lights)!;
      expect(legacy).toMatchObject({ amount: 10, description: "Lights", lights: { fromMin: null } });
      expect(receiptLineText(translator("ms"), legacy)).toBe("Lampu");
      expect(receiptLineText(translator("en"), legacy)).toBe("Lights");
    } finally {
      await setCourtLights(own.id, { perHour: 10, fromMin: H(19) });
    }
  });

  it("adds lights in fractions of the currency to an unpaid booking's extension, keeping the sold threshold (B165)", async () => {
    // RM7.50 an hour for an hour more: a fractional amount the extension's own SQL must accept as it is.
    expect((await setCourtLights(plain.id, { perHour: 7.5, fromMin: H(19) })).ok).toBe(true);
    try {
      const made = await createBooking({ courtId: plain.id, date: weekday(1), start: H(19), end: H(20), name: "Lit extension", phone: phone() });
      if (!made.ok) throw new Error(made.error);
      const extended = await extendBooking(made.booking.code, 60);
      expect(extended).toMatchObject({ ok: true, until: H(21) });
      const row = (await getDb().prepare("SELECT lights_fee::float AS lights, lights_from_min FROM bookings WHERE id = ?").get(made.booking.id)) as { lights: number; lights_from_min: number | null };
      expect(row).toEqual({ lights: 15, lights_from_min: H(19) });
      const sale = (await bookingSale(made.booking.id))!;
      expect(sale.lines.find((l) => l.lights)).toMatchObject({ amount: 15, description: "Lights from 7:00 PM" });
    } finally {
      await setCourtLights(plain.id, null);
    }
  });

  it("is not discounted by a promo code, which is for the court rate", async () => {
    const made = await createBooking({ courtId: own.id, date: weekday(0), start: H(18), end: H(20), name: "Pak Promo", phone: phone() });
    if (!made.ok) throw new Error(made.error);
    const promo = await createPromoCode({ venueId, code: "HALFLIT", description: "Half off", kind: "percent", value: 50, validFrom: todayISO(), validTo: addDays(todayISO(), 60), adminId });
    if (!promo.ok) throw new Error(promo.error);
    const applied = await applyPromo(made.booking.id, "HALFLIT");
    expect(applied.ok).toBe(true);
    // Half of the RM80 court time; the RM10 lights in full.
    expect((await findBookingByCode(made.booking.code))!.totalPrice).toBe(50);
    const sale = (await bookingSale(made.booking.id))!;
    expect(sale.lines.find((l) => l.lights)!.amount).toBe(10);
    expect(sale.lines.find((l) => l.description.startsWith("Promo"))!.amount).toBe(-40);
  });

  it("follows a booking moved to another time before it is paid", async () => {
    const date = weekday(1);
    const made = await createBooking({ courtId: own.id, date, start: H(20), end: H(22), name: "Mo Mover", phone: phone() });
    if (made.ok) expect(made.booking.totalPrice).toBe(100);
    if (!made.ok) throw new Error(made.error);
    const moved = await rescheduleBooking(made.booking.code, { date, start: H(10), courtId: own.id }, "staff");
    expect(moved.ok).toBe(true);
    const row = (await getDb().prepare("SELECT lights_fee::float AS lights, total_price::float AS total FROM bookings WHERE id = ?").get(made.booking.id)) as { lights: number; total: number };
    expect(row).toEqual({ lights: 0, total: 40 });
  });
});

describe("set by a manager in Courts & rates", () => {
  const patch = (id: number, body: unknown) =>
    courtPatch(
      new NextRequest(`http://localhost/api/admin/courts/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: managerCookie, "x-forwarded-for": "203.0.113.40" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: String(id) }) }
    );

  it("saves a court's own peak hours and lights fee, refuses nonsense, and clears them back to the venue's", async () => {
    const ok = await patch(plain.id, { ownPeak: { weekday: { from: H(17), until: H(23) }, weekend: null }, lights: { perHour: 8, fromMin: H(19.5) } });
    expect(ok.status).toBe(200);
    expect((await ok.json()).court).toMatchObject({ ownPeak: { weekday: { from: H(17), until: H(23) }, weekend: null }, lights: { perHour: 8, fromMin: H(19.5) } });
    expect((await patch(plain.id, { lights: { perHour: 0, fromMin: H(19) } })).status).toBe(400);
    expect((await patch(plain.id, { lights: { perHour: 5 } })).status).toBe(400);
    const cleared = await patch(plain.id, { ownPeak: null, lights: null });
    expect((await cleared.json()).court).toMatchObject({ ownPeak: null, lights: null });
  });
});
