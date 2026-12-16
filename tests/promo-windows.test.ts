import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { applyPromo, createBooking, createPromoCode, getPromoCode, listVenues, quotePromo } from "../src/lib/store";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdminSession, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import { errorText, translator } from "../src/lib/i18n";

/** Off-peak promo codes: limited to certain weekdays and hours of the day, in the venue's time (migration 0354). */

await ensureBootstrapAdmin();
const ADMIN_ID = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id;
const venue = async () => (await listVenues())[0];
const court = async () => (await venue()).courts.find((c) => c.sport === "badminton")!;

/** The next date (from three days ahead) on this weekday, 0 Sunday. */
function next(weekday: number, after = 3): string {
  let d = addDays(todayISO(), after);
  while (dayOfWeek(d) !== weekday) d = addDays(d, 1);
  return d;
}
const TUESDAY = next(2);
const SATURDAY = next(6);

async function makeCode(code: string, over: Partial<Parameters<typeof createPromoCode>[0]> = {}) {
  const r = await createPromoCode({
    venueId: (await venue()).id,
    code,
    description: "Weekday mornings",
    kind: "percent",
    value: 20,
    validFrom: todayISO(),
    validTo: addDays(todayISO(), 40),
    adminId: ADMIN_ID,
    ...over,
  });
  if (!r.ok) throw new Error(r.error);
  return r.promo;
}

const quote = async (code: string, date: string, startMin: number, endMin: number) =>
  quotePromo({ venueId: (await venue()).id, code, sport: "badminton", date, hours: (endMin - startMin) / 60, startMin, endMin, price: 20 });

describe("a code limited to weekdays and hours", () => {
  it("is stored with its days and hours, and a code without them is as before", async () => {
    const p = await makeCode("OFFPEAK1", { days: [5, 1, 2, 3, 4, 1], fromMin: 9 * 60, untilMin: 17 * 60 });
    expect(p).toMatchObject({ days: [1, 2, 3, 4, 5], fromMin: 540, untilMin: 1020 });
    expect(await getPromoCode((await venue()).id, "offpeak1")).toMatchObject({ days: [1, 2, 3, 4, 5], fromMin: 540, untilMin: 1020 });
    const plain = await makeCode("PLAIN1");
    expect(plain).toMatchObject({ days: null, fromMin: null, untilMin: null });
    // Every day ticked, or the whole day, is no limit at all.
    expect(await makeCode("ALLWEEK", { days: [0, 1, 2, 3, 4, 5, 6], fromMin: 0, untilMin: 1440 })).toMatchObject({ days: null, fromMin: null, untilMin: null });
    expect((await quote("PLAIN1", SATURDAY, 20 * 60, 21 * 60)).ok).toBe(true);
  });

  it("refuses a window that makes no sense", async () => {
    const base = { venueId: (await venue()).id, description: "Test", kind: "percent" as const, value: 10, validFrom: todayISO(), validTo: addDays(todayISO(), 5), adminId: ADMIN_ID };
    expect(await createPromoCode({ ...base, code: "BADW1", days: [7] })).toMatchObject({ ok: false, error: "Days are 0 (Sunday) to 6 (Saturday)." });
    expect(await createPromoCode({ ...base, code: "BADW2", days: [] })).toMatchObject({ ok: false });
    expect(await createPromoCode({ ...base, code: "BADW3", fromMin: 540 })).toMatchObject({ ok: false, error: "Give both times of day, or neither." });
    expect(await createPromoCode({ ...base, code: "BADW4", fromMin: 600, untilMin: 540 })).toMatchObject({ ok: false });
    expect(await createPromoCode({ ...base, code: "BADW5", fromMin: 600, untilMin: 600 + 1441 })).toMatchObject({ ok: false });
    expect(await getPromoCode(base.venueId, "BADW1")).toBeNull();
  });

  it("covers a booking wholly inside the window, and says why not otherwise", async () => {
    await makeCode("MORNING", { days: [1, 2, 3, 4, 5], fromMin: 9 * 60, untilMin: 17 * 60 });
    expect(await quote("MORNING", TUESDAY, 10 * 60, 12 * 60)).toMatchObject({ ok: true, discount: 4 });
    // Ends exactly at the end of the window: inside.
    expect((await quote("MORNING", TUESDAY, 16 * 60, 17 * 60)).ok).toBe(true);
    // Runs past it, or starts before it: refused, with the hours.
    expect(await quote("MORNING", TUESDAY, 16 * 60 + 30, 17 * 60 + 30)).toMatchObject({
      ok: false,
      code: "PROMO_OFF_HOURS",
      error: "This code is only for bookings between 09:00 and 17:00.",
      vars: { from: "09:00", until: "17:00" },
    });
    expect(await quote("MORNING", TUESDAY, 8 * 60, 9 * 60)).toMatchObject({ ok: false, code: "PROMO_OFF_HOURS" });
    // The right hours on a Saturday: not its day.
    expect(await quote("MORNING", SATURDAY, 10 * 60, 11 * 60)).toMatchObject({ ok: false, code: "PROMO_OFF_DAY" });
    // A time not said is refused rather than given unchecked.
    expect(await quotePromo({ venueId: (await venue()).id, code: "MORNING", sport: "badminton", date: TUESDAY, hours: 1, price: 20 })).toMatchObject({ ok: false, code: "PROMO_OFF_HOURS" });
  });

  it("runs past midnight as peak hours do", async () => {
    await makeCode("LATE", { fromMin: 22 * 60, untilMin: 26 * 60 });
    expect((await quote("LATE", TUESDAY, 23 * 60, 25 * 60)).ok).toBe(true);
    expect(await quote("LATE", TUESDAY, 21 * 60, 23 * 60)).toMatchObject({ ok: false, code: "PROMO_OFF_HOURS", vars: { from: "22:00", until: "02:00" } });
  });

  it("is checked again when the booking claims it", async () => {
    await makeCode("WEEKDAYAM", { days: [1, 2, 3, 4, 5], fromMin: 7 * 60, untilMin: 12 * 60 });
    const courtId = (await court()).id;
    const inside = await createBooking({ courtId, date: TUESDAY, hours: [10], name: "Aisyah", phone: "0123456780" });
    const outside = await createBooking({ courtId, date: TUESDAY, hours: [12], name: "Aisyah", phone: "0123456780" });
    const weekend = await createBooking({ courtId, date: SATURDAY, hours: [10], name: "Aisyah", phone: "0123456780" });
    if (!inside.ok || !outside.ok || !weekend.ok) throw new Error("booking");
    expect(await applyPromo(inside.booking.id, "WEEKDAYAM")).toMatchObject({ ok: true });
    expect(await applyPromo(outside.booking.id, "WEEKDAYAM")).toMatchObject({ ok: false, code: "PROMO_OFF_HOURS" });
    expect(await applyPromo(weekend.booking.id, "WEEKDAYAM")).toMatchObject({ ok: false, code: "PROMO_OFF_DAY" });
    expect((await getPromoCode((await venue()).id, "WEEKDAYAM"))?.used).toBe(1);
  });

  it("is refused in every language the customer reads", () => {
    for (const locale of ["en", "ms", "zh", "ta"] as const) {
      const t = translator(locale);
      const hours = errorText(t, "PROMO_OFF_HOURS", { from: "09:00", until: "17:00" });
      expect(hours).toContain("09:00");
      expect(hours).toContain("17:00");
      expect(errorText(t, "PROMO_OFF_DAY").length).toBeGreaterThan(10);
      if (locale !== "en") expect(hours).not.toBe(errorText(translator("en"), "PROMO_OFF_HOURS", { from: "09:00", until: "17:00" }));
    }
  });
});

describe("promotional rescheduling terms", () => {
  it("keeps the redeemed discount and use, but filters and refuses moves outside the sold offer when opted in", async () => {
    const { venueReschedulePolicy, setVenueReschedulePolicy } = await import("../src/lib/reschedule-policy");
    const { rescheduleBooking, rescheduleOptions, promoUseFor, createCourt } = await import("../src/lib/store");
    const venueId = (await venue()).id;
    const saved = await venueReschedulePolicy(venueId);
    const made = await createCourt({ venueId, name: "Promo Move Court", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!made.ok) throw new Error(made.error);
    const courtId = made.court.id;
    const code = "MOVEPROMO";
    await makeCode(code, { fromMin: 9 * 60, untilMin: 13 * 60, maxUses: 2, validTo: TUESDAY });
    const settings = { maxCustomerChanges: null, maxPostponementDays: null, minNoticeHours: null };
    try {
      await setVenueReschedulePolicy(venueId, { ...settings, keepPromoWindow: false });
      const legacy = await createBooking({ courtId, date: TUESDAY, hours: [9], name: "Aisyah", phone: "0123456791" });
      if (!legacy.ok) throw new Error(legacy.error);
      expect(await applyPromo(legacy.booking.id, code)).toMatchObject({ ok: true });
      await setVenueReschedulePolicy(venueId, { ...settings, keepPromoWindow: true });
      const restricted = await createBooking({ courtId, date: TUESDAY, hours: [10], name: "Wei", phone: "0123456792" });
      if (!restricted.ok) throw new Error(restricted.error);
      expect(await applyPromo(restricted.booking.id, code)).toMatchObject({ ok: true });
      await setVenueReschedulePolicy(venueId, { ...settings, keepPromoWindow: false });
      const originalUse = await promoUseFor(restricted.booking.id);
      expect((await rescheduleOptions(restricted.booking.code, TUESDAY, { customer: true })).some((o) => o.startHour === 14)).toBe(false);
      expect(await rescheduleBooking(restricted.booking.code, { date: TUESDAY, startHour: 14, courtId, preview: true }, "customer")).toMatchObject({ ok: false, code: "RESCHEDULE_PROMO_WINDOW" });
      expect(await rescheduleBooking(restricted.booking.code, { date: addDays(TUESDAY, 1), startHour: 11, courtId }, "customer")).toMatchObject({ ok: false, code: "RESCHEDULE_PROMO_WINDOW" });
      expect(await rescheduleBooking(restricted.booking.code, { date: TUESDAY, startHour: 11, courtId }, "customer")).toMatchObject({ ok: true });
      expect(await promoUseFor(restricted.booking.id)).toEqual(originalUse);
      expect((await getPromoCode(venueId, code))?.used).toBe(2);
      expect(await rescheduleBooking(legacy.booking.code, { date: TUESDAY, startHour: 14, courtId }, "customer")).toMatchObject({ ok: true });
      expect(await rescheduleBooking(restricted.booking.code, { date: TUESDAY, startHour: 15, courtId }, "staff")).toMatchObject({ ok: true });
      expect(await promoUseFor(restricted.booking.id)).toEqual(originalUse);
    } finally {
      await setVenueReschedulePolicy(venueId, saved);
    }
  });
});

describe("through the routes", () => {
  it("a manager makes one, and the booking form's quote refuses a time outside it", async () => {
    const cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(ADMIN_ID)).token}`;
    const { POST } = await import("../src/app/api/admin/promos/route");
    const res = await POST(
      new NextRequest("http://localhost/api/admin/promos", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          venueId: (await venue()).id, code: "HAPPYHR", description: "Weekday afternoons", kind: "amount", value: 3,
          validFrom: todayISO(), validTo: addDays(todayISO(), 40), days: [1, 2, 3, 4, 5], fromMin: 14 * 60, untilMin: 17 * 60,
        }),
      })
    );
    expect(res.status).toBe(201);
    expect((await res.json()).promo).toMatchObject({ days: [1, 2, 3, 4, 5], fromMin: 840, untilMin: 1020 });

    const { GET } = await import("../src/app/api/quote/route");
    const ask = async (date: string, start: string) =>
      (await GET(new NextRequest(`http://localhost/api/quote?courtId=${(await court()).id}&date=${date}&start=${start}&minutes=60&promoCode=happyhr`))).json();
    expect((await ask(TUESDAY, "15:00")).promo).toMatchObject({ ok: true, code: "HAPPYHR", discount: 3 });
    expect((await ask(TUESDAY, "19:00")).promo).toMatchObject({ ok: false, code: "PROMO_OFF_HOURS", vars: { from: "14:00", until: "17:00" } });
    expect((await ask(SATURDAY, "15:00")).promo).toMatchObject({ ok: false, code: "PROMO_OFF_DAY" });
  });
});
