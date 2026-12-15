"use client";

import type { VenueReport } from "@/lib/reports";
import type { BusinessReport } from "@/lib/business-reports";
import { managementSummary } from "@/lib/management-report";
import { intlTag, region } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";
import { useState } from "react";
import { flushSync } from "react-dom";

export function ManagementPrint({ report, business }: { report?: VenueReport; business?: BusinessReport }) {
  const t = useStaffT();
  const [prepared, setPrepared] = useState("");
  if (!report && !business) return null;
  const source = business ?? report!;
  const currency = business?.currency ?? region().currency.code;
  const name = business?.business.name ?? report!.venueName;
  const columns = business ? [...business.branches.map(({ report: r }) => ({ key: r.venueId, name: r.venueName, data: r })), { key: "total", name: t("rpt.print.total"), data: business.total }] : [{ key: report!.venueId, name, data: report! }];
  const format = (value: number | null, unit: string) => value === null ? "—" : value.toLocaleString(intlTag(t.locale), unit.startsWith("currency") ? { style: "currency", currency } : unit === "fraction" ? { style: "percent", maximumFractionDigits: 1 } : { maximumFractionDigits: 2 });
  return <>
    <button type="button" onClick={() => { flushSync(() => setPrepared(new Date().toISOString())); window.print(); }} className="rounded-md border border-slate-300 px-3 py-1 text-sm font-medium text-brand-700" data-testid="print-management">{t("rpt.print.button")}</button>
    <section hidden data-management-print className="management-print" aria-label={t("rpt.print.title")}>
      <header>
        <p>MySenam</p>
        <h1>{t("rpt.print.title")}</h1>
        <h2>{name}</h2>
        <p>{source.from} — {source.to} · {currency}</p>
        {prepared && <p>{t("rpt.print.prepared", { date: prepared })}</p>}
        <p>{t("rpt.print.note")}</p>
      </header>
      {columns.map((column) => <section key={column.key} className="management-print-section">
        {business && <h2>{column.name}</h2>}
        <table>
          <thead><tr><th scope="col">{t("rpt.print.metric")}</th><th scope="col">{t("rpt.print.value")}</th></tr></thead>
          <tbody>{managementSummary(column.data).map((m) => <tr key={m.key}>
            <th scope="row">{t.known("rpt.print." + m.key) ?? m.key}</th>
            <td>{format(m.value, m.unit)}</td>
          </tr>)}</tbody>
        </table>
      </section>)}
      <p>{t("rpt.print.definitions")}</p>
    </section>
  </>;
}
