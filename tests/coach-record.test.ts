import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { coachOwed, coachPastSessions, monthOf, monthSpan } from "../src/lib/coach-record";
import { coachPayoutLines, coachPayouts, setCoachLink } from "../src/lib/coach-schedule";
import { attachCoach, coachById, saveCoach, type Coach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { createBooking, createClassSessions, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as recordRoute } from "../src/app/api/coach/[token]/record/route";
import CoachSchedulePage from "../src/app/coach/[token]/page";
import { translator } from "../src/lib/i18n";

/**
 * A coach's own past 60 days and what they are owed, at their private link (decided 23 November 2026;
 * docs/features/programmes.md#a-coachs-own-past-and-what-they-are-owed; lib/coach-record.ts): their figures are the manager's
 * coach report's own for them, and another coach's link sees nothing of theirs.
 */

let venueId: number;
let courtId: number;
let roomId: number;
let ana: Coach;
let ben: Coach;
let anaToken: string;
let benToken: string;
let n = 0;
const today = todayISO();
const day5 = addDays(today, -5);
const month = day5.slice(0, 7);
const allWeek = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: 6 * 60, until: 22 * 60 }));
const ids: Record<string, { id: number; code: string }> = {};

/** A lesson booked ahead (as the rules allow), then put on a past date, as a lesson that has happened. */
async function lesson(coach: Coach, date: string, hour: number, student: string, paid: boolean) {
  const made = await createBooking({ courtId, date: addDays(today, 3), hours: [hour], name: student, phone: `01277${String(++n).padStart(5, "0")}` });
  if (!made.ok) throw new Error(made.error);
  expect(await attachCoach(made.booking.id, (await coachById(coach.id))!)).toMatchObject({ ok: true });
  await getDb().prepare("UPDATE bookings SET date = ?, payment_status = ? WHERE id = ?").run(date, paid ? "paid" : "unpaid", made.booking.id);
  return { id: made.booking.id, code: made.booking.code };
}

async function coachedClass(coach: Coach, date: string, name: string) {
  const made = await createClassSessions({ courtId: roomId, name, instructor: "", coachId: coach.id, date: addDays(today, 4 + ++n % 7), start: 17 * 60, end: 18 * 60, capacity: 8, price: 15, weeks: 1 });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE classes SET date = ? WHERE id = ?").run(date, made.classes[0].id);
  return made.classes[0].id;
}

/** A register mark, as the instructor makes them (lib/attendance.ts); only how many and which is read here. */
async function mark(kind: "lesson" | "class", sessionId: number, date: string, mark: string) {
  await getDb()
    .prepare(
      "INSERT INTO attendance_marks (kind, session_id, venue_id, session_date, person_key, walk_in_name, mark, marked_by_kind, marked_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, 'staff', 'Desk')"
    )
    .run(kind, sessionId, venueId, date, `w:${++n}`, `Walk-in ${n}`, mark);
}

const get = async (token: string, query = "") => {
  const res = await recordRoute(new NextRequest(`http://localhost/api/coach/${token}/record${query}`, { headers: { "x-forwarded-for": "198.51.100.7" } }), {
    params: Promise.resolve({ token }),
  });
  return { status: res.status, text: await res.text() };
};

beforeAll(async () => {
  const v = await createVenue({ name: "Record Courts", area: "Cheras", address: "1 Jalan Rekod", phone: "0355551234", openMin: 6 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  const c = await createCourt({ venueId, name: "Court A", sport: "tennis", offPeakRate: 40, peakRate: 40 });
  if (!c.ok) throw new Error("court");
  courtId = c.court.id;
  const room = await createCourt({ venueId, name: "Room B", sport: "tennis", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  roomId = room.court.id;
  const a = await saveCoach(venueId, { name: "Ana Record", sports: ["tennis"], rate: 80, hours: allWeek });
  const b = await saveCoach(venueId, { name: "Ben Record", sports: ["tennis"], rate: 60, hours: allWeek });
  if (!a.ok || !b.ok) throw new Error("coach");
  ana = a.coach;
  ben = b.coach;
  anaToken = (await setCoachLink(ana.id, venueId, true))!.link!.pageUrl.split("/coach/")[1];
  benToken = (await setCoachLink(ben.id, venueId, true))!.link!.pageUrl.split("/coach/")[1];

  ids.anaPaid = await lesson(ana, day5, 9, "Pupil Paid", true);
  ids.anaUnpaid = await lesson(ana, day5, 10, "Pupil Unpaid", false);
  ids.anaOld = await lesson(ana, addDays(today, -70), 11, "Pupil Long Ago", true);
  ids.ben = await lesson(ben, day5, 12, "Pupil Of Ben", true);
  ids.anaClass = { id: await coachedClass(ana, addDays(today, -3), "Ana's juniors"), code: "" };
  ids.benClass = { id: await coachedClass(ben, addDays(today, -3), "Ben's squad"), code: "" };
  // Ana's class: four marked, three came (one late); her paid lesson: its one student came.
  for (const m of ["present", "present", "late", "absent"]) await mark("class", ids.anaClass.id, addDays(today, -3), m);
  await mark("lesson", ids.anaPaid.id, day5, "present");
  await mark("class", ids.benClass.id, addDays(today, -3), "present");
});

describe("a coach's past 60 days", () => {
  it("their own lessons and classes, newest first, with how each register stands, and nothing older or of another coach", async () => {
    const past = await coachPastSessions(ana.id, today);
    expect(past.map((p) => `${p.kind}:${p.id}`)).toEqual([`class:${ids.anaClass.id}`, `lesson:${ids.anaUnpaid.id}`, `lesson:${ids.anaPaid.id}`]);
    expect(past[0]).toMatchObject({ name: "Ana's juniors", court: "Room B", marked: 4, came: 3, startMin: 17 * 60 });
    expect(past[1]).toMatchObject({ name: null, marked: 0, came: 0 });
    expect(past[2]).toMatchObject({ marked: 1, came: 1, startMin: 9 * 60, endMin: 10 * 60 });
    const bens = await coachPastSessions(ben.id, today);
    expect(bens.map((p) => `${p.kind}:${p.id}`).sort()).toEqual([`class:${ids.benClass.id}`, `lesson:${ids.ben.id}`].sort());
  });
});

describe("what a coach is owed", () => {
  it("is the manager's coach report's own row and lessons for them, for the month", async () => {
    const { from, to } = monthSpan(month);
    const report = (await coachPayouts(venueId, from, to)).find((p) => p.coachId === ana.id)!;
    const reportLines = await coachPayoutLines(venueId, from, to, ana.id);
    const owed = await coachOwed(ana, month);
    const { coachId: _id, coach: _name, ...reportTotals } = report;
    expect(owed.totals).toEqual(reportTotals);
    expect(owed.totals).toMatchObject({ lessons: 2, paidFees: 80, unpaidFees: 80 });
    expect(owed.lines).toEqual(reportLines.map((l) => ({ bookingId: l.bookingId, date: l.date, startMin: l.startMin, endMin: l.endMin, court: l.court, fee: l.fee, paid: l.paid, status: l.status })));
    expect(owed.lines.map((l) => l.bookingId).sort()).toEqual([ids.anaPaid.id, ids.anaUnpaid.id].sort());
    // The month asked for decides: one with nothing in it is all noughts, not another month's.
    const empty = await coachOwed(ana, "2020-01");
    expect(empty.lines).toEqual([]);
    expect(empty.totals.lessons).toBe(0);
  });

  it("reads months as YYYY-MM to the month's last day", () => {
    expect(monthSpan("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthSpan("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthSpan("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthOf("2026-13")).toBeNull();
    expect(monthOf("2026-1")).toBeNull();
    expect(monthOf("2026-11")).toBe("2026-11");
  });
});

describe("at the coach's link", () => {
  it("the route gives the coach's own figures, the same as the report's, and no student's name or number", async () => {
    const res = await get(anaToken, `?month=${month}`);
    expect(res.status).toBe(200);
    const body = JSON.parse(res.text);
    expect(body.owed).toEqual(JSON.parse(JSON.stringify(await coachOwed(ana, month))));
    expect(body.past).toEqual(JSON.parse(JSON.stringify(await coachPastSessions(ana.id, today))));
    for (const never of ["Pupil Paid", "Pupil Unpaid", "01277"]) expect(res.text).not.toContain(never);
  });

  it("another coach's link sees nothing of this coach's", async () => {
    const res = await get(benToken, `?month=${month}`);
    expect(res.status).toBe(200);
    for (const theirs of [ids.anaPaid.code, ids.anaUnpaid.code, "Ana's juniors", "Ana Record"]) expect(res.text).not.toContain(theirs);
    const body = JSON.parse(res.text);
    expect(body.owed.lines.map((l: { bookingId: number }) => l.bookingId)).toEqual([ids.ben.id]);
    // No booking code at the link: with a number, a code is a customer's own way into the booking (FAM-04).
    expect(res.text).not.toContain(ids.ben.code);
    expect(body.owed.totals).toMatchObject({ lessons: 1, paidFees: 60 });
    expect(body.past.map((p: { id: number }) => p.id)).not.toContain(ids.anaClass.id);
  });

  it("a wrong or withdrawn link is not found, and a month must be one", async () => {
    expect((await get("x".repeat(30))).status).toBe(404);
    expect((await get(anaToken, "?month=2026-13")).status).toBe(400);
    const spare = await saveCoach(venueId, { name: "Gone Coach", sports: ["tennis"], rate: 50, hours: allWeek });
    if (!spare.ok) throw new Error("coach");
    const token = (await setCoachLink(spare.coach.id, venueId, true))!.link!.pageUrl.split("/coach/")[1];
    await setCoachLink(spare.coach.id, venueId, false);
    expect((await get(token)).status).toBe(404);
  });

  it("the page shows their past sessions and what they are owed for the month asked, and nothing of another coach's", async () => {
    const html = renderToStaticMarkup(await CoachSchedulePage({ params: Promise.resolve({ token: anaToken }), searchParams: Promise.resolve({ month }) }));
    expect(html).toContain("Past 60 days");
    expect(html).toContain("Ana&#x27;s juniors · Room B");
    expect(html).toContain("Register: 3 of 4 came");
    expect(html).toContain("Register not taken");
    expect(html).toContain("What you are owed");
    expect(html).toContain("Lessons that went ahead: 2 (2 h)");
    expect(html).toContain("Your fees on them: RM160");
    expect(html).not.toContain(ids.anaPaid.code);
    expect(html).not.toContain(ids.anaUnpaid.code);
    expect(html).not.toContain(ids.ben.code);
    expect(html).not.toContain("Ben&#x27;s squad");
    expect(html).not.toContain("Pupil Long Ago");
    // Every day on the page in words, never as an ISO date (staging walk of 15 December 2026, B230).
    const text = html.replace(/<[^>]+>/g, " ");
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(text).toMatch(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} \w{3} \d{4}/);
  });

  it("says one lesson still to come in the singular, in every language (B88)", () => {
    const en = translator("en");
    expect(en.plural("coachpage.owedScheduled", 1, { amount: "RM60" })).toBe("Still to come: 1 lesson, RM60 in fees, not owed until it happens");
    expect(en.plural("coachpage.owedScheduled", 2, { amount: "RM120" })).toBe("Still to come: 2 lessons, RM120 in fees, not owed until they happen");
    for (const locale of ["ms", "zh", "ta"] as const) {
      const said = translator(locale).plural("coachpage.owedScheduled", 1, { amount: "RM60" });
      expect(said).toContain("RM60");
      expect(said).not.toContain("coachpage.");
    }
  });
});
