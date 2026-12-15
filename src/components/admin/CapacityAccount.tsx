"use client";

import type { FloorCapacity } from "@/lib/reports";
import { intlTag } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";

/**
 * The courts' floor accounted for term by term (lib/reports.ts `FloorCapacity`, docs/features/reporting.md#definitions):
 * open hours, less what outages and blocks took and what classes and competitions took, are the sellable hours; of
 * them, what bookings reserved (paid, free or held for payment now) and what was left. Hours booked outside opening
 * hours are said apart, in no other figure, and check-ins only for finished days, with how much of them was recorded.
 * Numbers in a list, not a chart.
 */
export function CapacityAccount({ capacity: c }: { capacity: FloorCapacity }) {
  const t = useStaffT();
  const hours = (n: number) => t("rpt.cap.hours", { n: (Math.round(n * 10) / 10).toLocaleString(intlTag(t.locale)) });
  const pct = (n: number) => n.toLocaleString(intlTag(t.locale), { style: "percent", maximumFractionDigits: 0 });
  const rows: [string, number, boolean][] = [
    [t("rpt.cap.open"), c.openHours, false],
    [t("rpt.cap.unavailable"), c.unavailableHours, true],
    [t("rpt.cap.programme"), c.programmeHours, true],
    [t("rpt.cap.sellable"), c.sellableHours, false],
    [t("rpt.cap.revenue"), c.revenueHours, true],
    [t("rpt.cap.held"), c.heldHours, true],
    [t("rpt.cap.reserved"), c.reservedHours, false],
    [t("rpt.cap.free"), Math.max(0, c.sellableHours - c.reservedHours), false],
  ];
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="capacity-account">
      <h3 className="text-sm font-semibold">{t("rpt.cap.title")}</h3>
      <p className="mt-0.5 text-xs text-slate-500">{t("rpt.cap.intro")}</p>
      <dl className="mt-3 space-y-1 text-sm">
        {rows.map(([label, value, part]) => (
          <div key={label} className={`flex justify-between gap-3 border-b border-slate-100 pb-1 last:border-0 ${part ? "pl-3 text-slate-600" : "font-medium text-slate-800"}`}>
            <dt>{label}</dt>
            <dd className="tabular-nums">{hours(value)}</dd>
          </div>
        ))}
      </dl>
      {c.outsideHours > 0.004 && <p className="mt-2 text-xs text-slate-600" data-testid="outside-hours">{t("rpt.cap.outside", { n: (Math.round(c.outsideHours * 10) / 10).toLocaleString(intlTag(t.locale)) })}</p>}
      <p className="mt-2 text-xs text-slate-600" data-testid="physical-occupancy">
        {c.physical.recorded > 0 && c.physical.sellableHours > 0
          ? t("rpt.cap.physical", { pct: pct(c.physical.checkedInHours / c.physical.sellableHours), recorded: c.physical.recorded, bookings: c.physical.bookings })
          : t("rpt.cap.physicalNone")}
      </p>
    </section>
  );
}
