/**
 * Proposed replacement-funded refund accounting, not a live policy.
 * No checkout, entitlement, refund, database mutation or activation is performed here.
 * The future caller must supply independently verified, locked ledger facts.
 */
export interface ReplacementRefundFacts {
  /** One explicit vacancy, one distinct replacement, same game and booking. */
  sameGameAndBooking: boolean;
  distinctReservations: boolean;
  voluntaryLateDeparture: boolean;
  termsAgreed: boolean;
  bookingConfirmed: boolean;
  courtPaid: boolean;
  beforeStart: boolean;
  /** False for pending, disputed, invalid, duplicate or stale-generation payments. */
  replacementPaymentVerified: boolean;
  /** A single payment must never fund more than one departure. */
  replacementAlreadyAllocated: boolean;
  /** All amounts are whole minor units. Counted booking money excludes refunds already owed. */
  bookingPrice: number;
  countedBeforeReplacement: number;
  originalPaid: number;
  originalRefundDue: number;
  /** Portion of the original payment still counted towards this booking. */
  originalCounted: number;
  /** Actual eligible replacement payment, not the promised price. */
  replacementPaid: number;
}

export type ReplacementRefundPlan =
  | { ok: false; reason: "ineligible" | "invalid_ledger" | "insufficient_replacement" | "overcollection" }
  | {
      ok: true;
      /** Additional refund liability, not a gateway transfer. */
      additionalRefund: number;
      nextOriginalRefundDue: number;
      /** Net new booking contribution after replacing the old retained share. */
      netBookingIncrease: number;
      countedAfterReplacement: number;
      hostOutstandingAfter: number;
    };

/**
 * Conservative full-replacement model: no partial funding, no cross-game
 * credits, no host payout, no collection against a fully paid court (B113).
 * A cheaper replacement cannot promise a full refund. A more expensive
 * replacement may reduce the unpaid court balance but cannot overcollect.
 *
 * The plan is only a financial invariant check. Future settlement must commit
 * the new payment and increase the old refund liability atomically, with
 * unique allocation keys, and handle reversals separately.
 */
export function planReplacementRefund(f: ReplacementRefundFacts): ReplacementRefundPlan {
  if (!f.sameGameAndBooking || !f.distinctReservations || !f.voluntaryLateDeparture ||
      !f.termsAgreed || !f.bookingConfirmed || f.courtPaid || !f.beforeStart ||
      !f.replacementPaymentVerified || f.replacementAlreadyAllocated)
    return { ok: false, reason: "ineligible" };

  const values = [f.bookingPrice, f.countedBeforeReplacement, f.originalPaid,
    f.originalRefundDue, f.originalCounted, f.replacementPaid];
  if (values.some(v => !Number.isSafeInteger(v) || v < 0) ||
      f.bookingPrice <= 0 || f.countedBeforeReplacement > f.bookingPrice ||
      f.originalRefundDue > f.originalPaid ||
      f.originalCounted !== f.originalPaid - f.originalRefundDue ||
      f.originalCounted > f.countedBeforeReplacement || f.originalCounted <= 0 ||
      f.replacementPaid <= 0)
    return { ok: false, reason: "invalid_ledger" };

  const additionalRefund = f.originalCounted;
  if (f.replacementPaid < additionalRefund)
    return { ok: false, reason: "insufficient_replacement" };

  const netBookingIncrease = f.replacementPaid - additionalRefund;
  const countedAfterReplacement = f.countedBeforeReplacement + netBookingIncrease;
  if (!Number.isSafeInteger(countedAfterReplacement) || countedAfterReplacement > f.bookingPrice ||
      f.countedBeforeReplacement >= f.bookingPrice)
    return { ok: false, reason: "overcollection" };

  return { ok: true, additionalRefund, nextOriginalRefundDue: f.originalPaid,
    netBookingIncrease, countedAfterReplacement, hostOutstandingAfter: f.bookingPrice - countedAfterReplacement };
}
