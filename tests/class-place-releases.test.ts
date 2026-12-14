import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { cantComeFor, giveNotice, releaseFor, type AbsenceActor } from "../src/lib/absence-notices";
import { createAdmin } from "../src/lib/admin-auth";
import { markAttendance, staffViewer, type Viewer } from "../src/lib/attendance";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { makeupOnBooking, setClassMakeups } from "../src/lib/class-makeups";
import { placeReleaseState, releasePlace, takeBackPlace } from "../src/lib/class-place-releases";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import { eraseCustomer } from "../src/lib/privacy";
import { addDays, todayISO } from "../src/lib/time";
import {
  cancelClassSession,
  classOfferHolds,
  createBooking,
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
import * as accountRoute from "../src/app/api/my/bookings/absence/route";
import * as guestRoute from "../src/app/api/bookings/absence/route";
import { withPhone, asBooker } from "./helpers/booking-phone";

/**
 * Giving up one session's class place for somebody else (lib/class-place-releases.ts; docs/features/programmes.md#giving-up-one-sessions-place;
 * the owner's brief of 12 December 2026, item 23): after the cutoff, on the default terms (no cancelling online), whoever booked a paid place
 * gives it up for that one session with nothing refunded; one place is freed and offered to the class's waiting list under the class's lock;
 * a pass entry stays used, a make-up earned for it lapses, the rest of a term stays booked; taken back only while nobody has been offered it
 * and it is still free; a guardian who did not book it, or no longer a guardian, cannot surrender it; other kinds of place are refused with why.
 */

const ZONE = "Asia/Kuala_Lumpur";
const H = (h: number) => h * 60;
const day = (k: number) => addDays(todayISO(ZONE), k);
/** A moment `hours` before 17:00 at the venue on a date (classes here start at 17:00). */
const before = (date: string, hours: number) => new Date(new Date(`${date}T17:00:00+08:00`).getTime() - hours * 3_600_000);
let n = 0;
let venueId: number;
let lateVenueId: number;
let shareVenueId: number;
let manager: Viewer;
let adminId: number;
let adminName: string;

const phone = () => `0187${String(++n).padStart(6, "0")}`;
async function account(name = "Parent") {
  const made = await registerUser({ name: `${name} ${++n}`, email: `rel${n}@rel.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
const actor = (u: { id: number; name: string }): AbsenceActor => ({ kind: "account", userId: u.id, name: u.name });
// The booker's own requests carry the booking's signed link, as My Booking sends it (S38).
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  asBooker(new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.78.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), body, cookie);

/** A weekly class from `k` days ahead at 17:00, in a room of its own. */
async function aClass(k: number, opts: { weeks?: number; capacity?: number; price?: number; venue?: number } = {}) {
  const room = await createCourt({ venueId: opts.venue ?? venueId, name: `Studio ${++n}`, sport: "gym", offPeakRate: 5, peakRate: 8, capacity: 10 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({ courtId: room.court.id, name: `Junior swim ${++n}`, instructor: "Coach Lim", date: day(k), start: H(17), end: H(18), capacity: opts.capacity ?? 8, price: opts.price ?? 20, weeks: opts.weeks ?? 1 });
  if (!made.ok) throw new Error(made.error);
  return made.classes;
}

/** Somebody enrolled in a session and paid at the counter. */
async function paidPlace(classId: number, who?: Awaited<ReturnType<typeof account>>) {
  const u = who ?? (await account("Solo"));
  const made = await enrolInClass({ classId, name: u.name, phone: u.phone, email: u.email, userId: u.id });
  if (!made.ok) throw new Error(made.error);
  expect((await setPaymentStatus(made.booking.code, true, "cash")).ok).toBe(true);
  return { u, booking: made.booking };
}

async function family() {
  const mum = await account("Mum");
  const dad = await account("Dad");
  const kid = await addManaged(mum.id, { displayName: "Siti Aminah", relationship: "parent", authority: true }, mum.name);
  if (!kid.ok) throw new Error(kid.error);
  const { code } = (await createInvite(mum, kid.person.id, "guardian")) as { code: string };
  const accepted = await acceptInvite(dad, { code, relationship: "parent", authority: true });
  if (!accepted.ok || accepted.as !== "guardian") throw new Error(JSON.stringify(accepted));
  return { mum, dad, kid: kid.person };
}

const enrolled = async (classId: number) => (await getClass(classId))!.enrolled;
const row = async (id: number) =>
  (await getDb().prepare("SELECT status, payment_status, paid_via, total_price::float AS price, late_cancelled, late_kept_percent, series_code FROM bookings WHERE id = ?").get(id)) as Record<string, unknown>;
const money = async () => {
  const db = getDb();
  return {
    wallet: await db.prepare("SELECT COUNT(*)::int AS n FROM wallet_entries").get(),
    passEntries: await db.prepare("SELECT COUNT(*)::int AS n, COALESCE(SUM(delta), 0)::int AS sum FROM pass_entries").get(),
    owed: await db.prepare("SELECT COUNT(*)::int AS n FROM counter_refunds_owed").get(),
    payments: await db.prepare("SELECT COUNT(*)::int AS n FROM online_payments WHERE refund_due > 0 OR refunded > 0").get(),
    benefits: await db.prepare("SELECT COUNT(*)::int AS n FROM place_benefits WHERE reversed_at IS NOT NULL").get(),
  };
};
const waitlistOf = async (classId: number) =>
  (await getDb().prepare("SELECT phone, status FROM waitlist WHERE class_id = ? ORDER BY id").all(classId)) as { phone: string; status: string }[];

beforeAll(async () => {
  const made = await createVenue({ name: "Release Club", area: "Bangsar", address: "1 Jalan Lepas", phone: "0322230000" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  // Free cancelling up to 12 hours before; past that the venue lets nobody cancel online (its default terms).
  await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 12 WHERE id = ?").run(venueId);
  // A cutoff far beyond any session here: every place is past it as soon as it is made (for the routes, which run on the clock).
  const late = await createVenue({ name: "Late Release Club", area: "Cheras", address: "2 Jalan Lewat", phone: "0322231111" });
  if (!late.ok) throw new Error("venue");
  lateVenueId = late.venue.id;
  await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 500 WHERE id = ?").run(lateVenueId);
  // A venue whose terms let a late cancellation keep a share: its Cancel already gives the place up, with the rest back.
  const share = await createVenue({ name: "Share Club", area: "Ampang", address: "3 Jalan Kongsi", phone: "0322232222" });
  if (!share.ok) throw new Error("venue");
  shareVenueId = share.venue.id;
  await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 12, late_cancel_keep = 50 WHERE id = ?").run(shareVenueId);
  const m = await createAdmin({ name: "Rina Manager", email: `mgr${++n}@rel.test`, password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error(m.error);
  manager = staffViewer(m.admin);
  adminId = m.admin.id;
  adminName = m.admin.name;
});

describe("giving up one session's place", () => {
  it("frees exactly one place and offers it to the waiting list, refunds nothing, and leaves the rest of the term booked", async () => {
    const sessions = await aClass(3, { weeks: 3, capacity: 2 });
    const termer = await account("Term");
    const term = await enrolInTerm({ classId: sessions[0].id, name: termer.name, phone: termer.phone, userId: termer.id });
    if (!term.ok) throw new Error(term.error);
    for (const b of term.bookings) expect((await setPaymentStatus(b.code, true, "cash")).ok).toBe(true);
    await paidPlace(sessions[0].id);
    // Full: two wait, one place each.
    expect((await joinClassWaitlist({ classId: sessions[0].id, name: "First Waiting", phone: "0189990001" })).ok).toBe(true);
    expect((await joinClassWaitlist({ classId: sessions[0].id, name: "Second Waiting", phone: "0189990002" })).ok).toBe(true);
    const was = await money();
    const late = before(sessions[0].date, 3);
    const first = term.bookings[0];

    // The card says what it does, on the terms this place was sold on, before anything is done.
    expect(await placeReleaseState(first.id, actor(termer), late)).toEqual({ status: "open", terms: { paid: 20, pass: false, term: true, makeupLost: false } });
    const done = await releasePlace(first.id, actor(termer), late);
    expect(done).toMatchObject({ ok: true, offered: true, booking: { id: first.id, status: "cancelled" } });

    // Exactly one place: the first on the list is offered it, the second still waits.
    expect(await enrolled(sessions[0].id)).toBe(1);
    expect(await classOfferHolds(sessions[0].id)).toBe(1);
    expect(await waitlistOf(sessions[0].id)).toEqual([
      { phone: "0189990001", status: "offered" },
      { phone: "0189990002", status: "waiting" },
    ]);
    // A late cancellation the venue kept all of: no money, credit, pass entry or benefit moved.
    expect(await row(first.id)).toMatchObject({ status: "cancelled", payment_status: "paid", late_cancelled: 1, late_kept_percent: 100 });
    expect(await money()).toEqual(was);
    // The term's other sessions untouched: still booked, in the same series, at the same price, paid.
    for (const b of term.bookings.slice(1)) expect(await row(b.id)).toMatchObject({ status: "confirmed", payment_status: "paid", series_code: term.seriesCode, late_cancelled: 0 });
    expect(await enrolled(sessions[1].id)).toBe(1);
    // Recorded as given up, by whom; and for staff in the activity log.
    expect((await getDb().prepare("SELECT class_id, by_user_id, taken_back_at FROM class_place_releases WHERE booking_id = ?").get(first.id)) as Record<string, unknown>).toEqual({
      class_id: sessions[0].id,
      by_user_id: termer.id,
      taken_back_at: null,
    });
    const logged = (await getDb().prepare("SELECT action, admin_name FROM staff_actions WHERE booking_code = ?").all(first.code)) as Record<string, unknown>[];
    expect(logged).toContainEqual({ action: "class.place_released", admin_name: "Customer, signed in" });

    // Offered to somebody: not taken back, and the card says why; still not once that offer has lapsed.
    expect(await takeBackPlace(first.id, actor(termer), late)).toMatchObject({ ok: false, code: "RELEASE_OFFERED" });
    expect(await placeReleaseState(first.id, actor(termer), late)).toMatchObject({ status: "released", takeBack: false, code: "RELEASE_OFFERED" });
    await getDb().prepare("UPDATE waitlist SET status = 'expired', offer_token = NULL WHERE class_id = ? AND status = 'offered'").run(sessions[0].id);
    expect(await takeBackPlace(first.id, actor(termer), late)).toMatchObject({ ok: false, code: "RELEASE_OFFERED" });
    // Can't come keeps its own meaning: a notice is for a place still held.
    expect(await cantComeFor(first.id, actor(termer), late)).toMatchObject({ ok: true, stage: "closed", release: { status: "released", takeBack: false } });
  });

  it("a place paid with a pass entry keeps the entry used; the venue calling the session off later refunds only places still booked", async () => {
    const [cls] = await aClass(3);
    const holder = await account("Pass");
    const pass = await issuePass({ venueId, sport: null, name: "10 classes", entries: 10, price: 150, holderName: holder.name, holderPhone: holder.phone, expiresOn: day(90), adminId: null });
    if (!pass.ok) throw new Error(pass.error);
    const made = await enrolInClass({ classId: cls.id, name: holder.name, phone: holder.phone, userId: holder.id });
    if (!made.ok) throw new Error(made.error);
    expect(await payBookingWithPass(made.booking.id, pass.pass.code)).toMatchObject({ ok: true });
    const late = before(cls.date, 2);
    expect(await placeReleaseState(made.booking.id, actor(holder), late)).toEqual({ status: "open", terms: { paid: 0, pass: true, term: false, makeupLost: false } });
    const was = await money();
    expect(await releasePlace(made.booking.id, actor(holder), late)).toMatchObject({ ok: true, offered: false });
    expect(await money()).toEqual(was);
    expect(await row(made.booking.id)).toMatchObject({ status: "cancelled", paid_via: "pass", late_cancelled: 1 });
    // Called off by the venue: what is still booked is refunded; the place given up is not, as the card said.
    const other = await paidPlace(cls.id);
    const off = await cancelClassSession(cls.id);
    expect(off.cancelledIds).toEqual([other.booking.id]);
    expect((await getDb().prepare("SELECT COALESCE(SUM(delta), 0)::int AS n FROM pass_entries WHERE booking_id = ?").get(made.booking.id)) as { n: number }).toEqual({ n: -1 });
    // Nothing left to give up or take back once the venue has called it off.
    expect(await placeReleaseState(made.booking.id, actor(holder), late)).toBeNull();
  });

  it("a make-up earned for the session lapses with the place, and comes back with it when taken back", async () => {
    const sessions = await aClass(3, { weeks: 2 });
    expect((await setClassMakeups(sessions[0].id, 30)).ok).toBe(true);
    const { u, booking } = await paidPlace(sessions[0].id);
    const late = before(sessions[0].date, 3);
    expect(await giveNotice(booking.id, actor(u), late)).toMatchObject({ ok: true, noticeGiven: true, makeup: { status: "available" } });
    expect(await placeReleaseState(booking.id, actor(u), late)).toMatchObject({ status: "open", terms: { makeupLost: true } });
    expect(await releasePlace(booking.id, actor(u), late)).toMatchObject({ ok: true, offered: false });
    expect(await makeupOnBooking(booking.id, [`c:${booking.id}`], late)).toBeNull();
    // Nobody waits, nobody booked it: taken back, the place, its payment and its make-up as they were.
    expect(await placeReleaseState(booking.id, actor(u), late)).toEqual({ status: "released", takeBack: true });
    expect(await takeBackPlace(booking.id, actor(u), late)).toMatchObject({ ok: true, booking: { status: "confirmed" } });
    expect(await row(booking.id)).toMatchObject({ status: "confirmed", payment_status: "paid", late_cancelled: 0, late_kept_percent: null });
    expect(await makeupOnBooking(booking.id, [`c:${booking.id}`], late)).toMatchObject({ status: "available" });
  });
});

describe("taking it back", () => {
  it("before anybody is offered it: once, the place confirmed again; after somebody books it, or enrolled again, refused", async () => {
    const [cls] = await aClass(3, { capacity: 1 });
    const { u, booking } = await paidPlace(cls.id);
    const late = before(cls.date, 3);
    expect(await releasePlace(booking.id, actor(u), late)).toMatchObject({ ok: true, offered: false });
    expect(await enrolled(cls.id)).toBe(0);
    expect(await takeBackPlace(booking.id, actor(u), late)).toMatchObject({ ok: true });
    expect(await enrolled(cls.id)).toBe(1);
    expect((await getDb().prepare("SELECT taken_back_at IS NOT NULL AS back FROM class_place_releases WHERE booking_id = ?").get(booking.id)) as { back: boolean }).toEqual({ back: true });
    expect(await takeBackPlace(booking.id, actor(u), late)).toMatchObject({ ok: false, code: "RELEASE_NOT_GIVEN_UP" });
    // Given up again, and somebody books the free place: there is nothing to come back to.
    expect(await releasePlace(booking.id, actor(u), late)).toMatchObject({ ok: true });
    await paidPlace(cls.id);
    expect(await takeBackPlace(booking.id, actor(u), late)).toMatchObject({ ok: false, code: "RELEASE_TAKEN" });
    expect(await placeReleaseState(booking.id, actor(u), late)).toMatchObject({ status: "released", takeBack: false, code: "RELEASE_TAKEN" });
    expect(await enrolled(cls.id)).toBe(1);
    // Taken back is refused once the session has begun.
    expect(await takeBackPlace(booking.id, actor(u), before(cls.date, -0.5))).toMatchObject({ ok: false, code: "ABS_STARTED" });
  });

  it("refused where the same person has enrolled in the session again since", async () => {
    const [cls] = await aClass(3, { capacity: 3 });
    const { u, booking } = await paidPlace(cls.id);
    const late = before(cls.date, 3);
    expect(await releasePlace(booking.id, actor(u), late)).toMatchObject({ ok: true });
    await paidPlace(cls.id, u);
    expect(await takeBackPlace(booking.id, actor(u), late)).toMatchObject({ ok: false, code: "ALREADY_ENROLLED" });
  });
});

describe("who may give it up", () => {
  it("whoever booked it, still the child's guardian; not a co-guardian who did not book it, a guardian since revoked, a stranger, or by code for a child", async () => {
    const [cls] = await aClass(3);
    const { mum, dad, kid } = await family();
    const made = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!made.ok) throw new Error(made.error);
    const b = made.bookings[0];
    expect((await setPaymentStatus(b.code, true, "cash")).ok).toBe(true);
    const late = before(cls.date, 3);
    // The father may tell the venue the child can't come, but not surrender a place the mother booked.
    expect(await cantComeFor(b.id, actor(dad), late)).toMatchObject({ ok: true, stage: "notice", booker: false, release: { status: "not", code: "RELEASE_NOT_BOOKER" } });
    expect(await releasePlace(b.id, actor(dad), late)).toMatchObject({ ok: false, code: "RELEASE_NOT_BOOKER" });
    const stranger = await account("Stranger");
    expect(await releasePlace(b.id, actor(stranger), late)).toMatchObject({ ok: false, code: "BOOKING_NOT_FOUND" });
    expect(await placeReleaseState(b.id, actor(stranger), late)).toBeNull();
    // By code and number a child's place is not given up: there is no guardian to check.
    expect(await releasePlace(b.id, { kind: "guest", name: mum.name }, late)).toMatchObject({ ok: false, code: "RELEASE_SIGN_IN" });
    expect(await enrolled(cls.id)).toBe(1);
    // The mother, whose guardianship is revoked, booked it still but no longer acts for the child.
    const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(kid.id, mum.id)) as { id: number };
    expect(await revokeGuardianship(g.id, { venueId, participantId: kid.id, admin: { id: adminId, name: adminName } }, "Court order")).toMatchObject({ ok: true });
    expect(await releasePlace(b.id, actor(mum), late)).toMatchObject({ ok: false, code: "RELEASE_NOT_GUARDIAN" });
    expect(await enrolled(cls.id)).toBe(1);
  });

  it("the guardian who booked it gives the child's place up", async () => {
    const [cls] = await aClass(3);
    const { mum, kid } = await family();
    const made = await enrolPeople({ classId: cls.id, name: mum.name, phone: mum.phone, userId: mum.id, people: [{ id: kid.id, name: kid.displayName }] });
    if (!made.ok) throw new Error(made.error);
    expect((await setPaymentStatus(made.bookings[0].code, true, "cash")).ok).toBe(true);
    expect(await releasePlace(made.bookings[0].id, actor(mum), before(cls.date, 3))).toMatchObject({ ok: true });
    expect(await enrolled(cls.id)).toBe(0);
  });
});

describe("places not given up this way, with the reason", () => {
  it("before the cutoff it is the cancel with its refund; after the start, nothing", async () => {
    const [cls] = await aClass(5);
    const { u, booking } = await paidPlace(cls.id);
    expect(await placeReleaseState(booking.id, actor(u), before(cls.date, 48))).toBeNull();
    expect(await releasePlace(booking.id, actor(u), before(cls.date, 48))).toMatchObject({ ok: false, code: "ABS_CANCEL_INSTEAD" });
    expect(await placeReleaseState(booking.id, actor(u), before(cls.date, -0.25))).toBeNull();
    expect(await releasePlace(booking.id, actor(u), before(cls.date, -0.25))).toMatchObject({ ok: false, code: "ABS_STARTED" });
    expect(await enrolled(cls.id)).toBe(1);
  });

  it("where the terms sold allow a late cancellation, the card's Cancel does it with what comes back", async () => {
    const [cls] = await aClass(3, { venue: shareVenueId });
    const { u, booking } = await paidPlace(cls.id);
    expect(await placeReleaseState(booking.id, actor(u), before(cls.date, 3))).toMatchObject({ status: "not", code: "RELEASE_CANCEL_LATE" });
    expect(await releasePlace(booking.id, actor(u), before(cls.date, 3))).toMatchObject({ ok: false, code: "RELEASE_CANCEL_LATE" });
  });

  it("not paid, at no price, or marked by the venue: refused, the place kept", async () => {
    const [cls] = await aClass(3);
    const late = before(cls.date, 3);
    const unpaidBy = await account("Unpaid");
    const unpaid = await enrolInClass({ classId: cls.id, name: unpaidBy.name, phone: unpaidBy.phone, userId: unpaidBy.id });
    if (!unpaid.ok) throw new Error(unpaid.error);
    expect(await placeReleaseState(unpaid.booking.id, actor(unpaidBy), late)).toMatchObject({ status: "not", code: "RELEASE_UNPAID" });
    expect(await releasePlace(unpaid.booking.id, actor(unpaidBy), late)).toMatchObject({ ok: false, code: "RELEASE_UNPAID" });

    const [free] = await aClass(3, { price: 0 });
    const freeBy = await account("Free");
    const freePlace = await enrolInClass({ classId: free.id, name: freeBy.name, phone: freeBy.phone, userId: freeBy.id });
    if (!freePlace.ok) throw new Error(freePlace.error);
    expect(await releasePlace(freePlace.booking.id, actor(freeBy), late)).toMatchObject({ ok: false, code: "RELEASE_FREE" });

    const marked = await paidPlace(cls.id);
    expect(await markAttendance(manager, { kind: "class", id: cls.id }, { key: `c:${marked.booking.id}`, mark: "present" }, late)).toMatchObject({ ok: true });
    expect(await releasePlace(marked.booking.id, actor(marked.u), late)).toMatchObject({ ok: false, code: "ABS_MARKED" });
    expect(await enrolled(cls.id)).toBe(2);
    expect(await enrolled(free.id)).toBe(1);
  });

  it("a court booking is not a class place", async () => {
    const u = await account("Court");
    const court = await createCourt({ venueId, name: `Court ${++n}`, sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!court.ok) throw new Error("court");
    const made = await createBooking({ courtId: court.court.id, date: day(4), hours: [10], name: u.name, phone: u.phone, userId: u.id });
    if (!made.ok) throw new Error(made.error);
    expect(await releasePlace(made.booking.id, actor(u))).toMatchObject({ ok: false, code: "ABS_NOT_CLASS" });
    expect(await placeReleaseState(made.booking.id, actor(u))).toBeNull();
  });
});

describe("at the same moment", () => {
  it("a place given up while somebody enrols: the waiting list is offered it first, never two people in one place", async () => {
    const [cls] = await aClass(3, { capacity: 1 });
    const { u, booking } = await paidPlace(cls.id);
    expect((await joinClassWaitlist({ classId: cls.id, name: "Waiting Wan", phone: "0189990003" })).ok).toBe(true);
    const joiner = await account("Joiner");
    const late = before(cls.date, 3);
    const [given, joined] = await Promise.all([
      releasePlace(booking.id, actor(u), late),
      enrolInClass({ classId: cls.id, name: joiner.name, phone: joiner.phone, userId: joiner.id }),
    ]);
    expect(given).toMatchObject({ ok: true, offered: true });
    expect(joined).toMatchObject({ ok: false, code: "CLASS_FULL" });
    expect((await enrolled(cls.id)) + (await classOfferHolds(cls.id))).toBe(1);
    expect(await waitlistOf(cls.id)).toEqual([{ phone: "0189990003", status: "offered" }]);
  });

  it("taking a place back while somebody enrols in it: one of them has it", async () => {
    const [cls] = await aClass(3, { capacity: 1 });
    const { u, booking } = await paidPlace(cls.id);
    const late = before(cls.date, 3);
    expect(await releasePlace(booking.id, actor(u), late)).toMatchObject({ ok: true, offered: false });
    const joiner = await account("Racer");
    const [back, joined] = await Promise.all([
      takeBackPlace(booking.id, actor(u), late),
      enrolInClass({ classId: cls.id, name: joiner.name, phone: joiner.phone, userId: joiner.id }),
    ]);
    expect([back.ok, joined.ok].filter(Boolean)).toHaveLength(1);
    if (!back.ok) expect(back.code).toBe("RELEASE_TAKEN");
    expect(await enrolled(cls.id)).toBe(1);
  });

  it("two taps giving one place up: one gives it up, the other is refused", async () => {
    const [cls] = await aClass(3, { capacity: 2 });
    const { u, booking } = await paidPlace(cls.id);
    const late = before(cls.date, 3);
    const [a, b] = await Promise.all([releasePlace(booking.id, actor(u), late), releasePlace(booking.id, actor(u), late)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(((a.ok ? b : a) as { code?: string }).code).toBe("ALREADY_CANCELLED");
    expect(await enrolled(cls.id)).toBe(0);
  });
});

describe("erasure and the routes", () => {
  it("an erased account's place given up no longer names the account", async () => {
    const [cls] = await aClass(3);
    const { u, booking } = await paidPlace(cls.id);
    expect(await releasePlace(booking.id, actor(u), before(cls.date, 3))).toMatchObject({ ok: true });
    await eraseCustomer(u.id);
    expect((await getDb().prepare("SELECT by_user_id, class_id FROM class_place_releases WHERE booking_id = ?").get(booking.id)) as Record<string, unknown>).toEqual({ by_user_id: null, class_id: cls.id });
  });

  it("by the account: give up and take back through the can't-come route; a bad value and a stranger refused", async () => {
    const [cls] = await aClass(2, { venue: lateVenueId });
    const u = await account("Route");
    const { booking } = await paidPlace(cls.id, u);
    const url = "http://localhost/api/my/bookings/absence";
    const got = await accountRoute.GET(req(`${url}?bookingId=${booking.id}`, "GET", u.cookie));
    expect(await got.json()).toMatchObject({ cantCome: { stage: "notice", release: { status: "open", terms: { paid: 20 } } } });
    expect((await accountRoute.POST(req(url, "POST", u.cookie, { bookingId: booking.id, release: "all" }))).status).toBe(400);
    const other = await account("Other");
    expect((await accountRoute.POST(req(url, "POST", other.cookie, { bookingId: booking.id, release: "give-up" }))).status).toBe(404);
    const given = await accountRoute.POST(req(url, "POST", u.cookie, { bookingId: booking.id, release: "give-up" }));
    expect(given.status).toBe(200);
    expect(await given.json()).toMatchObject({ offered: false, cantCome: { stage: "closed", release: { status: "released", takeBack: true } } });
    const back = await accountRoute.POST(req(url, "POST", u.cookie, { bookingId: booking.id, release: "take-back" }));
    expect(back.status).toBe(200);
    expect(await back.json()).toMatchObject({ cantCome: { stage: "notice", release: { status: "open" } } });
    expect(await enrolled(cls.id)).toBe(1);
  });

  it("by code and number, as My Booking does", async () => {
    const [cls] = await aClass(2, { venue: lateVenueId });
    const guestPhone = phone();
    const made = await enrolInClass({ classId: cls.id, name: "Guest Swimmer", phone: guestPhone });
    if (!made.ok) throw new Error(made.error);
    expect((await setPaymentStatus(made.booking.code, true, "cash")).ok).toBe(true);
    const { code } = made.booking;
    const got = await guestRoute.GET(withPhone(req(`http://localhost/api/bookings/absence?code=${code}`, "GET", null), guestPhone));
    expect(await got.json()).toMatchObject({ cantCome: { release: { status: "open" } } });
    const given = await guestRoute.POST(req("http://localhost/api/bookings/absence", "POST", null, { code, phone: guestPhone, release: "give-up" }));
    expect(given.status).toBe(200);
    expect(await given.json()).toMatchObject({ cantCome: { release: { status: "released", takeBack: true } } });
    expect((await getDb().prepare("SELECT by_user_id FROM class_place_releases WHERE booking_id = ?").get(made.booking.id)) as Record<string, unknown>).toEqual({ by_user_id: null });
    expect(await releaseFor(made.booking.id, { kind: "guest", name: "Guest Swimmer" }, "take-back")).toMatchObject({ ok: true, offered: false, release: { status: "open" } });
  });
});
