import type { T } from "@/lib/i18n";
import { money } from "@/lib/region";
import type { HostFinancialExposure } from "@/lib/game-financial-exposure";
import "@/lib/phrases/games";

/**
 * The host's money for one game, folded under the players to answer (B290): what is left to pay on the court, in its
 * summary line, and on opening it the court's price, what has been paid towards it, what would be left if those in
 * pay their shares, and the shares paid that a refund would add back. In everyday words, meaning what the figures mean:
 * the booking's own figures as recorded, money paid to the venue (MySenam holds none), and nothing promised.
 */
export function HostFinancialSummary({ t, exposure }: { t: T; exposure: HostFinancialExposure }) {
  const e = exposure;
  const coverage = e.bookingTotal > 0 ? Math.min(100, e.covered / e.bookingTotal * 100) : 100;
  return (
    <details className="mt-3 rounded-lg border border-slate-200 p-3" data-testid="host-financial-summary">
      <summary className="cursor-pointer font-semibold text-slate-900">
        {t("games.finance.title")} · {e.outstanding > 0 ? t("games.finance.left", { amount: money(e.outstanding) }) : t("games.finance.allPaid")}
      </summary>
      <section aria-label={t("games.finance.title")}>
        <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-slate-600">{t("games.finance.total")}</dt><dd className="font-semibold tabular-nums">{money(e.bookingTotal)}</dd></div>
          <div><dt className="text-xs text-slate-600">{t("games.finance.covered")}</dt><dd className="font-semibold tabular-nums">{money(e.covered)}</dd></div>
          <div><dt className="text-xs text-slate-600">{t("games.finance.outstanding")}</dt><dd className="font-semibold tabular-nums">{money(e.outstanding)}</dd></div>
        </dl>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
          <div className="h-full rounded-full bg-brand-600" style={{ width: coverage + "%" }} />
        </div>
        {e.possibleAcceptedContribution > 0 && (
          <dl className="mt-3 space-y-1 border-t border-slate-200 pt-2 text-xs">
            <div className="flex justify-between gap-3"><dt>{t.plural("games.finance.ifPay", e.unpaidAccepted)}</dt><dd className="font-medium tabular-nums">{money(e.possibleAcceptedContribution)}</dd></div>
            <div className="flex justify-between gap-3"><dt>{t("games.finance.estimate")}</dt><dd className="font-medium tabular-nums">{money(e.outstandingIfAcceptedPay)}</dd></div>
          </dl>
        )}
        {e.refundablePlayerShares > 0 && (
          <dl className="mt-2 text-xs">
            <div className="flex justify-between gap-3"><dt>{t("games.finance.refundable")}</dt><dd className="font-medium tabular-nums">{money(e.refundablePlayerShares)}</dd></div>
          </dl>
        )}
        <p className="mt-2 text-xs text-slate-600">{t("games.finance.scope")}</p>
        {(e.outstanding > 0 || e.refundablePlayerShares > 0) && <p className="mt-1 text-xs text-slate-600">{t("games.finance.warning")}</p>}
      </section>
    </details>
  );
}
