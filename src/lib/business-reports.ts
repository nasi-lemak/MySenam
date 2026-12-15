import { getDb } from "./db";
import type { Admin } from "./admin-auth";
import { canAccessVenue, isOwner } from "./admin-auth";
import { creditScope } from "./mode";
import { region, roundMoney } from "./region";
import {
  headlineFigures,
  previousPeriod,
  venueCreditLiability,
  venueReport,
  type CreditPosition,
  type FloorCapacity,
  type HeadlineFigures,
  type HourLine,
  type MonthLine,
  type SlotFullness,
  type SportLine,
  type UseSplit,
  type VenueReport,
} from "./reports";
import { bookingsTable, paymentsTable, tableCsv, type CsvTable } from "./export";
import { addTotals, journalTable, journalTotals, summaryTable } from "./accounting";
import { BOOKING_CHANNELS } from "./booking-source";
import { businessManagementCsv } from "./management-report-csv";

/**
 * Every branch of a business at once (docs/features/reporting.md#all-branches-at-once): the period report of each
 * branch side by side, and a total made by adding the branches' own figures, never by a calculation of its own that
 * could disagree with them. Each branch's column is `venueReport` for that branch, exactly what choosing it alone
 * shows.
 *
 * For whoever's account covers the whole business: its managers, and the platform owner choosing one business. A
 * branch's own staff (manager or front desk) are refused, whichever business they ask for: they see their own branch
 * and nothing else (docs/architecture/tenancy.md).
 *
 * All the branches' money is in one currency: venues carry none of their own, every amount in an install is in its
 * region's (lib/region.ts), so adding branches never adds ringgit to dollars. The report says which (`currency`), and
 * tests/business-reports.test.ts fails if a venue ever gains a currency of its own.
 */

/** At most this many branches in one report: each is read on its own (a report's queries per branch), which is fine for the businesses on a marketplace and too slow past this. */
export const MAX_BRANCHES = 20;

export type BranchesRefusal = { ok: false; status: 400 | 403 | 404; error: string };

export interface ReportedBusiness {
  id: number;
  name: string;
  /** Its branches, by name. */
  branches: { id: number; name: string }[];
}

/**
 * The business whose branches this member of staff may see together, or why not. A business manager gets their own
 * (asking for another is refused); the platform owner must say which (`asked`); branch staff are refused.
 */
export async function branchesToReport(admin: Admin, asked: number | null): Promise<{ ok: true; business: ReportedBusiness } | BranchesRefusal> {
  if (admin.venueId !== null) return { ok: false, status: 403, error: "Only a business's managers see all its branches together." };
  let businessId: number;
  if (admin.businessId !== null) {
    if (asked !== null && asked !== admin.businessId) return { ok: false, status: 403, error: "You do not manage that business." };
    businessId = admin.businessId;
  } else if (isOwner(admin)) {
    if (asked === null) return { ok: false, status: 400, error: "Choose a business." };
    businessId = asked;
  } else {
    return { ok: false, status: 403, error: "Only a business's managers see all its branches together." };
  }
  const db = getDb();
  const business = (await db.prepare("SELECT id, name FROM businesses WHERE id = ?").get(businessId)) as { id: number; name: string } | undefined;
  if (!business) return { ok: false, status: 404, error: "Business not found." };
  const branches = ((await db.prepare("SELECT id, name FROM venues WHERE business_id = ? ORDER BY name, id").all(businessId)) as { id: number; name: string }[])
    // The same answer `denyVenue` gives for each one alone.
    .filter((v) => canAccessVenue(admin, v.id));
  if (branches.length === 0) return { ok: false, status: 404, error: "That business has no branches." };
  if (branches.length > MAX_BRANCHES)
    return { ok: false, status: 400, error: `A report of all branches covers at most ${MAX_BRANCHES} branches. Choose a branch.` };
  return { ok: true, business: { id: business.id, name: business.name, branches } };
}

/** One branch's column: its own period report, and its figures for the period before (`headlineFigures`). */
export interface BranchColumn {
  report: VenueReport;
  previous: HeadlineFigures | null;
}

/** The branches added together, figure by figure. What a single branch's report has, less what belongs to one place. */
export interface BranchesTotal {
  bookings: VenueReport["bookings"];
  revenue: VenueReport["revenue"];
  collectedBy: VenueReport["collectedBy"];
  counterSales: VenueReport["counterSales"];
  testTakings: VenueReport["testTakings"];
  /** Hours added, and the share worked out from the added hours (never the shares averaged). */
  utilisation: VenueReport["utilisation"];
  bySport: SportLine[];
  /** Bookings by where they came from, and the venues' own links' by campaign tag, every branch's added (a tag by its words). */
  bySource: VenueReport["bySource"];
  byTag: VenueReport["byTag"];
  byMonth: MonthLine[];
  byHour: HourLine[];
  /** Each weekday's hour, every branch's courts together, each in its own local time. */
  byWeekdayHour: SlotFullness[];
  /**
   * Passes, memberships, vouchers, deposits and refunds are each sold or held at one branch, so they add. Stored credit
   * is the business's (spendable at every branch, lib/reports.ts `venueCreditLiability`): every branch's report shows
   * the same whole, so it is counted once here, and `owed.total` is the branches' totals without it, plus it once.
   */
  liabilities: VenueReport["liabilities"];
  /** The figures at the top for the period before, added the same way; null when no branch has them. */
  previous: HeadlineFigures | null;
}

export interface BusinessReport {
  business: { id: number; name: string };
  from: string;
  to: string;
  /** The install's currency (ISO 4217): every branch's money is in it. */
  currency: string;
  branches: BranchColumn[];
  total: BranchesTotal;
  /** Stored credit where it is the business's (credit per venue), customer by customer: once for the business, not per branch. */
  storedCredit: CreditPosition | null;
}

const add = (list: number[]) => list.reduce((s, n) => s + n, 0);
/** The order channels are shown in (lib/booking-source.ts), those not recorded last. */
const SOURCE_ORDER: string[] = [...BOOKING_CHANNELS, "unrecorded"];
const money2 = (list: number[]) => roundMoney(add(list));
const hours2 = (list: number[]) => Math.round(add(list) * 100) / 100;
const split = (list: UseSplit[]): UseSplit => {
  const sold = hours2(list.map((u) => u.soldHours));
  const sellable = hours2(list.map((u) => u.sellableHours));
  return { soldHours: sold, sellableHours: sellable, percent: sellable === 0 ? 0 : sold / sellable };
};

/** The branches' floors accounted for, term by term, added (each branch's own floor, never one shared between them). */
function addCapacity(list: FloorCapacity[]): FloorCapacity {
  const sum = (pick: (c: FloorCapacity) => number) => hours2(list.map(pick));
  return {
    openHours: sum((c) => c.openHours),
    unavailableHours: sum((c) => c.unavailableHours),
    programmeHours: sum((c) => c.programmeHours),
    sellableHours: sum((c) => c.sellableHours),
    reservedHours: sum((c) => c.reservedHours),
    revenueHours: sum((c) => c.revenueHours),
    heldHours: sum((c) => c.heldHours),
    outsideHours: sum((c) => c.outsideHours),
    physical: {
      sellableHours: sum((c) => c.physical.sellableHours),
      checkedInHours: sum((c) => c.physical.checkedInHours),
      bookings: add(list.map((c) => c.physical.bookings)),
      recorded: add(list.map((c) => c.physical.recorded)),
    },
  };
}

/** Lines with the same key merged, their numbers added by `merge`, in the order first seen (or sorted by `order`). */
function mergeBy<T, K>(lists: T[][], key: (t: T) => K, merge: (a: T, b: T) => T): T[] {
  const out = new Map<K, T>();
  for (const list of lists) for (const item of list) {
    const k = key(item);
    const was = out.get(k);
    out.set(k, was === undefined ? { ...item } : merge(was, item));
  }
  return [...out.values()];
}

/**
 * The branches' reports added together. Pure: every figure is a sum of the branches' own (money to the sen), and every
 * share is worked out from summed hours, so the total column is the columns beside it added up.
 */
export function addBranches(columns: BranchColumn[]): BranchesTotal {
  const reports = columns.map((c) => c.report);
  const of = <T>(pick: (r: VenueReport) => T) => reports.map(pick);
  const taxes = reports.map((r) => r.revenue.tax).filter((t): t is { name: string; amount: number } => t !== null);
  const taxNames = [...new Set(taxes.map((t) => t.name))];
  const floorTakings = money2(of((r) => r.utilisation.floorTakings ?? 0));
  const courts = split(of((r) => r.utilisation.courts));
  const credit = reports[0]?.liabilities.owed.storedCredit ?? null;
  const owed = of((r) => r.liabilities.owed);
  const previous = columns.map((c) => c.previous).filter((p): p is HeadlineFigures => p !== null);

  return {
    bookings: {
      confirmed: add(of((r) => r.bookings.confirmed)),
      cancelled: add(of((r) => r.bookings.cancelled)),
      ...(reports.every((r) => r.bookings.cancelledBy)
        ? { cancelledBy: { staff: add(of((r) => r.bookings.cancelledBy!.staff)), customer: add(of((r) => r.bookings.cancelledBy!.customer)) } }
        : {}),
      released: add(of((r) => r.bookings.released ?? 0)),
      ...(reports.every((r) => r.bookings.held)
        ? {
            held: {
              bookings: add(of((r) => r.bookings.held!.bookings)),
              value: money2(of((r) => r.bookings.held!.value)),
              hours: hours2(of((r) => r.bookings.held!.hours)),
            },
          }
        : {}),
      noShows: add(of((r) => r.bookings.noShows)),
      hours: hours2(of((r) => r.bookings.hours)),
    },
    revenue: {
      expected: money2(of((r) => r.revenue.expected)),
      collected: money2(of((r) => r.revenue.collected)),
      outstanding: money2(of((r) => r.revenue.outstanding)),
      ...(reports.every((r) => r.revenue.owingBookings !== undefined) ? { owingBookings: add(of((r) => r.revenue.owingBookings!)) } : {}),
      adjusted: money2(of((r) => r.revenue.adjusted)),
      passPaid: { bookings: add(of((r) => r.revenue.passPaid.bookings)), value: money2(of((r) => r.revenue.passPaid.value)) },
      lateKept: money2(of((r) => r.revenue.lateKept)),
      // A tax each branch names itself (SST, GST): named once where they agree.
      tax: taxes.length === 0 ? null : { name: taxNames.join(" / "), amount: money2(taxes.map((t) => t.amount)) },
    },
    collectedBy: mergeBy(
      of((r) => r.collectedBy),
      (c) => c.via,
      (a, b) => ({ via: a.via, amount: roundMoney(a.amount + b.amount), bookings: a.bookings + b.bookings })
    ).sort((a, b) => b.amount - a.amount),
    counterSales: { sales: add(of((r) => r.counterSales.sales)), total: money2(of((r) => r.counterSales.total)) },
    testTakings: { bookings: add(of((r) => r.testTakings.bookings)), collected: money2(of((r) => r.testTakings.collected)) },
    utilisation: {
      courts,
      ...(reports.every((r) => r.utilisation.capacity) ? { capacity: addCapacity(of((r) => r.utilisation.capacity!)) } : {}),
      shared: split(of((r) => r.utilisation.shared)),
      floorTakings,
      revenuePerHour: courts.sellableHours === 0 ? 0 : roundMoney(floorTakings / courts.sellableHours),
    },
    bySport: mergeBy(
      of((r) => r.bySport),
      (s) => s.sport,
      (a, b) => ({
        sport: a.sport,
        bookings: a.bookings + b.bookings,
        hours: Math.round((a.hours + b.hours) * 100) / 100,
        expected: roundMoney(Number(a.expected) + Number(b.expected)),
        collected: roundMoney(a.collected + b.collected),
      })
    ).sort((a, b) => b.expected - a.expected),
    // In the order each branch gives them (`BOOKING_CHANNELS`, then those not recorded).
    bySource: mergeBy(
      of((r) => r.bySource ?? []),
      (l) => l.channel,
      (a, b) => ({ channel: a.channel, bookings: a.bookings + b.bookings, expected: roundMoney(a.expected + b.expected), collected: roundMoney(a.collected + b.collected) })
    ).sort((a, b) => SOURCE_ORDER.indexOf(a.channel) - SOURCE_ORDER.indexOf(b.channel)),
    byTag: mergeBy(
      of((r) => r.byTag ?? []),
      (l) => l.tag,
      (a, b) => ({ tag: a.tag, bookings: a.bookings + b.bookings, expected: roundMoney(a.expected + b.expected), collected: roundMoney(a.collected + b.collected) })
    ).sort((a, b) => b.bookings - a.bookings || b.expected - a.expected || a.tag.localeCompare(b.tag)),
    byMonth: mergeBy(
      of((r) => r.byMonth),
      (m) => m.month,
      (a, b) => ({ month: a.month, expected: roundMoney(Number(a.expected) + Number(b.expected)), collected: roundMoney(a.collected + b.collected), hours: a.hours + b.hours })
    ).sort((a, b) => a.month.localeCompare(b.month)),
    byHour: mergeBy(
      of((r) => r.byHour),
      (h) => h.hour,
      (a, b) => ({ hour: a.hour, hours: a.hours + b.hours })
    ).sort((a, b) => a.hour - b.hour),
    byWeekdayHour: mergeBy(
      of((r) => r.byWeekdayHour ?? []),
      (c) => c.weekday * 100 + c.hour,
      (a, b) => ({ weekday: a.weekday, hour: a.hour, bookedHours: a.bookedHours + b.bookedHours, openHours: a.openHours + b.openHours })
    ).sort((a, b) => a.weekday - b.weekday || a.hour - b.hour),
    liabilities: {
      passEntriesUnspent: add(of((r) => Number(r.liabilities.passEntriesUnspent))),
      ...(reports.every(r => r.liabilities.passBalances !== undefined) ? { passBalances: {
        minutes: add(of(r => r.liabilities.passBalances!.minutes)),
        entries: add(of(r => r.liabilities.passBalances!.entries)),
      } } : {}),
      passesLive: add(of((r) => Number(r.liabilities.passesLive))),
      membershipsActive: add(of((r) => Number(r.liabilities.membershipsActive))),
      membershipsExpiringSoon: add(of((r) => Number(r.liabilities.membershipsExpiringSoon))),
      owed: {
        storedCredit: credit,
        giftVouchers: money2(owed.map((o) => o.giftVouchers)),
        giftVouchersLapsed: money2(owed.map((o) => o.giftVouchersLapsed)),
        bookingDeposits: money2(owed.map((o) => o.bookingDeposits)),
        hireDeposits: money2(owed.map((o) => o.hireDeposits)),
        refunds: money2(owed.map((o) => o.refunds)),
        passValue: money2(owed.map((o) => o.passValue)),
        // Each branch's total without the business's credit, added, and the credit once.
        total: roundMoney(add(owed.map((o) => o.total - (o.storedCredit ?? 0))) + (credit ?? 0)),
      },
    },
    previous:
      previous.length === 0
        ? null
        : {
            from: previous[0].from,
            to: previous[0].to,
            collected: money2(previous.map((p) => p.collected)),
            outstanding: money2(previous.map((p) => p.outstanding)),
            howFull: split(previous.map((p) => p.howFull)),
            cancelledNoShows: add(previous.map((p) => p.cancelledNoShows)),
          },
  };
}

/** Each branch's period report and the total of them, for a business `branchesToReport` let this member of staff see. */
export async function businessReport(business: ReportedBusiness, from: string, to: string, options: { extended?: boolean } = {}): Promise<BusinessReport> {
  const before = previousPeriod(from, to);
  const branches: BranchColumn[] = [];
  // One branch after another: each report is a few dozen queries of its own, and capped at MAX_BRANCHES.
  for (const b of business.branches) {
    const report = await venueReport(b.id, from, to, options);
    if (!report) continue;
    branches.push({ report, previous: await headlineFigures(b.id, before.from, before.to) });
  }
  return {
    business: { id: business.id, name: business.name },
    from,
    to,
    currency: region().currency.code,
    branches,
    total: addBranches(branches),
    storedCredit: creditScope() === "venue" && business.branches.length > 0 ? await venueCreditLiability(business.branches[0].id) : null,
  };
}

export const BRANCH_EXPORTS = ["bookings", "payments", "journal", "summary", "management"] as const;
export type BranchExport = (typeof BRANCH_EXPORTS)[number];

/** The name every row of a branch carries in the first column; the summary's added rows carry this instead. */
export const ALL_BRANCHES = "All branches";

/**
 * One spreadsheet of a kind for every branch: each branch's own rows, as its own export has them, with the branch's
 * name in a first column, `Branch`, so the accountant can filter or pivot by it. The sales summary adds, after the
 * branches' rows, the branches' totals added together (`addTotals`), under *All branches*.
 *
 * One file with a column rather than a zip of files: the exports are already built as rows (lib/export.ts `toCsv`),
 * so this is the same writer, and the install has no zip library; one file also opens in Excel as it is.
 */
export async function branchesCsv(kind: BranchExport, business: ReportedBusiness, from: string, to: string): Promise<string> {
  if (kind === "management") return businessManagementCsv(await businessReport(business, from, to));
  const tables: { branch: string; table: CsvTable }[] = [];
  if (kind === "summary") {
    const each = [];
    for (const b of business.branches) {
      const t = await journalTotals(b.id, from, to);
      each.push(t);
      tables.push({ branch: b.name, table: summaryTable(t) });
    }
    tables.push({ branch: ALL_BRANCHES, table: summaryTable(addTotals(each)) });
  } else {
    const make = { bookings: bookingsTable, payments: paymentsTable, journal: journalTable }[kind];
    for (const b of business.branches) tables.push({ branch: b.name, table: await make(b.id, from, to) });
  }
  const header = ["Branch", ...(tables[0]?.table.header ?? [])];
  return tableCsv({ header, rows: tables.flatMap(({ branch, table }) => table.rows.map((r) => [branch, ...r])) });
}
