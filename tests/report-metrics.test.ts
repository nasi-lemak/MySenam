import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { salesJournal, totals } from "../src/lib/accounting";
import { createAdmin } from "../src/lib/admin-auth";
import { addBranches } from "../src/lib/business-reports";
import { customerReport } from "../src/lib/customer-report";
import { getDb } from "../src/lib/db";
import { demandReport, promoOutcomes } from "../src/lib/demand-report";
import { managementSummary } from "../src/lib/management-report";
import { upcomingCapacity } from "../src/lib/operational-opportunities";
import { adjustBookingPrice } from "../src/lib/price-adjustments";
import { fullnessByWeekdayHour, headlineFigures, measureUse, previousPeriod, venueReport, type UseRecords } from "../src/lib/reports";
import { applyPromo, cancelBooking, createBooking, createCourt, createPromoCode, createVenue, extendBooking, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Every figure of the period report checked against numbers worked out by hand (docs/features/reporting.md), on a
 * venue in Asia/Kuala_Lumpur: what was booked, collected, still owed and given back; cancellations, holds let go,
 * no-shows and test bookings; a credit note dated after the period; time added after payment; the floor's hours with
 * linked courts, a block, an outage, special hours and a booking past midnight; the period before; zero
 * denominators; and the next seven days' unbooked floor.
 */

const ZONE = "Asia/Kuala_Lumpur";
const today = todayISO(ZONE);
const day = (n: number) => addDays(today, n);
let venueId: number;
let courtId: number;
let mgr: number;
let n = 0;
const phone = () => `0163${String(++n).padStart(6, "0")}`;

async function book(date: string, start: number, end: number) {
  const made = await createBooking({ courtId, date, start: start * 60, end: end * 60, name: "Metric Player", phone: phone() });
  if (!made.ok) throw new Error(JSON.stringify(made));
  return made.booking;
}

beforeAll(async () => {
  const v = await createVenue({ name: "Metric Hall", area: "PJ", address: "1 Jalan Metrik", phone: "0312340000", openHour: 8, closeHour: 22 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  await getDb().prepare("UPDATE venues SET time_zone = ? WHERE id = ?").run(ZONE, venueId);
  const c = await createCourt({ venueId, name: "C1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  courtId = c.court.id;
  const a = await createAdmin({ name: "Metric Manager", email: "mgr@metric.my", password: "manager-password", venueId });
  if (!a.ok) throw new Error("admin");
  mgr = a.admin.id;

  // 1. Two hours, RM40, paid in cash; then given RM10 back (price adjusted to RM30), the credit note dated after the period.
  const adjusted = await book(day(1), 9, 11);
  expect((await setPaymentStatus(adjusted.code, true, "cash")).ok).toBe(true);
  expect((await adjustBookingPrice({ code: adjusted.code, amount: 30, reason: "Goodwill: lights flickered", staff: { id: mgr, name: "Metric Manager", role: "manager" } })).ok).toBe(true);
  await getDb()
    .prepare("UPDATE receipts SET issued_at = ? WHERE venue_id = ? AND kind = 'credit_note'")
    .run(`${day(10)} 04:00:00`, venueId);
  // 2. One hour, RM20, not paid.
  await book(day(1), 12, 13);
  // 3. Cancelled by its customer days ahead (not late).
  const cancelled = await book(day(2), 9, 10);
  expect(await cancelBooking(cancelled.code, cancelled.phone)).toMatchObject({ ok: true });
  // 4. Held for an online payment that never came, and let go (lib/holds.ts).
  const released = await book(day(2), 10, 11);
  await getDb().prepare("UPDATE bookings SET status = 'cancelled', released_unpaid = 1 WHERE id = ?").run(released.id);
  // 5. A test booking from before going live, paid: in none of the figures, shown apart.
  const test = await book(day(2), 11, 12);
  expect((await setPaymentStatus(test.code, true, "cash")).ok).toBe(true);
  await getDb().prepare("UPDATE bookings SET test = true WHERE id = ?").run(test.id);
  // 6. One hour paid by card, then an hour more paid in cash on a receipt of its own: RM20 + RM20.
  const extended = await book(day(3), 9, 10);
  expect((await setPaymentStatus(extended.code, true, "card")).ok).toBe(true);
  expect(await extendBooking(extended.code, 60, { via: "cash", staff: { id: mgr, name: "Metric Manager" } })).toMatchObject({ ok: true });
  // 7. One hour paid in cash, then marked a no-show.
  const ghost = await book(day(1), 15, 16);
  expect((await setPaymentStatus(ghost.code, true, "cash")).ok).toBe(true);
  await getDb().prepare("UPDATE bookings SET no_show = 1 WHERE id = ?").run(ghost.id);

  // Counter sales, stamped in UTC: 00:30 in Kuala Lumpur on the period's first day is in it, 23:30 the day before is not.
  const insert = getDb().prepare("INSERT INTO counter_sales (venue_id, lines, total, paid_via, created_at) VALUES (?, '[]', ?, 'cash', ?)");
  await insert.run(venueId, 15, `${addDays(today, -1)} 16:30:00`);
  await insert.run(venueId, 7, `${addDays(today, -1)} 15:30:00`);
});

describe("the period's money, by hand", () => {
  it("booked, collected, still owed, given back and the identity between them", async () => {
    const r = (await venueReport(venueId, today, day(6)))!;
    // Booked: 40 + 20 + (20 + 20 added) + 20. The adjustment does not change it; the cancelled, the hold let go and the test are out.
    expect(r.revenue.expected).toBe(120);
    // Collected: (40 − 10) + (20 + 20) + 20, whenever the credit note was dated: the report goes by the day played.
    expect(r.revenue.collected).toBe(90);
    expect(r.revenue.outstanding).toBe(20);
    expect(r.revenue.adjusted).toBe(10);
    expect(r.revenue.passPaid).toEqual({ bookings: 0, value: 0 });
    expect(r.revenue.lateKept).toBe(0);
    expect(r.revenue.collected - r.revenue.lateKept + r.revenue.outstanding + r.revenue.adjusted + r.revenue.passPaid.value).toBe(r.revenue.expected);
    // By how it was paid: cash 30 + 20 + 20 (the time added), card 20.
    expect(Object.fromEntries(r.collectedBy.map((c) => [c.via, c.amount]))).toEqual({ cash: 70, card: 20 });
    expect(r.testTakings).toEqual({ bookings: 1, collected: 20 });
    expect(r.counterSales).toEqual({ sales: 1, total: 15 });
  });

  it("every breakdown of booked adds up to the headline, time added after payment included", async () => {
    const r = (await venueReport(venueId, today, day(6)))!;
    const sum = (xs: { expected: number }[]) => Math.round(xs.reduce((s, x) => s + Number(x.expected), 0) * 100) / 100;
    expect(sum(r.bySport)).toBe(120);
    expect(sum(r.byCourt)).toBe(120);
    expect(sum(r.byMonth)).toBe(120);
    expect(sum(r.bySource)).toBe(120);
    expect(r.bySport[0]).toMatchObject({ sport: "badminton", bookings: 4, collected: 90 });
    // Takings per hour of floor: 120 over 7 days × 14 hours.
    expect(r.utilisation.revenuePerHour).toBe(Math.round((120 / 98) * 100) / 100);
  });

  it("counts cancellations, holds let go and no-shows apart", async () => {
    const r = (await venueReport(venueId, today, day(6)))!;
    expect(r.bookings).toMatchObject({ confirmed: 4, cancelled: 1, released: 1, noShows: 1 });
    // Place-hours confirmed: 2 + 1 + 2 + 1.
    expect(r.bookings.hours).toBe(6);
    const all = addBranches([{ report: r, previous: null }]);
    expect(all.bookings).toMatchObject({ cancelled: 1, released: 1, noShows: 1 });
  });

  it("a credit note dated after the period is in that later period's journal, and in the report of the period played", async () => {
    const during = totals(await salesJournal(venueId, today, day(6)));
    const after = totals(await salesJournal(venueId, day(7), day(12)));
    const court = (t: typeof during) => t.byCategory.find((c) => c.category === "Court hire")?.gross ?? 0;
    // Receipts in the period: 40 + 20 + 20 + 20 (the test booking's 20 too: every numbered document is in the journal).
    expect(court(during)).toBe(120);
    expect(court(after)).toBe(-10);
    const later = (await venueReport(venueId, day(7), day(12)))!;
    expect(later.revenue.collected).toBe(0);
  });
});

describe("how full, by hand", () => {
  it("the floor's hours against the hours that could be sold, and the period before of the same length", async () => {
    const r = (await venueReport(venueId, today, day(6)))!;
    // 7 open days of 14 hours; in use 2 + 1 + 2 + 1.
    expect(r.utilisation.courts).toEqual({ soldHours: 6, sellableHours: 98, percent: 6 / 98 });
    expect(r.utilisation.shared).toEqual({ soldHours: 0, sellableHours: 0, percent: 0 });
    const before = previousPeriod(today, day(6));
    expect(before).toEqual({ from: day(-7), to: day(-1) });
    const was = (await headlineFigures(venueId, before.from, before.to))!;
    expect(was).toMatchObject({ collected: 0, outstanding: 0, cancelledNoShows: 0 });
    expect(was.howFull).toEqual({ soldHours: 0, sellableHours: 98, percent: 0 });
  });

  it("measures linked courts once, less a block, an outage and special hours, with a booking past midnight", () => {
    // Monday 2 March 2026: 08:00–22:00; Tuesday: special hours 10:00–20:00; Wednesday: 18:00–02:00.
    const [mon, tue, wed] = ["2026-03-02", "2026-03-03", "2026-03-04"];
    const records: UseRecords = {
      courts: [{ id: 1, capacity: 1 }, { id: 2, capacity: 1 }, { id: 3, capacity: 1 }, { id: 4, capacity: 4 }],
      // Court 1 is a pitch over courts 2 and 3; court 4 a gym of four places, which has no floor of its own.
      cover: [
        { court_id: 1, space_id: 12, owner: 1 },
        { court_id: 1, space_id: 10, owner: 2 },
        { court_id: 1, space_id: 11, owner: 3 },
        { court_id: 2, space_id: 10, owner: 2 },
        { court_id: 3, space_id: 11, owner: 3 },
      ],
      openOn: new Map([[mon, { start: 480, end: 1320 }], [tue, { start: 600, end: 1200 }], [wed, { start: 1080, end: 1560 }]]),
      sold: [
        { court_id: 1, date: mon, start_min: 1080, end_min: 1200, places: 1 },
        { court_id: 2, date: tue, start_min: 600, end_min: 720, places: 1 },
        { court_id: 2, date: wed, start_min: 1380, end_min: 1500, places: 1 },
        { court_id: 4, date: mon, start_min: 600, end_min: 660, places: 3 },
      ],
      blocks: [{ court_id: 2, date: mon, start_min: 600, end_min: 660, places: null }],
      outages: [{ court_id: 3, starts_on: tue, ends_on: tue }],
    };
    const use = measureUse(records, [mon, tue, wed]);
    // Court 2: 14 − 1 blocked + 10 + 8 = 31; court 3: 14 + 0 (out of service) + 8 = 22.
    // In use: court 2, 2 (the pitch) + 2 + 2 (23:00–01:00); court 3, 2 (the pitch).
    expect(use.courts).toEqual({ soldHours: 8, sellableHours: 53, percent: 8 / 53 });
    // The gym apart, in places: (14 + 10 + 8) hours × 4 places; 3 sold.
    expect(use.shared).toEqual({ soldHours: 3, sellableHours: 128, percent: 3 / 128 });
    const grid = fullnessByWeekdayHour(records, [mon, tue, wed]);
    const cell = (weekday: number, hour: number) => grid.find((c) => c.weekday === weekday && c.hour === hour);
    expect(cell(0, 10)).toEqual({ weekday: 0, hour: 10, bookedHours: 0, openHours: 1 });
    expect(cell(0, 18)).toEqual({ weekday: 0, hour: 18, bookedHours: 2, openHours: 2 });
    expect(cell(1, 10)).toEqual({ weekday: 1, hour: 10, bookedHours: 1, openHours: 1 });
    // Past midnight stays with Wednesday, the day it started.
    expect(cell(2, 23)).toEqual({ weekday: 2, hour: 23, bookedHours: 1, openHours: 2 });
    expect(cell(2, 24)).toEqual({ weekday: 2, hour: 24, bookedHours: 1, openHours: 2 });
    expect(cell(2, 25)).toEqual({ weekday: 2, hour: 25, bookedHours: 0, openHours: 2 });
    expect(cell(3, 10)).toBeUndefined();
    // The grid's open hours are the floor's sellable hours, and its booked hours the floor's in use.
    expect(grid.reduce((s, c) => s + c.openHours, 0)).toBe(53);
    expect(grid.reduce((s, c) => s + c.bookedHours, 0)).toBe(8);
  });

  it("compares a month with the same number of days before it", () => {
    expect(previousPeriod("2026-03-01", "2026-03-31")).toEqual({ from: "2026-01-29", to: "2026-02-28" });
    expect(previousPeriod("2028-03-01", "2028-03-31")).toEqual({ from: "2028-01-30", to: "2028-02-29" });
    expect(previousPeriod("2026-12-14", "2026-12-14")).toEqual({ from: "2026-12-13", to: "2026-12-13" });
  });

  it("shows nothing where nothing could be sold, rather than 0% of nothing", async () => {
    const v = await createVenue({ name: "Empty Hall", area: "PJ", address: "2 Jalan Kosong", phone: "0312340001" });
    if (!v.ok) throw new Error(v.error);
    const r = (await venueReport(v.venue.id, today, day(6)))!;
    expect(r.utilisation).toMatchObject({ revenuePerHour: 0, courts: { soldHours: 0, sellableHours: 0, percent: 0 } });
    const summary = Object.fromEntries(managementSummary(r).map((m) => [m.key, m.value]));
    expect(summary).toMatchObject({ floorRate: null, sharedRate: null, floorValuePerHour: null, booked: 0 });
    expect(r.operationalOpportunities?.upcoming).toBeNull();
  });
});

describe("what to look at next", () => {
  it("the next seven days' floor not yet booked, and the day with most of it", async () => {
    const r = (await venueReport(venueId, today, day(6)))!;
    // Tomorrow to a week on: 7 × 14 hours, 6 booked; the second day has nothing standing (cancelled, let go, a test).
    expect(r.operationalOpportunities?.upcoming).toEqual({ from: day(1), to: day(7), soldHours: 6, sellableHours: 98, emptiest: { date: day(2), freeHours: 14 } });
  });

  it("adds up days ahead and skips those with nothing to sell", () => {
    expect(upcomingCapacity([])).toBeNull();
    expect(upcomingCapacity([{ date: "2026-12-15", soldHours: 0, sellableHours: 0 }])).toBeNull();
    expect(
      upcomingCapacity([
        { date: "2026-12-15", soldHours: 3, sellableHours: 10 },
        { date: "2026-12-16", soldHours: 0, sellableHours: 0 },
        { date: "2026-12-17", soldHours: 1, sellableHours: 8 },
      ])
    ).toEqual({ from: "2026-12-15", to: "2026-12-17", soldHours: 4, sellableHours: 18, emptiest: { date: "2026-12-15", freeHours: 7 } });
  });
});

describe("customers and promotions, by hand", () => {
  it("a no-show marked today is one of the bookings played, so the rate never hides it", async () => {
    const b = await book(day(5), 8, 9);
    await getDb().prepare("UPDATE bookings SET date = ?, no_show = 1 WHERE id = ?").run(today, b.id);
    const c = await customerReport(venueId, today, today);
    expect(c).toMatchObject({ noShows: 1, noShowRate: 100 });
    await getDb().prepare("DELETE FROM bookings WHERE id = ?").run(b.id);
  });

  it("counts a promo use once the booking stands, as Fill My Empty Courts' history does, with time added in booked value", async () => {
    const p = await createPromoCode({ venueId, code: "METRIC10", description: "Ten percent", kind: "percent", value: 10, validFrom: today, validTo: day(30), adminId: mgr });
    if (!p.ok) throw new Error(p.error);
    const standing = await book(day(5), 10, 11);
    const held = await book(day(5), 11, 12);
    for (const b of [standing, held]) expect(await applyPromo(b.id, "METRIC10")).toMatchObject({ ok: true });
    // Still held waiting for an online payment: its use is not standing yet.
    await getDb().prepare("UPDATE bookings SET hold_until = ? WHERE id = ?").run(`${day(5)} 00:00:00`, held.id);
    const report = await demandReport(venueId, day(5), day(5));
    expect(report.promotions).toEqual([{ id: p.promo.id, code: "METRIC10", bookings: 1, discount: 2, bookedValue: 18 }]);
    expect((await promoOutcomes(venueId, [p.promo.id])).get(p.promo.id)).toEqual({ bookings: 1, discount: 2, bookedValue: 18 });
    expect(await promoOutcomes(venueId, [])).toEqual(new Map());
  });
});
