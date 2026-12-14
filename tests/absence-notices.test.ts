import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { cantComeFor, giveNotice, withdrawNotice, type AbsenceActor } from "../src/lib/absence-notices";
import { createAdmin, type Admin } from "../src/lib/admin-auth";
import { forgetAttendanceOfUser, markAttendance, myAttendance, registerFor, staffViewer, type Viewer } from "../src/lib/attendance";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { saveCoach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import { addDays, todayISO } from "../src/lib/time";
import { cancelUserBooking, createClassSessions, createCourt, createVenue, enrolInClass, enrolPeople, setPaymentStatus } from "../src/lib/store";
import * as accountRoute from "../src/app/api/my/bookings/absence/route";
import * as guestRoute from "../src/app/api/bookings/absence/route";
import { withPhone, asBooker } from "./helpers/booking-phone";

/**
 * "Can't come" for a class place (lib/absence-notices.ts; docs/features/programmes.md#cant-come-to-a-class): before the cutoff it is
 * the existing cancel, refund and all; after it, a notice that marks the person excused as the customer's word and moves no money;
 * a live guardian who did not book it may give one for their own child only; staff's marks win; it can be taken back until the start.
 */

const ZONE = "Asia/Kuala_Lumpur";
const H = (h: number) => h * 60;
const day = (k: number) => addDays(todayISO(ZONE), k);
/** A moment `hours` before 17:00 at the venue on a date (classes here start at 17:00). */
const before = (date: string, hours: number) => new Date(new Date(`${date}T17:00:00+08:00`).getTime() - hours * 3_600_000);
let n = 0;
let venueId: number;
let lateVenueId: number;
let manager: Viewer;
let admin: Admin;

const phone = () => `0166${String(++n).padStart(6, "0")}`;
async function account(name = "Parent") {
  const made = await registerUser({ name: `${name} ${++n}`, email: `abs${n}@abs.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
const actor = (u: { id: number; name: string }): AbsenceActor => ({ kind: "account", userId: u.id, name: u.name });
// The booker's own requests carry the booking's signed link, as My Booking sends it (S38).
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  asBooker(new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), body, cookie);

/** A class session `k` days ahead at 17:00, in a room of its own, at `venue`. */
async function aClass(k: number, venue = venueId) {
  const room = await createCourt({ venueId: venue, name: `Studio ${++n}`, sport: "gym", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({ courtId: room.court.id, name: `Junior swim ${++n}`, instructor: "Coach Lim", date: day(k), start: H(17), end: H(18), capacity: 8, price: 15, weeks: 1 });
  if (!made.ok) throw new Error(made.error);
  return made.classes[0];
}

async function family() {
  const mum = await account("Mum");
  const dad = await account("Dad");
  const kid = await addManaged(mum.id, { displayName: "Aisha Rahman", relationship: "parent", authority: true }, mum.name);
  if (!kid.ok) throw new Error(kid.error);
  const { code } = (await createInvite(mum, kid.person.id, "guardian")) as { code: string };
  const accepted = await acceptInvite(dad, { code, relationship: "parent", authority: true });
  if (!accepted.ok || accepted.as !== "guardian") throw new Error(JSON.stringify(accepted));
  return { mum, dad, kid: kid.person };
}

beforeAll(async () => {
  const made = await createVenue({ name: "Absence Club", area: "Bangsar", address: "1 Jalan Hadir", phone: "0322220000" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  // Cancelling is free up to 12 hours before; past that the venue lets nobody cancel online (its default).
  await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 12 WHERE id = ?").run(venueId);
  const late = await createVenue({ name: "Late Club", area: "Cheras", address: "2 Jalan Lewat", phone: "0322221111" });
  if (!late.ok) throw new Error("venue");
  lateVenueId = late.venue.id;
  // A cutoff far beyond any session here: every place is past it as soon as it is made.
  await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 500 WHERE id = ?").run(lateVenueId);
  const m = await createAdmin({ name: "Mei Manager", email: `mgr${++n}@abs.test`, password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error(m.error);
  admin = m.admin;
  manager = staffViewer(m.admin);
});

describe("before the cutoff, can't come is the existing cancel", () => {
  it("says cancel for the booking's own customer, refuses a notice, and the cancel refunds as it always did", async () => {
    const cls = await aClass(5);
    const mum = await account("Solo");
    const made = await enrolInClass({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id });
    if (!made.ok) throw new Error(made.error);
    const b = made.booking;
    const early = before(cls.date, 48);
    expect(await cantComeFor(b.id, actor(mum), early)).toMatchObject({ ok: true, stage: "cancel", booker: true, noticeGiven: false, cutoffHours: 12 });
    expect(await giveNotice(b.id, actor(mum), early)).toMatchObject({ ok: false, code: "ABS_CANCEL_INSTEAD" });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM attendance_marks WHERE booking_id = ?").get(b.id)) as { n: number }).toEqual({ n: 0 });
    // The way it offers is the cancel that was always there: free, the place given up (lib/store.ts customerCancel).
    const cancelled = await cancelUserBooking(mum.id, b.id);
    expect(cancelled).toMatchObject({ ok: true, booking: { status: "cancelled" } });
    expect(cancelled.ok && cancelled.kept).toBeUndefined();
    expect(await cantComeFor(b.id, actor(mum), early)).toMatchObject({ ok: true, stage: "closed" });
  });

  it("is only for a class place", async () => {
    const mum = await account("Court");
    const court = await createCourt({ venueId, name: `Court ${++n}`, sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!court.ok) throw new Error("court");
    const { createBooking } = await import("../src/lib/store");
    const made = await createBooking({ courtId: court.court.id, date: day(4), hours: [10], name: mum.name, phone: mum.phone, userId: mum.id });
    if (!made.ok) throw new Error(made.error);
    expect(await cantComeFor(made.booking.id, actor(mum))).toMatchObject({ ok: false, code: "ABS_NOT_CLASS" });
  });
});

describe("after the cutoff, a notice: excused as the customer's word, the place kept, nothing refunded", () => {
  it("marks the child excused in the register, told by the customer, and moves no money", async () => {
    const cls = await aClass(3);
    const { mum, kid } = await family();
    const made = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!made.ok) throw new Error(made.error);
    const b = made.bookings[0];
    expect((await setPaymentStatus(b.code, true, "cash")).ok).toBe(true);
    const db = getDb();
    const money = async () => ({
      booking: await db.prepare("SELECT status, payment_status, total_price, paid_via, late_cancelled, late_kept_percent, no_show FROM bookings WHERE id = ?").get(b.id),
      wallet: await db.prepare("SELECT COUNT(*)::int AS n FROM wallet_entries").get(),
      passEntries: await db.prepare("SELECT COUNT(*)::int AS n FROM pass_entries").get(),
      owed: await db.prepare("SELECT COUNT(*)::int AS n FROM counter_refunds_owed").get(),
      payments: await db.prepare("SELECT COUNT(*)::int AS n FROM online_payments WHERE refund_due > 0 OR refunded > 0").get(),
      claims: await db.prepare("SELECT COUNT(*)::int AS n FROM claims WHERE active").get(),
    });
    const was = await money();
    const late = before(cls.date, 3);
    expect(await cantComeFor(b.id, actor(mum), late)).toMatchObject({ ok: true, stage: "notice", booker: true, noticeGiven: false });
    const given = await giveNotice(b.id, actor(mum), late);
    expect(given).toMatchObject({ ok: true, stage: "notice", noticeGiven: true });
    expect(await money()).toEqual(was);
    // In the register: excused, told by the customer, the guardian's name for staff.
    const reg = await registerFor(manager, { kind: "class", id: cls.id }, late);
    if (!("lines" in reg)) throw new Error("refused");
    const line = reg.lines.find((l) => l.key === `p:${b.id}:${kid.id}`)!;
    expect(line).toMatchObject({ name: "Aisha Rahman", mark: "excused", toldByCustomer: true, markedBy: mum.name, cancelled: false });
    // The instructor's view says it was the customer's word, not who told.
    const saved = await saveCoach(venueId, { name: `Coach ${++n}`, sports: ["gym"], rate: 50, hours: [] });
    if (!saved.ok) throw new Error(saved.error);
    await db.prepare("UPDATE classes SET coach_id = ? WHERE id = ?").run(saved.coach.id, cls.id);
    const forCoach = await registerFor({ kind: "coach", coachId: saved.coach.id, name: saved.coach.name }, { kind: "class", id: cls.id }, late);
    if (!("lines" in forCoach)) throw new Error(forCoach.error);
    expect(forCoach.lines.find((l) => l.key === line.key)).toMatchObject({ toldByCustomer: true, markedBy: null });
    // A second tap changes nothing; the guardian's own attendance says it was told in advance, for that child.
    expect(await giveNotice(b.id, actor(mum), late)).toMatchObject({ ok: true, noticeGiven: true });
    expect((await myAttendance(mum.id)).find((r) => r.participantId === kid.id)).toMatchObject({ mark: "excused", told: true, forName: "Aisha Rahman" });
  });

  it("leaves the place to the venue's marks: a desk mark wins, and a notice is refused over one; taken back only while it is the customer's", async () => {
    const cls = await aClass(3);
    const mum = await account("Mark");
    const made = await enrolInClass({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id });
    if (!made.ok) throw new Error(made.error);
    const b = made.booking;
    const late = before(cls.date, 2);
    expect(await giveNotice(b.id, actor(mum), late)).toMatchObject({ ok: true, noticeGiven: true });
    expect(await withdrawNotice(b.id, actor(mum), late)).toMatchObject({ ok: true, noticeGiven: false });
    expect(await withdrawNotice(b.id, actor(mum), late)).toMatchObject({ ok: false, code: "ABS_NOT_GIVEN" });
    expect(await giveNotice(b.id, actor(mum), late)).toMatchObject({ ok: true, noticeGiven: true });
    // The manager marks them present (they came after all): the change is kept, and the notice no longer stands.
    expect(await markAttendance(manager, { kind: "class", id: cls.id }, { key: `c:${b.id}`, mark: "present" }, late)).toMatchObject({ ok: true, was: "excused" });
    expect(await cantComeFor(b.id, actor(mum), late)).toMatchObject({ ok: true, noticeGiven: false });
    expect(await giveNotice(b.id, actor(mum), late)).toMatchObject({ ok: false, code: "ABS_MARKED" });
    expect(await withdrawNotice(b.id, actor(mum), late)).toMatchObject({ ok: false, code: "ABS_NOT_GIVEN" });
  });

  it("is refused once the session has started", async () => {
    const cls = await aClass(3);
    const mum = await account("Started");
    const made = await enrolInClass({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id });
    if (!made.ok) throw new Error(made.error);
    const started = before(cls.date, -0.25);
    expect(await cantComeFor(made.booking.id, actor(mum), started)).toMatchObject({ ok: true, stage: "closed" });
    expect(await giveNotice(made.booking.id, actor(mum), started)).toMatchObject({ ok: false, code: "ABS_STARTED" });
  });
});

describe("who may tell the venue", () => {
  it("a live co-guardian who did not book it, for their own child only, at any time before the start; nobody else", async () => {
    const cls = await aClass(5);
    const { mum, dad, kid } = await family();
    const sibling = await addManaged(mum.id, { displayName: "Omar Rahman", relationship: "parent", authority: true }, mum.name);
    if (!sibling.ok) throw new Error(sibling.error);
    const made = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }, { id: sibling.person.id, name: "Omar Rahman" }] });
    if (!made.ok) throw new Error(made.error);
    const [forKid, forSibling] = made.bookings;
    const early = before(cls.date, 48);
    // Before the cutoff the father cannot cancel the mother's booking, so his can't come is the notice.
    expect(await cantComeFor(forKid.id, actor(dad), early)).toMatchObject({ ok: true, stage: "notice", booker: false });
    expect(await giveNotice(forKid.id, actor(dad), early)).toMatchObject({ ok: true, noticeGiven: true });
    const row = (await getDb().prepare("SELECT person_key, marked_by_kind, marked_by_user_id FROM attendance_marks WHERE booking_id = ?").get(forKid.id)) as Record<string, unknown>;
    expect(row).toEqual({ person_key: `p:${forKid.id}:${kid.id}`, marked_by_kind: "customer", marked_by_user_id: dad.id });
    // Not his child's place: not found, as for a stranger.
    expect(await cantComeFor(forSibling.id, actor(dad), early)).toMatchObject({ ok: false, code: "BOOKING_NOT_FOUND" });
    const stranger = await account("Stranger");
    expect(await giveNotice(forKid.id, actor(stranger), early)).toMatchObject({ ok: false, code: "BOOKING_NOT_FOUND" });
    // A revoked relationship acts for nobody.
    const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(kid.id, dad.id)) as { id: number };
    expect(await revokeGuardianship(g.id, { venueId, participantId: kid.id, admin: { id: admin.id, name: admin.name } }, "Court order")).toMatchObject({ ok: true });
    expect(await cantComeFor(forKid.id, actor(dad), early)).toMatchObject({ ok: false, code: "BOOKING_NOT_FOUND" });
    // The mother, who booked it, is still offered the cancel before the cutoff.
    expect(await cantComeFor(forKid.id, actor(mum), early)).toMatchObject({ ok: true, stage: "cancel", booker: true });
  });

  it("an erased account's notice keeps the mark and no longer names who gave it", async () => {
    const cls = await aClass(3);
    const { mum, dad, kid } = await family();
    const made = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!made.ok) throw new Error(made.error);
    expect(await giveNotice(made.bookings[0].id, actor(dad), before(cls.date, 2))).toMatchObject({ ok: true });
    await forgetAttendanceOfUser(dad.id);
    const row = (await getDb().prepare("SELECT mark, marked_by_name, marked_by_user_id FROM attendance_marks WHERE booking_id = ?").get(made.bookings[0].id)) as Record<string, unknown>;
    expect(row).toEqual({ mark: "excused", marked_by_name: "Customer", marked_by_user_id: null });
  });
});

describe("the routes", () => {
  it("by the account: GET where it stands, POST the notice and its withdrawal; signed out is refused", async () => {
    const cls = await aClass(2, lateVenueId);
    const mum = await account("Route");
    const made = await enrolInClass({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id });
    if (!made.ok) throw new Error(made.error);
    const id = made.booking.id;
    expect((await accountRoute.GET(req(`http://localhost/api/my/bookings/absence?bookingId=${id}`, "GET", null))).status).toBe(401);
    const got = await accountRoute.GET(req(`http://localhost/api/my/bookings/absence?bookingId=${id}`, "GET", mum.cookie));
    expect(await got.json()).toMatchObject({ cantCome: { stage: "notice", noticeGiven: false } });
    const given = await accountRoute.POST(req("http://localhost/api/my/bookings/absence", "POST", mum.cookie, { bookingId: id }));
    expect(given.status).toBe(200);
    expect(await given.json()).toMatchObject({ cantCome: { noticeGiven: true } });
    const back = await accountRoute.POST(req("http://localhost/api/my/bookings/absence", "POST", mum.cookie, { bookingId: id, withdraw: true }));
    expect(await back.json()).toMatchObject({ cantCome: { noticeGiven: false } });
    const other = await account("Other");
    expect((await accountRoute.POST(req("http://localhost/api/my/bookings/absence", "POST", other.cookie, { bookingId: id }))).status).toBe(404);
  });

  it("by code and number, as My Booking does", async () => {
    const cls = await aClass(2, lateVenueId);
    const guestPhone = phone();
    const made = await enrolInClass({ classId: cls.id, name: "Guest Parent", phone: guestPhone });
    if (!made.ok) throw new Error(made.error);
    const { code } = made.booking;
    expect((await guestRoute.GET(withPhone(req(`http://localhost/api/bookings/absence?code=${code}`, "GET", null), "0100000000"))).status).toBe(404);
    const given = await guestRoute.POST(req("http://localhost/api/bookings/absence", "POST", null, { code, phone: guestPhone }));
    expect(given.status).toBe(200);
    expect(await given.json()).toMatchObject({ cantCome: { stage: "notice", noticeGiven: true, booker: true } });
    const row = (await getDb().prepare("SELECT marked_by_kind, marked_by_name, marked_by_user_id FROM attendance_marks WHERE booking_id = ?").get(made.booking.id)) as Record<string, unknown>;
    expect(row).toEqual({ marked_by_kind: "customer", marked_by_name: "Guest Parent", marked_by_user_id: null });
  });
});
