import { getDb, withTransaction } from "./db";
import { region } from "./region";

/** All monetary fields are in the allocation currency's minor units.
 * refundDue is the cumulative ledger obligation; refunded includes claims,
 * and is not necessarily money already delivered by the provider.
 */
export interface ReplacementReversalFacts {
  originalPaid: number;
  originalRefundDue: number;
  originalRefunded: number;
  replacementPaid: number;
  replacementRefundDue: number;
  replacementRefunded: number;
  bookingPrice: number;
  countedBookingAmount: number;
  bookingConfirmed: boolean;
  bookingPaid: boolean;
  disputeOpen: boolean;
}

export type ReplacementReversalReview =
  | { ok: false; reason: "invalid_ledger" }
  | {
      ok: true;
      originalProtectedRefund: number;
      originalRecordedRefundDue: number;
      originalUnrecordedObligation: number;
      originalRecordedOutstanding: number;
      replacementLostContribution: number;
      replacementRecordedOutstanding: number;
      hostOutstanding: number | null;
      requiresReview: boolean;
    };

/**
 * Once the allocation is committed, the original player keeps the earned
 * refund even if the replacement leaves, is removed, fails to attend or
 * disputes their payment. The replacement has their own ordinary refund
 * entitlement. Never add the historical funding loss to the current booking
 * balance again: shareOwedBack/dispute accounting owns that adjustment.
 *
 * This is a read-only diagnostic, not a refund, new charge, or clawback.
 * A no-show alone has no financial consequence here.
 */
export function assessReplacementReversal(f: ReplacementReversalFacts): ReplacementReversalReview {
  const amounts = [f.originalPaid, f.originalRefundDue, f.originalRefunded,
    f.replacementPaid, f.replacementRefundDue, f.replacementRefunded,
    f.bookingPrice, f.countedBookingAmount];
  if (amounts.some(v => !Number.isSafeInteger(v) || v < 0) ||
      f.originalPaid === 0 || f.replacementPaid === 0 || f.bookingPrice === 0 ||
      f.originalRefundDue > f.originalPaid || f.originalRefunded > f.originalRefundDue ||
      f.replacementRefundDue > f.replacementPaid || f.replacementRefunded > f.replacementRefundDue ||
      f.countedBookingAmount > f.bookingPrice)
    return { ok: false, reason: "invalid_ledger" };

  const originalUnrecordedObligation = f.originalPaid - f.originalRefundDue;
  return {
    ok: true,
    originalProtectedRefund: f.originalPaid,
    originalRecordedRefundDue: f.originalRefundDue,
    originalUnrecordedObligation,
    originalRecordedOutstanding: f.originalRefundDue - f.originalRefunded,
    replacementLostContribution: f.replacementRefundDue,
    replacementRecordedOutstanding: f.replacementRefundDue - f.replacementRefunded,
    hostOutstanding: !f.bookingConfirmed ? null : f.bookingPaid ? 0 : f.bookingPrice - f.countedBookingAmount,
    requiresReview: originalUnrecordedObligation > 0 || f.replacementRefundDue > 0 || f.disputeOpen,
  };
}

type ReversalRow = {
  currency: string; original_paid_minor: number; replacement_paid_minor: number;
  original_amount: number; original_due: number; original_refunded: number;
  replacement_amount: number; replacement_due: number; replacement_refunded: number;
  total_price: number; shares_paid: number; booking_status: string; payment_status: string;
  dispute_open: boolean;
};

/** Internal diagnostic only. Do not expose raw payment data to a host or
 * customer. All values come from a single transaction snapshot, never from
 * a caller's proposed financial amounts. No writes, no settlement hook.
 */
export async function reviewReplacementReversal(gameId: number, allocationId: number): Promise<ReplacementReversalReview | null> {
  return withTransaction(async () => {
    const row = (await getDb().prepare(
      `SELECT a.currency, a.original_paid_minor, a.replacement_paid_minor,
              o.amount::float AS original_amount, o.refund_due::float AS original_due, o.refunded::float AS original_refunded,
              r.amount::float AS replacement_amount, r.refund_due::float AS replacement_due, r.refunded::float AS replacement_refunded,
              b.total_price::float AS total_price, b.shares_paid::float AS shares_paid, b.status AS booking_status, b.payment_status,
              EXISTS (SELECT 1 FROM payment_disputes d WHERE d.payment_id IN (o.id, r.id) AND d.outcome IS NULL) AS dispute_open
         FROM game_replacement_refund_allocations a
         JOIN open_games g ON g.id = a.game_id JOIN bookings b ON b.id = g.booking_id
         JOIN online_payments o ON o.id = a.original_payment_id
         JOIN online_payments r ON r.id = a.replacement_payment_id
        WHERE a.id = ? AND a.game_id = ?`
    ).get(allocationId, gameId)) as ReversalRow | undefined;
    if (!row) return null;
    const { code, minorUnits } = region().currency;
    const minor = (amount: number) => Math.round(Number(amount) * 10 ** minorUnits);
    if (row.currency !== code || minor(row.original_amount) !== Number(row.original_paid_minor) ||
        minor(row.replacement_amount) !== Number(row.replacement_paid_minor))
      return { ok: false, reason: "invalid_ledger" };
    return assessReplacementReversal({
      originalPaid: Number(row.original_paid_minor), originalRefundDue: minor(row.original_due),
      originalRefunded: minor(row.original_refunded), replacementPaid: Number(row.replacement_paid_minor),
      replacementRefundDue: minor(row.replacement_due), replacementRefunded: minor(row.replacement_refunded),
      bookingPrice: minor(row.total_price), countedBookingAmount: minor(row.shares_paid),
      bookingConfirmed: row.booking_status === "confirmed", bookingPaid: row.payment_status === "paid",
      disputeOpen: Boolean(row.dispute_open),
    });
  });
}
