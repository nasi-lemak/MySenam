import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { createAdmin } from "../src/lib/admin-auth";
import { addBranches } from "../src/lib/business-reports";
import { logCancelled, staffCancel } from "../src/lib/counter-refunds";
import { getDb } from "../src/lib/db";
import { managementRows, managementSummary } from "../src/lib/management-report";
import { CUSTOMER_AT_CLASS_MOVE, REPORT_DEFINITIONS, REPORT_TERMS } from "../src/lib/report-definitions";
import { fullnessByWeekdayHour, measureUse, venueReport, type UseRecords, type VenueReport } from "../src/lib/reports";
import { blockSlots, cancelBooking, createBooking, createCourt, createVenue, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * The period report's terms, each defined once (lib/report-definitions.ts, docs/features/reporting.md#definitions,
 * ADR 0108), against a venue in Kuala Lumpur: a hold still running and one run out (B183), a free booking, a staff
 * booking past closing time and an empty class (B185), a block, a staff and a customer cancellation; and the identities
 * the figures keep, reconciled.
 */

const ZONE = "Asia/Kuala_Lumpur";
const today = todayISO(ZONE);
const day = (n: number) => addDays(today, n);
let venueId: number;
let courtA: number;
let courtB: number;
let mgr: { id: number; name: string; role: "manager" };
let n = 0;
const phone = () => `0164${String(++n).padStart(6, "0")}`;
/** The database's own clock, as `hold_until` is written (UTC, "YYYY-MM-DD HH:MM:SS"), moved by minutes. */
const utc = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString().replace("T", " ").slice(0, 19);
let held: number;
let outside: number;

async function book(courtId: number, date: string, start: number, end: number) {
  const made = await createBooking({ courtId, date, start: start * 60, end: end * 60, name: "Definition Player", phone: phone() });
  if (!made.ok) throw new Error(JSON.stringify(made));
  return made.booking;
}

beforeAll(async () => {
  const v = await createVenue({ name: "Definition Hall", area: "PJ", address: "3 Jalan Takrif", phone: "0312341111", openHour: 8, closeHour: 22 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  await getDb().prepare("UPDATE venues SET time_zone = ? WHERE id = ?").run(ZONE, venueId);
  for (const name of ["A", "B"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error(c.error);
    if (name === "A") courtA = c.court.id;
    else courtB = c.court.id;
  }
  const a = await createAdmin({ name: "Definition Manager", email: "mgr@takrif.my", password: "manager-password", venueId });
  if (!a.ok) throw new Error("admin");
  mgr = { id: a.admin.id, name: "Definition Manager", role: "manager" };

  // Day 1, court A: two hours paid in cash (RM40); an hour not paid (RM20); an hour given free (RM0).
  const paid = await book(courtA, day(1), 9, 11);
  expect((await setPaymentStatus(paid.code, true, "cash")).ok).toBe(true);
  await book(courtA, day(1), 12, 13);
  const free = await book(courtA, day(1), 14, 15);
  await getDb().prepare("UPDATE bookings SET total_price = 0 WHERE id = ?").run(free.id);
  // Day 1, court B: an hour held now for an online payment, and an hour whose hold ran out a few minutes ago.
  held = (await book(courtB, day(1), 9, 10)).id;
  await getDb().prepare("UPDATE bookings SET hold_until = ? WHERE id = ?").run(utc(15), held);
  const lapsed = await book(courtB, day(1), 10, 11);
  await getDb().prepare("UPDATE bookings SET hold_until = ? WHERE id = ?").run(utc(-5), lapsed.id);
  // Day 2, court A: a staff booking run on to 23:30, past the 22:00 close (half an hour inside, an hour and a half out).
  outside = (await book(courtA, day(2), 20, 21)).id;
  await getDb().prepare("UPDATE bookings SET start_min = 1290, end_min = 1410 WHERE id = ?").run(outside);
  // Day 2, court A: cancelled by staff at the counter (logged, as the route does), and by its customer.
  const byStaff = await book(courtA, day(2), 9, 10);
  const { result, settled } = await staffCancel(byStaff.code, mgr);
  if (!result.ok) throw new Error("staff cancel");
  await logCancelled(mgr, venueId, result.booking, settled);
  const byCustomer = await book(courtA, day(2), 10, 11);
  expect(await cancelBooking(byCustomer.code, byCustomer.phone)).toMatchObject({ ok: true });
  // Day 2, court B: an hour blocked by staff, and a class nobody has joined, 17:00 to 19:00.
  expect(await blockSlots(courtB, day(2), [9], "Repairs")).toMatchObject({ ok: true });
  await getDb()
    .prepare("INSERT INTO classes (court_id, name, instructor, date, start_min, end_min, capacity, price, status, sport) VALUES (?, 'Empty class', 'Coach', ?, 1020, 1140, 8, 25, 'scheduled', 'badminton')")
    .run(courtB, day(2));
});

const report = async (): Promise<VenueReport> => (await venueReport(venueId, day(1), day(2)))!;

describe("money: an unpaid hold is never booked, owed or collected (B183)", () => {
  it("keeps a running hold out of the money and says it apart, with the slot it takes", async () => {
    const r = await report();
    // Booked: 40 + 20 + 0 + 20 (the booking past closing time is still sold at its price). The holds are not.
    expect(r.revenue).toMatchObject({ expected: 80, collected: 40, outstanding: 40, adjusted: 0, lateKept: 0 });
    expect(r.bookings).toMatchObject({ confirmed: 4, held: { bookings: 1, value: 20, hours: 1 }, released: 1 });
    expect(r.outstandingBookings?.map((b) => b.owing).sort()).toEqual([0, 20, 20]);
    // What is owed is across the two bookings with a balance; the free one is listed (hidden by default) but not counted.
    expect(r.revenue.owingBookings).toBe(2);
  });

  it("reads the same money whether the hold is running or has run out", async () => {
    const before = await report();
    await getDb().prepare("UPDATE bookings SET hold_until = ? WHERE id = ?").run(utc(-1), held);
    const after = await report();
    expect(after.revenue).toEqual(before.revenue);
    expect(after.bookings).toMatchObject({ confirmed: 4, held: { bookings: 0, value: 0, hours: 0 }, released: 2 });
    // Run out, it no longer takes its slot either.
    expect(after.utilisation.capacity!.reservedHours).toBe(before.utilisation.capacity!.reservedHours - 1);
    await getDb().prepare("UPDATE bookings SET hold_until = ? WHERE id = ?").run(utc(15), held);
  });

});

describe("capacity: every court-floor hour accounted for once (B185)", () => {
  it("splits open hours into unavailable, programme and sellable, and the sellable into what took it", async () => {
    const c = (await report()).utilisation.capacity!;
    // Two days, two courts, 14 hours: 56 open. Court B's hour blocked; its empty class's two hours are programme.
    expect(c).toMatchObject({ openHours: 56, unavailableHours: 1, programmeHours: 2, sellableHours: 53 });
    // Reserved: court A 2 + 1 + 1 + 0.5 inside the hours; court B the running hold's hour.
    expect(c.reservedHours).toBe(5.5);
    // Paid utilisation: priced standing bookings, the free one and the hold out.
    expect(c.revenueHours).toBe(3.5);
    expect(c.heldHours).toBe(1);
    // The staff booking past closing time: an hour and a half outside, in no other figure.
    expect(c.outsideHours).toBe(1.5);
    expect(c.openHours).toBe(c.unavailableHours + c.programmeHours + c.sellableHours);
  });

  it("keeps utilisation at or under 100% for the floor and each court, the hours outside apart", async () => {
    const r = await report();
    expect(r.utilisation.courts).toEqual({ soldHours: 5.5, sellableHours: 53, percent: 5.5 / 53 });
    const a = r.byCourt.find((c) => c.courtId === courtA)!;
    const b = r.byCourt.find((c) => c.courtId === courtB)!;
    expect(a).toMatchObject({ hours: 4.5, sellableHours: 28, outsideHours: 1.5, programmeHours: 0 });
    expect(b).toMatchObject({ hours: 1, sellableHours: 25, outsideHours: 0, programmeHours: 2 });
    for (const court of r.byCourt) expect(court.utilisation).toBeLessThanOrEqual(1);
    // Run right through the night, a booking still cannot fill more than the court's hours.
    await getDb().prepare("UPDATE bookings SET start_min = 480, end_min = 1800 WHERE id = ?").run(outside);
    const long = await report();
    const longA = long.byCourt.find((c) => c.courtId === courtA)!;
    expect(longA.utilisation).toBeLessThanOrEqual(1);
    expect(longA.outsideHours).toBe(8);
    await getDb().prepare("UPDATE bookings SET start_min = 1290, end_min = 1410 WHERE id = ?").run(outside);
  });

  it("gives the week grid the same sellable and reserved hours", async () => {
    const r = await report();
    const sum = (pick: (c: (typeof r.byWeekdayHour)[number]) => number) => r.byWeekdayHour.reduce((s, c) => s + pick(c), 0);
    expect(sum((c) => c.openHours)).toBe(53);
    expect(sum((c) => c.bookedHours)).toBe(5.5);
  });
});

describe("cancellations: by staff where the activity log says so, by customers otherwise", () => {
  it("splits the cancelled bookings, and the two add to them", async () => {
    const r = await report();
    expect(r.bookings.cancelled).toBe(2);
    expect(r.bookings.cancelledBy).toEqual({ staff: 1, customer: 1 });
    // A hold let go is neither.
    expect(r.bookings.released).toBe(1);
  });

  it("keeps a customer's own cancellation at a class-move link the customer's, though the log records it", async () => {
    const code = ((await getDb().prepare("SELECT code FROM bookings WHERE status = 'cancelled' AND court_id = ? AND start_min = 600").get(courtA)) as { code: string }).code;
    await getDb()
      .prepare("INSERT INTO staff_actions (admin_id, admin_name, venue_id, booking_code, action, detail) VALUES (NULL, ?, ?, ?, 'booking.cancelled', 'cancelled by the customer after the venue moved the class')")
      .run(CUSTOMER_AT_CLASS_MOVE, venueId, code);
    expect((await report()).bookings.cancelledBy).toEqual({ staff: 1, customer: 1 });
  });
});

describe("the figures reconcile", () => {
  it("collected by method adds to collected; booked is collected less kept, owed, given back and passes", async () => {
    const r = await report();
    const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;
    expect(sum(r.collectedBy.map((c) => c.amount))).toBe(r.revenue.collected);
    expect(r.revenue.collected - r.revenue.lateKept + r.revenue.outstanding + r.revenue.adjusted + r.revenue.passPaid.value).toBe(r.revenue.expected);
    for (const breakdown of [r.bySport, r.byCourt, r.byMonth, r.bySource]) expect(sum(breakdown.map((x) => Number(x.expected)))).toBe(r.revenue.expected);
    for (const breakdown of [r.bySport, r.byMonth, r.bySource]) expect(sum(breakdown.map((x) => x.collected))).toBe(r.revenue.collected);
    expect(sum((r.outstandingBookings ?? []).map((b) => b.owing))).toBe(r.revenue.outstanding);
    expect(r.bookings.cancelledBy!.staff + r.bookings.cancelledBy!.customer).toBe(r.bookings.cancelled);
  });

  it("all branches add the new figures as they add the others", async () => {
    const r = await report();
    const all = addBranches([{ report: r, previous: null }, { report: r, previous: null }]);
    expect(all.bookings.cancelledBy).toEqual({ staff: 2, customer: 2 });
    expect(all.bookings.held).toEqual({ bookings: 2, value: 40, hours: 2 });
    expect(all.revenue.owingBookings).toBe(4);
    expect(all.utilisation.capacity).toMatchObject({ openHours: 112, sellableHours: 106, reservedHours: 11, outsideHours: 3 });
    expect(all.utilisation.courts.soldHours).toBe(all.utilisation.capacity!.reservedHours);
  });

  it("the management summary carries each term with its one definition", async () => {
    const r = await report();
    const summary = Object.fromEntries(managementSummary(r).map((m) => [m.key, m.value]));
    expect(summary).toMatchObject({ activeHolds: 1, activeHoldsValue: 20, expiredHolds: 1, staffCancellations: 1, customerCancellations: 1, sellableHours: 53, programmeCapacity: 2, unavailableCapacity: 1, reservedCapacity: 5.5, floorOutsideHours: 1.5 });
    expect(summary.revenueUtilisation).toBeCloseTo(3.5 / 53);
    const rows = managementRows(r, { scope: "venue", id: venueId, name: "Definition Hall", from: day(1), to: day(2), currency: "MYR", generated: "now" });
    const definition = (metric: string) => rows.find((row) => row[7] === "summary" && row[9] === metric)?.[12];
    for (const term of ["collected", "booked", "outstanding", "activeHolds", "expiredHolds", "staffCancellations", "customerCancellations", "sellableHours", "programmeCapacity", "unavailableCapacity", "reservedCapacity", "revenueUtilisation", "physicalOccupancy"] as const)
      expect(definition(term), term).toBe(REPORT_DEFINITIONS[term]);
    expect(REPORT_TERMS.every((t) => REPORT_DEFINITIONS[t].length > 20)).toBe(true);
  });
});

describe("physical occupancy and the venue's own today", () => {
  it("counts check-ins on finished days only, by the venue's calendar, with how many bookings have an arrival recorded", async () => {
    const v = await createVenue({ name: "Check-in Hall", area: "PJ", address: "4 Jalan Tiba", phone: "0312342222", openHour: 8, closeHour: 22 });
    if (!v.ok) throw new Error(v.error);
    await getDb().prepare("UPDATE venues SET time_zone = ? WHERE id = ?").run(ZONE, v.venue.id);
    const c = await createCourt({ venueId: v.venue.id, name: "Only", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error(c.error);
    // At 16:30 UTC it is already the next day in Kuala Lumpur: UTC's today there is finished, the venue's today is not.
    const utcDay = new Date().toISOString().slice(0, 10);
    const venueDay = addDays(utcDay, 1);
    const ids: number[] = [];
    for (const [k, date] of [venueDay, utcDay, utcDay].entries()) {
      const made = await createBooking({ courtId: c.court.id, date: addDays(todayISO(ZONE), 2), start: (9 + k) * 60, end: (10 + k) * 60, name: "Arrival", phone: phone() });
      if (!made.ok) throw new Error(made.error);
      await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(date, made.booking.id);
      ids.push(made.booking.id);
    }
    // The venue's today's booking and one of UTC's day checked in; the other of UTC's day has nothing recorded.
    for (const id of [ids[0], ids[1]]) await getDb().prepare("INSERT INTO check_ins (booking_id) VALUES (?)").run(id);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(`${utcDay}T16:30:00Z`));
      expect(todayISO(ZONE)).toBe(venueDay);
      const r = (await venueReport(v.venue.id, utcDay, venueDay))!;
      expect(r.utilisation.capacity!.physical).toEqual({ sellableHours: 14, checkedInHours: 1, bookings: 2, recorded: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("measures pure records the same way: classes and competitions as programme, holds apart, outside hours apart", () => {
    const [mon, tue] = ["2026-03-02", "2026-03-03"];
    const records: UseRecords = {
      courts: [{ id: 1, capacity: 1 }, { id: 2, capacity: 1 }],
      cover: [
        { court_id: 1, space_id: 10, owner: 1 },
        { court_id: 2, space_id: 20, owner: 2 },
      ],
      openOn: new Map([[mon, { start: 480, end: 1320 }], [tue, { start: 480, end: 1320 }]]),
      sold: [
        // A paid booking, a held one, a free one, and one run on past closing time.
        { court_id: 1, date: mon, start_min: 540, end_min: 600, places: 1, priced: true, checkedIn: true },
        { court_id: 1, date: mon, start_min: 600, end_min: 660, places: 1, held: true, priced: true },
        { court_id: 1, date: mon, start_min: 660, end_min: 720, places: 1, priced: false },
        { court_id: 1, date: tue, start_min: 1260, end_min: 1380, places: 1, priced: true },
        // A class enrolment: its class's time, not a booking of the court.
        { court_id: 2, date: mon, start_min: 1020, end_min: 1080, places: 1, priced: true, classId: 7 },
      ],
      // A competition's court booking, and a staff block overlapping another (counted once).
      blocks: [
        { court_id: 2, date: tue, start_min: 600, end_min: 720, places: null, programme: true },
        { court_id: 2, date: mon, start_min: 540, end_min: 660, places: null },
        { court_id: 2, date: mon, start_min: 600, end_min: 720, places: null },
      ],
      outages: [],
      classes: [{ court_id: 2, date: mon, start_min: 1020, end_min: 1080 }],
      today: tue,
    };
    const use = measureUse(records, [mon, tue]);
    expect(use.capacity).toEqual({
      openHours: 56,
      unavailableHours: 3,
      programmeHours: 3,
      sellableHours: 50,
      reservedHours: 4,
      revenueHours: 2,
      heldHours: 1,
      outsideHours: 1,
      // Monday is finished, Tuesday is today: Monday's 28 − 3 − 1 sellable hours, one of them checked in.
      physical: { sellableHours: 24, checkedInHours: 1, bookings: 2, recorded: 1 },
    });
    expect(use.courts).toEqual({ soldHours: 4, sellableHours: 50, percent: 4 / 50 });
    expect(use.perCourt.get(2)).toMatchObject({ soldHours: 0, programmeHours: 3, unavailableHours: 3, sellableHours: 22 });
    const grid = fullnessByWeekdayHour(records, [mon, tue]);
    expect(grid.reduce((s, c) => s + c.openHours, 0)).toBe(50);
    expect(grid.reduce((s, c) => s + c.bookedHours, 0)).toBe(4);
  });
});

describe("dates on the venue's own calendar", () => {
  it("counts a counter sale on the venue's date, not UTC's, at either side of midnight", async () => {
    const v = await createVenue({ name: "Clock Hall", area: "PJ", address: "5 Jalan Jam", phone: "0312343333", openHour: 8, closeHour: 22 });
    if (!v.ok) throw new Error(v.error);
    await getDb().prepare("UPDATE venues SET time_zone = ? WHERE id = ?").run(ZONE, v.venue.id);
    const insert = getDb().prepare("INSERT INTO counter_sales (venue_id, lines, total, paid_via, created_at) VALUES (?, '[]', ?, 'cash', ?)");
    // Both on 1 December in UTC: 15:30 is 23:30 on the 1st in Kuala Lumpur, 16:30 is 00:30 on the 2nd.
    await insert.run(v.venue.id, 11, "2026-12-01 15:30:00");
    await insert.run(v.venue.id, 13, "2026-12-01 16:30:00");
    expect((await venueReport(v.venue.id, "2026-12-01", "2026-12-01"))!.counterSales).toEqual({ sales: 1, total: 11 });
    expect((await venueReport(v.venue.id, "2026-12-02", "2026-12-02"))!.counterSales).toEqual({ sales: 1, total: 13 });
  });
});

// Last, since it pays the hold the tests above count as running.
describe("a hold paid", () => {
  it("counts a hold as booked and collected once it is paid", async () => {
    const r0 = await report();
    const code = ((await getDb().prepare("SELECT code FROM bookings WHERE id = ?").get(held)) as { code: string }).code;
    expect((await setPaymentStatus(code, true, "cash")).ok).toBe(true);
    await getDb().prepare("UPDATE bookings SET hold_until = NULL WHERE id = ?").run(held);
    const r = await report();
    expect(r.revenue.expected).toBe(r0.revenue.expected + 20);
    expect(r.revenue.collected).toBe(r0.revenue.collected + 20);
    expect(r.bookings.held).toEqual({ bookings: 0, value: 0, hours: 0 });
  });
});
