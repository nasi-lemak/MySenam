import type { CancelRefund, RefundStatus } from "./payments";
import type { T } from "./i18n";
import { money, shortDate } from "./region";

/** A refund's date as customers' pages and messages write a date, in the reader's language ("Wed, 2 Dec"): never the stored ISO date. */
const day = (t: T, date: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? shortDate(date, t.locale, true) : date);

const PHRASE = { gateway: "mine.refundGateway", credit: "mine.refundCredit", staff: "mine.refundStaff", counter: "rf74.refundCounter" } as const;

/** What a customer is told about money paid online for a booking they cancelled. */
export function refundLines(t: T, refunds: Pick<CancelRefund, "how" | "amount" | "dueBy">[] | undefined): string[] {
  return (refunds ?? []).map((r) =>
    r.how === "staff" && r.dueBy ? t("refund.owedStaff", { amount: money(r.amount), date: day(t, r.dueBy) }) : t(PHRASE[r.how], { amount: money(r.amount) })
  );
}

/** Where a refund stands, for the customer to follow: owed by a date, late, asked of the provider, settling, failed, or made. */
export function refundStatusLine(t: T, r: Pick<RefundStatus, "owed" | "refunded" | "how" | "clock" | "refundedAt"> & { state?: RefundStatus["state"]; refundedOn?: string | null }): { text: string; late: boolean } {
  if (r.state === "processing") return { text: t("refund.processing", { amount: money(r.owed > 0 ? r.owed : r.refunded) }), late: false };
  if (r.owed <= 0) return { text: t("refund.done", { amount: money(r.refunded), date: day(t, r.refundedOn ?? (r.refundedAt ?? "").slice(0, 10)) }), late: false };
  if (r.state === "requested") return { text: t("refund.requested", { amount: money(r.owed) }), late: false };
  if (r.state === "failed") return { text: t("refund.failed", { amount: money(r.owed) }), late: true };
  if (r.how !== "staff") return { text: t("refund.owedGateway", { amount: money(r.owed) }), late: false };
  if (r.clock?.overdue) return { text: t("refund.overdue", { amount: money(r.owed), date: day(t, r.clock.dueBy) }), late: true };
  return { text: t("refund.owedStaff", { amount: money(r.owed), date: day(t, r.clock?.dueBy ?? "") }), late: false };
}
