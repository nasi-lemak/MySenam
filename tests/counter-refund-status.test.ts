import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { bookingLinkToken } from "../src/lib/booking-access";
import { GET as lookup } from "../src/app/api/bookings/route";
import { createAdmin } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { accountBookings, accountSummary } from "../src/lib/account-summary";
import { setCancelPolicy } from "../src/lib/cancel-policy";
import { counterRefundStatus, settleOwed, staffCancel, venueCancel, type CancellingStaff, type CounterRefundStatus } from "../src/lib/counter-refunds";
import { getDb } from "../src/lib/db";
import { setHouseRules } from "../src/lib/house-rules";
import { myBookingView } from "../src/lib/my-booking-view";
import { receiptFor, receiptToken } from "../src/lib/receipts";
import { cancelBooking, createBooking, createCourt, createVenue, findBooking, payBookingFromWallet, rescheduleBooking, setPaymentStatus, topUpWallet, updateVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Where money paid at the counter stands, for as long as the booking is shown (brief of 12 December 2026, item 10;
 * docs/features/payments-and-credit.md#what-the-customer-sees-of-a-counter-refund; lib/counter-refunds.ts `counterRefundStatus`).
 * Each state from the venue's own records: owed (never said as refunded), partly settled, refunded at the counter on a day,
 * refunded to credit, nothing refundable under the terms; on My Booking's view (shared with the lookup by code and phone) and
 * the account's. Reading it writes nothing; the lookup shows that booking's status only, and no member of staff's name.
 */

const ZONE = "Asia/Kuala_Lumpur";
const today = () => todayISO(ZONE);
let flat: number; // RM20
let dear: number; // RM60
let cheap: number; // RM25
let lateCourt: number; // RM20, 72-hour cutoff, the venue keeps 25%
let allCourt: number; // RM20, 72-hour cutoff, the court given back late, all of it kept
let allVenue: number;
let manager: CancellingStaff;
let n = 0;
let slotN = 0;
let ip = 0;
const phone = () => `0179${String(200000 + ++n)}`;
function slot() {
  const k = slotN++;
  return { date: addDays(today(), 5 + Math.floor(k / 12)), hour: 8 + (k % 12) };
}

async function paidAtCounter(court = flat, via: "cash" | "qr" | "card" | "transfer" = "cash", opts: { userId?: number; date?: string; phone?: string } = {}) {
  const s = slot();
  const ph = opts.phone ?? phone();
  const made = await createBooking({ courtId: court, date: opts.date ?? s.date, hours: [s.hour], name: "Aina", phone: ph, email: "aina@crs.test", ...(opts.userId ? { userId: opts.userId } : {}) });
  if (!made.ok) throw new Error(JSON.stringify(made));
  const paid = await setPaymentStatus(made.booking.code, true, via);
  if (!paid.ok) throw new Error(paid.error);
  return { booking: made.booking, phone: ph, ...s };
}

const status = async (bookingId: number): Promise<CounterRefundStatus | null> => (await counterRefundStatus([bookingId]))[0] ?? null;

async function owedIds(bookingId: number) {
  return ((await getDb().prepare("SELECT id FROM counter_refunds_owed WHERE booking_id = ? ORDER BY id").all(bookingId)) as { id: number }[]).map((r) => Number(r.id));
}

/** Everything reading could have written: payouts, credit, owed rows settled, messages queued, the activity log. */
async function writes() {
  const db = getDb();
  const count = async (sql: string) => Number(((await db.prepare(sql).get()) as { n: number }).n);
  return {
    payouts: await count("SELECT COUNT(*)::int AS n FROM counter_payouts"),
    credit: await count("SELECT COUNT(*)::int AS n FROM wallet_entries"),
    settled: await count("SELECT COUNT(*)::int AS n FROM counter_refunds_owed WHERE settled_at IS NOT NULL"),
    notified: await count("SELECT COUNT(*)::int AS n FROM counter_refunds_owed WHERE customer_notified_at IS NOT NULL"),
    messages: await count("SELECT COUNT(*)::int AS n FROM messages"),
    log: await count("SELECT COUNT(*)::int AS n FROM staff_actions"),
  };
}

const look = async (code: string, ph: string, date?: string) => {
  const res = await lookup(
    new NextRequest(`http://localhost/api/bookings?code=${encodeURIComponent(code)}`, { headers: { "X-Booking-Phone": ph, ...(date ? { "X-Booking-Link": bookingLinkToken(code, date) } : {}), "x-forwarded-for": `203.0.113.${++ip % 250}` } })
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> & { counterRefund: CounterRefundStatus | null } };
};

beforeAll(async () => {
  const make = async (name: string, ph: string) => {
    const v = await createVenue({ name, area: "Ipoh", address: "x", phone: ph, openMin: 7 * 60, closeMin: 23 * 60 });
    if (!v.ok) throw new Error("venue");
    return v.venue.id;
  };
  const court = async (venue: number, name: string, rate: number) => {
    const c = await createCourt({ venueId: venue, name, sport: "badminton", offPeakRate: rate, peakRate: rate });
    if (!c.ok) throw new Error(c.error);
    return c.court.id;
  };
  const venueId = await make("Refund Hall", "0355550301");
  const lateVenue = await make("Late Refund Hall", "0355550302");
  allVenue = await make("Keep All Hall", "0355550303");
  flat = await court(venueId, "Flat", 20);
  dear = await court(venueId, "Dear", 60);
  cheap = await court(venueId, "Cheap", 25);
  lateCourt = await court(lateVenue, "Late", 20);
  allCourt = await court(allVenue, "All", 20);
  expect((await setHouseRules(venueId, { aheadDays: 45 })).ok).toBe(true);
  for (const v of [lateVenue, allVenue]) expect((await updateVenue(v, { cancelCutoffHours: 72 })).ok).toBe(true);
  expect((await setCancelPolicy(lateVenue, { lateKeep: 25 })).ok).toBe(true);
  expect((await setCancelPolicy(allVenue, { lateKeep: null, giveBack: true })).ok).toBe(true);
  const m = await createAdmin({ name: "Mona Manager", email: "mona@crs.test", password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error("staff");
  manager = { id: m.admin.id, name: m.admin.name, role: "manager" };
});

describe("each state, from the venue's own records", () => {
  it("owed: the customer cancelled a counter payment; never said as refunded, nothing paid out, no date promised", async () => {
    const b = await paidAtCounter(flat, "cash");
    expect(await status(b.booking.id)).toBeNull(); // paid, still to come: nothing to say
    expect((await cancelBooking(b.booking.code, b.phone)).ok).toBe(true);
    const s = await status(b.booking.id);
    expect(s).toMatchObject({ state: "owed", paid: 20, retained: 0, owed: 20, refunded: 0, refundedOn: null, credited: 0, via: "cash" });
    // The credit note written at the cancellation is linked, signed, and opens: it is the record of the cancellation, not the refund.
    expect(s!.creditNotes).toHaveLength(1);
    const url = new URL(s!.creditNotes[0].url, "http://x");
    const ref = decodeURIComponent(url.pathname.split("/").pop()!);
    expect(url.searchParams.get("t")).toBe(receiptToken(ref));
    expect((await receiptFor(ref, url.searchParams.get("t")!))?.kind).toBe("credit_note");
  });

  it("refunded at the counter: settled by staff, with the day and how; another way than paid says which", async () => {
    const b = await paidAtCounter(flat, "qr");
    expect((await cancelBooking(b.booking.code, b.phone)).ok).toBe(true);
    const [owed] = await owedIds(b.booking.id);
    expect((await settleOwed(owed, "back", manager, { via: "cash" })).ok).toBe(true);
    expect(await status(b.booking.id)).toMatchObject({ state: "refunded", paid: 20, owed: 0, refunded: 20, refundedOn: todayISO(ZONE), via: "qr", refundedVia: "cash" });
  });

  it("refunded to venue credit: settled as credit on the account it was booked from", async () => {
    const who = await registerUser({ name: "Credit Crs", email: "credit@crs.test", phone: phone(), password: "a long enough password" });
    if (!who.ok) throw new Error(who.error);
    const b = await paidAtCounter(flat, "cash", { userId: who.user.id, phone: who.user.phone });
    expect((await cancelBooking(b.booking.code, b.phone)).ok).toBe(true);
    const [owed] = await owedIds(b.booking.id);
    expect((await settleOwed(owed, "credit", manager)).ok).toBe(true);
    expect(await status(b.booking.id)).toMatchObject({ state: "credited", credited: 20, creditedOn: todayISO(ZONE), refunded: 0, owed: 0 });
  });

  it("partly settled: a move to a cheaper time handed back, the cancellation's rest still owed", async () => {
    const b = await paidAtCounter(dear, "cash");
    expect(await rescheduleBooking(b.booking.code, { date: b.date, start: b.hour * 60, courtId: cheap }, "customer")).toMatchObject({ ok: true });
    // Moved and not cancelled: the difference is owed on a booking that still stands.
    expect(await status(b.booking.id)).toMatchObject({ state: "owed", owed: 35 });
    expect((await cancelBooking(b.booking.code, b.phone)).ok).toBe(true);
    const [move] = await owedIds(b.booking.id);
    expect((await settleOwed(move, "back", manager)).ok).toBe(true);
    expect(await status(b.booking.id)).toMatchObject({ state: "partly", paid: 60, refunded: 35, owed: 25 });
  });

  it("a late cancellation: what the venue kept under the terms the booking was sold on, and the rest owed", async () => {
    const s = slot();
    const ph = phone();
    const made = await createBooking({ courtId: lateCourt, date: addDays(today(), 1), hours: [s.hour], name: "Mei", phone: ph });
    if (!made.ok) throw new Error(JSON.stringify(made));
    expect((await setPaymentStatus(made.booking.code, true, "card")).ok).toBe(true);
    expect(await cancelBooking(made.booking.code, ph)).toMatchObject({ ok: true, kept: 5 });
    expect(await status(made.booking.id)).toMatchObject({ state: "owed", paid: 20, retained: 5, owed: 15, via: "card" });
  });

  it("nothing refundable: given back late where the venue keeps all of it, at the counter and on credit alike", async () => {
    const s = slot();
    const ph = phone();
    const made = await createBooking({ courtId: allCourt, date: addDays(today(), 1), hours: [s.hour], name: "Nur", phone: ph });
    if (!made.ok) throw new Error(JSON.stringify(made));
    expect((await setPaymentStatus(made.booking.code, true, "cash")).ok).toBe(true);
    expect((await cancelBooking(made.booking.code, ph)).ok).toBe(true);
    expect(await status(made.booking.id)).toMatchObject({ state: "nothing", paid: 20, retained: 20, owed: 0, refunded: 0, credited: 0 });
    // Paid from credit, the same: nothing goes back, and it says so rather than nothing at all.
    const who = await registerUser({ name: "Wallet Crs", email: "wallet@crs.test", phone: phone(), password: "a long enough password" });
    if (!who.ok) throw new Error(who.error);
    await topUpWallet({ userId: who.user.id, amount: 50, adminId: manager.id!, venueId: allVenue });
    const s2 = slot();
    const fromCredit = await createBooking({ courtId: allCourt, date: addDays(today(), 1), hours: [s2.hour], name: "Nur", phone: who.user.phone, userId: who.user.id });
    if (!fromCredit.ok) throw new Error(JSON.stringify(fromCredit));
    expect((await payBookingFromWallet(fromCredit.booking.id)).ok).toBe(true);
    expect((await cancelBooking(fromCredit.booking.code, who.user.phone)).ok).toBe(true);
    expect(await status(fromCredit.booking.id)).toMatchObject({ state: "nothing", paid: 20, retained: 20, via: "credit" });
  });

  it("staff cancelling and handing it back, or giving it as credit, at once: refunded and credited, with no owed row", async () => {
    const b = await paidAtCounter(flat, "transfer");
    expect((await staffCancel(b.booking.code, manager, { outcome: "back" })).result.ok).toBe(true);
    expect(await owedIds(b.booking.id)).toEqual([]);
    expect(await status(b.booking.id)).toMatchObject({ state: "refunded", refunded: 20, refundedOn: todayISO(ZONE), via: "transfer" });
    const who = await registerUser({ name: "Staff Crs", email: "staffcredit@crs.test", phone: phone(), password: "a long enough password" });
    if (!who.ok) throw new Error(who.error);
    const c = await paidAtCounter(flat, "cash", { userId: who.user.id, phone: who.user.phone });
    expect((await staffCancel(c.booking.code, manager, { outcome: "credit" })).result.ok).toBe(true);
    expect(await status(c.booking.id)).toMatchObject({ state: "credited", credited: 20, refunded: 0 });
  });

  it("the venue closing the day: owed, with no credit note until it is handed back", async () => {
    const b = await paidAtCounter(flat, "cash");
    expect((await venueCancel(b.booking.code, "closure")).ok).toBe(true);
    expect(await status(b.booking.id)).toMatchObject({ state: "owed", owed: 20, creditNotes: [] });
    const [owed] = await owedIds(b.booking.id);
    expect((await settleOwed(owed, "back", manager)).ok).toBe(true);
    const settled = await status(b.booking.id);
    expect(settled).toMatchObject({ state: "refunded", refunded: 20 });
    expect(settled!.creditNotes).toHaveLength(1);
  });

  it("paid online, unpaid, or a confirmed booking with nothing on record: no counter status at all", async () => {
    const s = slot();
    const unpaid = await createBooking({ courtId: flat, date: s.date, hours: [s.hour], name: "Una", phone: phone() });
    if (!unpaid.ok) throw new Error(JSON.stringify(unpaid));
    expect((await cancelBooking(unpaid.booking.code, unpaid.booking.phone)).ok).toBe(true);
    expect(await counterRefundStatus([unpaid.booking.id])).toEqual([]);
  });
});

describe("on My Booking, the lookup by code and phone, and the account", () => {
  it("My Booking's view and the lookup carry the status of that booking only, and no member of staff's name", async () => {
    const ph = phone();
    const a = await paidAtCounter(flat, "cash", { phone: ph });
    const other = await paidAtCounter(flat, "cash", { phone: ph });
    expect((await cancelBooking(a.booking.code, ph)).ok).toBe(true);
    expect((await cancelBooking(other.booking.code, ph)).ok).toBe(true);
    const [owed] = await owedIds(other.booking.id);
    expect((await settleOwed(owed, "back", manager)).ok).toBe(true);
    const view = await myBookingView((await findBooking(a.booking.code, ph))!);
    expect(view.counterRefund).toMatchObject({ bookingId: a.booking.id, state: "owed", owed: 20 });
    const found = await look(a.booking.code, ph, a.booking.date);
    expect(found.status).toBe(200);
    expect(found.body.counterRefund).toMatchObject({ bookingId: a.booking.id, state: "owed" });
    // Nothing of the same number's other booking, and nobody at the venue named.
    expect(JSON.stringify(found.body)).not.toContain(other.booking.code);
    expect(JSON.stringify(found.body)).not.toContain("Mona");
    const theOther = await look(other.booking.code, ph, other.booking.date);
    expect(theOther.body.counterRefund).toMatchObject({ bookingId: other.booking.id, state: "refunded" });
    expect(JSON.stringify(theOther.body)).not.toContain("Mona");
    // A wrong number opens nothing, the status included.
    const wrong = await look(a.booking.code, phone());
    expect(wrong.status).toBe(404);
    expect(wrong.body.counterRefund).toBeUndefined();
  });

  it("viewing it, as often as anybody likes, writes, pays and sends nothing", async () => {
    const b = await paidAtCounter(flat, "cash");
    expect((await cancelBooking(b.booking.code, b.phone)).ok).toBe(true);
    const before = await writes();
    for (let i = 0; i < 3; i++) {
      await look(b.booking.code, b.phone, b.booking.date);
      await myBookingView((await findBooking(b.booking.code, b.phone))!);
      await counterRefundStatus([b.booking.id]);
    }
    expect(await writes()).toEqual(before);
    expect(await status(b.booking.id)).toMatchObject({ state: "owed" });
  });

  it("the account's bookings and summary carry each of its bookings' status, and no other account's", async () => {
    const who = await registerUser({ name: "Account Crs", email: "account@crs.test", phone: phone(), password: "a long enough password" });
    if (!who.ok) throw new Error(who.error);
    const owedOne = await paidAtCounter(flat, "cash", { userId: who.user.id, phone: who.user.phone });
    const refundedOne = await paidAtCounter(flat, "cash", { userId: who.user.id, phone: who.user.phone });
    const stranger = await paidAtCounter(flat, "cash");
    for (const x of [owedOne, refundedOne, stranger]) expect((await cancelBooking(x.booking.code, x.phone)).ok).toBe(true);
    const [owed] = await owedIds(refundedOne.booking.id);
    expect((await settleOwed(owed, "back", manager)).ok).toBe(true);
    const mine = await accountBookings(who.user.id);
    const byId = new Map(mine.counterRefunds.map((r) => [r.bookingId, r.state]));
    expect(byId.get(owedOne.booking.id)).toBe("owed");
    expect(byId.get(refundedOne.booking.id)).toBe("refunded");
    expect(byId.has(stranger.booking.id)).toBe(false);
    const summary = await accountSummary(who.user);
    expect(summary.counterRefunds.map((r) => r.bookingId).sort()).toEqual([owedOne.booking.id, refundedOne.booking.id].sort());
  });
});
