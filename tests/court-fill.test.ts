import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { registerUser } from "../src/lib/auth";
import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, type Admin } from "../src/lib/admin-auth";
import { GET as fillRead, POST as fillApprove, PUT as fillLimits } from "../src/app/api/admin/court-fill/route";
import { rateLimitSubject } from "../src/lib/rate-limit";
import { getDb } from "../src/lib/db";
import { saveProfile } from "../src/lib/player-profiles";
import { savePlayIntent, removePlayIntent } from "../src/lib/play-intents";
import { setVenueDemandConsent, venueDemandBand } from "../src/lib/court-fill-demand";
import { approveFillOffer, courtFillOffers, courtFillReport, fillDateAllowed, fillSettings, saveFillSettings } from "../src/lib/court-fill";
import {
  allowedLengths, bookableSpans, courtMinutes, demandBand, FILL_DEFAULTS, fillTotals, mostAtOnce, offerLength, openSpans, readFillSettings, union, withCode,
} from "../src/lib/court-fill-capacity";
import {
  applyPromo, blockSlots, createBooking, createClassSessions, createCourt, createVenue, quoteFor, quotePromo, updateCourt,
} from "../src/lib/store";
import { createOutage } from "../src/lib/outages";
import { setCourtParts } from "../src/lib/court-links";
import { setDateHours } from "../src/lib/date-hours";
import { setHoursChange } from "../src/lib/dated-changes";
import { holdNewBookings, releaseExpiredHolds } from "../src/lib/holds";
import { savePolicy } from "../src/lib/booking-policy";
import { setPeakRules } from "../src/lib/peak";
import { setCourtLights, setCourtOwnPeak } from "../src/lib/court-pricing";
import { createTournament } from "../src/lib/tournaments";
import { segmentCount } from "../src/lib/marketing";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import type { PlayIntent } from "../src/lib/play-intent";
import type { StartOption } from "../src/lib/types";

const H = (h: number) => h * 60;
let n = 0;
const uniq = () => ++n;

/** A weekday (Monday to Thursday) two to six days ahead: inside Fill's week, past its lead time, and off-peak until 18:00 by default. */
function weekday(): string {
  for (let i = 2; i <= 6; i++) {
    const d = addDays(todayISO(), i);
    if ([1, 2, 3, 4].includes(dayOfWeek(d))) return d;
  }
  throw new Error("no weekday");
}

/** A venue open 08:00 to 23:00 with `courts` badminton courts at RM20 off-peak and RM40 peak (each `rates` where given), and its manager. */
async function venue(courts: number, rates: { offPeak: number; peak: number }[] = []) {
  const k = uniq();
  const v = await createVenue({ name: `Fill venue ${k}`, area: `Fill area ${k}`, address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
  if (!v.ok) throw new Error(v.error);
  const ids: number[] = [];
  for (let i = 0; i < courts; i++) {
    const r = rates[i] ?? { offPeak: 20, peak: 40 };
    const c = await createCourt({ venueId: v.venue.id, name: `Court ${String.fromCharCode(65 + i)}`, sport: "badminton", offPeakRate: r.offPeak, peakRate: r.peak });
    if (!c.ok) throw new Error(c.error);
    ids.push(c.court.id);
  }
  const m = await createAdmin({ name: `Fill manager ${k}`, email: `fill-manager-${k}@example.my`, password: "example password", venueId: v.venue.id });
  if (!m.ok) throw new Error(m.error);
  return { venueId: v.venue.id, area: `Fill area ${k}`, courts: ids, admin: m.admin };
}

async function book(courtId: number, date: string, start: number, minutes = 60) {
  const k = uniq();
  const made = await createBooking({ courtId, date, start, minutes, name: `Walk-in ${k}`, phone: `0175${String(k).padStart(6, "0")}`, email: `walk-in-${k}@example.my` });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

const report = async (admin: Admin, venueId: number, date: string) => (await courtFillReport(admin, venueId, "badminton", date))!;
const row = (r: Awaited<ReturnType<typeof report>>, start: number) => r.slots.find((s) => s.startMin === start);

beforeEach(() => { vi.stubEnv("MYSENAM_MARKETPLACE", "on"); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("Fill My Empty Courts: the arithmetic", () => {
  it("merges spans and reads bookable time from the board's starts, not its distinct start times", () => {
    expect(union([{ start: 60, end: 120 }, { start: 0, end: 60 }, { start: 200, end: 200 }, { start: 100, end: 150 }])).toEqual([{ start: 0, end: 150 }]);
    // Starts every 30 minutes, each able to run an hour: one 150-minute free stretch, not five one-hour slots.
    const starts: StartOption[] = [0, 30, 60, 90].map((minute) => ({ minute, maxLength: 60 }));
    expect(bookableSpans(starts)).toEqual([{ start: 0, end: 150 }]);
    expect(openSpans([{ minute: 0 }, { minute: 60, blocked: true }, { minute: 120, outside: true }, { minute: 180 }], 60)).toEqual([{ start: 0, end: 60 }, { start: 180, end: 240 }]);
  });

  it("never counts two courts that share a space at once", () => {
    // A pitch (1) over two halves (2, 3): the halves free together are two bookings, the pitch and a half one.
    const pitch = new Map([[1, [10, 11]], [2, [10]], [3, [11]], [4, [12]]]);
    expect(mostAtOnce([1, 2, 3], pitch)).toBe(2);
    expect(mostAtOnce([1, 2], pitch)).toBe(1);
    expect(mostAtOnce([1, 4], pitch)).toBe(2);
    // Two pitches over the same court take each other through it.
    const two = new Map([[1, [10]], [2, [10]], [3, [20]]]);
    expect(mostAtOnce([1, 2, 3], two)).toBe(2);
    // An hour with the pitch and both halves free is two court-hours, not three.
    const spans = new Map([[1, [{ start: 0, end: 60 }]], [2, [{ start: 0, end: 120 }]], [3, [{ start: 0, end: 60 }]]]);
    expect(courtMinutes(spans, pitch)).toBe(2 * 60 + 60);
    expect(courtMinutes(spans, pitch, { start: 60, end: 120 })).toBe(60);
  });

  it("finds the offer's length from the court's own lengths and step", () => {
    const policy = (p: Partial<{ lengths: number[] | null; minLength: number; maxLength: number; lengthStep: number }>) =>
      ({ startEvery: 60, startOffset: 0, startTimes: null, lengths: null, minLength: 60, maxLength: 240, lengthStep: 60, defaultLength: 60, noticeMinutes: 0, ...p });
    expect(allowedLengths(policy({ minLength: 90, maxLength: 180, lengthStep: 30 }))).toEqual([90, 120, 150, 180]);
    expect(offerLength({ minute: 600, maxLength: 180 }, policy({ minLength: 90, maxLength: 180, lengthStep: 30 }))).toBe(90);
    expect(offerLength({ minute: 600, maxLength: 120 }, policy({ minLength: 30, maxLength: 120, lengthStep: 30 }))).toBe(60);
    expect(offerLength({ minute: 600, maxLength: 120 }, policy({ lengths: [45] }))).toBeNull();
    // Only 60 fits from here, though the rules start at 90: nothing.
    expect(offerLength({ minute: 600, maxLength: 60 }, policy({ minLength: 90, maxLength: 180, lengthStep: 30 }))).toBeNull();
    expect(offerLength({ minute: 600, maxLength: 240, lengths: [120] }, policy({ lengths: [60, 120] }))).toBe(120);
  });

  it("keeps a venue's limits inside the system's bounds", () => {
    expect(FILL_DEFAULTS).toEqual({ maxPercent: 20, maxUses: 10, leadMinutes: 180 });
    expect(readFillSettings({ maxPercent: 15, maxUses: 4, leadHours: 6 })).toEqual({ ok: true, settings: { maxPercent: 15, maxUses: 4, leadMinutes: 360 } });
    expect(readFillSettings({ maxPercent: 31, maxUses: 4, leadHours: 6 })).toEqual({ ok: false, field: "maxPercent" });
    expect(readFillSettings({ maxPercent: 4, maxUses: 4, leadHours: 6 })).toEqual({ ok: false, field: "maxPercent" });
    expect(readFillSettings({ maxPercent: 10, maxUses: 0, leadHours: 6 })).toEqual({ ok: false, field: "maxUses" });
    expect(readFillSettings({ maxPercent: 10, maxUses: 21, leadHours: 6 })).toEqual({ ok: false, field: "maxUses" });
    expect(readFillSettings({ maxPercent: 10, maxUses: 2, leadHours: 0 })).toEqual({ ok: false, field: "leadHours" });
    expect(readFillSettings({ maxPercent: 10, maxUses: 2, leadHours: 49 })).toEqual({ ok: false, field: "leadHours" });
    expect(readFillSettings({ maxPercent: 10.5, maxUses: 2, leadHours: 3 })).toEqual({ ok: false, field: "maxPercent" });
    expect(readFillSettings({ maxPercent: "10", maxUses: 2, leadHours: 3 })).toEqual({ ok: false, field: "maxPercent" });
  });

  it("shows demand only as coarse fixed bands, nothing under ten", () => {
    expect([0, 1, 5, 9, 10, 24, 25, 49, 50, 500].map(demandBand)).toEqual([null, null, null, null, "10–24", "10–24", "25–49", "25–49", "50+", "50+"]);
  });

  it("adds up what the offers came to, and what the codes took off, to the sen", () => {
    expect(fillTotals([])).toEqual({ offers: 0, emailed: 0, redeemed: 0, bookings: 0, charged: 0, discount: 0, beforeDiscount: 0 });
    expect(fillTotals([
      { emails: 1, recipients: 30, bookings: 2, charged: 36.1, discount: 3.9 },
      { emails: 0, recipients: 0, bookings: 0, charged: 0, discount: 0 },
      { emails: 2, recipients: 50, bookings: 1, charged: 18.05, discount: 1.95 },
    ])).toEqual({ offers: 3, emailed: 2, redeemed: 2, bookings: 3, charged: 54.15, discount: 5.85, beforeDiscount: 60 });
    // The code comes off the court time, never the lights: RM30 charged, RM20 of it court time, 15% off is RM3.
    expect(withCode({ total: 30, discountable: 20 }, 15)).toBe(27);
    expect(withCode({ total: 10.05, discountable: 10.05 }, 20)).toBe(8.04);
    expect(withCode({ total: null, discountable: null }, 10)).toBeNull();
  });

  it("accepts only dates in the bounded window", () => {
    const today = todayISO();
    expect(fillDateAllowed(today, today)).toBe(true);
    expect(fillDateAllowed(addDays(today, 6), today)).toBe(true);
    expect(fillDateAllowed(addDays(today, 7), today)).toBe(false);
    expect(fillDateAllowed(addDays(today, -1), today)).toBe(false);
  });
});

describe("Fill My Empty Courts: unused court-hours from the booking board", () => {
  it("counts every free court-hour against the open ones, and a booking takes its hour off", async () => {
    const date = weekday();
    const v = await venue(2);
    const before = await report(v.admin, v.venueId, date);
    expect(before.bookable).toBe(true);
    expect(before.openCourtHours).toBe(2 * 15);
    expect(before.freeCourtHours).toBe(2 * 15);
    expect(before.slots.map((s) => s.startMin)).toEqual(Array.from({ length: 15 }, (_, i) => H(8 + i)));
    expect(before.slots.every((s) => s.freeCourts === 2 && s.endMin === s.startMin + 60)).toBe(true);
    await book(v.courts[0], date, H(10));
    const after = await report(v.admin, v.venueId, date);
    expect(after.freeCourtHours).toBe(2 * 15 - 1);
    expect(after.openCourtHours).toBe(2 * 15);
    expect(row(after, H(10))!.freeCourts).toBe(1);
  });

  it("counts a pitch and the courts on its floor once (linked courts, shared spaces)", async () => {
    const date = weekday();
    const v = await venue(3);
    const [pitch, half1, half2] = v.courts;
    expect((await setCourtParts(pitch, [half1, half2])).ok).toBe(true);
    const r = await report(v.admin, v.venueId, date);
    // Two halves' worth of floor, never the pitch on top: 2 × 15, not 3 × 15.
    expect(r.openCourtHours).toBe(30);
    expect(r.freeCourtHours).toBe(30);
    expect(row(r, H(9))!.freeCourts).toBe(2);
    // The pitch booked takes both halves; one half booked takes the pitch.
    await book(pitch, date, H(10));
    await book(half1, date, H(12));
    const after = await report(v.admin, v.venueId, date);
    expect(row(after, H(10))).toBeUndefined();
    expect(row(after, H(12))!.freeCourts).toBe(1);
    expect(after.freeCourtHours).toBe(30 - 2 - 1);
  });

  it("follows the opening hours, hours from a date and special hours for one date", async () => {
    const date = weekday();
    const later = await venue(1);
    // Hours from the date on: 09:00 to 12:00.
    expect((await setHoursChange(later.venueId, { from: date, openMin: H(9), closeMin: H(12) })).ok).toBe(true);
    const fromDate = await report(later.admin, later.venueId, date);
    expect(fromDate.openCourtHours).toBe(3);
    expect(fromDate.freeCourtHours).toBe(3);
    expect(fromDate.slots.map((s) => s.startMin)).toEqual([H(9), H(10), H(11)]);
    const special = await venue(2);
    // Special hours for that one date: 14:00 to 18:00, the whole venue.
    expect((await setDateHours(special.venueId, { date, openMin: H(14), closeMin: H(18), reason: "Staff training" })).ok).toBe(true);
    const oneDay = await report(special.admin, special.venueId, date);
    expect(oneDay.openCourtHours).toBe(2 * 4);
    expect(oneDay.slots.map((s) => s.startMin)).toEqual([H(14), H(15), H(16), H(17)]);
    // The next day keeps the usual hours.
    expect((await report(special.admin, special.venueId, addDays(date, 1))).openCourtHours).toBe(2 * 15);
  });

  it("leaves out a court out of service and time blocked by staff", async () => {
    const date = weekday();
    const v = await venue(3);
    expect((await createOutage({ courtId: v.courts[2], startsOn: date, endsOn: date, adminId: v.admin.id })).ok).toBe(true);
    expect((await blockSlots(v.courts[1], date, { start: H(10), end: H(12) }, "Repainting lines")).ok).toBe(true);
    const r = await report(v.admin, v.venueId, date);
    expect(r.openCourtHours).toBe(15 + 13);
    expect(r.freeCourtHours).toBe(15 + 13);
    expect(row(r, H(10))!.freeCourts).toBe(1);
    expect(row(r, H(9))!.freeCourts).toBe(2);
  });

  it("treats a temporary booking hold as taken until it lapses", async () => {
    const date = weekday();
    const v = await venue(1);
    const held = await book(v.courts[0], date, H(9));
    expect(await holdNewBookings([held.id], 15)).not.toBeNull();
    expect(row(await report(v.admin, v.venueId, date), H(9))).toBeUndefined();
    await getDb().prepare("UPDATE bookings SET hold_until = datetime('now', '-1 minutes') WHERE id = ?").run(held.id);
    expect(await releaseExpiredHolds()).toBeGreaterThanOrEqual(1);
    expect(row(await report(v.admin, v.venueId, date), H(9))!.freeCourts).toBe(1);
  });

  it("leaves out a class's and a competition's time", async () => {
    const date = weekday();
    const v = await venue(2);
    const cls = await createClassSessions({ courtId: v.courts[0], name: "Fill beginners", instructor: "Coach", date, start: H(10), end: H(11), capacity: 1, price: 10 });
    expect(cls).toMatchObject({ ok: true });
    const cup = await createTournament({ venueId: v.venueId, name: `Fill Cup ${uniq()}`, sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8,
      startsOn: date, endsOn: date, startHour: 14, endHour: 17, courtIds: [v.courts[1]] }, v.admin.id);
    expect(cup.ok).toBe(true);
    const r = await report(v.admin, v.venueId, date);
    expect(row(r, H(10))!.freeCourts).toBe(1);
    expect(row(r, H(14))!.freeCourts).toBe(1);
    expect(row(r, H(15))!.freeCourts).toBe(1);
    expect(r.freeCourtHours).toBe(2 * 15 - 1 - 3);
  });

  it("prices by each court's peak hours, and with mandatory lights and fees in", async () => {
    const date = weekday();
    const v = await venue(2, [{ offPeak: 20, peak: 40 }, { offPeak: 25, peak: 45 }]);
    // Court A's own peak from 10:00 to 12:00; the venue's from 18:00.
    expect((await setCourtOwnPeak(v.courts[0], { weekday: { from: H(10), until: H(12) }, weekend: null })).ok).toBe(true);
    // Court B's lights, RM10 an hour from 17:00.
    expect((await setCourtLights(v.courts[1], { perHour: 10, fromMin: H(17) })).ok).toBe(true);
    const r = await report(v.admin, v.venueId, date);
    expect(row(r, H(9))).toMatchObject({ offPeak: true, blocked: null, courtName: "Court A", total: 20, discountable: 20 });
    expect(row(r, H(10))).toMatchObject({ offPeak: false, blocked: "peak" });
    // 17:00: Court A at RM20, Court B at RM25 plus RM10 of lights; the cheapest is A.
    expect(row(r, H(17))).toMatchObject({ offPeak: true, courtName: "Court A", total: 20 });
    expect(row(r, H(18))).toMatchObject({ offPeak: false, blocked: "peak" });
    // With Court A taken at 17:00, Court B is the price: as the quote prices it, lights in, and the code off its court time only.
    await book(v.courts[0], date, H(17));
    const lit = row(await report(v.admin, v.venueId, date), H(17))!;
    const quoted = await quoteFor({ courtId: v.courts[1], date, start: H(17), end: H(18) });
    if (!quoted.ok) throw new Error("quote");
    expect(lit).toMatchObject({ courtName: "Court B", total: quoted.quote.total, discountable: quoted.quote.court });
    expect(lit.total).toBe(35);
    expect(lit.discountable).toBe(25);
    // A setup fee is part of what the customer pays, not of what a code comes off.
    await savePolicy({ court: v.courts[1] }, { setupFee: 5 });
    expect(row(await report(v.admin, v.venueId, date), H(17))).toMatchObject({ total: 40, discountable: 25 });
  });

  it("offers the length the court's rules take, and counts free time a booking could still use", async () => {
    const date = weekday();
    const v = await venue(3);
    const [padel, fixed, shortOnly] = v.courts;
    await savePolicy({ court: padel }, { minLength: 90, maxLength: 180, lengthStep: 30, defaultLength: 90, startEvery: 30, startOffset: 0 });
    await savePolicy({ court: fixed }, { lengths: [120], defaultLength: 120 });
    await savePolicy({ court: shortOnly }, { lengths: [45], defaultLength: 45, startEvery: 60, startOffset: 0 });
    const r = await report(v.admin, v.venueId, date);
    // Each court's rules give the offer a different length (90 for padel, 120 for the other); the hour's offer is for the
    // one most courts can be booked for at once: two hours, which padel takes too (90 to 180 in half hours).
    const nine = row(r, H(9))!;
    expect(nine).toMatchObject({ freeCourts: 2, endMin: H(11) });
    // The 45-minute court takes no offer (a code needs an hour), but its free time is still unused time: 15 × 45 minutes.
    expect(r.freeCourtHours).toBeCloseTo(15 + 15 + (15 * 45) / 60, 2);
    // A start every 90 minutes from midnight (09:00, 10:30, 12:00 … 21:00 within the hours): offers at the starts on the
    // hour; unused time from the first start to the end of the last booking that fits, 09:00 to 22:30, not the open hours.
    const stepped = await venue(1);
    await savePolicy({ court: stepped.courts[0] }, { startEvery: 90, startOffset: 0, minLength: 90, maxLength: 90, lengthStep: 90, defaultLength: 90 });
    const s = await report(stepped.admin, stepped.venueId, date);
    expect(s.slots.map((x) => [x.startMin, x.endMin])).toEqual([[H(9), H(10.5)], [H(12), H(13.5)], [H(15), H(16.5)], [H(18), H(19.5)], [H(21), H(22.5)]]);
    expect(s.freeCourtHours).toBe(13.5);
    expect(s.openCourtHours).toBe(15);
  });
});

describe("Fill My Empty Courts: approving and redeeming an offer", () => {
  it("rechecks capacity, price, peak, lead time and the venue's limits when the manager approves", async () => {
    const date = weekday();
    const v = await venue(2);
    const nine = row(await report(v.admin, v.venueId, date), H(9))!;
    const input = { venueId: v.venueId, sport: "badminton", date, startMin: H(9), percent: 10, expectedTotal: nine.total! };
    expect(await approveFillOffer({ ...v.admin, role: "desk" }, input)).toBeNull();
    // Above the venue's limit (20% by default), or below the system's 5%.
    expect(await approveFillOffer(v.admin, { ...input, percent: 25 })).toEqual({ ok: false, reason: "percent", maxPercent: 20 });
    expect(await approveFillOffer(v.admin, { ...input, percent: 4 })).toMatchObject({ ok: false, reason: "percent" });
    // The price changed since the scan: refused with the price now.
    expect((await updateCourt(v.courts[0], { offPeakRate: 22 })).ok).toBe(true);
    expect((await updateCourt(v.courts[1], { offPeakRate: 22 })).ok).toBe(true);
    expect(await approveFillOffer(v.admin, input)).toEqual({ ok: false, reason: "priceChanged", total: 22 });
    // Peak now on a court that could take it.
    expect((await setCourtOwnPeak(v.courts[1], { weekday: { from: H(9), until: H(10) }, weekend: null })).ok).toBe(true);
    expect(await approveFillOffer(v.admin, { ...input, expectedTotal: 22 })).toMatchObject({ ok: false, reason: "peak" });
    expect((await setCourtOwnPeak(v.courts[1], null)).ok).toBe(true);
    // Sold since: no court free.
    await book(v.courts[0], date, H(9));
    await book(v.courts[1], date, H(9));
    expect(await approveFillOffer(v.admin, { ...input, expectedTotal: 22 })).toEqual({ ok: false, reason: "taken" });
    // Good for the courts free, up to the venue's own limit.
    expect(await saveFillSettings(v.admin, v.venueId, { maxPercent: 15, maxUses: 1, leadMinutes: 180 })).toBe(true);
    const ten = row(await report(v.admin, v.venueId, date), H(10))!;
    expect(ten.freeCourts).toBe(2);
    const made = await approveFillOffer(v.admin, { ...input, startMin: H(10), percent: 15, expectedTotal: ten.total! });
    expect(made).toMatchObject({ ok: true, maxUses: 1, endMin: H(11) });
    expect(await approveFillOffer(v.admin, { ...input, startMin: H(10), percent: 15, expectedTotal: ten.total! })).toMatchObject({ ok: false, reason: "offered" });
    const kept = await getDb().prepare("SELECT end_min, percent, approved_prices, approved_by FROM court_fill_offers WHERE venue_id = ?").get(v.venueId) as Record<string, unknown>;
    const prices = typeof kept.approved_prices === "string" ? JSON.parse(kept.approved_prices) : kept.approved_prices;
    expect(kept).toMatchObject({ end_min: H(11), percent: 15, approved_by: v.admin.id });
    expect(prices).toEqual({ [String(v.courts[0])]: 22, [String(v.courts[1])]: 22 });
  });

  it("gives no offer to an hour that starts sooner than the venue's lead time", async () => {
    const v = await venue(1);
    const tomorrow = addDays(todayISO(), 1);
    // Peak only in the evening, weekend too, so tomorrow has off-peak hours to be "soon" whatever day it is.
    expect((await setCourtOwnPeak(v.courts[0], { weekday: { from: H(18), until: H(23) }, weekend: { from: H(18), until: H(23) } })).ok).toBe(true);
    expect(await saveFillSettings(v.admin, v.venueId, { maxPercent: 20, maxUses: 5, leadMinutes: 48 * 60 })).toBe(true);
    const r = await report(v.admin, v.venueId, tomorrow);
    expect(r.slots.length).toBeGreaterThan(0);
    expect(r.slots.every((s) => s.blocked === "soon" || s.blocked === "peak")).toBe(true);
    const first = r.slots.find((s) => s.blocked === "soon")!;
    expect(await approveFillOffer(v.admin, { venueId: v.venueId, sport: "badminton", date: tomorrow, startMin: first.startMin, percent: 10, expectedTotal: first.total! }))
      .toMatchObject({ ok: false, reason: "soon" });
  });

  it("rechecks what it was approved on when a customer uses the code", async () => {
    const date = weekday();
    const v = await venue(3);
    // Court C needs a staff sign-off: not an ordinary court, so not one the code was approved for.
    await savePolicy({ court: v.courts[2] }, { signOff: true });
    const nine = row(await report(v.admin, v.venueId, date), H(9))!;
    expect(nine.freeCourts).toBe(2);
    const made = await approveFillOffer(v.admin, { venueId: v.venueId, sport: "badminton", date, startMin: H(9), percent: 10, expectedTotal: nine.total! });
    if (!made?.ok) throw new Error("approve");
    const q = { venueId: v.venueId, code: made.code, sport: "badminton", date, hours: 1, startMin: H(9), endMin: H(10), price: 20 };
    expect(await quotePromo({ ...q, courtId: v.courts[0] })).toMatchObject({ ok: true, discount: 2 });
    expect(await quotePromo({ ...q, courtId: v.courts[2] })).toMatchObject({ ok: false, code: "FILL_OTHER_COURT" });
    expect(await quotePromo(q)).toMatchObject({ ok: false, code: "FILL_COURT_TIME_ONLY" });
    // A cheaper price takes the percent off the lower price.
    expect(await quotePromo({ ...q, courtId: v.courts[0], price: 15 })).toMatchObject({ ok: true, discount: 1.5 });
    // The rate went up since the approval: a booking at the new price is not given the code, and says why.
    expect((await updateCourt(v.courts[1], { offPeakRate: 24 })).ok).toBe(true);
    const dearer = await book(v.courts[1], date, H(9));
    expect(await applyPromo(dearer.id, made.code)).toMatchObject({ ok: false, code: "FILL_PRICE_ROSE", vars: { amount: "20.00" } });
    // On a court still at the approved price, the booking takes it.
    const plain = await book(v.courts[0], date, H(9));
    expect(await applyPromo(plain.id, made.code)).toMatchObject({ ok: true, discount: 2, newTotal: 18 });
    // The venue made the hour peak since: refused, however it is priced.
    expect((await setPeakRules(v.venueId, { weekdayFrom: H(8), weekdayUntil: H(24), weekendDays: [0, 6], weekendFrom: 0, weekendUntil: H(24) })).ok).toBe(true);
    expect(await quotePromo({ ...q, courtId: v.courts[0] })).toMatchObject({ ok: false, code: "FILL_NOW_PEAK" });
    // Its outcome: one booking, charged after the code, the discount, and the full price; and the email that carried it.
    await getDb().prepare("INSERT INTO marketing_campaigns (venue_id, subject, body, recipients) VALUES (?, ?, ?, ?)")
      .run(v.venueId, "Quiet morning courts", `Use ${made.code.toLowerCase()} for 10% off at 9 AM.`, 34);
    const history = await courtFillOffers(v.admin, v.venueId, "badminton", date);
    expect(history.offers[0]).toMatchObject({ code: made.code, endMin: H(10), emails: 1, recipients: 34, confirmedBookings: 1, bookingValue: 18, discountGiven: 2 });
    expect(history.totals).toEqual({ offers: 1, emailed: 1, redeemed: 1, bookings: 1, charged: 18, discount: 2, beforeDiscount: 20 });
  });

  it("creates only restricted codes, sends nothing, and answers a manager for their own venue only", async () => {
    const date = weekday();
    const v = await venue(2);
    const db = getDb();
    const nine = row(await report(v.admin, v.venueId, date), H(9))!;
    const campaigns = await db.prepare("SELECT COUNT(*)::int AS n FROM marketing_campaigns").get();
    const made = await approveFillOffer(v.admin, { venueId: v.venueId, sport: "badminton", date, startMin: H(9), percent: 10, expectedTotal: nine.total! });
    if (!made?.ok) throw new Error("approve");
    expect(made.code).toMatch(/^FILL-/);
    const q = { venueId: v.venueId, code: made.code, sport: "badminton", date, hours: 1, startMin: H(9), endMin: H(10), price: 20, courtId: v.courts[0] };
    expect((await quotePromo({ ...q, startMin: H(10), endMin: H(11) })).ok).toBe(false);
    expect((await quotePromo({ ...q, date: addDays(date, 1) })).ok).toBe(false);
    expect(await db.prepare("SELECT COUNT(*)::int AS n FROM marketing_campaigns").get()).toEqual(campaigns);
    expect(row(await report(v.admin, v.venueId, date), H(9))!).toMatchObject({ blocked: "offered", offer: { code: made.code, limit: 2 } });
  });
});

describe("Fill My Empty Courts: the routes", () => {
  async function cookieFor(venueId: number, role: "manager" | "desk") {
    const made = await createAdmin({ name: "Fill " + role, email: `fill-route-${role}-${uniq()}@example.my`, password: "example password", venueId, role });
    if (!made.ok) throw new Error(made.error);
    return `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}`;
  }
  const read = (cookie: string, venueId: number, date: string, extra = "") =>
    fillRead(new NextRequest(`http://localhost/api/admin/court-fill?venueId=${venueId}&sport=badminton&date=${date}${extra}`, { headers: { cookie } }));
  const limits = (cookie: string, body: Record<string, unknown>) => fillLimits(new NextRequest("http://localhost/api/admin/court-fill", {
    method: "PUT", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body),
  }));

  it("counts a manager's reads of empty hours in Fill's own limit, not the group plans' votes", async () => {
    const v = await venue(1);
    const cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(v.admin.id)).token}`;
    const date = addDays(todayISO(), 1);
    expect((await read(cookie, v.venueId, date)).status).not.toBe(429);
    for (let i = 0; i < 40; i++) await rateLimitSubject("planVote", `court-fill-read:${v.admin.id}`);
    expect((await read(cookie, v.venueId, date)).status).not.toBe(429);
    for (let i = 0; i < 30; i++) await rateLimitSubject("courtFillRead", `admin:${v.admin.id}`);
    expect((await read(cookie, v.venueId, date)).status).toBe(429);
  });

  it("answers a manager for their own venue only, and never the desk", async () => {
    const mine = await venue(1);
    const theirs = await venue(1);
    const manager = await cookieFor(mine.venueId, "manager");
    const desk = await cookieFor(mine.venueId, "desk");
    // Off-peak at 10:00 whatever today is: a weekend morning is peak, and refused for that instead.
    const date = weekday();
    const approve = (cookie: string, venueId: number) => fillApprove(new NextRequest("http://localhost/api/admin/court-fill", {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ venueId, sport: "badminton", date, startMin: 600, percent: 10, expectedTotal: 30, confirmed: true }),
    }));
    expect((await read(manager, theirs.venueId, date)).status).toBe(403);
    expect((await approve(manager, theirs.venueId)).status).toBe(403);
    expect((await read(desk, mine.venueId, date)).status).toBe(403);
    expect((await approve(desk, mine.venueId)).status).toBe(403);
    expect((await limits(manager, { venueId: theirs.venueId, maxPercent: 10, maxUses: 2, leadHours: 3 })).status).toBe(403);
    expect((await limits(desk, { venueId: mine.venueId, maxPercent: 10, maxUses: 2, leadHours: 3 })).status).toBe(403);
    // A refused approval says which condition changed.
    const refused = await approve(manager, mine.venueId);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "priceChanged", total: 20 });
  });

  it("saves a venue's limits only inside the system's bounds", async () => {
    const v = await venue(1);
    const cookie = await cookieFor(v.venueId, "manager");
    expect((await limits(cookie, { venueId: v.venueId, maxPercent: 50, maxUses: 2, leadHours: 3 })).status).toBe(400);
    expect(await (await limits(cookie, { venueId: v.venueId, maxPercent: 10, maxUses: 30, leadHours: 3 })).json()).toMatchObject({ field: "maxUses" });
    expect(await fillSettings(v.venueId)).toEqual(FILL_DEFAULTS);
    const saved = await limits(cookie, { venueId: v.venueId, maxPercent: 12, maxUses: 3, leadHours: 6 });
    expect(saved.status).toBe(200);
    expect(await fillSettings(v.venueId)).toEqual({ maxPercent: 12, maxUses: 3, leadMinutes: 360 });
    // The table refuses what the bounds refuse, whatever writes it.
    await expect(getDb().prepare("UPDATE court_fill_settings SET max_percent = 31 WHERE venue_id = ?").run(v.venueId)).rejects.toThrow();
    const body = await (await read(cookie, v.venueId, addDays(todayISO(), 2))).json();
    expect(body.settings).toEqual({ maxPercent: 12, maxUses: 3, leadMinutes: 360 });
  });
});

describe("Fill My Empty Courts: the privacy of demand", () => {
  const base = (area: string, date: string): PlayIntent => ({ area, sport: "badminton", date, fromHour: 9, toHour: 16, minutes: 60, people: 2, maxShare: 25 });

  async function players(count: number, area: string, date: string, adult = true) {
    const out: { id: number; email: string; request: string }[] = [];
    for (let i = 0; i < count; i++) {
      const k = uniq();
      const made = await registerUser({ name: "Fill player " + k, email: `fill-player-${k}@example.my`, phone: "0175550" + String(k).padStart(4, "0"), password: "example password" });
      if (!made.ok) throw new Error(made.error);
      await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(made.user.id);
      const profile = await saveProfile(made.user.id, { adult });
      if (!profile.ok) throw new Error(profile.error);
      out.push({ id: made.user.id, email: made.user.email, request: (await savePlayIntent(made.user.id, base(area, date)))! });
    }
    return out;
  }
  /** As though they had let their requests count before today. */
  const yesterday = (ids: string[]) => getDb().prepare(`UPDATE play_intents SET venue_demand_opted_at = now() - interval '2 days' WHERE id IN (${ids.map(() => "?").join(",")})`).run(...ids);

  it("counts distinct consenting adults, shows nothing under ten, and only a band", async () => {
    const date = weekday();
    const v = await venue(1);
    const crowd = await players(10, v.area, date);
    const child = (await players(1, v.area, date, false))[0];
    expect(await venueDemandBand(v.area, "badminton", date)).toBeNull();
    for (const p of crowd.slice(0, 9)) expect(await setVenueDemandConsent(p.id, p.request, true)).toBe(true);
    // Not a declared adult: refused; and nobody may consent for another's request.
    expect(await setVenueDemandConsent(child.id, child.request, true)).toBe(false);
    expect(await setVenueDemandConsent(crowd[0].id, crowd[9].request, true)).toBe(false);
    // A second request by the same account counts once.
    const twice = (await savePlayIntent(crowd[0].id, { ...base(v.area, date), fromHour: 10 }))!;
    expect(await setVenueDemandConsent(crowd[0].id, twice, true)).toBe(true);
    await yesterday([...crowd.slice(0, 9).map((p) => p.request), twice]);
    expect(await venueDemandBand(v.area, "badminton", date)).toBeNull();
    expect(await setVenueDemandConsent(crowd[9].id, crowd[9].request, true)).toBe(true);
    await yesterday([crowd[9].request]);
    expect(await venueDemandBand(v.area, "badminton", date)).toBe("10–24");
    expect(await venueDemandBand(v.area, "tennis", date)).toBeNull();
    const r = await report(v.admin, v.venueId, date);
    expect(r.demand).toBe("10–24");
    const json = JSON.stringify(r);
    for (const p of crowd) {
      expect(json).not.toContain(p.email);
      expect(json).not.toContain(p.request);
    }
    // No count, time or budget of anybody's: the band is all of demand there is.
    expect(json).not.toMatch(/"(count|n|people|maxShare|fromHour|toHour)"/);
    // Agreeing to count in demand is not agreeing to the venue's news: nobody is in its marketing audience.
    expect(await segmentCount(v.venueId, { kind: "all" })).toBe(0);
  });

  it("gives an attempt to difference the band nothing finer than the band, and takes a withdrawal out at once", async () => {
    const date = weekday();
    const v = await venue(1);
    const crowd = await players(11, v.area, date);
    for (const p of crowd.slice(0, 10)) await setVenueDemandConsent(p.id, p.request, true);
    await yesterday(crowd.slice(0, 10).map((p) => p.request));
    expect(await venueDemandBand(v.area, "badminton", date)).toBe("10–24");
    // Somebody (perhaps the reader's own account) joins today: the band does not move until tomorrow, so the reading
    // before and after it cannot be subtracted to learn about one person, and a reading across a band's edge shows
    // nobody's own consent until everybody's of that day goes in together.
    await setVenueDemandConsent(crowd[10].id, crowd[10].request, true);
    expect(await venueDemandBand(v.area, "badminton", date)).toBe("10–24");
    // A withdrawal leaves at once: 9 left, under ten, no band.
    await setVenueDemandConsent(crowd[0].id, crowd[0].request, false);
    await setVenueDemandConsent(crowd[1].id, crowd[1].request, false);
    expect(await venueDemandBand(v.area, "badminton", date)).toBeNull();
    // Re-agreeing counts from the next day again, never back-dated.
    await setVenueDemandConsent(crowd[0].id, crowd[0].request, true);
    expect(await venueDemandBand(v.area, "badminton", date)).toBeNull();
    // Removing the request removes it from demand at once too.
    await yesterday([crowd[0].request, crowd[10].request]);
    expect(await venueDemandBand(v.area, "badminton", date)).toBe("10–24");
    await removePlayIntent(crowd[2].id, crowd[2].request);
    await removePlayIntent(crowd[3].id, crowd[3].request);
    expect(await venueDemandBand(v.area, "badminton", date)).toBeNull();
  });

  it("reads one fixed bucket only, and stops reading demand after the venue's daily allowance", async () => {
    const date = weekday();
    const v = await venue(1);
    const crowd = await players(10, v.area, date);
    for (const p of crowd) await setVenueDemandConsent(p.id, p.request, true);
    await yesterday(crowd.map((p) => p.request));
    const cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(v.admin.id)).token}`;
    const get = (q: string) => fillRead(new NextRequest(`http://localhost/api/admin/court-fill?venueId=${v.venueId}${q}`, { headers: { cookie } }));
    // The venue's own area always: another area asked for is not read; no activity, or no date, is no bucket at all.
    const asked = await (await get(`&sport=badminton&date=${date}&area=Elsewhere`)).json();
    expect(asked).toMatchObject({ area: v.area, demand: "10–24", demandWithheld: false });
    expect((await get(`&sport=&date=${date}`)).status).toBe(400);
    expect((await get(`&sport=badminton`)).status).toBe(400);
    // Past the venue's readings for the day the band is withheld; the hours are still read.
    for (let i = 0; i < 40; i++) await rateLimitSubject("courtFillDemand", `venue:${v.venueId}`);
    const late = await (await get(`&sport=badminton&date=${date}`)).json();
    expect(late).toMatchObject({ demand: null, demandWithheld: true });
    expect(late.slots.length).toBeGreaterThan(0);
  });
});
