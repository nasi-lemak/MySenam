import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { fullnessByWeekdayHour, headlineFigures, previousPeriod, venueReport, type SlotFullness, type UseRecords } from "../src/lib/reports";
import { updatePolicy } from "../src/lib/booking-policy";
import { createOutage } from "../src/lib/outages";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { adminCancelBooking, blockSlots, closeVenueDay, createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import { summariseOpportunityDates, type OpportunityDate } from "../src/lib/report-visuals";

/**
 * How full each hour of the week was (docs/features/reporting.md#how-full-each-hour-of-the-week-was): court-hours booked
 * against court-hours open, each court by its own hours on each date, after closures, blocks and outages; and the
 * figures at the top measured again for the period before, of the same length.
 */

let venueId: number;
let a: number;
let b: number;
let n = 0;
// A whole week to come, Monday to Sunday.
let monday = addDays(todayISO(), 2);
while (dayOfWeek(monday) !== 1) monday = addDays(monday, 1);
const on = (d: number) => addDays(monday, d);
const sunday = on(6);

async function court(name: string): Promise<number> {
  const made = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!made.ok) throw new Error(made.error);
  return made.court.id;
}

async function book(courtId: number, date: string, hours: number[]) {
  const made = await createBooking({ by: "staff", courtId, date, hours, name: "Player", phone: `0177773${String(++n).padStart(3, "0")}` });
  if (!made.ok) throw new Error(made.error);
  return made;
}

const cell = (cells: SlotFullness[], weekday: number, hour: number) => cells.find((c) => c.weekday === weekday && c.hour === hour);

let report: Awaited<ReturnType<typeof venueReport>>;

beforeAll(async () => {
  const made = await createVenue({ name: "Dewan Minggu", area: "Ipoh", address: "x", phone: "0355554444", openHour: 8, closeHour: 22 });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  a = await court("Court A");
  b = await court("Court B");
  // Court B keeps hours of its own: 8 AM to 6 PM every day.
  expect(await updatePolicy({ court: b }, { weekHours: Array(7).fill({ open: 8 * 60, close: 18 * 60 }) })).toMatchObject({ ok: true });

  // Tuesday 3 PM: one of the two courts booked.
  await book(a, on(1), [15]);
  // Wednesday: court A out of service all day.
  await ensureBootstrapAdmin();
  const out = await createOutage({ courtId: a, startsOn: on(2), endsOn: on(2), reason: "Resurfacing", adminId: (await listAdmins())[0].id });
  expect(out).toMatchObject({ ok: true });
  // Thursday: the venue closed.
  expect((await closeVenueDay(venueId, on(3), "Deepavali")).ok).toBe(true);
  // Friday 10 AM to noon: court B blocked.
  expect((await blockSlots(b, on(4), [10, 11], "School event")).ok).toBe(true);
  // Saturday 9 AM: both booked, one then cancelled.
  await book(a, on(5), [9]);
  const gone = await book(b, on(5), [9]);
  await adminCancelBooking(gone.booking.code);

  report = await venueReport(venueId, monday, sunday);
});

describe("how full each hour of the week was", () => {
  it("counts booked court-hours against open court-hours, Monday first", () => {
    const cells = report!.byWeekdayHour;
    expect(cell(cells, 1, 15)).toMatchObject({ bookedHours: 1, openHours: 2 });
    // The hour after: open on both courts, nobody on either. Empty, not missing.
    expect(cell(cells, 1, 16)).toMatchObject({ bookedHours: 0, openHours: 2 });
    expect(cell(cells, 0, 10)).toMatchObject({ bookedHours: 0, openHours: 2 });
  });

  it("takes each court by its own hours", () => {
    const cells = report!.byWeekdayHour;
    // Court B shuts at 6 PM: from then only court A is open.
    expect(cell(cells, 1, 17)).toMatchObject({ openHours: 2 });
    expect(cell(cells, 1, 18)).toMatchObject({ openHours: 1 });
    expect(cell(cells, 1, 21)).toMatchObject({ openHours: 1 });
    expect(cell(cells, 1, 22)).toBeUndefined();
    expect(cell(cells, 1, 7)).toBeUndefined();
  });

  it("measures the figures at the top by each court's own hours too, so the two agree (B77)", () => {
    // Court B: six open days (Thursday closed) of ten hours, less Friday's two blocked hours.
    expect(report!.byCourt.find((c) => c.courtId === b)!.sellableHours).toBe(6 * 10 - 2);
    // Court A, the venue's hours: six days of fourteen, less Wednesday's outage.
    expect(report!.byCourt.find((c) => c.courtId === a)!.sellableHours).toBe(6 * 14 - 14);
    const open = report!.byWeekdayHour.reduce((n, c) => n + c.openHours, 0);
    expect(report!.utilisation.courts.sellableHours).toBe(open);
  });

  it("leaves out a closed day, an outage and a block", () => {
    const cells = report!.byWeekdayHour;
    expect(cells.filter((c) => c.weekday === 3)).toEqual([]);
    expect(cell(cells, 2, 10)).toMatchObject({ openHours: 1 });
    expect(cell(cells, 4, 10)).toMatchObject({ openHours: 1 });
    expect(cell(cells, 4, 11)).toMatchObject({ openHours: 1 });
    expect(cell(cells, 4, 12)).toMatchObject({ openHours: 2 });
    // A cancelled booking is not a booked hour.
    expect(cell(cells, 5, 9)).toMatchObject({ bookedHours: 1, openHours: 2 });
  });

  it("retains daily evidence without counting courts as separate dates", () => {
    const day = monday;
    const records: UseRecords = {
      courts: [{ id: 1, capacity: 1 }, { id: 2, capacity: 1 }],
      cover: [{ court_id: 1, space_id: 1, owner: 1 }, { court_id: 2, space_id: 2, owner: 2 }],
      openOn: new Map([[day, { start: 14 * 60, end: 15 * 60 }]]),
      sold: [], blocks: [], outages: [],
    };
    const daily = new Map<string, OpportunityDate>();
    const cells = fullnessByWeekdayHour(records, [day], daily);
    expect(cells).toEqual([{ weekday: 0, hour: 14, bookedHours: 0, openHours: 2 }]);
    expect(summariseOpportunityDates([...daily.values()])).toEqual([{ weekday: 0, hour: 14, openDates: 1, lowDates: 1, highDates: 0 }]);
  });

  it("counts a pitch's booking on the courts under it, the floor once (B11)", () => {
    const open = { start: 8 * 60, end: 22 * 60 };
    const records: UseRecords = {
      courts: [1, 2, 3].map((id) => ({ id, capacity: 1 })),
      openOn: new Map([[monday, open]]),
      cover: [
        { court_id: 1, space_id: 12, owner: 1 },
        { court_id: 1, space_id: 10, owner: 2 },
        { court_id: 1, space_id: 11, owner: 3 },
        { court_id: 2, space_id: 10, owner: 2 },
        { court_id: 3, space_id: 11, owner: 3 },
      ],
      sold: [{ court_id: 1, date: monday, start_min: 18 * 60, end_min: 19 * 60, places: 1 }],
      blocks: [],
      outages: [],
    };
    const cells = fullnessByWeekdayHour(records, [monday]);
    // Two pieces of floor, both under the pitch: full. The pitch is not a third court.
    expect(cell(cells, 0, 18)).toEqual({ weekday: 0, hour: 18, bookedHours: 2, openHours: 2 });
    expect(cell(cells, 0, 19)).toEqual({ weekday: 0, hour: 19, bookedHours: 0, openHours: 2 });
  });

  it("puts hours past midnight on the day they started", () => {
    const records: UseRecords = {
      courts: [{ id: 1, capacity: 1 }],
      openOn: new Map([[monday, { start: 20 * 60, end: 26 * 60 }]]),
      cover: [{ court_id: 1, space_id: 1, owner: 1 }],
      sold: [{ court_id: 1, date: monday, start_min: 25 * 60, end_min: 26 * 60, places: 1 }],
      blocks: [],
      outages: [],
    };
    expect(cell(fullnessByWeekdayHour(records, [monday]), 0, 25)).toMatchObject({ bookedHours: 1, openHours: 1 });
  });
});

describe("the period before", () => {
  it("is the same length, ending the day before", () => {
    expect(previousPeriod("2026-11-16", "2026-11-22")).toEqual({ from: "2026-11-09", to: "2026-11-15" });
    expect(previousPeriod("2026-11-16", "2026-11-16")).toEqual({ from: "2026-11-15", to: "2026-11-15" });
    expect(previousPeriod("2026-11-01", "2026-11-30")).toEqual({ from: "2026-10-02", to: "2026-10-31" });
  });

  it("measures the figures at the top as the report does", async () => {
    const figures = await headlineFigures(venueId, monday, sunday);
    expect(figures).toEqual({
      from: monday,
      to: sunday,
      collected: report!.revenue.collected,
      outstanding: report!.revenue.outstanding,
      howFull: report!.utilisation.courts,
      cancelledNoShows: report!.bookings.cancelled + report!.bookings.noShows,
    });
    expect(figures!.cancelledNoShows).toBe(1);
    expect(figures!.outstanding).toBe(40);
  });
});
