"use client";

import type { DemandReport, QueueActivity } from "@/lib/demand-report";
import { intlTag, money } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";

const total = (r: QueueActivity) => r.waiting + r.offered + r.claimed + r.expired + r.cancelled;

export function DemandReportPanel({ demand, venueId }: { demand: DemandReport; venueId: number }) {
  const t = useStaffT();
  const n = (value: number) => value.toLocaleString(intlTag(t.locale), { maximumFractionDigits: 2 });
  const cash = (value: number) => money(value.toLocaleString(intlTag(t.locale), { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const statuses = ["waiting", "offered", "claimed", "expired", "cancelled"] as const;
  const queueTotals = statuses.map((key) => demand.queues.reduce((sum, row) => sum + row[key], 0));
  const count = queueTotals.reduce((sum, value) => sum + value, 0);
  const max = Math.max(1, ...demand.promotions.map((p) => p.bookings));
  const candidate = demand.queues.find((r) => r.expired >= 5 && r.expiredDates >= 3 && r.lastExpiredDate);
  return <section className="space-y-4" data-testid="demand-report">
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold">{t("rpt.demand.promotions")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("rpt.demand.promoNote")}</p>
      {!demand.promotions.length ? <p className="mt-3 text-sm text-slate-500">{t("rpt.demand.noPromos")}</p> : <>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[460px] text-sm tabular-nums">
            <thead><tr className="border-b border-slate-200 text-xs text-slate-500">
              <th scope="col" className="py-2 text-left">{t("rpt.demand.code")}</th>
              <th scope="col" className="py-2 text-right">{t("rpt.demand.bookings")}</th>
              <th scope="col" className="py-2 text-right">{t("rpt.demand.discount")}</th>
              <th scope="col" className="py-2 text-right">{t("rpt.demand.bookedValue")}</th>
            </tr></thead>
            <tbody>{demand.promotions.map((p) => <tr key={p.id} className="border-b border-slate-100 last:border-0">
              <th scope="row" className="py-2 text-left font-medium break-all">{p.code}</th>
              <td className="py-2 pl-3 text-right"><div className="flex items-center justify-end gap-2">
                <div className="h-2 w-14 bg-slate-100" aria-hidden="true"><div className="h-full bg-brand-600" style={{ width: p.bookings / max * 100 + "%" }} /></div>
                {n(p.bookings)}
              </div></td>
              <td className="py-2 pl-3 text-right">{cash(p.discount)}</td>
              <td className="py-2 pl-3 text-right">{cash(p.bookedValue)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {demand.promotionCount > demand.promotions.length && <p className="mt-2 text-xs text-slate-500">{t("rpt.demand.topCodes", { shown: demand.promotions.length, total: demand.promotionCount })}</p>}
      </>}
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold">{t("rpt.demand.queues")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("rpt.demand.queueNote")}</p>
      {count === 0 ? <p className="mt-3 text-sm text-slate-500">{t("rpt.demand.noQueues")}</p> : <>
        <div className="mt-3 space-y-2">{statuses.map((key, i) => <div key={key} className="grid grid-cols-[7rem_minmax(0,1fr)_3rem] items-center gap-2 text-xs tabular-nums">
          <span>{t(`rpt.demand.${key}`)}</span>
          <div className="h-2 bg-slate-100" aria-hidden="true"><div className={"h-full " + (key === "expired" ? "bg-amber-600" : key === "claimed" ? "bg-brand-600" : "bg-slate-400")} style={{ width: queueTotals[i] / count * 100 + "%" }} /></div>
          <span className="text-right">{n(queueTotals[i])}</span>
        </div>)}</div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[600px] text-xs tabular-nums">
            <caption className="sr-only">{t("rpt.demand.queues")}</caption>
            <thead><tr className="border-b border-slate-200 text-slate-500">
              <th scope="col" className="py-2 text-left">{t("rpt.demand.resource")}</th>
              {statuses.map((key) => <th key={key} scope="col" className="py-2 px-1 text-right">{t(`rpt.demand.${key}`)}</th>)}
              <th scope="col" className="py-2 text-right">{t("rpt.demand.total")}</th>
            </tr></thead>
            <tbody>{demand.queues.map((r) => <tr key={r.courtId + ":" + r.kind} className="border-b border-slate-100 last:border-0">
              <th scope="row" className="py-2 text-left font-medium">{r.courtName}<span className="block font-normal text-slate-500">{t(r.kind === "class" ? "rpt.demand.class" : "rpt.demand.slot")}</span></th>
              {statuses.map((key) => <td key={key} className="py-2 px-1 text-right">{n(r[key])}</td>)}
              <td className="py-2 text-right">{n(total(r))}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {candidate && <div className="mt-4 border-t border-slate-200 pt-3 text-sm">
          <p className="font-medium">{t("rpt.demand.investigate")}</p>
          <p className="mt-1 text-xs text-slate-600">{t("rpt.demand.evidence", { resource: candidate.courtName, entries: candidate.expired, dates: candidate.expiredDates })}</p>
          <a className="mt-2 inline-block text-xs text-brand-700 underline" href={`/admin?tab=schedule&venue=${venueId}&date=${candidate.lastExpiredDate}`}>{t("rpt.demand.review")}</a>
        </div>}
      </>}
    </div>
  </section>;
}
