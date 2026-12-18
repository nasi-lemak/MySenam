import { getDb, withTransaction } from "./db";
import { bookingSale, creditReceipt, documentFor, keepBookingReceipt } from "./documents";
import type { DisputeEvent } from "./gateways/types";
import { fromMinor, toMinor } from "./payment-settlement";
import { region } from "./region";

/** Only converted pages use these additional fences; ordinary payments are unchanged. */
export async function recruitmentRefundBlocked(paymentId: number): Promise<boolean> {
  return !!await getDb().prepare(`SELECT 1 FROM online_payments p JOIN payment_disputes d ON d.payment_id = p.id
    WHERE p.id = ? AND p.recruitment_checkout = 1 AND (d.outcome IS NULL OR d.recruitment_review_reason IS NOT NULL) LIMIT 1`).get(paymentId);
}

/** Unapplied known pages do not reserve booking money; ambiguous or applied disputes do. */
export async function recruitmentCollectionBlocked(bookingId: number): Promise<boolean> {
  return !!await getDb().prepare(`SELECT 1 FROM online_payment_bookings pb JOIN online_payments p ON p.id = pb.payment_id
    JOIN payment_disputes d ON d.payment_id = p.id
    WHERE pb.booking_id = ? AND p.recruitment_checkout = 1 AND
      (d.recruitment_review_reason IS NOT NULL OR (d.outcome IS NULL AND (p.recruitment_applied_amount IS NULL OR p.recruitment_applied_amount > 0))) LIMIT 1`).get(bookingId);
}

interface ConvertedPayment {
  id: number; status: string; amount: number; received_amount: number | null;
  refund_due: number; refunded: number; recruitment_applied_amount: number | null;
  deposit: number; paid_at: string | null;
}
interface DisputeRow {
  id: number; payment_id: number; amount: number; outcome: "won" | "lost" | null;
  recruitment_amount_verified: boolean | null; recruitment_reported_currency: string | null;
  recruitment_reported_minor: number | string | null; recruitment_review_reason: string | null;
}
export interface ConvertedDisputeResult {
  found: boolean;
  opened: boolean;
  decided: "won" | "lost" | null;
  review: boolean;
  /** Changed review state; used to alert staff once, outside the transaction. */
  reviewChanged: boolean;
}

const noMatch: ConvertedDisputeResult = { found: false, opened: false, decided: null, review: false, reviewChanged: false };

/**
 * Only a verified, positive minor-unit amount in the install currency may
 * change money. Unknown allocation (including pre-migration staged records),
 * a prior/refund-in-flight conflict, or a contradictory terminal event is a
 * durable review case. We do not use a linked booking as proof of payment.
 */
export async function recordConvertedDispute(paymentId: number, event: DisputeEvent): Promise<ConvertedDisputeResult> {
  const db = getDb();
  const minor = Number.isSafeInteger(event.amountMinor) && event.amountMinor > 0 && event.amountMinor <= 999999999999
    ? event.amountMinor : null;
  const currency = typeof event.currency === "string" && /^[a-z]{3}$/i.test(event.currency) ? event.currency.toUpperCase() : null;
  const verified = minor !== null && currency === region().currency.code;
  const amount = verified ? fromMinor(minor!) : 0;
  return withTransaction(async () => {
    // Same order as converted settlement, cancellation and the counter.
    await db.prepare(`SELECT b.id FROM bookings b JOIN online_payment_bookings pb ON pb.booking_id = b.id
      WHERE pb.payment_id = ? ORDER BY b.id FOR UPDATE OF b`).all(paymentId);
    const payment = await db.prepare("SELECT * FROM online_payments WHERE id = ? AND recruitment_checkout = 1 FOR UPDATE").get(paymentId) as ConvertedPayment | undefined;
    if (!payment) return noMatch;
    const inserted = await db.prepare(`INSERT INTO payment_disputes (payment_id, provider_dispute_id, amount, reason, status, due_by,
      recruitment_amount_verified, recruitment_reported_currency, recruitment_reported_minor)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (provider_dispute_id) DO NOTHING RETURNING id`)
      .get(paymentId, event.disputeId, amount, event.reason, event.status, event.dueBy, verified, currency, minor);
    const row = await db.prepare("SELECT * FROM payment_disputes WHERE provider_dispute_id = ? FOR UPDATE").get(event.disputeId) as DisputeRow | undefined;
    if (!row || row.payment_id !== paymentId) return noMatch;
    const opened = !!inserted;
    let review = row.recruitment_review_reason;
    const beforeReview = review;
    const sameEvidence = row.recruitment_amount_verified === verified && row.recruitment_reported_currency === currency &&
      (row.recruitment_reported_minor == null ? minor === null : Number(row.recruitment_reported_minor) === minor);
    // A terminal outcome is monotonic. Ignore ordinary stale "open" updates;
    // a changed terminal outcome/amount is flagged, never applied again.
    if (row.outcome !== null) {
      if (event.outcome !== null && (event.outcome !== row.outcome || !sameEvidence)) {
        review = review ?? "contradictory_terminal";
        await db.prepare("UPDATE payment_disputes SET recruitment_review_reason = ?, updated_at = datetime('now') WHERE id = ?").run(review, row.id);
      }
      return { found: true, opened: false, decided: null, review: !!review, reviewChanged: review !== beforeReview };
    }
    if (!verified) review = review ?? "unverified_amount_or_currency";
    if (!opened && !sameEvidence) review = review ?? "changed_dispute_evidence";
    let reversed = 0;
    if (event.outcome === "lost" && !review) {
      const result = await reconcileLoss(payment, minor!);
      review = result.review;
      reversed = result.reversed;
    }
    await db.prepare(`UPDATE payment_disputes SET status = ?, due_by = COALESCE(?, due_by), outcome = ?,
      recruitment_review_reason = ?, recruitment_reconciled_amount = ?, updated_at = datetime('now')
      WHERE id = ? AND payment_id = ?`).run(event.status, event.dueBy, event.outcome, review, fromMinor(reversed), row.id, paymentId);
    return { found: true, opened, decided: event.outcome, review: !!review, reviewChanged: review !== beforeReview };
  });
}

async function reconcileLoss(p: ConvertedPayment, lost: number): Promise<{ review: string | null; reversed: number }> {
  const db = getDb();
  const review = (reason: string) => ({ review: reason, reversed: 0 });
  const gross = toMinor(p.amount), due = toMinor(p.refund_due), refunded = toMinor(p.refunded);
  if (p.status !== "paid" || p.received_amount == null || toMinor(p.received_amount) !== gross || p.recruitment_applied_amount == null)
    return review("unknown_settlement");
  const applied = toMinor(p.recruitment_applied_amount);
  if (lost > gross - refunded || applied > gross) return review("overlapping_return");
  // Do not guess whether an in-flight refund went through or allocate bank
  // losses against unasked gateway money that has not been reconciled.
  if (await db.prepare(`SELECT 1 FROM online_refunds WHERE payment_id = ? AND failed_at IS NULL AND (pending = 1 OR provider_ref LIKE 'claim:%')`).get(p.id) ||
      await db.prepare("SELECT 1 FROM gateway_refunds WHERE payment_id = ? AND unasked_left > 0").get(p.id))
    return review("refund_in_flight_or_unmatched");
  if (await db.prepare("SELECT 1 FROM payment_disputes WHERE payment_id = ? AND recruitment_review_reason IS NOT NULL LIMIT 1").get(p.id))
    return review("earlier_dispute_review");
  // Prefer the outstanding, never-applied portion. It is already owed back;
  // the bank returning it must not change a legitimate sale or a receipt.
  const unappliedLeft = Math.max(0, gross - applied - refunded);
  if (lost <= unappliedLeft && lost <= due - refunded) {
    await db.prepare("UPDATE online_payments SET refunded = refunded + ? WHERE id = ?").run(fromMinor(lost), p.id);
    return { review: null, reversed: lost };
  }
  // Only auto-reverse a whole, exact, clean applied payment. Partial losses,
  // mixed excess/cancellation, changed sales, and ambiguous funding remain
  // explicit reconciliation cases. Booking capacity is never automatically
  // released or re-held upon a bank dispute.
  if (applied <= 0 || lost !== applied || applied !== gross || refunded !== 0 || due !== 0)
    return review("mixed_or_partial_applied_loss");
  const links = await db.prepare(`SELECT b.id, b.status, b.payment_status, b.paid_via, b.paid_at, b.hold_until,
      b.total_price::float AS total_price, b.shares_paid::float AS shares_paid, b.deposit_paid::float AS deposit_paid,
      b.recruitment_full_payment_id, b.recruitment_deposit_payment_id, b.recruitment_resale_deadline
    FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id WHERE pb.payment_id = ?`).all(p.id) as {
      id: number; status: string; payment_status: string; paid_via: string | null; paid_at: string | null; hold_until: string | null;
      total_price: number; shares_paid: number; deposit_paid: number; recruitment_full_payment_id: number | null;
      recruitment_deposit_payment_id: number | null; recruitment_resale_deadline: string | null;
    }[];
  const b = links[0];
  if (links.length !== 1 || b.status !== "confirmed" || b.hold_until !== null || b.recruitment_resale_deadline == null)
    return review("booking_changed_or_erased");
  const deposit = p.deposit === 1;
  if (deposit ? b.recruitment_deposit_payment_id !== p.id || b.payment_status !== "unpaid" ||
      toMinor(b.deposit_paid) !== applied || toMinor(b.shares_paid) !== applied || toMinor(b.total_price) <= applied
    : b.recruitment_full_payment_id !== p.id || b.payment_status !== "paid" || b.paid_via !== "online" ||
      b.paid_at !== p.paid_at || toMinor(b.total_price - b.shares_paid) !== applied)
    return review("booking_payment_changed");
  const source = deposit ? `payment:${p.id}` : `booking-paid:${b.id}:${p.id}`;
  try {
    // A nested transaction/savepoint prevents a newly-created receipt from
    // escaping if a pre-existing credit or changed sale makes the reversal
    // ambiguous. Database errors still abort/retry the outer transaction.
    await db.transaction(async () => {
      const existing = await documentFor(source);
      if (!deposit) {
        const sale = await bookingSale(b.id);
        if (!sale || toMinor(sale.total) !== applied) throw new Error("CONVERTED_DISPUTE_REVIEW");
      }
      const receipt = existing ?? (!deposit ? await keepBookingReceipt(b.id, source, b.paid_at) : null);
      if (!receipt || toMinor(receipt.total) !== applied) throw new Error("CONVERTED_DISPUTE_REVIEW");
      if (await db.prepare("SELECT 1 FROM receipts WHERE credits_id = ? LIMIT 1").get(receipt.id)) throw new Error("CONVERTED_DISPUTE_REVIEW");
      const credit = await creditReceipt(source, "receipt.why.disputed");
      if (!credit || toMinor(credit.total) !== applied) throw new Error("CONVERTED_DISPUTE_REVIEW");
      if (deposit) {
        await db.prepare("UPDATE bookings SET shares_paid = 0, deposit_paid = 0, recruitment_deposit_payment_id = NULL WHERE id = ?").run(b.id);
      } else {
        await db.prepare(`UPDATE bookings SET payment_status = 'unpaid', paid_via = NULL, paid_at = NULL, paid_by = NULL, paid_by_name = NULL,
          recruitment_full_payment_id = NULL WHERE id = ?`).run(b.id);
      }
      await db.prepare("UPDATE online_payments SET refunded = amount, refund_due = amount WHERE id = ?").run(p.id);
    })();
  } catch (err) {
    if (err instanceof Error && err.message === "CONVERTED_DISPUTE_REVIEW") return review("receipt_or_sale_changed");
    throw err;
  }
  return { review: null, reversed: lost };
}
