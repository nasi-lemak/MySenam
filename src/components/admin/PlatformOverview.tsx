"use client";

import { useEffect, useMemo, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { OverviewVenue } from "@/lib/platform-overview";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

type SortKey = "name" | "status" | "bookings7" | "bookings30" | "marketplace30" | "staffLastSeen" | "openCases" | "flags";

const STATE_ORDER = { live: 0, suspended: 1, draft: 2 } as const;
const flagCount = (v: OverviewVenue) => Number(v.quietLive) + Number(v.staffAway);

/** The venues in the order asked: each column one way, then the other; ties by name. */
export function sortVenues(venues: OverviewVenue[], key: SortKey, ascending: boolean): OverviewVenue[] {
  const value = (v: OverviewVenue): number | string =>
    key === "name"
      ? v.name.toLowerCase()
      : key === "status"
        ? STATE_ORDER[v.status]
        : key === "staffLastSeen"
          ? (v.staffLastSeen ?? "")
          : key === "flags"
            ? flagCount(v)
            : v[key];
  return [...venues].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    const by = x < y ? -1 : x > y ? 1 : 0;
    return (ascending ? by : -by) || a.name.localeCompare(b.name) || a.id - b.id;
  });
}

/**
 * The platform overview (lib/platform-overview.ts, `/api/admin/platform-overview`), for the platform owner: every venue
 * with its status, bookings made in the last 7 and 30 days (and of the 30 days', those through MySenam's own search), when its staff were last seen, its open support cases, and a
 * flag where it is live with no bookings, or its staff have not signed in, for 14 days. Sortable by any column. Counts
 * only: nobody is named.
 */
export function PlatformOverview() {
  const t = useStaffT();
  const clock = useStaffClock();
  const [venues, setVenues] = useState<OverviewVenue[] | null>(null);
  const [days, setDays] = useState(14);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: "flags", ascending: false });
  const [flaggedOnly, setFlaggedOnly] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/admin/platform-overview", { cache: "no-store" });
        const data = await readJson(res).catch(() => null);
        if (!res.ok) throw new Error(t.err(data, t("spt.o.loadFailed")));
        if (!live) return;
        setVenues((data?.venues ?? []) as OverviewVenue[]);
        if (typeof data?.quietDays === "number") setDays(data.quietDays);
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : t("spt.o.loadFailed"));
      }
    })();
    return () => {
      live = false;
    };
  }, [t]);

  const rows = useMemo(() => {
    const list = (venues ?? []).filter((v) => !flaggedOnly || flagCount(v) > 0);
    return sortVenues(list, sort.key, sort.ascending);
  }, [venues, sort, flaggedOnly]);
  const flagged = (venues ?? []).filter((v) => flagCount(v) > 0).length;

  const columns: [SortKey, string][] = [
    ["name", t("spt.o.venue")],
    ["status", t("spt.o.status")],
    ["bookings7", t("spt.o.week")],
    ["bookings30", t("spt.o.month")],
    ["marketplace30", t("spt.o.marketplace")],
    ["staffLastSeen", t("spt.o.seen")],
    ["openCases", t("spt.o.cases")],
    ["flags", t("spt.o.flags")],
  ];
  const by = (key: SortKey) => setSort((s) => (s.key === key ? { key, ascending: !s.ascending } : { key, ascending: key === "name" }));

  return (
    <details className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" data-testid="platform-overview">
      <summary className="cursor-pointer font-semibold text-slate-800">
        {t("spt.o.title")}
        {venues && <span className="font-normal text-slate-500"> · {t("spt.o.summary", { n: venues.length, flagged })}</span>}
      </summary>
      <p className="mt-2 text-slate-600">{t("spt.o.intro")}</p>
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
      <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
        {t("spt.o.flaggedOnly")}
      </label>
      {venues && rows.length === 0 && <p className="mt-3 text-slate-500">{t("spt.o.none")}</p>}
      {rows.length > 0 && (
        <ScrollRegion label={t("spt.o.title")} className="mt-3">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                {columns.map(([key, label]) => (
                  <th key={key} scope="col" aria-sort={sort.key === key ? (sort.ascending ? "ascending" : "descending") : "none"} className="px-2 py-1.5 font-medium">
                    <button type="button" onClick={() => by(key)} className="hover:text-brand-700">
                      {label}
                      {sort.key === key ? (sort.ascending ? " ▲" : " ▼") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => (
                <tr key={v.id} className="border-b border-slate-100" data-testid={`overview-${v.id}`}>
                  <td className="px-2 py-1.5">
                    <span className="font-medium text-slate-800">{v.name}</span>
                    <span className="block text-slate-500">{v.businessName ? `${v.businessName} · ${v.area}` : v.area}</span>
                  </td>
                  <td className="px-2 py-1.5">{t(`spt.o.state.${v.status}`)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{v.bookings7}</td>
                  <td className="px-2 py-1.5 tabular-nums">{v.bookings30}</td>
                  <td className="px-2 py-1.5 tabular-nums" data-testid={`marketplace-${v.id}`}>{v.marketplace30 ?? 0}</td>
                  <td className="px-2 py-1.5">{v.staffLastSeen ? clock.when(v.staffLastSeen, v.id) : t("spt.o.never")}</td>
                  <td className="px-2 py-1.5 tabular-nums" data-testid={`cases-${v.id}`}>{v.openCases}</td>
                  <td className="px-2 py-1.5">
                    {v.quietLive && <span className="mr-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">{t("spt.o.quiet", { n: days })}</span>}
                    {v.staffAway && <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{t("spt.o.away", { n: days })}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </details>
  );
}
