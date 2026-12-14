import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { usedInMonth } from "../src/lib/class-allowances";
import { movePlace, setClassPlaceMoves } from "../src/lib/class-place-moves";
import { getDb } from "../src/lib/db";
import { bookingSale } from "../src/lib/documents";
import { placeShares } from "../src/lib/entitlements";
import { addManaged } from "../src/lib/managed-people";
import { addMonths, createPlan, planById, setPlanBenefits } from "../src/lib/membership-plans";
import { suspendMembership } from "../src/lib/membership-suspensions";
import { addDays, todayISO } from "../src/lib/time";
import {
  adminCancelBooking,
  applyPromo,
  cancelBooking,
  cancelClassSession,
  createClassSessions,
  getClass,
  createCourt,
  createVenue,
  enrolInClass,
  enrolInTerm,
  enrolPeople,
  issuePass,
  membershipById,
  payBookingWithPass,
  sellMembership,
} from "../src/lib/store";
import type { ClassesIncluded } from "../src/lib/types";
import * as includedRoute from "../src/app/api/classes/included/route";
import * as enrolRoute from "../src/app/api/classes/enrol/route";
import * as promoRoute from "../src/app/api/classes/promo/route";

/**
 * Classes included in a membership (lib/class-allowances.ts; docs/features/pricing.md#classes-included-in-a-membership; the
 * team's decisions of 22 November 2026): a plan's setting, none by default; a place a live, unsuspended membership includes
 * costs nothing, kept as a `membership` place benefit for the class's price; N a month counted by the session's month per
 * membership per person, the next one paying; cancelling before the cutoff gives it back, late does not; activities;
 * a family's covered child; receipts and refunds; moving a place within the allowance; not with a pass or a code.
 */

const ZONE = "Asia/Kuala_Lumpur";
const H = (h: number) => h * 60;
const today = () => todayISO(ZONE);
/** The first of the month `k` months after this one. */
const monthStart = (k: number) => addMonths(`${today().slice(0, 7)}-01`, k);
let n = 0;
let venueId: number;
const phone = () => `0179${String(++n).padStart(6, "0")}`;

async function adult(name = "Member") {
  const made = await registerUser({ name: `${name} ${++n}`, email: `mci${n}@mci.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
type Adult = Awaited<ReturnType<typeof adult>>;

async function plan(classesIncluded: Partial<ClassesIncluded> & { kind: ClassesIncluded["kind"] }) {
  // A venue offers up to six: the earlier ones retired (their memberships run on, with what they were sold with).
  await getDb().prepare("UPDATE membership_plans SET retired_at = datetime('now') WHERE venue_id = ? AND retired_at IS NULL").run(venueId);
  const made = await createPlan(venueId, { name: `Gym plan ${++n}`, months: 12, price: 300, classesIncluded });
  if (!made.ok) throw new Error(made.error);
  return made.plan;
}

async function member(who: { name: string; phone: string; id?: number }, planId: number, opts: { from?: string; until?: string; covers?: number[] } = {}) {
  const made = await sellMembership({
    venueId,
    holderName: who.name,
    holderPhone: who.phone,
    ...(who.id ? { userId: who.id } : {}),
    startsOn: opts.from ?? today(),
    expiresOn: opts.until ?? addDays(today(), 200),
    price: 300,
    tierId: planId,
    ...(opts.covers ? { covers: opts.covers } : {}),
  });
  if (!made.ok) throw new Error(made.error);
  return made.membership;
}

/** Sessions of a class at 17:00 on each date, one-off or weekly, in a room of its own. */
async function classOn(date: string, opts: { weeks?: number; price?: number; sport?: string } = {}) {
  const room = await createCourt({ venueId, name: `Studio ${++n}`, sport: opts.sport ?? "gym", offPeakRate: 5, peakRate: 8, capacity: 12 });
  if (!room.ok) throw new Error("room");
  const made = await createClassSessions({ courtId: room.court.id, name: `Class ${++n}`, instructor: "Coach Lim", date, start: H(17), end: H(18), capacity: 10, price: opts.price ?? 20, weeks: opts.weeks ?? 1 });
  if (!made.ok) throw new Error(made.error);
  return made.classes;
}

async function enrol(classId: number, who: Adult) {
  const made = await enrolInClass({ classId, name: who.name, phone: who.phone, email: who.email, userId: who.id });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

const benefit = async (bookingId: number) =>
  (await getDb().prepare("SELECT membership_id, participant_id, amount::float AS amount, reversed_at, reversed_why FROM place_benefits WHERE booking_id = ? AND kind = 'membership'").get(bookingId)) as
    | { membership_id: number; participant_id: number | null; amount: number; reversed_at: unknown; reversed_why: string | null }
    | undefined;
const price = async (bookingId: number) => Number(((await getDb().prepare("SELECT total_price::float AS p FROM bookings WHERE id = ?").get(bookingId)) as { p: number }).p);

const req = (url: string, cookie: string | null, body: unknown) =>
  new NextRequest(url, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.88.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

beforeAll(async () => {
  const made = await createVenue({ name: "Fit Club", area: "Bangsar", address: "1 Jalan Kelas", phone: "0322225555" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 12, published_at = datetime('now') WHERE id = ?").run(venueId);
});

describe("the plan's setting", () => {
  it("is none by default; unlimited or 1–60 a month, of known activities; a change is a new version; a term keeps what it was sold with", async () => {
    const none = await createPlan(venueId, { name: "Court plan", months: 12, price: 100 });
    expect(none.ok && none.plan.classesIncluded).toEqual({ kind: "none", perMonth: null, activities: null });
    expect(await createPlan(venueId, { name: "Too many", months: 1, price: 10, classesIncluded: { kind: "monthly", perMonth: 61 } })).toMatchObject({ ok: false });
    expect(await createPlan(venueId, { name: "No number", months: 1, price: 10, classesIncluded: { kind: "monthly" } })).toMatchObject({ ok: false });
    expect(await createPlan(venueId, { name: "Odd sport", months: 1, price: 10, classesIncluded: { kind: "unlimited", activities: ["underwater-chess"] } })).toMatchObject({ ok: false });
    const p = await plan({ kind: "monthly", perMonth: 8, activities: ["yoga", "gym", "yoga"] });
    expect(p.classesIncluded).toEqual({ kind: "monthly", perMonth: 8, activities: ["gym", "yoga"] });
    const u = await adult();
    const m = await member(u, p.id);
    expect(m.benefits?.classesIncluded).toEqual({ kind: "monthly", perMonth: 8, activities: ["gym", "yoga"] });
    const edited = await setPlanBenefits(venueId, p.id, { ratePercent: null, aheadDays: null, classesIncluded: { kind: "unlimited" } });
    expect(edited.ok && edited.plan.classesIncluded.kind).toBe("unlimited");
    expect(edited.ok && edited.plan.version).toBe(p.version + 1);
    // Left out, it stays as it is; the same again is no new version.
    const again = await setPlanBenefits(venueId, p.id, { ratePercent: null, aheadDays: null });
    expect(again.ok && again.plan).toMatchObject({ classesIncluded: { kind: "unlimited" }, version: p.version + 1 });
    // The term already sold keeps eight a month (ADR 0071).
    expect((await membershipById(m.id))!.benefits?.classesIncluded).toMatchObject({ kind: "monthly", perMonth: 8 });
    // Retired plans aside, a plan read back says the same.
    expect((await planById(p.id))!.classesIncluded.kind).toBe("unlimited");
  });
});

describe("a place the membership includes", () => {
  it("costs nothing, kept as a membership benefit for the class's price: receipt, shares and the month's count say so; a non-member pays", async () => {
    const p = await plan({ kind: "unlimited" });
    const u = await adult();
    await member(u, p.id);
    const [session] = await classOn(addDays(today(), 5));
    const b = await enrol(session.id, u);
    expect(b.totalPrice).toBe(0);
    expect(await price(b.id)).toBe(0);
    expect(await benefit(b.id)).toMatchObject({ participant_id: null, amount: 20, reversed_at: null });
    // The receipt's lines: the class at its price, the member's price taking it off, nothing to pay.
    const sale = (await bookingSale(b.id))!;
    expect(sale.lines[0].amount).toBe(20);
    expect(sale.lines.find((l) => l.description === "Member price")?.amount).toBe(-20);
    expect(sale.total).toBe(0);
    expect((await placeShares(b.id)).lines[0]).toMatchObject({ gross: 20, member: 20, net: 0 });
    // Somebody with no membership pays the class's price, as before.
    const other = await adult("Guest");
    const paid = await enrol(session.id, other);
    expect(paid.totalPrice).toBe(20);
    expect(await benefit(paid.id)).toBeUndefined();
  });

  it("N a month: the month of the session's date counts, per person; the next one pays; the month after starts again", async () => {
    const p = await plan({ kind: "monthly", perMonth: 2 });
    const u = await adult();
    const m = await member(u, p.id);
    const start = monthStart(2);
    // Three sessions in one month, then the last day of it and the first of the next.
    const a = await classOn(addDays(start, 2));
    const b = await classOn(addDays(start, 9));
    const c = await classOn(addDays(start, 16));
    const last = await classOn(addDays(monthStart(3), -1));
    const first = await classOn(monthStart(3));
    expect((await enrol(a[0].id, u)).totalPrice).toBe(0);
    expect((await enrol(b[0].id, u)).totalPrice).toBe(0);
    expect(await usedInMonth(m.id, null, start.slice(0, 7))).toBe(2);
    // The third in the month pays, and holds no benefit.
    const third = await enrol(c[0].id, u);
    expect(third.totalPrice).toBe(20);
    expect(await benefit(third.id)).toBeUndefined();
    expect((await enrol(last[0].id, u)).totalPrice).toBe(20);
    // The first of the next month is that month's.
    expect((await enrol(first[0].id, u)).totalPrice).toBe(0);
    expect(await usedInMonth(m.id, null, monthStart(3).slice(0, 7))).toBe(1);
  });

  it("cancelled before the cutoff gives the month's place back; a late cancellation or a place kept (a no-show) uses it; the venue calling it off gives it back", async () => {
    const p = await plan({ kind: "monthly", perMonth: 1 });
    const u = await adult();
    const m = await member(u, p.id);
    const start = monthStart(2);
    const [s1] = await classOn(addDays(start, 3));
    const [s2] = await classOn(addDays(start, 10));
    const b1 = await enrol(s1.id, u);
    expect(b1.totalPrice).toBe(0);
    expect((await cancelBooking(b1.code, u.phone)).ok).toBe(true);
    expect(await benefit(b1.id)).toMatchObject({ reversed_why: "cancelled" });
    expect(await usedInMonth(m.id, null, start.slice(0, 7))).toBe(0);
    // Back for another session that month.
    const b2 = await enrol(s2.id, u);
    expect(b2.totalPrice).toBe(0);
    // The venue calls that session off: the place comes back again.
    expect((await cancelClassSession(s2.id)).ok).toBe(true);
    expect(await usedInMonth(m.id, null, start.slice(0, 7))).toBe(0);
    // Staff cancelling it (not as a late cancellation) give it back too.
    const [s3] = await classOn(addDays(start, 12));
    const b3 = await enrol(s3.id, u);
    expect(b3.totalPrice).toBe(0);
    expect((await adminCancelBooking(b3.code)).ok).toBe(true);
    expect(await usedInMonth(m.id, null, start.slice(0, 7))).toBe(0);

    // A late cancellation: the venue's terms when booked say late, and allow it for a share.
    await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 2000, late_cancel_keep = 50 WHERE id = ?").run(venueId);
    try {
      const [s4] = await classOn(addDays(start, 14));
      const b4 = await enrol(s4.id, u);
      expect(b4.totalPrice).toBe(0);
      const late = await cancelBooking(b4.code, u.phone);
      expect(late.ok).toBe(true);
      expect(await benefit(b4.id)).toMatchObject({ reversed_at: null });
      // Used: the month's one place is gone.
      expect(await usedInMonth(m.id, null, start.slice(0, 7))).toBe(1);
      const [s5] = await classOn(addDays(start, 17));
      expect((await enrol(s5.id, u)).totalPrice).toBe(20);
    } finally {
      await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 12, late_cancel_keep = NULL WHERE id = ?").run(venueId);
    }
  });

  it("a membership suspended on the session's date, ended before it or not yet begun includes nothing: the place pays", async () => {
    const p = await plan({ kind: "unlimited" });
    const u = await adult();
    const m = await member(u, p.id);
    const [later] = await classOn(addDays(today(), 20));
    expect((await suspendMembership({ id: null, name: "Manager" }, m.id, { from: addDays(today(), 19), until: addDays(today(), 21), reason: "Away" })).ok).toBe(true);
    const b = await enrol(later.id, u);
    expect(b.totalPrice).toBe(20);
    expect(await benefit(b.id)).toBeUndefined();
    // Outside the suspension, it is included.
    const [soon] = await classOn(addDays(today(), 4));
    expect((await enrol(soon.id, u)).totalPrice).toBe(0);

    const ending = await adult();
    await member(ending, p.id, { until: addDays(today(), 10) });
    const [after] = await classOn(addDays(today(), 12));
    expect((await enrol(after.id, ending)).totalPrice).toBe(20);
  });

  it("only the activities the plan names, where it names any", async () => {
    const p = await plan({ kind: "unlimited", activities: ["yoga"] });
    const u = await adult();
    await member(u, p.id);
    const [gym] = await classOn(addDays(today(), 6), { sport: "gym" });
    const [yoga] = await classOn(addDays(today(), 6), { sport: "yoga" });
    expect((await enrol(gym.id, u)).totalPrice).toBe(20);
    expect((await enrol(yoga.id, u)).totalPrice).toBe(0);
  });

  it("a child a family membership names takes an included place; another child it does not name pays, on the same enrolment", async () => {
    const p = await plan({ kind: "monthly", perMonth: 4 });
    const mum = await adult("Mum");
    const kid = await addManaged(mum.id, { displayName: "Aina Sofea", relationship: "parent", authority: true }, mum.name);
    const sib = await addManaged(mum.id, { displayName: "Adam Haris", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok || !sib.ok) throw new Error("child");
    const m = await member(mum, p.id, { covers: [kid.person.id] });
    const [session] = await classOn(addDays(today(), 7));
    const made = await enrolPeople({
      classId: session.id,
      name: mum.name,
      phone: mum.phone,
      userId: mum.id,
      people: [null, { id: kid.person.id, name: "Aina Sofea" }, { id: sib.person.id, name: "Adam Haris" }],
    });
    if (!made.ok) throw new Error(made.error);
    const [own, aina, adam] = made.bookings;
    expect(own.totalPrice).toBe(0);
    expect(aina.totalPrice).toBe(0);
    expect(adam.totalPrice).toBe(20);
    expect(await benefit(aina.id)).toMatchObject({ participant_id: kid.person.id, membership_id: m.id });
    // Counted per person: the holder's and the child's month apart.
    const month = session.date.slice(0, 7);
    expect(await usedInMonth(m.id, null, month)).toBe(1);
    expect(await usedInMonth(m.id, kid.person.id, month)).toBe(1);
    // The paying child's place is refunded as before when cancelled; the included ones move no money.
    expect((await cancelBooking(adam.code, mum.phone)).ok).toBe(true);
    expect((await cancelBooking(aina.code, mum.phone)).ok).toBe(true);
    expect(await usedInMonth(m.id, kid.person.id, month)).toBe(0);
  });

  it("is not combined with a pass or a promo code, nor given to a term or two places at once past the month's allowance", async () => {
    const p = await plan({ kind: "monthly", perMonth: 1 });
    const u = await adult();
    await member(u, p.id);
    const start = monthStart(2);
    const [a] = await classOn(addDays(start, 4));
    const b = await enrol(a.id, u);
    const pass = await issuePass({ venueId, name: "Ten classes", holderName: u.name, holderPhone: u.phone, entries: 5, price: 50, expiresOn: addDays(today(), 200), adminId: null });
    if (!pass.ok) throw new Error(pass.error);
    expect(await payBookingWithPass(b.id, pass.pass.code)).toMatchObject({ ok: false, code: "MCI_INCLUDED" });
    expect(await applyPromo(b.id, "ANYCODE")).toMatchObject({ ok: false, code: "MCI_INCLUDED" });

    // A term is at the term's price, session by session as sold.
    const term = await classOn(addDays(monthStart(3), 2), { weeks: 3 });
    const joined = await enrolInTerm({ classId: term[0].id, name: u.name, phone: u.phone, userId: u.id });
    expect(joined.ok && joined.bookings.every((x) => x.totalPrice === 20)).toBe(true);

    // Two enrolments at once for the month's last place: one is included, the other pays.
    const two = await adult();
    await member(two, p.id);
    const [x] = await classOn(addDays(monthStart(4), 3));
    const [y] = await classOn(addDays(monthStart(4), 5));
    const both = await Promise.all([enrol(x.id, two), enrol(y.id, two)]);
    expect(both.map((z) => z.totalPrice).sort()).toEqual([0, 20]);
  });

  it("at the counter, staff enrolling a member's number include it as for a member's price", async () => {
    const p = await plan({ kind: "unlimited" });
    const number = phone();
    await member({ name: "Walk In", phone: number }, p.id);
    const [session] = await classOn(addDays(today(), 8));
    const made = await enrolPeople({ classId: session.id, name: "Walk In", phone: number, people: [null], madeOn: "staff" });
    expect(made.ok && made.bookings[0].totalPrice).toBe(0);
    // Online, a number the account has not proved gives nothing.
    const stranger = await adult("Stranger");
    const [other] = await classOn(addDays(today(), 8));
    const online = await enrolInClass({ classId: other.id, name: stranger.name, phone: number, userId: stranger.id });
    expect(online.ok && online.booking.totalPrice).toBe(20);
  });
});

describe("moving a place a membership included", () => {
  it("moves where the same membership includes the new session with its month's place left; otherwise PMV_BENEFIT", async () => {
    const p = await plan({ kind: "monthly", perMonth: 1 });
    const u = await adult();
    await member(u, p.id);
    // A weekly class from the 20th: two sessions in one month, two in the next.
    const sessions = await classOn(addDays(monthStart(2), 19), { weeks: 4 });
    expect((await setClassPlaceMoves(sessions[0].id, true)).ok).toBe(true);
    const nextMonth = sessions.filter((s) => s.date.slice(0, 7) !== sessions[0].date.slice(0, 7));
    const sameMonth = sessions.filter((s) => s.id !== sessions[0].id && s.date.slice(0, 7) === sessions[0].date.slice(0, 7));
    expect(nextMonth.length).toBeGreaterThan(0);
    const b = await enrol(sessions[0].id, u);
    expect(b.totalPrice).toBe(0);
    // The next month's place taken already by another session there: no move there.
    const elsewhere = await classOn(nextMonth[0].date, { sport: "gym" });
    expect((await enrol(elsewhere[0].id, u)).totalPrice).toBe(0);
    expect(await movePlace(b.id, nextMonth[0].id, { kind: "account", userId: u.id })).toMatchObject({ ok: false, code: "PMV_BENEFIT" });
    // Within its own month, the place itself not counted, it moves, its benefit with it.
    if (sameMonth.length > 0) {
      const moved = await movePlace(b.id, sameMonth[0].id, { kind: "account", userId: u.id });
      expect(moved).toMatchObject({ ok: true });
      expect(await benefit(b.id)).toMatchObject({ reversed_at: null, amount: 20 });
      expect(await price(b.id)).toBe(0);
    }
  });

  it("an unlimited membership's place moves to another session it includes; not past the membership's end", async () => {
    const p = await plan({ kind: "unlimited" });
    const u = await adult();
    const sessions = await classOn(addDays(today(), 3), { weeks: 3 });
    await member(u, p.id, { until: sessions[1].date });
    expect((await setClassPlaceMoves(sessions[0].id, true)).ok).toBe(true);
    const b = await enrol(sessions[0].id, u);
    expect(b.totalPrice).toBe(0);
    expect(await movePlace(b.id, sessions[2].id, { kind: "account", userId: u.id })).toMatchObject({ ok: false, code: "PMV_BENEFIT" });
    expect(await movePlace(b.id, sessions[1].id, { kind: "account", userId: u.id })).toMatchObject({ ok: true });
  });
});

describe("the form's line and the routes", () => {
  it("says how many of the month are left before confirming, and the enrolment route takes no money for an included place", async () => {
    const p = await plan({ kind: "monthly", perMonth: 8 });
    const u = await adult();
    await member(u, p.id);
    const [s1] = await classOn(addDays(monthStart(2), 5));
    const [s2] = await classOn(addDays(monthStart(2), 6));
    await enrol(s1.id, u);
    const res = await includedRoute.POST(req("http://localhost/api/classes/included", u.cookie, { classId: s2.id, phone: u.phone }));
    expect(await res.json()).toEqual({
      places: [{ participantId: null, name: u.name, included: true, kind: "monthly", perMonth: 8, left: 7, month: s2.date.slice(0, 7), why: null }],
    });
    // A guest: nothing said.
    expect(await (await includedRoute.POST(req("http://localhost/api/classes/included", null, { classId: s2.id, phone: u.phone }))).json()).toEqual({ places: [] });
    const enrolled = await enrolRoute.POST(req("http://localhost/api/classes/enrol", u.cookie, { classId: s2.id, name: u.name, phone: u.phone, payFromWallet: true }));
    expect(enrolled.status).toBe(201);
    const body = (await enrolled.json()) as { booking: { totalPrice: number; paymentStatus: string }; holdUntil: string | null };
    expect(body.booking).toMatchObject({ totalPrice: 0, paymentStatus: "unpaid" });
    expect(body.holdUntil).toBeNull();
  });
});


it("refuses a promo on an included class place without consuming the allowance (B161)", async () => {
  const p = await plan({ kind: "monthly", perMonth: 1 });
  const u = await adult();
  await member(u, p.id);
  const [session] = await classOn(addDays(today(), 6));
  const denied = await enrolPeople({
    classId: session.id, name: u.name, phone: u.phone, userId: u.id, people: [null],
    promotion: { code: "CLASS20", expectedCents: 1600 },
  });
  expect(denied).toMatchObject({ ok: false, code: "MCI_INCLUDED" });
  expect((await getClass(session.id))?.enrolled).toBe(0);
  expect((await enrol(session.id, u)).totalPrice).toBe(0);
});


it("returns the class promo quote refusal for invalid and unmanaged participants", async () => {
  const u = await adult();
  const [session] = await classOn(addDays(today(), 6));
  const quote = (participantIds: unknown) => promoRoute.POST(req("http://localhost/api/classes/promo", u.cookie, {
    classId: session.id, phone: u.phone, promoCode: "CLASS20", participantIds,
  }));

  const invalid = await quote("bad");
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ code: "PBK_PARTICIPANTS" });

  const unmanaged = await quote([999999]);
  expect(unmanaged.status).toBe(404);
  expect(await unmanaged.json()).toMatchObject({ code: "GUARD_NOT_FOUND" });
});
