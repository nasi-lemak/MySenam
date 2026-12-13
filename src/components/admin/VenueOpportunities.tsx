"use client";

import { useState } from "react";
import type { VenueReport } from "@/lib/reports";
import { venueOpportunities, opportunityScenario } from "@/lib/report-visuals";
import { intlTag, money } from "@/lib/region";
import { formatHour } from "@/lib/time";
import { useStaffT } from "./StaffLanguage";

export function VenueOpportunities({ report, today, onHistory }: { report: VenueReport; today: string; onHistory: () => void }) {
  const t = useStaffT();
  const [extra, setExtra] = useState("0");
  const [price, setPrice] = useState("0");
  const range = { from: report.from, to: report.to };
  const insights = venueOpportunities(report.byWeekdayHour ?? [], range, today);
  const low = insights.find((i) => i.kind === "low");
  const number = (n: number) => n.toLocaleString(intlTag(t.locale), { maximumFractionDigits: 2 });
  const validScenario = low && extra.trim() !== "" && price.trim() !== "" && Number.isFinite(Number(extra)) && Number.isFinite(Number(price)) && Number(extra) >= 0 && Number(extra) <= low.unsoldHours && Number(price) >= 0 && Number.isFinite(Number(extra) * Number(price) * 100);
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="venue-opportunities">
      <h3 className="text-sm font-semibold">{t("rpt.viz.opportunities")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("rpt.viz.evidence", range)}</p>
      {!insights.length ? (
        <div className="mt-3 text-sm text-slate-600">
          <p>{t("rpt.viz.noOpportunity")}</p>
          <button type="button" onClick={onHistory} className="mt-2 rounded-md border border-slate-300 px-3 py-2 font-medium text-brand-700">{t("rpt.viz.history")}</button>
        </div>
      ) : (
        <div className="mt-3 divide-y divide-slate-200">
          {insights.map((i) => {
            const day = new Date(Date.UTC(2024, 0, 1 + i.cell.weekday)).toLocaleDateString(intlTag(t.locale), { weekday: "long", timeZone: "UTC" });
            const hour = formatHour(i.cell.hour % 24, t.locale);
            return (
              <article key={i.kind} className="py-3 first:pt-0">
                <h4 className="font-semibold text-sm">{t(i.kind === "low" ? "rpt.viz.low" : "rpt.viz.high", { day, hour })}</h4>
                <p className="mt-1 text-sm tabular-nums">{t("rpt.viz.observation", { pct: number(i.fraction * 100), booked: number(i.cell.bookedHours), open: number(i.cell.openHours) })}</p>
                <p className="mt-1 text-sm text-slate-600">{t(i.kind === "low" ? "rpt.viz.lowAction" : "rpt.viz.highAction")}</p>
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
