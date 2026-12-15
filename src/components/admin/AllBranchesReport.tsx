"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { readJson } from "@/lib/read-response";
import { ActivityGlyph } from "@/components/Glyph";
import type { BusinessReport } from "@/lib/business-reports";
import type { MonthLine, SlotFullness, VenueReport } from "@/lib/reports";
import { PAID_VIA_LABELS } from "@/lib/types";
import { sportLabel } from "@/lib/i18n";
import { money, intlTag } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";
import { percent } from "./shared";
import { BookingSources } from "./BookingSources";
import { ManagementPrint } from "./ManagementPrint";
import { ReportDisclosure } from "./ReportDisclosure";
import { ReportAnswer } from "./ReportAnswer";
import { branchAnswer, financeAnswer } from "@/lib/report-answers";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

const ringgit = (n: number) => {
  const r = Math.round(n * 100) / 100;
  const cents = Number.isInteger(r) ? 0 : 2;
  return money(r.toLocaleString(intlTag("en"), { minimumFractionDigits: cents, maximumFractionDigits: cents }));
};

/** What a row shows of one branch's report, and of the total, which has the same shape for every figure shown. */
type Column = Pick<VenueReport, "bookings" | "revenue" | "collectedBy" | "counterSales" | "testTakings" | "utilisation" | "liabilities">;

/**
 * Every branch of a business side by side, with the total beside them (lib/business-reports.ts): the period report's
 * figures as rows, a column for each branch and one for *All branches*. The total is the server's sum of the branches'
 * own figures; nothing is worked out here. `grid` draws the week's grid (ReportsTab's `WeekGrid`) and `trend` the money by
 * month (ReportsTab's `MonthTrend`), both for the total.
 */
export function AllBranchesReport({
  businessId,
  from,
  to,
  grid,
  trend,
}: {
  businessId: number;
  from: string;
  to: string;
  grid: (cells: SlotFullness[]) => ReactNode;
  trend: (months: MonthLine[]) => ReactNode;
}) {
  const t = useStaffT();
  const [response, setResponse] = useState<{ key: string; report: BusinessReport } | null>(null);
  const key = `${businessId}:${from}:${to}`;
  const data = response?.key === key ? response.report : null;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // An answer for a business or period asked for earlier that arrives later is dropped, as on one branch's report.
  const asked = useRef(0);
  useEffect(() => {
    const mine = ++asked.current;
    setBusy(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/admin/reports/branches?businessId=${businessId}&from=${from}&to=${to}`, { cache: "no-store" });
        const body = await readJson(res);
        if (mine !== asked.current) return;
        if (!res.ok) throw new Error(t.err(body, t("rpt.failed")));
        setResponse({ key, report: body.report });
      } catch (err) {
        if (mine !== asked.current) return;
        setError(err instanceof Error ? err.message : t("rpt.failed"));
        setResponse(null);
      } finally {
        if (mine === asked.current) setBusy(false);
      }
    })();
  }, [businessId, from, to, t, key]);

  const number = (n: number) => (Math.round(n * 100) / 100).toLocaleString(intlTag(t.locale));
  const columns: Column[] = data ? [...data.branches.map((b) => b.report), data.total] : [];
  const vias = data ? data.total.collectedBy.map((c) => c.via) : [];
  const credit = data?.total.liabilities.owed.storedCredit ?? null;
  const before = data?.total.previous ?? null;

  type Row = { label: string; note?: string; cells: string[]; strong?: boolean };
  const row = (label: string, value: (c: Column) => string, extra: Partial<Row> = {}): Row => ({ label, cells: columns.map(value), ...extra });
  const groups: [string, Row[]][] = data
    ? [
        [
          t("brx.group.money"),
          [
            row(t("rpt.col.booked"), (c) => ringgit(c.revenue.expected)),
            row(t("rpt.collected"), (c) => ringgit(c.revenue.collected), { strong: true }),
            ...vias.map((via) =>
              row(t("brx.row.via", { via: via in PAID_VIA_LABELS ? t(`c.via.${via as keyof typeof PAID_VIA_LABELS}`) : t("rpt.notRecorded") }), (c) =>
                ringgit(c.collectedBy.find((v) => v.via === via)?.amount ?? 0)
              )
            ),
            row(t("rpt.stillOwed"), (c) => ringgit(c.revenue.outstanding), { strong: true }),
            row(t("brx.row.adjusted"), (c) => ringgit(c.revenue.adjusted)),
            row(t("brx.row.lateKept"), (c) => ringgit(c.revenue.lateKept)),
            row(t("brx.row.passPaid"), (c) => ringgit(c.revenue.passPaid.value)),
            ...(data.total.revenue.tax
              ? [row(t("brx.row.tax", { tax: data.total.revenue.tax.name }), (c) => (c.revenue.tax ? ringgit(c.revenue.tax.amount) : "—"))]
              : []),
            row(t("brx.row.counter"), (c) => ringgit(c.counterSales.total)),
            ...(data.total.testTakings.bookings > 0 ? [row(t("brx.row.tests"), (c) => ringgit(c.testTakings.collected))] : []),
          ],
        ],
        [
          t("brx.group.use"),
          [
            row(t("brx.row.bookings"), (c) => number(c.bookings.confirmed)),
            row(t("brx.row.hours"), (c) => number(c.bookings.hours)),
            row(t("rpt.howFull"), (c) => c.utilisation.courts.sellableHours > 0 ? percent(c.utilisation.courts.percent) : "—", { strong: true }),
            row(t("brx.row.shared"), (c) => (c.utilisation.shared.sellableHours > 0 ? percent(c.utilisation.shared.percent) : "—")),
            row(t("brx.row.perHour"), (c) => (c.utilisation.courts.sellableHours > 0 ? ringgit(c.utilisation.revenuePerHour) : "—")),
            row(t("brx.row.cancelled"), (c) => number(c.bookings.cancelled)),
            row(t("brx.row.noShows"), (c) => number(c.bookings.noShows)),
          ],
        ],
        [
          t("brx.group.owe"),
          [
            row(t("rpt.passEntries"), (c) => c.liabilities.passBalances ? [t("rpt.ops.minutes", { n: number(c.liabilities.passBalances.minutes) }), t("rpt.ops.entries", { n: number(c.liabilities.passBalances.entries) })].join(" · ") : "—"),
            row(t("rpt.memberships"), (c) => number(c.liabilities.membershipsActive)),
            row(t("brx.row.lapsing"), (c) => number(c.liabilities.membershipsExpiringSoon)),
            row(t("fx5.rpt.owedVouchers"), (c) => ringgit(c.liabilities.owed.giftVouchers)),
            row(t("fx5.rpt.owedDeposits"), (c) => ringgit(c.liabilities.owed.bookingDeposits)),
            row(t("fx5.rpt.owedHire"), (c) => ringgit(c.liabilities.owed.hireDeposits)),
            row(t("fx5.rpt.owedRefunds"), (c) => ringgit(c.liabilities.owed.refunds)),
            // The business's credit is every branch's whole: shown once, in the total.
            ...(credit !== null
              ? [{ label: t("brx.row.credit"), note: t("brx.row.creditNote"), cells: [...data.branches.map(() => "—"), ringgit(credit)] }]
              : []),
            {
              label: t("brx.row.held"),
              note: t("brx.row.heldNote"),
              strong: true,
              cells: [
                ...data.branches.map((b) => ringgit(b.report.liabilities.owed.total - (b.report.liabilities.owed.storedCredit ?? 0))),
                ringgit(data.total.liabilities.owed.total),
              ],
            },
            row(t("fx5.rpt.passValue"), (c) => ringgit(c.liabilities.owed.passValue), { note: t("fx5.rpt.passValueNote") }),
          ],
        ],
        ...(before
          ? ([
              [
                t("brx.group.before", { from: before.from, to: before.to }),
                [
                  {
                    label: t("rpt.collected"),
                    cells: [...data.branches.map((b) => (b.previous ? ringgit(b.previous.collected) : "—")), ringgit(before.collected)],
                  },
                  {
                    label: t("rpt.stillOwed"),
                    cells: [...data.branches.map((b) => (b.previous ? ringgit(b.previous.outstanding) : "—")), ringgit(before.outstanding)],
                  },
                  {
                    label: t("rpt.howFull"),
                    cells: [...data.branches.map((b) => (b.previous ? percent(b.previous.howFull.percent) : "—")), percent(before.howFull.percent)],
                  },
                  {
                    label: t("brx.row.cancelledNoShows"),
                    cells: [...data.branches.map((b) => (b.previous ? number(b.previous.cancelledNoShows) : "—")), number(before.cancelledNoShows)],
                  },
                ],
              ],
            ] as [string, Row[]][])
          : []),
      ]
    : [];

  return (
    <div className="space-y-5" data-testid="all-branches">
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {busy && !data ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">{t("rpt.working")}</div>
      ) : data ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold">{t("brx.title", { business: data.business.name, from: data.from, to: data.to })}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{t("brx.intro")}</p>
            <p className="mt-0.5 text-xs text-slate-500">{t("brx.currency", { currency: data.currency })}</p>
            {!busy && <div className="mt-2"><ManagementPrint business={data} /></div>}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="branch-headlines">
              {[[t("rpt.collected"),ringgit(data.total.revenue.collected)],[t("rpt.stillOwed"),ringgit(data.total.revenue.outstanding)],[t("rpt.howFull"),data.total.utilisation.courts.sellableHours>0?percent(data.total.utilisation.courts.percent):"—"],[t("rpt.cancelledNoShows"),number(data.total.bookings.cancelled+data.total.bookings.noShows)]].map(([label,value])=><div key={label} className="border-t border-slate-200 pt-2"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p></div>)}
            </div>
          </div>
          <ReportDisclosure id="report-branch-details" title={t("rpt.layout.branchDetails")} description={t("rpt.layout.branchDetailsNote")} answer={<ReportAnswer answer={financeAnswer({ from: data.from, to: data.to, bookings: data.total.bookings, revenue: data.total.revenue }, data.total.previous)} />}>
            <ScrollRegion label={t("brx.total")}>
              <table className="w-full min-w-[520px] text-sm" aria-label={t("brx.total")}>
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th scope="col" className="px-3 py-2 font-semibold">
                      {t("brx.figure")}
                    </th>
                    {data.branches.map((b) => (
                      <th key={b.report.venueId} scope="col" className="px-3 py-2 text-right font-semibold">
                        {b.report.venueName}
                      </th>
                    ))}
                    <th scope="col" className="px-3 py-2 text-right font-semibold text-slate-700">
                      {t("brx.total")}
                    </th>
                  </tr>
                </thead>
                {groups.map(([heading, rows]) => (
                  <tbody key={heading}>
                    <tr>
                      <th colSpan={columns.length + 1} scope="colgroup" className="bg-slate-50/60 px-3 pb-1 pt-3 text-left text-xs font-semibold text-slate-600">
                        {heading}
                      </th>
                    </tr>
                    {rows.map((r) => (
                      <tr key={r.label} className="border-b border-slate-100 last:border-0">
                        <th scope="row" className="px-3 py-1.5 text-left font-normal text-slate-700">
                          <span className={r.strong ? "font-semibold" : ""}>{r.label}</span>
                          {r.note && <span className="block text-xs text-slate-500">{r.note}</span>}
                        </th>
                        {r.cells.map((cell, i) => (
                          <td
                            key={i}
                            className={`px-3 py-1.5 text-right tabular-nums ${i === r.cells.length - 1 ? "font-semibold text-slate-900" : "text-slate-700"}`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </ScrollRegion>
          </ReportDisclosure>

          {data.branches.length > 1 && (
            <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="branch-utilisation-comparison">
              <h3 className="text-sm font-semibold">{t("rpt.viz.branchComparison")}</h3>
              <p className="mt-1 text-xs text-slate-500">{t("rpt.viz.branchNote")}</p>
              <div className="mt-3 divide-y divide-slate-100">
                {data.branches.map(({ report: r }) => {
                  const floor = r.utilisation.courts;
                  return <div key={r.venueId} className="space-y-1 py-2">
                    <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="font-medium">{r.venueName}</span><span className="tabular-nums">{floor.sellableHours > 0 ? percent(floor.percent) : "—"}</span></div>
                    {floor.sellableHours > 0 ? <>
                      <div className="h-2 bg-slate-100" aria-hidden="true"><div className="h-full bg-brand-600" style={{ width: Math.max(0, Math.min(100, floor.percent * 100)) + "%" }} /></div>
                      <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-500 tabular-nums"><span>{t("rpt.floor", { sold: number(floor.soldHours), sellable: number(floor.sellableHours) })}</span><span>{t("rpt.viz.bookedPerHour", { amount: ringgit(r.utilisation.revenuePerHour) })}</span></div>
                    </> : <p className="text-xs text-slate-500">{t("rpt.viz.noFloor")}</p>}
                  </div>;
                })}
              </div>
            </section>
          )}

          {/* Every branch's months added, month by month (lib/business-reports.ts `addBranches`); a chart once there are two. */}
          {data.total.byMonth.length > 1 && (
            <div className="space-y-1">
              {trend(data.total.byMonth)}
              <p className="px-1 text-xs text-slate-500">{t("brx.trendNote")}</p>
            </div>
          )}

          <ReportDisclosure id="report-branch-analysis" title={t("rpt.layout.branchAnalysis")} description={t("rpt.layout.branchAnalysisNote")} answer={<ReportAnswer answer={branchAnswer(data.branches.map((b) => ({ venueName: b.report.venueName, bookings: b.report.bookings.confirmed })))} />}>
          {data.total.byWeekdayHour.length > 0 && (
            <div className="space-y-1">
              {grid(data.total.byWeekdayHour)}
              <p className="px-1 text-xs text-slate-500">{t("brx.weekGridNote")}</p>
            </div>
          )}

          {data.total.bySport.length > 0 && (
            <ScrollRegion label={t("brx.bySport")} className="rounded-xl border border-slate-200 bg-white">
              <table className="w-full min-w-[520px] text-sm" aria-label={t("brx.bySport")}>
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    {(["rpt.col.sport", "rpt.col.bookings", "rpt.col.hours", "rpt.col.booked", "rpt.col.collected"] as const).map((h) => (
                      <th key={h} className="px-3 py-2 font-semibold">
                        {t(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.total.bySport.map((s) => (
                    <tr key={s.sport} className="border-b border-slate-100 last:border-0">
                      <td className="px-3 py-2">
                        <ActivityGlyph sport={s.sport} /> {sportLabel(t.customer, s.sport)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{s.bookings}</td>
                      <td className="px-3 py-2 tabular-nums">{s.hours}</td>
                      <td className="px-3 py-2 tabular-nums">{ringgit(s.expected)}</td>
                      <td className="px-3 py-2 font-medium tabular-nums text-brand-700">{ringgit(s.collected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          )}

          <BookingSources bySource={data.total.bySource ?? []} byTag={data.total.byTag ?? []} all />
          </ReportDisclosure>
        </>
      ) : null}
      <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">{t("brx.perBranch")}</p>
    </div>
  );
}
