import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { cantComeFor, giveNotice, withdrawNotice, type AbsenceActor } from "../src/lib/absence-notices";
import { createAdmin } from "../src/lib/admin-auth";
import { markAttendance, registerFor, staffViewer, type Viewer } from "../src/lib/attendance";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { makeupOptions, makeupsForAccount, restoreMakeupTx, setClassMakeups, takeMakeup } from "../src/lib/class-makeups";
import { venueCancel } from "../src/lib/counter-refunds";
import { getDb, withTransaction } from "../src/lib/db";
import { exportCustomerData } from "../src/lib/privacy";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite } from "../src/lib/participants";
import { managerOnly } from "../src/lib/roles";
import { addDays, todayISO } from "../src/lib/time";
import { cancelClassSession, cancelUserBooking, createClassSessions, createCourt, createVenue, enrolInClass, enrolPeople, setPaymentStatus } from "../src/lib/store";
import * as accountRoute from "../src/app/api/my/makeups/route";
import * as guestRoute from "../src/app/api/bookings/makeups/route";
import { withPhone, asBooker } from "./helpers/booking-phone";

/**
 * Make-ups for an absence told in advance (lib/class-makeups.ts; docs/features/programmes.md#make-ups): offered per weekly class by a
 * manager, earned once by a notice after the cutoff and before the start, withdrawn while unused when the notice is taken back or
 * the venue marks over it, used once for one place in another session of the same class within its days, at no price and moving no
 * money, by the booking's customer or a child's live guardian only.
 */

const ZONE = "Asia/Kuala_Lumpur";
const H = (h: number) => h * 60;
const day = (k: number) => addDays(todayISO(ZONE), k);
/** A moment `hours` before 17:00 at the venue on a date (classes here start at 17:00). */
const before = (date: string, hours: number) => new Date(new Date(`${date}T17:00:00+08:00`).getTime() - hours * 3_600_000);
let n = 0;
let venueId: number;
let manager: Viewer;

const phone = () => `0177${String(++n).padStart(6, "0")}`;
async function account(name = "Parent") {
  const made = await registerUser({ name: `${name} ${++n}`, email: `mk${n}@mk.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
const actor = (u: { id: number; name: string }): AbsenceActor => ({ kind: "account", userId: u.id, name: u.name });
const holder = (u: { id: number }) => ({ kind: "account" as const, userId: u.id });
// The booker's own requests carry the booking's signed link, as My Booking sends it (S38).
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  asBooker(new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.88.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), body, cookie);

/** A weekly class from `k` days ahead at 17:00, `weeks` sessions, in a room of its own; make-ups for `days` days where given. */
async function aClass(k: number, opts: { weeks?: number; capacity?: number; days?: number | null } = {}) {
  const room = await createCourt({ venueId, name: `Pool ${++n}`, sport: "gym", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({ courtId: room.court.id, name: `Junior swim ${++n}`, instructor: "Coach Lim", date: day(k), start: H(17), end: H(18), capacity: opts.capacity ?? 8, price: 15, weeks: opts.weeks ?? 4 });
  if (!made.ok) throw new Error(made.error);
  if (opts.days !== null) {
    const set = await setClassMakeups(made.classes[0].id, opts.days ?? 14);
    if (!set.ok) throw new Error(set.error);
  }
  return made.classes;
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

/** One person enrolled in the first session, told after the cutoff: the booking and its make-up. */
async function missed(sessions: { id: number; date: string }[], who?: Awaited<ReturnType<typeof account>>) {
  const mum = who ?? (await account("Solo"));
  const made = await enrolInClass({ classId: sessions[0].id, name: mum.name, phone: mum.phone, userId: mum.id });
  if (!made.ok) throw new Error(made.error);
  const late = before(sessions[0].date, 3);
  const given = await giveNotice(made.booking.id, actor(mum), late);
  if (!given.ok) throw new Error(given.error);
  return { mum, booking: made.booking, late, makeup: given.makeup };
}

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
  const made = await createVenue({ name: "Makeup Club", area: "Bangsar", address: "1 Jalan Ganti", phone: "0322223333" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  // Cancelling is free up to 12 hours before.
  await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 12 WHERE id = ?").run(venueId);
  const m = await createAdmin({ name: "Mei Manager", email: `mgr${++n}@mk.test`, password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error(m.error);
  manager = staffViewer(m.admin);
});

describe("the class's setting", () => {
  it("is off by default, a manager's, for a weekly class's every session; a one-off and bad days are refused", async () => {
    const sessions = await aClass(3, { days: null });
    expect(sessions[0].makeupDays).toBeNull();
    expect(await setClassMakeups(sessions[0].id, 0)).toMatchObject({ ok: false, code: "MAKEUP_DAYS" });
    expect(await setClassMakeups(sessions[0].id, 400)).toMatchObject({ ok: false, code: "MAKEUP_DAYS" });
    expect(await setClassMakeups(sessions[2].id, 30)).toMatchObject({ ok: true, sessions: 4, days: 30 });
    const rows = (await getDb().prepare("SELECT makeup_days FROM classes WHERE series_code = ?").all(sessions[0].seriesCode)) as { makeup_days: number }[];
    expect(rows.map((r) => r.makeup_days)).toEqual([30, 30, 30, 30]);
    expect(await setClassMakeups(sessions[0].id, null)).toMatchObject({ ok: true, days: null });
    const [oneOff] = await aClass(3, { weeks: 1, days: null });
    expect(await setClassMakeups(oneOff.id, 30)).toMatchObject({ ok: false, code: "MAKEUP_NO_SERIES" });
    // Front desk is turned away from the route (lib/roles.ts); a manager is not.
    expect(managerOnly("POST", `/api/admin/classes/${sessions[0].id}/makeups`)).toBe(true);
  });

  it("off, a notice after the cutoff earns nothing, as before", async () => {
    const sessions = await aClass(3, { days: null });
    const { booking, late, mum } = await missed(sessions);
    expect(await cantComeFor(booking.id, actor(mum), late)).toMatchObject({ ok: true, noticeGiven: true, makeup: null });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM class_makeups WHERE booking_id = ?").get(booking.id)) as { n: number }).toEqual({ n: 0 });
  });
});

describe("earning one", () => {
  it("a notice after the cutoff earns one make-up, until the missed date plus the days, once; before the cutoff it is a cancel and earns none", async () => {
    const sessions = await aClass(3, { days: 10 });
    const { booking, late, mum, makeup } = await missed(sessions);
    expect(makeup).toMatchObject({ status: "available", missedDate: sessions[0].date, expiresOn: addDays(sessions[0].date, 10), forName: null, used: null });
    // Telling again changes nothing: one make-up per notice.
    expect(await giveNotice(booking.id, actor(mum), late)).toMatchObject({ ok: true, makeup: { id: makeup!.id } });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM class_makeups WHERE booking_id = ?").get(booking.id)) as { n: number }).toEqual({ n: 1 });
    expect(await makeupsForAccount(mum.id)).toMatchObject([{ id: makeup!.id, className: sessions[0].name, status: "available" }]);
    // In the account's own data export.
    expect((await exportCustomerData(mum.id))?.makeups).toMatchObject([{ id: makeup!.id, missedDate: sessions[0].date }]);
    // The register of the missed session says a make-up was earned, and until when.
    const reg = await registerFor(manager, { kind: "class", id: sessions[0].id }, late);
    if (!("lines" in reg)) throw new Error("refused");
    expect(reg.lines.find((l) => l.key === `c:${booking.id}`)).toMatchObject({ toldByCustomer: true, makeupEarned: { until: addDays(sessions[0].date, 10), usedOn: null } });
  });

  it("a co-guardian's notice before the cutoff earns none (only a notice past the cutoff does)", async () => {
    const sessions = await aClass(5, { days: 10 });
    const { mum, dad, kid } = await family();
    const made = await enrolPeople({ classId: sessions[0].id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!made.ok) throw new Error(made.error);
    expect(await giveNotice(made.bookings[0].id, actor(dad), before(sessions[0].date, 48))).toMatchObject({ ok: true, noticeGiven: true, makeup: null });
  });
});

describe("taking a notice back, and the venue's marks", () => {
  it("taking it back withdraws the unused make-up; given again, a new one is earned", async () => {
    const sessions = await aClass(3, { days: 10 });
    const { booking, late, mum, makeup } = await missed(sessions);
    expect(await withdrawNotice(booking.id, actor(mum), late)).toMatchObject({ ok: true, noticeGiven: false, makeup: null });
    expect(await makeupsForAccount(mum.id)).toEqual([]);
    expect(await takeMakeup(makeup!.id, sessions[1].id, holder(mum))).toMatchObject({ ok: false, code: "MAKEUP_NOT_FOUND" });
    const again = await giveNotice(booking.id, actor(mum), late);
    expect(again).toMatchObject({ ok: true, makeup: { status: "available" } });
    expect(again.ok && again.makeup!.id).not.toBe(makeup!.id);
  });

  it("once used, the notice cannot be taken back", async () => {
    const sessions = await aClass(3, { days: 10 });
    const { booking, late, mum, makeup } = await missed(sessions);
    expect(await takeMakeup(makeup!.id, sessions[1].id, holder(mum))).toMatchObject({ ok: true });
    expect(await withdrawNotice(booking.id, actor(mum), late)).toMatchObject({ ok: false, code: "ABS_MAKEUP_USED" });
    // The notice and the make-up place both stand.
    expect(await cantComeFor(booking.id, actor(mum), late)).toMatchObject({ ok: true, noticeGiven: true, makeup: { status: "used" } });
  });

  it("staff marking them present over the notice withdraws an unused make-up; marking excused keeps it", async () => {
    const sessions = await aClass(3, { days: 10 });
    const first = await missed(sessions);
    expect(await markAttendance(manager, { kind: "class", id: sessions[0].id }, { key: `c:${first.booking.id}`, mark: "excused", note: "phoned too" }, first.late)).toMatchObject({ ok: true });
    expect(await makeupsForAccount(first.mum.id)).toHaveLength(1);
    const second = await missed(sessions);
    expect(await markAttendance(manager, { kind: "class", id: sessions[0].id }, { key: `c:${second.booking.id}`, mark: "present" }, second.late)).toMatchObject({ ok: true, was: "excused" });
    expect(await makeupsForAccount(second.mum.id)).toEqual([]);
    expect(await takeMakeup(second.makeup!.id, sessions[1].id, holder(second.mum))).toMatchObject({ ok: false, code: "MAKEUP_NOT_FOUND" });
  });
});

describe("the missed place cancelled", () => {
  it("the venue calling the missed session off (everything refunded) takes the unused make-up with it", async () => {
    const sessions = await aClass(3, { days: 10 });
    const { mum, makeup } = await missed(sessions);
    expect(await cancelClassSession(sessions[0].id)).toMatchObject({ ok: true });
    expect(await makeupsForAccount(mum.id)).toEqual([]);
    expect(await takeMakeup(makeup!.id, sessions[1].id, holder(mum))).toMatchObject({ ok: false, code: "MAKEUP_NOT_FOUND" });
  });
});

describe("a make-up place cancelled", () => {
  /** A make-up used for a place in the second session: the make-up and that place. */
  async function usedOne(days = 14) {
    const sessions = await aClass(3, { days });
    const { mum, makeup } = await missed(sessions);
    const used = await takeMakeup(makeup!.id, sessions[1].id, holder(mum));
    if (!used.ok) throw new Error(used.error);
    return { sessions, mum, makeup: makeup!, place: used.booking };
  }
  const row = async (id: number) =>
    (await getDb().prepare("SELECT used_at IS NOT NULL AS used, used_booking_id, expires_on, restores FROM class_makeups WHERE id = ?").get(id)) as Record<string, unknown>;

  it("by the venue calling its session off: the make-up comes back, unused, with its expiry, and can be used again once", async () => {
    const { sessions, mum, makeup, place } = await usedOne();
    expect(await cancelClassSession(sessions[1].id)).toMatchObject({ ok: true });
    expect(await row(makeup.id)).toEqual({ used: false, used_booking_id: null, expires_on: makeup.expiresOn, restores: 1 });
    expect(await makeupsForAccount(mum.id)).toMatchObject([{ id: makeup.id, status: "available", used: null }]);
    expect((await getDb().prepare("SELECT status, total_price::float AS p FROM bookings WHERE id = ?").get(place.id)) as Record<string, unknown>).toEqual({ status: "cancelled", p: 0 });
    const again = await takeMakeup(makeup.id, sessions[2].id, holder(mum));
    expect(again).toMatchObject({ ok: true, makeup: { status: "used" } });
    expect(await takeMakeup(makeup.id, sessions[3].id, holder(mum))).toMatchObject({ ok: false, code: "MAKEUP_USED" });
  });

  it("by staff for the venue: the make-up comes back", async () => {
    const { mum, makeup, place } = await usedOne();
    expect(await venueCancel(place.code, "closure")).toMatchObject({ ok: true });
    expect(await makeupsForAccount(mum.id)).toMatchObject([{ id: makeup.id, status: "available" }]);
  });

  it("by the customer before the cutoff: the make-up comes back", async () => {
    const { mum, makeup, place } = await usedOne();
    expect(await cancelUserBooking(mum.id, place.id)).toMatchObject({ ok: true });
    expect(await row(makeup.id)).toMatchObject({ used: false, restores: 1 });
  });

  it("by the customer after the cutoff: the make-up is lost, as a late cancellation loses a paid place", async () => {
    const { mum, makeup, place } = await usedOne();
    // The place was sold on terms that make it late already and let it be cancelled late.
    await getDb()
      .prepare(`UPDATE bookings SET cancel_terms = jsonb_set(jsonb_set(cancel_terms, '{cutoffHours}', '500'), '{lateKeep}', '0') WHERE id = ?`)
      .run(place.id);
    expect(await cancelUserBooking(mum.id, place.id)).toMatchObject({ ok: true });
    expect(await row(makeup.id)).toEqual({ used: true, used_booking_id: place.id, expires_on: makeup.expiresOn, restores: 0 });
    expect(await makeupsForAccount(mum.id)).toMatchObject([{ id: makeup.id, status: "used" }]);
  });

  it("past its last day, it comes back for 7 days from the cancellation; a second restore changes nothing", async () => {
    const { makeup, place } = await usedOne(7);
    const later = new Date(new Date(`${addDays(makeup.expiresOn, 3)}T10:00:00+08:00`).getTime());
    expect(await withTransaction(() => restoreMakeupTx(place.id, later))).toBe(true);
    expect(await row(makeup.id)).toEqual({ used: false, used_booking_id: null, expires_on: addDays(makeup.expiresOn, 10), restores: 1 });
    expect(await withTransaction(() => restoreMakeupTx(place.id, later))).toBe(false);
    expect(await row(makeup.id)).toMatchObject({ expires_on: addDays(makeup.expiresOn, 10), restores: 1 });
  });

  it("cancelled twice at once: restored once", async () => {
    const { mum, makeup, place } = await usedOne();
    const [a, b] = await Promise.all([venueCancel(place.code, "closure"), cancelUserBooking(mum.id, place.id)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await row(makeup.id)).toMatchObject({ used: false, restores: 1 });
  });
});

describe("using one", () => {
  it("takes one place in another session of the same class with room, within the days, at no price and moving no money", async () => {
    const sessions = await aClass(3, { days: 7, capacity: 2 });
    const { booking, mum, makeup } = await missed(sessions);
    expect((await setPaymentStatus(booking.code, true, "cash")).ok).toBe(true);
    // The session after the window, and a full one, are not offered; nor the missed session itself.
    const filler = await account("Filler");
    for (const p of [filler, await account("Other")]) {
      const e = await enrolInClass({ classId: sessions[1].id, name: p.name, phone: p.phone, userId: p.id });
      if (!e.ok) throw new Error(e.error);
    }
    // sessions[1] is now full (2 of 2); sessions[2] is 14 days after the missed one, past its 7.
    const options = await makeupOptions(makeup!.id, holder(mum));
    expect(options).toMatchObject({ ok: true, sessions: [] });
    expect(await takeMakeup(makeup!.id, sessions[1].id, holder(mum))).toMatchObject({ ok: false, code: "CLASS_FULL" });
    expect(await takeMakeup(makeup!.id, sessions[2].id, holder(mum))).toMatchObject({ ok: false, code: "MAKEUP_OUT_OF_WINDOW" });
    expect(await takeMakeup(makeup!.id, sessions[0].id, holder(mum))).toMatchObject({ ok: false, code: "MAKEUP_OTHER_CLASS" });
    // Another class is never the same class.
    const [elsewhere] = await aClass(10, { days: 7 });
    expect(await takeMakeup(makeup!.id, elsewhere.id, holder(mum))).toMatchObject({ ok: false, code: "MAKEUP_OTHER_CLASS" });
    // A place frees up in the next session: offered, and taken.
    await getDb().prepare("UPDATE classes SET capacity = 3 WHERE id = ?").run(sessions[1].id);
    expect(await makeupOptions(makeup!.id, holder(mum))).toMatchObject({ ok: true, sessions: [{ classId: sessions[1].id, placesLeft: 1 }] });
    const was = await money();
    const used = await takeMakeup(makeup!.id, sessions[1].id, holder(mum));
    if (!used.ok) throw new Error(used.error);
    expect(used.booking).toMatchObject({ classId: sessions[1].id, totalPrice: 0, paymentStatus: "unpaid", status: "confirmed" });
    expect(used.makeup).toMatchObject({ status: "used", used: { classId: sessions[1].id, date: sessions[1].date, bookingCode: used.booking.code } });
    expect(await money()).toEqual(was);
    const row = (await getDb().prepare("SELECT total_price::float AS p, fee_amount::float AS f, paid_via FROM bookings WHERE id = ?").get(used.booking.id)) as Record<string, unknown>;
    expect(row).toEqual({ p: 0, f: 0, paid_via: null });
    // The missed booking is as it was: paid, kept, its place in the missed session still held.
    expect((await getDb().prepare("SELECT status, payment_status FROM bookings WHERE id = ?").get(booking.id)) as Record<string, unknown>).toEqual({ status: "confirmed", payment_status: "paid" });
    // Staff see the make-up place in the register of that session, and where it was used on the missed one.
    const reg = await registerFor(manager, { kind: "class", id: sessions[1].id });
    if (!("lines" in reg)) throw new Error("refused");
    expect(reg.lines.find((l) => l.key === `c:${used.booking.id}`)).toMatchObject({ makeupFor: sessions[0].date });
    const missedReg = await registerFor(manager, { kind: "class", id: sessions[0].id });
    if (!("lines" in missedReg)) throw new Error("refused");
    expect(missedReg.lines.find((l) => l.key === `c:${booking.id}`)).toMatchObject({ makeupEarned: { usedOn: sessions[1].date, status: "used" } });
    // One make-up, one place.
    expect(await takeMakeup(makeup!.id, sessions[1].id, holder(mum))).toMatchObject({ ok: false, code: "MAKEUP_USED" });
  });

  it("two uses at once: one place, the other refused", async () => {
    const sessions = await aClass(3, { days: 30 });
    const { mum, makeup } = await missed(sessions);
    const [a, b] = await Promise.all([takeMakeup(makeup!.id, sessions[1].id, holder(mum)), takeMakeup(makeup!.id, sessions[2].id, holder(mum))]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const refused = (a.ok ? b : a) as { ok: false; code?: string };
    expect(refused.code).toBe("MAKEUP_USED");
    const places = (await getDb()
      .prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE class_id IN (?, ?) AND user_id = ? AND status = 'confirmed'")
      .get(sessions[1].id, sessions[2].id, mum.id)) as { n: number };
    expect(places).toEqual({ n: 1 });
  });

  it("past its last day it cannot be used and shows as expired", async () => {
    const sessions = await aClass(3, { days: 7 });
    const { mum, makeup } = await missed(sessions);
    const after = new Date(new Date(`${addDays(sessions[0].date, 8)}T09:00:00+08:00`).getTime());
    expect(await takeMakeup(makeup!.id, sessions[2].id, holder(mum), after)).toMatchObject({ ok: false, code: "MAKEUP_EXPIRED" });
    expect(await makeupsForAccount(mum.id, after)).toMatchObject([{ id: makeup!.id, status: "expired" }]);
    expect(await makeupOptions(makeup!.id, holder(mum), after)).toMatchObject({ ok: true, makeup: { status: "expired" }, sessions: [] });
  });

  it("a guardian uses a child's make-up for the child, whoever booked it; a stranger is refused", async () => {
    const sessions = await aClass(3, { days: 14 });
    const { mum, dad, kid } = await family();
    const made = await enrolPeople({ classId: sessions[0].id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!made.ok) throw new Error(made.error);
    const b = made.bookings[0];
    const given = await giveNotice(b.id, actor(mum), before(sessions[0].date, 2));
    if (!given.ok) throw new Error(given.error);
    const makeup = given.makeup!;
    expect(makeup).toMatchObject({ forName: "Aisha Rahman", participantId: kid.id });
    // The father, a live guardian who did not book it, sees it with the child named; a stranger sees nothing.
    expect(await makeupsForAccount(dad.id)).toMatchObject([{ id: makeup.id, forName: "Aisha Rahman" }]);
    const stranger = await account("Stranger");
    expect(await makeupsForAccount(stranger.id)).toEqual([]);
    expect(await makeupOptions(makeup.id, holder(stranger))).toMatchObject({ ok: false, code: "MAKEUP_NOT_FOUND" });
    expect(await takeMakeup(makeup.id, sessions[1].id, holder(stranger))).toMatchObject({ ok: false, code: "MAKEUP_NOT_FOUND" });
    const used = await takeMakeup(makeup.id, sessions[1].id, holder(dad));
    if (!used.ok) throw new Error(used.error);
    // The place is the child's, booked by the father as himself, at no price.
    const place = (await getDb().prepare("SELECT participant_id, takes_part_as FROM booking_participants WHERE booking_id = ?").all(used.booking.id)) as Record<string, unknown>[];
    expect(place).toEqual([{ participant_id: kid.id, takes_part_as: "participant" }]);
    expect(used.booking).toMatchObject({ name: dad.name, phone: dad.phone, totalPrice: 0 });
    expect((await getDb().prepare("SELECT user_id FROM bookings WHERE id = ?").get(used.booking.id)) as Record<string, unknown>).toEqual({ user_id: dad.id });
    expect(await makeupsForAccount(mum.id)).toMatchObject([{ id: makeup.id, status: "used" }]);
  });
});

describe("the routes", () => {
  it("by the account: the list, the sessions, and using one; signed out and a stranger are refused", async () => {
    const sessions = await aClass(3, { days: 14 });
    const mum = await account("Route");
    const { makeup } = await missed(sessions, mum);
    expect((await accountRoute.GET(req("http://localhost/api/my/makeups", "GET", null))).status).toBe(401);
    const list = await accountRoute.GET(req("http://localhost/api/my/makeups", "GET", mum.cookie));
    expect(await list.json()).toMatchObject({ makeups: [{ id: makeup!.id, status: "available" }] });
    const opts = await accountRoute.GET(req(`http://localhost/api/my/makeups?id=${makeup!.id}`, "GET", mum.cookie));
    expect(await opts.json()).toMatchObject({ sessions: [{ classId: sessions[1].id }, { classId: sessions[2].id }] });
    const other = await account("Other");
    expect((await accountRoute.POST(req("http://localhost/api/my/makeups", "POST", other.cookie, { makeupId: makeup!.id, classId: sessions[1].id }))).status).toBe(404);
    const used = await accountRoute.POST(req("http://localhost/api/my/makeups", "POST", mum.cookie, { makeupId: makeup!.id, classId: sessions[1].id }));
    expect(used.status).toBe(201);
    expect(await used.json()).toMatchObject({ booking: { totalPrice: 0 }, makeup: { status: "used" } });
  });

  it("by code and number, as My Booking does", async () => {
    const sessions = await aClass(3, { days: 14 });
    const guestPhone = phone();
    const made = await enrolInClass({ classId: sessions[0].id, name: "Guest Parent", phone: guestPhone });
    if (!made.ok) throw new Error(made.error);
    const given = await giveNotice(made.booking.id, { kind: "guest", name: "Guest Parent" }, before(sessions[0].date, 2));
    expect(given).toMatchObject({ ok: true, makeup: { status: "available" } });
    const { code } = made.booking;
    expect((await guestRoute.GET(withPhone(req(`http://localhost/api/bookings/makeups?code=${code}`, "GET", null), "0100000000"))).status).toBe(404);
    const got = await guestRoute.GET(withPhone(req(`http://localhost/api/bookings/makeups?code=${code}`, "GET", null), guestPhone));
    expect(await got.json()).toMatchObject({ makeup: { status: "available" }, sessions: [{ classId: sessions[1].id }, { classId: sessions[2].id }] });
    const used = await guestRoute.POST(req("http://localhost/api/bookings/makeups", "POST", null, { code, phone: guestPhone, classId: sessions[2].id }));
    expect(used.status).toBe(201);
    expect(await used.json()).toMatchObject({ booking: { totalPrice: 0, name: "Guest Parent" }, makeup: { status: "used" } });
  });
});
