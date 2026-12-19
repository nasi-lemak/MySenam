import { getDb } from "./db";
import { SAME_CREDIT } from "./branches";
import { creditScope } from "./mode";
import { Sport } from "./types";
import { addDays, dayOfWeek, localDateOf, todayISO } from "./time";
import { venueTax } from "./tax";
import { changeOn, hoursOn, parseWeekHours, storedHours } from "./week-hours";
import { courtHoursOn, policiesFor } from "./booking-policy";
import { readDateHours } from "./date-hours";
import type { CourtHoursChange } from "./types";
import { venueZoneOf } from "./zones";
import { bookedValue, bookingCredited, bookingGross, bookingSideNet } from "./accounting";
import { hireDepositsHeld } from "./hire-deposits";
import { BOOKING_CHANNELS, type BookingChannel } from "./booking-source";
import { summariseOpportunityDates, type OpportunityDate, type OpportunityEvidence } from "./report-visuals";
import { resourceActivityUse, type ActivityUse, type ProgrammeActivity } from "./activity-report-math";
import { programmeActivity } from "./programme-report";
import { demandReport, type DemandReport } from "./demand-report";
import { resourceOpportunity, completedCollections, upcomingCapacity, type OperationalOpportunities } from "./operational-opportunities";
import { competitionAttendanceReport } from "./competition-report";
import type { CompetitionAttendanceReport } from "./competition-report-math";
import { lapsedHold, runningHold, standingBooking, staffCancelled } from "./report-definitions";

/**
 * Reporting for the person who pays for the software.
 *
 * The dashboard already answers "what is happening today". A venue owner asks
 * a different set of questions once a month — what did we take, how full were
 * we, which courts are carrying the place, and what do we still owe people —
 * and none of them could be answered without exporting the database.
 *
 * Everything here is keyed on the date the slot was *played*, not the date the
 * booking was made, because that is how an operator thinks about a month.
 * Test bookings, made before the venue went live (lib/test-bookings.ts), are
 * none of its trade and are left out of every figure.
 */

export interface RevenueLine {
  /** What confirmed bookings in the period came to, at the price booked. */
  expected: number;
  /**
   * The money the venue holds for bookings played in the period, as the sales journal has it
   * (`bookingMoney`, docs/features/reporting.md): each booking's receipt, the deposit and the friends' shares paid
   * on it, less the credit notes taken off them (a goodwill adjustment, a place taken off, a cheaper coach), and
   * with what the venue kept of bookings cancelled late (`lateKept`). A booking paid with a pass is not here: the
   * pass sale was the money.
   */
  collected: number;
  /** What confirmed bookings not paid in full still owe: their price less the deposit and shares already paid on them. */
  outstanding: number;
  /**
   * How many bookings make up `outstanding`: those with a balance above zero. A standing booking given free or paid down
   * to nothing is not counted (it is in `VenueReport.outstandingBookings`, hidden there by default).
   */
  owingBookings?: number;
  /**
   * Given back after payment on confirmed bookings in the period (price adjustments, places taken off, a cheaper
   * coach): the credit notes the journal holds against their receipts. With the figures beside it,
   * `expected` = (`collected` less `lateKept`) + `outstanding` + `adjusted` + `passPaid.value`.
   */
  adjusted: number;
  /** Confirmed bookings in the period paid with a pass, and what they came to at their price: used up, not takings. */
  passPaid: { bookings: number; value: number };
  /**
   * Kept from paid bookings in the period cancelled late: each one's receipt
   * less the credit notes that gave the rest back, as the sales journal has
   * them (lib/accounting.ts `bookingGross`, `bookingCredited`). Inside
   * `collected`, `collectedBy`, `bySport` and `byMonth`, and its tax inside `tax`.
   */
  lateKept: number;
  /**
   * The sales tax inside what was collected, at each booking's own rate,
   * plus that on the period's other receipts (passes, memberships, fees,
   * shares) less their credit notes, and what the venue calls it; null when
   * none of it was taxed.
   */
  tax: { name: string; amount: number } | null;
}

export interface SportLine {
  sport: Sport;
  bookings: number;
  hours: number;
  expected: number;
  collected: number;
}

/**
 * Bookings by where they came from (lib/booking-source.ts, migration 0386): confirmed bookings played in the period,
 * what they came to at the price booked, and what the journal holds of them (`bookingMoney`, as `SportLine`).
 * `unrecorded`: made before channels were kept, never guessed.
 */
export interface SourceLine {
  channel: BookingChannel | "unrecorded";
  bookings: number;
  expected: number;
  collected: number;
}

/** The venue's own link's bookings by its campaign tag (`?c=`), the same figures as `SourceLine`. */
export interface TagLine {
  tag: string;
  bookings: number;
  expected: number;
  collected: number;
}

export interface CourtLine {
  courtId: number;
  courtName: string;
  sport: Sport;
  /** Place-hours sold. A gym floor selling 3 places for an hour counts 3. */
  hours: number;
  /** Place-hours that could have been sold, after closures and blocks. */
  sellableHours: number;
  utilisation: number;
  /**
   * Hours it could not be sold because it, or a court sharing its floor, was
   * booked: a badminton court under a futsal pitch is in use while the pitch
   * is, though none of its own hours were sold. Equal to `hours` for a court
   * that shares nothing; place-hours on a shared facility.
   */
  inUseHours: number;
  /** Court-floor hours its classes and competitions took (on a court; none on a shared facility). */
  programmeHours?: number;
  /** Hours of its own bookings outside its open hours: in no other figure (B185). */
  outsideHours?: number;
  expected: number;
}

/** A standing booking not paid in full: see `VenueReport.outstandingBookings`. */
export interface OutstandingBooking {
  id: number;
  code: string;
  date: string;
  startMin: number;
  courtId: number;
  courtName?: string;
  name: string;
  price: number;
  owing: number;
}

export interface MonthLine {
  /** `YYYY-MM`. */
  month: string;
  expected: number;
  collected: number;
  hours: number;
}

export interface HourLine {
  hour: number;
  hours: number;
}

/**
 * How full one hour of one weekday was over the period, on the courts' floor
 * (docs/features/reporting.md): court-hours
 * booked against court-hours open, each court by its own hours on each date,
 * after closures, blocks and outages. Shared facilities are not in it.
 */
export interface SlotFullness {
  /** 0 Monday … 6 Sunday: weeks start on Monday. */
  weekday: number;
  /** The hour of the day it starts; 24 and later for hours past midnight, which belong to the day they started on. */
  hour: number;
  bookedHours: number;
  openHours: number;
}

/** The figures at the top of a report, for the period before it of the same length. */
export interface HeadlineFigures {
  from: string;
  to: string;
  collected: number;
  outstanding: number;
  /** The courts' floor in use, as `utilisation.courts`. */
  howFull: UseSplit;
  cancelledNoShows: number;
}

export interface VenueReport {
  venueId: number;
  venueName: string;
  from: string;
  to: string;
  days: number;
  /** Days in the period the venue was shut for the whole day. */
  closedDays: number;
  /**
   * Bookings played in the period: confirmed, cancelled (not counting `released`), held for an online payment that never
   * came and let go (`released`, not a cancellation), confirmed and marked no-show, and the place-hours confirmed.
   */
  bookings: {
    /** Standing: confirmed and not an unpaid hold (lib/report-definitions.ts `standingBooking`). */
    confirmed: number;
    cancelled: number;
    /** `cancelled`, split by who: staff (the staff activity log says so) and the customer (the rest). They add to it. */
    cancelledBy?: { staff: number; customer: number };
    /** Expired unpaid holds: let go, or run out and about to be. */
    released: number;
    /** Unpaid holds still running now: their price and the court-floor hours they take, apart from every money figure (B183). */
    held?: { bookings: number; value: number; hours: number };
    noShows: number;
    hours: number;
  };
  /**
   * The standing bookings in the period not paid in full and not paid with a pass, by date and time: what each still owes
   * (its price less the deposit and shares paid on it). Those owing nothing (a free booking, or one its shares covered)
   * are in the list with `owing` 0. Their `owing` adds to `revenue.outstanding`.
   */
  outstandingBookings?: OutstandingBooking[];
  revenue: RevenueLine;
  /** What was collected, by how it was paid; "unrecorded" for counter payments marked before methods were asked. */
  collectedBy: { via: string; amount: number; bookings: number }[];
  /** Sold over the counter with no booking (lib/counter-sales.ts), not voided: outside the figures above. */
  counterSales: { sales: number; total: number };
  /**
   * Extras added to bookings in the period after they were made (lib/addon-purchases.ts), each on a receipt of its own:
   * how many were paid and what their receipts hold, less their credit notes. Outside the figures above, as counter sales are.
   */
  extrasAdded: { purchases: number; collected: number };
  /**
   * The courts' lights fees (migration 0382; lib/pricing.ts) on confirmed bookings in the period, at the price booked:
   * how many bookings had them and what they came to. Inside `revenue.expected`, shown as a line of their own.
   */
  lights: { bookings: number; amount: number };
  /**
   * Test bookings from before the venue went live (lib/test-bookings.ts) that are still standing and were paid: left
   * out of every figure here, and shown on their own so money taken on one is never out of sight.
   */
  testTakings: { bookings: number; collected: number };
  /**
   * Split, because one number across both would be meaningless. A forty-place
   * gym floor offers more place-hours in a fortnight than every court in the
   * building put together, so blending them lets the gym decide the headline
   * and an owner learns nothing about either.
   */
  utilisation: {
    /**
     * The floor, measured once (B11). Each piece of floor that can be sold on
     * its own (a court's own space, or each court under a pitch) is a unit;
     * an hour of a unit is in use when any booking covers it, whether it was
     * sold as the court or as the pitch over it. A pitch and its courts are
     * therefore not counted as separate sellable hours, and a hall sold as one
     * pitch every evening reads as full.
     */
    courts: UseSplit;
    /** The same floor accounted for term by term: open, unavailable, programme, sellable, reserved, paid, held, outside the hours, checked in. */
    capacity?: FloorCapacity;
    /** Places sold against places offered, on facilities that take several bookings at once. */
    shared: UseSplit;
    /** Takings expected from the courts above, per hour of floor that could have been sold. */
    revenuePerHour: number;
    /** What those takings came to (the price of confirmed bookings on courts that take one booking at a time): `revenuePerHour` times the sellable hours, before rounding. */
    floorTakings: number;
  };
  bySport: SportLine[];
  /** Configured primary activity and actual resource model, not a claim of sport-exclusive capacity. */
  activityUse?: ActivityUse[];
  programmes?: ProgrammeActivity[];
  demand?: DemandReport;
  /** Bookings by where they came from: each channel with any, in the order of `BOOKING_CHANNELS`, then those not recorded. */
  bySource: SourceLine[];
  /** The venue's own link's bookings by campaign tag, most booked first; untagged ones are only in `bySource`. */
  byTag: TagLine[];
  byCourt: CourtLine[];
  byMonth: MonthLine[];
  /** Place-hours sold per hour of the day — where peak actually is. */
  byHour: HourLine[];
  /** How full each hour of each weekday was on the courts' floor; only hours some court was open or booked. */
  byWeekdayHour: SlotFullness[];
  /** Distinct open dates and qualifying dates per weekday/hour; only for completed periods. */
  opportunityEvidence?: OpportunityEvidence[];
  operationalOpportunities?: OperationalOpportunities;
  competitionAttendance?: CompetitionAttendanceReport;
  liabilities: {
    /** Legacy raw sum of heterogeneous pass units. Do not display as hours. */
    passEntriesUnspent: number;
    /** Unexpired active pass balances, separated by unit. */
    passBalances?: { minutes: number; entries: number };
    passesLive: number;
    membershipsActive: number;
    membershipsExpiringSoon: number;
    /**
     * What the venue holds for customers, in ringgit, as of today (not of the period). Every figure is provisional:
     * how each is treated in the venue's books is for its adviser (docs/features/reporting.md#what-the-venue-owes).
     */
    owed: VenueOwes;
  };
}

/** What a venue holds for customers, in ringgit. */
export interface VenueOwes {
  /**
   * Stored credit customers hold that this venue owes, where credit is per venue; null where it is the platform's
   * (bought at one counter, spendable at any: see `walletLiability`, shown to the platform owner).
   */
  storedCredit: number | null;
  /** Gift vouchers sold and not yet redeemed or expired. */
  giftVouchers: number;
  /** Vouchers past their date and neither redeemed nor cancelled: not in the figure above or the total, until the venue's adviser says how they are treated. */
  giftVouchersLapsed: number;
  /** Deposits and friends' shares paid on confirmed bookings not paid in full, still to be played. */
  bookingDeposits: number;
  /** Deposits held on kit hired out and not yet returned. */
  hireDeposits: number;
  /** Money owed back to customers: online refunds not yet made, and counter payments owed back and not yet handed back. */
  refunds: number;
  /**
   * Unspent entries of live passes at the price each was sold at (the price times the share left, as voiding a pass
   * with a refund works it out): an estimate of what the venue would give back, not an amount it owes. Not in the
   * total: passes are takings when sold (the sales journal).
   */
  passValue: number;
  /** The sum of stored credit (where the venue's), vouchers, booking and hire deposits and refunds. */
  total: number;
}

/** How many days the expiry window for "expiring soon" covers. */
export const EXPIRING_SOON_DAYS = 30;

function monthsIn(from: string, to: string): string[] {
  const months: string[] = [];
  for (let d = from.slice(0, 7); d <= to.slice(0, 7); ) {
    months.push(d);
    const [y, m] = d.split("-").map(Number);
    d = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  }
  return months;
}

/** Hours (or place-hours) sold against those that could have been sold. */
export interface UseSplit {
  soldHours: number;
  sellableHours: number;
  percent: number;
}

/**
 * What utilisation is measured from, read once for a period (`readUse`) and
 * measured by `measureUse` for any of its days: the report measures its whole
 * period with it, the occupancy grid each day, so the two agree.
 */
export interface UseRecords {
  courts: { id: number; capacity: number }[];
  /** Each day the venue was open, by its own hours; a closed day is not here. */
  openOn: Map<string, { start: number; end: number }>;
  /** Which spaces each court covers, and whose own space each is. */
  cover: { court_id: number; space_id: number; owner: number }[];
  /**
   * Confirmed bookings that stand or are held now (a hold run out is not here: report-definitions.ts `lapsedHold`); on a
   * shared facility each takes its players' places. `held`: an unpaid hold still running, which takes its slot and is no
   * money. `priced`: it has a price. `classId`: a class enrolment, which on a court is the class's time (programme), not
   * a booking of the court. `checkedIn`/`noShow`: what the desk recorded of it.
   */
  sold: {
    court_id: number;
    date: string;
    start_min: number;
    end_min: number;
    places: number;
    held?: boolean;
    priced?: boolean;
    classId?: number | null;
    checkedIn?: boolean;
    noShow?: boolean;
  }[];
  /** Blocks, once for each court covering the floor they take; `programme`: a competition's court booking. */
  blocks: { court_id: number; date: string; start_min: number; end_min: number; places: number | null; programme?: boolean }[];
  /** Outages, once for each court covering the floor they take. */
  outages: { court_id: number; starts_on: string; ends_on: string | null }[];
  /** Scheduled class sessions, on the court each is on (spread over the floor that court covers). */
  classes?: { court_id: number; date: string; start_min: number; end_min: number }[];
  /**
   * Each court's own hours on each day the venue was open, where its booking policy gives it hours of its own (lib/booking-rules.ts
   * `policyHoursOn`); a day missing is a day the court was shut. Without it, the venue's (`openOn`). Read by `measureUse` and
   * `fullnessByWeekdayHour` alike (B77).
   */
  courtOpen?: Map<number, Map<string, { start: number; end: number }>>;
  /** The venue's today: days before it are finished, and only they count towards physical occupancy. */
  today?: string;
}

/**
 * The courts' floor accounted for (docs/features/reporting.md#definitions, ADR 0108), in court-floor hours, each piece
 * of floor counted once. `openHours` = `unavailableHours` + `programmeHours` + `sellableHours`, and of the sellable,
 * `reservedHours` were taken (by bookings standing or held now), `revenueHours` of them by standing bookings with a
 * price and `heldHours` only by a hold still running. Staff bookings outside a court's hours are `outsideHours`, in no
 * other figure. Physical occupancy covers finished days only.
 */
export interface FloorCapacity {
  openHours: number;
  unavailableHours: number;
  programmeHours: number;
  sellableHours: number;
  reservedHours: number;
  revenueHours: number;
  heldHours: number;
  outsideHours: number;
  physical: {
    /** Sellable floor hours on finished days, and those of them a booking with a check-in took. */
    sellableHours: number;
    checkedInHours: number;
    /** Standing court bookings on finished days, and how many of them have an arrival or a no-show recorded. */
    bookings: number;
    recorded: number;
  };
}

export interface UseMeasure {
  /**
   * Each court's place-hours. For a court (one booking at a time): `soldHours` its own bookings and `inUseHours` any
   * booking covering its floor, both within its sellable hours; `outsideHours` its own bookings outside its hours. For a
   * shared facility, places times hours, the same way.
   */
  perCourt: Map<
    number,
    {
      soldHours: number;
      inUseHours: number;
      sellableHours: number;
      programmeHours: number;
      unavailableHours: number;
      outsideHours: number;
      heldHours: number;
    }
  >;
  /** The courts' floor, measured once (B11): reserved hours over sellable hours. */
  courts: UseSplit;
  /** The same floor, accounted for term by term. */
  capacity: FloorCapacity;
  /** Places on shared facilities, apart. */
  shared: UseSplit;
  /** How many courts are a piece of floor of their own, and how many facilities are shared. */
  floorCourts: number;
  sharedCourts: number;
}

const splitOf = (sold: number, sellable: number): UseSplit => ({
  soldHours: sold,
  sellableHours: sellable,
  percent: sellable === 0 ? 0 : sold / sellable,
});

/** Minutes the spans cover, overlaps once. */
const minutesOf = (spans: Span[]): number => merged(spans).reduce((n, s) => n + (s.end - s.start), 0);

/** One court's accounting on one date, as spans of its day (B185): what was open, out, the programme's and sellable, and what took it. */
interface CourtDay {
  window: Span[];
  unavailable: Span[];
  programme: Span[];
  sellable: Span[];
  /** Bookings covering its floor (any court over it), within its sellable hours. */
  inUse: Span[];
  revenue: Span[];
  held: Span[];
  checkedIn: Span[];
  /** Its own bookings within its sellable hours, and outside its hours. */
  own: Span[];
  ownOutside: Span[];
  /** Bookings covering its floor outside its hours. */
  outside: Span[];
}

/**
 * Utilisation on the given days, as reporting.md defines it: pure, so the
 * report and the occupancy grid measure the same way.
 *
 * Each court's day starts from its open hours (its own, where its booking
 * policy gives it some, B77; special hours for the date and hours from a date
 * included). An outage takes the whole day out, a block staff set its time;
 * both are unavailable. A class session (with or without enrolments) or a
 * competition's court booking takes its time as programme: occupied, not
 * sellable, not paid. What is left is sellable, and a booking takes only that
 * part of it, so no court reads over 100% (B185): a staff booking outside the
 * hours is counted apart, as outside opening hours.
 *
 * The floor is measured once (B11). A court whose own space is all it covers
 * is a piece of floor; a pitch's own space, only ever taken with its courts',
 * is not more floor. An hour of a piece of floor is in use when any booking
 * covers it, sold as the court or as the pitch over it. Shared facilities are
 * measured apart, in places, never blended with the floor.
 */
export function measureUse(records: UseRecords, dates: Iterable<string>): UseMeasure {
  const on = new Set(dates);
  const capacityOf = new Map(records.courts.map((c) => [c.id, c.capacity]));
  const { spacesOf, floor } = floorOf(records.cover);
  // A court sells its own hours where its booking policy gives it some (B77), else the venue's: the same
  // window the week grid takes (`fullnessByWeekdayHour`), so the two agree.
  const windowOf = (courtId: number, date: string): Span | undefined => {
    if (!on.has(date)) return undefined;
    const venueOpen = records.openOn.get(date);
    if (!venueOpen) return undefined;
    const own = records.courtOpen?.get(courtId);
    const w = own ? own.get(date) : venueOpen;
    return w && w.end > w.start ? w : undefined;
  };
  const index = indexRecords(records, on);
  const days = [...on].filter((d) => records.openOn.has(d) || index.soldOn.has(d));

  const perCourt: UseMeasure["perCourt"] = new Map();
  const capacity: FloorCapacity = {
    openHours: 0,
    unavailableHours: 0,
    programmeHours: 0,
    sellableHours: 0,
    reservedHours: 0,
    revenueHours: 0,
    heldHours: 0,
    outsideHours: 0,
    physical: { sellableHours: 0, checkedInHours: 0, bookings: 0, recorded: 0 },
  };
  const finished = (d: string) => records.today !== undefined && d < records.today;

  for (const court of records.courts) {
    const line = { soldHours: 0, inUseHours: 0, sellableHours: 0, programmeHours: 0, unavailableHours: 0, outsideHours: 0, heldHours: 0 };
    if (court.capacity > 1) {
      // A shared facility, in places: each open day's hours times its places, less the places blocks and outages take.
      let out = 0;
      let open = 0;
      for (const d of days) {
        const w = windowOf(court.id, d);
        if (!w) continue;
        open += (court.capacity * (w.end - w.start)) / 60;
        if (isOut(index, court.id, d)) {
          out += (court.capacity * (w.end - w.start)) / 60;
          continue;
        }
        for (const b of index.blocksOn.get(`${court.id}:${d}`) ?? [])
          out += (Math.min(b.places ?? court.capacity, court.capacity) * Math.max(0, Math.min(b.end_min, w.end) - Math.max(b.start_min, w.start))) / 60;
      }
      for (const b of index.soldBy.get(court.id) ?? []) {
        const w = windowOf(court.id, b.date);
        const inside = w ? Math.max(0, Math.min(b.end_min, w.end) - Math.max(b.start_min, w.start)) : 0;
        line.soldHours += (b.places * inside) / 60;
        line.outsideHours += (b.places * (b.end_min - b.start_min - inside)) / 60;
        if (b.held) line.heldHours += (b.places * inside) / 60;
      }
      line.inUseHours = line.soldHours;
      line.unavailableHours = Math.min(open, out);
      line.sellableHours = Math.max(0, open - out);
      perCourt.set(court.id, line);
      continue;
    }
    const isFloor = floor.has(court.id);
    for (const d of days) {
      const day = courtDay(index, court.id, d, windowOf(court.id, d), spacesOf);
      const h = (spans: Span[]) => minutesOf(spans) / 60;
      line.sellableHours += h(day.sellable);
      line.programmeHours += h(day.programme);
      line.unavailableHours += h(day.unavailable);
      line.soldHours += h(day.own);
      line.inUseHours += h(day.inUse);
      line.outsideHours += h(day.ownOutside);
      line.heldHours += h(day.held);
      if (!isFloor) continue;
      capacity.openHours += h(day.window);
      capacity.unavailableHours += h(day.unavailable);
      capacity.programmeHours += h(day.programme);
      capacity.sellableHours += h(day.sellable);
      capacity.reservedHours += h(day.inUse);
      capacity.revenueHours += h(day.revenue);
      capacity.heldHours += h(day.held);
      capacity.outsideHours += h(day.outside);
      if (finished(d)) {
        capacity.physical.sellableHours += h(day.sellable);
        capacity.physical.checkedInHours += h(day.checkedIn);
      }
    }
    perCourt.set(court.id, line);
  }
  // Physical occupancy's coverage: the standing court bookings on finished days, and how many have an arrival recorded.
  for (const b of records.sold) {
    if (!on.has(b.date) || !finished(b.date) || b.held || b.classId || (capacityOf.get(b.court_id) ?? 1) > 1) continue;
    capacity.physical.bookings += 1;
    if (b.checkedIn || b.noShow) capacity.physical.recorded += 1;
  }

  const shared = records.courts.filter((c) => c.capacity > 1).map((c) => perCourt.get(c.id)!);
  return {
    perCourt,
    courts: splitOf(capacity.reservedHours, capacity.sellableHours),
    capacity,
    shared: splitOf(shared.reduce((n, c) => n + c.soldHours, 0), shared.reduce((n, c) => n + c.sellableHours, 0)),
    floorCourts: records.courts.filter((c) => floor.has(c.id)).length,
    sharedCourts: shared.length,
  };
}

type Sold = UseRecords["sold"][number];

/** What `measureUse` reads, by date and court, so a long period is read once rather than court by court and day by day. */
interface UseIndex {
  /** Bookings of courts (one booking at a time) by date; a class enrolment is its class's time, not here. */
  soldOn: Map<string, Sold[]>;
  /** Every booking on the given days, by court (shared facilities' places too). */
  soldBy: Map<number, Sold[]>;
  blocksOn: Map<string, UseRecords["blocks"]>;
  classesOn: Map<string, NonNullable<UseRecords["classes"]>>;
  outages: Map<number, UseRecords["outages"]>;
}

function indexRecords(records: UseRecords, on: Set<string>): UseIndex {
  const capacityOf = new Map(records.courts.map((c) => [c.id, c.capacity]));
  const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  const index: UseIndex = { soldOn: new Map(), soldBy: new Map(), blocksOn: new Map(), classesOn: new Map(), outages: new Map() };
  for (const b of records.sold) {
    if (!on.has(b.date)) continue;
    push(index.soldBy, b.court_id, b);
    if (!b.classId && (capacityOf.get(b.court_id) ?? 1) <= 1) push(index.soldOn, b.date, b);
  }
  for (const k of records.blocks) if (on.has(k.date)) push(index.blocksOn, `${k.court_id}:${k.date}`, k);
  for (const c of records.classes ?? []) if (on.has(c.date)) push(index.classesOn, c.date, c);
  for (const o of records.outages) push(index.outages, o.court_id, o);
  return index;
}

const isOut = (index: UseIndex, courtId: number, date: string) =>
  (index.outages.get(courtId) ?? []).some((o) => date >= o.starts_on && (o.ends_on === null || date <= o.ends_on));

/** One court (one booking at a time) on one date: see `CourtDay`. `window` undefined: shut that day. */
function courtDay(index: UseIndex, courtId: number, date: string, window: Span | undefined, spacesOf: Map<number, number[]>): CourtDay {
  const spaces = new Set(spacesOf.get(courtId) ?? []);
  // A court sharing none of this one's floor covers nothing of it; one with no spaces recorded covers only itself.
  const covers = (other: number) => other === courtId || (spacesOf.get(other) ?? []).some((s) => spaces.has(s));
  const open = window ? [{ start: window.start, end: window.end }] : [];
  const out = isOut(index, courtId, date);
  const blocks = index.blocksOn.get(`${courtId}:${date}`) ?? [];
  const unavailable = out ? open : within(blocks.filter((k) => !k.programme).map((k) => ({ start: k.start_min, end: k.end_min })), open);
  const sessions = (index.classesOn.get(date) ?? []).filter((c) => covers(c.court_id)).map((c) => ({ start: c.start_min, end: c.end_min }));
  const programme = without(within([...blocks.filter((k) => k.programme).map((k) => ({ start: k.start_min, end: k.end_min })), ...sessions], open), unavailable);
  const sellable = without(open, [...unavailable, ...programme]);
  // Bookings of the court's floor: on a court, a class enrolment is its class's time, already programme.
  const bookings = (index.soldOn.get(date) ?? []).filter((b) => covers(b.court_id));
  const span = (b: Sold) => ({ start: b.start_min, end: b.end_min });
  const all = bookings.map(span);
  const standing = bookings.filter((b) => !b.held).map(span);
  const ownAll = bookings.filter((b) => b.court_id === courtId).map(span);
  return {
    window: open,
    unavailable,
    programme,
    sellable,
    inUse: within(all, sellable),
    revenue: within(bookings.filter((b) => !b.held && b.priced !== false).map(span), sellable),
    held: without(within(bookings.filter((b) => b.held).map(span), sellable), standing),
    checkedIn: within(bookings.filter((b) => !b.held && b.checkedIn && !b.noShow).map(span), sellable),
    own: within(ownAll, sellable),
    ownOutside: without(bookings.filter((b) => b.court_id === courtId && !b.held).map(span), open),
    outside: without(standing, open),
  };
}

/**
 * Which spaces each court covers, and which courts are a piece of floor of
 * their own (B11): a court whose own space is all it covers. A pitch's own
 * space, only ever taken with its courts', is not more floor.
 */
function floorOf(cover: UseRecords["cover"]): { spacesOf: Map<number, number[]>; floor: Set<number> } {
  const spacesOf = new Map<number, number[]>();
  for (const r of cover) spacesOf.set(r.court_id, [...(spacesOf.get(r.court_id) ?? []), r.space_id]);
  const floor = new Set(cover.filter((r) => r.court_id === r.owner && spacesOf.get(r.owner)!.length === 1).map((r) => r.court_id));
  return { spacesOf, floor };
}

type Span = { start: number; end: number };

/** The spans merged where they overlap or touch, in order. */
function merged(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].filter((x) => x.end > x.start).sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

/** What is left of `base` once `cut` is taken out of it. */
function without(base: Span[], cut: Span[]): Span[] {
  let left = merged(base);
  for (const c of merged(cut))
    left = left.flatMap((b) =>
      c.end <= b.start || c.start >= b.end
        ? [b]
        : [
            ...(c.start > b.start ? [{ start: b.start, end: c.start }] : []),
            ...(c.end < b.end ? [{ start: c.end, end: b.end }] : []),
          ]
    );
  return left;
}

/** Where both lists of spans cover. */
function within(a: Span[], b: Span[]): Span[] {
  const out: Span[] = [];
  for (const x of merged(a))
    for (const y of merged(b)) {
      const start = Math.max(x.start, y.start);
      const end = Math.min(x.end, y.end);
      if (end > start) out.push({ start, end });
    }
  return out;
}

/** Minutes of each hour of the day the spans cover, into `into` (hour → minutes). */
function intoHours(spans: Span[], into: Map<number, number>): void {
  for (const s of spans)
    for (let h = Math.floor(s.start / 60); h * 60 < s.end; h++) {
      const minutes = Math.min(s.end, (h + 1) * 60) - Math.max(s.start, h * 60);
      if (minutes > 0) into.set(h, (into.get(h) ?? 0) + minutes);
    }
}

/**
 * How full each hour of each weekday was on the courts' floor over the given
 * days: pure, from what `readUse` read.
 *
 * Each piece of floor (B11) is open, on each date, for its own hours (or the
 * venue's), not on a day the venue was closed or the court out of service,
 * and less its blocks and its programme (classes, competitions): its sellable
 * hours, as `measureUse` counts them. An hour of it is booked when a booking covers it, sold
 * as the court or as a pitch over it. Booked court-hours over open
 * court-hours, weekday by weekday and hour by hour, is how full that slot of
 * the week was: an empty Tuesday afternoon reads as empty, not as missing.
 * Shared facilities are measured in places elsewhere and are not in it.
 */
export function fullnessByWeekdayHour(records: UseRecords, dates: Iterable<string>, daily?: Map<string, OpportunityDate>): SlotFullness[] {
  const on = new Set(dates);
  const { spacesOf, floor } = floorOf(records.cover);
  const index = indexRecords(records, on);
  const pieces = records.courts.filter((c) => floor.has(c.id)).map((c) => c.id);
  const cells = new Map<string, SlotFullness>();
  const cell = (weekday: number, hour: number) => {
    const key = `${weekday}:${hour}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { weekday, hour, bookedHours: 0, openHours: 0 }));
    return c;
  };
  for (const courtId of pieces) {
    const own = records.courtOpen?.get(courtId);
    for (const [date, venueOpen] of records.openOn) {
      if (!on.has(date)) continue;
      const window = own ? own.get(date) : venueOpen;
      if (!window || window.end <= window.start) continue;
      // The same day as utilisation measures it (`courtDay`): open is what could be sold, booked what took it.
      const day = courtDay(index, courtId, date, window, spacesOf);
      const weekday = (dayOfWeek(date) + 6) % 7;
      const openBy = new Map<number, number>();
      const bookedBy = new Map<number, number>();
      intoHours(day.sellable, openBy);
      intoHours(day.inUse, bookedBy);
      for (const [hour, minutes] of openBy) cell(weekday, hour).openHours += minutes / 60;
      for (const [hour, minutes] of bookedBy) cell(weekday, hour).bookedHours += minutes / 60;
      if (daily) for (const [hour, minutes] of openBy) {
        const key = `${date}:${hour}`;
        const entry = daily.get(key) ?? { date, weekday, hour, bookedHours: 0, openHours: 0 };
        entry.openHours += minutes / 60;
        entry.bookedHours += (bookedBy.get(hour) ?? 0) / 60;
        daily.set(key, entry);
      }
    }
  }
  return [...cells.values()].sort((a, b) => a.weekday - b.weekday || a.hour - b.hour);
}

/** The period of the same length that ends the day before `from`. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

type ReportVenueRow = {
  id: number;
  name: string;
  open_min: number;
  close_min: number;
  week_hours: string | null;
  hours_changes?: string | null;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
};

/** A venue, its courts and what its utilisation from `from` to `to` is measured from. */
async function readUse(
  venueId: number,
  from: string,
  to: string
): Promise<{
  venue: ReportVenueRow;
  courts: { id: number; name: string; sport: Sport; capacity: number }[];
  records: UseRecords;
  closedDays: number;
} | null> {
  const db = getDb();
  const venue = (await db.prepare("SELECT * FROM venues WHERE id = ?").get(venueId)) as ReportVenueRow | undefined;
  if (!venue) return null;

  const courts = await db
    .prepare("SELECT id, name, sport, capacity FROM courts WHERE venue_id = ? ORDER BY id")
    .all(venueId) as { id: number; name: string; sport: Sport; capacity: number }[];
  const capacityOf = new Map(courts.map((c) => [c.id, c.capacity]));

  const closures = new Set(
    ((await db
      .prepare("SELECT date FROM venue_closures WHERE venue_id = ? AND date >= ? AND date <= ?")
      .all(venueId, from, to)) as { date: string }[]).map((r) => r.date)
  );
  // Each day by its own hours: a weekday the venue never opens is a closed day too.
  // As set for each date, where hours change from one (ADR 0027).
  // Hours for single dates too, the whole venue's or a court's (lib/date-hours.ts).
  const special = (await readDateHours([venueId], from, to)).get(venueId) ?? [];
  const usual = { ...storedHours(venue, todayISO(venueZoneOf(venue))), dateHours: special };
  let closedDays = 0;
  const openOn = new Map<string, { start: number; end: number }>();
  for (const d of daysOf(from, to)) {
    const on = hoursOn(usual, d);
    // A weekday the venue never opens, opened for some courts that date only: open from the first of them to the last.
    const own = special.filter((h) => h.date === d && h.courtId !== null);
    if (!closures.has(d) && on.closed && own.length > 0) {
      openOn.set(d, { start: Math.min(...own.map((h) => h.openMin)), end: Math.max(...own.map((h) => h.closeMin)) });
      continue;
    }
    if (closures.has(d) || on.closed) {
      closedDays++;
      continue;
    }
    openOn.set(d, { start: on.openMin, end: on.closeMin });
  }

  // Every query here picks the venue's rows by their own court_id, as the
  // report's do (see venueReport).

  // Each confirmed booking is its places for its minutes: one on a court, its
  // players' on a shared facility; a class enrolment is one place in its class.
  // A hold run out unpaid is let go (or about to be): not here (lib/report-definitions.ts `lapsedHold`).
  const sold = ((await db
    .prepare(`
      SELECT b.court_id, b.date, b.start_min, b.end_min, b.players, b.class_id AS "classId",
             ${runningHold("b")} AS held, (b.total_price > 0) AS priced, (b.no_show = 1) AS "noShow",
             EXISTS (SELECT 1 FROM check_ins ci WHERE ci.booking_id = b.id) AS "checkedIn"
        FROM bookings b
      WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND NOT b.test AND b.date >= ? AND b.date <= ? AND b.status = 'confirmed'
        AND NOT ${lapsedHold("b")}
    `)
    .all(venueId, from, to)) as {
    court_id: number;
    date: string;
    start_min: number;
    end_min: number;
    players: number | null;
    classId: number | null;
    held: boolean;
    priced: boolean;
    noShow: boolean;
    checkedIn: boolean;
  }[]).map(({ players, ...b }) => ({
    ...b,
    held: Boolean(b.held),
    priced: Boolean(b.priced),
    noShow: Boolean(b.noShow),
    checkedIn: Boolean(b.checkedIn),
    places: (capacityOf.get(b.court_id) ?? 1) > 1 ? Math.max(1, Number(players ?? 1)) : 1,
  }));

  // Over a past period these may have been archived (lib/claims-archive.ts): read live and archived together.
  // A block made for a competition (a tournament, a box league, a team league's fixture, a ladder challenge) is its programme, not a court out of sale.
  const blocks = ((await db
    .prepare(`
      SELECT DISTINCT COALESCE(cs.court_id, c.court_id) AS court_id, k.id, k.date, k.start_min, k.end_min, k.places,
             (k.tournament_id IS NOT NULL OR k.competition_id IS NOT NULL OR k.team_league_id IS NOT NULL
              OR k.team_fixture_id IS NOT NULL OR k.ladder_hold_id IS NOT NULL) AS programme
        FROM blocks k JOIN claims_all c ON c.block_id = k.id
        LEFT JOIN court_spaces cs ON cs.space_id = c.space_id
       WHERE k.venue_id = ? AND k.date >= ? AND k.date <= ?
    `)
    .all(venueId, from, to)) as UseRecords["blocks"]).map((k) => ({ ...k, programme: Boolean(k.programme) }));
  // Class sessions take their court's floor for their time, enrolled or not (B185).
  const classes = (await db
    .prepare(`
      SELECT cl.court_id, cl.date, cl.start_min, cl.end_min FROM classes cl
       WHERE cl.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND cl.date >= ? AND cl.date <= ? AND cl.status = 'scheduled'
    `)
    .all(venueId, from, to)) as NonNullable<UseRecords["classes"]>;
  const outages = (await db
    .prepare(`
      SELECT DISTINCT COALESCE(cs.court_id, c.court_id) AS court_id, o.id, o.starts_on, o.ends_on
        FROM court_outages o JOIN claims_all c ON c.outage_id = o.id
        LEFT JOIN court_spaces cs ON cs.space_id = c.space_id
       WHERE c.venue_id = ? AND o.starts_on <= ? AND (o.ends_on IS NULL OR o.ends_on >= ?)
    `)
    .all(venueId, to, from)) as UseRecords["outages"];
  const cover = (await db
    .prepare(`
      SELECT cs.court_id, cs.space_id, s.court_id AS owner
        FROM court_spaces cs JOIN spaces s ON s.id = cs.space_id
       WHERE s.venue_id = ?
    `)
    .all(venueId)) as UseRecords["cover"];

  const courtOpen = await courtHours(venueId, courts, usual, openOn, venueZoneOf(venue));

  return { venue, courts, records: { courts, openOn, cover, sold, blocks, outages, classes, courtOpen, today: todayISO(venueZoneOf(venue)) }, closedDays };
}

/** A court's own hours set from dates, as its row lists them (migration 0253); anything unreadable counts as none. */
function hoursChangesOf(raw: string | null): CourtHoursChange[] {
  try {
    const list = raw ? (JSON.parse(raw) as Record<string, unknown>[]) : [];
    return Array.isArray(list)
      ? list
          .filter((c) => c && c.kind === "hours" && typeof c.from === "string")
          .map((c) => ({ id: Number(c.id), from: c.from as string, weekHours: parseWeekHours(c.weekHours ?? null) }))
      : [];
  } catch {
    return [];
  }
}

/**
 * Each court's hours on each day the venue was open, as its booking policy and its own hours set from a date make
 * them (lib/booking-rules.ts `policyHoursOn`, ADR 0027); a day the court is shut is left out.
 */
async function courtHours(
  venueId: number,
  courts: { id: number; sport: Sport }[],
  usual: ReturnType<typeof storedHours>,
  openOn: Map<string, { start: number; end: number }>,
  zone: string
): Promise<Map<number, Map<string, { start: number; end: number }>>> {
  const out = new Map<number, Map<string, { start: number; end: number }>>();
  if (courts.length === 0 || openOn.size === 0) return out;
  const rows = (await getDb()
    .prepare("SELECT id, dated_changes, retired_at FROM courts WHERE venue_id = ?")
    .all(venueId)) as { id: number; dated_changes: string | null; retired_at: string | null }[];
  const changes = new Map(rows.map((r) => [r.id, hoursChangesOf(r.dated_changes)]));
  // A retired court is off sale from the venue's date it was retired on (lib/court-retirement.ts): no hours from then.
  const retiredFrom = new Map(rows.filter((r) => r.retired_at).map((r) => [r.id, localDateOf(r.retired_at!, zone)]));
  const asked = courts.map((c) => ({ id: c.id, venueId, sport: c.sport, hoursChanges: changes.get(c.id) ?? [] }));
  // The policies are the same from one court's change of hours to the next: read once for each such stretch.
  const policies = new Map<string, Awaited<ReturnType<typeof policiesFor>>>();
  for (const c of courts) out.set(c.id, new Map());
  for (const date of openOn.keys()) {
    const key = asked.map((c) => changeOn(c.hoursChanges, date)?.id ?? "-").join(",");
    if (!policies.has(key)) policies.set(key, await policiesFor(asked, date));
    const these = policies.get(key)!;
    for (const c of courts) {
      const retired = retiredFrom.get(c.id);
      if (retired !== undefined && date >= retired) continue;
      const on = courtHoursOn(these.get(c.id)!, usual, date, c.id);
      if (!on.closed && on.closeMin > on.openMin) out.get(c.id)!.set(date, { start: on.openMin, end: on.closeMin });
    }
  }
  return out;
}

/** Each date from `from` to `to`. */
function daysOf(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/**
 * Each day's utilisation, measured as `venueReport` measures a period (the
 * occupancy grid's venue totals): the courts' floor once, and shared
 * facilities' places apart; null where the venue has none of that kind.
 */
export async function utilisationByDay(
  venueId: number,
  from: string,
  to: string
): Promise<Map<string, { courts: UseSplit | null; shared: UseSplit | null }>> {
  const days = new Map<string, { courts: UseSplit | null; shared: UseSplit | null }>();
  const read = await readUse(venueId, from, to);
  if (!read) return days;
  for (const d of daysOf(from, to)) {
    const use = measureUse(read.records, [d]);
    days.set(d, { courts: use.floorCourts > 0 ? use.courts : null, shared: use.sharedCourts > 0 ? use.shared : null });
  }
  return days;
}

/**
 * The money in the period report's booking figures, defined once (ADR 0055; docs/features/reporting.md).
 *
 * For every booking played in the period that is not a test, confirmed or cancelled late, the money the sales
 * journal holds for it, read from the same receipts and credit notes (lib/accounting.ts):
 *
 * - its own receipt, `bookingGross` (the price less what friends paid on their own receipts), when it is paid and
 *   not paid with a pass;
 * - plus, on the receipts of their own, the deposit paid online and the friends' shares (a confirmed booking's
 *   `shares_paid`; a cancelled one's, `bookingSideNet`);
 * - less the credit notes taken off its own receipt, `bookingCredited`: a late cancellation's refund, a manager's
 *   goodwill adjustment, a place taken off, a cheaper coach.
 *
 * A booking paid with a pass is not here at all, as in the journal: the pass sale was the money. What is not yet
 * paid is `outstanding`: the price less the deposit and shares already paid, for confirmed bookings not paid in full.
 * The report counts a booking on the date it was played and the journal on the date it was paid, so over a period
 * holding both dates of every booking the two agree (tests/report-reconciliation.test.ts).
 */
export async function bookingMoney(venueId: number, from: string, to: string) {
  const rows = (await getDb()
    .prepare(`
      SELECT b.id, b.status, (b.payment_status = 'paid') AS paid, COALESCE(b.paid_via, 'unrecorded') AS via,
             (COALESCE(b.paid_via, '') = 'pass') AS pass, b.date, substr(b.date, 1, 7) AS month, b.sport,
             COALESCE(b.came_from, 'unrecorded') AS source, b.campaign_tag AS tag,
             b.code, b.start_min AS "startMin", b.name, b.court_id AS "courtId",
             b.total_price::float AS total, GREATEST(0, b.total_price - b.shares_paid)::float AS owing,
             (CASE WHEN b.payment_status = 'paid' AND COALESCE(b.paid_via, '') <> 'pass' THEN GREATEST(0, ${bookingGross("b")}) ELSE 0 END)::float AS own,
             (CASE WHEN COALESCE(b.paid_via, '') = 'pass' THEN 0 ELSE ${bookingCredited("b", "total")} END)::float AS credited,
             (CASE WHEN COALESCE(b.paid_via, '') = 'pass' THEN 0
                   WHEN b.status = 'confirmed' THEN b.shares_paid
                   ELSE ${bookingSideNet("b")} END)::float AS side,
             (b.tax_rate IS NOT NULL) AS taxed,
             (CASE WHEN b.tax_rate IS NULL THEN 0
                   ELSE ROUND(GREATEST(0, ${bookingGross("b")}) * b.tax_rate / (100 + b.tax_rate), 2) END)::float AS own_tax,
             (CASE WHEN b.tax_rate IS NULL OR COALESCE(b.paid_via, '') = 'pass' THEN 0 ELSE ${bookingCredited("b", "tax_amount")} END)::float AS credited_tax
        FROM bookings b
       WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND NOT b.test AND b.date >= ? AND b.date <= ?
         AND (${standingBooking("b")} OR (b.status = 'cancelled' AND b.late_cancelled = 1))
       ORDER BY b.date, b.start_min, b.id
    `)
    .all(venueId, from, to)) as {
    id: number;
    status: string;
    paid: boolean;
    via: string;
    pass: boolean;
    date: string;
    month: string;
    sport: Sport;
    source: string;
    tag: string | null;
    code: string;
    startMin: number;
    name: string;
    courtId: number;
    total: number;
    owing: number;
    own: number;
    credited: number;
    side: number;
    taxed: boolean;
    own_tax: number;
    credited_tax: number;
  }[];

  // Time added after a booking was paid, on receipts of its own by the method each was taken, less their credit notes (lib/booking-extensions.ts).
  const extended = await (await import("./booking-extensions")).extensionNetFor(rows.map((r) => r.id));
  const round = (n: number) => Math.round(n * 100) / 100;
  const lines = new Map<string, { amount: number; bookings: number }>();
  const bySport = new Map<Sport, number>();
  const byMonth = new Map<string, number>();
  // What was taken on each channel's bookings, and on each campaign tag's (lib/booking-source.ts).
  const bySource = new Map<string, number>();
  const byTag = new Map<string, number>();
  const into = (r: { sport: Sport; month: string; source: string; tag: string | null }, taken: number) => {
    bySport.set(r.sport, (bySport.get(r.sport) ?? 0) + taken);
    byMonth.set(r.month, (byMonth.get(r.month) ?? 0) + taken);
    bySource.set(r.source, (bySource.get(r.source) ?? 0) + taken);
    if (r.tag) byTag.set(r.tag, (byTag.get(r.tag) ?? 0) + taken);
  };
  let seen = new Set<string>();
  const line = (via: string, amount: number) => {
    const l = lines.get(via) ?? { amount: 0, bookings: 0 };
    l.amount += amount;
    // A booking is counted once under each way it was paid, however many receipts that came on.
    if (!seen.has(via)) l.bookings += 1;
    seen.add(via);
    lines.set(via, l);
  };
  let confirmedCollected = 0;
  let lateKept = 0;
  let outstanding = 0;
  const outstandingByDate = new Map<string, { date: string; amount: number; bookings: number }>();
  // Each standing booking not paid in full, nothing owed on it or not: the list behind *still owed* (`OutstandingBooking`).
  const owingList: OutstandingBooking[] = [];
  let adjusted = 0;
  let tax = 0;
  let taxRows = 0;
  const passPaid = { bookings: 0, value: 0 };
  for (const r of rows) {
    seen = new Set();
    const confirmed = r.status === "confirmed";
    let taken = 0;
    // Its tax is the receipt's own, in the documents' tax below, as every receipt of its own is.
    for (const e of extended.get(r.id) ?? [])
      if (Math.abs(e.net) > 0.004) {
        line(e.via, e.net);
        taken += e.net;
      }
    if (r.pass) {
      if (confirmed) {
        passPaid.bookings += 1;
        passPaid.value += r.total;
        confirmedCollected += taken;
      } else lateKept += taken;
      if (taken !== 0) into(r, taken);
      continue;
    }
    const ownNet = r.own - r.credited;
    if (confirmed) {
      if (r.paid) {
        line(r.via, ownNet);
        taken += ownNet;
        adjusted += r.credited;
      } else {
        outstanding += r.owing;
        owingList.push({ id: r.id, code: r.code, date: r.date, startMin: Number(r.startMin), courtId: r.courtId, name: r.name, price: round(r.total), owing: round(r.owing) });
        if (r.owing > 0) {
          const day = outstandingByDate.get(r.date) ?? { date: r.date, amount: 0, bookings: 0 };
          day.amount += r.owing;
          day.bookings++;
          outstandingByDate.set(r.date, day);
        }
      }
      if (r.side > 0.004) {
        line("online", r.side);
        taken += r.side;
      }
      confirmedCollected += taken;
      if (r.taxed && r.paid) {
        tax += r.own_tax - r.credited_tax;
        taxRows += 1;
      }
    } else {
      // Kept of a booking cancelled late: the receipt less the credit notes that gave the rest back.
      if (ownNet > 0.004) {
        line(r.via, ownNet);
        taken += ownNet;
        if (r.taxed) {
          tax += r.own_tax - r.credited_tax;
          taxRows += 1;
        }
      }
      if (r.side > 0.004) {
        line("online", r.side);
        taken += r.side;
      }
      lateKept += taken;
    }
    if (taken !== 0) into(r, taken);
  }
  return {
    collected: round(confirmedCollected + lateKept),
    lateKept: round(lateKept),
    outstanding: round(outstanding),
    outstandingByDate: [...outstandingByDate.values()],
    outstandingBookings: owingList,
    adjusted: round(adjusted),
    passPaid: { bookings: passPaid.bookings, value: round(passPaid.value) },
    tax,
    taxRows,
    collectedBy: [...lines.entries()]
      .map(([via, l]) => ({ via, amount: round(l.amount), bookings: l.bookings }))
      .sort((a, b) => b.amount - a.amount),
    bySport,
    byMonth,
    bySource,
    byTag,
  };
}

/**
 * Bookings played in the period by where they came from, and the venue's own link's by campaign tag
 * (docs/features/reporting.md#where-bookings-came-from): confirmed bookings and what they came to at the price
 * booked, with what the journal holds of them (`bookingMoney`'s, kept of those cancelled late included, as by sport).
 */
export async function bookingSources(
  venueId: number,
  from: string,
  to: string,
  money?: { bySource: Map<string, number>; byTag: Map<string, number> }
): Promise<{ bySource: SourceLine[]; byTag: TagLine[] }> {
  const taken = money ?? (await bookingMoney(venueId, from, to));
  const rows = (await getDb()
    .prepare(`
      SELECT COALESCE(b.came_from, 'unrecorded') AS source, b.campaign_tag AS tag, COUNT(*)::int AS bookings, COALESCE(SUM(${bookedValue("b")}), 0)::float AS expected
        FROM bookings b
       WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND NOT b.test AND b.date >= ? AND b.date <= ? AND ${standingBooking("b")}
       GROUP BY COALESCE(b.came_from, 'unrecorded'), b.campaign_tag
    `)
    .all(venueId, from, to)) as { source: string; tag: string | null; bookings: number; expected: number }[];
  const round = (n: number) => Math.round(n * 100) / 100;
  const order = [...BOOKING_CHANNELS, "unrecorded"] as const;
  const bySource: SourceLine[] = order
    .map((channel) => {
      const of = rows.filter((r) => r.source === channel);
      return {
        channel,
        bookings: of.reduce((n, r) => n + Number(r.bookings), 0),
        expected: round(of.reduce((n, r) => n + Number(r.expected), 0)),
        collected: round(taken.bySource.get(channel) ?? 0),
      };
    })
    .filter((l) => l.bookings > 0 || l.collected !== 0);
  const tags = new Set([...rows.filter((r) => r.tag).map((r) => r.tag as string), ...taken.byTag.keys()]);
  const byTag: TagLine[] = [...tags]
    .map((tag) => {
      const of = rows.filter((r) => r.tag === tag);
      return {
        tag,
        bookings: of.reduce((n, r) => n + Number(r.bookings), 0),
        expected: round(of.reduce((n, r) => n + Number(r.expected), 0)),
        collected: round(taken.byTag.get(tag) ?? 0),
      };
    })
    .sort((a, b) => b.bookings - a.bookings || b.expected - a.expected || a.tag.localeCompare(b.tag));
  return { bySource, byTag };
}

/**
 * Bookings played in the period that are not tests (docs/features/reporting.md#definitions): standing (confirmed, not an
 * unpaid hold), cancelled and no-shows, and what the standing came to. A booking held for an online payment that never
 * came and was let go (`released_unpaid`, lib/holds.ts), or whose hold has run out and is about to be, is not a
 * cancellation, as staff see it (*released (unpaid)*): it is counted apart (`released`, the expired holds). One still held
 * now is neither booked nor cancelled: `held`, with its price (`heldValue`), apart from the money (B183). A cancellation
 * is staff's where the staff activity log records it so (`staffCancelled`), else the customer's. A no-show is a standing
 * booking marked so, counted once.
 */
async function bookingCounts(venueId: number, from: string, to: string) {
  const row = (await getDb()
    .prepare(`
      SELECT
        COUNT(*) FILTER (WHERE ${standingBooking("b")})::int AS confirmed,
        COUNT(*) FILTER (WHERE b.status = 'cancelled' AND COALESCE(b.released_unpaid, 0) = 0)::int AS cancelled,
        COUNT(*) FILTER (WHERE b.status = 'cancelled' AND COALESCE(b.released_unpaid, 0) = 0 AND ${staffCancelled("b", "?")})::int AS "byStaff",
        COUNT(*) FILTER (WHERE (b.status = 'cancelled' AND COALESCE(b.released_unpaid, 0) = 1) OR ${lapsedHold("b")})::int AS released,
        COUNT(*) FILTER (WHERE ${runningHold("b")})::int AS held,
        COALESCE(SUM(${bookedValue("b")}) FILTER (WHERE ${runningHold("b")}), 0)::float AS "heldValue",
        COUNT(*) FILTER (WHERE ${standingBooking("b")} AND b.no_show = 1)::int AS "noShows",
        COALESCE(SUM(${bookedValue("b")}) FILTER (WHERE ${standingBooking("b")}), 0)::float AS expected
      FROM bookings b
      WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND NOT b.test AND b.date >= ? AND b.date <= ?
    `)
    .get(venueId, venueId, from, to)) as {
    confirmed: number;
    cancelled: number;
    byStaff: number;
    released: number;
    held: number;
    heldValue: number;
    noShows: number;
    expected: number;
  };
  const cancelled = Number(row.cancelled);
  const byStaff = Number(row.byStaff);
  return {
    confirmed: Number(row.confirmed),
    cancelled,
    cancelledBy: { staff: byStaff, customer: cancelled - byStaff },
    released: Number(row.released),
    held: { bookings: Number(row.held), value: Math.round(Number(row.heldValue) * 100) / 100 },
    noShows: Number(row.noShows),
    expected: Math.round(Number(row.expected) * 100) / 100,
  };
}

/**
 * The four figures at the top of a report for any period, measured as `venueReport` measures them (the same
 * `bookingMoney`, `measureUse` and counts): for the period before the one shown, to say what changed.
 */
/** The lights fees on confirmed bookings played in the period, at the price booked (not test bookings). */
async function lightsIn(venueId: number, from: string, to: string): Promise<{ bookings: number; amount: number }> {
  // The booking's own lights as sold, and those in time added after it was paid, sold on receipts of their own (migration 0403).
  const row = (await getDb()
    .prepare(
      `SELECT COUNT(*)::int AS n, COALESCE(SUM(x.lights), 0)::float AS amount FROM (
         SELECT b.lights_fee + COALESCE((SELECT SUM(e.lights_fee) FROM booking_extensions e WHERE e.booking_id = b.id), 0) AS lights
           FROM bookings b JOIN courts c ON c.id = b.court_id
          WHERE c.venue_id = ? AND b.date BETWEEN ? AND ? AND ${standingBooking("b")} AND NOT b.test) x
        WHERE x.lights > 0`
    )
    .get(venueId, from, to)) as { n: number; amount: number };
  return { bookings: Number(row.n), amount: Math.round(Number(row.amount) * 100) / 100 };
}

export async function headlineFigures(venueId: number, from: string, to: string): Promise<HeadlineFigures | null> {
  const read = await readUse(venueId, from, to);
  if (!read) return null;
  const money = await bookingMoney(venueId, from, to);
  const counts = await bookingCounts(venueId, from, to);
  return {
    from,
    to,
    collected: money.collected,
    outstanding: money.outstanding,
    howFull: measureUse(read.records, daysOf(from, to)).courts,
    cancelledNoShows: counts.cancelled + counts.noShows,
  };
}

/**
 * Everything a venue owner asks at the end of a month.
 *
 * Cancelled bookings are counted but earn nothing: they are shown as their own
 * number rather than folded into revenue, so a month that looks thin can be
 * read as either "we sold less" or "they cancelled".
 */
export async function venueReport(venueId: number, from: string, to: string, options: { extended?: boolean } = {}): Promise<VenueReport | null> {
  const extended = options.extended !== false;
  const db = getDb();
  const read = await readUse(venueId, from, to);
  if (!read) return null;
  const { venue, courts, records, closedDays } = read;
  const zone = venueZoneOf(venue);

  const days = Math.max(
    1,
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
  let firstMin = venue.open_min;
  let lastMin = venue.close_min;
  for (const open of records.openOn.values()) {
    firstMin = Math.min(firstMin, open.start);
    lastMin = Math.max(lastMin, open.end);
  }
  const firstHour = Math.floor(firstMin / 60);
  const lastHour = Math.ceil(lastMin / 60);

  // Every query below picks the venue's rows by their own court_id rather than
  // by joining to courts and filtering there: the index on (court_id, date)
  // can then go straight to this venue's period. Filtering on the join reads
  // every venue's bookings for the period, so a report slowed down with each
  // venue added to the platform rather than with this venue's own trade.

  // --- bookings and money, one row per booking -----------------------------
  const counts = await bookingCounts(venueId, from, to);

  const expected = counts.expected;

  // The money in the booking figures, defined once (docs/features/reporting.md, ADR 0055): what the sales journal holds
  // for each booking played in the period, from the same receipts and credit notes. See `bookingMoney`.
  const money = await bookingMoney(venueId, from, to);
  const { lateKept, collected, outstanding, collectedBy } = money;

  // The tax on everything else sold, receipted as it was sold (passes,
  // memberships, fees, shares), less what credit notes took back of it.
  // A booking's own credit note is not counted: a cancelled booking is
  // already out of the sum above.
  const documents = (await db
    .prepare(`
      SELECT COUNT(*) AS n,
             COALESCE(SUM(CASE WHEN kind = 'receipt' THEN tax_amount
                               WHEN credits_id IS NOT NULL THEN -tax_amount ELSE 0 END), 0) AS tax
        FROM receipts
       WHERE venue_id = ? AND tax_rate IS NOT NULL
         -- Stamped in UTC; counted on the venue's own date.
         AND to_char((issued_at::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ?, 'YYYY-MM-DD') BETWEEN ? AND ?
    `)
    .get(venueId, zone, from, to)) as { n: number | string; tax: number | string };
  const taxCollected =
    money.taxRows === 0 && Number(documents.n) === 0
      ? null
      : Math.round((money.tax + Number(documents.tax)) * 100) / 100;

  const saleZone = zone;
  const counter = (await db
    .prepare(`
      SELECT COUNT(*) FILTER (WHERE rung) - COUNT(*) FILTER (WHERE voided) AS n,
             COALESCE(SUM(total) FILTER (WHERE rung), 0) - COALESCE(SUM(total) FILTER (WHERE voided), 0) AS total
        FROM (
          SELECT total,
                 to_char((created_at::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ?, 'YYYY-MM-DD') BETWEEN ? AND ? AS rung,
                 voided_at IS NOT NULL
                   AND to_char((voided_at::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ?, 'YYYY-MM-DD') BETWEEN ? AND ? AS voided
            FROM counter_sales WHERE venue_id = ?
        ) s
    `)
    // A sale counts on the day it was rung up, and a void comes off on the day it was made, so a
    // day's takings already counted do not change after the till has been cashed up.
    .get(saleZone, from, to, saleZone, from, to, venueId)) as {
    n: number | string;
    total: number | string;
  };

  // Left out of everything above (a try-out is not the venue's trade), but what was paid on one is still said.
  const testPaid = (await db
    .prepare(`
      SELECT COUNT(*)::int AS n, COALESCE(SUM(b.total_price), 0)::float AS total
        FROM bookings b
       WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND b.test AND b.date >= ? AND b.date <= ?
         AND b.status = 'confirmed' AND b.payment_status = 'paid'
    `)
    .get(venueId, from, to)) as { n: number; total: number };

  // --- place-hours sold ----------------------------------------------------
  // Hours sold are those of bookings that stand: a hold still running takes its slot (in the capacity figures) and is not sold.
  const sold = records.sold.filter((b) => !b.held);
  const soldHours = sold.reduce((sum, b) => sum + (b.end_min - b.start_min) * b.places, 0) / 60;

  const tradingHours = Math.max(0, lastHour - firstHour);

  // --- per court -----------------------------------------------------------
  // Place-hours sold, in use and sellable (measureUse); takings by the query below.
  const use = measureUse(records, daysOf(from, to));
  const expectedOf = new Map<number, number>();
  for (const row of await db
    .prepare(`
      SELECT b.court_id AS "courtId", SUM(${bookedValue("b")})::float AS expected
      FROM bookings b
      WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND NOT b.test AND b.date >= ? AND b.date <= ? AND ${standingBooking("b")}
      GROUP BY b.court_id
    `)
    .all(venueId, from, to) as { courtId: number; expected: number }[])
    expectedOf.set(row.courtId, row.expected);

  const byCourt: CourtLine[] = courts.map((court) => {
    const line = use.perCourt.get(court.id)!;
    return {
      courtId: court.id,
      courtName: court.name,
      sport: court.sport,
      hours: line.soldHours,
      sellableHours: line.sellableHours,
      utilisation: line.sellableHours === 0 ? 0 : line.soldHours / line.sellableHours,
      inUseHours: line.inUseHours,
      programmeHours: line.programmeHours,
      outsideHours: line.outsideHours,
      expected: expectedOf.get(court.id) ?? 0,
    };
  });
  const courtName = new Map(courts.map((c) => [c.id, c.name]));

  // --- per sport -----------------------------------------------------------
  const bySport: SportLine[] = (
    await db
      .prepare(`
        SELECT b.sport AS sport, COUNT(*) AS bookings,
               SUM((b.end_min - b.start_min) * CASE WHEN c.capacity > 1 THEN GREATEST(1, COALESCE(b.players, 1)) ELSE 1 END) / 60.0 AS booked_hours,
               SUM(${bookedValue("b")})::float AS expected
        FROM bookings b
        JOIN courts c ON c.id = b.court_id
        WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND NOT b.test AND b.date >= ? AND b.date <= ? AND ${standingBooking("b")}
        GROUP BY b.sport
        ORDER BY expected DESC
      `)
      .all(venueId, from, to) as {
      sport: Sport;
      bookings: number;
      booked_hours: number | string;
      expected: number;
    }[]
  ).map(({ booked_hours, ...row }) => ({
    ...row,
    // What the journal holds of its bookings (`bookingMoney`), with what was kept of those cancelled late.
    collected: Math.round((money.bySport.get(row.sport) ?? 0) * 100) / 100,
    // What was booked for it, whichever court it was played on.
    hours: Math.round(Number(booked_hours) * 100) / 100,
  }));

  // --- per month, for the trend -------------------------------------------
  const monthRows = await db
    .prepare(`
      SELECT substr(b.date, 1, 7) AS month,
             SUM(${bookedValue("b")})::float AS expected
      FROM bookings b
      WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND NOT b.test AND b.date >= ? AND b.date <= ? AND ${standingBooking("b")}
      GROUP BY month
    `)
    .all(venueId, from, to) as { month: string; expected: number }[];
  const monthHours: { month: string; hours: number }[] = [];
  for (const b of sold) {
    const month = b.date.slice(0, 7);
    const line = monthHours.find((m) => m.month === month);
    if (line) line.hours += ((b.end_min - b.start_min) * b.places) / 60;
    else monthHours.push({ month, hours: ((b.end_min - b.start_min) * b.places) / 60 });
  }

  const byMonth: MonthLine[] = monthsIn(from, to).map((month) => ({
    month,
    expected: monthRows.find((r) => r.month === month)?.expected ?? 0,
    collected: Math.round((money.byMonth.get(month) ?? 0) * 100) / 100,
    hours: monthHours.find((r) => r.month === month)?.hours ?? 0,
  }));

  // --- when the place is actually busy ------------------------------------
  // Each booking's place-minutes, into the hours of the day they fall in.
  const minutesByHour = new Map<number, number>();
  for (const b of sold)
    for (let h = Math.floor(b.start_min / 60); h * 60 < b.end_min; h++) {
      const minutes = Math.min(b.end_min, (h + 1) * 60) - Math.max(b.start_min, h * 60);
      minutesByHour.set(h, (minutesByHour.get(h) ?? 0) + minutes * b.places);
    }
  const byHour: HourLine[] = Array.from({ length: tradingHours }, (_, i) => {
    const hour = firstHour + i;
    return { hour, hours: (minutesByHour.get(hour) ?? 0) / 60 };
  });

  // --- what the venue still owes people -----------------------------------
  const today = todayISO(zone);
  const { passEntriesUnspent, passesLive, passesValue, unusedMinutes, unusedEntries } = await db
    .prepare(`
      SELECT
        COALESCE(SUM(p.entries + COALESCE((SELECT SUM(e.delta) FROM pass_entries e WHERE e.pass_id = p.id), 0)), 0) AS "passEntriesUnspent",
        COALESCE(SUM(GREATEST(0, p.entries + COALESCE((SELECT SUM(e.delta) FROM pass_entries e WHERE e.pass_id = p.id), 0))) FILTER (WHERE p.kind = 'time'), 0)::float AS "unusedMinutes",
        COALESCE(SUM(GREATEST(0, p.entries + COALESCE((SELECT SUM(e.delta) FROM pass_entries e WHERE e.pass_id = p.id), 0))) FILTER (WHERE p.kind = 'session'), 0)::float AS "unusedEntries",
        COUNT(*) AS "passesLive",
        COALESCE(SUM(CASE WHEN p.entries > 0
                          THEN p.price * GREATEST(0, LEAST(p.entries, p.entries + COALESCE((SELECT SUM(e.delta) FROM pass_entries e WHERE e.pass_id = p.id), 0))) / p.entries
                          ELSE 0 END), 0)::float AS "passesValue"
      FROM passes p
      WHERE p.venue_id = ? AND p.status = 'active' AND p.expires_on >= ?
    `)
    .get(venueId, today) as { passEntriesUnspent: number; passesLive: number; passesValue: number; unusedMinutes: number; unusedEntries: number };

  const { membershipsActive } = await db
    .prepare(`
      SELECT COUNT(*) AS "membershipsActive" FROM memberships
      WHERE venue_id = ? AND status = 'active' AND starts_on <= ? AND expires_on >= ?
    `)
    .get(venueId, today, today) as { membershipsActive: number };

  const { membershipsExpiringSoon } = await db
    .prepare(`
      SELECT COUNT(*)::int AS "membershipsExpiringSoon" FROM memberships
      WHERE venue_id = ? AND status = 'active' AND starts_on <= ? AND expires_on >= ? AND expires_on <= ?
    `)
    // As the membership list's *lapsing* (lib/store.ts `searchMembershipsForVenue`), which the review links to.
    .get(venueId, today, today, addDays(today, EXPIRING_SOON_DAYS)) as {
    membershipsExpiringSoon: number;
  };

  const owed = await venueOwes(venueId, today, passesValue);

  const exclusive = courts.filter((c) => c.capacity === 1).map((c) => c.id);
  const floorTakings = byCourt.filter((c) => exclusive.includes(c.courtId)).reduce((n, c) => n + Number(c.expected), 0);
  const daily = extended && days >= 28 && to < todayISO(zone) ? new Map<string, OpportunityDate>() : undefined;
  const byWeekdayHour = fullnessByWeekdayHour(records, daysOf(from, to), daily);
  const { floor } = floorOf(records.cover);
  const resourceUse = courts.map((c) => ({ id: c.id, name: c.name, sport: c.sport, capacity: c.capacity, ...use.perCourt.get(c.id)! }));
  const activityUse = resourceActivityUse(resourceUse, floor);
  const expiringPasses = extended ? await db.prepare(`
    WITH balances AS (
      SELECT p.id, p.kind, p.entries + COALESCE((SELECT SUM(e.delta) FROM pass_entries e WHERE e.pass_id = p.id), 0) AS remaining
        FROM passes p WHERE p.venue_id = ? AND p.status = 'active' AND p.expires_on BETWEEN ? AND ?
    ) SELECT COUNT(*) FILTER (WHERE remaining > 0)::int AS passes,
             COALESCE(SUM(remaining) FILTER (WHERE remaining > 0 AND kind = 'time'), 0)::float AS minutes,
             COALESCE(SUM(remaining) FILTER (WHERE remaining > 0 AND kind = 'session'), 0)::float AS entries
        FROM balances
  `).get(venueId, today, addDays(today, EXPIRING_SOON_DAYS)) as { passes: number; minutes: number; entries: number } : null;

  return {
    venueId,
    venueName: venue.name,
    from,
    to,
    days,
    closedDays,
    bookings: {
      confirmed: counts.confirmed,
      cancelled: counts.cancelled,
      cancelledBy: counts.cancelledBy,
      released: counts.released,
      held: { ...counts.held, hours: Math.round(use.capacity.heldHours * 100) / 100 },
      noShows: counts.noShows,
      hours: soldHours,
    },
    outstandingBookings: money.outstandingBookings.map((b) => ({ ...b, courtName: courtName.get(b.courtId) ?? "" })),
    revenue: {
      expected,
      collected,
      outstanding,
      owingBookings: money.outstandingBookings.filter((b) => b.owing > 0.004).length,
      adjusted: money.adjusted,
      passPaid: money.passPaid,
      lateKept,
      tax: taxCollected === null ? null : { name: (await venueTax(venueId)).name, amount: taxCollected },
    },
    collectedBy,
    counterSales: { sales: Number(counter.n), total: Math.round(Number(counter.total) * 100) / 100 },
    extrasAdded: await (await import("./addon-purchases")).addonPurchaseTakings(venueId, from, to),
    lights: await lightsIn(venueId, from, to),
    testTakings: { bookings: Number(testPaid.n), collected: Math.round(Number(testPaid.total) * 100) / 100 },
    utilisation: {
      courts: use.courts,
      capacity: use.capacity,
      shared: use.shared,
      revenuePerHour: use.courts.sellableHours === 0 ? 0 : Math.round((floorTakings / use.courts.sellableHours) * 100) / 100,
      floorTakings: Math.round(floorTakings * 100) / 100,
    },
    bySport,
    ...(extended ? {
      activityUse,
      programmes: await programmeActivity(venueId, from, to),
      demand: await demandReport(venueId, from, to),
      competitionAttendance: await competitionAttendanceReport(venueId, from, to, today),
      opportunityEvidence: daily ? summariseOpportunityDates([...daily.values()]) : [],
      operationalOpportunities: {
        asOf: today,
        expiryThrough: addDays(today, EXPIRING_SOON_DAYS),
        collections: completedCollections(money.outstandingByDate, today),
        membershipsExpiring: Number(membershipsExpiringSoon),
        passes: expiringPasses!,
        resource: days >= 28 && to < today ? resourceOpportunity(resourceUse, floor) : null,
        upcoming: await upcomingFloor(venueId, today),
      },
    } : {}),
    ...(await bookingSources(venueId, from, to, money)),
    byCourt,
    byMonth,
    byHour,
    byWeekdayHour,
    liabilities: {
      passEntriesUnspent,
      passBalances: { minutes: unusedMinutes, entries: unusedEntries },
      passesLive,
      membershipsActive,
      membershipsExpiringSoon,
      owed,
    },
  };
}

/**
 * The courts' floor over the next seven days from tomorrow, as booked now: measured as the report measures a period
 * (`readUse`, `measureUse`), day by day, for the operational review (lib/operational-opportunities.ts `upcomingCapacity`).
 * Today is left out: its hours already gone would read as unsold.
 */
async function upcomingFloor(venueId: number, today: string): Promise<OperationalOpportunities["upcoming"]> {
  const from = addDays(today, 1);
  const to = addDays(today, 7);
  const read = await readUse(venueId, from, to);
  if (!read) return null;
  return upcomingCapacity(daysOf(from, to).map((date) => ({ date, ...measureUse(read.records, [date]).courts })));
}

/**
 * What the venue holds for customers, in ringgit (`VenueOwes`): one place for the figures, each read from where the
 * money is kept. Provisional: the venue's adviser decides how each is treated in its books.
 */
async function venueOwes(venueId: number, today: string, passValue: number): Promise<VenueOwes> {
  const db = getDb();
  const one = async (sql: string, ...params: unknown[]) => Number(((await db.prepare(sql).get(...params)) as { n: number | string | null }).n ?? 0);
  const round = (n: number) => Math.round(n * 100) / 100;
  const storedCredit = creditScope() === "venue" ? (await venueCreditLiability(venueId)).balance : null;
  const giftVouchers = await one("SELECT COALESCE(SUM(amount), 0)::float AS n FROM gift_vouchers WHERE venue_id = ? AND status = 'active' AND expires_on >= ?", venueId, today);
  const giftVouchersLapsed = await one("SELECT COALESCE(SUM(amount), 0)::float AS n FROM gift_vouchers WHERE venue_id = ? AND status = 'active' AND expires_on < ?", venueId, today);
  const bookingDeposits = await one(
    `SELECT COALESCE(SUM(b.shares_paid), 0)::float AS n FROM bookings b
      WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?) AND NOT b.test AND b.status = 'confirmed' AND b.payment_status = 'unpaid'
        AND b.date >= ? AND b.shares_paid > 0`,
    venueId,
    today
  );
  // The one definition of a hire deposit held, shared with the cash-up's "held for customers" (lib/hire-deposits.ts).
  const hireDeposits = (await hireDepositsHeld(venueId)).total;
  const online = await one(
    "SELECT COALESCE(SUM(p.refund_due - p.refunded), 0)::float AS n FROM online_payments p WHERE p.venue_id = ? AND p.purpose NOT IN ('invoice', 'pack') AND p.refund_due > p.refunded",
    venueId
  );
  const counter = await one("SELECT COALESCE(SUM(amount), 0)::float AS n FROM counter_refunds_owed WHERE venue_id = ? AND settled_at IS NULL", venueId);
  const refunds = round(online + counter);
  return {
    storedCredit: storedCredit === null ? null : round(storedCredit),
    giftVouchers: round(giftVouchers),
    giftVouchersLapsed: round(giftVouchersLapsed),
    bookingDeposits: round(bookingDeposits),
    hireDeposits: round(hireDeposits),
    refunds,
    passValue: round(passValue),
    total: round((storedCredit ?? 0) + giftVouchers + bookingDeposits + hireDeposits + refunds),
  };
}

/**
 * Credit customers hold and have not spent, that the platform owes.
 *
 * Where credit is platform-wide, that is all of it: bought at one counter and
 * spendable at any, so the platform owes it, not the venue that happened to
 * sell it. Where credit is per venue, it is only what is spendable anywhere —
 * credit from before the switch — and each venue's own is that venue's (see
 * `venueCreditLiability`).
 */
export async function walletLiability(): Promise<CreditPosition> {
  const perVenue = creditScope() === "venue";
  return creditPosition(perVenue ? "WHERE venue_id IS NULL" : "", []);
}

/**
 * Where stored credit stands, customer by customer, never netted across
 * customers (M14): what customers hold and may spend (`balance`, owed to
 * them), and apart from it what customers whose credit was taken back after
 * they spent it owe (`overdrawn.owing`, after a chargeback). The second is
 * not revenue and may never be paid: it is shown so it is not lost, not
 * counted as money coming.
 */
export interface CreditPosition {
  customers: number;
  balance: number;
  overdrawn: { customers: number; owing: number };
}

async function creditPosition(where: string, params: unknown[]): Promise<CreditPosition> {
  const row = (await getDb()
    .prepare(`
      SELECT COUNT(*) FILTER (WHERE balance > 0) AS customers, COALESCE(SUM(balance) FILTER (WHERE balance > 0), 0) AS balance,
             COUNT(*) FILTER (WHERE balance < 0) AS overdrawn, COALESCE(-SUM(balance) FILTER (WHERE balance < 0), 0) AS owing
        FROM (SELECT user_id, SUM(amount) AS balance FROM wallet_entries ${where} GROUP BY user_id) AS each_customer
    `)
    .get(...params)) as { customers: number; balance: number; overdrawn: number; owing: number };
  return { customers: row.customers, balance: row.balance, overdrawn: { customers: row.overdrawn, owing: row.owing } };
}

/**
 * Credit sold by this venue and not yet spent: what it owes, where credit is
 * per venue. For a branch, that is its whole business's: credit bought at one
 * branch is spent at any of them, so it is owed by the business, not by
 * whichever branch happened to sell it.
 */
export async function venueCreditLiability(venueId: number): Promise<CreditPosition> {
  return creditPosition(`WHERE ${SAME_CREDIT}`, [venueId]);
}
