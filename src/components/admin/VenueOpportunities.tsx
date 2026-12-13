"use client";

import { useEffect, useState } from "react";
import type { VenueReport } from "@/lib/reports";
import { venueOpportunities, opportunityScenario, opportunityPromoWindow } from "@/lib/report-visuals";
import { intlTag, money } from "@/lib/region";
import { addDays, dayOfWeek, formatHour } from "@/lib/time";
import { useStaffT } from "./StaffLanguage";
import { useStaffMay } from "./StaffMay";
import { OperationalReview } from "./OperationalReview";

export function VenueOpportunities({ report, today, onHistory }: { report: VenueReport; today: string; onHistory: () => void }) {
  const t = useStaffT();
  const [extra, setExtra] = useState("0");
  const [price, setPrice] = useState("0");
  const range = { from: report.from, to: report.to };
  const may = useStaffMay();
  const insights = venueOpportunities(report.byWeekdayHour ?? [], range, today, report.opportunityEvidence);
  // Device-local preferences only; no customer data, no server-side mutation.
  const storageKey = `mysenam:opportunity:v1:${report.venueId}:${range.from}:${range.to}`;
  const [hidden, setHidden] = useState<Record<string, number>>({});
  useEffect(() => {
    try {
      const value: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}");
      if (value && typeof value === "object" && !Array.isArray(value)) {
        setHidden(Object.fromEntries(Object.entries(value).filter(([k, expiry]) => /^(low|high):[0-6]:\d+$/.test(k) && typeof expiry === "number" && Number.isFinite(expiry) && expiry > Date.now())));
      } else setHidden({});
    } catch { setHidden({}); }
  }, [storageKey]);
  const idOf = (i: typeof insights[number]) => `${i.kind}:${i.cell.weekday}:${i.cell.hour}`;
  const visible = insights.filter((i) => hidden[idOf(i)] === undefined);
  const saveHidden = (value: Record<string, number>) => {
    setHidden(value);
    try { window.localStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* still hidden for this view */ }
  };
  const low = visible.find((i) => i.kind === "low");
  const number = (n: number) => n.toLocaleString(intlTag(t.locale), { maximumFractionDigits: 2 });
  const validScenario = low && extra.trim() !== "" && price.trim() !== "" && Number.isFinite(Number(extra)) && Number.isFinite(Number(price)) && Number(extra) >= 0 && Number(extra) <= low.unsoldHours && Number(price) >= 0 && Number.isFinite(Number(extra) * Number(price) * 100);
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="venue-opportunities">
      <h3 className="text-sm font-semibold">{t("rpt.viz.opportunities")}</h3>
      {report.operationalOpportunities && <OperationalReview review={report.operationalOpportunities} venueId={report.venueId} />}
      <p className="mt-3 text-xs text-slate-500">{t("rpt.viz.evidence", range)}</p>
      {report.opportunityEvidence !== undefined && <p className="mt-1 text-xs text-slate-500">{t("rpt.opp.threshold")}</p>}
      {insights.length !== visible.length && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span>{t("rpt.opp.hidden", { n: insights.length - visible.length })}</span><button type="button" className="text-brand-700 underline" onClick={() => saveHidden({})}>{t("rpt.opp.restore")}</button></div>}
      {!insights.length ? (
        <div className="mt-3 text-sm text-slate-600">
          <p>{t("rpt.viz.noOpportunity")}</p>
          <button type="button" onClick={onHistory} className="mt-2 rounded-md border border-slate-300 px-3 py-2 font-medium text-brand-700">{t("rpt.viz.history")}</button>
        </div>
      ) : (
        <div className="mt-3 divide-y divide-slate-200">
          {visible.map((i) => {
            const day = new Date(Date.UTC(2024, 0, 1 + i.cell.weekday)).toLocaleDateString(intlTag(t.locale), { weekday: "long", timeZone: "UTC" });
            const hour = formatHour(i.cell.hour % 24, t.locale);
            const nextDate = addDays(today, (i.cell.weekday - (dayOfWeek(today) + 6) % 7 + 7) % 7);
            const schedule = `/admin?tab=schedule&venue=${report.venueId}&date=${nextDate}`;
            const pricing = `/admin?tab=courts&venue=${report.venueId}`;
            const promo = opportunityPromoWindow(i.cell.weekday, i.cell.hour);
            const promoHref = `/admin?tab=credit&venue=${report.venueId}&oppDay=${i.cell.weekday}&oppHour=${i.cell.hour}#venue-promotions`;
            return (
              <article key={i.kind} className="py-3 first:pt-0">
                <h4 className="font-semibold text-sm">{t(i.kind === "low" ? "rpt.viz.low" : "rpt.viz.high", { day, hour })}</h4>
                <p className="mt-1 text-sm tabular-nums">{t("rpt.viz.observation", { pct: number(i.fraction * 100), booked: number(i.cell.bookedHours), open: number(i.cell.openHours) })}</p>
                {i.cell.hour >= 24 && <p className="mt-1 text-xs text-slate-500">{t("rpt.opp.overnight")}</p>}
                {i.evidence && <p className="mt-1 text-xs text-slate-600">{t("rpt.opp.recurrence", { n: i.kind === "low" ? i.evidence.lowDates : i.evidence.highDates, total: i.evidence.openDates })}</p>}
                <p className="mt-1 text-sm text-slate-600">{t(i.kind === "low" ? "rpt.viz.lowAction" : "rpt.viz.highAction")}</p>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-medium">
                  <a className="text-brand-700 underline" href={schedule}>{t("rpt.opp.schedule")}</a>
                  {may("courtChange") && <a className="text-brand-700 underline" href={pricing}>{t("rpt.opp.pricing")}</a>}
                  {i.kind === "low" && i.evidence && promo && may("promos") && <a className="text-brand-700 underline" href={promoHref}>{t("rpt.opp.promo")}</a>}
                  <button type="button" className="text-slate-600 underline" onClick={() => saveHidden({ ...hidden, [idOf(i)]: Date.now() + 7 * 86400000 })}>{t("rpt.opp.snooze")}</button>
                </div>
              </article>
            );
          })}
          {low && (
            <div className="pt-3">
              <h4 className="text-sm font-semibold">{t("rpt.viz.scenario")}</h4>
              <p className="mt-1 text-xs text-slate-600">{t("rpt.viz.unsold", { n: number(low.unsoldHours) })}</p>
              <div className="mt-2 flex flex-wrap gap-3">
                <label className="flex flex-col gap-1 text-xs">{t("rpt.viz.extraHours")}<input type="number" min="0" max={low.unsoldHours} step="any" value={extra} onChange={(e) => setExtra(e.target.value)} className="w-32 rounded-md border border-slate-300 px-2 py-2 text-sm" /></label>
                <label className="flex flex-col gap-1 text-xs">{t("rpt.viz.hourPrice")}<input type="number" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)} className="w-32 rounded-md border border-slate-300 px-2 py-2 text-sm" /></label>
              </div>
              <p className="mt-2 text-sm font-semibold tabular-nums" aria-live="polite">{validScenario ? t("rpt.viz.scenarioValue", { amount: money(number(opportunityScenario(low.unsoldHours, Number(extra), Number(price)))) }) : t("rpt.viz.invalidScenario")}</p>
              <p className="mt-1 text-xs text-slate-500">{t("rpt.viz.scenarioNote")}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
