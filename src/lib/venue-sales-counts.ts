import { getDb } from "./db";
import { addDays, installZone, localDateOf } from "./time";
import { SALES_EVENTS, SALES_EVENT_NAMES, isSalesCount, type SalesEvent } from "./venue-sales-events";

/**
 * How the venue sales pages are used, as daily totals (ADR 0100,
 * docs/features/venue-guide.md#counting-the-sales-page): one row per day,
 * event and subject in `venue_sales_counts`, each count adding one. Nothing
 * about the visitor is read or kept: no cookie, no identifier, no address, no
 * device, no account, no third party. Only the platform owner sees the totals.
 */

export { SALES_EVENTS, isSalesCount, type SalesEvent };

/** How long a day's totals are kept: long enough to compare a month with the same month a year before. */
export const SALES_COUNT_DAYS_KEPT = 400;

/** How many days the platform owner's table covers, today included. */
export const SALES_COUNT_DAYS_SHOWN = 30;

/** The install's own date of a moment: a day starts at midnight where the install is, not in UTC. */
export function salesDay(now: Date = new Date()): string {
  return localDateOf(now.toISOString(), installZone());
}

/**
 * Whether the browser asked not to be tracked: `Sec-GPC: 1` (Global Privacy Control) or `DNT: 1`. Such a visit is
 * not counted at all, though counting keeps nothing about the visitor.
 */
export function declinedCounting(header: (name: string) => string | null): boolean {
  return header("sec-gpc")?.trim() === "1" || header("dnt")?.trim() === "1";
}

/** Adds one to today's total for this event and subject; false (nothing written) for anything not on the list. */
export async function countSalesEvent(event: string, subject: string, now: Date = new Date()): Promise<boolean> {
  if (!isSalesCount(event, subject)) return false;
  await getDb()
    .prepare(
      `INSERT INTO venue_sales_counts (day, event, subject, count) VALUES (?, ?, ?, 1)
       ON CONFLICT (day, event, subject) DO UPDATE SET count = venue_sales_counts.count + 1`
    )
    .run(salesDay(now), event, subject);
  return true;
}

/**
 * The same, for a count made beside something that matters more (an application being made): a failure is
 * logged and swallowed, so counting can never break what it counts.
 */
export async function countSalesEventQuietly(event: SalesEvent, subject: string): Promise<void> {
  try {
    await countSalesEvent(event, subject);
  } catch (err) {
    console.error("[mysenam] could not count a sales page event:", err instanceof Error ? err.message : err);
  }
}

export interface SalesTotal {
  event: SalesEvent;
  subject: string;
  count: number;
}

export interface SalesDayTotals {
  day: string;
  /** Every event's total that day, all subjects together; 0 where nothing was counted. */
  counts: Record<SalesEvent, number>;
}

export interface SalesCountsReport {
  /** The first and last day covered, the install's own dates. */
  from: string;
  to: string;
  /** Each event and subject counted in the period, by event in the list's order, then the most first. */
  totals: SalesTotal[];
  /** Each day of the period with anything counted, the latest first. */
  days: SalesDayTotals[];
}

/** The platform owner's table: the last `days` days' totals, by event and subject, and by day. */
export async function salesCounts(days: number = SALES_COUNT_DAYS_SHOWN, now: Date = new Date()): Promise<SalesCountsReport> {
  const to = salesDay(now);
  const from = addDays(to, -(days - 1));
  const rows = (await getDb()
    .prepare("SELECT day, event, subject, count FROM venue_sales_counts WHERE day >= ? AND day <= ?")
    .all(from, to)) as { day: string; event: string; subject: string; count: number }[];
  const known = rows.filter((r) => isSalesCount(r.event, r.subject)) as { day: string; event: SalesEvent; subject: string; count: number }[];

  const totals = new Map<string, SalesTotal>();
  const byDay = new Map<string, SalesDayTotals>();
  for (const r of known) {
    const key = `${r.event}\u0000${r.subject}`;
    const total = totals.get(key) ?? { event: r.event, subject: r.subject, count: 0 };
    total.count += Number(r.count);
    totals.set(key, total);
    const day = byDay.get(r.day) ?? { day: r.day, counts: Object.fromEntries(SALES_EVENT_NAMES.map((e) => [e, 0])) as Record<SalesEvent, number> };
    day.counts[r.event] += Number(r.count);
    byDay.set(r.day, day);
  }
  const order = (e: SalesEvent) => SALES_EVENT_NAMES.indexOf(e);
  return {
    from,
    to,
    totals: [...totals.values()].sort((a, b) => order(a.event) - order(b.event) || b.count - a.count || a.subject.localeCompare(b.subject)),
    days: [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day)),
  };
}

/** Days older than the period kept: the daily retention run (lib/privacy.ts). */
export async function pruneSalesCounts(today: string = salesDay()): Promise<void> {
  await getDb().prepare("DELETE FROM venue_sales_counts WHERE day < ?").run(addDays(today, -SALES_COUNT_DAYS_KEPT));
}
