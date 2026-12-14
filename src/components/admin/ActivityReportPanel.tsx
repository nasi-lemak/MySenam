"use client";

import { ActivityGlyph } from "@/components/Glyph";
import { sportLabel } from "@/lib/i18n";
import { intlTag } from "@/lib/region";
import { formatHour } from "@/lib/time";
import { capacityFraction, type ActivityUse, type HourlyFloorUse, type ProgrammeActivity } from "@/lib/activity-report-math";
import { useStaffT } from "./StaffLanguage";

export function ActivityReportPanel({ activityUse, hourly, programmes }: { activityUse: ActivityUse[]; hourly: HourlyFloorUse[]; programmes: ProgrammeActivity[] }) {
  const t = useStaffT();
  const number = (n: number) => n.toLocaleString(intlTag(t.locale), { maximumFractionDigits: 2 });
  const percent = (n: number) => n.toLocaleString(intlTag(t.locale), { style: "percent", maximumFractionDigits: 1 });
  if (!activityUse.length && !hourly.length && !programmes.length) return null;
  const meter = (used: number, available: number) => {
    const ratio = capacityFraction(used, available);
    return ratio === null ? <p className="text-xs text-slate-500">{t(available === 0 ? "rpt.activity.noCapacity" : "rpt.activity.invalidRatio")}</p> : (
      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 bg-slate-100" aria-hidden="true"><div className="h-full bg-brand-600" style={{ width: ratio * 100 + "%" }} /></div>
        <span className="text-sm font-semibold tabular-nums">{percent(ratio)}</span>
      </div>
    );
  };
  const sport = (key: string) => <span className="inline-flex items-center gap-1.5"><ActivityGlyph sport={key} />{sportLabel(t.customer, key)}</span>;
  return (
    <section className="space-y-4" data-testid={activityUse.length || hourly.length ? "activity-report" : "programme-report"}>
      {activityUse.length > 0 && <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">{t("rpt.activity.title")}</h3>
        <p className="mt-1 text-xs text-slate-500">{t("rpt.activity.note")}</p>
        {(["floor", "shared"] as const).map((model) => {
          const rows = activityUse.filter((a) => a.model === model);
          return rows.length > 0 && <div key={model} className="mt-4">
            <h4 className="text-xs font-semibold text-slate-600">{t(model === "floor" ? "rpt.activity.floor" : "rpt.activity.shared")}</h4>
            <div className="divide-y divide-slate-100">{rows.map((r) => (
              <div key={r.sport} className="space-y-1 py-2">
                <div className="flex flex-wrap justify-between gap-2 text-sm font-medium">{sport(r.sport)}<span className="text-xs text-slate-500">{t("rpt.activity.resources", { n: r.resources })}</span></div>
                {meter(r.usedHours, r.availableHours)}
                <p className="text-xs text-slate-500 tabular-nums">{t(model === "floor" ? "rpt.activity.floorHours" : "rpt.activity.placeHours", { used: number(r.usedHours), available: number(r.availableHours) })}</p>
              </div>
            ))}</div>
          </div>;
        })}
      </div>}
      {hourly.length > 0 && <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">{t("rpt.activity.hourly")}</h3>
        <p className="mt-1 text-xs text-slate-500">{t("rpt.activity.hourlyNote")}</p>
        <div className="mt-3 space-y-2">
          {hourly.map((h) => {
            const fraction = capacityFraction(h.bookedHours, h.openHours);
            return <div key={h.hour} className="grid grid-cols-[5rem_minmax(0,1fr)_4rem] items-center gap-2 text-xs tabular-nums">
              <span>{formatHour(h.hour % 24, t.locale)}{h.hour >= 24 ? " +1" : ""}</span>
              <div className="h-2 bg-slate-100" aria-hidden="true">{fraction !== null && <div className="h-full bg-brand-600" style={{ width: fraction * 100 + "%" }} />}</div>
              <span className="text-right">{fraction === null ? "—" : percent(fraction)}</span>
            </div>;
          })}
        </div>
        <details className="mt-3 text-xs text-slate-600">
          <summary className="cursor-pointer text-brand-700">{t("rpt.viz.values")}</summary>
          <ul className="mt-2 space-y-1 tabular-nums">{hourly.map((h) => <li key={h.hour}>{formatHour(h.hour % 24, t.locale)}{h.hour >= 24 ? " +1" : ""}: {t("rpt.activity.floorHours", { used: number(h.bookedHours), available: number(h.openHours) })}</li>)}</ul>
        </details>
      </div>}
      {programmes.length > 0 && <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">{t("rpt.activity.programmes")}</h3>
        <p className="mt-1 text-xs text-slate-500">{t("rpt.activity.programmeNote")}</p>
        <div className="mt-3 divide-y divide-slate-100">{programmes.map((p) => <article key={p.sport} className="space-y-2 py-3 first:pt-0">
          <h4 className="text-sm font-medium">{sport(p.sport)}</h4>
          {p.scheduledClasses + p.cancelledClasses > 0 && <div className="space-y-1">
            <p className="text-sm">{t("rpt.activity.classCounts", { scheduled: p.scheduledClasses, cancelled: p.cancelledClasses })}</p>
            {meter(p.enrolledPlaces, p.offeredPlaces)}
            <p className="text-xs text-slate-500">{t("rpt.activity.classPlaces", { enrolled: p.enrolledPlaces, offered: p.offeredPlaces })}</p>
          </div>}
          {p.coachedBookings > 0 && <p className="text-sm tabular-nums">{t("rpt.activity.lessons", { n: p.coachedBookings, hours: number(p.coachedBookingHours) })}</p>}
        </article>)}</div>
      </div>}
    </section>
  );
}
