import type { T } from "./i18n";
import { money } from "./region";
import type { CancelRefund, RefundStatus } from "./payments";
import type { CounterRefundStatus, CustomerCancelPreview } from "./counter-refunds";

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

/** What a cancellation is asked with: the words for `ConfirmDialog` (components/ui/ConfirmDialog.tsx). */
export interface CancelDialogWords {
  title: string;
  /** The consequences, one sentence each: the money (or pass entry), the time released, the open game called off. */
  body: string[];
  confirmLabel: string;
  cancelLabel: string;
}

/**
 * The cancel dialog on the account page and My Booking (FAM-07, PLY-06): its title, and in its body where the money goes
 * by how it was paid, from the cancellation's own preview (`previewCustomerCancel`): back to the venue's credit at once,
 * the pass entry restored, owed back at the counter, back online, or nothing paid; what the venue keeps of a late one; and
 * the open game it calls off, with how many players are told. Without a preview (it could not be read), what the venue's
 * terms say of a late cancellation, and that the time is released.
 */
export function cancelDialogWords(
  t: T,
  opts: { preview: CustomerCancelPreview | null; strike: boolean; giveBack: boolean; askLate: boolean; keepPercent: number | null; venue?: string | null }
): CancelDialogWords {
  const { preview: p } = opts;
  const body: string[] = [];
  const giveBack = opts.askLate && opts.giveBack;
  if (opts.strike) body.push(t("cxl.strike"));
  else if (giveBack || (p && p.late && p.kept > 0 && p.refund <= 0)) body.push(t("cxl.giveBack"));
  else if (!p || p.how === "account") {
    if (opts.askLate) body.push(t("cxl.latePercent", { pct: opts.keepPercent ?? 0 }));
  } else {
    if (p.late && p.kept > 0) body.push(t("cxl.lateKept", { kept: money(p.kept) }));
    body.push(moneyBack(t, p, opts.venue ?? null));
  }
  if (!giveBack) body.push(t("cxl.released"));
  const game = p?.game ?? null;
  if (game) body.push(game.told === 0 ? t("cxl.gameNobody") : game.told === 1 ? t("cxl.gameOne") : t("cxl.gameMany", { n: game.told }));
  return {
    title: giveBack ? t("cxl.titleGiveBack") : t("cxl.title"),
    body,
    confirmLabel: giveBack ? t("q8a.giveBack") : t("mine.cancelBooking"),
    cancelLabel: t("cxl.keep"),
  };
}

/** Where the money goes back, by how it was paid. A late pass booking's share is the venue's terms, said as such. */
function moneyBack(t: T, p: CustomerCancelPreview, venue: string | null): string {
  if (p.refund <= 0) return t("cxl.back.none");
  const amount = money(p.refund);
  switch (p.how) {
    case "credit":
      return venue ? t("cxl.back.credit", { amount, venue }) : t("cxl.back.creditAny", { amount });
    case "pass":
      return p.late && p.kept > 0 ? t("cxl.back.rest", { amount }) : t("cxl.back.pass");
    case "counter":
      return t("cxl.back.counter", { amount });
    case "online":
      return t("cxl.back.online", { amount });
    default:
      return t("cxl.back.rest", { amount });
  }
}

/**
 * A paid booking's total on My Booking once it is cancelled: refunded, a refund owed, kept by the venue, or (none of
 * those known) cancelled. `refunds` are the online refunds as looked up; `justCancelled` what the cancellation said.
 */
export function cancelledPaidLine(
  t: T,
  amount: number,
  opts: {
    refunds?: Pick<RefundStatus, "owed" | "refunded">[];
    justCancelled?: Pick<CancelRefund, "how">[];
    kept?: number | null;
    /** Money paid at the counter, where it stands (lib/counter-refunds.ts): owed is never said as refunded. */
    counter?: Pick<CounterRefundStatus, "state"> | null;
  }
): string {
  const refunds = opts.refunds ?? [];
  const counter = opts.counter ?? null;
  if (refunds.length > 0 || counter) {
    const owed = refunds.some((r) => !(r.owed <= 0 && r.refunded > 0)) || counter?.state === "owed" || counter?.state === "partly";
    if (owed) return t("mine.paidRefundOwed", { amount });
    if (counter?.state === "unverified" || counter?.state === "reviewed") return t("mine.paidCancelled", { amount });
    if (refunds.length === 0 && counter?.state === "nothing") return t("mine.paidKept", { amount });
    return t("mine.paidRefunded", { amount });
  }
  const just = opts.justCancelled ?? [];
  if (just.length > 0) return just.every((r) => r.how === "credit") ? t("mine.paidRefunded", { amount }) : t("mine.paidRefundOwed", { amount });
  if ((opts.kept ?? 0) > 0) return t("mine.paidKept", { amount });
  return t("mine.paidCancelled", { amount });
}
