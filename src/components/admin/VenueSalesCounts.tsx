"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { SalesCountsReport } from "@/lib/venue-sales-counts";
import type { SalesEvent } from "@/lib/venue-sales-events";
import { useStaffT } from "./StaffLanguage";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

const EVENTS: SalesEvent[] = ["view", "cta", "fit", "register-start", "register-done"];
const EVENT_WORDS = {
  view: "vsc.ev.view",
  cta: "vsc.ev.cta",
  fit: "vsc.ev.fit",
  "register-start": "vsc.ev.registerStart",
  "register-done": "vsc.ev.registerDone",
} as const satisfies Record<SalesEvent, string>;

/**
 * The venue sales pages' daily totals (lib/venue-sales-counts.ts, `/api/admin/venue-sales-counts`; ADR 0100), for the
 * platform owner: the last 30 days by event and page, button or kind, then each day's totals. Read only; counts of
 * nothing personal, so there is nobody to name. Not shown where the install is not a marketplace.
 */
export function VenueSalesCounts() {
  const t = useStaffT();
  const [report, setReport] = useState<(SalesCountsReport & { daysShown: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  // An install that is not a marketplace has no sales pages, and the panel is not shown.
  const [absent, setAbsent] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/admin/venue-sales-counts", { cache: "no-store" });
        const data = await readJson(res).catch(() => null);
        if (res.status === 404) {
          if (live) setAbsent(true);
          return;
        }
        if (!res.ok) throw new Error(t.err(data, t("vsc.loadFailed")));
        if (live) setReport(data as SalesCountsReport & { daysShown: number });
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : t("vsc.loadFailed"));
      }
    })();
    return () => {
      live = false;
    };
  }, [t]);

  if (absent) return null;
  const days = report?.daysShown ?? 30;
  const all = (report?.totals ?? []).reduce((n, r) => n + r.count, 0);
  const subject = (s: string) => (s === "fit" ? t("vsc.sub.fit") : s === "plain" ? t("vsc.sub.plain") : s);

  return (
    <details className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" data-testid="venue-sales-counts">
      <summary className="cursor-pointer font-semibold text-slate-800">
        {t("vsc.title")}
        {report && <span className="font-normal text-slate-500"> · {t("vsc.summary", { n: all, days })}</span>}
      </summary>
      <p className="mt-2 text-slate-600">{t("vsc.intro")}</p>
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
      {report && report.totals.length === 0 && <p className="mt-3 text-slate-500">{t("vsc.none", { days })}</p>}
      {report && report.totals.length > 0 && (
        <>
          <ScrollRegion label={t("vsc.title")} className="mt-3">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th scope="col" className="px-2 py-1.5 font-medium">
                    {t("vsc.event")}
                  </th>
                  <th scope="col" className="px-2 py-1.5 font-medium">
                    {t("vsc.subject")}
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">
                    {t("vsc.total")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.totals.map((r) => (
                  <tr key={`${r.event}:${r.subject}`} className="border-b border-slate-100" data-testid={`vsc-${r.event}-${r.subject}`}>
                    <td className="px-2 py-1.5">{t(EVENT_WORDS[r.event])}</td>
                    <td className="px-2 py-1.5 font-mono">{subject(r.subject)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
          <h3 className="mt-4 font-semibold text-slate-800">{t("vsc.byDay")}</h3>
          <ScrollRegion label={t("vsc.byDay")} className="mt-2">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th scope="col" className="px-2 py-1.5 font-medium">
                    {t("vsc.day")}
                  </th>
                  {EVENTS.map((e) => (
                    <th key={e} scope="col" className="px-2 py-1.5 text-right font-medium">
                      {t(EVENT_WORDS[e])}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.days.map((d) => (
                  <tr key={d.day} className="border-b border-slate-100" data-testid={`vsc-day-${d.day}`}>
                    <td className="whitespace-nowrap px-2 py-1.5">{d.day}</td>
                    {EVENTS.map((e) => (
                      <td key={e} className="px-2 py-1.5 text-right tabular-nums">
                        {d.counts[e]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </>
      )}
    </details>
  );
}
