import type { VenueReport } from "./reports";
import type { BranchesTotal, BusinessReport } from "./business-reports";
import type { CustomerReport } from "./customer-report";
import { retentionRate } from "./customer-retention";
import { monthIsPartial } from "./report-visuals";
import { capacityFraction } from "./activity-report-math";
import { REPORT_DEFINITIONS } from "./report-definitions";

type Metric = { key: string; value: number | null; unit: string };
type Summary = Pick<VenueReport, "bookings" | "revenue" | "utilisation" | "counterSales" | "testTakings">;
export function managementSummary(r: Summary): Metric[] {
  const metric = (key: string, value: number | null, unit: string): Metric => ({ key, value, unit });
  const floor = r.utilisation.courts;
  const shared = r.utilisation.shared;
  const cap = r.utilisation.capacity;
  return [
    metric("booked", r.revenue.expected, "currency"),
    metric("collected", r.revenue.collected, "currency"),
    metric("outstanding", r.revenue.outstanding, "currency"),
    metric("confirmed", r.bookings.confirmed, "bookings"),
    metric("cancelled", r.bookings.cancelled, "bookings"),
    ...(r.bookings.cancelledBy
      ? [metric("staffCancellations", r.bookings.cancelledBy.staff, "bookings"), metric("customerCancellations", r.bookings.cancelledBy.customer, "bookings")]
      : []),
    metric("noShows", r.bookings.noShows, "bookings"),
    metric("expiredHolds", r.bookings.released ?? 0, "bookings"),
    ...(r.bookings.held ? [metric("activeHolds", r.bookings.held.bookings, "bookings"), metric("activeHoldsValue", r.bookings.held.value, "currency")] : []),
    metric("floorUsed", floor.soldHours, "court_floor_hours"),
    metric("floorAvailable", floor.sellableHours, "court_floor_hours"),
    metric("floorRate", capacityFraction(floor.soldHours, floor.sellableHours), "fraction"),
    ...(cap
      ? [
          metric("floorOpen", cap.openHours, "court_floor_hours"),
          metric("unavailableCapacity", cap.unavailableHours, "court_floor_hours"),
          metric("programmeCapacity", cap.programmeHours, "court_floor_hours"),
          metric("sellableHours", cap.sellableHours, "court_floor_hours"),
          metric("reservedCapacity", cap.reservedHours, "court_floor_hours"),
          metric("revenueUtilisation", capacityFraction(cap.revenueHours, cap.sellableHours), "fraction"),
          metric("floorOutsideHours", cap.outsideHours, "court_floor_hours"),
          metric("physicalOccupancy", capacityFraction(cap.physical.checkedInHours, cap.physical.sellableHours), "fraction"),
        ]
      : []),
    metric("sharedUsed", shared.soldHours, "place_hours"),
    metric("sharedAvailable", shared.sellableHours, "place_hours"),
    metric("sharedRate", capacityFraction(shared.soldHours, shared.sellableHours), "fraction"),
    metric("floorValuePerHour", floor.sellableHours > 0 ? r.utilisation.revenuePerHour : null, "currency_per_floor_hour"),
    metric("counterSales", r.counterSales.total, "currency"),
    metric("testTakings", r.testTakings.collected, "currency"),
  ];
}

export const MANAGEMENT_HEADER = ["Scope", "Scope ID", "Scope name", "Report from", "Report to", "Currency", "Generated UTC", "Section", "Dimension", "Metric", "Value", "Unit", "Definition"];
type Context = { scope: "venue" | "business_total"; id: number; name: string; from: string; to: string; currency: string; generated: string };
type Data = VenueReport | BranchesTotal;
export function managementRows(r: Data, c: Context, customer?: CustomerReport): unknown[][] {
  const rows: unknown[][] = [];
  const add = (section: string, dimension: string, metric: string, value: number | null, unit: string, definition: string) => {
    rows.push([c.scope, c.id, c.name, c.from, c.to, c.currency, c.generated, section, dimension, metric, value, unit, definition]);
  };
  // The report's own terms carry their one definition (lib/report-definitions.ts, docs/features/reporting.md#definitions).
  const definitions: Record<string, string> = {
    ...REPORT_DEFINITIONS,
    confirmed: "Standing bookings: confirmed, not a test, not an unpaid hold.",
    activeHoldsValue: "The price of the active unpaid holds: not booked, owed or collected.",
    floorOpen: "Open court-floor hours, each piece of floor once.",
    floorUsed: REPORT_DEFINITIONS.reservedCapacity,
    floorAvailable: REPORT_DEFINITIONS.sellableHours,
    floorOutsideHours: "Court-floor hours of standing bookings outside the courts' open hours; in no other figure.",
    floorRate: "Reserved court-floor hours divided by sellable court-floor hours; blank if unavailable or inconsistent.",
    sharedRate: "Place-hours sold divided by available place-hours; blank if unavailable or inconsistent.",
    floorValuePerHour: "Booked value on exclusive resources per sellable physical floor-hour.",
    counterSales: "Counter sales outside booking revenue.",
    testTakings: "Paid standing test bookings, reported separately.",
  };
  for (const m of managementSummary(r)) add("summary", "", m.key, m.value, m.unit, definitions[m.key] ?? "Same definition as the period dashboard.");
  if (r.liabilities?.passBalances) {
    add("current_liabilities", "", "unused_pass_minutes", r.liabilities?.passBalances.minutes, "minutes", "Current unexpired active time-pass balances, not period revenue.");
    add("current_liabilities", "", "unused_pass_entries", r.liabilities?.passBalances.entries, "entries", "Current unexpired active session-pass balances, not hours or period revenue.");
  }
  for (const m of r.byMonth) {
    const note = monthIsPartial(m.month, c) ? "Partial calendar month in selected period." : "Full calendar month in selected period.";
    add("month", m.month, "booked", m.expected, "currency", note);
    add("month", m.month, "collected", m.collected, "currency", note);
  }
  for (const s of r.bySource ?? []) {
    add("source", s.channel, "bookings", s.bookings, "bookings", "Recorded source, including unknown attribution; not conversion.");
    add("source", s.channel, "booked", s.expected, "currency", "Booked value.");
    add("source", s.channel, "collected", s.collected, "currency", "Booking receipts net of credit notes.");
  }
  for (const s of r.byTag ?? []) {
    add("campaign_tag", s.tag, "bookings", s.bookings, "bookings", "Recorded tag; overlaps source totals; not causal attribution.");
    add("campaign_tag", s.tag, "booked", s.expected, "currency", "Booked value.");
    add("campaign_tag", s.tag, "collected", s.collected, "currency", "Booking receipts net of credit notes.");
  }
  for (const h of r.byWeekdayHour ?? []) {
    const key = h.weekday + ":" + h.hour;
    const note = "Monday=0; hour 24+ belongs to preceding operating day; floor hours only.";
    add("weekday_hour", key, "booked", h.bookedHours, "court_floor_hours", note);
    add("weekday_hour", key, "available", h.openHours, "court_floor_hours", note);
  }
  if ("venueId" in r) {
    for (const a of r.activityUse ?? []) {
      const key = a.sport + ":" + a.model;
      const unit = a.model === "floor" ? "court_floor_hours" : "place_hours";
      add("activity", key, "used", a.usedHours, unit, "Configured primary activity, not necessarily booked activity.");
      add("activity", key, "available", a.availableHours, unit, "Configured primary activity; linked floor counted once.");
      add("activity", key, "utilisation", capacityFraction(a.usedHours, a.availableHours), "fraction", "Used divided by available.");
    }
    for (const p of r.programmes ?? []) {
      add("programme", p.sport, "scheduled_classes", p.scheduledClasses, "sessions", "Non-cancelled classes on selected dates.");
      add("programme", p.sport, "cancelled_classes", p.cancelledClasses, "sessions", "Cancelled classes on selected dates.");
      add("programme", p.sport, "enrolled", p.enrolledPlaces, "places", "Confirmed non-test enrolments, not attendance.");
      add("programme", p.sport, "offered", p.offeredPlaces, "places", "Capacity of non-cancelled scheduled classes.");
      add("programme", p.sport, "fill", capacityFraction(p.enrolledPlaces, p.offeredPlaces), "fraction", "Enrolled divided by offered.");
      add("programme", p.sport, "coached_bookings", p.coachedBookings, "bookings", "Confirmed non-test lessons.");
      add("programme", p.sport, "coached_hours", p.coachedBookingHours, "hours", "Booked duration, not coach availability.");
    }
    for (const p of r.demand?.promotions ?? []) {
      add("promotion", p.code, "bookings", p.bookings, "bookings", "Top 20 codes; standing recorded uses, not causal lift.");
      add("promotion", p.code, "discount", p.discount, "currency", "Recorded discount on standing confirmed bookings.");
      add("promotion", p.code, "booked", p.bookedValue, "currency", "Current booked value, not cash or incremental sales.");
    }
    if (r.demand) add("promotion", "", "codes_with_uses", r.demand.promotionCount, "codes", "Total codes with standing uses before top-20 limit.");
    for (const q of r.demand?.queues ?? []) {
      for (const status of ["waiting", "offered", "claimed", "expired", "cancelled"] as const)
        add("waitlist", q.courtId + ":" + q.kind + ":" + q.courtName, status, q[status], "entries", "Current status of retained rows; may include setup; not unique people or lost sales.");
    }
    if (r.competitionAttendance) {
      const c = r.competitionAttendance;
      for (const event of c.competitions) for (const metric of ["events","cancelled","entries","waiting","withdrawn","fixtures","results","administrative","pending","disputed"] as const)
        add("competition",event.kind+":"+event.sport,metric,event[metric],"count","Events starting in selected period; current whole-event records, not unique people or played matches. Byes/void excluded; cancelled tournaments excluded from entry/fixture totals.");
      for (const b of c.bookings) for (const metric of ["bookings","checkedIn","noShow","unrecorded"] as const)
        add("booking_attendance",b.sport,metric,b[metric],"bookings","Confirmed non-test bookings through "+c.attendanceThrough+"; retained check-in/no-show evidence only, not headcount.");
      for (const r of c.registers) for (const metric of ["sessions","markedSessions","present","late","absent","excused","customerExcused"] as const)
        add("register",r.kind+":"+r.sport,metric,r[metric],metric==="sessions"||metric==="markedSessions"?"sessions":"marks","Current marks for sessions through "+c.attendanceThrough+"; declarations, not verified attendance. Unknown/unmarked people not classified absent.");
    }
    if (r.operationalOpportunities) {
      const o = r.operationalOpportunities;
      add("operational_review", o.asOf, "completed_date_outstanding", o.collections?.amount ?? 0, "currency", "Current unpaid balance for selected completed booking dates, not necessarily overdue.");
      add("operational_review", o.asOf + "/" + o.expiryThrough, "memberships_expiring", o.membershipsExpiring, "memberships", "Current active status, expiry window independent of selected booking dates.");
      add("operational_review", o.asOf + "/" + o.expiryThrough, "passes_expiring_with_balance", o.passes.passes, "passes", "Current active passes with positive remaining balance.");
      add("operational_review", o.asOf + "/" + o.expiryThrough, "unused_minutes", o.passes.minutes, "minutes", "Time pass units only.");
      add("operational_review", o.asOf + "/" + o.expiryThrough, "unused_entries", o.passes.entries, "entries", "Session pass units only.");
      if (o.resource) {
        add("resource_review", String(o.resource.id), "utilisation", o.resource.fraction, "fraction", "Completed-period resource utilisation.");
        add("resource_review", String(o.resource.id), "peer_utilisation", o.resource.peerFraction, "fraction", "Weighted comparison of same activity/capacity and similar available hours.");
      }
    }
    for (const e of r.opportunityEvidence ?? []) {
      const key = e.weekday + ":" + e.hour;
      for (const metric of ["openDates", "lowDates", "highDates"] as const)
        add("opportunity_evidence", key, metric, e[metric], "dates", "Eligible dates and matching dates; not a revenue forecast.");
    }
  }
  if (customer) {
    for (const [key, value] of [["customers", customer.customers], ["new", customer.newCustomers], ["returning", customer.returning], ["repeat", customer.repeatCustomers]] as const)
      if (value !== undefined) add("customer", "", key, value, "customers", "Distinct identified bookers; excludes classes, demo, test and anonymised bookings.");
    const retention = customer.retention;
    if (retention) {
      const window = retention.previous.from + "/" + retention.previous.to + " -> " + retention.current.from + "/" + retention.current.to;
      add("retention", window, "prior", retention.previousCustomers, "customers", "Equal-length completed dates.");
      add("retention", window, "retained", retention.retained, "customers", "Booked in both periods.");
      add("retention", window, "rate", retentionRate(retention.retained, retention.previousCustomers), "fraction", "Blank for small denominator; not permanent churn or attendance.");
      for (const cohort of retention.cohorts) {
        const key = cohort.from + "/" + cohort.followupFrom;
        add("cohort", key, "acquired", cohort.acquired, "customers", "First-known booking month.");
        add("cohort", key, "returned", cohort.returned, "customers", "Booked in following complete calendar month.");
        add("cohort", key, "rate", retentionRate(cohort.returned, cohort.acquired), "fraction", "Blank for small denominator.");
      }
    }
  }
  return rows;
}

/** Never add customer counts across branches: the same customer may use several. */
export function businessManagementRows(report: BusinessReport, generated: string): unknown[][] {
  const common = { from: report.from, to: report.to, currency: report.currency, generated };
  return [
    ...report.branches.flatMap(({ report: r }) => managementRows(r, { ...common, scope: "venue", id: r.venueId, name: r.venueName })),
    ...managementRows(report.total, { ...common, scope: "business_total", id: report.business.id, name: report.business.name }),
  ];
}
