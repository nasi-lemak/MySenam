import { afterEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, getAdminById, type Admin } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { createGroupPlan } from "../src/lib/group-plans";
import { requestRecruitmentApproval } from "../src/lib/group-plan-recruitment-approval";
import { approveRecruitmentHold } from "../src/lib/group-plan-recruitment-capacity";
import { setHoldPolicy } from "../src/lib/holds";
import { disputesFor, paymentByBill, recordDispute, refundsOwed, savePaymentSettings, settleBill, startBookingPayment } from "../src/lib/payments";
import { documentFor } from "../src/lib/documents";
import { bookingTerms } from "../src/lib/booking-terms";
import { toMinor } from "../src/lib/payment-settlement";
import { money, region } from "../src/lib/region";
import { convertRecruitmentHold } from "../src/lib/group-plan-recruitment-checkout";
import { phoneNumber } from "../src/lib/phone-check";
import { setVenueRecruitmentHoldPolicy } from "../src/lib/venue-recruitment-hold-policy";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { clearRecruitmentDispute } from "../src/lib/recruitment-disputes";
import { POST as paymentsPost } from "../src/app/api/admin/online-payments/route";

/**
 * A manager's reconciliation of a converted (group-plan recruitment) dispute
 * held for review, with what they checked in the venue's own gateway. The
 * fixture is the one in group-plan-recruitment-capacity.test.ts: a staged
 * recruitment hold converted into an ordinary booking and paid through a
 * synthetic Billplz page. No provider is contacted.
 */

let n = 0;
let billNumber = 0;
const db = () => getDb();
afterEach(() => { vi.unstubAllGlobals(); });

async function fixture() {
  const i = ++n;
  const venue = await createVenue({ name: "Dispute clearance venue " + i, area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
  if (!venue.ok) throw new Error(venue.error);
  const venueId = venue.venue.id;
  const court = await createCourt({ venueId, name: "Court " + i, sport: "badminton", offPeakRate: 30, peakRate: 40 });
  if (!court.ok) throw new Error("court");
  const user = await registerUser({ name: "Clearance host " + i, email: "clearance-host-" + i + "@example.my", phone: "017777" + String(i).padStart(4, "0"), password: "an example password" });
  if (!user.ok) throw new Error(user.error);
  await db().prepare("UPDATE users SET email_confirmed_at = now(), verified_phone = ? WHERE id = ?").run(phoneNumber(user.user.phone), user.user.id);
  const manager = await createAdmin({ name: "Clearance manager " + i, email: "clearance-manager-" + i + "@example.my", password: "manager-pass-1", venueId });
  const desk = await createAdmin({ name: "Clearance desk " + i, email: "clearance-desk-" + i + "@example.my", password: "desk-password-1", venueId, role: "desk" });
  if (!manager.ok || !desk.ok) throw new Error("staff");
  const pay = await savePaymentSettings(venueId, { provider: "billplz", apiKey: "api-key-1234", collectionId: "col123",
    xSignatureKey: "signature-key-123456789", sandbox: true, enabled: true });
  expect(pay.ok).toBe(true);
  expect((await setHoldPolicy(venueId, { on: true })).ok).toBe(true);
  expect(await setVenueRecruitmentHoldPolicy(venueId, { minutes: 60, maxActive: 1, resaleMinutes: 120 })).toBe(true);
  const date = addDays(todayISO(), 5);
  const planId = await createGroupPlan(user.user.id, {
    choices: { sport: "badminton", area: "Petaling Jaya", fromHour: 10, toHour: 16, minutes: 60, people: 4 },
    dates: [date, addDays(date, 1)],
  });
  await db().prepare(`UPDATE group_plans SET selected_option = 0, closed_at = now(),
    proposed_venue_id = ?, proposed_court_id = ?, proposed_start_min = 600 WHERE id = ?`).run(venueId, court.court.id, planId);
  const row = await db().prepare("SELECT recruitment_proposal_generation AS generation FROM group_plans WHERE id = ?").get(planId) as { generation: number };
  const q = await requestRecruitmentApproval(user.user.id, { planId, venueId, courtId: court.court.id, date,
    startMin: 600, endMin: 660, revision: 0, generation: row.generation, minutes: 30 });
  if (!q.ok) throw new Error(q.reason);
  return { venueId, manager: manager.admin, desk: desk.admin, host: user.user.id, phone: user.user.phone, planId, requestId: q.ok ? q.requestId : 0 };
}

async function converted(depositPercent: number | null = null) {
  const f = await fixture();
  expect((await setHoldPolicy(f.venueId, { on: true, minutes: 60, depositPercent })).ok).toBe(true);
  expect(await approveRecruitmentHold(f.manager, f.venueId, f.requestId)).toMatchObject({ ok: true });
  const terms = await bookingTerms(f.venueId, "badminton");
  if (!terms) throw new Error("Missing terms");
  const convert = (expectedTotalCents: number) => convertRecruitmentHold(f.host, {
    planId: f.planId, requestId: f.requestId, expectedTotalCents, expectedTermsVersion: terms.version, locale: "en",
  });
  const quote = await convert(1);
  if (quote.ok || quote.reason !== "priceChanged" || !quote.currentTotalCents) throw new Error("Expected quote");
  const r = await convert(quote.currentTotalCents);
  if (!r.ok) throw new Error(r.reason);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!String(url).includes("billplz-sandbox.com/api/v3/bills")) throw new Error("Unexpected outbound test call");
    const id = "recruitment-clearance-" + ++billNumber;
    return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
  }));
  const open = async (deposit = false) => {
    const page = await startBookingPayment({ codes: [r.code], phone: f.phone, deposit });
    if (!page.ok) throw new Error(page.error);
    const row = await db().prepare("SELECT id, bill_id FROM online_payments WHERE url = ?").get(page.url) as { id: number; bill_id: string };
    const report = { billId: row.bill_id, paid: true, paidAt: null, billedMinor: toMinor(page.amount), receivedMinor: toMinor(page.amount), currency: region().currency.code };
    return { ...page, id: row.id, report };
  };
  const booking = () => db().prepare(`SELECT status, payment_status, hold_until, total_price::float AS total_price,
    deposit_paid::float AS deposit_paid, shares_paid::float AS shares_paid FROM bookings WHERE id = ?`).get(r.bookingId) as Promise<{
      status: string; payment_status: string; hold_until: string | null; total_price: number; deposit_paid: number; shares_paid: number }>;
  return { f, r, open, booking };
}

const dispute = (billId: string, amountMinor: number, outcome: "lost" | "won" | null = "lost", disputeId = "clearance-dispute-" + billId) =>
  ({ disputeId, paymentRef: "synthetic-" + billId, amountMinor, currency: region().currency.code,
    reason: "fraudulent", status: outcome ?? "needs_response", dueBy: null, outcome });

/** The one review case at the venue, as the manager's screen reads it. */
async function reviewCase(venueId: number) {
  const d = (await disputesFor(venueId)).find((x) => x.recruitmentReview);
  if (!d?.recruitmentReviewToken) throw new Error("No review case");
  return d as typeof d & { recruitmentReviewToken: string };
}

const paymentRow = (id: number) => db().prepare("SELECT refunded::float AS refunded, refund_due::float AS refund_due FROM online_payments WHERE id = ?").get(id);
const creditNotes = (venueId: number) => db().prepare("SELECT total::float AS total, source FROM receipts WHERE kind = 'credit_note' AND venue_id = ? ORDER BY id").all(venueId);

/** A full online payment of a converted booking, then a partial chargeback the automatic path will not guess at. */
async function partialFullLoss(lost = 5) {
  const c = await converted();
  const p = await c.open();
  await settleBill(p.report);
  expect(await c.booking()).toMatchObject({ payment_status: "paid", hold_until: null });
  await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(lost)));
  const d = await reviewCase(c.f.venueId);
  expect(d).toMatchObject({ outcome: "lost", recruitmentReconciledAmount: 0 });
  expect(await paymentByBill(p.report.billId)).toMatchObject({ recruitmentDisputeBlocked: true });
  return { ...c, p, d };
}

const request = (cookie: string, body: unknown) => new NextRequest("http://localhost/api/admin/online-payments", {
  method: "POST",
  headers: { cookie, "content-type": "application/json", origin: "http://localhost" },
  body: JSON.stringify(body),
});
const cookieFor = async (admin: Admin) => `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(admin.id)).token}`;

describe("a manager's reconciliation of a converted dispute held for review", () => {
  it("won: lifts the refund and collection pauses and changes no money, booking or receipt", async () => {
    const { f, r, open, booking } = await converted();
    const p = await open();
    await settleBill(p.report);
    // An open dispute whose amount came in another currency: held for review.
    await recordDispute("billplz", p.report.billId, { ...dispute(p.report.billId, 300, null), currency: region().currency.code === "MYR" ? "SGD" : "MYR" });
    const d = await reviewCase(f.venueId);
    expect(d).toMatchObject({ outcome: null, recruitmentAmountVerified: false });
    expect(await paymentByBill(p.report.billId)).toMatchObject({ recruitmentDisputeBlocked: true });
    const before = { booking: await booking(), payment: await paymentRow(p.id), credits: await creditNotes(f.venueId) };
    const cleared = await clearRecruitmentDispute(f.manager, f.venueId, { disputeId: d.id, outcome: "won", note: "Gateway shows won on 12 Dec", token: d.recruitmentReviewToken });
    expect(cleared).toMatchObject({ ok: true, replayed: false, outcome: "won", amount: 0, fromBooking: 0, fromRefundOwed: 0, bookingCode: r.code });
    expect(await booking()).toEqual(before.booking);
    expect(await paymentRow(p.id)).toEqual(before.payment);
    expect(await creditNotes(f.venueId)).toEqual(before.credits);
    expect(await paymentByBill(p.report.billId)).not.toHaveProperty("recruitmentDisputeBlocked");
    const after = (await disputesFor(f.venueId)).find((x) => x.id === d.id);
    expect(after).toMatchObject({ outcome: "won", recruitmentCleared: { outcome: "won", amount: 0, byName: f.manager.name, note: "Gateway shows won on 12 Dec" } });
    expect(after).not.toHaveProperty("recruitmentReview");
    expect(await db().prepare("SELECT recruitment_review_reason, recruitment_cleared_reason, recruitment_cleared_by FROM payment_disputes WHERE id = ?").get(d.id))
      .toMatchObject({ recruitment_review_reason: null, recruitment_cleared_reason: "unverified_amount_or_currency", recruitment_cleared_by: f.manager.id });
  });

  it("lost, part of an applied full payment: the booking owes exactly that again, its receipt is credited by it, nothing is owed back, and collection resumes", async () => {
    const { f, r, p, d, booking } = await partialFullLoss(5);
    // Paused while under review.
    expect(await startBookingPayment({ codes: [r.code], phone: f.phone })).toMatchObject({ ok: false, status: 409 });
    const before = await booking();
    const cleared = await clearRecruitmentDispute(f.manager, f.venueId, { disputeId: d.id, outcome: "lost", amountMinor: toMinor(5), note: "Bank took back RM5 per gateway", token: d.recruitmentReviewToken });
    expect(cleared).toMatchObject({ ok: true, replayed: false, outcome: "lost", amount: 5, fromRefundOwed: 0, fromBooking: 5 });
    const after = await booking();
    // Confirmed, no hold, and exactly the amount taken back is due again.
    expect(after).toMatchObject({ status: "confirmed", payment_status: "unpaid", hold_until: null });
    expect(after.total_price - after.shares_paid).toBeCloseTo(5, 2);
    expect(before.total_price).toBe(after.total_price);
    const receipt = await documentFor(`booking-paid:${r.bookingId}:${p.id}`);
    expect(receipt?.total).toBe(p.amount);
    expect(await documentFor(`credit:${receipt!.id}:dispute-${d.id}`)).toMatchObject({ kind: "credit_note", total: 5, note: "receipt.why.disputed" });
    expect(await creditNotes(f.venueId)).toHaveLength(1);
    // The bank returned it: recorded as gone back, never as a refund the venue owes.
    expect(await paymentRow(p.id)).toEqual({ refunded: 5, refund_due: 5 });
    expect(await refundsOwed(f.venueId)).toEqual([]);
    expect(await paymentByBill(p.report.billId)).toMatchObject({ refundOwed: 0 });
    expect(await paymentByBill(p.report.billId)).not.toHaveProperty("recruitmentDisputeBlocked");
    expect((await disputesFor(f.venueId)).find((x) => x.id === d.id)).toMatchObject({ outcome: "lost", recruitmentReconciledAmount: 5, recruitmentCleared: { outcome: "lost", amount: 5 } });
    // Collection is allowed again, for the balance only.
    const balance = await startBookingPayment({ codes: [r.code], phone: f.phone });
    expect(balance).toMatchObject({ ok: true, amount: 5 });
  });

  it("lost, part of an applied deposit: the deposit counts that much less", async () => {
    const { f, open, booking } = await converted(50);
    const p = await open(true);
    await settleBill(p.report);
    const before = await booking();
    await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(1)));
    const d = await reviewCase(f.venueId);
    expect(await clearRecruitmentDispute(f.manager, f.venueId, { disputeId: d.id, outcome: "lost", amountMinor: toMinor(1), note: "RM1 taken back", token: d.recruitmentReviewToken }))
      .toMatchObject({ ok: true, fromBooking: 1, fromRefundOwed: 0 });
    const after = await booking();
    expect(after).toMatchObject({ status: "confirmed", payment_status: "unpaid", hold_until: null });
    expect(after.deposit_paid).toBeCloseTo(before.deposit_paid - 1, 2);
    expect(after.shares_paid).toBeCloseTo(before.shares_paid - 1, 2);
    const receipt = await documentFor("payment:" + p.id);
    expect(await documentFor(`credit:${receipt!.id}:dispute-${d.id}`)).toMatchObject({ total: 1 });
    expect(await refundsOwed(f.venueId)).toEqual([]);
  });

  it("lost against money already owed back: the refund owed comes down first, and the booking and receipts are untouched", async () => {
    const { f, open, booking } = await converted();
    const p = await open();
    // A loss reported before the payment settled is held for review; the payment, settling after, is owed back unapplied.
    await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(p.amount)));
    await settleBill(p.report);
    expect(await paymentByBill(p.report.billId)).toMatchObject({ refundOwed: p.amount, recruitmentDisputeBlocked: true });
    const before = await booking();
    const d = await reviewCase(f.venueId);
    expect(await clearRecruitmentDispute(f.manager, f.venueId, { disputeId: d.id, outcome: "lost", amountMinor: toMinor(p.amount), note: "Whole amount charged back", token: d.recruitmentReviewToken }))
      .toMatchObject({ ok: true, fromRefundOwed: p.amount, fromBooking: 0 });
    expect(await booking()).toEqual(before);
    expect(await creditNotes(f.venueId)).toEqual([]);
    expect(await paymentByBill(p.report.billId)).toMatchObject({ refundOwed: 0, refunded: p.amount });
    expect(await refundsOwed(f.venueId)).toEqual([]);
  });

  it("refuses a stale screen, too much and a short note, changing nothing", async () => {
    const { f, p, d, booking } = await partialFullLoss(5);
    const before = { booking: await booking(), payment: await paymentRow(p.id) };
    const ask = (input: Partial<Parameters<typeof clearRecruitmentDispute>[2]>) =>
      clearRecruitmentDispute(f.manager, f.venueId, { disputeId: d.id, outcome: "lost", amountMinor: toMinor(5), note: "Checked in gateway", token: d.recruitmentReviewToken, ...input });
    expect(await ask({ amountMinor: toMinor(p.amount) + 1 })).toEqual({ ok: false, reason: "tooMuch" });
    expect(await ask({ note: "ok" })).toEqual({ ok: false, reason: "invalid" });
    expect(await ask({ note: "x".repeat(501) })).toEqual({ ok: false, reason: "invalid" });
    expect(await ask({ amountMinor: 0 })).toEqual({ ok: false, reason: "invalid" });
    expect(await ask({ outcome: "won", amountMinor: 100 })).toEqual({ ok: false, reason: "invalid" });
    // The gateway reports something more about it (here, a contradictory outcome) after the screen was read.
    await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(5), "won"));
    expect(await ask({})).toEqual({ ok: false, reason: "stale" });
    expect(await booking()).toEqual(before.booking);
    expect(await paymentRow(p.id)).toEqual(before.payment);
    expect(await creditNotes(f.venueId)).toEqual([]);
    expect(await db().prepare("SELECT recruitment_cleared_at FROM payment_disputes WHERE id = ?").get(d.id)).toMatchObject({ recruitment_cleared_at: null });
    // A fresh read can reconcile it.
    const fresh = await reviewCase(f.venueId);
    expect(fresh.recruitmentReviewToken).not.toBe(d.recruitmentReviewToken);
    expect(await ask({ token: fresh.recruitmentReviewToken })).toMatchObject({ ok: true });
  });

  it("refuses a loss while a refund on the payment awaits the gateway's answer, and reconciles it once that refund is answered", async () => {
    const { f, p, d, booking } = await partialFullLoss(5);
    const before = { booking: await booking(), payment: await paymentRow(p.id) };
    // A refund claimed of the gateway that has not been answered: it may or may not have gone through.
    const claim = await db().prepare("INSERT INTO online_refunds (payment_id, amount, provider_ref, pending) VALUES (?, 2, ?, 1) RETURNING id")
      .get(p.id, `claim:clearance-${p.id}`) as { id: number };
    const ask = () => clearRecruitmentDispute(f.manager, f.venueId, { disputeId: d.id, outcome: "lost", amountMinor: toMinor(5), note: "Checked in gateway", token: d.recruitmentReviewToken });
    expect(await ask()).toEqual({ ok: false, reason: "refundInFlight" });
    expect(await booking()).toEqual(before.booking);
    expect(await paymentRow(p.id)).toEqual(before.payment);
    expect(await creditNotes(f.venueId)).toEqual([]);
    // The route says so to the manager in words.
    const res = await paymentsPost(request(await cookieFor(f.manager), { venueId: f.venueId, action: "reconcile-dispute", disputeId: d.id, outcome: "lost",
      amountMinor: toMinor(5), note: "Checked in gateway", token: d.recruitmentReviewToken }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ reason: "refundInFlight" });
    // The gateway refused that refund: nothing went back through it, so the loss can now be reconciled.
    await db().prepare("UPDATE online_refunds SET pending = 0, failed_at = datetime('now') WHERE id = ?").run(claim.id);
    expect(await ask()).toMatchObject({ ok: true, replayed: false, fromBooking: 5 });
  });

  it("refuses a dispute that is not under review, such as one reversed automatically", async () => {
    const { f, open } = await converted();
    const p = await open();
    await settleBill(p.report);
    await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(p.amount)));
    const d = (await disputesFor(f.venueId))[0];
    expect(d).toMatchObject({ outcome: "lost", recruitmentReconciledAmount: p.amount });
    expect(d).not.toHaveProperty("recruitmentReviewToken");
    expect(await clearRecruitmentDispute(f.manager, f.venueId, { disputeId: d.id, outcome: "won", note: "Checked in gateway", token: "0".repeat(32) }))
      .toEqual({ ok: false, reason: "notUnderReview" });
    expect(await db().prepare("SELECT outcome, recruitment_cleared_at FROM payment_disputes WHERE id = ?").get(d.id)).toMatchObject({ outcome: "lost", recruitment_cleared_at: null });
  });

  it("is idempotent: the same request twice, or at once, applies once; a different one after is refused", async () => {
    const { f, p, d, booking } = await partialFullLoss(5);
    const input = { disputeId: d.id, outcome: "lost" as const, amountMinor: toMinor(5), note: "RM5 charged back", token: d.recruitmentReviewToken };
    const both = await Promise.all([clearRecruitmentDispute(f.manager, f.venueId, input), clearRecruitmentDispute(f.manager, f.venueId, input)]);
    expect(both.map((x) => x.ok && x.replayed).sort()).toEqual([false, true]);
    const once = { booking: await booking(), payment: await paymentRow(p.id), credits: await creditNotes(f.venueId) };
    expect(once.payment).toEqual({ refunded: 5, refund_due: 5 });
    expect(once.credits).toHaveLength(1);
    expect(await clearRecruitmentDispute(f.manager, f.venueId, input)).toMatchObject({ ok: true, replayed: true });
    expect(await clearRecruitmentDispute(f.manager, f.venueId, { ...input, outcome: "won", amountMinor: undefined })).toEqual({ ok: false, reason: "alreadyCleared" });
    expect(await clearRecruitmentDispute(f.manager, f.venueId, { ...input, amountMinor: toMinor(6) })).toEqual({ ok: false, reason: "alreadyCleared" });
    expect(await booking()).toEqual(once.booking);
    expect(await paymentRow(p.id)).toEqual(once.payment);
    expect(await creditNotes(f.venueId)).toEqual(once.credits);
  });

  it("is a manager's at that venue: the desk is refused, and another venue's manager is told nothing about it", async () => {
    const { f, p, d, booking } = await partialFullLoss(5);
    const other = await fixture();
    const before = { booking: await booking(), payment: await paymentRow(p.id) };
    const body = { venueId: f.venueId, action: "reconcile-dispute", disputeId: d.id, outcome: "lost", amountMinor: toMinor(5), note: "Checked in gateway", token: d.recruitmentReviewToken };
    // Library: the desk is refused at its own venue; another venue's manager, even naming their own venue, finds nothing.
    expect(await clearRecruitmentDispute(f.desk, f.venueId, body)).toEqual({ ok: false, reason: "forbidden" });
    expect(await clearRecruitmentDispute(other.manager, f.venueId, body)).toEqual({ ok: false, reason: "notFound" });
    expect(await clearRecruitmentDispute(other.manager, other.venueId, body)).toEqual({ ok: false, reason: "notFound" });
    // Route: the desk is turned away before the body is read; another venue's manager is refused the venue, or finds nothing at theirs.
    const desk = await paymentsPost(request(await cookieFor(f.desk), body));
    expect(desk.status).toBe(403);
    expect(await desk.json()).toMatchObject({ code: "MANAGER_ONLY" });
    const otherCookie = await cookieFor(other.manager);
    expect((await paymentsPost(request(otherCookie, body))).status).toBe(403);
    const elsewhere = await paymentsPost(request(otherCookie, { ...body, venueId: other.venueId }));
    expect(elsewhere.status).toBe(404);
    expect(await elsewhere.json()).toEqual({ error: "Dispute not found.", reason: "notFound" });
    expect(await booking()).toEqual(before.booking);
    expect(await paymentRow(p.id)).toEqual(before.payment);
    // The venue's manager, through the route: done once, and written in the staff log.
    const manager = await getAdminById(f.manager.id);
    const ok = await paymentsPost(request(await cookieFor(manager!), body));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, replayed: false, fromBooking: 5 });
    const again = await paymentsPost(request(await cookieFor(manager!), body));
    expect(await again.json()).toMatchObject({ ok: true, replayed: true });
    const logged = await db().prepare("SELECT detail, admin_id FROM staff_actions WHERE action = 'payment.dispute_reconciled' AND venue_id = ?").all(f.venueId) as { detail: string; admin_id: number }[];
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ admin_id: f.manager.id });
    expect(logged[0].detail).toBe(`Online payment ${p.id}, dispute ${d.id}: lost, ${money(5)} taken back (${money(0)} of a refund owed, ${money(5)} off the booking) (Checked in gateway)`);
  });
});
