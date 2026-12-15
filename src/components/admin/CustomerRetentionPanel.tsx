"use client";

import { retentionRate, MIN_RETENTION_SAMPLE, type CustomerRetention } from "@/lib/customer-retention";
import { intlTag } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

export function CustomerRetentionPanel({ retention: r }: { retention: CustomerRetention }) {
  const t = useStaffT();
  const pct = (n: number) => n.toLocaleString(intlTag(t.locale), { style: "percent", maximumFractionDigits: 1 });
  const rate = retentionRate(r.retained, r.previousCustomers);
  const month = (date: string) => new Date(date + "T00:00:00Z").toLocaleDateString(intlTag(t.locale), { month: "short", year: "numeric", timeZone: "UTC" });
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3 space-y-4" data-testid="customer-retention">
      <div>
        <h4 className="text-sm font-semibold">{t("rpt.retention.title")}</h4>
        <p className="mt-1 text-xs text-slate-500">{t("rpt.retention.periods", { prevFrom: r.previous.from, prevTo: r.previous.to, from: r.current.from, to: r.current.to })}</p>
        <p className="mt-2 text-sm tabular-nums">{t("rpt.retention.overlap", { retained: r.retained, previous: r.previousCustomers })}</p>
        {rate !== null ? (
          <div className="mt-1 flex items-center gap-3">
            <div className="h-2 flex-1 bg-slate-100" aria-hidden="true"><div className="h-full bg-brand-600" style={{ width: rate * 100 + "%" }} /></div>
            <strong className="tabular-nums text-sm">{pct(rate)}</strong>
          </div>
        ) : <p className="mt-1 text-xs text-slate-500">{t("rpt.retention.small", { n: MIN_RETENTION_SAMPLE })}</p>}
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div><dt className="text-xs text-slate-500">{t("rpt.retention.notReturned")}</dt><dd className="font-semibold tabular-nums">{r.previousCustomers - r.retained}</dd></div>
          <div><dt className="text-xs text-slate-500">{t("rpt.retention.notInPrior")}</dt><dd className="font-semibold tabular-nums">{r.currentCustomers - r.retained}</dd></div>
        </dl>
        <p className="mt-2 text-xs text-slate-500">{t("rpt.retention.note")}</p>
      </div>
      <div className="border-t border-slate-200 pt-3">
        <h4 className="text-sm font-semibold">{t("rpt.retention.cohorts")}</h4>
        <p className="mt-1 text-xs text-slate-500">{t("rpt.retention.cohortNote")}</p>
        <ScrollRegion label={t("rpt.retention.cohorts")} className="mt-2">
          <table className="w-full min-w-[420px] text-sm tabular-nums">
            <caption className="sr-only">{t("rpt.retention.cohorts")}</caption>
            <thead><tr className="border-b border-slate-200 text-xs text-slate-500">
              <th scope="col" className="py-2 text-left">{t("rpt.retention.firstMonth")}</th>
              <th scope="col" className="py-2 text-right">{t("rpt.retention.acquired")}</th>
              <th scope="col" className="py-2 text-right">{t("rpt.retention.followMonth")}</th>
              <th scope="col" className="py-2 text-right">{t("rpt.retention.rate")}</th>
            </tr></thead>
            <tbody>{r.cohorts.map((c) => {
              const value = retentionRate(c.returned, c.acquired);
              return <tr key={c.from} className="border-b border-slate-100 last:border-0">
                <th scope="row" className="py-2 text-left font-medium">{month(c.from)}</th>
                <td className="py-2 text-right">{c.acquired}</td>
                <td className="py-2 text-right">{c.returned}</td>
                <td className="py-2 pl-3 text-right">
                  {value === null ? "—" : <div className="flex items-center justify-end gap-2">
                    <div className="h-2 w-16 bg-slate-100" aria-hidden="true"><div className="h-full bg-brand-600" style={{ width: value * 100 + "%" }} /></div>
                    <span className="w-12">{pct(value)}</span>
                  </div>}
                </td>
              </tr>;
            })}</tbody>
          </table>
        </ScrollRegion>
        <p className="mt-2 text-xs text-slate-500">{t("rpt.retention.small", { n: MIN_RETENTION_SAMPLE })}</p>
      </div>
    </section>
  );
}
