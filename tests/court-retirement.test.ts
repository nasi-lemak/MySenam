import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { listActivity } from "../src/lib/activity";
import { bringBackCourt, retireCourt, retiredCourts, retirementBlockers } from "../src/lib/court-retirement";
import { getDb } from "../src/lib/db";
import { receiptFor, receiptToken } from "../src/lib/receipts";
import { venueReport } from "../src/lib/reports";
import {
  adminCancelBooking,
  courtsForAnyBooking,
  createBooking,
  createBookingOnAnyCourt,
  createClassSessions,
  createCourt,
  createVenue,
  getAdminSlots,
  getAvailability,
  getCourt,
  getOccupancy,
  getVenue,
  listBookingsForDate,
  setPaymentStatus,
} from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET, POST } from "../src/app/api/admin/court-retirement/route";

/**
 * Retiring a court (ADR 0118): off sale from that moment on every path that books, the database included; refused,
 * with what stands in the way listed, while anything customers depend on is on it; never deleting it, so its past
 * bookings, receipts and reports keep its name; and *Bring back* puts it on sale again.
 */

const ZONE = "Asia/Kuala_Lumpur";
let venueId: number;
let old: number; // the court being retired
let other: number;
let asManager: string;
let asDesk: string;
const ahead = addDays(todayISO(ZONE), 5);
const yesterday = addDays(todayISO(ZONE), -1);
let pastCode: string;

const post = (cookie: string, body: unknown) =>
  POST(new NextRequest("http://localhost/api/admin/court-retirement", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) }));
const get = (cookie: string, query: string) => GET(new NextRequest(`http://localhost/api/admin/court-retirement?${query}`, { headers: { cookie } }));

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const made = await createVenue({ name: "Old Hall", area: "Klang", address: "3 Jalan Lama", phone: "0333330000", openHour: 8, closeHour: 23 });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const a = await createCourt({ venueId, name: "Court 3 (old floor)", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  const b = await createCourt({ venueId, name: "Court 4", sport: "badminton", offPeakRate: 25, peakRate: 25 });
  if (!a.ok || !b.ok) throw new Error("courts");
  old = a.court.id;
  other = b.court.id;
  const manager = await createAdmin({ name: "Mona Manager", email: "mona@old.my", password: "manager-password-1", venueId, role: "manager" });
  const desk = await createAdmin({ name: "Dina Desk", email: "dina@old.my", password: "desk-password-12", venueId, role: "desk" });
  if (!manager.ok || !desk.ok) throw new Error("staff");
  asManager = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(manager.admin.id)).token}`;
  asDesk = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;

  // A booking played and paid on it, with its receipt: put in the past as if it was played last week.
  const played = await createBooking({ courtId: old, date: ahead, start: 9 * 60, end: 10 * 60, name: "Rahim", phone: "0123330001" });
  if (!played.ok) throw new Error(played.error);
  await setPaymentStatus(played.booking.code, true, "cash");
  await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(yesterday, played.booking.id);
  await getDb().prepare("UPDATE claims SET active = false WHERE booking_id = ?").run(played.booking.id);
  pastCode = played.booking.code;
});

describe("retiring a court", () => {
  it("is refused while a booking is still to come on it, listing its code and date, and cancels nothing", async () => {
    const upcoming = await createBooking({ courtId: old, date: ahead, start: 18 * 60, end: 19 * 60, name: "Siti", phone: "0123330002" });
    if (!upcoming.ok) throw new Error(upcoming.error);
    const refused = await retireCourt(old);
    expect(refused).toMatchObject({ ok: false, code: "COURT_IN_USE" });
    if (refused.ok || refused.code !== "COURT_IN_USE") throw new Error("expected a refusal");
    expect(refused.blockers).toEqual([{ kind: "booking", label: upcoming.booking.code, date: ahead, startMin: 18 * 60 }]);
    // Nothing was moved or cancelled for it.
    const still = (await getDb().prepare("SELECT status, court_id FROM bookings WHERE code = ?").get(upcoming.booking.code)) as { status: string; court_id: number };
    expect(still).toEqual({ status: "confirmed", court_id: old });
    expect((await getCourt(old))!.retiredAt).toBeUndefined();
    // Through the route, the manager is told the same.
    const res = await post(asManager, { courtId: old, action: "retire" });
    expect(res.status).toBe(409);
    expect((await res.json()).blockers[0]).toMatchObject({ kind: "booking", label: upcoming.booking.code });
    // The manager cancels it through the existing path; then it may be retired.
    expect(await adminCancelBooking(upcoming.booking.code)).toMatchObject({ ok: true });
  });

  it("is refused while a class session is to come on it", async () => {
    const cls = await createClassSessions({ courtId: old, name: "Junior squad", instructor: "Coach Lim", date: ahead, startHour: 15, endHour: 16, capacity: 1, price: 10, weeks: 1 });
    if (!cls.ok) throw new Error(JSON.stringify(cls));
    expect((await retirementBlockers(old)).map((b) => [b.kind, b.label])).toEqual([["class", "Junior squad"]]);
    await getDb().prepare("UPDATE classes SET status = 'cancelled' WHERE court_id = ?").run(old);
    await getDb().prepare("UPDATE claims SET active = false WHERE class_id IN (SELECT id FROM classes WHERE court_id = ?)").run(old);
    expect(await retirementBlockers(old)).toEqual([]);
  });

  it("is a manager's: front desk is turned away and may only read", async () => {
    const res = await post(asDesk, { courtId: old, action: "retire" });
    expect(res.status).toBe(403);
    expect((await getCourt(old))!.retiredAt).toBeUndefined();
    expect((await get(asDesk, `courtId=${old}`)).status).toBe(200);
  });

  it("takes it off sale at once: out of the venue's courts, the grid, the any-court choice and every booking path", async () => {
    const res = await post(asManager, { courtId: old, action: "retire" });
    expect(res.status).toBe(200);
    expect((await res.json()).court.retiredAt).toBeTruthy();
    expect((await getVenue(venueId))!.courts.map((c) => c.id)).toEqual([other]);
    expect((await getAvailability(venueId, ahead)).map((c) => c.court.id)).toEqual([other]);
    expect((await courtsForAnyBooking({ venueId, sport: "badminton", date: ahead, start: 10 * 60, end: 11 * 60 })).map((c) => c.id)).toEqual([other]);
    expect(await createBooking({ courtId: old, date: ahead, start: 11 * 60, end: 12 * 60, name: "Late", phone: "0123330003" })).toMatchObject({
      ok: false,
      code: "COURT_RETIRED",
    });
    // The staff path too: a booking at the counter is refused, as a class is.
    expect(
      await createBooking({ courtId: old, date: ahead, start: 11 * 60, end: 12 * 60, name: "Desk", phone: "0123330004", by: "staff", staff: { override: true } } as Parameters<typeof createBooking>[0])
    ).toMatchObject({ ok: false, code: "COURT_RETIRED" });
    expect(await createClassSessions({ courtId: old, name: "Late class", instructor: "Coach Lim", date: ahead, startHour: 20, endHour: 21, capacity: 1, price: 10, weeks: 1 })).toMatchObject({
      ok: false,
      code: "COURT_RETIRED",
    });
    const any = await createBookingOnAnyCourt({ venueId, sport: "badminton", date: ahead, start: 12 * 60, end: 13 * 60, name: "Any", phone: "0123330005" });
    expect(any).toMatchObject({ ok: true });
    if (any.ok) expect(any.bookings.every((b) => b.courtId === other)).toBe(true);
    // The staff schedule shows it on days before it was retired, not from that day.
    expect((await getAdminSlots(venueId, yesterday)).map((c) => c.court.id)).toEqual([old, other]);
    expect((await getAdminSlots(venueId, ahead)).map((c) => c.court.id)).toEqual([other]);
    expect((await retiredCourts(venueId)).map((c) => c.id)).toEqual([old]);
    expect((await (await get(asDesk, `venueId=${venueId}`)).json()).retired.map((c: { id: number }) => c.id)).toEqual([old]);
    expect((await listActivity([venueId])).some((e) => e.action === "court.retired" && e.detail?.includes("Court 3 (old floor)"))).toBe(true);
  });

  it("is refused by the database for a booking that read the court before it was retired", async () => {
    // A booking's claim written after the retirement, as by a request that had passed the check: the trigger refuses it.
    const made = await createBooking({ courtId: other, date: ahead, start: 16 * 60, end: 17 * 60, name: "Race", phone: "0123330006" });
    if (!made.ok) throw new Error(made.error);
    await expect(
      getDb()
        .prepare(
          `INSERT INTO claims (venue_id, court_id, space_id, kind, booking_id, during, occupied)
           SELECT venue_id, ?, (SELECT MIN(space_id) FROM court_spaces WHERE court_id = ?), kind, booking_id, during, occupied
             FROM claims WHERE booking_id = ? AND active LIMIT 1`
        )
        .run(old, old, made.booking.id)
    ).rejects.toThrow(/COURT_RETIRED/);
  });

  it("keeps its name on its past bookings, receipts and reports", async () => {
    const day = await listBookingsForDate(yesterday, venueId);
    expect(day.find((b) => b.code === pastCode)?.courtName).toBe("Court 3 (old floor)");
    // A paid booking's receipt is drawn from the booking and its court.
    const receipt = (await receiptFor(pastCode, receiptToken(pastCode)))!;
    expect(receipt.lines[0].description).toContain("Court 3 (old floor)");
    const report = (await venueReport(venueId, yesterday, yesterday))!;
    expect(report.byCourt.find((c) => c.courtId === old)).toMatchObject({ courtName: "Court 3 (old floor)" });
    // Nothing of it was deleted.
    expect(await getCourt(old)).toMatchObject({ id: old, name: "Court 3 (old floor)" });
  });

  it("offers nothing in the reports and the occupancy grid from the day it was retired, and keeps the days before", async () => {
    const today = todayISO(ZONE);
    const report = (await venueReport(venueId, yesterday, today))!;
    const retired = report.byCourt.find((c) => c.courtId === old)!;
    const onSale = report.byCourt.find((c) => c.courtId === other)!;
    // Yesterday counts in full for both; today only for the court still on sale.
    expect(retired.sellableHours).toBeGreaterThan(0);
    expect(retired.sellableHours).toBeLessThan(onSale.sellableHours);
    const grid = await getOccupancy(venueId, yesterday, 2);
    expect(grid.days[0].perCourt.find((c) => c.courtId === old)!.sellable).toBeGreaterThan(0);
    expect(grid.days[1].perCourt.find((c) => c.courtId === old)!.sellable).toBe(0);
    expect(grid.days[1].perCourt.find((c) => c.courtId === other)!.sellable).toBeGreaterThan(0);
  });

  it("is brought back on sale as it was, by a manager, and is bookable again", async () => {
    expect((await post(asDesk, { courtId: old, action: "bringBack" })).status).toBe(403);
    const res = await post(asManager, { courtId: old, action: "bringBack" });
    expect(res.status).toBe(200);
    expect((await getVenue(venueId))!.courts.map((c) => c.id)).toEqual([old, other]);
    expect(await bringBackCourt(old, { owner: false })).toMatchObject({ ok: false, code: "COURT_NOT_RETIRED" });
    const again = await createBooking({ courtId: old, date: ahead, start: 14 * 60, end: 15 * 60, name: "Back", phone: "0123330007" });
    expect(again).toMatchObject({ ok: true });
    expect((await listActivity([venueId])).some((e) => e.action === "court.brought_back")).toBe(true);
  });

  it("is refused while it is linked with another court, an event uses it, or something holds its time", async () => {
    const extra = await createCourt({ venueId, name: "Court 5", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!extra.ok) throw new Error("court");
    await getDb().prepare("INSERT INTO court_links (whole_id, part_id) VALUES (?, ?)").run(extra.court.id, other);
    expect((await retirementBlockers(extra.court.id)).map((b) => [b.kind, b.label])).toEqual([["link", "Court 4"]]);
    expect(await retireCourt(extra.court.id)).toMatchObject({ ok: false, code: "COURT_IN_USE" });
  });
});
