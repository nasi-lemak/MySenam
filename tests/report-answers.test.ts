import { describe, expect, it } from "vitest";

import {
  branchAnswer,
  capacityAnswer,
  customersAnswer,
  demandAnswer,
  financeAnswer,
  owedAnswer,
  programmesAnswer,
  trendOf,
  weekPartOf,
} from "../src/lib/report-answers";
import type { OutstandingBooking, SlotFullness } from "../src/lib/reports";
import { staffTranslator } from "../src/lib/staff-i18n";
import { STAFF_LOCALES } from "../src/lib/staff-locales";
import { sayAnswer } from "../src/components/admin/ReportAnswer";

/**
 * The one sentence each report section opens with (lib/report-answers.ts, docs/features/reporting.md#the-answer-first):
 * every branch of each (up, down, level, nothing to compare with, data missing), worked out from figures alone, and
 * each said in every staff language.
 */

const period = (collected: number, confirmed = 3, expected = collected) => ({
  from: "2026-11-01",
  to: "2026-11-28",
  bookings: { confirmed },
  revenue: { collected, expected },
});

describe("collected revenue against the period before", () => {
  it("rose, fell or held level, by the share of what it was", () => {
    expect(financeAnswer(period(112), { collected: 100 })).toEqual({
      stem: "rpt.ans.finance.up",
      n: 28,
      vars: { now: { money: 112 }, was: { money: 100 }, pct: { percent: 0.12 } },
    });
    expect(financeAnswer(period(75), { collected: 100 })).toMatchObject({ stem: "rpt.ans.finance.down", vars: { pct: { percent: 0.25 } } });
    // Under half a percent either way is level.
    expect(financeAnswer(period(100.4), { collected: 100 })).toMatchObject({ stem: "rpt.ans.finance.flat", vars: { pct: { percent: 0 } } });
    expect(financeAnswer(period(100), { collected: 100 })).toMatchObject({ stem: "rpt.ans.finance.flat" });
  });

  it("says there is nothing to compare with when nothing was collected before, or no period before was read", () => {
    expect(financeAnswer(period(50), { collected: 0 })).toEqual({ stem: "rpt.ans.finance.noCompare", n: 28, vars: { now: { money: 50 } } });
    expect(financeAnswer(period(50), null)).toMatchObject({ stem: "rpt.ans.finance.noCompare" });
  });

  it("says plainly when nothing was played or collected", () => {
    expect(financeAnswer(period(0, 0, 0), { collected: 100 })).toEqual({ stem: "rpt.ans.finance.none", vars: {} });
    // Booked but not yet paid is not missing data: nothing collected against what was.
    expect(financeAnswer(period(0, 2, 40), { collected: 100 })).toMatchObject({ stem: "rpt.ans.finance.down", vars: { pct: { percent: 1 } } });
  });

  it("works out the change the same way whatever the sign", () => {
    expect(trendOf(110, 100)).toEqual({ trend: "up", share: 0.1 });
    expect(trendOf(90, 100)).toEqual({ trend: "down", share: 0.1 });
    expect(trendOf(5, 0)).toEqual({ trend: "flat", share: 0 });
  });
});

describe("the outstanding payments' answer", () => {
  const owing = (date: string, amount: number): OutstandingBooking => ({ id: Math.random(), code: "X", date, startMin: 600, courtId: 1, name: "A", price: 40, owing: amount });
  it("counts the bookings already played that owe, then those still to come, never the ones owing nothing", () => {
    expect(owedAnswer([owing("2026-11-02", 20), owing("2026-11-03", 15.5), owing("2026-11-30", 40), owing("2026-11-04", 0)], "2026-11-10")).toEqual({
      stem: "rpt.ans.owed.played",
      n: 2,
      vars: { amount: { money: 35.5 } },
    });
    expect(owedAnswer([owing("2026-11-30", 40), owing("2026-11-04", 0)], "2026-11-10")).toEqual({ stem: "rpt.ans.owed.coming", n: 1, vars: { amount: { money: 40 } } });
    // Today is not yet played.
    expect(owedAnswer([owing("2026-11-10", 40)], "2026-11-10")).toMatchObject({ stem: "rpt.ans.owed.coming" });
    expect(owedAnswer([owing("2026-11-04", 0)], "2026-11-10")).toEqual({ stem: "rpt.ans.owed.none", vars: {} });
    expect(owedAnswer([], "2026-11-10")).toEqual({ stem: "rpt.ans.owed.none", vars: {} });
  });
});

describe("where the unused court-hours were", () => {
  const cell = (weekday: number, hour: number, bookedHours: number, openHours: number): SlotFullness => ({ weekday, hour, bookedHours, openHours });
  it("names the part of the week with the most sellable hours left unbooked", () => {
    const cells = [cell(0, 9, 1, 4), cell(1, 14, 0, 4), cell(2, 15, 1, 4), cell(5, 19, 4, 4), cell(6, 10, 2, 4)];
    expect(capacityAnswer(cells, 20)).toEqual({
      stem: "rpt.ans.capacity.most",
      vars: { part: { phrase: "rpt.ans.part.weekdayAfternoon" }, unused: { count: 7 }, open: { count: 8 } },
    });
  });

  it("settles a tie by the order of the week's parts, and says when everything was booked", () => {
    expect(capacityAnswer([cell(5, 9, 0, 2), cell(0, 18, 0, 2)], 4)).toMatchObject({ vars: { part: { phrase: "rpt.ans.part.weekdayEvening" } } });
    expect(capacityAnswer([cell(0, 9, 2, 2)], 2)).toEqual({ stem: "rpt.ans.capacity.full", vars: {} });
  });

  it("says plainly when there was no floor to sell", () => {
    expect(capacityAnswer([], 0)).toEqual({ stem: "rpt.ans.capacity.none", vars: {} });
    expect(capacityAnswer([cell(0, 9, 0, 0)], 10)).toEqual({ stem: "rpt.ans.capacity.none", vars: {} });
  });

  it("puts an hour past midnight with the night, Friday's with the weekdays", () => {
    expect(weekPartOf(4, 25)).toBe("weekdayLate");
    expect(weekPartOf(5, 0)).toBe("weekendMorning");
    expect(weekPartOf(6, 16)).toBe("weekendAfternoon");
    expect(weekPartOf(0, 17)).toBe("weekdayEvening");
  });
});

describe("demand, programmes, customers and branches", () => {
  it("names the channel that brought most bookings, and says when none was recorded or nothing was played", () => {
    const line = (channel: "marketplace" | "venue_link" | "counter" | "unrecorded", bookings: number) => ({ channel, bookings, expected: 0, collected: 0 });
    expect(demandAnswer([line("marketplace", 4), line("venue_link", 9), line("counter", 9), line("unrecorded", 30)])).toEqual({
      stem: "rpt.ans.demand.top",
      vars: { channel: { phrase: "bsrc.ch.venue_link" }, n: { count: 9 }, total: { count: 52 } },
    });
    expect(demandAnswer([line("unrecorded", 5)])).toEqual({ stem: "rpt.ans.demand.unrecorded", vars: {} });
    expect(demandAnswer([])).toEqual({ stem: "rpt.ans.demand.none", vars: {} });
  });

  it("fills classes against places offered, else counts lessons, else competitions, else says there were none", () => {
    const p = (offeredPlaces: number, enrolledPlaces: number, coachedBookings = 0) => ({ sport: "badminton", scheduledClasses: 1, cancelledClasses: 0, offeredPlaces, enrolledPlaces, coachedBookings, coachedBookingHours: 0 });
    expect(programmesAnswer([p(10, 4), p(6, 4)], undefined)).toEqual({
      stem: "rpt.ans.prog.classes",
      vars: { enrolled: { count: 8 }, offered: { count: 16 }, pct: { percent: 0.5 } },
    });
    expect(programmesAnswer([p(0, 0, 3)], undefined)).toEqual({ stem: "rpt.ans.prog.lessons", n: 3, vars: {} });
    const competitions = {
      competitions: [{ kind: "tournament" as const, sport: "badminton", events: 2, cancelled: 0, entries: 12, waiting: 0, withdrawn: 0, fixtures: 0, results: 0, administrative: 0, pending: 0, disputed: 0 }],
      attendanceThrough: null,
      bookings: [],
      registers: [],
    };
    expect(programmesAnswer([], competitions)).toEqual({ stem: "rpt.ans.prog.competitions", n: 2, vars: { entries: { count: 12 } } });
    expect(programmesAnswer([], undefined)).toEqual({ stem: "rpt.ans.prog.none", vars: {} });
  });

  it("compares customers with the same number of finished days before, and says when there is nothing to compare", () => {
    const retention = (currentCustomers: number, previousCustomers: number) => ({
      current: { from: "2026-11-01", to: "2026-11-14" },
      previous: { from: "2026-10-18", to: "2026-10-31" },
      currentCustomers,
      previousCustomers,
      retained: 0,
      cohorts: [],
    });
    const dates = { from: { date: "2026-10-18" }, to: { date: "2026-10-31" } };
    expect(customersAnswer(retention(30, 26))).toEqual({ stem: "rpt.ans.cust.up", n: 30, vars: { ...dates, diff: { count: 4 } } });
    expect(customersAnswer(retention(20, 26))).toEqual({ stem: "rpt.ans.cust.down", n: 20, vars: { ...dates, diff: { count: 6 } } });
    expect(customersAnswer(retention(26, 26))).toEqual({ stem: "rpt.ans.cust.flat", n: 26, vars: { ...dates, diff: { count: 0 } } });
    expect(customersAnswer(retention(5, 0))).toEqual({ stem: "rpt.ans.cust.noCompare", n: 5, vars: dates });
    expect(customersAnswer(retention(0, 0))).toEqual({ stem: "rpt.ans.cust.none", vars: {} });
    expect(customersAnswer(null)).toEqual({ stem: "rpt.ans.cust.unfinished", vars: {} });
  });

  it("names the branch with most bookings, and says when no branch had any", () => {
    expect(branchAnswer([{ venueName: "Hall A", bookings: 10 }, { venueName: "Hall B", bookings: 30 }])).toEqual({
      stem: "rpt.ans.branch.top",
      vars: { branch: { text: "Hall B" }, n: { count: 30 }, total: { count: 40 } },
    });
    expect(branchAnswer([{ venueName: "Hall A", bookings: 0 }])).toEqual({ stem: "rpt.ans.branch.none", vars: {} });
  });
});

describe("each answer in every staff language", () => {
  const answers = [
    financeAnswer(period(112), { collected: 100 }),
    financeAnswer(period(75), { collected: 100 }),
    financeAnswer(period(100), { collected: 100 }),
    financeAnswer(period(50), null),
    financeAnswer(period(0, 0, 0), null),
    financeAnswer({ ...period(30), to: "2026-11-01" }, { collected: 20 }),
    capacityAnswer([{ weekday: 1, hour: 14, bookedHours: 0, openHours: 4 }], 4),
    capacityAnswer([], 0),
    capacityAnswer([{ weekday: 0, hour: 9, bookedHours: 2, openHours: 2 }], 2),
    demandAnswer([{ channel: "counter", bookings: 3, expected: 0, collected: 0 }]),
    programmesAnswer([], undefined),
    customersAnswer(null),
    branchAnswer([{ venueName: "Hall A", bookings: 1 }]),
    owedAnswer([{ id: 1, code: "X", date: "2026-11-02", startMin: 600, courtId: 1, name: "A", price: 40, owing: 20 }], "2026-11-10"),
  ];
  it("has a sentence for each, with every value filled in", () => {
    for (const locale of STAFF_LOCALES) {
      const t = staffTranslator(locale);
      for (const a of answers) {
        const said = sayAnswer(t, a);
        expect(said, `${locale} ${a.stem}`).not.toMatch(/\{|rpt\.ans|bsrc\./);
        expect(said.length, `${locale} ${a.stem}`).toBeGreaterThan(10);
      }
    }
  });

  it("reads the comparison as a sentence in English, money and percentages formatted", () => {
    const t = staffTranslator("en");
    expect(sayAnswer(t, financeAnswer(period(112), { collected: 100 }))).toBe("Collected revenue rose 12% on the previous 28 days: RM112 against RM100.");
    expect(sayAnswer(t, financeAnswer({ ...period(30), to: "2026-11-01" }, { collected: 20 }))).toBe("Collected revenue rose 50% on the day before: RM30 against RM20.");
    expect(sayAnswer(t, capacityAnswer([{ weekday: 1, hour: 14, bookedHours: 1, openHours: 4 }], 4))).toBe("Weekday afternoons had the most unused court-floor hours: 3 of 4 sellable.");
    expect(sayAnswer(t, owedAnswer([{ id: 1, code: "X", date: "2026-11-02", startMin: 600, courtId: 1, name: "A", price: 40, owing: 20 }, { id: 2, code: "Y", date: "2026-11-03", startMin: 600, courtId: 1, name: "B", price: 40, owing: 20 }, { id: 3, code: "Z", date: "2026-11-04", startMin: 600, courtId: 1, name: "C", price: 40, owing: 20 }], "2026-11-10"))).toBe(
      "3 bookings already played need payment follow-up: RM60."
    );
  });
});
