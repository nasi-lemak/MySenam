import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { classDates, nextTerm, weekdaysRefusal, type TermSession } from "../src/lib/class-schedule";
import { termsToRepeat } from "../src/lib/class-terms-to-repeat";
import { updatePolicy } from "../src/lib/booking-policy";
import { getDb } from "../src/lib/db";
import { blockSlots, createClassSessions, createCourt, createVenue } from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";

/**
 * A class series on several weekdays, and "Repeat for next term" (docs/features/programmes.md#classes): each date made and
 * checked as a weekly series's are, a clash on any refusing the whole, and the term after one filled in from it.
 */

let venueId: number;
// A Monday to come, a week or more away.
let monday = addDays(todayISO(), 7);
while (dayOfWeek(monday) !== 1) monday = addDays(monday, 1);

async function studio(name: string) {
  const made = await createCourt({ venueId, name, sport: "gym", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!made.ok) throw new Error(made.error);
  return made.court;
}

const schedule = (courtId: number, more: Partial<Parameters<typeof createClassSessions>[0]> = {}) =>
  createClassSessions({ courtId, name: "Pilates", instructor: "Aisyah", date: monday, start: 19 * 60, end: 20 * 60, capacity: 8, price: 30, ...more });

const seriesCount = async (courtId: number) =>
  Number(((await getDb().prepare("SELECT COUNT(*) AS n FROM classes WHERE court_id = ?").get(courtId)) as { n: number | string }).n);

beforeAll(async () => {
  const made = await createVenue({ name: "Studio Hari", area: "Seremban", address: "x", phone: "0655552222", openHour: 7, closeHour: 22 });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
});

describe("the dates of a series", () => {
  it("runs weekly on its first date's weekday when no others are chosen", () => {
    expect(classDates("2026-11-23", 3)).toEqual(["2026-11-23", "2026-11-30", "2026-12-07"]);
  });

  it("runs on each weekday chosen, for the weeks from its first date", () => {
    // Monday the 23rd, Monday and Wednesday, two weeks.
    expect(classDates("2026-11-23", 2, [1, 3])).toEqual(["2026-11-23", "2026-11-25", "2026-11-30", "2026-12-02"]);
    // Starting on the Wednesday: two weeks from there.
    expect(classDates("2026-11-25", 2, [1, 3])).toEqual(["2026-11-25", "2026-11-30", "2026-12-02", "2026-12-07"]);
  });

  it("asks the first date to be one of the weekdays, each once", () => {
    expect(weekdaysRefusal("2026-11-23", [1, 3])).toBeNull();
    expect(weekdaysRefusal("2026-11-23", undefined)).toBeNull();
    expect(weekdaysRefusal("2026-11-23", [3])).toMatch(/first date/);
    expect(weekdaysRefusal("2026-11-23", [1, 1])).toMatch(/once/);
    expect(weekdaysRefusal("2026-11-23", [1, 7])).toMatch(/0 \(Sunday\) to 6/);
    expect(weekdaysRefusal("2026-11-23", [])).toMatch(/0 \(Sunday\) to 6/);
  });
});

describe("scheduling a class on several weekdays", () => {
  it("makes every session under one series code", async () => {
    const room = await studio("Studio Mon-Wed");
    const made = await schedule(room.id, { weeks: 3, weekdays: [1, 3], termOffPercent: 10 });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.classes.map((c) => c.date)).toEqual([monday, addDays(monday, 2), addDays(monday, 7), addDays(monday, 9), addDays(monday, 14), addDays(monday, 16)]);
    expect(new Set(made.classes.map((c) => c.seriesCode))).toEqual(new Set([made.seriesCode]));
    expect(made.seriesCode).toMatch(/^CL-/);
    expect(made.classes.every((c) => c.termOffPercent === 10)).toBe(true);
  });

  it("is refused whole when any date clashes, as a weekly series is", async () => {
    const room = await studio("Studio Clash");
    // The second Wednesday is taken.
    expect((await blockSlots(room.id, addDays(monday, 9), [19], "Hall hire")).ok).toBe(true);
    const made = await schedule(room.id, { weeks: 3, weekdays: [1, 3] });
    expect(made).toMatchObject({ ok: false });
    if (!made.ok) expect(made.error).toContain(addDays(monday, 9));
    expect(await seriesCount(room.id)).toBe(0);
  });

  it("checks each other weekday's hours as the first date's are", async () => {
    const room = await studio("Studio Short Wednesdays");
    // This room closes at 6 PM on Wednesdays.
    const week = Array(7).fill(null);
    week[3] = { open: 7 * 60, close: 18 * 60 };
    expect(await updatePolicy({ court: room.id }, { weekHours: week })).toMatchObject({ ok: true });
    const made = await schedule(room.id, { weeks: 2, weekdays: [1, 3] });
    expect(made).toMatchObject({ ok: false, error: `Class hours are outside operating hours on ${addDays(monday, 2)}.` });
    expect(await seriesCount(room.id)).toBe(0);
    // Mondays alone still go.
    expect((await schedule(room.id, { weeks: 2 })).ok).toBe(true);
  });

  it("refuses a first date that is not one of the weekdays", async () => {
    const room = await studio("Studio Wrong Day");
    expect(await schedule(room.id, { weeks: 2, weekdays: [2, 4] })).toMatchObject({ ok: false, error: "The first date must fall on one of the weekdays chosen." });
  });
});

describe("repeating a term", () => {
  const session = (date: string, more: Partial<TermSession> = {}): TermSession => ({
    courtId: 4,
    name: "Junior Badminton",
    instructor: "Coach Lim",
    coachId: null,
    date,
    startMin: 17 * 60,
    endMin: 18 * 60,
    capacity: 12,
    price: 40,
    who: "anyone",
    termOffPercent: 10,
    status: "scheduled",
    ...more,
  });

  it("fills in the same class on the same weekdays, from the week after it ends", () => {
    // Tuesdays and Thursdays, 1 to 12 December 2026 (a Tuesday) : four sessions, two weeks.
    const term = [session("2026-12-01"), session("2026-12-03"), session("2026-12-08"), session("2026-12-10")];
    expect(nextTerm(term)).toEqual({
      courtId: 4,
      name: "Junior Badminton",
      instructor: "Coach Lim",
      coachId: null,
      date: "2026-12-15",
      start: 17 * 60,
      end: 18 * 60,
      capacity: 12,
      price: 40,
      who: "anyone",
      termOffPercent: 10,
      weeks: 2,
      weekdays: [2, 4],
      // What the class says about itself is carried too (lib/class-details-shared.ts); these sessions say nothing.
      details: { level: null, ageMin: null, ageMax: null, description: null, equipment: null, equipmentNote: null },
    });
  });

  it("takes the last session's times and price, and counts a cancelled week in the term", () => {
    const term = [
      session("2026-12-01"),
      session("2026-12-08", { status: "cancelled" }),
      session("2026-12-15", { startMin: 18 * 60, endMin: 19 * 60, price: 45 }),
    ];
    expect(nextTerm(term)).toMatchObject({ date: "2026-12-22", start: 18 * 60, end: 19 * 60, price: 45, weeks: 3, weekdays: [2] });
    expect(nextTerm([])).toBeNull();
  });

  it("starts on the first of its weekdays in the week after, Monday first", () => {
    // Fridays and Mondays, ending on a Friday: the next term opens on the Monday after.
    expect(nextTerm([session("2026-11-30"), session("2026-12-04")])).toMatchObject({ date: "2026-12-07", weekdays: [1, 5], weeks: 1 });
    // A Sunday ends its week: the next term is the week after that Sunday.
    expect(nextTerm([session("2026-12-06")])).toMatchObject({ date: "2026-12-13", weekdays: [0] });
  });

  it("lists the venue's series running now with the term after each, scheduling nothing", async () => {
    const room = await studio("Studio Terms");
    const made = await schedule(room.id, { name: "Evening Yoga", weeks: 2, weekdays: [1, 3] });
    if (!made.ok) throw new Error(made.error);
    const before = await seriesCount(room.id);
    const terms = await termsToRepeat(venueId, todayISO());
    const mine = terms.find((t) => t.seriesCode === made.seriesCode)!;
    expect(mine).toMatchObject({ name: "Evening Yoga", lastDate: addDays(monday, 9) });
    expect(mine.next).toMatchObject({ courtId: room.id, date: addDays(monday, 14), weeks: 2, weekdays: [1, 3], start: 19 * 60, end: 20 * 60, capacity: 8, price: 30 });
    expect(await seriesCount(room.id)).toBe(before);
    // What it fills in can be scheduled as it stands.
    const next = await createClassSessions({ ...mine.next, instructor: mine.next.instructor, termOffPercent: mine.next.termOffPercent });
    expect(next.ok && next.classes.length).toBe(4);
  });
});
