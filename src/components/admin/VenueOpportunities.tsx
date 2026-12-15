"use client";

import type { VenueReport } from "@/lib/reports";
import { venueOpportunities, opportunityPromoWindow } from "@/lib/report-visuals";
import { intlTag, shortDate } from "@/lib/region";
import { addDays, dayOfWeek, formatHour } from "@/lib/time";
import { useStaffT } from "./StaffLanguage";
import { useStaffMay } from "./StaffMay";
import { OperationalReview } from "./OperationalReview";

/**
 * What the period's figures say to look at (docs/features/reporting.md#what-to-look-at): the operational reviews (money
 * still owed on dates already played, memberships and passes about to lapse, the next seven days' unbooked floor, a
 * court far below its like), then at most one underused and one full hour of the week, each only past its stated
 * thresholds and with its evidence. Observations with a link to where staff act on them; nothing is changed from here.
 */
export function VenueOpportunities({ report, today, onHistory }: { report: VenueReport; today: string; onHistory: () => void }) {
  const t = useStaffT();
  const range = { from: report.from, to: report.to };
  const may = useStaffMay();
  const insights = venueOpportunities(report.byWeekdayHour ?? [], range, today, report.opportunityEvidence);
  const number = (n: number) => n.toLocaleString(intlTag(t.locale), { maximumFractionDigits: 2 });
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="venue-opportunities">
      <h3 className="text-sm font-semibold">{t("rpt.viz.opportunities")}</h3>
      {report.operationalOpportunities && <OperationalReview review={report.operationalOpportunities} venueId={report.venueId} />}
      <p className="mt-3 text-xs text-slate-500">{t("rpt.viz.evidence", { from: shortDate(range.from, t.locale, true), to: shortDate(range.to, t.locale, true) })}</p>
      {report.opportunityEvidence !== undefined && <p className="mt-1 text-xs text-slate-500">{t("rpt.opp.threshold")}</p>}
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
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-medium">
                  <a className="text-brand-700 underline" href={schedule}>{t("rpt.opp.schedule", { date: shortDate(nextDate, t.locale, true) })}</a>
                  {may("courtChange") && <a className="text-brand-700 underline" href={pricing}>{t("rpt.opp.pricing")}</a>}
                  {i.kind === "low" && i.evidence && promo && may("promos") && <a className="text-brand-700 underline" href={promoHref}>{t("rpt.opp.promo")}</a>}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
