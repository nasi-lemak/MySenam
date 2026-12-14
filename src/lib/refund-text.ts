import type { CancelRefund, RefundStatus } from "./payments";
import type { CounterRefundStatus } from "./counter-refunds";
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

/** How it was paid at the counter, in the reader's words; the counter itself where the method was never recorded. */
function counterMethod(t: T, via: string | null): string {
  if (via === "cash" || via === "qr" || via === "transfer" || via === "card") return t(`r9.form.via.${via}`);
  if (via === "online") return t("crf.via.online");
  if (via === "credit") return t("crf.via.credit");
  if (via === "pass") return t("crf.via.pass");
  return t("crf.via.counter");
}

/**
 * What a customer reads of money paid at the counter for a booking (lib/counter-refunds.ts `counterRefundStatus`): a headline
 * that says where it stands, never "refunded" for money only owed; what to do, where anything is to be done; and the figures
 * that exist, each a label and a value. `owed` marks the two states that wait on the venue.
 */
export function counterRefundWords(
  t: T,
  s: CounterRefundStatus,
  venue: string
): { title: string; status: string | null; rows: { label: string; value: string }[]; owed: boolean } {
  const date = (d: string | null) => (d ? day(t, d) : "");
  const rows: { label: string; value: string }[] = [];
  if (s.paid > 0) rows.push({ label: s.state === "nothing" ? t("crf.paidAny") : t("crf.paid"), value: `${money(s.paid)} · ${counterMethod(t, s.via)}` });
  if (s.retained > 0) rows.push({ label: t("crf.retained"), value: money(s.retained) });
  if (s.refunded > 0)
    rows.push({
      label: t("crf.refundedRow"),
      value: `${t("crf.amountOn", { amount: money(s.refunded), date: date(s.refundedOn) })}${s.refundedVia ? ` · ${counterMethod(t, s.refundedVia)}` : ""}`,
    });
  if (s.credited > 0) rows.push({ label: t("crf.creditedRow", { venue }), value: t("crf.amountOn", { amount: money(s.credited), date: date(s.creditedOn) }) });
  if (s.owed > 0) rows.push({ label: t("crf.owedRow"), value: money(s.owed) });
  if ((s.historicalNotReturned ?? 0) > 0) rows.push({ label: t("crf.notReturned"), value: money(s.historicalNotReturned!) });
  switch (s.state) {
    case "unverified":
      return { title: t("crf.unverified.title"), status: t("crf.unverified.status"), rows, owed: true };
    case "reviewed":
      return { title: t("crf.reviewed.title"), status: t("crf.reviewed.status"), rows, owed: true };
    case "owed":
      return { title: t("crf.owed.title", { amount: money(s.owed) }), status: t("crf.owed.status"), rows, owed: true };
    case "partly":
      return {
        title: t("crf.partly.title", { settled: money(s.refunded + s.credited), amount: money(s.owed) }),
        status: t("crf.partly.status"),
        rows,
        owed: true,
      };
    case "refunded":
      return { title: t("crf.refunded.title", { amount: money(s.refunded), date: date(s.refundedOn) }), status: null, rows, owed: false };
    case "credited":
      return { title: t("crf.credited.title", { amount: money(s.credited), venue, date: date(s.creditedOn) }), status: null, rows, owed: false };
    case "nothing":
      return { title: t("crf.nothing.title"), status: t("crf.nothing.status", { amount: money(s.retained) }), rows, owed: false };
  }
}
