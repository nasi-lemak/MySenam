"use client";

import { readJson } from "@/lib/read-response";
import { StaffDateWords } from "./StaffDateWords";
import { ActivityGlyph } from "@/components/Glyph";
import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, isValidDateString, todayISO } from "@/lib/time";

import type { Court, Venue } from "@/lib/types";
import type { OccupancyReport } from "@/lib/store";
import { intlTag } from "@/lib/region";
import { occupancyPercent } from "@/lib/report-visuals";
import { useStaffT } from "./StaffLanguage";
import { ScrollRegion } from "@/components/ui/ScrollRegion";
import { useDashboardVenue } from "./place";

/* ---------------- Occupancy tab ---------------- */

export function OccupancyTab({
  venues,
}: {
  venues: (Venue & { courts: Court[] })[];
}) {
  const t = useStaffT();
  const [venueId, setVenueId] = useDashboardVenue(venues);
  // The seven days shown start here: today where the venue is, unless staff pick another day (any week, past or to come).
  const today = () => {
    const zone = venues.find((v) => v.id === venueId)?.timeZone;
    return zone ? todayISO(zone) : todayISO();
  };
  const [start, setStart] = useState(today);
  const [response, setResponse] = useState<{ key: string; report: OccupancyReport } | null>(null);
  const key = `${venueId}:${start}`;
  const report = response?.key === key ? response.report : null;
  const [error, setError] = useState<string | null>(null);

  // The latest week asked for: an answer for one asked for earlier that arrives later is dropped.
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    setError(null);
    try {
      const res = await fetch(`/api/admin/occupancy?venueId=${venueId}&start=${start}&days=7`, {
        cache: "no-store",
      });
      const data = await readJson(res);
      if (mine !== asked.current) return;
      if (!res.ok) throw new Error(t.err(data, t("occ.loadFailed")));
      setResponse({ key, report: data });
    } catch (err) {
      if (mine !== asked.current) return;
      setError(err instanceof Error ? err.message : t("occ.loadFailed"));
      setResponse(null);
    }
  }, [venueId, start, t, key]);

  useEffect(() => {
    load();
  }, [load]);

  function heat(pct: number): string {
    if (pct === 0) return "bg-white text-slate-500";
    if (pct < 25) return "bg-brand-50 text-brand-700";
    if (pct < 50) return "bg-brand-100 text-brand-800";
    if (pct < 75) return "bg-brand-300 text-brand-900";
    return "bg-brand-600 text-white";
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
      <select aria-label={t("q8b.l.venue")}
        value={venueId}
        onChange={(e) => setVenueId(Number(e.target.value))}
        className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
      >
        {venues.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
        <button
          type="button"
          onClick={() => setStart(addDays(start, -7))}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700"
        >
          {t("mgr.occ.earlier")}
        </button>
        <label className="flex flex-col gap-1 text-xs font-medium text-fg-muted">
          {t("mgr.occ.weekFrom")}
          <input
            type="date"
            value={start}
            onChange={(e) => {
              if (isValidDateString(e.target.value)) setStart(e.target.value);
            }}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
          />
          <StaffDateWords value={start} />
        </label>
        <button
          type="button"
          onClick={() => setStart(addDays(start, 7))}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700"
        >
          {t("mgr.occ.later")}
        </button>
        {start !== today() && (
          <button
            type="button"
            onClick={() => setStart(today())}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700"
          >
            {t("mgr.occ.today")}
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {report && (
        <ScrollRegion label={t("sh.tab.occupancy")} className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[700px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left">
                <th className="px-3 py-2 font-semibold">{t("occ.court")}</th>
                {report.days.map((d) => (
                  <th key={d.date} className="px-2 py-2 text-center font-medium text-slate-500">
                    {new Date(`${d.date}T00:00:00Z`).toLocaleDateString(intlTag(t.locale), {
                      weekday: "short",
                      day: "numeric",
                      timeZone: "UTC",
                    })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.courts.map((court) => (
                <tr key={court.id} className="border-b border-slate-100 last:border-0">
                  <td className="whitespace-nowrap px-3 py-2 font-medium">
                    <ActivityGlyph sport={court.sport} /> {court.name}
                  </td>
                  {report.days.map((d) => {
                    const cell = d.perCourt.find((c) => c.courtId === court.id);
                    const booked = cell?.booked ?? 0;
                    // What could have been sold, after places taken out of service (lib/store.ts, getOccupancy).
                    const places = cell?.sellable ?? report.totalSlotsPerDay * court.capacity;
                    const pct = places > 0 ? booked / places * 100 : 0;
                    return (
                      <td key={d.date} className="p-1 text-center">
                        <div
                          className={`rounded-md py-1.5 text-xs font-semibold ${places > 0 ? heat(pct) : "bg-slate-100 text-slate-600"}`}
                          title={cell?.blocked ? t("occ.cellBlocked", { booked, places, out: cell.blocked }) : t("occ.cell", { booked, places })}
                        >
                          {places > 0 ? occupancyPercent(pct / 100, intlTag(t.locale)) : "—"}
                          {cell?.blocked ? <span className="ml-0.5">⛔</span> : null}
                        </div>
                        {/* People let in with no booking that day (lib/entries.ts): a count, apart from the hours booked. */}
                        {cell?.entries ? <div className="mt-0.5 text-[11px] text-slate-500">{t.plural("nbk.occ.entries", cell.entries)}</div> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {/* The venue's totals as the reports measure them (B11): the courts' floor once, shared facilities apart. */}
              {(["courts", "shared"] as const).map((kind, i) =>
                report.days.some((d) => d.totals?.[kind]) ? (
                  <tr
                    key={kind}
                    className={`bg-slate-50 font-semibold ${i === 0 || !report.days.some((d) => d.totals?.courts) ? "border-t-2 border-slate-200" : ""}`}
                  >
                    <td className="whitespace-nowrap px-3 py-2">{t(kind === "courts" ? "occ5.floor" : "occ5.shared")}</td>
                    {report.days.map((d) => {
                      const total = d.totals?.[kind];
                      const sold = Math.round((total?.soldHours ?? 0) * 10) / 10;
                      const sellable = Math.round((total?.sellableHours ?? 0) * 10) / 10;
                      return (
                        <td
                          key={d.date}
                          className="px-2 py-2 text-center text-brand-700"
                          title={t(kind === "courts" ? "occ5.floorTitle" : "occ5.sharedTitle", { sold, sellable })}
                        >
                          {Math.round((total?.percent ?? 0) * 100)}%
                        </td>
                      );
                    })}
                  </tr>
                ) : null
              )}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </div>
  );
}
