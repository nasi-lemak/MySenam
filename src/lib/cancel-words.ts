import type { T } from "./i18n";
import { money } from "./region";
import type { CancelRefund, RefundStatus } from "./payments";
import type { CustomerCancelPreview } from "./counter-refunds";

/**
 * What My Booking says about the money on a booking being cancelled, or cancelled already (browser-safe, pure):
 * the confirm before a customer cancels, from the figures the cancellation will use (`previewCustomerCancel`), and
 * the booking's total once it is cancelled, which no longer reads "✓ paid" as if nothing had happened.
 */

/**
 * The question asked before cancelling. A late cancellation with nothing kept but a strike, and a court given back with
 * all of it kept, keep their own words (they already say what happens); otherwise it says what goes back and what is
 * kept, or that nothing was paid. Without a preview (it could not be read), the plain question.
 */
export function cancelConfirmText(
  t: T,
  opts: { preview: CustomerCancelPreview | null; strike: boolean; giveBack: boolean; askLate: boolean; keepPercent: number | null }
): string {
  const { preview: p } = opts;
  if (opts.strike) return t("mine.lateStrikeConfirm");
  if (opts.askLate && opts.giveBack) return t("q8a.giveBackConfirm");
  // On a company or school account nothing was paid by the customer to come back: the plain question.
  if (!p || p.how === "account") return opts.askLate ? t("mine.lateCancelConfirm", { pct: opts.keepPercent ?? 0 }) : t("mine.cancelConfirm");
  if (p.late && p.kept > 0 && p.refund > 0) return t("mine.lateCancelConfirmAmounts", { kept: money(p.kept), amount: money(p.refund) });
  if (p.late && p.kept > 0) return t("q8a.giveBackConfirm");
  if (p.refund > 0) return t("mine.cancelConfirmRefund", { amount: money(p.refund) });
  return t("mine.cancelConfirmNothing");
}

/**
 * A paid booking's total on My Booking once it is cancelled: refunded, a refund owed, kept by the venue, or (none of
 * those known) cancelled. `refunds` are the online refunds as looked up; `justCancelled` what the cancellation said.
 */
export function cancelledPaidLine(
  t: T,
  amount: number,
  opts: { refunds?: Pick<RefundStatus, "owed" | "refunded">[]; justCancelled?: Pick<CancelRefund, "how">[]; kept?: number | null }
): string {
  const refunds = opts.refunds ?? [];
  if (refunds.length > 0)
    return refunds.every((r) => r.owed <= 0 && r.refunded > 0) ? t("mine.paidRefunded", { amount }) : t("mine.paidRefundOwed", { amount });
  const just = opts.justCancelled ?? [];
  if (just.length > 0) return just.every((r) => r.how === "credit") ? t("mine.paidRefunded", { amount }) : t("mine.paidRefundOwed", { amount });
  if ((opts.kept ?? 0) > 0) return t("mine.paidKept", { amount });
  return t("mine.paidCancelled", { amount });
}
