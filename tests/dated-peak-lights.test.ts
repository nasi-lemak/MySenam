import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { applyDueCourtChanges, listCourtChanges, previewCourtRates, setCourtRates } from "../src/lib/dated-changes";
import { setHouseRules } from "../src/lib/house-rules";
import { addHoliday, setPeakRules } from "../src/lib/peak";
import { createBooking, createBookingSeries, createCourt, createVenue, getAvailability, getBookingById, getCourt, quoteFor } from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import * as courtChangesRoute from "../src/app/api/admin/courts/[id]/changes/route";
import * as courtChangeRoute from "../src/app/api/admin/courts/[id]/changes/[changeId]/route";

/**
 * A court's own peak hours and its lights fee from a date (docs/features/pricing.md#prices-from-a-date; the owner's
 * brief of 12 December 2026, item 8): carried by a set of rates from a later date, through the dated-change mechanism
 * that carries its rates. Quotes, the grid, bookings and weekly series price each date by the rules in force on it; the
 * booking's own date (its business day) decides for a booking past midnight; holidays take the court's weekend window
 * then; a set that does not carry them leaves them as they were; bookings already made keep what they were sold at; the
 * manager previews the prices before saving; the change becomes the court's own settings once its date has come.
 */

const ZONE = "Asia/Kuala_Lumpur";
const H = (h: number) => h * 60;
let n = 0;
const phone = () => `0178${String(++n).padStart(6, "0")}`;

/** The first Monday at least ten days ahead: the day the change applies from. */
function mondayAhead(): string {
  let d = addDays(todayISO(ZONE), 10);
  while (dayOfWeek(d) !== 1) d = addDays(d, 1);
  return d;
}
const D = mondayAhead();

let venueId: number;
let lit: number;
let other: number;
let managerCookie: string;

const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": `10.63.${++n % 250}.${n % 200}`, cookie: managerCookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const quote = async (courtId: number, date: string, start: number, minutes = 60) => {
  const q = await quoteFor({ courtId, date, start, minutes });
  if (!q.ok) throw new Error(q.error);
  return q.quote;
};
const peakCell = async (courtId: number, date: string, minute: number) =>
  (await getAvailability(venueId, date)).find((c) => c.court.id === courtId)!.slots.find((s) => s.minute === minute)!.peak === true;

/** From D: weekday peak 17:00–23:00 on this court, the weekend's 08:00–12:00, and lights RM10 an hour from 19:00. */
const FROM_D = {
  ownPeak: { weekday: { from: H(17), until: H(23) }, weekend: { from: H(8), until: H(12) } },
  lights: { perHour: 10, fromMin: H(19) },
};

afterEach(() => vi.useRealTimers());

beforeAll(async () => {
  // Open past midnight: until 2 AM.
  const made = await createVenue({ name: "Lampu Arena", area: "PJ", address: "x", phone: "0312349191", openMin: H(8), closeMin: H(26) });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  await getDb().prepare("UPDATE venues SET published_at = now() WHERE id = ?").run(venueId);
  expect((await setHouseRules(venueId, { aheadDays: 60 })).ok).toBe(true);
  // The venue's peak: weekdays 18:00 to midnight, weekends all day.
  expect((await setPeakRules(venueId, { weekdayFrom: H(18), weekdayUntil: H(24), weekendDays: [0, 6], weekendFrom: 0, weekendUntil: H(26) })).ok).toBe(true);
  const a = await createCourt({ venueId, name: "Court Lampu", sport: "badminton", offPeakRate: 20, peakRate: 40 });
  const b = await createCourt({ venueId, name: "Court Biasa", sport: "badminton", offPeakRate: 20, peakRate: 40 });
  if (!a.ok || !b.ok) throw new Error("courts");
  lit = a.court.id;
  other = b.court.id;
  const manager = await createAdmin({ name: "Mona Manager", email: "mona@lampu.test", password: "manager-pass-1", venueId });
  if (!manager.ok) throw new Error("staff");
  managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(manager.admin.id)).token}`;
});

describe("peak hours and lights from a date", () => {
  it("are checked as the court's own are, and a set without them leaves them as they are", async () => {
    const court = (await getCourt(lit))!;
    expect(await setCourtRates(court, { from: D, offPeakRate: 20, peakRate: 40, peakLights: { ownPeak: { weekday: { from: H(20), until: H(18) } }, lights: null } })).toMatchObject({
      ok: false,
      error: "Weekday peak hours end after they start.",
    });
    expect(await setCourtRates(court, { from: D, offPeakRate: 20, peakRate: 40, peakLights: { ownPeak: null, lights: { perHour: 0, fromMin: H(19) } } })).toMatchObject({ ok: false });
    expect(await listCourtChanges(venueId)).toEqual([]);
  });

  it("a booking made before the change keeps what it was sold at", async () => {
    const before = await createBooking({ courtId: lit, date: D, start: H(19), minutes: 60, name: "Sold Before", phone: phone() });
    if (!before.ok) throw new Error(before.error);
    expect(before.booking.totalPrice).toBe(40);

    const set = await setCourtRates((await getCourt(lit))!, { from: D, offPeakRate: 20, peakRate: 40, peakLights: FROM_D });
    expect(set).toMatchObject({ ok: true });
    if (!set.ok) return;
    expect(set.change.peakLights).toEqual(FROM_D);
    expect(set.now).toContain("peak weekdays 5:00 PM–11:00 PM, weekends 8:00 AM–12:00 PM; lights RM10 an hour from 7:00 PM");
    expect(set.was).toContain("peak weekdays the venue's, weekends the venue's; lights none");

    const kept = (await getBookingById(before.booking.id))!;
    expect(kept.totalPrice).toBe(40);
    expect(Number(((await getDb().prepare("SELECT lights_fee FROM bookings WHERE id = ?").get(kept.id)) as { lights_fee: number | string }).lights_fee)).toBe(0);
    // The court's settings today are untouched: they apply from D.
    expect((await getCourt(lit))!).toMatchObject({ ownPeak: null, lights: null });
  });

  it("prices quotes before the date by today's rules and from it by the new ones; another court keeps the venue's", async () => {
    const weekBefore = addDays(D, -7);
    // 17:00–18:00 on a weekday: off-peak before (the venue's from 18:00), peak from D (the court's own from 17:00).
    expect((await quote(lit, weekBefore, H(17))).total).toBe(20);
    expect((await quote(lit, D, H(17))).total).toBe(40);
    expect((await quote(other, D, H(17))).total).toBe(20);
    // 19:00–20:00: lights from D, a line of their own.
    const was = await quote(lit, weekBefore, H(19));
    const now = await quote(lit, D, H(19));
    expect(was).toMatchObject({ total: 40, lights: 0 });
    expect(now).toMatchObject({ court: 40, lights: 10, total: 50 });
    expect(now.lines.find((l) => l.kind === "lights")).toMatchObject({ start: H(19), minutes: 60, amount: 10 });
    // 23:00–24:00: off-peak on this court from D (its weekday window ends at 23:00), still peak on the other.
    expect((await quote(lit, D, H(23))).court).toBe(20);
    expect((await quote(other, D, H(23))).court).toBe(40);
    // The grid marks peak by the same windows.
    expect(await peakCell(lit, weekBefore, H(17))).toBe(false);
    expect(await peakCell(lit, D, H(17))).toBe(true);
    expect(await peakCell(other, D, H(17))).toBe(false);
  });

  it("prices a weekly series crossing the date week by week", async () => {
    const series = await createBookingSeries({ courtId: lit, date: addDays(D, -7), weeks: 3, start: H(20), minutes: 120, name: "Weekly Lit", phone: phone() });
    if (!series.ok) throw new Error(series.error);
    // 20:00–22:00: peak both ways; lights for two hours (RM20) from D.
    expect(series.bookings.map((b) => [b.date, b.totalPrice])).toEqual([
      [addDays(D, -7), 80],
      [D, 100],
      [addDays(D, 7), 100],
    ]);
    const lights = (await getDb()
      .prepare(`SELECT date, lights_fee::float AS lights, lights_from_min FROM bookings WHERE id IN (${series.bookings.map(() => "?").join(",")}) ORDER BY date`)
      .all(...series.bookings.map((b) => b.id))) as { date: string; lights: number; lights_from_min: number | null }[];
    expect(lights.map((l) => l.lights)).toEqual([0, 20, 20]);
    expect(lights.map((l) => l.lights_from_min)).toEqual([null, H(19), H(19)]);
  });

  it("prices a booking past midnight by its own date: the eve of the change at the old rules, the day itself at the new", async () => {
    const eve = addDays(D, -1); // a Sunday: the venue's weekend, peak all day
    // 23:00–01:00, starting on the eve: no lights, even after midnight.
    expect(await quote(lit, eve, H(23), 120)).toMatchObject({ court: 80, lights: 0, total: 80 });
    // The same on D (a Monday): off-peak from 23:00 on this court, lights for both hours.
    expect(await quote(lit, D, H(23), 120)).toMatchObject({ court: 40, lights: 20, total: 60 });
  });

  it("prices a holiday by the court's own weekend window from the date", async () => {
    const holidayBefore = addDays(D, -6); // a Tuesday
    const holidayAfter = addDays(D, 1); // the Tuesday after
    for (const date of [holidayBefore, holidayAfter]) expect((await addHoliday(venueId, { date, name: "Hari Cuti" })).ok).toBe(true);
    // Before: the venue's weekend window, peak all day.
    expect((await quote(lit, holidayBefore, H(10))).court).toBe(40);
    expect((await quote(lit, holidayBefore, H(14))).court).toBe(40);
    // From D: this court's own weekend window, 08:00–12:00, and its lights.
    expect((await quote(lit, holidayAfter, H(10))).court).toBe(40);
    expect((await quote(lit, holidayAfter, H(14))).court).toBe(20);
    expect(await quote(lit, holidayAfter, H(19))).toMatchObject({ court: 20, lights: 10, total: 30 });
    // A plain Tuesday from D keeps the weekday window.
    expect((await quote(lit, addDays(D, 8), H(17))).court).toBe(40);
  });

  it("a later set that does not carry them leaves them as the earlier one set them", async () => {
    const later = addDays(D, 14);
    const set = await setCourtRates((await getCourt(lit))!, { from: later, offPeakRate: 22, peakRate: 44 });
    expect(set).toMatchObject({ ok: true, change: { peakLights: null } });
    expect(await quote(lit, later, H(19))).toMatchObject({ court: 44, lights: 10, total: 54 });
    expect((await quote(lit, later, H(17))).court).toBe(44);
    // Withdrawn again: the rest of the test works from D's set alone.
    const listed = (await listCourtChanges(venueId)).find((c) => c.courtId === lit)!;
    expect(listed.rates.map((r) => [r.from, r.peakLights ? "carries" : "leaves"])).toEqual([
      [D, "carries"],
      [later, "leaves"],
    ]);
    await getDb().prepare("DELETE FROM court_changes WHERE id = ?").run(set.ok ? set.change.id : 0);
  });

  it("previews an hour's price from the date beside the price without the change, saving nothing", async () => {
    const court = (await getCourt(other))!;
    const shown = await previewCourtRates(court, { from: D, offPeakRate: 25, peakRate: 45, peakLights: FROM_D });
    if (!shown.ok) throw new Error(shown.error);
    expect(shown.days.map((d) => [d.date, d.kind])).toEqual([
      [D, "weekday"],
      [addDays(D, 1), "weekend"], // the holiday after D
    ]);
    const monday = shown.days[0].bands;
    const at = (m: number) => monday.find((b) => b.start <= m && m < b.end)!;
    expect(at(H(10))).toMatchObject({ before: 20, after: 25, lights: 0 });
    expect(at(H(17))).toMatchObject({ before: 20, after: 45 });
    expect(at(H(18))).toMatchObject({ before: 40, after: 45 });
    expect(at(H(19))).toMatchObject({ before: 40, after: 55, lights: 10 });
    // Hours at the same prices are one band.
    expect(at(H(8)).start).toBe(H(8));
    expect(at(H(8)).end).toBe(H(17));
    expect(await listCourtChanges(venueId).then((l) => l.find((c) => c.courtId === other))).toBeUndefined();
  });

  it("through the managers' route: set, previewed, changed and logged", async () => {
    const params = { params: Promise.resolve({ id: String(other) }) };
    const body = { kind: "rates", from: addDays(D, 7), offPeakRate: 20, peakRate: 40, peakLights: { ownPeak: null, lights: { perHour: 8, fromMin: H(20) } } };
    const preview = await courtChangesRoute.POST(req(`http://localhost/api/admin/courts/${other}/changes`, "POST", { ...body, preview: true }), params);
    expect(preview.status).toBe(200);
    const days = ((await preview.json()) as { days: { bands: { start: number; after: number; lights: number }[] }[] }).days;
    expect(days[0].bands.find((b) => b.start === H(20))).toMatchObject({ after: 48, lights: 8 });
    expect(await listCourtChanges(venueId).then((l) => l.find((c) => c.courtId === other))).toBeUndefined();

    const saved = await courtChangesRoute.POST(req(`http://localhost/api/admin/courts/${other}/changes`, "POST", body), params);
    expect(saved.status).toBe(201);
    const change = ((await saved.json()) as { change: { id: number; peakLights: unknown } }).change;
    expect(change.peakLights).toEqual({ ownPeak: null, lights: { perHour: 8, fromMin: H(20) } });
    expect((await quote(other, addDays(D, 7), H(20))).lights).toBe(8);

    const changed = await courtChangeRoute.PATCH(
      req(`http://localhost/api/admin/courts/${other}/changes/${change.id}`, "PATCH", { ...body, peakLights: { ownPeak: null, lights: { perHour: 12, fromMin: H(20) } } }),
      { params: Promise.resolve({ id: String(other), changeId: String(change.id) }) }
    );
    expect(changed.status).toBe(200);
    expect((await quote(other, addDays(D, 7), H(20))).lights).toBe(12);
    const log = await listActivity([venueId], {});
    expect(log.find((e) => e.action === "rates.scheduled" && e.detail?.includes("RM12 an hour from 8:00 PM"))).toBeTruthy();
  });
});

describe("once the date has come", () => {
  it("prices by the date alone, then becomes the court's own peak hours and lights when staff next look", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${D}T04:00:00Z`));
    expect(todayISO(ZONE)).toBe(D);
    // Read as of today before anybody touches anything.
    expect((await getCourt(lit))!).toMatchObject({ ownPeak: FROM_D.ownPeak, lights: FROM_D.lights });
    expect(await applyDueCourtChanges({ courtId: lit })).toBe(1);
    const row = (await getDb()
      .prepare("SELECT peak_weekday_from_min, peak_weekday_until_min, peak_weekend_from_min, lights_fee, lights_from_min, dated_changes FROM courts WHERE id = ?")
      .get(lit)) as Record<string, unknown>;
    expect({ ...row, lights_fee: Number(row.lights_fee) }).toEqual({
      peak_weekday_from_min: H(17),
      peak_weekday_until_min: H(23),
      peak_weekend_from_min: H(8),
      lights_fee: 10,
      lights_from_min: H(19),
      dated_changes: "[]",
    });
    expect((await quote(lit, addDays(D, 1), H(19))).lights).toBe(10);
  });
});
