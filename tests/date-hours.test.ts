import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { createApiKey } from "../src/lib/api-keys";
import { saveCoach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { listDateHours, previewDateHours, removeDateHours, setDateHours } from "../src/lib/date-hours";
import { setHouseRules } from "../src/lib/house-rules";
import { setCourtHoursChange, setHoursChange, updatePolicyKeepingBookings } from "../src/lib/dated-changes";
import { createOutage, outagesMissingLateHours } from "../src/lib/outages";
import {
  adminCancelBooking,
  blockSlots,
  cancelClassSession,
  closeVenueDay,
  createBooking,
  createBookingSeries,
  createClassSessions,
  createCourt,
  createVenue,
  getAdminSlots,
  getAvailability,
  getCourt,
  venueCourtHours,
  getBookingById,
  getVenueClosure,
  searchAvailability,
  updateVenue,
} from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import * as bookingsRoute from "../src/app/api/bookings/route";
import * as apiBookings from "../src/app/api/v1/bookings/route";
import * as dateHoursRoute from "../src/app/api/admin/venues/[id]/date-hours/route";

/**
 * Special opening hours for one date only (the owner's brief of 12 December 2026, item 5; ADR 0104): on that date
 * every path answers by them, for the whole venue or a court; a usually closed weekday opens where they cover it; the
 * next day is back to normal; a manager sees what they do to the day before saving, and saving cancels nothing.
 */

const ZONE = "Asia/Kuala_Lumpur";
const at = (h: number) => h * 60;
let n = 0;
const phone = () => `0178${String(++n).padStart(6, "0")}`;

/** The first Thursday at least ten days ahead: every test takes its own week from it. */
function thursday(): string {
  let d = addDays(todayISO(ZONE), 10);
  while (dayOfWeek(d) !== 4) d = addDays(d, 1);
  return d;
}
const T = thursday();
const week = (k: number) => addDays(T, 7 * k);
/** The Sunday after week k's Thursday: the venue is closed on Sundays. */
const sunday = (k: number) => addDays(week(k), 3);

let venueId: number;
let otherVenue: number;
let courtA: number;
let courtB: number;
let managerCookie: string;
let deskCookie: string;
let otherCookie: string;
let writeKey: string;

const req = (url: string, method: string, cookie: string | null, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": `10.71.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const params = (id = venueId) => ({ params: Promise.resolve({ id: String(id) }) });
const book = (courtId: number, date: string, start: number, minutes = 60) => createBooking({ courtId, date, start, minutes, name: "Hana", phone: phone() });
const booked = async (courtId: number, date: string, start: number, minutes = 60) => {
  const made = await book(courtId, date, start, minutes);
  if (!made.ok) throw new Error(made.error);
  return made.booking;
};
const starts = async (courtId: number, date: string) =>
  (await getAvailability(venueId, date)).find((c) => c.court.id === courtId)!.starts.map((s) => s.minute);
const special = async (input: Parameters<typeof setDateHours>[1]) => {
  const done = await setDateHours(venueId, input);
  if (!done.ok) throw new Error(done.error);
  return done;
};

beforeAll(async () => {
  const made = await createVenue({ name: "Holiday Hall", area: "PJ", address: "x", phone: "0312348181", openMin: at(8), closeMin: at(22) });
  const other = await createVenue({ name: "Other Hall", area: "KL", address: "y", phone: "0312348282", openMin: at(8), closeMin: at(22) });
  if (!made.ok || !other.ok) throw new Error("venue");
  venueId = made.venue.id;
  otherVenue = other.venue.id;
  await getDb().prepare("UPDATE venues SET published_at = now() WHERE id = ?").run(venueId);
  expect((await setHouseRules(venueId, { aheadDays: 60 })).ok).toBe(true);
  // Closed on Sundays every week.
  expect((await updateVenue(venueId, { weekHours: ["closed", null, null, null, null, null, null] })).ok).toBe(true);
  const a = await createCourt({ venueId, name: "Court A", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  const b = await createCourt({ venueId, name: "Court B", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!a.ok || !b.ok) throw new Error("courts");
  courtA = a.court.id;
  courtB = b.court.id;
  const manager = await createAdmin({ name: "Mira Manager", email: "mira@holiday.test", password: "manager-pass-1", venueId });
  const desk = await createAdmin({ name: "Dev Desk", email: "dev@holiday.test", password: "desk-password-1", venueId, role: "desk" });
  const elsewhere = await createAdmin({ name: "Omar Other", email: "omar@holiday.test", password: "manager-pass-2", venueId: otherVenue });
  if (!manager.ok || !desk.ok || !elsewhere.ok) throw new Error("staff");
  managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(manager.admin.id)).token}`;
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
  otherCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(elsewhere.admin.id)).token}`;
  const key = await createApiKey(venueId, { name: "Their system", scope: "write" }, null);
  if (!key.ok) throw new Error("key");
  writeKey = key.key;
});

describe("special hours for the whole venue on one date", () => {
  const D = week(0);

  it("customer search, the grid, the booking route online and at the counter, staff booking and the API all answer by them", async () => {
    await special({ date: D, openMin: at(12), closeMin: at(22), reason: "Christmas" });
    // The grid offers nothing before noon that day.
    expect(Math.min(...(await starts(courtA, D)))).toBe(at(12));
    // Search: nothing at 9 AM, something at 1 PM.
    expect(await searchAvailability({ sport: "badminton", date: D, fromMin: at(9), toMin: at(9), minutes: 60, venueIds: [venueId] })).toEqual([]);
    expect((await searchAvailability({ sport: "badminton", date: D, fromMin: at(13), toMin: at(13), minutes: 60, venueIds: [venueId] })).length).toBeGreaterThan(0);
    // The booking route: online, and at the counter by the desk, refused before noon and taken after.
    const ask = (start: number) => ({ courtId: courtA, date: D, start: at(start), end: at(start + 1), name: "Ravi", phone: phone() });
    for (const cookie of [null, deskCookie]) {
      const early = await bookingsRoute.POST(req("http://localhost/api/bookings", "POST", cookie, ask(10)));
      expect(early.status).toBe(409);
      expect(((await early.json()) as { code: string }).code).toBe("HOURS_OUTSIDE_OPENING");
    }
    expect((await bookingsRoute.POST(req("http://localhost/api/bookings", "POST", null, ask(13)))).status).toBe(201);
    expect((await bookingsRoute.POST(req("http://localhost/api/bookings", "POST", deskCookie, ask(14)))).status).toBe(201);
    // The venue's own system through the API.
    const viaApi = await apiBookings.POST(req("http://localhost/api/v1/bookings", "POST", null, ask(9), { authorization: `Bearer ${writeKey}` }));
    expect(viaApi.status).toBeGreaterThanOrEqual(400);
    // Staff booking in the store: refused before noon unless a manager goes past the hours, on record.
    expect(await book(courtB, D, at(10))).toMatchObject({ ok: false, code: "HOURS_OUTSIDE_OPENING" });
    const past = await createBooking({ courtId: courtB, date: D, start: at(10), minutes: 60, name: "Mgr", phone: phone(), by: "staff", staff: { override: true } });
    expect(past.ok).toBe(true);
    if (past.ok) expect(past.booking.policyOverride).toBe(true);
  });

  it("the next day is back to its usual hours", async () => {
    expect(Math.min(...(await starts(courtA, addDays(D, 1))))).toBe(at(8));
    expect((await book(courtA, addDays(D, 1), at(9))).ok).toBe(true);
    expect((await book(courtA, addDays(D, -1), at(9))).ok).toBe(true);
  });

  it("run past midnight, the late hours on the evening's date, and are refused where they would run into the next morning", async () => {
    const E = week(1);
    await special({ date: E, openMin: at(18), closeMin: at(25) });
    // 00:00 to 01:00 belongs to E's evening.
    expect((await booked(courtA, E, at(24))).date).toBe(E);
    expect((await book(courtA, E, at(25))).ok).toBe(false);
    // A day opening at 2 AM, and the evening before it running to 3 AM: refused, naming the court.
    const F = addDays(week(1), 2);
    await special({ date: addDays(F, 1), openMin: at(2), closeMin: at(22) });
    const clash = await setDateHours(venueId, { date: F, openMin: at(10), closeMin: at(27) });
    expect(clash).toMatchObject({ ok: false, error: "Those hours run past the next day's opening on Court A. Close earlier, or open the next day later." });
    // And the other way: an evening running to 2 AM, and the next day asked to open at 1 AM.
    await special({ date: addDays(F, 2), openMin: at(18), closeMin: at(26) });
    expect(await setDateHours(venueId, { date: addDays(F, 3), openMin: at(1), closeMin: at(20) })).toMatchObject({
      ok: false,
      error: "The evening before runs past 1:00 AM on Court A. Open later, or close the evening before earlier.",
    });
  });
});

describe("special hours for some courts", () => {
  const D = week(2);

  it("change those courts alone, a court's own before the whole venue's, and the staff schedule shows the rest closed", async () => {
    await special({ date: D, openMin: at(10), closeMin: at(20) });
    await special({ date: D, openMin: at(6), closeMin: at(23), courtIds: [courtA], reason: "Private event" });
    expect((await book(courtA, D, at(6))).ok).toBe(true);
    expect((await book(courtA, D, at(22))).ok).toBe(true);
    expect(await book(courtB, D, at(9))).toMatchObject({ ok: false, code: "HOURS_OUTSIDE_OPENING" });
    expect((await book(courtB, D, at(11))).ok).toBe(true);
    // The staff schedule runs from 6 AM to 11 PM; Court B is closed outside its own 10 AM to 8 PM.
    const slots = await getAdminSlots(venueId, D);
    const a = slots.find((c) => c.court.id === courtA)!.slots;
    const b = slots.find((c) => c.court.id === courtB)!.slots;
    expect(a[0].minute).toBe(at(6));
    expect(b.find((s) => s.minute === at(7))).toMatchObject({ status: "blocked", blockReason: "Closed" });
    expect(b.find((s) => s.minute === at(15))!.status).toBe("free");
    expect(b.find((s) => s.minute === at(21))!.status).toBe("blocked");
    // Listed: the whole venue's first, then the court's, with its name.
    const listed = (await listDateHours(venueId, D, D)).map((h) => [h.court, h.openMin, h.closeMin, h.reason]);
    expect(listed).toEqual([
      [null, at(10), at(20), null],
      ["Court A", at(6), at(23), "Private event"],
    ]);
  });

  it("open a usually closed weekday for the courts they name only; the next Sunday stays closed", async () => {
    const S = sunday(2);
    expect(await getVenueClosure(venueId, S)).not.toBeNull();
    expect(await book(courtA, S, at(11))).toMatchObject({ ok: false, code: "VENUE_CLOSED" });
    await special({ date: S, openMin: at(10), closeMin: at(18), courtIds: [courtA] });
    expect(await getVenueClosure(venueId, S)).toBeNull();
    expect((await book(courtA, S, at(11))).ok).toBe(true);
    expect((await book(courtB, S, at(12))).ok).toBe(false);
    // Search finds Court A alone.
    const found = await searchAvailability({ sport: "badminton", date: S, fromMin: at(13), toMin: at(13), minutes: 60, venueIds: [venueId] });
    expect(found.map((r) => r.court.id)).toEqual([courtA]);
    // The Sunday after is closed as ever.
    expect(await getVenueClosure(venueId, addDays(S, 7))).not.toBeNull();
    expect(await book(courtA, addDays(S, 7), at(11))).toMatchObject({ ok: false, code: "VENUE_CLOSED" });
  });

  it("refuse a court of another venue", async () => {
    const elsewhere = await createCourt({ venueId: otherVenue, name: "Their court", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!elsewhere.ok) throw new Error("court");
    expect(await setDateHours(venueId, { date: week(2), openMin: at(9), closeMin: at(21), courtIds: [elsewhere.court.id] })).toMatchObject({
      ok: false,
      error: "Choose the courts these hours are for, or the whole venue.",
    });
  });
});

describe("a weekday closed for the whole venue, opened for a date", () => {
  it("opens every court that date", async () => {
    const S = sunday(3);
    await special({ date: S, openMin: at(9), closeMin: at(17), reason: "Open day" });
    expect(await getVenueClosure(venueId, S)).toBeNull();
    expect((await book(courtA, S, at(9))).ok).toBe(true);
    expect((await book(courtB, S, at(16))).ok).toBe(true);
    expect((await book(courtB, S, at(17))).ok).toBe(false);
    expect(await getVenueClosure(venueId, addDays(S, 7))).not.toBeNull();
  });
});

describe("a weekly series crossing the date", () => {
  const D = week(4);

  it("skips the week the special hours leave it outside, and says why; keeps the others", async () => {
    await special({ date: D, openMin: at(12), closeMin: at(22) });
    const court = await createCourt({ venueId, name: "Court S", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!court.ok) throw new Error("court");
    const series = await createBookingSeries({ courtId: court.court.id, date: addDays(D, -7), weeks: 3, start: at(10), minutes: 60, name: "Weekly", phone: phone(), skipConflicts: true });
    if (!series.ok) throw new Error(series.error);
    expect(series.bookings.map((b) => b.date)).toEqual([addDays(D, -7), addDays(D, 7)]);
    expect(series.skipped.map((s) => [s.date, s.reason])).toEqual([[D, "outside the opening hours"]]);
    // Without skipping, refused naming that week; nothing made.
    const refused = await createBookingSeries({ courtId: court.court.id, date: addDays(D, -7), weeks: 3, start: at(11), minutes: 60, name: "Weekly", phone: phone() });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error).toContain(D);
    // A series in the special hours keeps every week.
    const fits = await createBookingSeries({ courtId: court.court.id, date: addDays(D, -7), weeks: 3, start: at(13), minutes: 60, name: "Weekly", phone: phone() });
    expect(fits.ok && fits.bookings.length).toBe(3);
  });
});

describe("before saving: what the hours do to the day", () => {
  const D = week(5);

  it("lists the commitments outside them and whether action is needed, and saving cancels nothing", async () => {
    const court = await createCourt({ venueId, name: "Court P", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!court.ok) throw new Error("court");
    const id = court.court.id;
    const early = await booked(id, D, at(9));
    const inside = await booked(id, D, at(13));
    const lesson = await booked(id, D, at(19));
    const coach = await saveCoach(venueId, { name: "Coach Lim", sports: ["badminton"], rate: 40, hours: [] });
    if (!coach.ok) throw new Error(coach.error);
    await getDb().prepare("UPDATE bookings SET coach_id = ? WHERE id = ?").run(coach.coach.id, lesson.id);
    const cls = await createClassSessions({ courtId: id, name: "Evening drills", instructor: "Coach Lim", date: D, start: at(20), end: at(21), capacity: 1, price: 15 });
    if (!cls.ok) throw new Error(cls.error);
    expect((await blockSlots(id, D, { start: at(8), end: at(9) }, "Floor cleaning")).ok).toBe(true);

    const seen = await previewDateHours(venueId, { date: D, openMin: at(12), closeMin: at(18), courtIds: [id] });
    if (!seen.ok) throw new Error(seen.error);
    const { preview } = seen;
    expect(preview.changes).toEqual([
      { courtId: id, court: "Court P", before: { start: at(8), end: at(22) }, after: { start: at(12), end: at(18) }, newlyOpen: [], newlyShut: [{ start: at(8), end: at(12) }, { start: at(18), end: at(22) }] },
    ]);
    expect(preview.affected.map((a) => [a.kind, a.ref, a.startMin, a.action])).toEqual([
      ["booking", early.code, at(9), "move_or_cancel"],
      ["lesson", lesson.code, at(19), "move_or_cancel"],
      ["class", "Evening drills", at(20), "move_or_cancel"],
      ["block", "Floor cleaning", at(8), "none"],
    ]);
    expect(preview.actionNeeded).toBe(true);
    expect(preview.affected.map((a) => a.ref)).not.toContain(inside.code);
    // Nothing saved by a preview.
    expect(await listDateHours(venueId, D, D)).toEqual([]);

    // Saving is refused while they stand, with the same preview; nothing is cancelled or refunded.
    const refused = await setDateHours(venueId, { date: D, openMin: at(12), closeMin: at(18), courtIds: [id] });
    expect(refused).toMatchObject({ ok: false, error: "Something already booked falls outside those hours. Move or cancel it first, then save again." });
    if (!refused.ok) expect(refused.preview?.affected).toHaveLength(4);
    for (const b of [early, lesson]) expect((await getBookingById(b.id))!.status).toBe("confirmed");
    expect(await listDateHours(venueId, D, D)).toEqual([]);

    // Moved or cancelled by staff the usual way, it saves.
    for (const b of [early, lesson]) expect((await adminCancelBooking(b.code)).ok).toBe(true);
    expect((await cancelClassSession(cls.classes[0].id)).ok).toBe(true);
    const saved = await setDateHours(venueId, { date: D, openMin: at(12), closeMin: at(18), courtIds: [id] });
    expect(saved.ok).toBe(true);
    if (saved.ok) expect(saved.preview.affected.map((a) => a.kind)).toEqual(["block"]);
    expect((await getBookingById(inside.id))!.status).toBe("confirmed");
  });

  it("says the time newly open where the hours widen, with nothing to do", async () => {
    const seen = await previewDateHours(venueId, { date: addDays(D, 1), openMin: at(6), closeMin: at(23) });
    if (!seen.ok) throw new Error(seen.error);
    expect(seen.preview.actionNeeded).toBe(false);
    expect(seen.preview.changes.find((c) => c.courtId === courtA)).toMatchObject({ newlyOpen: [{ start: at(6), end: at(8) }, { start: at(22), end: at(23) }], newlyShut: [] });
  });

  it("removing them is refused while something booked under them would fall outside the usual hours", async () => {
    const S = sunday(5);
    const [made] = await special({ date: S, openMin: at(10), closeMin: at(18) }).then((d) => d.saved);
    const b = await booked(courtA, S, at(11));
    expect(await removeDateHours(venueId, [made.id])).toMatchObject({ ok: false, error: "Something already booked falls outside those hours. Move or cancel it first, then save again." });
    expect((await adminCancelBooking(b.code)).ok).toBe(true);
    expect((await removeDateHours(venueId, [made.id])).ok).toBe(true);
    expect(await getVenueClosure(venueId, S)).not.toBeNull();
  });

  it("are refused for a day gone by and for a closed day", async () => {
    expect(await setDateHours(venueId, { date: addDays(todayISO(ZONE), -1), openMin: at(9), closeMin: at(17) })).toMatchObject({
      ok: false,
      error: "Special hours are for today or a later date.",
    });
    const shut = addDays(D, 2);
    expect((await closeVenueDay(venueId, shut, "Refit")).ok).toBe(true);
    expect(await setDateHours(venueId, { date: shut, openMin: at(9), closeMin: at(17) })).toMatchObject({
      ok: false,
      error: "The venue is closed that day. Open it again first, or choose another date.",
    });
  });

  it("keep their own hours when the usual hours change, and their bookings are not in the way", async () => {
    const S = addDays(D, 3);
    await special({ date: S, openMin: at(7), closeMin: at(22) });
    await booked(courtB, S, at(7));
    // Narrowing the usual hours from today leaves S as it is: its 7 AM booking is not in the way.
    expect((await updateVenue(venueId, { openMin: at(8), closeMin: at(21) })).ok).toBe(true);
    expect(Math.min(...(await starts(courtA, S)))).toBe(at(7));
    expect((await updateVenue(venueId, { openMin: at(8), closeMin: at(22) })).ok).toBe(true);
  });
});

describe("the route: managers set them, the desk reads them", () => {
  const D = week(6);
  const url = `http://localhost/api/admin/venues/`;

  it("previews and saves for a manager, logged; the desk and another venue's manager are turned away", async () => {
    const body = { date: D, openMin: at(11), closeMin: at(19), reason: "Hari Raya" };
    const desk = await dateHoursRoute.POST(req(`${url}${venueId}/date-hours`, "POST", deskCookie, body), params());
    expect(desk.status).toBe(403);
    expect(((await desk.json()) as { code: string }).code).toBe("MANAGER_ONLY");
    const deskPreview = await dateHoursRoute.POST(req(`${url}${venueId}/date-hours`, "POST", deskCookie, { ...body, preview: true }), params());
    expect(deskPreview.status).toBe(403);
    const other = await dateHoursRoute.POST(req(`${url}${venueId}/date-hours`, "POST", otherCookie, body), params());
    expect(other.status).toBe(403);

    const preview = await dateHoursRoute.POST(req(`${url}${venueId}/date-hours`, "POST", managerCookie, { ...body, preview: true }), params());
    expect(preview.status).toBe(200);
    expect(((await preview.json()) as { preview: { actionNeeded: boolean } }).preview.actionNeeded).toBe(false);
    expect(await listDateHours(venueId, D, D)).toEqual([]);

    const saved = await dateHoursRoute.POST(req(`${url}${venueId}/date-hours`, "POST", managerCookie, body), params());
    expect(saved.status).toBe(201);
    const { saved: rows } = (await saved.json()) as { saved: { id: number }[] };
    const log = await listActivity([venueId]);
    expect(log.find((e) => e.action === "hours.date_set")?.detail).toBe(`${D}, the whole venue: 11:00 AM–7:00 PM (Hari Raya)`);

    // The desk reads them.
    const read = await dateHoursRoute.GET(req(`${url}${venueId}/date-hours`, "GET", deskCookie), params());
    expect(read.status).toBe(200);
    expect(((await read.json()) as { dateHours: { date: string }[] }).dateHours.map((h) => h.date)).toContain(D);

    // A booking inside them, then hours that would leave it outside: 409 with the preview.
    await booked(courtA, D, at(11));
    const stranded = await dateHoursRoute.POST(req(`${url}${venueId}/date-hours`, "POST", managerCookie, { ...body, openMin: at(12) }), params());
    expect(stranded.status).toBe(409);
    expect(((await stranded.json()) as { preview: { actionNeeded: boolean } }).preview.actionNeeded).toBe(true);

    // Removing: the desk may not; a manager may, logged.
    expect((await dateHoursRoute.DELETE(req(`${url}${venueId}/date-hours?ids=${rows[0].id}`, "DELETE", deskCookie), params())).status).toBe(403);
    const removed = await dateHoursRoute.DELETE(req(`${url}${venueId}/date-hours?ids=${rows[0].id}`, "DELETE", managerCookie), params());
    expect(removed.status).toBe(200);
    expect((await listActivity([venueId])).some((e) => e.action === "hours.date_removed")).toBe(true);
    expect((await dateHoursRoute.DELETE(req(`${url}${venueId}/date-hours?ids=${rows[0].id}`, "DELETE", managerCookie), params())).status).toBe(404);
  });
});


describe("hours edits must preserve special-date boundaries and outages (B159, B160)", () => {
  async function isolated() {
    const made = await createVenue({ name: "Hours Safety Hall", area: "PJ", address: "x", phone: "0312348181", openMin: at(8), closeMin: at(22) });
    if (!made.ok) throw new Error("venue");
    const c = await createCourt({ venueId: made.venue.id, name: "Safety Court", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error("court");
    return { venue: made.venue.id, court: c.court };
  }

  it("refuses dated court hours and ordinary policy edits that overlap a court's special opening, even with no bookings", async () => {
    const { venue, court } = await isolated();
    const D = week(0);
    expect(await setDateHours(venue, { date: D, openMin: at(1), closeMin: at(22), courtIds: [court.id] })).toMatchObject({ ok: true });
    const own = Array.from({ length: 7 }, () => ({ open: at(8), close: at(26) }));
    const change = await setCourtHoursChange((await getCourt(court.id))!, { from: addDays(D, -1), weekHours: own });
    expect(change).toMatchObject({ ok: false, error: expect.stringContaining("runs past") });
    const policy = await updatePolicyKeepingBookings({ court: court.id }, { weekHours: own }, [venue]);
    expect(policy).toMatchObject({ ok: false, error: expect.stringContaining("runs past") });
    const eve = (await venueCourtHours(venue, addDays(D, -1))).find((h) => h.court.id === court.id)!;
    expect(eve.closeMin).toBe(at(22));
    const safe = await setCourtHoursChange((await getCourt(court.id))!, { from: addDays(D, -1), weekHours: own.map(() => ({ open: at(8), close: at(24) })) });
    expect(safe.ok).toBe(true);
  });

  it("gives late hours opened on an outage's last day to the outage, by special, dated or usual hours, so none is sold (B160)", async () => {
    const { venue, court } = await isolated();
    const other = await createCourt({ venueId: venue, name: "Open Court", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!other.ok) throw new Error("court");
    // Within the booking window, so a refusal below is the outage's.
    const D = addDays(todayISO(ZONE), 2);
    const manager = await createAdmin({ name: "Hours Manager", email: `hours-${venue}@holiday.test`, password: "manager-pass-1", venueId: venue });
    if (!manager.ok) throw new Error("staff");
    expect(await createOutage({ courtId: court.id, startsOn: D, endsOn: D, adminId: manager.admin.id })).toMatchObject({ ok: true });
    // Special hours past midnight on the outage's last day: saved, and the court out stays out for every minute of them.
    expect(await setDateHours(venue, { date: D, openMin: at(8), closeMin: at(25) })).toMatchObject({ ok: true });
    expect(await outagesMissingLateHours([venue])).toEqual([]);
    expect((await venueCourtHours(venue, D)).find((h) => h.court.id === court.id)!.closeMin).toBe(at(25));
    expect((await book(court.id, D, at(24))).ok).toBe(false);
    expect((await book(other.court.id, D, at(24))).ok).toBe(true);
    // Later still, on the same date: the hour opened now is the outage's too.
    expect(await setDateHours(venue, { date: D, openMin: at(8), closeMin: at(26) })).toMatchObject({ ok: true });
    expect(await outagesMissingLateHours([venue])).toEqual([]);
    expect((await book(court.id, D, at(25))).ok).toBe(false);
    expect((await book(other.court.id, D, at(25))).ok).toBe(true);
    // Hours from a date and the usual hours, on an outage's last day with no special hours of its own.
    const E = addDays(D, 2);
    expect(await createOutage({ courtId: court.id, startsOn: E, endsOn: E, adminId: manager.admin.id })).toMatchObject({ ok: true });
    expect(await setHoursChange(venue, { from: addDays(E, -1), openMin: at(8), closeMin: at(25) })).toMatchObject({ ok: true });
    expect(await outagesMissingLateHours([venue])).toEqual([]);
    expect(await updateVenue(venue, { closeMin: at(25) })).toMatchObject({ ok: true });
    expect(await outagesMissingLateHours([venue])).toEqual([]);
    expect((await book(court.id, E, at(24))).ok).toBe(false);
    expect((await book(other.court.id, E, at(24))).ok).toBe(true);
    // The day after the outage is the court's again, late hours and all.
    const after = await book(court.id, addDays(E, 1), at(24));
    expect(after, JSON.stringify(after)).toMatchObject({ ok: true });
  });

  it("checks a venue's details saved without its hours against nothing of the hours (B159, B160)", async () => {
    const { venue } = await isolated();
    expect(await updateVenue(venue, { name: "Hours Safety Hall Renamed" })).toMatchObject({ ok: true, venue: { name: "Hours Safety Hall Renamed" } });
  });
});
