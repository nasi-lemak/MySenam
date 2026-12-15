import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { cantComeFor, giveNotice, type AbsenceActor } from "../src/lib/absence-notices";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { movePlace, placeMoveOptions, placeMoveState, placesMovedInto, setClassPlaceMoves } from "../src/lib/class-place-moves";
import { getDb } from "../src/lib/db";
import { eraseCustomer } from "../src/lib/privacy";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite } from "../src/lib/participants";
import { managerOnly } from "../src/lib/roles";
import { addDays, todayISO } from "../src/lib/time";
import {
  cancelUserBooking,
  createClassSessions,
  createCourt,
  createVenue,
  enrolInClass,
  enrolInTerm,
  enrolPeople,
  getClass,
  issuePass,
  joinClassWaitlist,
  payBookingWithPass,
  setPaymentStatus,
} from "../src/lib/store";
import * as accountRoute from "../src/app/api/my/bookings/move-place/route";
import * as guestRoute from "../src/app/api/bookings/move-place/route";
import { withPhone, asBooker } from "./helpers/booking-phone";

/**
 * A customer moving their own class place to another session of the same class, from can't come (lib/class-place-moves.ts;
 * docs/features/programmes.md#moving-your-own-place-to-another-session; the team's decision of 22 November 2026): a manager's setting
 * per weekly class, off by default; before the cutoff only; at the same price only; not a pass entry's place, a term's or one moved
 * already; by the booking's customer or a child's live guardian; under both classes' locks; the freed place to the waiting list; no
 * money moved.
 */

const H = (h: number) => h * 60;
const day = (k: number) => addDays(todayISO("Asia/Kuala_Lumpur"), k);
/** A moment `hours` before 17:00 at the venue on a date (classes here start at 17:00). */
const before = (date: string, hours: number) => new Date(new Date(`${date}T17:00:00+08:00`).getTime() - hours * 3_600_000);
let n = 0;
let venueId: number;

const phone = () => `0178${String(++n).padStart(6, "0")}`;
async function account(name = "Parent") {
  const made = await registerUser({ name: `${name} ${++n}`, email: `pm${n}@pm.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
const holder = (u: { id: number }) => ({ kind: "account" as const, userId: u.id });
const actor = (u: { id: number; name: string }): AbsenceActor => ({ kind: "account", userId: u.id, name: u.name });
// The booker's own requests carry the booking's signed link, as My Booking sends it (S38).
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  asBooker(new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), body, cookie);

/** A weekly class from `k` days ahead at 17:00, `weeks` sessions, in a room of its own, letting customers move their place unless `moves: false`. */
async function aClass(k: number, opts: { weeks?: number; capacity?: number; moves?: boolean; price?: number } = {}) {
  const room = await createCourt({ venueId, name: `Studio ${++n}`, sport: "gym", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({ courtId: room.court.id, name: `Junior gym ${++n}`, instructor: "Coach Tan", date: day(k), start: H(17), end: H(18), capacity: opts.capacity ?? 8, price: opts.price ?? 20, weeks: opts.weeks ?? 4 });
  if (!made.ok) throw new Error(made.error);
  if (opts.moves !== false) {
    const set = await setClassPlaceMoves(made.classes[0].id, true);
    if (!set.ok) throw new Error(set.error);
  }
  return made.classes;
}

async function enrol(classId: number, who?: Awaited<ReturnType<typeof account>>) {
  const u = who ?? (await account("Solo"));
  const made = await enrolInClass({ classId, name: u.name, phone: u.phone, email: u.email, userId: u.id });
  if (!made.ok) throw new Error(made.error);
  return { u, booking: made.booking };
}

async function family() {
  const mum = await account("Mum");
  const dad = await account("Dad");
  const kid = await addManaged(mum.id, { displayName: "Nurul Hana", relationship: "parent", authority: true }, mum.name);
  if (!kid.ok) throw new Error(kid.error);
  const { code } = (await createInvite(mum, kid.person.id, "guardian")) as { code: string };
  const accepted = await acceptInvite(dad, { code, relationship: "parent", authority: true });
  if (!accepted.ok || accepted.as !== "guardian") throw new Error(JSON.stringify(accepted));
  return { mum, dad, kid: kid.person };
}

const enrolled = async (classId: number) => (await getClass(classId))!.enrolled;
const money = async () => {
  const db = getDb();
  return {
    wallet: await db.prepare("SELECT COUNT(*)::int AS n FROM wallet_entries").get(),
    passEntries: await db.prepare("SELECT COUNT(*)::int AS n FROM pass_entries").get(),
    owed: await db.prepare("SELECT COUNT(*)::int AS n FROM counter_refunds_owed").get(),
    payments: await db.prepare("SELECT COUNT(*)::int AS n FROM online_payments").get(),
    paid: await db.prepare("SELECT COALESCE(SUM(total_price), 0)::float AS n FROM bookings WHERE payment_status = 'paid'").get(),
  };
};

beforeAll(async () => {
  const made = await createVenue({ name: "Move Club", area: "Cheras", address: "2 Jalan Pindah", phone: "0322224444" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  // Cancelling is free up to 12 hours before; the venue is live, so its customers are told.
  await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 12, published_at = datetime('now') WHERE id = ?").run(venueId);
});

describe("the class's setting", () => {
  it("is off by default, a manager's, for every session of a weekly class; a one-off and a value that is not on or off are refused", async () => {
    const sessions = await aClass(3, { moves: false });
    expect(sessions[0].customerMoves).toBe(false);
    const { u, booking } = await enrol(sessions[0].id);
    expect(await movePlace(booking.id, sessions[1].id, holder(u))).toMatchObject({ ok: false, code: "PMV_OFF" });
    // Off, the card offers nothing of it: can't come is the cancel, as before.
    expect(await cantComeFor(booking.id, actor(u))).toMatchObject({ ok: true, stage: "cancel", move: null });
    expect(await setClassPlaceMoves(sessions[0].id, "yes")).toMatchObject({ ok: false, code: "PMV_SETTING" });
    expect(await setClassPlaceMoves(sessions[2].id, true)).toMatchObject({ ok: true, sessions: 4, on: true });
    const rows = (await getDb().prepare("SELECT customer_moves FROM classes WHERE series_code = ?").all(sessions[0].seriesCode)) as { customer_moves: boolean }[];
    expect(rows.map((r) => r.customer_moves)).toEqual([true, true, true, true]);
    expect(await cantComeFor(booking.id, actor(u))).toMatchObject({ ok: true, stage: "cancel", move: { open: true } });
    expect(await setClassPlaceMoves(sessions[0].id, false)).toMatchObject({ ok: true, on: false });
    const [oneOff] = await aClass(3, { weeks: 1, moves: false });
    expect(await setClassPlaceMoves(oneOff.id, true)).toMatchObject({ ok: false, code: "PMV_NO_SERIES" });
    expect(managerOnly("POST", `/api/admin/classes/${sessions[0].id}/place-moves`)).toBe(true);
  });
});

describe("moving a place", () => {
  it("moves the one place to another session with room before the cutoff: the places counted move, the booking, its price and payment stay, no money moves", async () => {
    const sessions = await aClass(3, { capacity: 4 });
    const { u, booking } = await enrol(sessions[0].id);
    expect((await setPaymentStatus(booking.code, true, "cash")).ok).toBe(true);
    const options = await placeMoveOptions(booking.id, holder(u));
    expect(options).toMatchObject({ ok: true, sessions: [{ classId: sessions[1].id, placesLeft: 4 }, { classId: sessions[2].id }, { classId: sessions[3].id }] });
    const was = await money();
    const moved = await movePlace(booking.id, sessions[1].id, holder(u));
    if (!moved.ok) throw new Error(moved.error);
    expect(moved.booking).toMatchObject({ id: booking.id, code: booking.code, classId: sessions[1].id, date: sessions[1].date, startMin: H(17), totalPrice: 20, paymentStatus: "paid", status: "confirmed" });
    expect(await enrolled(sessions[0].id)).toBe(0);
    expect(await enrolled(sessions[1].id)).toBe(1);
    expect(await money()).toEqual(was);
    const row = (await getDb().prepare("SELECT court_id, starts_at FROM bookings WHERE id = ?").get(booking.id)) as { court_id: number; starts_at: string };
    expect(row.court_id).toBe(sessions[1].courtId);
    expect(new Date(row.starts_at).toISOString()).toBe(new Date(`${sessions[1].date}T17:00:00+08:00`).toISOString());
    // Recorded once, and the roster of the new session shows where it came from.
    expect((await getDb().prepare("SELECT from_class_id, to_class_id, by_kind, by_user_id FROM class_place_moves WHERE booking_id = ?").get(booking.id)) as Record<string, unknown>).toEqual({
      from_class_id: sessions[0].id, to_class_id: sessions[1].id, by_kind: "customer", by_user_id: u.id,
    });
    expect(await placesMovedInto(sessions[1].id)).toEqual(new Map([[booking.id, sessions[0].date]]));
  });

  it("once per place: a second move is refused, and the card says why", async () => {
    const sessions = await aClass(3);
    const { u, booking } = await enrol(sessions[0].id);
    expect(await movePlace(booking.id, sessions[1].id, holder(u))).toMatchObject({ ok: true });
    expect(await movePlace(booking.id, sessions[2].id, holder(u))).toMatchObject({ ok: false, code: "PMV_ONCE" });
    expect(await placeMoveOptions(booking.id, holder(u))).toMatchObject({ ok: false, code: "PMV_ONCE" });
    expect(await cantComeFor(booking.id, actor(u))).toMatchObject({ ok: true, stage: "cancel", move: { open: false, code: "PMV_ONCE" } });
  });

  it("a full session, or one whose last place is offered to its waiting list, is not offered and is refused", async () => {
    const sessions = await aClass(3, { capacity: 1 });
    const { u, booking } = await enrol(sessions[0].id);
    await enrol(sessions[1].id);
    expect(await movePlace(booking.id, sessions[1].id, holder(u))).toMatchObject({ ok: false, code: "CLASS_FULL" });
    // The third session's one place is held by a live offer to its waiting list: it filled, somebody waited, the place came free.
    const third = await enrol(sessions[2].id);
    expect((await joinClassWaitlist({ classId: sessions[2].id, name: "Offered Ong", phone: "0179999001" })).ok).toBe(true);
    expect(await cancelUserBooking(third.u.id, third.booking.id)).toMatchObject({ ok: true });
    expect((await getDb().prepare("SELECT status FROM waitlist WHERE class_id = ?").get(sessions[2].id)) as Record<string, unknown>).toEqual({ status: "offered" });
    expect(await movePlace(booking.id, sessions[2].id, holder(u))).toMatchObject({ ok: false, code: "CLASS_FULL" });
    expect(await placeMoveOptions(booking.id, holder(u))).toMatchObject({ ok: true, sessions: [{ classId: sessions[3].id }] });
    expect(await enrolled(sessions[0].id)).toBe(1);
  });

  it("a session at a different price is not offered and is refused; another class, the same session and one begun are refused", async () => {
    const sessions = await aClass(3);
    await getDb().prepare("UPDATE classes SET price = 25 WHERE id = ?").run(sessions[1].id);
    const { u, booking } = await enrol(sessions[0].id);
    expect(await movePlace(booking.id, sessions[1].id, holder(u))).toMatchObject({ ok: false, code: "PMV_PRICE" });
    const options = await placeMoveOptions(booking.id, holder(u));
    expect(options.ok && options.sessions.map((s) => s.classId)).toEqual([sessions[2].id, sessions[3].id]);
    expect(await movePlace(booking.id, sessions[0].id, holder(u))).toMatchObject({ ok: false, code: "PMV_OTHER_CLASS" });
    const [elsewhere] = await aClass(10);
    expect(await movePlace(booking.id, elsewhere.id, holder(u))).toMatchObject({ ok: false, code: "PMV_OTHER_CLASS" });
    await getDb().prepare("UPDATE classes SET status = 'cancelled' WHERE id = ?").run(sessions[2].id);
    expect(await movePlace(booking.id, sessions[2].id, holder(u))).toMatchObject({ ok: false, code: "CLASS_CANCELLED" });
  });

  it("a place paid with a pass entry, or part of a term's enrolment, is not moved this way, and the card says why", async () => {
    const sessions = await aClass(3);
    const passHolder = await account("Pass");
    const pass = await issuePass({ venueId, sport: null, name: "10 classes", entries: 10, price: 150, holderName: passHolder.name, holderPhone: passHolder.phone, expiresOn: day(90), adminId: null });
    if (!pass.ok) throw new Error(pass.error);
    const { booking: byPass } = await enrol(sessions[0].id, passHolder);
    expect(await payBookingWithPass(byPass.id, pass.pass.code)).toMatchObject({ ok: true });
    expect(await movePlace(byPass.id, sessions[1].id, holder(passHolder))).toMatchObject({ ok: false, code: "PMV_PASS" });
    expect(await placeMoveState(byPass.id, holder(passHolder))).toMatchObject({ open: false, code: "PMV_PASS" });

    const termer = await account("Term");
    const term = await enrolInTerm({ classId: sessions[0].id, name: termer.name, phone: termer.phone, userId: termer.id });
    if (!term.ok) throw new Error(term.error);
    expect(await movePlace(term.bookings[0].id, sessions[1].id, holder(termer))).toMatchObject({ ok: false, code: "PMV_TERM" });
    expect(await cantComeFor(term.bookings[0].id, actor(termer))).toMatchObject({ ok: true, move: { open: false, code: "PMV_TERM" } });
    expect(await enrolled(sessions[1].id)).toBe(1);
  });

  it("after the cutoff it is refused and not offered: can't come is the notice, as before", async () => {
    const sessions = await aClass(3);
    const { u, booking } = await enrol(sessions[0].id);
    const late = before(sessions[0].date, 3);
    expect(await movePlace(booking.id, sessions[1].id, holder(u), late)).toMatchObject({ ok: false, code: "PMV_CUTOFF" });
    expect(await cantComeFor(booking.id, actor(u), late)).toMatchObject({ ok: true, stage: "notice", move: null });
    // A notice given then leaves the place where it is.
    expect(await giveNotice(booking.id, actor(u), late)).toMatchObject({ ok: true, noticeGiven: true });
    expect(await enrolled(sessions[0].id)).toBe(1);
  });

  it("a child's live guardian who did not book it may move the child's place; a stranger may not see or move it", async () => {
    const sessions = await aClass(5);
    const { mum, dad, kid } = await family();
    const made = await enrolPeople({ classId: sessions[0].id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!made.ok) throw new Error(made.error);
    const b = made.bookings[0];
    const stranger = await account("Stranger");
    expect(await placeMoveOptions(b.id, holder(stranger))).toMatchObject({ ok: false, code: "BOOKING_NOT_FOUND" });
    expect(await movePlace(b.id, sessions[1].id, holder(stranger))).toMatchObject({ ok: false, code: "BOOKING_NOT_FOUND" });
    // The father sees it offered on the card as a notice (he cannot cancel it), with moving it too.
    expect(await cantComeFor(b.id, actor(dad))).toMatchObject({ ok: true, stage: "notice", booker: false, move: { open: true } });
    const moved = await movePlace(b.id, sessions[1].id, holder(dad));
    expect(moved).toMatchObject({ ok: true, booking: { id: b.id, classId: sessions[1].id, name: mum.name } });
    const place = (await getDb().prepare("SELECT participant_id FROM booking_participants WHERE booking_id = ?").all(b.id)) as Record<string, unknown>[];
    expect(place).toEqual([{ participant_id: kid.id }]);
    expect((await getDb().prepare("SELECT by_kind, by_user_id FROM class_place_moves WHERE booking_id = ?").get(b.id)) as Record<string, unknown>).toEqual({ by_kind: "guardian", by_user_id: dad.id });
    // The child already in a session is not moved into it twice.
    const again = await enrolPeople({ classId: sessions[2].id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!again.ok) throw new Error(again.error);
    const other = await enrolPeople({ classId: sessions[3].id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!other.ok) throw new Error(other.error);
    expect(await movePlace(other.bookings[0].id, sessions[2].id, holder(mum))).toMatchObject({ ok: false, code: "ALREADY_ENROLLED" });
  });

  it("the freed place goes to the first session's waiting list, as a cancellation's would", async () => {
    const sessions = await aClass(3, { capacity: 1 });
    const { u, booking } = await enrol(sessions[0].id);
    expect((await joinClassWaitlist({ classId: sessions[0].id, name: "Waiting Wei", phone: "0179999002" })).ok).toBe(true);
    expect(await movePlace(booking.id, sessions[1].id, holder(u))).toMatchObject({ ok: true });
    const entry = (await getDb().prepare("SELECT status FROM waitlist WHERE class_id = ? AND phone = '0179999002'").get(sessions[0].id)) as { status: string };
    expect(entry.status).toBe("offered");
  });

  it("an erased account's move keeps the place and no longer names the account", async () => {
    const sessions = await aClass(3);
    const { u, booking } = await enrol(sessions[0].id);
    expect(await movePlace(booking.id, sessions[1].id, holder(u))).toMatchObject({ ok: true });
    await eraseCustomer(u.id);
    expect((await getDb().prepare("SELECT by_user_id, to_class_id FROM class_place_moves WHERE booking_id = ?").get(booking.id)) as Record<string, unknown>).toEqual({ by_user_id: null, to_class_id: sessions[1].id });
  });
});

describe("at the same moment", () => {
  it("two moves of one place: one moves it, the other is refused", async () => {
    const sessions = await aClass(3);
    const { u, booking } = await enrol(sessions[0].id);
    const [a, b] = await Promise.all([movePlace(booking.id, sessions[1].id, holder(u)), movePlace(booking.id, sessions[2].id, holder(u))]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(((a.ok ? b : a) as { code?: string }).code).toBe("PMV_ONCE");
    expect((await enrolled(sessions[1].id)) + (await enrolled(sessions[2].id))).toBe(1);
    expect(await enrolled(sessions[0].id)).toBe(0);
  });

  it("two places moved into one last place, crossing between the sessions: one lands, the other is refused, nothing is lost", async () => {
    const sessions = await aClass(3, { capacity: 2 });
    const first = await enrol(sessions[0].id);
    const second = await enrol(sessions[2].id);
    await enrol(sessions[1].id);
    // sessions[1] has one place left; one place moves in from either side, locking the classes in opposite orders were it not for id order.
    const [a, b] = await Promise.all([movePlace(first.booking.id, sessions[1].id, holder(first.u)), movePlace(second.booking.id, sessions[1].id, holder(second.u))]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(((a.ok ? b : a) as { code?: string }).code).toBe("CLASS_FULL");
    expect(await enrolled(sessions[1].id)).toBe(2);
    expect((await enrolled(sessions[0].id)) + (await enrolled(sessions[2].id))).toBe(1);
  });
});

describe("the routes", () => {
  it("by the account: the sessions and the move, with the customer emailed through the outbox; signed out and a stranger refused", async () => {
    const sessions = await aClass(3);
    // The venue asked to hear of customers' changes, whenever they are for.
    await getDb().prepare("UPDATE venues SET alert_email = 'desk@move.test', alert_changes = true, alert_change_hours = NULL WHERE id = ?").run(venueId);
    const u = await account("Route");
    const { booking } = await enrol(sessions[0].id, u);
    expect((await accountRoute.GET(req(`http://localhost/api/my/bookings/move-place?bookingId=${booking.id}`, "GET", null))).status).toBe(401);
    const got = await accountRoute.GET(req(`http://localhost/api/my/bookings/move-place?bookingId=${booking.id}`, "GET", u.cookie));
    expect(await got.json()).toMatchObject({ sessions: [{ classId: sessions[1].id }, { classId: sessions[2].id }, { classId: sessions[3].id }] });
    const other = await account("Other");
    expect((await accountRoute.POST(req("http://localhost/api/my/bookings/move-place", "POST", other.cookie, { bookingId: booking.id, classId: sessions[1].id }))).status).toBe(404);
    const moved = await accountRoute.POST(req("http://localhost/api/my/bookings/move-place", "POST", u.cookie, { bookingId: booking.id, classId: sessions[2].id }));
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ booking: { id: booking.id, classId: sessions[2].id, date: sessions[2].date }, session: { id: sessions[2].id } });
    const told = (await getDb().prepare("SELECT kind, channel, recipient FROM messages WHERE booking_id = ? AND kind = 'booking_rescheduled'").all(booking.id)) as Record<string, unknown>[];
    expect(told).toEqual([{ kind: "booking_rescheduled", channel: "email", recipient: u.email }]);
    const venueTold = (await getDb().prepare("SELECT channel, recipient FROM messages WHERE booking_id = ? AND kind = 'venue_booking_change'").all(booking.id)) as Record<string, unknown>[];
    expect(venueTold).toEqual([{ channel: "email", recipient: "desk@move.test" }]);
    await getDb().prepare("UPDATE venues SET alert_email = NULL, alert_changes = false WHERE id = ?").run(venueId);
    expect((await accountRoute.POST(req("http://localhost/api/my/bookings/move-place", "POST", u.cookie, { bookingId: booking.id, classId: sessions[3].id }))).status).toBe(409);
  });

  it("by code and number, as My Booking does", async () => {
    const sessions = await aClass(3);
    const guestPhone = phone();
    const made = await enrolInClass({ classId: sessions[0].id, name: "Guest Parent", phone: guestPhone });
    if (!made.ok) throw new Error(made.error);
    const { code } = made.booking;
    expect((await guestRoute.GET(withPhone(req(`http://localhost/api/bookings/move-place?code=${code}`, "GET", null), "0100000000"))).status).toBe(404);
    const got = await guestRoute.GET(withPhone(req(`http://localhost/api/bookings/move-place?code=${code}`, "GET", null), guestPhone));
    expect(await got.json()).toMatchObject({ sessions: [{ classId: sessions[1].id }, { classId: sessions[2].id }, { classId: sessions[3].id }] });
    const moved = await guestRoute.POST(req("http://localhost/api/bookings/move-place", "POST", null, { code, phone: guestPhone, classId: sessions[3].id }));
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ booking: { code, classId: sessions[3].id } });
    expect(await enrolled(sessions[0].id)).toBe(0);
  });
});
