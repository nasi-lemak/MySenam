/**
 * The one sentence each report section opens with (docs/features/reporting.md#the-answer-first), worked out from the
 * period's own figures and a real comparison: the period before of the same length, or one part of the period against
 * the others. Deterministic: the same figures always give the same sentence. No cause is guessed and no advice given;
 * where the figures are missing, incomplete or have nothing to compare with, the sentence says so.
 *
 * Each answer is a phrase of the staff dictionary (lib/staff-i18n/reports.ts, `rpt.ans.`) and its values, unformatted:
 * the screen formats money, counts, shares and dates in the reader's language (components/admin/ReportAnswer.tsx).
 */
import type { StaffPhrase } from "./staff-i18n";
import type { SlotFullness, VenueReport, HeadlineFigures, OutstandingBooking } from "./reports";
import type { ProgrammeActivity } from "./activity-report-math";
import type { CompetitionAttendanceReport } from "./competition-report-math";
import type { CustomerRetention } from "./customer-retention";

export type AnswerValue =
  | { money: number }
  | { count: number }
  | { percent: number }
  | { date: string }
  | { phrase: StaffPhrase }
  | { text: string };

export interface Answer {
  /** A phrase, or with `n` the stem of a plural phrase (`_one`, `_other`). */
  stem: string;
  n?: number;
  vars: Record<string, AnswerValue>;
}

/** How a change compares: a change that rounds to under one percent is level. */
export type Trend = "up" | "down" | "flat";
export function trendOf(now: number, was: number): { trend: Trend; share: number } {
  const share = was === 0 ? 0 : Math.abs(now - was) / Math.abs(was);
  if (Math.round(share * 100) === 0) return { trend: "flat", share: 0 };
  return { trend: now > was ? "up" : "down", share };
}

/** Days in a period, both ends counted. */
export function daysIn(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * Money: collected revenue against the period before of the same length. Nothing played and nothing collected is
 * missing data; nothing collected before is no comparison.
 */
export function financeAnswer(
  r: { from: string; to: string; bookings: { confirmed: number }; revenue: { collected: number; expected: number } },
  previous: Pick<HeadlineFigures, "collected"> | null
): Answer {
  const days = daysIn(r.from, r.to);
  if (r.bookings.confirmed === 0 && r.revenue.collected === 0 && r.revenue.expected === 0) return { stem: "rpt.ans.finance.none", vars: {} };
  if (!previous || previous.collected <= 0) return { stem: "rpt.ans.finance.noCompare", n: days, vars: { now: { money: r.revenue.collected } } };
  const { trend, share } = trendOf(r.revenue.collected, previous.collected);
  return {
    stem: `rpt.ans.finance.${trend}`,
    n: days,
    vars: { now: { money: r.revenue.collected }, was: { money: previous.collected }, pct: { percent: share } },
  };
}

/** What the outstanding-payments list asks for: the standing bookings already played that still owe, and those to come. */
export function owedAnswer(list: readonly OutstandingBooking[], today: string): Answer {
  const owing = list.filter((b) => b.owing > 0.004);
  const played = owing.filter((b) => b.date < today);
  const coming = owing.filter((b) => b.date >= today);
  const sum = (l: OutstandingBooking[]) => Math.round(l.reduce((n, b) => n + b.owing, 0) * 100) / 100;
  if (played.length > 0) return { stem: "rpt.ans.owed.played", n: played.length, vars: { amount: { money: sum(played) } } };
  if (coming.length > 0) return { stem: "rpt.ans.owed.coming", n: coming.length, vars: { amount: { money: sum(coming) } } };
  return { stem: "rpt.ans.owed.none", vars: {} };
}

/** The parts of the week the capacity answer compares, in the order a tie is settled. */
export const WEEK_PARTS = [
  "weekdayMorning",
  "weekdayAfternoon",
  "weekdayEvening",
  "weekdayLate",
  "weekendMorning",
  "weekendAfternoon",
  "weekendEvening",
  "weekendLate",
] as const;
export type WeekPart = (typeof WEEK_PARTS)[number];

/** The part of the week an hour of the grid is in: Monday to Friday or the weekend; before noon, to 5 PM, to midnight, past it. */
export function weekPartOf(weekday: number, hour: number): WeekPart {
  const days = weekday >= 5 ? "weekend" : "weekday";
  const part = hour >= 24 ? "Late" : hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";
  return `${days}${part}` as WeekPart;
}

/**
 * Capacity: which part of the week had the most sellable court-floor hours left unbooked, from the week grid (the
 * same hours as utilisation: sellable, less what bookings took). No sellable floor is missing data.
 */
export function capacityAnswer(cells: readonly SlotFullness[], sellableHours: number): Answer {
  const open = cells.reduce((n, c) => n + c.openHours, 0);
  if (sellableHours <= 0 || open <= 0) return { stem: "rpt.ans.capacity.none", vars: {} };
  const parts = new Map<WeekPart, { open: number; unused: number }>();
  for (const c of cells) {
    const key = weekPartOf(c.weekday, c.hour);
    const p = parts.get(key) ?? { open: 0, unused: 0 };
    p.open += c.openHours;
    p.unused += Math.max(0, c.openHours - c.bookedHours);
    parts.set(key, p);
  }
  let best: WeekPart | null = null;
  for (const key of WEEK_PARTS) {
    const p = parts.get(key);
    if (p && p.unused > 0.004 && (best === null || p.unused > parts.get(best)!.unused + 1e-9)) best = key;
  }
  if (best === null) return { stem: "rpt.ans.capacity.full", vars: {} };
  const p = parts.get(best)!;
  return {
    stem: "rpt.ans.capacity.most",
    vars: { part: { phrase: `rpt.ans.part.${best}` as StaffPhrase }, unused: { count: round1(p.unused) }, open: { count: round1(p.open) } },
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Where bookings came from: the channel that brought the most, against the period's whole. */
export function demandAnswer(bySource: VenueReport["bySource"]): Answer {
  const total = bySource.reduce((n, l) => n + l.bookings, 0);
  if (total === 0) return { stem: "rpt.ans.demand.none", vars: {} };
  const recorded = bySource.filter((l) => l.channel !== "unrecorded");
  if (recorded.every((l) => l.bookings === 0)) return { stem: "rpt.ans.demand.unrecorded", vars: {} };
  // The first in the report's order wins a tie.
  const top = recorded.reduce((best, l) => (l.bookings > best.bookings ? l : best));
  return {
    stem: "rpt.ans.demand.top",
    vars: { channel: { phrase: `bsrc.ch.${top.channel}` as StaffPhrase }, n: { count: top.bookings }, total: { count: total } },
  };
}

/**
 * Programmes: class places filled against places offered; without classes, the coached lessons; without either, the
 * competitions that started. None of them is missing data.
 */
export function programmesAnswer(programmes: readonly ProgrammeActivity[], competitions: CompetitionAttendanceReport | undefined): Answer {
  const offered = programmes.reduce((n, p) => n + p.offeredPlaces, 0);
  const enrolled = programmes.reduce((n, p) => n + p.enrolledPlaces, 0);
  if (offered > 0)
    return { stem: "rpt.ans.prog.classes", vars: { enrolled: { count: enrolled }, offered: { count: offered }, pct: { percent: enrolled / offered } } };
  const lessons = programmes.reduce((n, p) => n + p.coachedBookings, 0);
  if (lessons > 0) return { stem: "rpt.ans.prog.lessons", n: lessons, vars: {} };
  const events = (competitions?.competitions ?? []).reduce((n, c) => n + c.events, 0);
  const entries = (competitions?.competitions ?? []).reduce((n, c) => n + c.entries, 0);
  if (events > 0) return { stem: "rpt.ans.prog.competitions", n: events, vars: { entries: { count: entries } } };
  return { stem: "rpt.ans.prog.none", vars: {} };
}

/**
 * Customers: identified customers who booked on the period's finished days, against the same number of days before
 * (lib/customer-retention.ts). No finished day yet is missing data; nobody before is no comparison.
 */
export function customersAnswer(retention: CustomerRetention | null | undefined): Answer {
  if (!retention) return { stem: "rpt.ans.cust.unfinished", vars: {} };
  const now = retention.currentCustomers;
  const was = retention.previousCustomers;
  const before = { from: { date: retention.previous.from }, to: { date: retention.previous.to } };
  if (now === 0 && was === 0) return { stem: "rpt.ans.cust.none", vars: {} };
  if (was === 0) return { stem: "rpt.ans.cust.noCompare", n: now, vars: before };
  const { trend } = trendOf(now, was);
  return { stem: `rpt.ans.cust.${trend}`, n: now, vars: { ...before, diff: { count: Math.abs(now - was) } } };
}

/** All branches: the branch with the most bookings, against all of them. */
export function branchAnswer(branches: readonly { venueName: string; bookings: number }[]): Answer {
  const total = branches.reduce((n, b) => n + b.bookings, 0);
  if (total === 0) return { stem: "rpt.ans.branch.none", vars: {} };
  const top = branches.reduce((best, b) => (b.bookings > best.bookings ? b : best));
  return { stem: "rpt.ans.branch.top", vars: { branch: { text: top.venueName }, n: { count: top.bookings }, total: { count: total } } };
}
