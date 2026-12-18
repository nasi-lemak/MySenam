import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

/**
 * Booking money that would go the wrong way (commercial-readiness audit of 18 December 2026): a customer's own
 * cancellation at a venue whose policy is credit must not turn money the venue owes for its own cancellation of another
 * booking on the same payment into credit (P1-2), and a hold that has run out gets no new payment page (P2-1).
 */
import { registerUser } from "../src/lib/auth";
import { setCancelPolicy } from "../src/lib/cancel-policy";
import { getDb } from "../src/lib/db";
import { holdNewBookings } from "../src/lib/holds";
import { refundCancelled, refundsOwed, savePaymentSettings, settleBill, startBookingPayment } from "../src/lib/payments";
import { adminCancelBooking, cancelBooking, createBooking, createCourt, createVenue, getWalletBalance } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

let venueId: number;
let courtId: number;
let bill = 0;
function fakeBillplz() {
  vi.stubGlobal("fetch", vi.fn(async () => {
    const id = `guardbill${++bill}`;
    return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
  }));
}

beforeAll(async () => {
  const made = await createVenue({ name: "Guard Hall", area: "PJ", address: "x", phone: "0300000998" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const court = await createCourt({ venueId, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!court.ok) throw new Error("court");
  courtId = court.court.id;
  expect((await savePaymentSettings(venueId, { apiKey: "api-key-1234", collectionId: "colGuard", xSignatureKey: "S-guard", sandbox: true, enabled: true })).ok).toBe(true);
});
afterEach(() => vi.unstubAllGlobals());

describe("refunds on a payment for several bookings", () => {
  it("does not turn what the venue owes for its own cancellation into credit when the customer cancels another", async () => {
    expect((await setCancelPolicy(venueId, { onlineRefunds: "credit" })).ok).toBe(true);
    const reg = await registerUser({ name: "Credit Person", email: "credit-guard@example.my", phone: "0167770002", password: "password1" });
    if (!reg.ok) throw new Error("user");
    const date = addDays(todayISO(), 5);
    const a = await createBooking({ courtId, date, hours: [9], name: "C", phone: reg.user.phone, userId: reg.user.id });
    const b = await createBooking({ courtId, date, hours: [11], name: "C", phone: reg.user.phone, userId: reg.user.id });
    if (!a.ok || !b.ok) throw new Error("booking");
    fakeBillplz();
    const started = await startBookingPayment({ codes: [a.booking.code, b.booking.code], phone: reg.user.phone });
    if (!started.ok) throw new Error(started.error);
    const row = (await getDb().prepare("SELECT id, bill_id FROM online_payments ORDER BY id DESC LIMIT 1").get()) as { id: number; bill_id: string };
    await settleBill({ billId: row.bill_id, paid: true, paidAt: null });
    // The venue cancels A: Billplz has no refund API, so its 20 waits for staff.
    expect((await adminCancelBooking(a.booking.code)).ok).toBe(true);
    expect(await refundCancelled([a.booking.id], { byVenue: true })).toEqual([expect.objectContaining({ how: "staff", amount: 20 })]);
    // The customer cancels B: nothing becomes credit, and everything owed stays owed back as it was paid.
    expect((await cancelBooking(b.booking.code, reg.user.phone)).ok).toBe(true);
    const customerRefund = await refundCancelled([b.booking.id]);
    expect(customerRefund.some((r) => r.how === "credit")).toBe(false);
    expect(await getWalletBalance(reg.user.id, venueId)).toBe(0);
    expect((await refundsOwed(venueId)).filter((p) => p.id === row.id)).toHaveLength(1);
    expect(await getDb().prepare("SELECT refund_due::float AS due, refunded::float AS returned FROM online_payments WHERE id = ?").get(row.id))
      .toEqual({ due: 40, returned: 0 });
  });

  it("still credits a customer's own cancellation where the payment carries nothing else cancelled", async () => {
    expect((await setCancelPolicy(venueId, { onlineRefunds: "credit" })).ok).toBe(true);
    const reg = await registerUser({ name: "Solo Person", email: "credit-solo@example.my", phone: "0167770003", password: "password1" });
    if (!reg.ok) throw new Error("user");
    const made = await createBooking({ courtId, date: addDays(todayISO(), 6), hours: [9], name: "S", phone: reg.user.phone, userId: reg.user.id });
    if (!made.ok) throw new Error("booking");
    fakeBillplz();
    const started = await startBookingPayment({ codes: [made.booking.code], phone: reg.user.phone });
    if (!started.ok) throw new Error(started.error);
    const row = (await getDb().prepare("SELECT bill_id FROM online_payments ORDER BY id DESC LIMIT 1").get()) as { bill_id: string };
    await settleBill({ billId: row.bill_id, paid: true, paidAt: null });
    expect((await cancelBooking(made.booking.code, reg.user.phone)).ok).toBe(true);
    expect(await refundCancelled([made.booking.id])).toEqual([{ how: "credit", amount: 20 }]);
    expect(await getWalletBalance(reg.user.id, venueId)).toBe(20);
  });
});

describe("a hold that has run out", () => {
  it("gets no new payment page, so nothing is paid only to be owed back", async () => {
    const phone = "0148555556";
    const made = await createBooking({ courtId, date: addDays(todayISO(), 7), hours: [15], name: "Late", phone });
    if (!made.ok) throw new Error(made.error);
    await holdNewBookings([made.booking.id], 15);
    await getDb().prepare("UPDATE bookings SET hold_until = datetime('now', '-2 minutes') WHERE id = ?").run(made.booking.id);
    fakeBillplz();
    const pages = bill;
    expect(await startBookingPayment({ codes: [made.booking.code], phone })).toMatchObject({ ok: false, code: "HOLD_LAPSED", status: 409 });
    expect(bill).toBe(pages);
  });

  it("still gets a page while the hold has time left", async () => {
    const phone = "0148555557";
    const made = await createBooking({ courtId, date: addDays(todayISO(), 8), hours: [15], name: "OnTime", phone });
    if (!made.ok) throw new Error(made.error);
    await holdNewBookings([made.booking.id], 15);
    fakeBillplz();
    expect(await startBookingPayment({ codes: [made.booking.code], phone })).toMatchObject({ ok: true });
  });
});
