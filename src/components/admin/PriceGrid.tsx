"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { formatMinute } from "@/lib/interval";
import { sportLabel } from "@/lib/i18n";
import { money } from "@/lib/region";
import type { Court } from "@/lib/types";
import type { PriceGrid } from "@/lib/price-grid";
import { useStaffT } from "./StaffLanguage";
import { todayLocal } from "./shared";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

const input = "rounded-md border border-slate-200 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none";

/** The Monday of the week a date is in (YYYY-MM-DD). */
function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
function plusDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * What a customer pays for an hour on one court, each hour of a week: the
 * public price and, where lower, the member price, holidays and peak marked.
 * Read-only, from `GET /api/admin/price-grid`, which prices each hour by the
 * function the booking form and every booking price by (lib/price-grid.ts).
 */
export function PriceGridPanel({ courts }: { courts: Court[] }) {
  const t = useStaffT();
  const [courtId, setCourtId] = useState(courts[0]?.id ?? 0);
  const court = courts.find((c) => c.id === courtId) ?? courts[0];
  const [sport, setSport] = useState<string>(court?.sport ?? "");
  const [from, setFrom] = useState(() => mondayOf(todayLocal()));
  const [open, setOpen] = useState(false);
  const [grid, setGrid] = useState<PriceGrid | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !court) return;
    let gone = false;
    setBusy(true);
    setError(null);
    void (async () => {
      const res = await fetch(`/api/admin/price-grid?courtId=${court.id}&from=${from}${sport && sport !== court.sport ? `&sport=${encodeURIComponent(sport)}` : ""}`, { cache: "no-store" });
      const data = await readJson(res);
      if (gone) return;
      setBusy(false);
      if (!res.ok) {
        setGrid(null);
        setError(t.err(data));
        return;
      }
      setGrid(data.grid as PriceGrid);
    })();
    return () => {
      gone = true;
    };
  }, [open, court, from, sport, t]);

  if (!court) return null;
  const activities = court.activities.length > 1 ? court.activities.map((a) => a.sport) : [];
  const per = grid?.per === "player" ? ` ${t("pg.perPlayer")}` : grid?.per === "place" ? ` ${t("pg.perPlace")}` : "";

  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer font-semibold">{t("pg.title")}</summary>
      <p className="mt-1 text-xs text-slate-500">{t("pg.intro")}</p>
      <div className="mt-3 flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col font-medium text-fg-muted">
          {t("ct.col.court")}
          <select
            value={court.id}
            onChange={(e) => {
              const next = courts.find((c) => c.id === Number(e.target.value)) ?? court;
              setCourtId(next.id);
              setSport(next.sport);
            }}
            className={`mt-1 ${input}`}
          >
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {activities.length > 0 && (
          <label className="flex flex-col font-medium text-fg-muted">
            {t("ct.col.sport")}
            <select value={sport} onChange={(e) => setSport(e.target.value)} className={`mt-1 ${input}`}>
              {activities.map((a) => (
                <option key={a} value={a}>
                  {sportLabel(t.customer, a)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col font-medium text-fg-muted">
          {t("pg.week")}
          <input type="date" value={from} onChange={(e) => e.target.value && setFrom(mondayOf(e.target.value))} className={`mt-1 ${input}`} />
        </label>
        <button type="button" onClick={() => setFrom(plusDays(from, -7))} className="rounded-md border border-slate-200 px-2 py-1 font-medium">
          {t("pg.prev")}
        </button>
        <button type="button" onClick={() => setFrom(plusDays(from, 7))} className="rounded-md border border-slate-200 px-2 py-1 font-medium">
          {t("pg.next")}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {busy && !grid && <p className="mt-2 text-xs text-slate-500">{t("pg.loading")}</p>}
      {grid && (
        <>
          {grid.rows.length === 0 ? (
            <p className="mt-2 text-slate-500">{t("pg.none")}</p>
          ) : (
            <ScrollRegion label={t("pg.tableLabel", { court: grid.courtName })} className="mt-3">
              <table className="w-full min-w-[640px] border-collapse text-xs" aria-label={t("pg.tableLabel", { court: grid.courtName })}>
                <thead>
                  <tr>
                    <th className="px-2 py-1 text-left font-semibold text-slate-500">{t("pg.hour")}</th>
                    {grid.days.map((d) => (
                      <th key={d.date} className={`px-2 py-1 text-left font-semibold ${d.holiday !== null ? "bg-amber-50 text-amber-900" : "text-slate-600"}`}>
                        {t(`pk.day.${d.weekday as 0 | 1 | 2 | 3 | 4 | 5 | 6}`)} {d.date.slice(8)}/{d.date.slice(5, 7)}
                        {d.holiday !== null && <span className="block font-normal">{d.holiday || t("pg.holiday")}</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {grid.rows.map((row) => (
                    <tr key={row.start} className="border-t border-slate-100">
                      <th scope="row" className="whitespace-nowrap px-2 py-1 text-left font-medium text-slate-500">
                        {formatMinute(row.start, t.locale)}
                      </th>
                      {row.cells.map((cell, i) => (
                        <td key={grid.days[i].date} className={`whitespace-nowrap px-2 py-1 ${cell?.peak ? "bg-brand-50" : ""}`} data-peak={cell?.peak ? "" : undefined}>
                          {cell === null ? (
                            <span className="text-slate-500">{grid.days[i].closed ? t("pg.closed") : "—"}</span>
                          ) : (
                            <>
                              <span className="font-semibold">{money(cell.public)}</span>
                              {cell.member !== null && <span className="block text-emerald-700">{t("pg.memberPrice", { amount: money(cell.member) })}</span>}
                            </>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          )}
          <p className="mt-2 text-xs text-slate-500">
            {t("pg.legend", { per })}
            {grid.fees > 0 && ` ${t("pg.fees", { amount: money(grid.fees) })}`}
            {grid.members ? "" : ` ${t("pg.noMembers")}`}
          </p>
        </>
      )}
    </details>
  );
}
