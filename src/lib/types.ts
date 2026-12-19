import type { AddressDetails } from "./venue-address";
import type { HoursChange, WeekHours } from "./week-hours";
import type { ErrorCode } from "./i18n";
import type { LaunchReason } from "./launch-day";
import type { Amenity, CourtFeatures } from "./facilities";
import type { StaffText } from "./staff-text";
import type { ClassEquipment, ClassLevel } from "./class-details-shared";
import { region } from "./region.ts";
/**
 * An activity's key in the catalogue: "badminton", "bouldering", or an
 * operator's own ("sky_yoga"). The code names none of them; what each is
 * called, how it is found and its usual rules are data (lib/activity-registry.ts,
 * ADR 0011).
 */
export type Sport = string;

import type { VenuePinSource } from "./coordinate-provenance";
import type { IndependentLocation, LocationCredit } from "./independent-location";

export interface Venue {
  arrival?: import("./venue-arrival").VenueArrival | null;
  id: number;
  name: string;
  area: string;
  address: string;
  phone: string;
  /** Customers may cancel until this many hours before the booking starts. */
  cancelCutoffHours: number;
  /** Trading hours in minutes of the day: when it opens, and when it closes (past 1440 is after midnight). */
  openMin: number;
  closeMin: number;
  /** The same in hours (18.5 is 18:30), for display. */
  openHour: number;
  closeHour: number;
  /** Weekdays with hours of their own, or closed; null when every day keeps the usual ones (lib/week-hours.ts). */
  weekHours?: WeekHours | null;
  /** Hours set from a later date, soonest first (migration 0252, ADR 0027); the date asked about decides (`hoursOn`). */
  hoursChanges?: HoursChange[];
  /** The venue's time zone (IANA), which its courts' times are in. */
  timeZone: string;
  /**
   * When somebody is behind the counter, in minutes of the business day (past
   * 1440 is after midnight, up to 1680). null for both means always staffed;
   * equal values mean never staffed; a start after the end is a window across
   * midnight (22:00–06:00). Outside the window is unstaffed time, which is
   * when self-entry applies (migration 0365; whole hours before).
   */
  staffedFromMin: number | null;
  staffedToMin: number | null;
  /**
   * A booking that is staffed for only part of its time: `code` gives it the
   * door code like an unstaffed one; `counter` means somebody stays on the
   * desk until it ends, so there is no code.
   */
  partlyUnstaffed?: "code" | "counter";
  /** Shown to anyone letting themselves in. */
  emergencyPhone: string | null;
  emergencyInfo: string | null;
  /** Customers may message `phone` on WhatsApp: a click-to-chat link beside it (lib/venue-contact.ts). */
  phoneWhatsapp?: boolean;
  /**
   * The venue's own words on how to pay it where payment is at the counter (DuitNow or bank details, "pay before play"),
   * shown to customers on the booking form, the confirmation and My Booking; null where it said nothing (migration 0615).
   */
  paymentNote?: string | null;
  /** When customers could first reach it; null for a draft (lib/listing.ts). */
  publishedAt: string | null;
  /** Taken off the marketplace; null otherwise. */
  suspendedAt: string | null;
  /** By an invoice long overdue, which paying lifts, or by the platform owner. */
  suspendedBy: "payment" | "owner" | null;
  /** The platform owner's reason, shown to the venue's staff. */
  suspendedReason: string | null;
  /** The platform owner's suspension's kind (ADR 0105, migration 0462): `security` lets nobody in by a door; `administrative` (and null, every owner suspension before kinds) lets what customers hold in. */
  suspensionKind?: "administrative" | "security" | null;
  /** Closing for good on this date (the venue's last day open; ADR 0093): it sells nothing new. Null or absent: not closing. */
  closedAt?: string | null;
  /** Marked closed for good by the platform owner after that date: customers see a plain "this venue has closed" page. */
  closedMarkedAt?: string | null;
  /** A manager asked the platform owner to close it (shown to the owner). */
  closeRequestedAt?: string | null;
  /** Where it is on the map; null for venues never pinned. */
  lat: number | null;
  lng: number | null;
  /** Submission channel, not proof that a coordinate was independently sourced. */
  pinSource?: VenuePinSource;
  /** Google listing identifier, not an independent coordinate or ownership proof. */
  googlePlaceId?: string | null;
  /** Attribution for independent geocoder result used during onboarding; not proof the current pin is unchanged. */
  independentLocation?: IndependentLocation | null;
  /** Optional public address components, not the primary street address. */
  addressDetails?: AddressDetails | null;
  /** What it offers besides its courts, from a fixed list (lib/facilities.ts). */
  amenities: Amenity[];
  /** Who it is for: anybody, members, or a private list (lib/access.ts). */
  access?: "public" | "members" | "private";
}

type Staffed = Pick<Venue, "staffedFromMin" | "staffedToMin">;

/**
 * True when nobody is behind the counter at this minute of the business day.
 * The minute is taken as written, past 1440 too (1500 is 1 AM), as staffed
 * windows are: 08:00–25:00 is staffed at 1 AM; a window across midnight
 * (22:00–06:00) is unstaffed from its end to its start.
 */
export function isUnstaffedMinute(venue: Staffed, minute: number): boolean {
  const { staffedFromMin: from, staffedToMin: to } = venue;
  if (from === null || to === null) return false; // always staffed
  if (from === to) return true; // never staffed
  return from < to ? minute < from || minute >= to : minute < from && minute >= to;
}

/** Minutes of [a, b) inside [c, d). */
function overlapOf(a: number, b: number, c: number, d: number): number {
  return Math.max(0, Math.min(b, d) - Math.max(a, c));
}

/**
 * Whether the counter is staffed for a booking's whole time (minutes from the
 * start of its day, past 1440 for one that runs after midnight), for none of
 * it, or for part of it. Judged to the minute over the booking's whole span,
 * half-open: a booking that has one minute in unstaffed time is unstaffed for
 * that minute, and one ending exactly when the desk shuts is staffed
 * throughout. The same as asking `isUnstaffedMinute` of every minute.
 */
export function staffingDuring(venue: Staffed, startMin: number, endMin: number): "staffed" | "unstaffed" | "partly" {
  const { staffedFromMin: from, staffedToMin: to } = venue;
  const length = Math.max(0, endMin - startMin);
  let staffedMinutes: number;
  if (from === null || to === null) staffedMinutes = length;
  else if (from === to) staffedMinutes = 0;
  else if (from < to) staffedMinutes = overlapOf(startMin, endMin, from, to);
  // Across midnight: unstaffed only from its end to its start.
  else staffedMinutes = length - overlapOf(startMin, endMin, to, from);
  const staffed = staffedMinutes > 0;
  const unstaffed = staffedMinutes < length;
  return staffed && unstaffed ? "partly" : unstaffed ? "unstaffed" : "staffed";
}

/**
 * How a customer gets in for a booking on an unmanned resource: the door code
 * (`partly` when the counter is open for some of it), or the counter.
 */
export function doorFor(
  venue: Pick<Venue, "staffedFromMin" | "staffedToMin" | "partlyUnstaffed">,
  startMin: number,
  endMin: number
): { by: "code" | "counter"; partly: boolean } {
  const staffing = staffingDuring(venue, startMin, endMin);
  if (staffing === "staffed") return { by: "counter", partly: false };
  if (staffing === "unstaffed") return { by: "code", partly: false };
  return { by: venue.partlyUnstaffed === "counter" ? "counter" : "code", partly: true };
}

/** A whole day a venue is shut. */
export interface VenueClosure {
  date: string;
  reason: string | null;
  /** Marked a safety closure by the venue (ADR 0046). */
  safety?: boolean;
}

export const DEFAULT_CANCEL_CUTOFF_HOURS = 2;
export const MAX_CANCEL_CUTOFF_HOURS = 72;

/**
 * A bookable resource. `capacity` 1 is a court held exclusively; greater than
 * 1 is a shared facility (gym floor, pool, class) where that many people can
 * hold the same hour.
 */
/** One activity a court offers, at its own rates where it has them (null: the court's). */
export interface CourtActivity {
  sport: Sport;
  offPeakRate: number | null;
  peakRate: number | null;
}

export interface Court extends CourtFeatures {
  id: number;
  venueId: number;
  name: string;
  /** Its main activity: what it is listed under first. */
  sport: Sport;
  /** Every activity it can be booked for, the main one first. */
  activities: CourtActivity[];
  /** What one of it is called ("lane", "bay"); null: what its activity's are. */
  noun: string | null;
  /**
   * The heading it is listed under with other kinds of the same thing
   * ("Kayaks" over "Single kayak" and "Double kayak"); null: on its own.
   * Only how it is shown: it is booked and counted as itself.
   */
  heading?: string | null;
  offPeakRate: number;
  peakRate: number;
  /** What a member pays instead. null means members pay the public rate here. */
  memberOffPeakRate: number | null;
  memberPeakRate: number | null;
  capacity: number;
  /** Its rates are per player, and a booking says how many play, up to `maxPlayers` (DEFAULT_MAX_PLAYERS). */
  perPlayer?: boolean;
  maxPlayers?: number | null;
  /** Run as classes: customers book its classes (the Classes page), not the room; staff may still hire it. */
  classesOnly?: boolean;
  /** With places: its rates are for the whole booking, however many places it takes (else per place). */
  flatRate?: boolean;
  /** With places, or per player: each at a percent of the rate once a booking takes so many. */
  quantityPrices?: { from: number; percent: number }[] | null;
  /**
   * What the desk holds while this resource is out on hire, in ringgit. 0 is
   * the normal case: a court cannot be carried off.
   */
  deposit: number;
  /**
   * Nobody is at the door: the customer lets themselves in with a code. The
   * code itself is never part of this object, which is served publicly.
   */
  unmanned: boolean;
  /** Rates set from a later date, soonest first (migration 0253, ADR 0027); the date booked decides (`courtOn`). */
  rateChanges?: CourtRateChange[];
  /**
   * Its own peak windows over the venue's (migration 0382; lib/time.ts `forCourt`): the weekday's and the weekend's,
   * each in minutes of the business day; null for either keeps the venue's (and a sport's own window over it).
   */
  ownPeak?: CourtPeak | null;
  /** A lights fee: so much an hour for the part of a booking at or after `fromMin` (migration 0382; lib/pricing.ts). Null: none. */
  lights?: LightsFee | null;
  /** Its own hours set from a later date, soonest first (migration 0253, ADR 0027). */
  hoursChanges?: CourtHoursChange[];
  /**
   * When a manager took it off sale for good (migration 0614, ADR 0118); absent while on sale. A retired court is
   * left out of every list of courts (`getVenue`, the grid, search) but read by its id, so its history keeps its name.
   */
  retiredAt?: string;
}

/** A court's own peak windows: each pair in minutes of the business day; null keeps the venue's. */
export interface CourtPeak {
  weekday: { from: number; until: number } | null;
  weekend: { from: number; until: number } | null;
}

/** A court's lights fee: `perHour` for each hour of a booking at or after `fromMin`. */
export interface LightsFee {
  perHour: number;
  fromMin: number;
}

/** A court's rates from a date (lib/dated-changes.ts): the four rates and its other activities' own, as a whole. */
export interface CourtRateChange {
  id: number;
  from: string;
  offPeakRate: number;
  peakRate: number;
  memberOffPeakRate: number | null;
  memberPeakRate: number | null;
  /** Its other activities' own rates from then (null: the court's). */
  activities: CourtActivity[];
  /**
   * Its own peak hours and its lights fee from then too (migration 0403), as a whole: null windows the venue's, a null fee
   * none. Absent or null: the set leaves them as they are (the latest set that carries them, else the court's own).
   */
  peakLights?: CourtPeakLights | null;
}

/** A court's own peak windows and lights fee, as a set of rates from a date carries them. */
export interface CourtPeakLights {
  ownPeak: CourtPeak | null;
  lights: LightsFee | null;
}

/** A court's own hours from a date; null puts it back on the venue's. */
export interface CourtHoursChange {
  id: number;
  from: string;
  weekHours: WeekHours | null;
}

export const MAX_CAPACITY = 500;
/** The largest deposit a venue may set, so a typo cannot ask for thousands. */
export const MAX_DEPOSIT = 500;

export function isHire(court: Pick<Court, "deposit">): boolean {
  return court.deposit > 0;
}

/**
 * Hired by the item: a fleet with places (kayaks, boards, bikes) priced per place, each booking taking as many as it hires, so its
 * deposit is for each item. A resource hired whole (one booking at a time, or one price for the booking however many places it
 * takes) leaves one deposit per booking.
 */
export function hiredByItem(court: Pick<Court, "deposit" | "capacity" | "flatRate">): boolean {
  return isHire(court) && court.capacity > 1 && !court.flatRate;
}

/** How many items one booking hires for its deposit: its places on a resource hired by the item, else one. */
export function itemsHired(court: Pick<Court, "deposit" | "capacity" | "flatRate">, places: number | undefined): number {
  return hiredByItem(court) ? Math.max(1, Math.floor(places ?? 1)) : 1;
}

/** The deposit the desk expects for a booking: the resource's deposit for each item hired (lib/store.ts `takeHire`). */
export function hireDeposit(court: Pick<Court, "deposit" | "capacity" | "flatRate">, places: number | undefined): number {
  return Math.round(court.deposit * itemsHired(court, places) * 100) / 100;
}

/** Keeps the emergency note to something readable on a phone at midnight. */
export const MAX_EMERGENCY_INFO = 300;
/** The most a venue's *How to pay us* note may hold (migration 0615). */
export const MAX_PAYMENT_NOTE = 300;

/** The longest a door code should go unchanged before staff are nagged. */
export const ACCESS_CODE_STALE_DAYS = 30;

export const MIN_ACCESS_CODE = 4;
export const MAX_ACCESS_CODE = 12;

/**
 * Why a door code is being withheld. Each one is a thing the customer can
 * act on, so the reason travels with the refusal rather than a bare no.
 */
export type AccessDenial =
  | "not-unmanned"
  | "staffed-now"
  | "no-induction"
  /** The activity needs a sign-off or certification (lib/sign-offs.ts) and none is in force: a pending approval is not one. */
  | "approval-needed"
  /** Attendance a manager arranged under staff supervision: staff let them in (ADR 0020). */
  | "supervised"
  /**
   * A place on a members' session whose person's membership no longer covers
   * its date (cancelled, voided or ended since it was booked): staff at the
   * desk decide, never the door (lib/entitlements.ts `participationLapses`).
   */
  | "membership"
  /** The venue refused this number after it booked (lib/limits.ts `blockPhone`): no code, whatever else holds (ADR 0058). */
  | "blocked"
  /** A sign-off, certification or induction was taken back since it was booked and staff have not decided yet (lib/safety-flags.ts). */
  | "flagged"
  | "cancelled"
  | "unpaid"
  | "too-early"
  | "over";

/** What a customer gets back when asking to be let in. */
export type AccessResult =
  | {
      ok: true;
      accessCode: string;
      courtName: string;
      venueName: string;
      until: string;
      /** What to do, and who to ring, while standing inside an empty building. */
      emergencyPhone: string | null;
      emergencyInfo: string | null;
      /**
       * How many people are checked in at this venue right now, this one
       * included. 1 means they are alone in the building.
       */
      presentNow: number;
    }
  | { ok: false; reason: AccessDenial; message: string; code?: string; vars?: Record<string, string | number> };

/** One person cleared by staff to use a venue outside staffed hours. */
export interface Induction {
  id: number;
  venueId: number;
  phone: string;
  name: string;
  adminName: string | null;
  note: string | null;
  createdAt: string;
  revokedAt: string | null;
  /**
   * A participant's own (lib/participants.ts), the number being a guardian's
   * to reach them; null and `forParticipant: false` for the number holder's own.
   */
  participantId?: number | null;
  forParticipant?: boolean;
  /** An older number-keyed induction flagged for staff to check whose it is (migration 0140). */
  needsReview?: boolean;
  reviewedBy?: string | null;
  reviewNote?: string | null;
  /** Given to a participant by staff: the name it was filed under before. */
  assignedFromName?: string | null;
}

export function isShared(court: Pick<Court, "capacity">): boolean {
  return court.capacity > 1;
}

export type BookingStatus = "confirmed" | "cancelled";
export type PaymentStatus = "unpaid" | "paid";

/**
 * How a booking was paid. Staff pick one of COUNTER_METHODS when they take
 * the money; the rest are recorded by the payment itself. Older bookings
 * marked paid before this was asked have none.
 */
export const COUNTER_METHODS = ["cash", "qr", "transfer", "card"] as const;
export type CounterMethod = (typeof COUNTER_METHODS)[number];
export type PaidVia = CounterMethod | "online" | "pass" | "credit";
export const PAID_VIA_LABELS: Record<PaidVia, string> = {
  cash: "Cash",
  // The country's QR scheme: DuitNow in Malaysia, PayNow in Singapore.
  get qr() {
    return `${region().qrName} / e-wallet`;
  },
  transfer: "Bank transfer",
  card: "Card terminal",
  online: "Online",
  pass: "Pass",
  credit: "Stored credit",
};

export interface Booking {
  id: number;
  /** The venue's tax rate (%) when it was booked, included in the price; null with none. */
  taxRate?: number | null;
  code: string;
  courtId: number;
  /** The activity booked: one its court offered then. */
  sport: Sport;
  /** The venue's business day it is on (YYYY-MM-DD). */
  date: string;
  /** Minutes of that day it starts and ends (1087 is 18:07; past 1440 is after midnight). */
  startMin: number;
  endMin: number;
  /** The same in hours (18.5 is 18:30), for display and the public API. */
  startHour: number;
  endHour: number; // exclusive
  /** The moments it starts and ends, where the venue is (ISO 8601). */
  startsAt?: string;
  endsAt?: string;
  /** Setup and cleanup fees, part of `totalPrice`, shown apart from the time. */
  feeAmount?: number;
  /** Made by staff outside the court's booking policy (what, and who, is in the activity log). */
  policyOverride?: boolean;
  /** A test booking, made while its venue was not yet live: out of the venue's figures (lib/test-bookings.ts). Absent otherwise. */
  test?: true;
  name: string;
  phone: string;
  email: string | null;
  /**
   * Who takes part, where the booking names participants (lib/participants.ts;
   * `booking_participants` is the record): the first one, and everybody's
   * names, as the database summarises them for one line per booking. The
   * booking rules and door codes check each person taking part on their own
   * eligibility; `name` is the customer who booked.
   */
  participantId?: number | null;
  participantName?: string | null;
  totalPrice: number;
  status: BookingStatus;
  createdAt: string;
  seriesCode: string | null;
  /** Booked with other courts at the same time, as one (lib/store.ts `createGroupBooking`). */
  groupCode?: string | null;
  /** How many play, on a court priced per player; 1 elsewhere. */
  players?: number;
  /** A concession price (lib/concessions.ts): which, what it took off, and whether proof was seen. */
  concessionName?: string | null;
  /** The built-in one it was, used unchanged: its name is shown in the reader's language (lib/concessions-shared.ts). */
  concessionPreset?: string | null;
  concessionOff?: number;
  concessionCheck?: "due" | "seen" | "refused" | null;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  /** Paid through the venue's online gateway: the money is there, not in the till. */
  paidOnline?: boolean;
  /** How it was paid, when that was recorded; see PAID_VIA. */
  paidVia?: PaidVia | null;
  /** Held unpaid until then, at a venue asking for payment online to hold it (lib/holds.ts). */
  holdUntil?: string | null;
  /** Let go because it was not paid in time. */
  releasedUnpaid?: boolean;
  /** Set by staff after the slot passes and nobody turned up. */
  noShow: boolean;
  /** When the customer arrived at the desk, if they did. */
  checkedInAt: string | null;
  checkedOutAt: string | null;
  /**
   * Present only when the arrival was the customer's own (`self`: the QR code; `door`: a door code revealed) and not the desk's;
   * `checkInConfirmed` once staff confirmed it. Only the staff lists and rosters carry it (ADR 0058).
   */
  checkInSource?: "self" | "door" | "device";
  checkInConfirmed?: boolean;
  /** Secret behind the self check-in QR code. Never shown to other customers. */
  checkInToken: string | null;
  /** Set when this booking is an enrolment in an instructor-led class. */
  classId: number | null;
  /**
   * Paid towards it on receipts of its own: other players' shares in its open
   * game (lib/games.ts), friends' in a split (lib/splits.ts), and the booker's
   * own deposit (depositPaid). The rest is what is still due.
   */
  sharesPaid: number;
  /** Of sharesPaid, what the booker paid online as a deposit to hold it (lib/holds.ts). */
  depositPaid?: number;
  /**
   * Of sharesPaid, what the booker had paid at the counter before a share it counted on was handed back (lib/games.ts
   * `unpayShare`), on a receipt of its own: given back at the counter with the booking. How it was taken (null where
   * parts were taken in different ways) and when the first was.
   */
  counterPart?: number;
  counterPartVia?: PaidVia | null;
  counterPartAt?: string | null;
  /** A lesson: the coach on it, and their fee inside the price (lib/coaching.ts). */
  coachId?: number | null;
  coachFee?: number;
  /** Charged to a company or school account, paid on its invoice (lib/accounts.ts). */
  accountId?: number | null;
  /** Sold by the game (lib/booking-rules.ts `soldByGame`): how many games; absent for a booking by time. */
  games?: number;
  /**
   * Its lane is given on arrival (lib/lanes.ts): the lane it holds is
   * provisional, shown to staff and never to the customer before check-in.
   */
  laneOnArrival?: true;
}

export type ClassStatus = "scheduled" | "cancelled";

/** An instructor-led session people enrol in, rather than book outright. */
export interface ClassSession {
  locationCredit?: LocationCredit | null;
  id: number;
  courtId: number;
  courtName: string;
  venueId: number;
  venueName: string;
  venueArea: string;
  sport: Sport;
  name: string;
  /** The instructor as customers read it: a coach's own name where it is one of the venue's coaches, else the name typed. */
  instructor: string;
  /** The venue's coach teaching it (lib/class-coaches.ts); null for an instructor that is only a name. */
  coachId?: number | null;
  date: string;
  /** Minutes of the day it runs, and the same in hours. */
  startMin: number;
  endMin: number;
  startHour: number;
  endHour: number;
  capacity: number;
  /** Per person, for the whole session. */
  price: number;
  status: ClassStatus;
  seriesCode: string | null;
  enrolled: number;
  /** Anyone, women only or men only (lib/who.ts). */
  who: "anyone" | "women" | "men";
  /** A share off each session for joining every one left in the series at once (lib/store.ts `enrolInTerm`). */
  termOffPercent?: number | null;
  /** Days after a missed session a make-up may be used in, for an absence told after the cutoff (lib/class-makeups.ts); null offers none. */
  makeupDays?: number | null;
  /** Customers may move their own place to another session of this class at the same price, before the cutoff (lib/class-place-moves.ts). */
  customerMoves?: boolean;
  /** What it says about itself (lib/class-details-shared.ts): a level, the ages it takes, a description and equipment; null where not said. */
  level?: ClassLevel | null;
  ageMin?: number | null;
  ageMax?: number | null;
  description?: string | null;
  equipment?: ClassEquipment | null;
  equipmentNote?: string | null;
  /** Current students first (lib/class-entry.ts): the last day only those in the term it repeats may take places; null when open to all. */
  priorityEndsOn?: string | null;
  /** Kilometres from where the classes were looked for near, when they were. */
  distanceKm?: number;
}

export const MAX_CLASS_WEEKS = 12;

/** One movement of stored credit. The balance is the sum of these. */
export interface WalletEntry {
  id: number;
  amount: number;
  reason: string;
  /** The reason as a phrase a staff screen says in the staff language, when MySenam wrote it (not what staff typed). */
  reasonPhrase?: StaffText;
  bookingId: number | null;
  createdAt: string;
  /** The venue whose credit this is, when credit is per venue; null for any venue. */
  venueId?: number | null;
  venueName?: string | null;
}

/** A customer's credit at one venue, or (venueId null) at any venue. */
export interface WalletBalance {
  venueId: number | null;
  venueName: string | null;
  balance: number;
}

/** The most ways a booking can be split with friends, the booker included, unless its activity's game takes more (lib/court-activities.ts `mostSplitParts`). */
export const MAX_SPLIT_PARTS = 10;

/** The most a review of a venue may say (lib/reviews.ts). */
export const MAX_REVIEW_BODY = 1000;

export const MAX_TOP_UP = 1000;

/**
 * A block of entries bought up front. One entry covers one booked hour, so a
 * 2-hour booking spends 2 — which keeps a pass worth exactly what it replaces.
 */
export interface Pass {
  id: number;
  /** Brought across from the venue's old records by an import (lib/customer-import.ts), not sold here; absent otherwise. */
  broughtAcross?: true;
  code: string;
  venueId: number;
  venueName: string;
  /** null means any sport at that venue. */
  sport: Sport | null;
  /** A pack of lessons: pays whole lessons with this coach, and nothing else. Null: court time. */
  coachId?: number | null;
  coachName?: string | null;
  name: string;
  /**
   * How it is spent: `session` passes spend entries, `time` passes spend
   * minutes of court time (a time credit).
   */
  kind: PassKind;
  /**
   * A session pass: the minutes one entry covers, a booking spending one
   * entry per so many minutes or part of them; null, one entry a booking
   * whatever its length.
   */
  entryMinutes: number | null;
  /** The longest booking it may pay for, in minutes; null: any length. */
  maxMinutes: number | null;
  /**
   * What was sold, and what is left after spends and refunds: entries on a
   * session pass, minutes on a time pass.
   */
  entries: number;
  remaining: number;
  price: number;
  holderName: string;
  holderPhone: string;
  /**
   * What one use covers (lib/entitlements.ts, ADR 0025): the booking
   * (`booking`, every pass sold before), a resource hired whole for its time
   * (`resource`), one person's place (`participant`), or each place a booking
   * takes (`places`). Optional for older callers; absent is `booking`.
   */
  scope?: BenefitScope;
  /** Whose place a `participant` pass covers: a participant the holder acts for; null: the holder themself. */
  holderParticipantId?: number | null;
  holderParticipantName?: string | null;
  /** Inclusive — the pass is still good on this date. */
  expiresOn: string;
  status: PassStatus;
  createdAt: string;
  /** Bought and paid online (lib/pass-purchases.ts): the gateway's name and the payment's reference there. */
  boughtOnline?: { gateway: string; reference: string };
  /**
   * A day pass (lib/entries.ts): one entry that, once used, admits its person
   * again all that day (`dayUsedOn`, the venue's date) and on no other. It
   * pays for no booking.
   */
  dayPass?: boolean;
  dayUsedOn?: string | null;
  /** Why the pass cannot be spent right now, if it cannot. */
  unusableReason?: string;
  /** The same, as a phrase a staff screen says in the staff language. */
  unusablePhrase?: StaffText;
}

export type PassStatus = "active" | "void";
export type PassKind = "session" | "time";
/** What one use of a pass, a concession or a membership's benefit covers (lib/entitlements.ts, ADR 0025). */
export type BenefitScope = "booking" | "resource" | "participant" | "places";

/** One movement of entries. Spends are negative, refunds positive. */
export interface PassEntry {
  id: number;
  delta: number;
  reason: string;
  bookingId: number | null;
  createdAt: string;
}

/** A discount a venue advertises, redeemed by typing its code. */
export interface PromoCode {
  id: number;
  code: string;
  venueId: number;
  venueName: string;
  /** null means any sport at that venue. */
  sport: Sport | null;
  description: string;
  kind: PromoKind;
  /** Percent 1–100, or whole ringgit off. */
  value: number;
  /** The smallest booking it applies to. */
  minHours: number;
  /** Inclusive dates the booking itself must fall within. */
  validFrom: string;
  validTo: string;
  /** null means unlimited. */
  maxUses: number | null;
  /** How many bookings one phone number may use it on; null means no limit. */
  maxPerCustomer: number | null;
  used: number;
  status: PromoStatus;
  /**
   * May go on a booking with a concession price, where the venue allows
   * discounts together (lib/discounts.ts). Optional for older callers; absent is no.
   */
  combinable?: boolean;
  /**
   * An off-peak code: only for bookings on these weekdays (0 Sunday), by the venue's business day. null or
   * absent, any day (migration 0354).
   */
  days?: number[] | null;
  /** Only for bookings wholly within these minutes of the day, in the venue's time (an end past 1440 is the next morning); null, all day. */
  fromMin?: number | null;
  untilMin?: number | null;
  /**
   * Only for a customer's first booking at its venue, or at any branch of the business for a code that covers other
   * branches: a signed-in account with no booking, pass or membership there before (migration 0400). Absent is no.
   */
  firstTime?: boolean;
  /** Other branches of the same business where it is also good (migration 0400); empty or absent, its own venue only. */
  branches?: { id: number; name: string }[];
  /** Why it cannot be used today, if it cannot. */
  unusableReason?: string;
  /** The same, as a phrase a staff screen says in the staff language. */
  unusablePhrase?: StaffText;
}

export type PromoKind = "percent" | "amount";
export type PromoStatus = "active" | "void";

/** Membership of one venue, entitling the holder to that venue's member rates. */
export interface Membership {
  id: number;
  /** Brought across from the venue's old records by an import (lib/customer-import.ts), not sold here; absent otherwise. */
  broughtAcross?: true;
  code: string;
  venueId: number;
  venueName: string;
  holderName: string;
  holderPhone: string;
  /** Inclusive on both ends. */
  startsOn: string;
  expiresOn: string;
  price: number;
  status: MembershipStatus;
  /** Bought online on one of the venue's plans, rather than sold at the counter. */
  online?: boolean;
  /** The plan (tier) it is on, however it was sold: its benefits are the plan's (lib/membership-plans.ts). */
  tierId?: number | null;
  tierName?: string | null;
  /** The tier's benefits: this share of the public price, and how far ahead (null: the venue's). */
  ratePercent?: number | null;
  aheadDays?: number | null;
  /**
   * What its price benefit covers (ADR 0025): the booking its holder (or a
   * person it covers) takes part in (`booking`, every membership before), or
   * only those people's own places (`participant`). The tier's; `booking` without one.
   */
  scope?: BenefitScope;
  /** Whose it is: a participant the holder acts for (a child's own membership); null: the holder themself. */
  holderParticipantId?: number | null;
  holderParticipantName?: string | null;
  /** Participants a family membership covers besides its holder (`membership_participants`). */
  covers?: { id: number; name: string }[];
  /**
   * The benefits this term carries and where they came from (ADR 0071): `sold` (taken at the sale), `backfilled` (a term
   * sold before they were kept: its tier's benefits when migration 0338 ran) or `live` (a row with no snapshot, read from
   * its tier as it stands). `version` is the tier version they were taken at, `tierVersion` the tier's now: they differ
   * when the tier has been edited since, which the term does not feel until it is renewed.
   */
  benefits?: MembershipBenefits & { source: "sold" | "backfilled" | "live"; version: number | null; tierVersion: number | null };
  /** Why it is not giving member rates today, if it is not. */
  unusableReason?: string;
  /** The same, as a phrase a staff screen says in the staff language. */
  unusablePhrase?: StaffText;
  /** Its suspensions, oldest first (lib/membership-suspensions.ts): on their dates it covers nobody. */
  suspensions?: MembershipSuspensionSummary[];
}

/**
 * What a membership carries of its tier, taken when the term is sold (ADR 0071, migration 0337): the benefits its holder paid
 * for, which a later edit of the tier does not change. `lib/membership-plans.ts` `benefitsOf` makes it from a plan.
 */
export interface MembershipBenefits {
  /** This share of the public price, instead of each court's member rate; null: the venue's member rates. */
  ratePercent: number | null;
  /** How far ahead its holder may book; null: the venue's members' window. */
  aheadDays: number | null;
  scope: BenefitScope;
  /** Let in with no booking where a resource takes entries (lib/entries.ts), anywhere or only for `admitsEntrySport`. */
  admitsEntry: boolean;
  admitsEntrySport: string | null;
  /** A suspension moves its end by the days suspended (lib/membership-suspensions.ts). */
  extendOnSuspension: boolean;
  /** The classes its places cost nothing in (lib/class-allowances.ts); none for a term sold before plans could include them. */
  classesIncluded: ClassesIncluded;
}

/**
 * What a membership plan includes of the venue's classes (migration 0370; lib/class-allowances.ts): none (a class place at the
 * class's price), every one, or `perMonth` places in each calendar month of the session's date, per membership per person;
 * only classes of `activities` where given, every class otherwise.
 */
export interface ClassesIncluded {
  kind: "none" | "unlimited" | "monthly";
  /** `monthly` only: 1 to 60. */
  perMonth: number | null;
  /** Activity keys whose classes it includes; null: every class. */
  activities: string[] | null;
}

export const NO_CLASSES_INCLUDED: ClassesIncluded = { kind: "none", perMonth: null, activities: null };
export const MAX_CLASSES_PER_MONTH = 60;

/** A suspension of a membership, as its holder and staff see it on the membership (who did it: its history, for staff). */
export interface MembershipSuspensionSummary {
  id: number;
  from: string;
  /** The last day as set; null: until reactivated. */
  until: string | null;
  /** The last day it applies: `until`, or the day before it was lifted; null while open-ended. */
  endsOn: string | null;
  reason: string;
  liftedAt: string | null;
  liftReason: string | null;
  /** Days its plan added to the membership's end for it. */
  extendedDays: number;
}

export type MembershipStatus = "active" | "void";

/** How far ahead a membership may be sold. */
export const MAX_MEMBERSHIP_MONTHS = 24;
/** How many dependants one family membership may name besides its holder. */
export const MAX_MEMBERSHIP_COVERS = 12;

export const MAX_PROMO_PERCENT = 100;
export const MAX_PROMO_AMOUNT = 500;

/** What the kit looked like when it came back. */
export type HireCondition = "ok" | "damaged" | "lost";

export const HIRE_CONDITIONS: HireCondition[] = ["ok", "damaged", "lost"];

export const HIRE_CONDITION_LABELS: Record<HireCondition, string> = {
  ok: "Returned fine",
  damaged: "Damaged",
  lost: "Not returned",
};

/**
 * Kit handed over the counter against a deposit. The deposit is held at the
 * desk, not taken from the wallet, so these fields record the state of the
 * hold rather than a payment.
 */
export interface HireRecord {
  id: number;
  bookingId: number;
  bookingCode: string;
  courtId: number;
  courtName: string;
  venueId: number;
  /** What the customer's name was on the booking, for the open-hires list. */
  name: string;
  phone: string;
  /** Who takes part, where the booking names somebody other than its customer (the customer holds the deposit). */
  participantName?: string | null;
  deposit: number;
  /** How the deposit was held at handover (cash, QR, transfer, card); null where it was taken before that was recorded, or waived. */
  depositVia: CounterMethod | null;
  /**
   * For a deposit taken before the method was recorded (`depositVia` null, kept as the marker): how staff said it was held, who said so and when. Never
   * replaces `depositVia`; counts as the method from then on (ADR 0068).
   */
  depositViaStated?: { via: CounterMethod; by: string | null; at: string } | null;
  takenAt: string;
  returnedAt: string | null;
  /** Kept back out of the deposit. null until the kit comes back. */
  withheld: number | null;
  condition: HireCondition | null;
  note: string | null;
  /** How many items the booking hires (`itemsHired`): one record, and one deposit, for them all. */
  items?: number;
  /** When the kit is due back: the booking's end, on the venue's clock. Past it while still out, the kit is overdue. */
  dueAt?: string;
}

/** Still out past the booking's end (`HireRecord.dueAt`): the desk's *Overdue*. */
export function hireOverdue(hire: Pick<HireRecord, "returnedAt" | "dueAt">, now: number): boolean {
  return hire.returnedAt === null && !!hire.dueAt && Date.parse(hire.dueAt) < now;
}

/** The longest damage note staff may leave, so the column stays readable. */
export const MAX_HIRE_NOTE = 500;

export const MAX_PASS_ENTRIES = 200;
/** The most court time a time pass may hold: 500 hours. */
export const MAX_PASS_MINUTES = 500 * 60;
/** How far ahead a pass may be set to expire. */
export const MAX_PASS_MONTHS = 24;

export type WaitlistStatus = "waiting" | "offered" | "claimed" | "expired" | "cancelled";

/** Somebody queuing for a place that is currently full. */
export interface WaitlistEntry {
  id: number;
  classId: number | null;
  courtId: number | null;
  date: string | null;
  /** The time wanted, in minutes of the day, and the same in hours. */
  startMin: number | null;
  endMin: number | null;
  startHour: number | null;
  endHour: number | null;
  name: string;
  phone: string;
  status: WaitlistStatus;
  offeredAt: string | null;
  /** Only ever sent to the person holding the offer. */
  offerToken: string | null;
  /** The language they were reading when they joined. */
  locale: string;
  createdAt: string;
  /** Filled in for display. */
  label?: string;
  /** Seconds left to claim, when offered. */
  expiresInSeconds?: number;
  /** Places it waits for (each participant, and the customer where they take part); an offer holds them all. */
  places?: number;
  /** Who it is for, where it names somebody other than (or as well as) its customer. */
  participantNames?: string[];
  /** Its customer takes one of the places. */
  customerTakesPart?: boolean;
  /** Who put it on the list: the customer online, the venue's staff at the counter, or its API key (migration 0180). */
  madeBy?: "customer" | "staff" | "api";
  /** The member of staff or the key that did, by name as kept; only for an entry the venue made. */
  madeByName?: string | null;
}

/**
 * How long someone gets to claim a place before it passes to the next, where
 * the venue has not chosen (`venues.waitlist_offer_minutes`, lib/holds.ts
 * `holdPolicy`; ADR 0060), and what an offer made before that setting existed
 * was given. An offer is never longer than the time left to the start of what
 * it is for, and the offer message says how many minutes this one has
 * (`{minutes}` in msg.offer and its WhatsApp template).
 */
export const WAITLIST_OFFER_MINUTES = 30;

/** An offer with fewer minutes than this left to the start is not made: it goes to nobody, and the place is left to the desk. */
export const WAITLIST_OFFER_LEAST_MINUTES = 5;
/** The venue's own offer window may be this long at most. */
export const WAITLIST_OFFER_MOST_MINUTES = 120;

/**
 * One column of the booking board: `grid` minutes from `minute`. The board
 * draws time; what may be booked is the court's policy, and `starts` on its
 * CourtAvailability says where a booking may begin and how long it may run.
 */
export interface SlotInfo {
  /** Its start, in minutes of the day and in hours. */
  minute: number;
  hour: number;
  /** What this column of time costs, at the court's rates. */
  rate: number;
  /** A last-minute price: this percent off, for booking it now. */
  lastMinute?: number;
  /** In the venue's peak hours: an off-peak-only concession does not apply. */
  peak?: boolean;
  /** Nothing holds any of it (customers are not told why: a buffer, a booking, a block). */
  available: boolean;
  /** Some of it is held, not all (a booking from 18:07). */
  partly?: boolean;
  /** Places already taken, and the resource's total, for this hour. */
  booked: number;
  capacity: number;
  /** Set when a class has the resource this hour — enrol instead of booking. */
  className?: string;
  classId?: number;
  /** Closed by staff, so queuing for it would be pointless. */
  blocked?: boolean;
  /** Outside this court's hours that day (its own, or the venue's). */
  outside?: boolean;
  /** Inside the hours but shut by the resource's launch or tide window, and why (ADR 0037); set with `outside`. */
  launchReason?: LaunchReason;
  /** The activity here asks for somebody qualified on duty, and nobody is rostered for some of this time (lib/rosters.ts). */
  unsupervised?: boolean;
  /**
   * Places out of service while others remain bookable — two kayaks of six in
   * for repair. Absent when the hour is fully blocked, which `blocked` says.
   */
  blockedPlaces?: number;
}

/** How full a shared facility is, for the crowd indicator. */
export type Busyness = "quiet" | "filling" | "busy" | "full";

export function busyness(booked: number, capacity: number): Busyness {
  if (capacity <= 0 || booked >= capacity) return "full";
  const ratio = booked / capacity;
  if (ratio < 0.4) return "quiet";
  if (ratio < 0.75) return "filling";
  return "busy";
}

export const BUSYNESS_LABELS: Record<Busyness, string> = {
  quiet: "Quiet",
  filling: "Filling up",
  busy: "Busy",
  full: "Full",
};

/** How many people are inside a resource right now, from door check-ins. */
export interface LiveOccupancy {
  courtId: number;
  courtName: string;
  sport: Sport;
  capacity: number;
  present: number;
  level: Busyness;
}

/** What a customer may pick on a court: its policy's rules, without its buffers. */
export interface PublicPolicy {
  startEvery: number;
  startOffset: number;
  startTimes: number[] | null;
  lengthStep: number;
  minLength: number;
  maxLength: number;
  lengths: number[] | null;
  defaultLength: number;
  noticeMinutes: number;
  /** A staff sign-off or a recorded certification its rules ask for first (lib/court-activities.ts `needsOf`). */
  needs?: "signOff" | "certification" | null;
  /**
   * Sold by the game (lib/booking-rules.ts `soldByGame`): the venue's
   * estimate of one game for one player and for each further one, and the
   * most games; the board offers games, and holds `gameHold` of them.
   */
  gameMinutes?: number | null;
  gameMinutesEach?: number;
  maxGames?: number;
  /** The lane is given on arrival: shown as lanes free, booked on any lane, never named to the customer. */
  laneOnArrival?: boolean;
}

/** Where a booking may start on a court, and the longest it may run from there. */
export interface StartOption {
  minute: number;
  /** The longest booking from here that fits what is free and the court's hours. */
  maxLength: number;
  /**
   * Only where not every length the court allows up to `maxLength` fits: the
   * lengths that do (on a facility turned over whole, joining a session fits
   * where a shorter booking, cleaned while the session runs on, does not).
   */
  lengths?: number[];
}

export interface CourtAvailability {
  court: Court;
  /** The board's column width in hours (and `grid` in minutes): a display choice, from the policy. */
  unit: number;
  grid: number;
  policy: PublicPolicy;
  slots: SlotInfo[];
  /** Where a booking may start now, free and within the rules. */
  starts: StartOption[];
  /** The resource's launch or tide windows that day (minutes) and the minutes back before one closes; absent when it has no rule (ADR 0037). */
  launch?: { windows: { start: number; end: number }[]; returnBuffer: number };
}

// The outer bounds any venue may trade within. Each venue sets its own
// open and close inside this range; these are the defaults and the
// limits the UI offers.
export const OPEN_HOUR = 0;
export const CLOSE_HOUR = 24;
/**
 * The latest a day's hours may run, into the next morning: 28 is 4 AM. Hours
 * past 24 belong to the day they started on (lib/week-hours.ts).
 */
export const LATEST_CLOSE_HOUR = 28;
export const DEFAULT_OPEN_HOUR = 8;
export const DEFAULT_CLOSE_HOUR = 23;
export const MAX_HOURS_PER_BOOKING = 4;
export const MAX_ADVANCE_DAYS = 14;
/** The furthest ahead a venue may choose to take bookings, for everybody or its members. */
export const MAX_VENUE_AHEAD_DAYS = 90;
// Weekly series may extend past the normal advance window; only the first
// session must fall inside it. Eight weeks unless the venue allows more
// (lib/house-rules.ts `seriesWeeks`), up to half a year.
export const MAX_RECUR_WEEKS = 8;
export const MAX_SERIES_WEEKS = 26;
/** The longest a venue may let one court be booked at a time, in hours. */
export const MAX_COURT_HOURS = 12;
/** The most players a per-player court takes in one booking, unless the venue says. */
export const DEFAULT_MAX_PLAYERS = 8;
export const MAX_PLAYERS = 50;
/** The most courts one person may book together at the same time. */
export const MAX_GROUP_COURTS = 6;
/** Customers may check in from this long before their slot until it ends. */
export const CHECK_IN_OPENS_MINUTES_BEFORE = 60;

/**
 * A refusal, in a shape a customer can be told about.
 *
 * `error` is the English sentence and is always there, so nothing that reads
 * it today breaks. `code` is the same refusal named rather than written, which
 * is what lets the page say it in the reader's language; `vars` fills whatever
 * the sentence quotes. A refusal with no code is one nothing has needed to
 * translate yet — it still shows, in English.
 */
export interface Refusal {
  ok: false;
  error: string;
  code?: ErrorCode;
  vars?: Record<string, string | number>;
  /** A launch or tide window's refusal: how firmly its rule holds (lib/restriction-strength.ts). Said to staff at the counter only, never to a customer. */
  strength?: "advisory" | "hard";
}

/** The deposits a venue may take online to hold a booking, as a percent of the price (lib/holds.ts). */
export const DEPOSIT_PERCENTS = [10, 20, 25, 30, 40, 50] as const;

