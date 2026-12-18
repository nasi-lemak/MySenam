import type { T } from "@/lib/i18n";
import { money } from "@/lib/region";
import type { HostFinancialExposure } from "@/lib/game-financial-exposure";
import "@/lib/phrases/games";

export function HostFinancialSummary({ t, exposure }: { t: T; exposure: HostFinancialExposure }) {
  const e = exposure;
  const coverage = e.bookingTotal > 0 ? Math.min(100, e.covered / e.bookingTotal * 100) : 100;
  return (
    <section className="mt-3 rounded-lg border border-slate-200 p-3" aria-label={t("games.finance.title")} data-testid="host-financial-summary">
      <h3 className="font-semibold text-slate-900">{t("games.finance.title")}</h3>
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
          <div className="flex justify-between gap-3"><dt>{t("games.finance.ifPay", { n: e.unpaidAccepted })}</dt><dd className="font-medium tabular-nums">{money(e.possibleAcceptedContribution)}</dd></div>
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
  );
}
