/**
 * The period report's terms, each defined once (docs/features/reporting.md#definitions, ADR 0108): the words below are
 * what the report, its management CSV and its documentation mean by each, and the SQL predicates are the one place a
 * query decides which bookings a figure counts.
 *
 * Money and capacity are kept apart. A booking still held for an online payment is not money: it is never booked value,
 * never owed and never collected; what it does is take its slot now, which the capacity figures show.
 */

/** The terms the report distinguishes, in the order the reporting document defines them. */
export const REPORT_TERMS = [
  "collected",
  "booked",
  "outstanding",
  "activeHolds",
  "expiredHolds",
  "customerCancellations",
  "staffCancellations",
  "physicalOccupancy",
  "reservedCapacity",
  "revenueUtilisation",
  "programmeCapacity",
  "unavailableCapacity",
  "sellableHours",
] as const;
export type ReportTerm = (typeof REPORT_TERMS)[number];

/** One sentence each, in English: the management CSV's *Definition* column, and the reporting document's table. */
export const REPORT_DEFINITIONS: Record<ReportTerm, string> = {
  collected:
    "Money the venue holds for bookings played in the period, as the sales journal has it: receipts less credit notes, with what was kept of late cancellations; never a pass's use and never an unpaid hold.",
  booked:
    "The price of standing bookings played in the period (confirmed, not a test, not an unpaid hold), with time added after payment.",
  outstanding:
    "For standing bookings not paid in full and not paid with a pass, the price less the deposit and friends' shares already paid on them; the bookings it is across are those with a balance above zero.",
  activeHolds:
    "Bookings held now for an online payment that has not come (hold running, nothing paid): they take their slot, and are no money.",
  expiredHolds:
    "Bookings whose hold for an online payment ran out unpaid: let go, or about to be; neither booked nor cancelled.",
  customerCancellations:
    "Cancelled bookings in the period that the staff activity log does not record as cancelled by staff, the venue's API key or an AI assistant: by the customer, or by the app on their behalf.",
  staffCancellations:
    "Cancelled bookings in the period recorded in the staff activity log as cancelled by staff, the venue's API key or an AI assistant acting for staff (one by one, a day closed, a class called off).",
  physicalOccupancy:
    "Court-floor hours of standing bookings on finished days with a check-in recorded, over the sellable court-floor hours of those days; a floor, not a headcount, as only what was recorded counts.",
  reservedCapacity:
    "Sellable court-floor hours taken by a booking that stands or is held now, whether priced or free.",
  revenueUtilisation:
    "Sellable court-floor hours taken by a standing booking with a price, over the sellable court-floor hours.",
  programmeCapacity:
    "Open court-floor hours taken by a class session (with or without enrolments) or a competition's court booking: occupied, not sellable and not paid utilisation.",
  unavailableCapacity:
    "Open court-floor hours taken out of sale by an outage or a block staff set.",
  sellableHours:
    "Each piece of court floor's open hours on each date (its own, special hours for the date and hours from a date included), less unavailable and programme hours.",
};

/**
 * A confirmed booking held for an online payment with nothing paid towards it (lib/holds.ts), SQL for the booking
 * aliased `b`: paying, or a deposit, clears `hold_until`; one with it set and still unpaid is a hold, running or run out.
 * The same condition `releaseExpiredHolds` lets go by, so a hold never counts as money before or after it lapses.
 */
export function unpaidHold(b = "b"): string {
  return `(${b}.hold_until IS NOT NULL AND ${b}.payment_status = 'unpaid' AND ${b}.deposit_paid = 0 AND ${b}.shares_paid = 0)`;
}

/** A booking that stands (SQL): confirmed and not an unpaid hold. Every money figure counts only these. */
export function standingBooking(b = "b"): string {
  return `(${b}.status = 'confirmed' AND NOT ${unpaidHold(b)})`;
}

/** A confirmed hold still running now (SQL): it takes its slot. `datetime('now')` is UTC, as `hold_until` is stored. */
export function runningHold(b = "b"): string {
  return `(${b}.status = 'confirmed' AND ${unpaidHold(b)} AND ${b}.hold_until >= datetime('now'))`;
}

/** A confirmed hold whose time has run out, not yet let go by the scheduler's sweep (SQL): counted with those let go. */
export function lapsedHold(b = "b"): string {
  return `(${b}.status = 'confirmed' AND ${unpaidHold(b)} AND ${b}.hold_until < datetime('now'))`;
}

/**
 * Who the activity log names when a customer cancels a class place at the link sent after the venue moved the class
 * (lib/class-moves.ts): logged as a cancellation for staff to read, and still the customer's.
 */
export const CUSTOMER_AT_CLASS_MOVE = "Customer, at the class-move link";

/**
 * A cancellation the staff activity log records as made by staff, the venue's API key or an AI assistant (SQL; `venue`
 * is a parameter placeholder). The customer's own at a class-move link is logged too, and is not one.
 */
export function staffCancelled(b = "b", venue = "?"): string {
  return `EXISTS (SELECT 1 FROM staff_actions sa WHERE sa.booking_code = ${b}.code AND sa.action = 'booking.cancelled' AND sa.venue_id = ${venue} AND sa.admin_name <> '${CUSTOMER_AT_CLASS_MOVE}')`;
}
