"use client";

import { readJson } from "@/lib/read-response";
import { StaffDateWords } from "./StaffDateWords";
import { ActivityGlyph } from "@/components/Glyph";
import type { CreditPosition, HeadlineFigures, MonthLine, SlotFullness } from "@/lib/reports";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccountingPanel } from "./AccountingPanel";
import { CoachPayoutsPanel } from "./CoachPayoutsPanel";
import { CustomerReportPanel } from "./CustomerReportPanel";
import { addDays, dayOfWeek, formatHour, todayISO } from "@/lib/time";
import { PAID_VIA_LABELS } from "@/lib/types";
import { sportLabel } from "@/lib/i18n";
import type { StaffPhrase, StaffT } from "@/lib/staff-i18n";
import { useStaffT } from "./StaffLanguage";
import type { VenueReport } from "@/lib/reports";
import { percent, todayLocal } from "./shared";
import { placeParam } from "./place";
import { ActivityPanel } from "./ActivityPanel";
import { AllBranchesReport } from "./AllBranchesReport";
import { BookingSources } from "./BookingSources";
import { VenueOpportunities } from "./VenueOpportunities";
import { ActivityReportPanel } from "./ActivityReportPanel";
import { DemandReportPanel } from "./DemandReportPanel";
import { CompetitionAttendancePanel } from "./CompetitionAttendancePanel";
import { ManagementPrint } from "./ManagementPrint";
import { ReportDisclosure } from "./ReportDisclosure";
import { chartDomain, monthIsPartial, occupancyPercent, overnightMark } from "@/lib/report-visuals";
import { capacityAnswer, customersAnswer, demandAnswer, financeAnswer, programmesAnswer, type Answer } from "@/lib/report-answers";
import { ReportAnswer } from "./ReportAnswer";
import { OutstandingPayments } from "./OutstandingPayments";
import { CapacityAccount } from "./CapacityAccount";
import type { ManagedVenue } from "./shared";
import { money, intlTag, hourHeading, longDate, shortDate } from "@/lib/region";
import { STAFF_TAP } from "@/components/ui/Button";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

/* ---------------- Reports tab ---------------- */

/** The first day of the month `back` months before the one `today` is in, as YYYY-MM-DD. */
export function monthStart(today: string, back: number): string {
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 10);
}

/**
 * The quick choices of period, every one counted from the venue's own today (its time zone), never the browser's or
 * UTC's: at 1 a.m. on the 1st in Kuala Lumpur, UTC is still on the last day of the month before.
 *
 * The first range is the default, and it is 30 days rather than a calendar
 * quarter on purpose: a quarter that is two-thirds empty averages a good month
 * down to nothing, which reads as "this venue is dead" on the first screen
 * anybody opens.
 */
export const RANGES: [StaffPhrase, (today: string) => { from: string; to: string }][] = [
  ["rpt.range.last30", (today) => ({ from: addDays(today, -29), to: today })],
  // Weeks start on Monday.
  ["mgr.rpt.thisWeek", (today) => thisWeek(today)],
  ["mgr.rpt.lastWeek", (today) => lastWeek(today)],
  ["rpt.range.thisMonth", (today) => ({ from: monthStart(today, 0), to: today })],
  // The month the accountant asks for at the start of the next (X1-8): its first day to its last.
  ["p8b.rpt.lastMonth", (today) => lastMonth(today)],
  ["rpt.range.last3", (today) => ({ from: monthStart(today, 2), to: today })],
];

/** The Monday of the week a date is in, as YYYY-MM-DD. */
function mondayOf(date: string): string {
  return addDays(date, -((dayOfWeek(date) + 6) % 7));
}

/** This week so far: its Monday to today. */
export function thisWeek(today: string): { from: string; to: string } {
  return { from: mondayOf(today), to: today };
}

/** Last week, Monday to Sunday. */
export function lastWeek(today: string): { from: string; to: string } {
  const monday = addDays(mondayOf(today), -7);
  return { from: monday, to: addDays(monday, 6) };
}

/** Today where the venue is, from its own time zone. */
function venueToday(venues: ManagedVenue[], venueId: number): string {
  const zone = venues.find((v) => v.id === venueId)?.timeZone;
  return zone ? todayISO(zone) : todayLocal();
}

/**
 * A number's change, signed: "+RM 120 (+14%)", "−3", "+2.5 pts"; empty when
 * nothing changed. A rise from nothing, or to more than ten times what it was,
 * says "new" rather than a percentage nobody reads ("+3386%", audit OPS-19).
 */
function changeText(now: number, was: number, show: (n: number) => string, withShare: boolean, fresh: string): string {
  const diff = Math.round((now - was) * 1000) / 1000;
  if (diff === 0) return "";
  const sign = diff > 0 ? "+" : "\u2212";
  const pct = was > 0 ? Math.round((Math.abs(diff) / was) * 100) : Infinity;
  const share = !withShare ? "" : diff > 0 && pct >= 1000 ? ` (${fresh})` : was > 0 ? ` (${sign}${pct}%)` : "";
  return `${sign}${show(Math.abs(diff))}${share}`;
}

/** A report month ("2026-11") as its name in the staff's language ("Nov"), with its year on the first bar and on each January. */
export function monthLabel(month: string, locale: StaffT["locale"], withYear: boolean): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(intlTag(locale), { month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
}

/** Last calendar month as the venue's staff count it (from their today), first day to last, as YYYY-MM-DD. */
export function lastMonth(today: string = todayLocal()): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 2, 1));
  const to = new Date(Date.UTC(y, m - 1, 0));
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

const ringgit = (n: number) => {
  const r = Math.round(n * 100) / 100;
  const cents = Number.isInteger(r) ? 0 : 2;
  return money(r.toLocaleString(intlTag("en"), { minimumFractionDigits: cents, maximumFractionDigits: cents }));
};

/** A phrase split around one placeholder, so a value can be set in its own element wherever the language puts it. */
function around(t: StaffT, phrase: StaffPhrase, name: string): [string, string] {
  const [before, after = ""] = t(phrase, { [name]: "\u0000" }).split("\u0000");
  return [before, after];
}

/**
 * What the owner asks at the end of a month.
 *
 * Two colours do all the work and they mean one thing each: blue is money in
 * hand, amber is money still owed. Both are direct-labelled and carry a legend,
 * so nothing here is readable only by colour.
 */
export function ReportsTab({
  venues,
  business = null,
  owner = false,
}: {
  venues: ManagedVenue[];
  /** A business manager's own business: its branches can be seen together (lib/business-reports.ts). */
  business?: { id: number; name: string } | null;
  /** The platform owner, who may see any one business's branches together. */
  owner?: boolean;
}) {
  const t = useStaffT();
  const [venueId, setVenueId] = useState(() => {
    const returnedVenue = Number(placeParam("venue"));
    return placeParam("xero") && venues.some(v => v.id === returnedVenue) ? returnedVenue : venues[0]?.id ?? 1;
  });
  // The accounting return parameters are consumed by the existing mounted panel.
  const [accountingReturn] = useState(() => Boolean(placeParam("xero")));
  // A business whose branches are shown together (*All branches*), instead of one venue.
  const [allOf, setAllOf] = useState<number | null>(null);
  const [owned, setOwned] = useState<{ id: number; name: string }[]>([]);
  // The platform owner chooses among the businesses with more than one branch; a business manager has their own.
  useEffect(() => {
    if (!owner) return;
    let live = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/businesses", { cache: "no-store" });
        const body = await readJson(res);
        if (live && res.ok && Array.isArray(body.businesses))
          setOwned(
            (body.businesses as { id: number; name: string; branches: unknown[] }[])
              .filter((b) => b.branches.length > 1)
              .map((b) => ({ id: b.id, name: b.name }))
          );
      } catch {
        // Without the list, the owner still has every venue on its own.
      }
    })();
    return () => {
      live = false;
    };
  }, [owner]);
  const together = owner ? owned : business && venues.length > 1 ? [business] : [];
  const [range, setRange] = useState(() => RANGES[0][1](venueToday(venues, venueId)));
  const [data, setData] = useState<{
    requestKey?: string;
    report: VenueReport;
    /** The period before, of the same length (lib/reports.ts `headlineFigures`). */
    previous?: HeadlineFigures | null;
    wallet: CreditPosition | null;
    venueCredit?: CreditPosition | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The customers section's answer, from the figures its panel reads (lib/report-answers.ts `customersAnswer`), for the period it was read for.
  const [customers, setCustomers] = useState<{ key: string; answer: Answer } | null>(null);

  // Back from Xero's consent screen for a venue: the report opens on that venue (lib/accounting-push.ts).
  useEffect(() => {
    const back = Number(placeParam("venue"));
    if (placeParam("xero") && venues.some((v) => v.id === back)) setVenueId(back);
  }, [venues]);

  // The latest venue and period asked for: an answer for one asked for earlier that arrives later is
  // dropped, so a venue's figures never show under another venue's name.
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    if (allOf !== null) {
      setBusy(false);
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/reports?venueId=${venueId}&from=${range.from}&to=${range.to}`,
        { cache: "no-store" }
      );
      const body = await readJson(res);
      if (mine !== asked.current) return;
      if (!res.ok) throw new Error(t.err(body, t("rpt.failed")));
      setData({ ...body, requestKey: `${venueId}:${range.from}:${range.to}` });
    } catch (err) {
      if (mine !== asked.current) return;
      setError(err instanceof Error ? err.message : t("rpt.failed"));
      setData(null);
    } finally {
      if (mine === asked.current) setBusy(false);
    }
  }, [venueId, range, t, allOf]);

  useEffect(() => {
    load();
  }, [load]);

  const requestKey = `${venueId}:${range.from}:${range.to}`;
  const currentData = data?.requestKey === requestKey ? data : null;
  const report = currentData?.report;
  const peakHour = report
    ? report.byHour.reduce((best, h) => (h.hours > best.hours ? h : best), report.byHour[0])
    : null;
  const hourPeak = report ? Math.max(1, ...report.byHour.map((h) => h.hours)) : 1;
  const perHour = around(t, "rpt.perHour", "amount");
  const sharedFloors = around(t, "rpt.sharedFloors", "pct");
  const previous = currentData?.previous ?? null;
  // What changed since the period before of the same length, under each figure at the top.
  const before = (now: number, was: number, show: (n: number) => string, withShare = true) =>
    previous && report ? (
      <div className="mt-1 text-xs text-slate-500" data-testid="vs-before">
        {t.plural("mgr.rpt.vsBefore", report.days, { change: changeText(now, was, show, withShare, t("mgr.rpt.new")) || t("mgr.rpt.noChange"), was: show(was) })}
      </div>
    ) : null;
  const showSharedHeadline = !!report && report.utilisation.courts.sellableHours <= 0 && report.utilisation.shared.sellableHours > 0;
  // An hour of the report's day, with *+1* past midnight (B186), as the week grid writes it.
  const hourName = (hour: number) => `${formatHour(hour % 24, t.locale)}${overnightMark(hour)}`;
  const points = (n: number) => t("mgr.rpt.points", { n: (Math.round(n * 1000) / 10).toLocaleString(intlTag(t.locale)) });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="text-lg font-semibold text-slate-900">{t("rpt.layout.overview")}</h2><p className="mt-1 text-xs text-slate-500">{t("rpt.layout.intro")}</p></div>
        <a href="#report-downloads" className="text-sm font-medium text-brand-700 underline underline-offset-2">{t("rpt.layout.downloads")}</a>
      </div>
      {/* Filters, one row, above everything they change. */}
      <div className="flex flex-wrap items-end gap-2">
        <select aria-label={t("q8b.l.venue")}
          value={allOf !== null ? `all:${allOf}` : venueId}
          onChange={(e) => {
            const chosen = e.target.value;
            if (chosen.startsWith("all:")) setAllOf(Number(chosen.slice(4)));
            else {
              setAllOf(null);
              setVenueId(Number(chosen));
            }
          }}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        >
          {venues.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
          {together.map((b) => (
            <option key={`all:${b.id}`} value={`all:${b.id}`}>
              {t("brx.option", { business: b.name })}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={range.from}
          aria-label={t("c.from")}
          onChange={(e) => setRange({ ...range, from: e.target.value })}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        />
        <StaffDateWords value={range.from} weekday={false} />
        <input
          type="date"
          value={range.to}
          aria-label={t("c.until")}
          min={range.from}
          onChange={(e) => setRange({ ...range, to: e.target.value })}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        />
        <StaffDateWords value={range.to} weekday={false} />
        {RANGES.map(([label, make]) => (
          <button
            key={label}
            onClick={() => setRange(make(venueToday(venues, venueId)))}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700"
          >
            {t(label)}
          </button>
        ))}
      </div>

      {allOf === null && error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {allOf !== null ? (
        <AllBranchesReport businessId={allOf} from={range.from} to={range.to} grid={(cells) => <WeekGrid cells={cells} />} trend={(months) => <MonthTrend months={months} range={range} />} />
      ) : (busy || (data !== null && currentData === null)) && !report ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          {t("rpt.working")}
        </div>
      ) : report ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">{t("rpt.layout.headlines")}</h3>
            <span className="text-xs tabular-nums text-slate-500">{shortDate(report.from, t.locale, true)} – {shortDate(report.to, t.locale, true)}</span>
          </div>
          {/* The four numbers the period is judged on. */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {t("rpt.collected")}
              </div>
              <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl text-brand-700">
                {ringgit(report.revenue.collected)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {t("rpt.ofBooked", { amount: ringgit(report.revenue.expected) })}
              </div>
              {previous && before(report.revenue.collected, previous.collected, ringgit)}
              <details className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
                <summary className="cursor-pointer font-medium text-brand-700">{t("rpt.layout.paymentDetails")}</summary>
              {report.revenue.tax && (
                <div className="mt-0.5 text-xs text-slate-600">
                  {t("rpt.includingTax", { tax: report.revenue.tax.name, amount: ringgit(report.revenue.tax.amount) })}
                </div>
              )}
              {report.collectedBy.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                  {report.collectedBy.map((c) => (
                    <li key={c.via} className="flex justify-between gap-2">
                      <span>{c.via in PAID_VIA_LABELS ? t(`c.via.${c.via as keyof typeof PAID_VIA_LABELS}`) : t("rpt.notRecorded")}</span>
                      <span className="font-medium">{ringgit(c.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-slate-500">{t("fx5.rpt.basis")}</p>
              {report.revenue.adjusted > 0 && (
                <div className="mt-1 text-xs text-slate-600">{t("fx5.rpt.adjusted", { amount: ringgit(report.revenue.adjusted) })}</div>
              )}
              {report.revenue.passPaid.bookings > 0 && (
                <div className="mt-1 text-xs text-slate-600">
                  {t("fx5.rpt.passPaid", { n: report.revenue.passPaid.bookings, amount: ringgit(report.revenue.passPaid.value) })}
                </div>
              )}
              {report.counterSales.sales > 0 && (
                <div className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
                  {t("rpt.counterSales")} <span className="font-medium">{ringgit(report.counterSales.total)}</span> ({report.counterSales.sales})
                </div>
              )}
              {(report.lights?.bookings ?? 0) > 0 && (
                <div className="mt-1 text-xs text-slate-600" data-testid="report-lights">
                  {t("lt.rpt.lights", { amount: ringgit(report.lights.amount), n: report.lights.bookings })}
                </div>
              )}
              {(report.extrasAdded?.purchases ?? 0) > 0 && (
                <div className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600" data-testid="report-extras-added">
                  {t("xa.rpt.added")} <span className="font-medium">{ringgit(report.extrasAdded.collected)}</span> ({report.extrasAdded.purchases})
                </div>
              )}
              {report.testTakings.bookings > 0 && (
                <div className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
                  {t.plural("r10a.rpt.tests", report.testTakings.bookings, { amount: ringgit(report.testTakings.collected) })}
                </div>
              )}
              </details>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {t("rpt.stillOwed")}
              </div>
              <div
                className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl ${
                  report.revenue.outstanding > 0 ? "text-amber-700" : "text-slate-500"
                }`}
              >
                {ringgit(report.revenue.outstanding)}
              </div>
              {/* Only the bookings with a balance above zero make up what is owed: free or paid-down ones are not counted, and with
                  nothing owed there is no count to give. */}
              {(report.revenue.owingBookings ?? 0) > 0 && (
                <div className="mt-0.5 text-xs text-slate-500" data-testid="owing-bookings">
                  {t.plural("rpt.acrossBookings", report.revenue.owingBookings!)}
                </div>
              )}
              {previous && before(report.revenue.outstanding, previous.outstanding, ringgit)}
              {/* A hold still running takes its slot now and is no money: said apart from every figure (B183). */}
              {(report.bookings.held?.bookings ?? 0) > 0 && (
                <div className="mt-1 text-xs text-slate-500" data-testid="held-now">
                  {t.plural("rpt.heldNow", report.bookings.held!.bookings, { amount: ringgit(report.bookings.held!.value), hours: report.bookings.held!.hours.toLocaleString(intlTag(t.locale)) })}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {showSharedHeadline ? t("rpt.layout.sharedHeadline") : t("rpt.howFull")}
              </div>
              <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl text-slate-900">
                {showSharedHeadline ? occupancyPercent(report.utilisation.shared.percent, intlTag(t.locale)) : report.utilisation.courts.sellableHours > 0 ? occupancyPercent(report.utilisation.courts.percent, intlTag(t.locale)) : "—"}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {showSharedHeadline ? t("rpt.activity.placeHours", { used: report.utilisation.shared.soldHours.toLocaleString(intlTag(t.locale)), available: report.utilisation.shared.sellableHours.toLocaleString(intlTag(t.locale)) }) : t("rpt.floor", {
                  sold: report.utilisation.courts.soldHours.toLocaleString(intlTag(t.locale)),
                  sellable: report.utilisation.courts.sellableHours.toLocaleString(intlTag(t.locale)),
                })}
              </div>
              {previous && !showSharedHeadline && report.utilisation.courts.sellableHours > 0 && previous.howFull.sellableHours > 0 && before(report.utilisation.courts.percent, previous.howFull.percent, points, false)}
              {report.utilisation.courts.sellableHours > 0 && (
                <div className="mt-1 text-xs text-slate-500">
                  {perHour[0]}
                  <span className="font-semibold text-slate-700">{ringgit(report.utilisation.revenuePerHour)}</span>
                  {perHour[1]}
                </div>
              )}
              {!showSharedHeadline && report.utilisation.shared.sellableHours > 0 && (
                <div className="mt-1 text-xs text-slate-500">
                  {sharedFloors[0]}
                  <span className="font-semibold text-slate-700">
                    {percent(report.utilisation.shared.percent)}
                  </span>
                  {sharedFloors[1]}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {t("rpt.cancelledNoShows")}
              </div>
              <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl text-slate-900">
                {report.bookings.cancelled + report.bookings.noShows}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {t("rpt.cancelledBreakdown", { cancelled: report.bookings.cancelled, noShows: report.bookings.noShows })}
              </div>
              {report.bookings.cancelledBy && report.bookings.cancelled > 0 && (
                <div className="mt-0.5 text-xs text-slate-500" data-testid="cancelled-by">
                  {t("rpt.cancelledBy", { staff: report.bookings.cancelledBy.staff, customer: report.bookings.cancelledBy.customer })}
                </div>
              )}
              {(report.bookings.released ?? 0) > 0 && (
                <div className="mt-0.5 text-xs text-slate-500" data-testid="released-holds">
                  {t.plural("rpt.releasedHolds", report.bookings.released)}
                </div>
              )}
              {previous && before(report.bookings.cancelled + report.bookings.noShows, previous.cancelledNoShows, (n) => n.toLocaleString(intlTag(t.locale)), false)}
            </div>
          </div>

          {!busy && report.venueId === venueId && report.from === range.from && report.to === range.to && (
            <VenueOpportunities key={`${venueId}:${range.from}:${range.to}`} report={report} today={venueToday(venues, venueId)} onHistory={() => {
              const today = venueToday(venues, venueId);
              const end = addDays(mondayOf(today), -1);
              setRange({ from: addDays(end, -55), to: end });
            }} />
          )}

          <ReportDisclosure id="report-finance" title={t("rpt.layout.finance")} description={t("rpt.layout.financeNote")} answer={<ReportAnswer answer={financeAnswer(report, previous)} />}>
          {/* Money by month. Only earns a chart once there is more than one. */}
          {report.byMonth.length > 1 && <MonthTrend months={report.byMonth} range={{ from: report.from, to: report.to }} />}
          {/* The bookings behind *still owed*, each with what it owes and its day's unpaid list. */}
          <OutstandingPayments bookings={report.outstandingBookings ?? []} venueId={report.venueId} today={venueToday(venues, venueId)} />

            {/* What the venue still owes people. Numbers, not a chart. */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold">{t("rpt.stillOwe")}</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {t("rpt.stillOweIntro")}
              </p>
              <dl className="mt-3 space-y-2 text-sm">
                {[
                  [
                    t("rpt.passEntries"),
                    report.liabilities.passBalances ? [t("rpt.ops.minutes", { n: report.liabilities.passBalances.minutes }), t("rpt.ops.entries", { n: report.liabilities.passBalances.entries })].join(" · ") : "—",
                    t("rpt.acrossPasses", { n: report.liabilities.passesLive }),
                  ],
                  [
                    t("rpt.memberships"),
                    `${report.liabilities.membershipsActive}`,
                    t("rpt.lapsing", { n: report.liabilities.membershipsExpiringSoon }),
                  ],
                  ...(currentData?.venueCredit
                    ? ([
                        [
                          t("rpt.venueCredit"),
                          ringgit(currentData.venueCredit.balance),
                          t("rpt.venueCreditNote", { n: currentData.venueCredit.customers }),
                        ],
                      ] as [string, string, string][])
                    : ([] as [string, string, string][])),
                  ...(currentData?.wallet
                    ? ([
                        [
                          currentData.venueCredit ? t("rpt.walletAny") : t("rpt.walletAll"),
                          ringgit(currentData.wallet.balance),
                          t("rpt.heldBy", { n: currentData.wallet.customers }),
                        ],
                      ] as [string, string, string][])
                    : ([] as [string, string, string][])),
                  // Customers below nothing after a chargeback: what they owe, kept apart, never netted or counted as income.
                  ...(
                    [
                      [currentData?.venueCredit, t("rpt.owedHere")],
                      [currentData?.wallet, currentData?.venueCredit ? t("rpt.owedAny") : t("rpt.owed")],
                    ] as [CreditPosition | null | undefined, string][]
                  )
                    .filter(([c]) => !!c && c.overdrawn.customers > 0)
                    .map(
                      ([c, label]) =>
                        [
                          label,
                          ringgit(c!.overdrawn.owing),
                          t("rpt.overdrawnNote", { n: c!.overdrawn.customers }),
                        ] as [string, string, string]
                    ),
                  // What is held for customers in ringgit (lib/reports.ts `venueOwes`); provisional, so it says so.
                  ...(
                    [
                      [t("fx5.rpt.owedVouchers"), ringgit(report.liabilities.owed.giftVouchers), report.liabilities.owed.giftVouchersLapsed > 0 ? t("fx5.rpt.owedVouchersNote", { amount: ringgit(report.liabilities.owed.giftVouchersLapsed) }) : ""],
                      [t("fx5.rpt.owedDeposits"), ringgit(report.liabilities.owed.bookingDeposits), ""],
                      [t("fx5.rpt.owedHire"), ringgit(report.liabilities.owed.hireDeposits), ""],
                      [t("fx5.rpt.owedRefunds"), ringgit(report.liabilities.owed.refunds), ""],
                      [t("fx5.rpt.owedTotal"), ringgit(report.liabilities.owed.total), t("fx5.rpt.owedTotalNote")],
                      [t("fx5.rpt.passValue"), ringgit(report.liabilities.owed.passValue), t("fx5.rpt.passValueNote")],
                    ] as [string, string, string][]
                  ),
                ].map(([label, value, note]) => (
                  // A term and its two descriptions straight in the group, as a list of definitions takes them; the value
                  // wraps under the label on a phone rather than running off it.
                  <div
                    key={label}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-slate-100 pb-2 last:border-0"
                  >
                    <dt className="min-w-0 font-medium text-slate-700">{label}</dt>
                    <dd className="ml-auto text-right font-semibold text-slate-900">{value}</dd>
                    {note && <dd className="basis-full text-xs text-slate-500">{note}</dd>}
                  </div>
                ))}
              </dl>
              {report.closedDays > 0 && (
                <p className="mt-3 text-xs text-slate-500">
                  {t.plural("rpt.closedDays", report.closedDays)}
                </p>
              )}
            </div>
          {/* More than a couple of measures per row: a table, not more colours. */}
          <ScrollRegion label={t("rpt.bySportTable")} className="rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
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
                {report.bySport.map((s) => (
                  <tr key={s.sport} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2">
                      <ActivityGlyph sport={s.sport} /> {sportLabel(t.customer, s.sport)}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{s.bookings}</td>
                    <td className="px-3 py-2 tabular-nums">{s.hours}</td>
                    <td className="px-3 py-2 tabular-nums">{ringgit(s.expected)}</td>
                    <td className="px-3 py-2 font-medium tabular-nums text-brand-700">
                      {ringgit(s.collected)}
                    </td>
                  </tr>
                ))}
                {report.bySport.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                      {t("rpt.nothingBooked", { venue: report.venueName, from: report.from, to: report.to })}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </ScrollRegion>


          </ReportDisclosure>
          <ReportDisclosure id="report-capacity" title={t("rpt.layout.capacity")} description={t("rpt.layout.capacityNote")} answer={<ReportAnswer answer={capacityAnswer(report.byWeekdayHour ?? [], report.utilisation.courts.sellableHours)} />}>
          {report.byWeekdayHour?.length > 0 && <WeekGrid cells={report.byWeekdayHour} />}
          {report.utilisation.capacity && report.utilisation.capacity.openHours > 0 && <CapacityAccount capacity={report.utilisation.capacity} />}
          <ActivityReportPanel activityUse={report.activityUse ?? []} programmes={[]} />
          {/* Per court: a ratio against a limit, so a meter each. */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold">{t("rpt.courtWork")}</h3>
            <div className="mt-3 space-y-2.5">
              {[...report.byCourt].sort((a, b) => Number(b.sellableHours > 0) - Number(a.sellableHours > 0) || b.utilisation - a.utilisation).map((c) => (
                <div key={c.courtId} className="flex flex-wrap items-center gap-3 text-sm">
                  <div className="w-44 shrink-0">
                    <ActivityGlyph sport={c.sport} /> {c.courtName}
                  </div>
                  <div
                    className="h-3 min-w-[8rem] flex-1 overflow-hidden rounded-full bg-slate-100"
                    title={t("rpt.courtTitle", { hours: c.hours, sellable: c.sellableHours })}
                  >
                    <div
                      className="h-full rounded-full bg-brand-600"
                      style={{
                        width:
                          c.sellableHours <= 0 ? 0 : `${Math.max(0, Math.min(100, c.utilisation * 100))}%`,
                      }}
                    />
                  </div>
                  <div className="w-14 shrink-0 text-right font-semibold tabular-nums">
                    {c.sellableHours > 0 ? percent(c.utilisation) : "—"}
                  </div>
                  {(c.outsideHours ?? 0) > 0.004 && (
                    <div className="w-28 shrink-0 text-right text-xs text-slate-500 tabular-nums" data-testid="court-outside">
                      {t("rpt.courtOutside", { n: (Math.round((c.outsideHours ?? 0) * 10) / 10).toLocaleString(intlTag(t.locale)) })}
                    </div>
                  )}
                  {c.inUseHours > c.hours && c.sellableHours > 0 && (
                    <div
                      className="w-24 shrink-0 text-right text-xs text-slate-500 tabular-nums"
                      title={t("rpt.inUseTitle")}
                    >
                      {t("rpt.inUse", { pct: percent(Math.min(1, c.inUseHours / c.sellableHours)) })}
                    </div>
                  )}
                  <div className="w-24 shrink-0 text-right text-slate-500 tabular-nums">
                    {ringgit(c.expected)}
                  </div>
                </div>
              ))}
              {report.byCourt.length === 0 && (
                <p className="text-sm text-slate-500">{t("rpt.noCourts")}</p>
              )}
            </div>
          </div>

          <details className="rounded-lg border border-slate-200 bg-white p-3"><summary className="cursor-pointer text-sm font-medium text-slate-700">{t("rpt.layout.volume")}</summary>
            {/* When the place is actually busy. One hue; the peak is the point. */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold">{t("rpt.hoursByTime")}</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {t("rpt.wherePeak")}
              </p>
              <div className="mt-4 flex h-32 items-end gap-0.5">
                {report.byHour.map((h) => (
                  <div
                    key={h.hour}
                    className="group relative flex flex-1 flex-col justify-end"
                    style={{ height: "100%" }}
                    title={t("rpt.hourTitle", { hour: hourName(h.hour), n: h.hours })}
                  >
                    <div
                      className={`w-full rounded-t ${
                        peakHour && h.hour === peakHour.hour && h.hours > 0
                          ? "bg-brand-700"
                          : "bg-brand-600"
                      } ${h.hours === 0 ? "bg-slate-100" : ""}`}
                      style={{
                        height: `${(h.hours / hourPeak) * 100}%`,
                      }}
                    />
                    <span className="pointer-events-none absolute -top-5 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium text-white group-hover:block">
                      {h.hours}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-1.5 flex justify-between text-xs text-slate-500">
                <span>{hourName(report.byHour[0]?.hour ?? 0)}</span>
                {peakHour && peakHour.hours > 0 && (
                  <span className="font-medium text-brand-700">
                    {t("rpt.busiest", { hour: hourName(peakHour.hour), n: peakHour.hours })}
                  </span>
                )}
                <span>{hourName(report.byHour[report.byHour.length - 1]?.hour ?? 0)}</span>
              </div>
              {report.byHour.some((h) => h.hour >= 24) && <p className="mt-1 text-xs text-slate-500" data-testid="plus-one-note">{t("rpt.viz.plusOne")}</p>}
              <details className="mt-3 text-xs text-slate-600">
                <summary className="cursor-pointer font-medium text-brand-700">{t("rpt.viz.values")}</summary>
                <table className="mt-2 w-full text-left tabular-nums">
                  <thead><tr><th scope="col">{t("rpt.viz.hour")}</th><th scope="col" className="text-right">{t("rpt.col.hours")}</th></tr></thead>
                  <tbody>{report.byHour.map((h) => <tr key={h.hour}><th scope="row" className="py-1 font-normal">{hourName(h.hour)}</th><td className="text-right">{h.hours.toLocaleString(intlTag(t.locale))}</td></tr>)}</tbody>
                </table>
              </details>
            </div>

          </details>
          </ReportDisclosure>
          <ReportDisclosure id="report-demand" title={t("rpt.layout.demand")} description={t("rpt.layout.demandNote")} answer={<ReportAnswer answer={demandAnswer(report.bySource ?? [])} />}>
          {/* Where the period's bookings came from, and the venue's own link's by tag (lib/booking-source.ts). */}
          <BookingSources bySource={report.bySource ?? []} byTag={report.byTag ?? []} />
          {report.demand && <DemandReportPanel demand={report.demand} venueId={report.venueId} />}

          </ReportDisclosure>
          <ReportDisclosure id="report-programmes" title={t("rpt.layout.programmes")} description={t("rpt.layout.programmesNote")} answer={<ReportAnswer answer={programmesAnswer(report.programmes ?? [], report.competitionAttendance)} />}>
          <ActivityReportPanel activityUse={[]} programmes={report.programmes ?? []} />
          {report.competitionAttendance && <CompetitionAttendancePanel data={report.competitionAttendance} venueId={report.venueId} />}
          {(!report.programmes?.length && !report.competitionAttendance?.competitions.length && !report.competitionAttendance?.bookings.length && !report.competitionAttendance?.registers.length) && <p className="text-sm text-slate-500">{t("rpt.layout.noProgrammes")}</p>}
          </ReportDisclosure>
        </>
      ) : null}
      {/* For the accountant: every booking, and every payment taken online, as a spreadsheet; for all branches, one file of each with a Branch column. */}
      <div id="report-downloads" className="scroll-mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
        <span className="font-semibold">
          {/* The period in words, as the rest of the page writes dates (the files' own columns stay ISO for spreadsheets). */}
          {t(allOf !== null ? "brx.download" : "rpt.download", { from: longDate(range.from, t.locale, false), to: longDate(range.to, t.locale, false) })}
        </span>
        {(["bookings", "payments", "journal", "summary", "management"] as const).map((kind) => (
          <a
            key={kind}
            href={
              allOf !== null
                ? `/api/admin/export/branches?businessId=${allOf}&from=${range.from}&to=${range.to}&kind=${kind}`
                : `/api/admin/export?venueId=${venueId}&from=${range.from}&to=${range.to}&kind=${kind}`
            }
            className="rounded-md border border-slate-300 px-3 py-1 font-medium text-brand-700 hover:border-brand-500"
          >
            {t(`rpt.export.${kind}`)}
          </a>
        ))}
        {allOf === null && report && !busy && <ManagementPrint report={report} />}
      </div>
      {/* Customers, coach pay, accounting and the activity log stay per branch (AllBranchesReport says so). */}
      {allOf === null && (
        <>
          <ReportDisclosure id="report-customers" title={t("rpt.layout.customers")} description={t("rpt.layout.customersNote")} answer={customers?.key === requestKey ? <ReportAnswer answer={customers.answer} /> : undefined}>
            <CustomerReportPanel venueId={venueId} from={range.from} to={range.to} onReport={(r) => setCustomers({ key: `${venueId}:${r.from}:${r.to}`, answer: customersAnswer(r.retention) })} />
          </ReportDisclosure>
          <ReportDisclosure id="report-administration" title={t("rpt.layout.administration")} description={t("rpt.layout.administrationNote")} initiallyOpen={accountingReturn}>
            <CoachPayoutsPanel venueId={venueId} from={range.from} to={range.to} />
            <AccountingPanel venueId={venueId} from={range.from} to={range.to} />
            <ActivityPanel venueId={venueId} from={range.from} to={range.to} />
          </ReportDisclosure>
        </>
      )}
    </div>
  );
}

/**
 * Booked value and money collected are independent measures, not components of
 * a stacked total: passes, adjustments and late cancellation receipts mean
 * expected minus collected is not outstanding (see RevenueLine).
 *
 * Bars start at zero (a negative month goes below it), share one axis, and fit the
 * width they are given: no sideways scroll on a phone. The exact figures are the
 * table under the chart, which is also what a screen reader reads.
 */
export function MonthTrend({ months, range }: { months: MonthLine[]; range?: { from: string; to: string } }) {
  const t = useStaffT();
  const { min, max } = chartDomain(months.flatMap((m) => [m.expected, m.collected]));
  const pos = (n: number) => ((n - min) / (max - min)) * 100;
  const zero = pos(0);
  const ticks = [...new Set([max, 0, min])].sort((a, b) => b - a);
  const longMonth = (month: string) => {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(intlTag(t.locale), { month: "long", year: "numeric", timeZone: "UTC" });
  };
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="month-trend">
      <h3 className="text-sm font-semibold">{t("rpt.takenByMonth")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("rpt.viz.monthNote")}</p>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600" aria-hidden="true">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 bg-slate-400" />{t("rpt.col.booked")}</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 bg-brand-600" />{t("rpt.collected")}</span>
      </div>
      <div className="mt-4" aria-hidden="true">
        <div className="flex gap-2">
          <div className="relative h-40 w-16 shrink-0 text-right text-[11px] tabular-nums text-slate-500">
            {ticks.map((n) => <span key={n} className="absolute right-1 translate-y-1/2" style={{ bottom: pos(n) + "%" }}>{ringgit(n)}</span>)}
          </div>
          <div className="relative flex h-40 min-w-0 flex-1 gap-1 sm:gap-2">
            {ticks.map((n) => <div key={n} className={"pointer-events-none absolute inset-x-0 border-t " + (n === 0 ? "border-slate-400" : "border-slate-200")} style={{ bottom: pos(n) + "%" }} />)}
            {months.map((m) => (
              <div key={m.month} className="relative h-full min-w-0 flex-1">
                {[m.expected, m.collected].map((v, j) => <div key={j} data-value={v} className={"absolute w-[38%] " + (j === 0 ? "left-[10%] bg-slate-400" : "left-[52%] bg-brand-600")} style={{ bottom: Math.min(zero, pos(v)) + "%", height: Math.abs(pos(v) - zero) + "%" }} />)}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-1 flex gap-2">
          <div className="w-16 shrink-0" />
          <div className="flex min-w-0 flex-1 gap-1 sm:gap-2">
            {months.map((m, i) => <div key={m.month} className="min-w-0 flex-1 truncate text-center text-[11px] font-medium text-slate-600">{monthLabel(m.month, t.locale, i === 0 || m.month.endsWith("-01"))}</div>)}
          </div>
        </div>
      </div>
      <table className="mt-3 w-full text-left text-xs tabular-nums">
        <caption className="sr-only">{t("rpt.takenByMonth")}</caption>
        <thead><tr className="border-b border-slate-200 text-slate-500">
          <th scope="col" className="py-1 font-medium">{t("rpt.viz.month")}</th>
          <th scope="col" className="py-1 text-right font-medium">{t("rpt.col.booked")}</th>
          <th scope="col" className="py-1 text-right font-medium">{t("rpt.collected")}</th>
        </tr></thead>
        <tbody>{months.map((m) => <tr key={m.month} className="border-b border-slate-100 last:border-0">
          <th scope="row" className="py-1 font-normal">{longMonth(m.month)}{range && monthIsPartial(m.month, range) && <span className="block text-[11px] text-slate-500">{t("rpt.viz.partial")}</span>}</th>
          <td className="py-1 text-right text-slate-600">{ringgit(m.expected)}</td>
          <td className="py-1 text-right font-semibold text-brand-700">{ringgit(m.collected)}</td>
        </tr>)}</tbody>
      </table>
    </section>
  );
}

/** A cell's shade by how full it was: one hue, light to dark, so the empty hours stand out as pale. */
function shade(fraction: number): string {
  if (fraction === 0) return "bg-white text-slate-500 ring-1 ring-inset ring-slate-200";
  if (fraction < 0.25) return "bg-brand-50 text-brand-800";
  if (fraction < 0.5) return "bg-brand-100 text-brand-900";
  if (fraction < 0.75) return "bg-brand-300 text-brand-900";
  return "bg-brand-600 text-white";
}

/**
 * How full each hour of each weekday was (lib/reports.ts `fullnessByWeekdayHour`): court-hours booked against
 * court-hours open, Monday first. Each cell carries its percentage as text, so nothing is read by colour alone.
 * The weekdays are the columns and the hours the rows, so the seven columns fit a phone without scrolling sideways.
 */
export function WeekGrid({ cells }: { cells: SlotFullness[] }) {
  const t = useStaffT();
  const first = cells.length ? Math.min(...cells.map((c) => c.hour)) : 0;
  const last = cells.length ? Math.max(...cells.map((c) => c.hour)) : -1;
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const byKey = new Map(cells.map((c) => [`${c.weekday}:${c.hour}`, c]));
  const [selected, setSelected] = useState<string | null>(null);
  const chosen = selected ? byKey.get(selected) : undefined;
  // 1 January 2024 was a Monday: the weekdays' short names in the staff language.
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(intlTag(t.locale), { weekday: "short", timeZone: "UTC" })
  );
  const round = (n: number) => (Math.round(n * 10) / 10).toLocaleString(intlTag(t.locale));
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold">{t("mgr.rpt.weekGrid")}</h3>
      <p className="mt-0.5 text-xs text-slate-500">{t("mgr.rpt.weekGridIntro")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]" aria-label={t("rpt.viz.occupancyLegend")}>
        {[["0%", 0], ["<25%", 0.1], ["25–<50%", 0.3], ["50–<75%", 0.6], ["75–100%", 0.8]].map(([label, value]) => <span key={label} className={"rounded px-2 py-1 " + shade(Number(value))}>{label}</span>)}
        <span className="rounded bg-slate-50 px-2 py-1 text-slate-500">– {t("rpt.viz.closed")}</span>
      </div>
      <table className="mt-3 w-full table-fixed border-separate border-spacing-0.5 text-[11px]" aria-label={t("mgr.rpt.weekGrid")}>
        <thead>
          <tr>
            <th className="w-14" />
            {days.map((day) => (
              <th key={day} scope="col" className="font-medium text-slate-500">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {hours.map((h) => {
            const hour = `${formatHour(h % 24, t.locale)}${overnightMark(h)}`;
            return (
              <tr key={h}>
                <th scope="row" className="whitespace-nowrap pr-1 text-left font-medium text-slate-600">
                  {hourHeading((h % 24) * 60, t.locale)}{overnightMark(h)}
                </th>
                {days.map((day, weekday) => {
                  const c = byKey.get(`${weekday}:${h}`);
                  if (!c || c.openHours === 0)
                    return (
                      <td key={weekday} title={t("mgr.rpt.slotClosed", { day, hour })} className="rounded bg-slate-50 py-1 text-center text-slate-300">
                        –
                      </td>
                    );
                  const fraction = Math.min(1, c.bookedHours / c.openHours);
                  return (
                    <td
                      key={weekday}
                      title={t("mgr.rpt.slotTitle", { day, hour, booked: round(c.bookedHours), open: round(c.openHours) })}
                      className={`rounded text-center font-semibold tabular-nums ${shade(fraction)}`}
                    >
                      <button type="button" className={`block min-h-8 w-full rounded focus-visible:outline-2 focus-visible:outline-offset-2 ${STAFF_TAP}`} aria-label={`${occupancyPercent(fraction, intlTag(t.locale))} · ${t("mgr.rpt.slotTitle", { day, hour, booked: round(c.bookedHours), open: round(c.openHours) })}`} aria-pressed={selected === `${weekday}:${h}`} onClick={() => setSelected(selected === `${weekday}:${h}` ? null : `${weekday}:${h}`)}>{occupancyPercent(fraction, intlTag(t.locale))}</button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {hours.some((h) => h >= 24) && <p className="mt-2 text-xs text-slate-500">{t("rpt.viz.plusOne")}</p>}
      {chosen && chosen.openHours > 0 && <p className="mt-3 text-sm font-medium text-slate-700" role="status">{t("mgr.rpt.slotTitle", { day: days[chosen.weekday], hour: `${formatHour(chosen.hour % 24, t.locale)}${overnightMark(chosen.hour)}`, booked: round(chosen.bookedHours), open: round(chosen.openHours) })}</p>}
    </div>
  );
}
