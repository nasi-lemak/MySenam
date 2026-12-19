import { storedVenueArrival, type VenueArrival } from "./venue-arrival";
import { storedAddressDetails } from "./venue-address";
import { readGooglePlaceId } from "./google-place-id";
import { locationCredit, storedIndependentLocation, type LocationCredit } from "./independent-location";
import { readVenuePinSource } from "./coordinate-provenance";
import { activity, activityName, activityKeys } from "./activity-registry";
import { normaliseBookingCode } from "./booking-code";
import { courtFor, courtOffers, courtOn, gameSpotsOn, groupByHeading, mostPerBookingAllowed, needsOf, placesPerBooking, type KindNeeds } from "./court-activities";
import { eligibilityAt, type EligibilityLine, type Taking } from "./eligibility";
import { signOffHolds, type SignOffChannel } from "./sign-offs";
import { bookingPlaces, CUSTOMER_TAKES_PART, guardianshipOf, PARTICIPANT_TAKES_PART, placeParticipants, placesInducted } from "./participants";
export { courtFor, courtOffers } from "./court-activities";
import { isActivity, venueMayOffer } from "./activities";
import { createHash, randomBytes, randomInt } from "crypto";
import { notesFor } from "./customer-notes";
import { signaturesFor, signWaiver, waiverRefusal } from "./waivers";
import { overridesFor, recordOverrides, type BookingOverride, type PolicyOverrideRecord } from "./policy-overrides";
import { actingStaff, type ActingStaff } from "./acting-staff";
import { recordPriceOverride, type CounterPriceOverride } from "./counter-prices";
import { LAPSING_DAYS, pageSql, paged, textMatch, type ListQuery, type Page } from "./list-search";
import { reviewPath } from "./review-links";
import { getDb, isBusy, isUniqueViolation, withTransaction } from "./db";
import { recruitmentCollectionBlocked } from "./recruitment-disputes";
import { inSameBusiness, SAME_CREDIT, sameBusiness } from "./branches";
import { listRule, OPEN_TO_CUSTOMERS } from "./listing";
import { distanceM, inCountry, readPoint } from "./geo";
import {
  amenitiesFor,
  cleanAmenities,
  courtFilterSql,
  type Amenity,
  type AmenityFilter,
  type CourtFeatures,
  type CourtFilter,
  type Setting,
  type Surface,
} from "./facilities";
import { creditScope } from "./mode";
import { phoneNumber } from "./phone-check";
import { addonsFor, hasAddons, type BookingAddon } from "./addons";
import { suspendedOn, termAfter } from "./membership-suspensions";
import { isDuplicateSpend, memberPrices, membersOnlyRefusal, participationLapses, PASS_SCOPES, placesOf as placeRows, refuse as refuseEnt, soldByPlace, type BenefitScope, type MemberCover } from "./entitlements";
import { keepPaidWithinPrice } from "./paid-within-price";
import { MoveRefused, movedTotal, planDifference, returnDifference, type DifferenceChoice, type MoveMoney } from "./move-money";
import { allocatePromo, courtBeforePromo, promoDiscount, releasePromoShares, stackRefusal } from "./discounts";
import { errorText, isLocale, translator, type Locale } from "./i18n";
import type { ErrorCode } from "./i18n";
import { emailRefusal, nameRefusal } from "./contact-fields";
import { classDates, weekdaysRefusal } from "./class-schedule";
import { classesFromColumns } from "./classes-included";
import { Booking, busyness, type Busyness, Refusal, Court, type CourtActivity, type CourtHoursChange, type CourtRateChange, CourtAvailability, type SlotInfo, type StartOption, DEFAULT_OPEN_HOUR, DEFAULT_CLOSE_HOUR, MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS, COUNTER_METHODS, type CounterMethod, type PaidVia, MAX_HOURS_PER_BOOKING, MAX_COURT_HOURS, MAX_GROUP_COURTS, CHECK_IN_OPENS_MINUTES_BEFORE, ClassSession, ClassStatus, LiveOccupancy, MAX_CLASS_WEEKS, AccessResult, ACCESS_CODE_STALE_DAYS, Induction, doorFor, MAX_ACCESS_CODE, MIN_ACCESS_CODE, MAX_DEPOSIT, hireDeposit, itemsHired, MAX_HIRE_NOTE, HIRE_CONDITIONS, HireCondition, HireRecord, MAX_TOP_UP, MAX_MEMBERSHIP_MONTHS, MAX_MEMBERSHIP_COVERS, MAX_PASS_ENTRIES, MAX_PASS_MINUTES, Membership, type MembershipBenefits, type MembershipSuspensionSummary, MembershipStatus, MAX_PROMO_AMOUNT, MAX_PROMO_PERCENT, PromoCode, PromoKind, PromoStatus, MAX_PASS_MONTHS, Pass, PassEntry, PassKind, PassStatus, WalletBalance, WalletEntry, WaitlistEntry, WaitlistStatus, WAITLIST_OFFER_MINUTES, WAITLIST_OFFER_LEAST_MINUTES, Sport, Venue, VenueClosure, type BookingStatus, type PaymentStatus } from "./types";
import { detailsOf, type ClassDetails } from "./class-details-shared";
import type { ClassAgeAnswers } from "./class-entry";
import {
  addDays,
  formatHour,
  isBookableDate,
  isPastSlot,
  isValidDateString,
  isPeakMinute,
  forCourt,
  lastMinuteOffAt,
  DEFAULT_PEAK,
  type PeakRules,
  isWithinCancelWindow,
  slotStartsAt,
  todayISO,
  localDateOf,
  crossesClockChange,
  dayOfWeek,
} from "./time";
import {
  DAY_MINUTES,
  LATEST_MINUTE,
  clockOf,
  formatLength,
  formatMinute,
  hoursOf,
  instantOf,
  isMinute,
  minutesOf,
  overlaps,
  rangeLiteral,
  type Span,
} from "./interval";
import {
  asShown,
  claim,
  clearZones,
  fits,
  inTheWayOf,
  isConflict,
  lockCoach,
  lockCourts,
  occupantsOn,
  occupiedFor,
  peakPlaces,
  release,
  releaseBooking,
  spacesOf,
  unclaim,
  type Buffers,
  type Occupant,
} from "./claims";
export { releaseBooking } from "./claims";
import { PASS_USE_ORDER_SQL, planPassSpends } from "./pass-rules";
export { passCost } from "./pass-rules";
import {
  breachMessage,
  claimBuffers,
  gameHold,
  gridMinutes,
  lengthAllowed,
  soldByGame,
  policiesFor,
  policyBuffers,
  policyBreaches,
  policyFor,
  courtHoursOn,
  sportPolicyAt,
  startsWithin,
  type BookingPolicy,
  type PolicyBreach,
} from "./booking-policy";
import { priceBooking, pricedByQuantity, ratesOn, readPeakLights, readQuantityPrices, type MemberPricing, type Quote } from "./pricing";
import { money, region, isAmount, roundMoney } from "./region";
import { phoneKey } from "./phone";
import { venueContact, type VenueContact } from "./venue-contact";
import { hoursOn, parseWeekHours, specialOn, storedHours, validateUsualHours, validateWeekHours, type DateHours } from "./week-hours";
import { anyDateHours, readDateHours } from "./date-hours";
import { peakRules, peakRulesFor } from "./peak";
import { venueZoneOf } from "./zones";
import { launchDaysFor, rulesForCourts } from "./launch-windows";
import { bookableWindows, launchOk, launchRefusal, reasonFor, type LaunchDay } from "./launch-day";
import { mayGoPastWindow, recordWindowOverride, windowOverridesFor, type BookingWindowOverride, type WindowOverrideRecord } from "./window-overrides";
import type { WindowCode } from "./restriction-strength";
import { coachSupervising, recordSupervisors, supervisionRefusal, supervisorsOf, unsupervisedOn, type Supervisor } from "./rosters";
import { utilisationByDay, type UseSplit } from "./reports";
import { bookingCancelTerms, cancelPolicy, lateCancelTerms, readStoredTerms } from "./cancel-policy";
import { rescheduleFeeDue, sameRescheduleCounterQuote, type RescheduleAllowance } from "./reschedule-policy";
import { houseRuleRefusal, seriesWeeks, venueAheadDays } from "./house-rules";
import { creditBooking, creditReceipt, documentFor, issueReceipt, paidVia as paidViaLabel, saidLine, WHO } from "./documents";
import { gatewayFor } from "./gateways";
import { venueTax } from "./tax";
import { englishOf, lengthText, readStaffText, said, withPhrase, type StaffText } from "./staff-text";
import { noticeOwed } from "./notices-owed";
import { attemptMade } from "./attempt-fence";
import { sourceFor, type BookingSource } from "./booking-source";

interface CourtRow {
  id: number;
  venue_id: number;
  name: string;
  sport: Sport;
  off_peak_rate: number;
  peak_rate: number;
  member_off_peak_rate: number | null;
  member_peak_rate: number | null;
  capacity: number;
  deposit: number;
  unmanned: number;
  access_code: string | null;
  access_code_changed_at: string | null;
  setting: Setting | null;
  aircon: number;
  floodlit: number;
  surface: Surface | null;
  per_player?: number;
  max_players?: number | null;
  flat_rate?: boolean | number;
  classes_only?: boolean | number;
  quantity_prices?: string | null;
  /** JSON, kept by the database from court_activities (migration 0092). */
  activities?: string | null;
  noun?: string | null;
  heading?: string | null;
  /** JSON, kept by the database from court_changes (migration 0253). */
  dated_changes?: string | null;
  /** Its own peak windows and lights fee (migration 0382). */
  peak_weekday_from_min?: number | null;
  peak_weekday_until_min?: number | null;
  peak_weekend_from_min?: number | null;
  peak_weekend_until_min?: number | null;
  lights_fee?: number | string | null;
  lights_from_min?: number | null;
  /** When a manager took it off sale for good (migration 0614, lib/court-retirement.ts); null while on sale. */
  retired_at?: string | null;
}

/** A court's rates and own hours set from later dates, as its row lists them (migration 0253). */
function courtChangesOf(raw: string | null | undefined): Pick<Court, "rateChanges" | "hoursChanges"> {
  let list: Record<string, unknown>[] = [];
  try {
    list = raw ? JSON.parse(raw) : [];
  } catch {
    list = [];
  }
  if (!Array.isArray(list) || list.length === 0) return {};
  const rate = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const rateChanges: CourtRateChange[] = list
    .filter((c) => c.kind === "rates" && typeof c.from === "string")
    .map((c) => ({
      id: Number(c.id),
      from: c.from as string,
      offPeakRate: Number(c.offPeakRate),
      peakRate: Number(c.peakRate),
      memberOffPeakRate: rate(c.memberOffPeakRate),
      memberPeakRate: rate(c.memberPeakRate),
      activities: (Array.isArray(c.activities) ? (c.activities as Record<string, unknown>[]) : []).map((a) => ({
        sport: String(a.sport),
        offPeakRate: rate(a.offPeakRate),
        peakRate: rate(a.peakRate),
      })),
      // Its own peak hours and lights from then, where the set carries them (migration 0403).
      peakLights: readPeakLights(c.peakLights),
    }));
  const hoursChanges: CourtHoursChange[] = list
    .filter((c) => c.kind === "hours" && typeof c.from === "string")
    .map((c) => ({ id: Number(c.id), from: c.from as string, weekHours: parseWeekHours(c.weekHours ?? null) }));
  return {
    ...(rateChanges.length ? { rateChanges } : {}),
    ...(hoursChanges.length ? { hoursChanges } : {}),
  };
}

/** A court's activities as its row lists them, the main one first. */
function courtActivitiesOf(r: Pick<CourtRow, "sport" | "activities">): CourtActivity[] {
  let list: { sport: string; offPeakRate: number | string | null; peakRate: number | string | null }[] = [];
  try {
    list = r.activities ? JSON.parse(r.activities) : [];
  } catch {
    list = [];
  }
  const out = list.map((a) => ({
    sport: a.sport,
    offPeakRate: a.offPeakRate === null ? null : Number(a.offPeakRate),
    peakRate: a.peakRate === null ? null : Number(a.peakRate),
  }));
  return out.some((a) => a.sport === r.sport) ? out : [{ sport: r.sport, offPeakRate: null, peakRate: null }, ...out];
}

interface VenueRow {
  arrival?: string | null;
  id: number;
  name: string;
  area: string;
  address: string;
  phone: string;
  cancel_cutoff_hours: number;
  open_min: number;
  close_min: number;
  week_hours?: string | null;
  /** JSON, kept by the database from venue_hours_changes (migration 0252). */
  hours_changes?: string | null;
  time_zone?: string | null;
  staffed_from_min: number | null;
  staffed_to_min: number | null;
  partly_unstaffed?: "code" | "counter";
  emergency_phone: string | null;
  emergency_info: string | null;
  phone_whatsapp?: boolean | null;
  payment_note?: string | null;
  published_at: string | null;
  suspended_at: string | null;
  suspended_by: "payment" | "owner" | null;
  suspended_reason: string | null;
  suspension_kind?: "administrative" | "security" | null;
  closed_at?: string | null;
  closed_marked_at?: string | null;
  close_requested_at?: string | null;
  lat: number | null;
  lng: number | null;
  amenities: string[] | null;
  pin_source?: string | null;
  independent_location?: string | null;
  address_details?: string | null;
  google_place_id?: string | null;
  access?: "public" | "members" | "private";
}

function toVenue(r: VenueRow): Venue {
  // The hours in force today, and any set from a later date (ADR 0027).
  const hours = storedHours(r, todayISO(venueZoneOf(r)));
  return {
    id: r.id,
    name: r.name,
    area: r.area,
    address: r.address,
    phone: r.phone,
    cancelCutoffHours: r.cancel_cutoff_hours,
    openMin: hours.openMin,
    closeMin: hours.closeMin,
    openHour: hoursOf(hours.openMin),
    closeHour: hoursOf(hours.closeMin),
    weekHours: hours.weekHours,
    ...(hours.hoursChanges?.length ? { hoursChanges: hours.hoursChanges } : {}),
    timeZone: venueZoneOf(r),
    staffedFromMin: r.staffed_from_min,
    staffedToMin: r.staffed_to_min,
    partlyUnstaffed: r.partly_unstaffed ?? "code",
    emergencyPhone: r.emergency_phone,
    emergencyInfo: r.emergency_info,
    phoneWhatsapp: r.phone_whatsapp === true,
    paymentNote: r.payment_note ?? null,
    publishedAt: r.published_at,
    suspendedAt: r.suspended_at,
    suspendedBy: r.suspended_by,
    suspendedReason: r.suspended_reason,
    suspensionKind: r.suspension_kind ?? null,
    closedAt: r.closed_at ?? null,
    closedMarkedAt: r.closed_marked_at ?? null,
    closeRequestedAt: r.close_requested_at ?? null,
    lat: r.lat,
    lng: r.lng,
    amenities: cleanAmenities(r.amenities),
    arrival: storedVenueArrival(r.arrival),
    ...(readGooglePlaceId(r.google_place_id) ? { googlePlaceId: readGooglePlaceId(r.google_place_id) } : {}),
    ...(r.address_details ? { addressDetails: storedAddressDetails(r.address_details, r.address, r.area, region().country) } : {}),
    ...(r.independent_location ? { independentLocation: storedIndependentLocation(r.independent_location) } : {}),
    ...(r.lat != null && r.lng != null ? { pinSource: readVenuePinSource(r.pin_source) } : {}),
    access: r.access ?? "public",
  };
}

/** A venue's hours on a date (or its usual hours), in minutes and in hours, and its zone. */
export interface VenueHours {
  openMin: number;
  closeMin: number;
  openHour: number;
  closeHour: number;
  /** Shut that weekday every week. */
  closed: boolean;
  zone: string;
}

/** A venue's trading hours, falling back to the defaults if it has vanished. */
export async function venueHours(
  venueId: number,
  /** The hours on this date, where the weekday has its own (or the date its own, the whole venue's); the usual hours without one. */
  date?: string
): Promise<VenueHours> {
  const row = await getDb()
    .prepare("SELECT open_min, close_min, week_hours, hours_changes, time_zone, lat, lng FROM venues WHERE id = ?")
    .get(venueId) as HoursRow | undefined;
  return withHours(row, date, date ? (await readDateHours([venueId], date)).get(venueId) : undefined);
}

type HoursRow = {
  open_min: number;
  close_min: number;
  week_hours: string | null;
  hours_changes?: string | null;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
};

/** A venue row's hours as they stand today, with those set from later dates; the defaults if it has vanished. */
function datedHoursOf(row: (Omit<HoursRow, "week_hours" | "time_zone"> & { week_hours?: string | null; time_zone?: string | null }) | undefined) {
  return storedHours(
    { open_min: row?.open_min ?? DEFAULT_OPEN_HOUR * 60, close_min: row?.close_min ?? DEFAULT_CLOSE_HOUR * 60, week_hours: row?.week_hours, hours_changes: row?.hours_changes },
    todayISO(venueZoneOf(row ?? {}))
  );
}

function withHours(
  row: HoursRow | undefined,
  date?: string,
  /** Hours for single dates (lib/date-hours.ts), read for `date`. */
  dateHours?: DateHours[],
  /** A court's own hours for that date only come before the whole venue's. */
  courtId?: number
): VenueHours {
  const dated = { ...datedHoursOf(row), dateHours: dateHours ?? [] };
  // Without a date, the usual hours in force today.
  const special = date && courtId !== undefined ? specialOn(dated, date, courtId) : null;
  const on = special
    ? { openMin: special.openMin, closeMin: special.closeMin, closed: false }
    : date
      ? hoursOn(dated, date)
      : { openMin: dated.openMin, closeMin: dated.closeMin, closed: false };
  return {
    openMin: on.openMin,
    closeMin: on.closeMin,
    openHour: hoursOf(on.openMin),
    closeHour: hoursOf(on.closeMin),
    closed: on.closed,
    zone: venueZoneOf(row ?? {}),
  };
}

/** Class places held by live waiting-list offers (each offer every place its entry waits for), other than `except`. */
export async function classOfferHolds(classId: number, except?: number): Promise<number> {
  const r = (await getDb()
    .prepare(`SELECT COALESCE(SUM(places), 0) AS n FROM waitlist WHERE class_id = ? AND status = 'offered' AND ${offerEndsSql()} > datetime('now') AND id <> ?`)
    .get(classId, except ?? 0)) as { n: number | string };
  return Number(r.n);
}

/**
 * When a live offer ends, as SQL on the waiting list's own columns (UTC, "YYYY-MM-DD HH:MM:SS"): the minutes it was given
 * (`offer_minutes`, capped at the start of what it is for when it was made), the default for one made before they were kept.
 */
export function offerEndsSql(alias = ""): string {
  const col = alias ? `${alias}.` : "";
  return `datetime(${col}offered_at, CAST(COALESCE(${col}offer_minutes, ${WAITLIST_OFFER_MINUTES}) AS TEXT) || ' minutes')`;
}

/** The trading hours of the venue a court belongs to; on a date with hours of its own for this court, those. */
export async function courtVenueHours(
  courtId: number,
  /** The hours on this date, where the weekday has its own (or the date its own); the usual hours without one. */
  date?: string
): Promise<VenueHours> {
  const row = await getDb()
    .prepare(`
      SELECT v.id AS id, v.open_min AS open_min, v.close_min AS close_min, v.week_hours AS week_hours,
             v.hours_changes AS hours_changes, v.time_zone AS time_zone, v.lat AS lat, v.lng AS lng
      FROM courts c JOIN venues v ON v.id = c.venue_id WHERE c.id = ?
    `)
    .get(courtId) as (HoursRow & { id: number }) | undefined;
  return withHours(row, date, date && row ? (await readDateHours([row.id], date)).get(row.id) : undefined, courtId);
}

/** Does the venue this court belongs to refuse this phone number (lib/limits.ts `blockPhone`)? */
async function numberRefusedAt(courtId: number, phone: string): Promise<boolean> {
  const court = await getCourt(courtId);
  if (!court) return false;
  const { isBlocked } = await import("./limits");
  return isBlocked(court.venueId, phone);
}

/**
 * What the desk is told when somebody it is asked to check in (or hand kit to, or mark as arrived) is on a number the venue
 * refuses (ADR 0064): nothing admits a refused number, the desk included, because a person standing there is the very case
 * the venue refused them for. The manager lifts the refusal, with a reason, if that was a mistake. Null for any other booking.
 */
async function deskBlockedRefusal(booking: Pick<Booking, "courtId" | "phone">): Promise<Refusal | null> {
  if (!(await numberRefusedAt(booking.courtId, booking.phone))) return null;
  return refuse("SEC_CHECKIN_BLOCKED");
}

/** The time zone of the venue a court belongs to. */
export async function courtZone(courtId: number): Promise<string> {
  return (await courtVenueHours(courtId)).zone;
}

/** The closure covering a date, if the venue is shut that whole day. */
export async function getVenueClosure(venueId: number, date: string): Promise<VenueClosure | null> {
  const row = await getDb()
    .prepare("SELECT date, reason FROM venue_closures WHERE venue_id = ? AND date = ?")
    .get(venueId, date) as { date: string; reason: string | null } | undefined;
  if (row) return { date: row.date, reason: row.reason };
  // A weekday the venue never opens on, in the hours set for that date, is closed like any closed day; unless hours for that
  // date only open some of it (lib/date-hours.ts), when each court's own day says which (`courtDays`).
  if (!(await venueHours(venueId, date)).closed) return null;
  return (await anyDateHours(venueId, date)) ? null : { date, reason: null };
}

/** Every closure a venue has from `from` onwards, soonest first. */
export async function listVenueClosures(venueId: number, from?: string): Promise<VenueClosure[]> {
  const rows = await getDb()
    .prepare(`
      SELECT date, reason, safety FROM venue_closures
      WHERE venue_id = ? AND (?::text IS NULL OR date >= ?)
      ORDER BY date
    `)
    .all(venueId, from ?? null, from ?? null) as { date: string; reason: string | null; safety: boolean }[];
  return rows.map((r) => ({ date: r.date, reason: r.reason, ...(r.safety === true ? { safety: true } : {}) }));
}

/**
 * Refuse something, by name.
 *
 * The English sentence comes out of the same dictionary the Bahasa Malaysia one
 * does, so the two cannot drift apart and the store does not carry a second
 * copy of its own wording. `code` travels to the browser, which says it in
 * whichever language the reader is actually in.
 */
/** A sign-off or certification missing: naming the participant it is missing for, where it is not the customer's own. */
function signOffRefusal(need: "certification" | "any", sport: string, name: string | null): Refusal {
  if (name) return refuse(need === "certification" ? "CERTIFICATION_NEEDED_FOR" : "SIGN_OFF_NEEDED_FOR", { sport, name });
  return refuse(need === "certification" ? "CERTIFICATION_NEEDED" : "SIGN_OFF_NEEDED", { sport });
}

function refuse(code: ErrorCode, vars?: Record<string, string | number>): Refusal {
  const refusal: Refusal = { ok: false, error: errorText(ENGLISH, code, vars), code };
  // Left off entirely when there are none, so the shape on the wire stays the
  // shape it was for every refusal that quotes nothing.
  if (vars) refusal.vars = vars;
  return refusal;
}

/**
 * A change that ran out of tries against others (lib/db.ts, BusyError) is
 * refused as busy, safe to ask again, rather than thrown: nothing was kept.
 */
function busyAware<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R | Refusal> {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (err) {
      if (isBusy(err)) return refuse("BUSY");
      throw err;
    }
  };
}
export const cancelBooking = busyAware(cancelBookingOnce);
export const adminCancelBooking = busyAware(adminCancelBookingOnce);
export const rescheduleBooking = busyAware(rescheduleBookingOnce);
export const moveBooking = busyAware(moveBookingOnce);
export const addGames = busyAware(addGamesOnce);
export const extendBooking = busyAware(extendBookingOnce);
export const enrolInClass = busyAware(enrolInClassOnce);
/** Several people in a class at once, all or none (lib/participant-bookings.ts). */
export const enrolPeople = busyAware(enrolPeopleOnce);
export const claimWaitlistOffer = busyAware(claimWaitlistOfferOnce);

/** The store speaks English; the page translates. */
const ENGLISH = translator("en");

export type ClosureResult = { ok: true; closure: VenueClosure } | Refusal;

/** Why a day cannot be shut, before anything is done for it: a day gone by would only hide what was booked and played. */
export async function closureRefusal(venueId: number, date: string): Promise<Refusal | null> {
  if (!isValidDateString(date)) return { ok: false, error: "Invalid date." };
  if (!(await getDb().prepare("SELECT id FROM venues WHERE id = ?").get(venueId))) return refuse("VENUE_NOT_FOUND");
  return date < todayISO((await venueHours(venueId)).zone) ? refuse("CLOSURE_PAST") : null;
}

/**
 * Shut a venue for a whole day. The closure is the decision, written first: from the moment it is committed nothing is
 * offered, claimed or booked on that day (every booking path asks for the closure inside its own transaction, and this
 * one reads what is booked in the same transaction, so a booking made at the same moment and this closure cannot both
 * miss each other: the transactions are serializable). What is booked stays for the caller to cancel, refund and tell
 * (routes/admin/venues/[id]/closures), which is why `refuseIfBooked` exists for a caller that was not asked to.
 * Live waiting-list offers on the day are let go, and a waiting entry is left waiting, for a day that is opened again.
 */
export async function closeVenueDay(
  venueId: number,
  date: string,
  reason?: string,
  opts: { safety?: boolean; refuseIfBooked?: boolean } = {}
): Promise<ClosureResult> {
  return withTransaction(async () => {
    if (!isValidDateString(date)) return { ok: false, error: "Invalid date." };
    const db = getDb();
    const venue = await db.prepare("SELECT id FROM venues WHERE id = ?").get(venueId);
    if (!venue) return refuse("VENUE_NOT_FOUND");
    // A day gone by cannot be shut; it would only hide what was booked and played.
    if (date < todayISO((await venueHours(venueId)).zone)) return refuse("CLOSURE_PAST");
    // What is booked, read in this transaction: against a booking made at the same moment, one of the two is made to run again.
    // What has been played is history and does not count.
    const zone = (await venueHours(venueId)).zone;
    const held = (await db
      .prepare(
        `SELECT b.end_min FROM bookings b JOIN courts c ON c.id = b.court_id WHERE c.venue_id = ? AND b.date = ? AND b.status = 'confirmed'
         UNION ALL
         SELECT cl.end_min FROM classes cl JOIN courts c ON c.id = cl.court_id WHERE c.venue_id = ? AND cl.date = ? AND cl.status = 'scheduled'`
      )
      .all(venueId, date, venueId, date)) as { end_min: number }[];
    const standing = held.filter((r) => minutesUntil(date, r.end_min, zone) > 0).length;
    if (opts.refuseIfBooked && standing > 0) return { ok: false, error: "That day has bookings or classes in it now. Look at it again." };
    const trimmed = reason?.trim();
    await db.prepare(
      `INSERT INTO venue_closures (venue_id, date, reason, safety) VALUES (?, ?, ?, ?)
       ON CONFLICT (venue_id, date) DO UPDATE SET reason = excluded.reason, safety = excluded.safety`
    ).run(venueId, date, trimmed && trimmed.length > 0 ? trimmed : null, opts.safety === true);
    // A place offered to somebody for that day is no longer anybody's.
    await withdrawOffers({ venueId }, date, date);
    return { ok: true, closure: { date, reason: trimmed && trimmed.length > 0 ? trimmed : null } };
  });
}

/**
 * Let go the live waiting-list offers for court time the venue is taking away (a closed day, a rain-out, a court out of
 * service): the offer's hold on the court is released and the entry goes back to waiting, so it is not burned and is
 * offered again if the time is ever open. Nobody can claim it meanwhile (the offer is no longer live). `span`, on a
 * single date, narrows it to the time taken. Returns how many were let go. Run it in the transaction that closes the time.
 */
export async function withdrawOffers(
  scope: { venueId?: number; courtIds?: number[] },
  from: string,
  to: string,
  span?: Span
): Promise<number> {
  const db = getDb();
  const where: string[] = ["w.status = 'offered'", "w.date >= ?", "w.date <= ?", "w.court_id IS NOT NULL"];
  const params: (string | number)[] = [from, to];
  if (scope.venueId !== undefined) {
    where.push("c.venue_id = ?");
    params.push(scope.venueId);
  }
  if (scope.courtIds) {
    if (scope.courtIds.length === 0) return 0;
    where.push(`w.court_id IN (${scope.courtIds.map(() => "?").join(",")})`);
    params.push(...scope.courtIds);
  }
  if (span) {
    where.push("w.start_min < ? AND w.end_min > ?");
    params.push(span.end, span.start);
  }
  const rows = (await db
    .prepare(`SELECT w.id FROM waitlist w JOIN courts c ON c.id = w.court_id WHERE ${where.join(" AND ")} ORDER BY w.id`)
    .all(...params)) as { id: number }[];
  let letGo = 0;
  for (const row of rows) {
    const done = await db
      .prepare("UPDATE waitlist SET status = 'waiting', offered_at = NULL, offer_token = NULL WHERE id = ? AND status = 'offered'")
      .run(row.id);
    if (done.changes !== 1) continue;
    await release({ kind: "offer", waitlistId: row.id });
    letGo++;
  }
  return letGo;
}

/** Re-open a closed day. */
export async function reopenVenueDay(venueId: number, date: string): Promise<{ ok: boolean }> {
  const info = await getDb()
    .prepare("DELETE FROM venue_closures WHERE venue_id = ? AND date = ?")
    .run(venueId, date);
  return { ok: info.changes > 0 };
}

interface BookingRow {
  id: number;
  code: string;
  court_id: number;
  date: string;
  start_min: number;
  end_min: number;
  starts_at?: Date | string | null;
  ends_at?: Date | string | null;
  fee_amount?: number | string;
  policy_override?: boolean;
  test?: boolean;
  name: string;
  phone: string;
  email: string | null;
  total_price: number;
  status: "confirmed" | "cancelled";
  created_at: string;
  series_code: string | null;
  payment_status: "unpaid" | "paid";
  paid_at: string | null;
  paid_via?: string | null;
  no_show: number;
  check_in_token: string | null;
  class_id: number | null;
  shares_paid?: number | string;
  deposit_paid?: number | string;
  counter_part?: number | string;
  counter_part_via?: string | null;
  counter_part_at?: string | null;
  group_code?: string | null;
  players?: number;
  concession_name?: string | null;
  concession_preset?: string | null;
  concession_off?: number | string;
  concession_check?: "due" | "seen" | "refused" | null;
  coach_id?: number | null;
  coach_fee?: number | string;
  account_id?: number | null;
  user_id: number | null;
  made_on?: SignOffChannel;
  checked_in_at?: string | null;
  checked_out_at?: string | null;
  check_in_source?: string | null;
  check_in_confirmed_at?: string | null;
  hold_until?: string | null;
  recruitment_resale_deadline?: string | null;
  locale?: string | null;
  released_unpaid?: number;
  tax_rate?: number | string | null;
  participant_id?: number | null;
  participant_name?: string | null;
  games?: number | null;
  lane_on_arrival?: boolean;
  sport: Sport;
}

/** Quantity prices as stored; anything unreadable counts as none. */
function readStoredBands(raw: string | null | undefined): Court["quantityPrices"] {
  if (!raw) return null;
  try {
    const read = readQuantityPrices(JSON.parse(raw));
    return read.ok ? read.value : null;
  } catch {
    return null;
  }
}

function toCourt(r: CourtRow): Court {
  // At the rates in force today; those set from later dates come with it (ADR 0027).
  return courtOn(toCourtAsStored(r), todayISO());
}

function toCourtAsStored(r: CourtRow): Court {
  return {
    ...courtChangesOf(r.dated_changes),
    id: r.id,
    venueId: r.venue_id,
    name: r.name,
    sport: r.sport,
    offPeakRate: r.off_peak_rate,
    peakRate: r.peak_rate,
    memberOffPeakRate: r.member_off_peak_rate,
    memberPeakRate: r.member_peak_rate,
    capacity: r.capacity,
    deposit: r.deposit,
    unmanned: r.unmanned === 1,
    setting: r.setting ?? null,
    aircon: r.aircon === 1,
    floodlit: r.floodlit === 1,
    surface: r.surface ?? null,
    perPlayer: r.per_player === 1,
    maxPlayers: r.max_players ?? null,
    flatRate: r.flat_rate === true || r.flat_rate === 1,
    classesOnly: r.classes_only === true || r.classes_only === 1,
    quantityPrices: readStoredBands(r.quantity_prices),
    activities: courtActivitiesOf(r),
    noun: r.noun ?? null,
    heading: r.heading ?? null,
    ...courtPricingOf(r),
    ...(r.retired_at ? { retiredAt: r.retired_at } : {}),
  };
}

/** A court's own peak windows and lights fee, as its row keeps them (migration 0382). */
function courtPricingOf(r: CourtRow): Pick<Court, "ownPeak" | "lights"> {
  const pair = (from: number | null | undefined, until: number | null | undefined) =>
    from === null || from === undefined || until === null || until === undefined ? null : { from: Number(from), until: Number(until) };
  const weekday = pair(r.peak_weekday_from_min, r.peak_weekday_until_min);
  const weekend = pair(r.peak_weekend_from_min, r.peak_weekend_until_min);
  return {
    ownPeak: weekday || weekend ? { weekday, weekend } : null,
    lights:
      r.lights_fee !== null && r.lights_fee !== undefined && r.lights_from_min !== null && r.lights_from_min !== undefined
        ? { perHour: Number(r.lights_fee), fromMin: Number(r.lights_from_min) }
        : null,
  };
}

/** SQL: court `alias` is on sale, not retired (migration 0614, lib/court-retirement.ts). */
export function onSaleSql(alias = "c"): string {
  return `${alias}.retired_at IS NULL`;
}

/** SQL: court `alias` can be booked for the activity bound to the `?`: it offers it and is on sale. */
function offersSql(alias = "c"): string {
  return `${onSaleSql(alias)} AND EXISTS (SELECT 1 FROM court_activities ca WHERE ca.court_id = ${alias}.id AND ca.sport = ?)`;
}

/** The court a booking is on, as offered for what was booked. */
export async function bookedCourt(booking: Pick<Booking, "courtId" | "sport">): Promise<Court | null> {
  const court = await getCourt(booking.courtId);
  return court ? courtFor(court, booking.sport) : null;
}

function toBooking(r: BookingRow): Booking {
  return {
    id: r.id,
    code: r.code,
    courtId: r.court_id,
    sport: r.sport,
    date: r.date,
    startMin: r.start_min,
    endMin: r.end_min,
    startHour: hoursOf(r.start_min),
    endHour: hoursOf(r.end_min),
    ...(r.starts_at ? { startsAt: new Date(r.starts_at).toISOString() } : {}),
    ...(r.ends_at ? { endsAt: new Date(r.ends_at).toISOString() } : {}),
    feeAmount: Number(r.fee_amount ?? 0),
    policyOverride: r.policy_override === true,
    ...(r.test === true ? { test: true as const } : {}),
    name: r.name,
    phone: r.phone,
    email: r.email,
    participantId: r.participant_id ?? null,
    participantName: r.participant_name ?? null,
    totalPrice: r.total_price,
    status: r.status,
    createdAt: r.created_at,
    seriesCode: r.series_code,
    paymentStatus: r.payment_status,
    paidAt: r.paid_at,
    paidOnline: r.paid_via === "online",
    paidVia: (r.paid_via as PaidVia | null | undefined) ?? null,
    holdUntil: r.hold_until ?? null,
    releasedUnpaid: r.released_unpaid === 1,
    noShow: r.no_show === 1,
    checkedInAt: r.checked_in_at ?? null,
    checkedOutAt: r.checked_out_at ?? null,
    ...(r.check_in_source && r.check_in_source !== "desk"
      ? { checkInSource: r.check_in_source as "self" | "door" | "device", checkInConfirmed: r.check_in_confirmed_at != null }
      : {}),
    checkInToken: r.check_in_token,
    classId: r.class_id,
    sharesPaid: Number(r.shares_paid ?? 0),
    depositPaid: Number(r.deposit_paid ?? 0),
    counterPart: Number(r.counter_part ?? 0),
    counterPartVia: (r.counter_part_via ?? null) as PaidVia | null,
    counterPartAt: r.counter_part_at ?? null,
    groupCode: r.group_code ?? null,
    players: r.players ?? 1,
    concessionName: r.concession_name ?? null,
    concessionPreset: r.concession_preset ?? null,
    concessionOff: Number(r.concession_off ?? 0),
    concessionCheck: r.concession_check ?? null,
    coachId: r.coach_id ?? null,
    coachFee: Number(r.coach_fee ?? 0),
    accountId: r.account_id ?? null,
    taxRate: r.tax_rate === null || r.tax_rate === undefined ? null : Number(r.tax_rate),
    ...(r.games ? { games: r.games } : {}),
    ...(r.lane_on_arrival === true ? { laneOnArrival: true } : {}),
  };
}

export async function listVenues(): Promise<(Venue & { courts: Court[] })[]> {
  const db = getDb();
  const venues = (await db.prepare("SELECT * FROM venues ORDER BY id").all() as VenueRow[]).map(toVenue);
  // Courts on sale: a retired court is read by its id alone (getCourt), for its history (lib/court-retirement.ts).
  const courts = (await db.prepare("SELECT * FROM courts WHERE retired_at IS NULL ORDER BY id").all() as CourtRow[]).map(toCourt);
  return venues.map((v) => ({ ...v, courts: courts.filter((c) => c.venueId === v.id) }));
}

/** These venues and their courts, in id order: a business's branches. */
export async function listVenuesByIds(ids: number[]): Promise<(Venue & { courts: Court[] })[]> {
  if (ids.length === 0) return [];
  const db = getDb();
  const list = ids.map(() => "?").join(",");
  const venues = ((await db.prepare(`SELECT * FROM venues WHERE id IN (${list}) ORDER BY id`).all(...ids)) as VenueRow[]).map(
    toVenue
  );
  const courts = (
    (await db.prepare(`SELECT * FROM courts WHERE venue_id IN (${list}) AND retired_at IS NULL ORDER BY id`).all(...ids)) as CourtRow[]
  ).map(toCourt);
  return venues.map((v) => ({ ...v, courts: courts.filter((c) => c.venueId === v.id) }));
}

/** The courts of these venues, at the rates in force today, in id order: one read for a page of cards (B148). */
export async function courtsOfVenues(ids: number[]): Promise<Court[]> {
  if (ids.length === 0) return [];
  return ((await getDb().prepare("SELECT * FROM courts WHERE venue_id = ANY(?::int[]) AND retired_at IS NULL ORDER BY id").all(ids)) as CourtRow[]).map(toCourt);
}

/** A venue's arrival record with each pin's submission origin, which `getVenue` leaves out (lib/venue-arrival.ts). */
export async function venueArrivalWithOrigins(id: number): Promise<VenueArrival | null> {
  const row = await getDb().prepare("SELECT arrival FROM venues WHERE id = ?").get(id) as { arrival: string | null } | undefined;
  return storedVenueArrival(row?.arrival, { withOrigins: true });
}

export async function getVenue(id: number): Promise<(Venue & { courts: Court[] }) | null> {
  const db = getDb();
  const row = await db.prepare("SELECT * FROM venues WHERE id = ?").get(id) as VenueRow | undefined;
  if (!row) return null;
  const venue = toVenue(row);
  // Its courts on sale; a retired one is read by its id (getCourt) and listed for staff by lib/court-retirement.ts.
  const courts = (
    await db.prepare("SELECT * FROM courts WHERE venue_id = ? AND retired_at IS NULL ORDER BY id").all(id) as CourtRow[]
  ).map(toCourt);
  return { ...venue, courts };
}

export async function getCourt(id: number): Promise<Court | null> {
  const db = getDb();
  const row = await db.prepare("SELECT * FROM courts WHERE id = ?").get(id) as CourtRow | undefined;
  return row ? toCourt(row) : null;
}

/** Errors that mean "that court went", rather than something structural. */
const TAKEN_ERROR = /just booked|filling up very quickly|filled up|already taken/i;

/**
 * A booking's time as a request gives it: exact minutes of the day (`start`
 * and `end`, or `start` and `minutes`), or, as the public API and older
 * screens do, `hours`: the starts of the booking board's columns, end to end
 * ([9, 10] is 9:00–11:00 on a board of hours, [9.5, 10, 10.5] 9:30–11:00 on
 * one of half hours).
 */
export interface WhenInput {
  start?: number;
  end?: number;
  minutes?: number;
  hours?: number[];
  /**
   * On a resource sold by the game (lib/booking-rules.ts `soldByGame`): how
   * many games, from `start` (or the first of `hours`). The length is the
   * venue's estimate for them and the players (`gameHold`); an end or length
   * given with it is not read.
   */
  games?: number;
}

/**
 * The span a request asks for on a court with this policy: by the game, the
 * games for `players` from its start; otherwise the time it gives.
 */
export function spanFor(when: WhenInput, policy: BookingPolicy, players = 1): { ok: true; span: Span } | Refusal {
  if (when.games !== undefined) {
    if (!soldByGame(policy)) return refuse("GAMES_NOT_HERE");
    if (!Number.isInteger(when.games) || when.games < 1 || when.games > policy.maxGames) return refuse("GAMES_RANGE", { max: policy.maxGames });
    const from = when.start ?? (when.hours && when.hours.length > 0 ? minutesOf(Math.min(...when.hours)) : undefined);
    if (from === undefined || !isMinute(from)) return refuse("NO_HOURS");
    return { ok: true, span: { start: from, end: from + gameHold(policy, when.games, players) } };
  }
  if (when.start !== undefined) {
    const end = when.end ?? (when.minutes !== undefined ? when.start + when.minutes : undefined);
    if (!isMinute(when.start) || !isMinute(end) || end <= when.start) return refuse("NO_HOURS");
    return { ok: true, span: { start: when.start, end } };
  }
  const starts = [...new Set((when.hours ?? []).filter((h) => typeof h === "number" && Number.isFinite(h)).map(minutesOf))].sort((a, b) => a - b);
  if (starts.length === 0 || !starts.every(isMinute)) return refuse("NO_HOURS");
  const column = gridMinutes(policy);
  if (!starts.every((m, i) => i === 0 || m - starts[i - 1] === column)) return refuse("HOURS_NOT_CONSECUTIVE");
  return { ok: true, span: { start: starts[0], end: starts[starts.length - 1] + column } };
}

/** A court's booking policy, as everything in it resolves (lib/booking-policy.ts). */
export async function policyForCourt(courtId: number): Promise<BookingPolicy | null> {
  const court = await getCourt(courtId);
  return court ? policyFor(court) : null;
}

/** What a customer may pick on a sport's courts at a venue, by default (a court may have its own). */
export async function policyForSport(venueId: number, sport: Sport): Promise<CourtAvailability["policy"]> {
  return publicPolicy(await sportPolicyAt(venueId, sport));
}

/**
 * The span a request asks for, on a named court or on any court of a sport
 * at a venue: the older `hours` form is read on that policy's grid. Says
 * nothing of whether it may be booked.
 */
export async function requestedSpan(
  where: { courtId: number } | { venueId: number; sport: Sport },
  when: WhenInput,
  /** Players, where the length is by the game. */
  players = 1
): Promise<{ ok: true; span: Span } | Refusal> {
  if ("courtId" in where) {
    const court = await getCourt(where.courtId);
    if (!court) return refuse("COURT_NOT_FOUND");
    return spanFor(when, await policyFor(court), players);
  }
  return spanFor(when, await sportPolicyAt(where.venueId, where.sport), players);
}

/** A court's rules and hours on a date: everything a booking of it is checked against, short of what holds it. */
export interface CourtDay {
  court: Court;
  policy: BookingPolicy;
  /** Its hours that day: the court's own (policy), else the venue's. */
  openMin: number;
  closeMin: number;
  /** Shut all day: a closure, or a weekday it never opens. */
  closed: boolean;
  zone: string;
  /** The business day these are the hours of. */
  date: string;
  /**
   * The resource's launch and tide window that day, where it has a rule (lib/launch-windows.ts, ADR 0037): the hours
   * narrowed to the windows it leaves. null: nothing narrows the opening hours.
   */
  launch: LaunchDay | null;
  /**
   * Where a session of its activity here has too few qualified people rostered (lib/rosters.ts): no start may overlap
   * it. Absent where no supervision is asked of it. The booking asks again, in its own transaction (`supervisionRefusal`).
   */
  unsupervised?: Span[];
}

async function courtDays(courts: Court[], date: string): Promise<Map<number, CourtDay>> {
  const out = new Map<number, CourtDay>();
  if (courts.length === 0) return out;
  const venueIds = [...new Set(courts.map((c) => c.venueId))];
  const db = getDb();
  const rows = (await db
    .prepare(`SELECT id, open_min, close_min, week_hours, hours_changes, time_zone, lat, lng FROM venues WHERE id IN (${venueIds.map(() => "?").join(",")})`)
    .all(...venueIds)) as (HoursRow & { id: number })[];
  const shut = (await db
    .prepare(`SELECT venue_id FROM venue_closures WHERE date = ? AND venue_id IN (${venueIds.map(() => "?").join(",")})`)
    .all(date, ...venueIds)) as { venue_id: number }[];
  // The courts' own hours as set for this date (ADR 0027).
  const policies = await policiesFor(courts, date);
  // Hours for this date only, the whole venue's or a court's (lib/date-hours.ts).
  const special = await readDateHours(venueIds, date);
  const supervisedHours = new Map<number, { span: Span; zone: string }>();
  for (const court of courts) {
    const v = rows.find((r) => r.id === court.venueId);
    // The venue's hours as set for this date, whatever is in force today (ADR 0027).
    const venue = { ...datedHoursOf(v), dateHours: special.get(court.venueId) ?? [] };
    const policy = policies.get(court.id)!;
    const h = courtHoursOn(policy, venue, date, court.id);
    const closed = h.closed || shut.some((c) => c.venue_id === court.venueId);
    const zone = venueZoneOf(v ?? {});
    out.set(court.id, {
      // At the rates set for this date (ADR 0027).
      court: courtOn(court, date),
      policy,
      openMin: h.openMin,
      closeMin: h.closeMin,
      closed,
      zone,
      date,
      launch: null,
    });
    if (!closed) supervisedHours.set(court.id, { span: { start: h.openMin, end: h.closeMin }, zone });
  }
  // A launch or tide window narrows the hours further, for the resources that have one (ADR 0037).
  const launches = await launchDaysFor(
    date,
    [...out.values()].map((d) => ({
      courtId: d.court.id,
      venueId: d.court.venueId,
      sport: d.court.sport,
      zone: d.zone,
      open: { start: d.openMin, end: d.closeMin },
      closed: d.closed,
    }))
  );
  for (const [courtId, launch] of launches) out.get(courtId)!.launch = launch;
  // Where nobody qualified is rostered for an activity that asks for somebody (lib/rosters.ts).
  const unsupervised = await unsupervisedOn(courts.map((c) => ({ id: c.id, venueId: c.venueId, sport: c.sport })), date, supervisedHours);
  for (const [id, spans] of unsupervised) out.get(id)!.unsupervised = spans;
  return out;
}

/**
 * Each court's hours at a venue on a date, as every booking path reads them (`courtDays`: the court's own, the venue's,
 * the closed weekdays, a closure), with `dateHours` standing in for the hours for single dates stored: what a change to
 * those would make of the day (lib/date-hours.ts). Launch windows are not applied: they narrow whatever the hours are.
 */
export async function venueCourtHours(
  venueId: number,
  date: string,
  dateHours?: DateHours[]
): Promise<{ court: Court; openMin: number; closeMin: number; closed: boolean }[]> {
  const db = getDb();
  const courts = await courtsOfVenues([venueId]);
  if (courts.length === 0) return [];
  const row = (await db
    .prepare("SELECT id, open_min, close_min, week_hours, hours_changes, time_zone, lat, lng FROM venues WHERE id = ?")
    .get(venueId)) as HoursRow | undefined;
  const venue = { ...datedHoursOf(row), dateHours: dateHours ?? (await readDateHours([venueId], date)).get(venueId) ?? [] };
  const shut = !!(await db.prepare("SELECT 1 FROM venue_closures WHERE venue_id = ? AND date = ?").get(venueId, date));
  const policies = await policiesFor(courts, date);
  return courts.map((court) => {
    const h = courtHoursOn(policies.get(court.id)!, venue, date, court.id);
    return { court, openMin: h.openMin, closeMin: h.closeMin, closed: h.closed || shut };
  });
}

export async function courtDay(court: Court, date: string): Promise<CourtDay> {
  return (await courtDays([court], date)).get(court.id)!;
}

/** The days of several courts, by id, for modules that hold court ids (lib/coaching.ts). */
export async function courtDaysFor(courtIds: number[], date: string): Promise<Map<number, CourtDay>> {
  const courts = (await Promise.all(courtIds.map((id) => getCourt(id)))).filter((c): c is Court => c !== null);
  return courtDays(courts, date);
}

/** Minutes from now until minute `minute` of `date` where the venue is (negative once begun). */
function minutesUntil(date: string, minute: number, zone: string): number {
  return (instantOf(date, minute, zone).getTime() - Date.now()) / 60_000;
}

/** Why a court cannot take a booking of `span`: what is in the way, said as the customer is told. */
function whyTaken(
  occupants: Occupant[],
  court: Court,
  span: Span,
  buffers: Buffers,
  ignore?: (o: Occupant) => boolean,
  /** Places the booking takes on a shared facility (several kayaks, several people on a floor); a court held whole takes itself. */
  places = 1
): { why: "class"; name: string; classId: number } | { why: "blocked" | "full" } | null {
  if (fits(occupants, court.capacity, span, buffers, ignore, places)) return null;
  // What overlaps it, or (on a court of one place) is closer than the separation allows.
  const inWay = inTheWayOf(occupants, court.capacity, span, buffers, ignore);
  const session = inWay.find((o) => o.kind === "class");
  if (session) return { why: "class", name: "", classId: session.classId! };
  const blocks = inWay.filter((o) => o.kind === "block" || o.kind === "outage");
  const booked = inWay.filter((o) => o.kind !== "block" && o.kind !== "outage");
  const roomLeft = court.capacity > 1 ? peakPlaces(booked, occupiedFor(court.capacity, span, buffers)) < court.capacity : booked.length === 0;
  return { why: blocks.length > 0 && roomLeft ? "blocked" : "full" };
}

/**
 * Courts at a venue that could take this whole booking, cheapest first.
 * Price is peak-aware, so the order can differ between a morning and an
 * evening booking on the same courts. Each court's own policy decides whether
 * it may be booked for that time at all.
 */
export async function courtsForAnyBooking(input: { venueId: number; sport: Sport; date: string; players?: number } & WhenInput): Promise<Court[]> {
  const { venueId, sport, date } = input;
  const db = getDb();
  const courts = (
    await db
      .prepare(`SELECT c.* FROM courts c WHERE c.venue_id = ? AND ${offersSql()} AND NOT c.classes_only ORDER BY c.id`)
      .all(venueId, sport) as CourtRow[]
  ).map((r) => courtFor(toCourt(r), sport));
  if (courts.length === 0) return [];
  const days = await courtDays(courts, date);
  const zone = days.get(courts[0].id)!.zone;
  const held = await occupantsOn(courts, date, zone);
  const rules = await peakRules(venueId);
  const priced: { court: Court; price: number }[] = [];
  for (const court of courts) {
    const day = days.get(court.id)!;
    const players = Math.min(Math.max(1, input.players ?? 1), placesPerBooking(court));
    const asked = spanFor(input, day.policy, players);
    if (!asked.ok || day.closed) continue;
    // Sold by the game, a booking asks for games; by time, it does not (createBookingSeries says why to the customer).
    if (soldByGame(day.policy) !== (input.games !== undefined)) continue;
    const span = asked.span;
    if (policyBreaches(day.policy, span, day, minutesUntil(date, span.start, zone)).length > 0) continue;
    if (minutesUntil(date, span.start, zone) <= 0) continue;
    if (day.unsupervised?.some((g) => overlaps(g, span))) continue;
    if (!fits(held.get(court.id)!, court.capacity, span, policyBuffers(day.policy))) continue;
    priced.push({ court, price: priceBooking({ court, date, span, rules, pricing: day.policy.pricing, at: Date.now(), players, games: input.games ?? null }).total });
  }
  return priced.sort((a, b) => a.price - b.price || a.court.id - b.court.id).map((p) => p.court);
}

/**
 * Book without naming a court: take the cheapest one free for the whole slot.
 *
 * The candidate list is re-read rather than trusted from the client, and if
 * the cheapest is taken in the moment between choosing and inserting, the next
 * one is tried. That is the point of not naming a court — the customer said
 * they do not mind, so a race should cost them a different court, not the
 * booking.
 */
export async function createBookingOnAnyCourt(input: {
  venueId: number;
  sport: Sport;
  date: string;
  weeks?: number;
  skipConflicts?: boolean;
  name: string;
  phone: string;
  email?: string;
  userId?: number;
  players?: number;
  staff?: StaffOverride;
  by?: SignOffChannel;
  /** Who takes part, for somebody the signed-in adult manages (createBookingSeries). */
  participant?: { id: number; name: string };
  /** Who takes part, where that is not (only) the customer (createBookingSeries). */
  participants?: { id: number; name: string }[];
  customerTakesPart?: boolean;
  addedBy?: { userId?: number | null; adminId?: number | null };
  /** A manager's override of the venue's policies (createBookingSeries). */
  policyOverride?: PolicyOverrideRecord;
  /** A manager's override of an advisory launch or tide window (createBookingSeries; lib/window-overrides.ts). */
  windowOverride?: WindowOverrideRecord;
  /** Whose guest (createBookingSeries). */
  guestOf?: number;
  /** Where it came from (createBookingSeries). */
  source?: BookingSource;
} & WhenInput): Promise<CreateSeriesResult> {
  const { venueId, sport, date, ...rest } = input;

  const venue = await getDb().prepare("SELECT id FROM venues WHERE id = ?").get(venueId);
  if (!venue) return refuse("VENUE_NOT_FOUND");
  if (!(await isActivity(sport))) return refuse("UNKNOWN_SPORT");

  const candidates = await courtsForAnyBooking(input);
  if (candidates.length === 0) {
    // Fall through to the single-court path on any court of that sport, so the
    // customer gets the real reason (closed day, outside hours, past slot)
    // rather than a flat "nothing free".
    const anyCourt = (
      await getDb()
        .prepare(`SELECT c.* FROM courts c WHERE c.venue_id = ? AND ${offersSql()} AND NOT c.classes_only ORDER BY c.id LIMIT 1`)
        .all(venueId, sport) as CourtRow[]
    ).map(toCourt)[0];
    if (!anyCourt)
      return refuse("NO_SPORT_AT_VENUE", { sport: activityName(sport) });
    const probe = await createBookingSeries({ ...rest, courtId: anyCourt.id, sport, date, weeks: input.weeks ?? 1 });
    if (probe.ok) return probe; // it came free between the two reads
    // A "someone took it" error from the probe is about that one court, and
    // the customer never chose it. Say what is actually true of all of them.
    if (TAKEN_ERROR.test(probe.error))
      return refuse("NO_COURT_FREE");
    return probe;
  }

  let lastError = "No court is free for that whole time. Please pick another time.";
  for (const court of candidates) {
    const result = await createBookingSeries({
      ...rest,
      courtId: court.id,
      date,
      weeks: input.weeks ?? 1,
    });
    if (result.ok) return result;
    lastError = result.error;
    // Anything that is not "someone took it" applies to every court equally,
    // so there is no point walking the rest of the list; bar a court's own
    // rules, which the next court may not share.
    const code = (result as { code?: string }).code;
    if (!TAKEN_ERROR.test(result.error) && code !== "POLICY") return result;
  }
  return { ok: false, error: lastError };
}

/**
 * Several courts at the same time, as one: a company night, a club session.
 * Each court is its own booking and code, made as any booking is, and they
 * share a group code so they are confirmed, held and paid together. All or
 * nothing: a court that cannot be had takes the others back with it, saying
 * which one. One date (a weekly booking is one court's).
 */
export async function createGroupBooking(input: {
  courtIds: number[];
  date: string;
  name: string;
  phone: string;
  email?: string;
  userId?: number;
  players?: number;
  /**
   * How many places on each shared resource, where they differ: kinds of kit
   * in one booking (two single kayaks and a double, each kind a fleet of its
   * own). A resource not named takes `players`.
   */
  placesByCourt?: Record<number, number>;
  /** The activity on every court; each court's main one if not said. */
  sport?: Sport;
  staff?: StaffOverride;
  by?: SignOffChannel;
  /**
   * Who takes part on which court, where people are named (lib/participant-bookings.ts):
   * each court's own participants, and whether the customer takes a place
   * there. A court not named here is taken by the customer's party, as a
   * count of places with nobody assigned. Somebody is on one court of a
   * group at most: they are all at the same time.
   */
  assign?: Record<number, { participants: { id: number; name: string }[]; customerTakesPart: boolean }>;
  addedBy?: { userId?: number | null; adminId?: number | null };
  /** A manager's override of the venue's policies, kept with each court's booking (createBookingSeries). */
  policyOverride?: PolicyOverrideRecord;
  /** A manager's override of an advisory launch or tide window, kept with each court's booking (createBookingSeries). */
  windowOverride?: WindowOverrideRecord;
  /** Whose guest, on each court's booking (createBookingSeries). */
  guestOf?: number;
  /** Where it came from, on each court's booking (createBookingSeries). */
  source?: BookingSource;
} & WhenInput): Promise<CreateSeriesResult> {
  const courtIds = [...new Set(input.courtIds)];
  if (courtIds.length < 2 || courtIds.length > MAX_GROUP_COURTS) return refuse("GROUP_COURTS", { max: MAX_GROUP_COURTS });
  const { assign, ...shared } = input;
  if (assign) {
    const everyone = Object.entries(assign).flatMap(([courtId, a]) => (courtIds.includes(Number(courtId)) ? a.participants.map((p) => p.id) : [NaN]));
    if (everyone.some((id) => Number.isNaN(id)) || new Set(everyone).size !== everyone.length) return refuse("PLAYERS_RANGE", { max: everyone.length });
    // The customer is one person too: at one court of the group at most.
    if (Object.values(assign).filter((a) => a.customerTakesPart).length > 1) return refuse("PLAYERS_RANGE", { max: 1 });
  }
  // In one order, so two groups sharing courts queue rather than deadlock.
  const courts = await Promise.all(courtIds.sort((a, b) => a - b).map((id) => getCourt(id)));
  if (courts.some((c) => !c)) return refuse("COURT_NOT_FOUND");
  if (new Set(courts.map((c) => c!.venueId)).size > 1) return refuse("GROUP_ONE_VENUE");

  // One transaction: a court that cannot be had, or anything going wrong
  // part-way, leaves none of them booked.
  class Refused extends Error {
    constructor(readonly result: CreateSeriesResult) {
      super("GROUP_REFUSED");
    }
  }
  try {
    return await withTransaction(async () => {
      // Everything the group will hold, locked at once before any of it is claimed.
      await lockCourts(courts.map((c) => c!));
      const made: Booking[] = [];
      for (const court of courts) {
        const people = assign?.[court!.id];
        // Where people are named on a court, it takes a place each unless the places are said.
        const players = input.placesByCourt?.[court!.id] ?? (people && people.participants.length > 0 ? undefined : input.players);
        const result = await createBookingSeries({
          ...shared,
          courtId: court!.id,
          weeks: 1,
          ...(players !== undefined ? { players } : {}),
          ...(people && people.participants.length > 0 ? { participants: people.participants, customerTakesPart: people.customerTakesPart } : {}),
        });
        if (!result.ok) throw new Refused({ ...result, error: `${court!.name}: ${result.error}` });
        made.push(...result.bookings);
      }
      const groupCode = randomCode("GR-");
      await getDb()
        .prepare(`UPDATE bookings SET group_code = ? WHERE id IN (${made.map(() => "?").join(",")})`)
        .run(groupCode, ...made.map((b) => b.id));
      return { ok: true as const, bookings: made.map((b) => ({ ...b, groupCode })), skipped: [], seriesCode: null };
    });
  } catch (err) {
    if (err instanceof Refused) return err.result;
    if (isBusy(err)) return refuse("BUSY");
    throw err;
  }
}

/**
 * ` AND <column> IN (this venue's courts)`, or nothing for every venue.
 *
 * Spelled out rather than written as `(? IS NULL OR ...)`, because the
 * planner cannot use an index through that OR: asking for one venue read every
 * venue's rows for the date, so the venue page slowed down with each venue
 * added to the platform.
 */
function venueCourts(column: string, venueId?: number | number[] | null): { sql: string; params: number[] } {
  if (venueId == null) return { sql: "", params: [] };
  // Several venues: a business's branches.
  if (Array.isArray(venueId))
    return venueId.length === 0
      ? { sql: " AND FALSE", params: [] }
      : {
          sql: ` AND ${column} IN (SELECT id FROM courts WHERE venue_id IN (${venueId.map(() => "?").join(",")}))`,
          params: venueId,
        };
  return { sql: ` AND ${column} IN (SELECT id FROM courts WHERE venue_id = ?)`, params: [venueId] };
}

/**
 * What a customer may pick on a court, without its buffers (customers are
 * not told about them; they only find the time unavailable).
 */
function publicPolicy(p: BookingPolicy): CourtAvailability["policy"] {
  return {
    startEvery: p.startEvery,
    startOffset: p.startOffset,
    startTimes: p.startTimes,
    lengthStep: p.lengthStep,
    minLength: p.minLength,
    maxLength: p.maxLength,
    lengths: p.lengths,
    defaultLength: p.defaultLength,
    noticeMinutes: p.noticeMinutes,
    needs: needsOf(p),
    ...(soldByGame(p) ? { gameMinutes: p.gameMinutes, gameMinutesEach: p.gameMinutesEach, maxGames: p.maxGames } : {}),
    ...(p.laneOnArrival ? { laneOnArrival: true } : {}),
  };
}

/**
 * Where a booking may start on a court, and the longest it may run from
 * each: the policy's starts, within the court's hours, not past, with the
 * notice the policy asks, and free of every claim with the court's buffers.
 */
export function startOptions(day: CourtDay, occupants: Occupant[], date: string, ignore?: (o: Occupant) => boolean): StartOption[] {
  if (day.closed) return [];
  const { policy, court } = day;
  const out: StartOption[] = [];
  const buffers = policyBuffers(policy);
  const lengths = policy.lengths ?? null;
  // On a facility turned over whole, a booking that joins a session fits where a shorter one, cleaned while the
  // session runs on, does not: every length is tried, and those that fit are listed when they are not all up to the longest.
  const wide = court.capacity > 1 && buffers.turnover === "facility";
  for (const start of startsWithin(policy, day.openMin, day.closeMin)) {
    const ahead = minutesUntil(date, start, day.zone);
    if (ahead <= 0 || ahead < policy.noticeMinutes) continue;
    const fitting: number[] = [];
    const candidates = soldByGame(policy) ? gameLengths(policy, placesPerBooking(court)) : (lengths ?? lengthsBetween(policy));
    for (const length of candidates) {
      if (start + length > day.closeMin) break;
      // Where the clocks change, no booking touching the change (lib/time.ts); longer ones would too.
      if (crossesClockChange(day.date, start, start + length, day.zone)) break;
      // Nor one outside the launch or tide window, or back after its last return (ADR 0037); longer ones would be too.
      if (day.launch && !launchOk(day.launch, { start, end: start + length })) break;
      // Nobody qualified rostered for some of it (lib/rosters.ts): longer ones overlap the same time.
      if (day.unsupervised?.some((g) => overlaps(g, { start, end: start + length }))) {
        if (wide) continue;
        break;
      }
      if (!fits(occupants, court.capacity, { start, end: start + length }, buffers, ignore)) {
        // Fixed lengths need not fit in order, but anything longer than one that does not fit will not either.
        if (wide) continue;
        break;
      }
      fitting.push(length);
    }
    if (fitting.length === 0) continue;
    const longest = fitting[fitting.length - 1];
    // Every length up to the longest, unless some in between do not fit.
    out.push(candidates[fitting.length - 1] === longest ? { minute: start, maxLength: longest } : { minute: start, maxLength: longest, lengths: fitting });
  }
  return out;
}

/**
 * The lengths a booking sold by the game may hold, shortest first: every
 * length step up to the most games for the most players, so a start says how
 * many games fit from it for any number of players.
 */
function gameLengths(policy: BookingPolicy, mostPlayers: number): number[] {
  const step = Math.max(1, policy.lengthStep);
  const out: number[] = [];
  for (let l = step; l <= gameHold(policy, policy.maxGames, Math.max(1, mostPlayers)); l += step) out.push(l);
  return out;
}

/** The lengths a policy allows, shortest first. */
function lengthsBetween(policy: BookingPolicy): number[] {
  const out: number[] = [];
  const first = Math.ceil(policy.minLength / policy.lengthStep) * policy.lengthStep;
  for (let l = first; l <= policy.maxLength; l += policy.lengthStep) out.push(l);
  return out;
}

/**
 * The booking board for every court of a venue (optionally one sport) on a
 * date: columns of time as the court's policy draws them, each said to be
 * free, partly held or held, and the starts a customer may pick. Held time
 * includes buffers, without saying so.
 */
export async function getAvailability(
  venueId: number,
  date: string,
  sport?: Sport,
  /** Price the grid at member rates (or a tier's share), for a caller known to be a member. */
  member: MemberPricing = false,
  /** Include rooms run as classes: for the venue's own staff and systems, who may hire them out. */
  classRooms = false
): Promise<CourtAvailability[]> {
  const db = getDb();
  // Courts on sale: a retired one is off the grid (lib/court-retirement.ts).
  let courts = (
    await db.prepare("SELECT * FROM courts WHERE venue_id = ? AND retired_at IS NULL ORDER BY id").all(venueId) as CourtRow[]
  ).map(toCourt);
  // A studio run as classes is booked through its classes, not the grid.
  if (!classRooms) courts = courts.filter((c) => !c.classesOnly);
  // Every court that can be booked for the activity, as offered for it.
  if (sport) courts = courts.filter((c) => courtOffers(c, sport)).map((c) => courtFor(c, sport));
  if (courts.length === 0) return [];
  const days = await courtDays(courts, date);
  const zone = days.get(courts[0].id)!.zone;
  const held = await occupantsOn(courts, date, zone);
  const rules = await peakRules(venueId);
  const classNames = await classNamesFor([...held.values()].flat().map((o) => o.classId).filter((id): id is number => id !== null));
  const now = Date.now();
  // One set of columns for every court shown, so they line up: as fine as
  // the finest court's policy draws, from the earliest opening to the latest
  // close. A court's own hours, outside those, are cells it is shut.
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const open = [...days.values()].filter((d) => !d.closed);
  const grid = Math.max(15, [...days.values()].map((d) => gridMinutes(d.policy)).reduce(gcd));
  const from = open.length > 0 ? Math.min(...open.map((d) => d.openMin)) : Math.min(...[...days.values()].map((d) => d.openMin));
  const to = open.length > 0 ? Math.max(...open.map((d) => d.closeMin)) : Math.max(...[...days.values()].map((d) => d.closeMin));

  return courts.map((court) => {
    const day = days.get(court.id)!;
    const occupants = held.get(court.id)!;
    // Cells show what each holds and keeps free around it, separation included; starts are worked out exactly (startOptions).
    const shown = asShown(occupants);
    // A shared facility turned over whole is closed to everybody while it is.
    const clear = occupants.flatMap(clearZones);
    // Its peak hours on the day shown: a court's own from a date where a set of rates carries them (lib/pricing.ts `ratesOn`).
    const own = forCourt(rules, ratesOn(court, date));
    // Price one booking of this column (one person/place for quantity pricing), including mandatory lights.
    // Fixed prices and minimum charges belong to whole bookings, not individual grid cells.
    const timeOnly = { ...day.policy.pricing, fixedPrices: null, minCharge: null, minBilled: null, billStep: null, setupFee: 0, cleanupFee: 0 };
    const slots: SlotInfo[] = [];
    for (let minute = from; minute < to; minute += grid) {
      const cell = { start: minute, end: Math.min(minute + grid, to) };
      if (cell.start < day.openMin || cell.end > day.closeMin) {
        slots.push({ minute, hour: hoursOf(minute), rate: 0, booked: 0, capacity: court.capacity, available: false, outside: true });
        continue;
      }
      // Inside the hours but not wholly inside a launch or tide window: shut, and the cell says why (ADR 0037).
      if (day.launch && !bookableWindows(day.launch).some((w) => w.start <= cell.start && cell.end <= w.end)) {
        const why = reasonFor(day.launch, cell.start, cell.end);
        slots.push({ minute, hour: hoursOf(minute), rate: 0, booked: 0, capacity: court.capacity, available: false, outside: true, ...(why ? { launchReason: why } : {}) });
        continue;
      }
      const inCell = shown.filter((o) => overlaps(o.occupied, cell));
      const booked = peakPlaces(inCell.filter((o) => o.kind === "booking" || o.kind === "offer" || o.kind === "move" || o.kind === "approval" || o.kind === "recruitment"), cell);
      const out = peakPlaces(inCell.filter((o) => o.kind === "block" || o.kind === "outage"), cell);
      const load = peakPlaces(inCell, cell);
      const session = inCell.find((o) => o.kind === "class" && overlaps(o.span, cell));
      const cleared = clear.filter((z) => overlaps(z, cell));
      const full = day.closed || load >= court.capacity || cleared.some((z) => z.start <= cell.start && z.end >= cell.end);
      // Nobody qualified is rostered for some of it, where the activity asks for somebody (lib/rosters.ts).
      const unsupervised = day.unsupervised?.some((g) => overlaps(g, cell)) === true;
      // Held for some of it, not all: a booking from 18:07, or a buffer (on a shared facility, its turnover).
      const partly = !full && (court.capacity === 1 ? inCell.length > 0 : cleared.length > 0);
      const past = minutesUntil(date, minute, zone) <= 0;
      const lastMinute = full || session ? 0 : lastMinuteOffAt(date, minute, own, now);
      slots.push({
        minute,
        hour: hoursOf(minute),
        // A column's price: its time at the court's rates with any lights in it, without fixed prices, minimum charges or
        // fees, which belong to whole bookings; what `/api/v1` and the AI assistants say a slot costs too.
        rate: priceBooking({ court, date, span: cell, member, rules, pricing: timeOnly, at: now }).total,
        ...(lastMinute > 0 ? { lastMinute } : {}),
        ...(isPeakMinute(date, minute, own) ? { peak: true } : {}),
        booked,
        capacity: court.capacity,
        // A class owns the time: enrolling is the only way in.
        available: !full && !partly && !session && !past && !unsupervised,
        ...(unsupervised && !full ? { unsupervised: true } : {}),
        ...(partly ? { partly: true } : {}),
        ...(session ? { className: classNames.get(session.classId!) ?? "", classId: session.classId! } : {}),
        // Only meaningful while places remain; `blocked` covers the rest.
        ...(out > 0 && !full ? { blockedPlaces: out } : {}),
        ...(day.closed || (out > 0 && full) ? { blocked: true } : {}),
      });
    }
    return {
      // Its rates as set for the date shown (ADR 0027).
      court: courtOn(court, date),
      unit: grid / 60,
      grid,
      policy: publicPolicy(day.policy),
      slots,
      starts: startOptions(day, occupants, date),
      ...(day.launch ? { launch: { windows: day.launch.windows, returnBuffer: day.launch.returnBuffer } } : {}),
    };
  });
}

/** Class names by id, for showing who holds a court. */
async function classNamesFor(ids: number[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = (await getDb()
    .prepare(`SELECT id, name FROM classes WHERE id IN (${unique.map(() => "?").join(",")})`)
    .all(...unique)) as { id: number; name: string }[];
  return new Map(rows.map((r) => [r.id, r.name]));
}

export interface SearchResult {
  venue: Venue;
  locationCredit?: LocationCredit | null;
  /** How far away, when the search was near somewhere. */
  distanceKm?: number;
  /** The cheapest court free at this venue for this time. */
  court: Court;
  /** Minutes of the day it starts and ends, and the same in hours. */
  startMin: number;
  endMin: number;
  startHour: number;
  endHour: number;
  /**
   * That court's price for this time, length and people, priced as the quote prices it for anybody (`priceBooking`, as
   * `quoteFor`): the search card's price is the lowest of these at the venue (lib/activity-prices.ts `lowestFree`, B141).
   */
  totalPrice: number;
  /** How many more of the venue's courts are free for the same time. */
  alsoFree: number;
  /** Whether those others cost more than this one. */
  pricesVary: boolean;
  /** What the shown court's booking rules ask for first: a staff sign-off or a certification. */
  needs: KindNeeds;
  /**
   * Where it needs something and the search was for who is taking part
   * (`taking`): each one's status for it (lib/eligibility.ts). Informational:
   * booking checks again. Absent otherwise.
   */
  eligibility?: EligibilityLine[];
  /**
   * Kinds of kit the venue lists under one heading ("Kayaks" over "Single
   * kayak" and "Double kayak"; lib/resources.ts `setCourtHeading`), for each
   * heading with a kind free at this time: every kind under it, each as
   * itself. Never added up: a single kayak is not a double one.
   */
  groups: SearchGroup[];
  /** Sold by the game (lib/booking-rules.ts `soldByGame`): the result is one game, for one player, held for the venue's estimate of it. */
  games?: number;
  /** Its lanes are given on arrival (lib/lanes.ts): a lane, never which, is shown. */
  laneOnArrival?: true;
  /** The price is for this many people together (`SearchInput.places`), where it is priced by how many. */
  forPeople?: number;
}

/** One heading's kinds at a search result's venue and time (`SearchResult.groups`). */
export interface SearchGroup {
  heading: string;
  kinds: SearchKind[];
}

/** One kind under a heading, from the result's start for its length: its own price, places and rules. */
export interface SearchKind {
  courtId: number;
  name: string;
  /** Free then, by itself (it may still be the only one of its heading that is). */
  free: boolean;
  /** One booking of it then: one place on a resource with places, the court on one booked whole. */
  totalPrice: number;
  perPlayer: boolean;
  /** Places it has (1: booked whole). */
  capacity: number;
  /** Its own places left over that time; null on one booked whole, or when it cannot start then. */
  placesLeft: number | null;
  needs: KindNeeds;
  /** As `SearchResult.eligibility`, for this kind. */
  eligibility?: EligibilityLine[];
  /** As `SearchResult.forPeople`. */
  forPeople?: number;
}

export interface SearchInput {
  sport: Sport;
  date: string;
  /** The earliest and latest start wanted, in hours (18.5) or minutes (`fromMin`, `toMin`). */
  fromHour?: number;
  toHour?: number;
  fromMin?: number;
  toMin?: number;
  /** How long, in hours (1.25) or minutes (`minutes`). */
  duration?: number;
  minutes?: number;
  area?: string;
  limit?: number;
  /** Only these venues — a storefront's. Undefined for every venue. */
  venueIds?: number[];
  /** Only venues within this distance of here, nearest first. */
  near?: Near;
  /** Only venues with all of these (lib/facilities.ts). */
  amenities?: AmenityFilter[];
  /** Only courts with all of these: air-con, indoor, floodlit. */
  courtFilters?: CourtFilter[];
  /**
   * The order: the earliest start first (the default); the nearest venue
   * first, which needs `near`; or the cheapest hour first.
   */
  sort?: SearchSort;
  /**
   * A signed-in account's choice of who is taking part: results that need a
   * sign-off or certification then say each one's status, from one query
   * for the page (lib/eligibility.ts). Left out, nothing personal is read.
   */
  taking?: Taking;
  /**
   * How many people (1 unless asked): on a resource with places, only a time
   * with that many left that one booking may take, priced for all of them; a
   * court held whole takes itself however many play, priced for them where it
   * is priced per player.
   */
  places?: number;
}

export const SEARCH_SORTS = ["soonest", "nearest", "cheapest"] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

/** `WHERE` clauses for venues `v` that have every one of these, with their parameters. */
function amenityClauses(filters: AmenityFilter[] | undefined): { clauses: string[]; params: string[] } {
  const clauses: string[] = [];
  const params: string[] = [];
  for (const f of filters ?? []) {
    const any = amenitiesFor(f);
    clauses.push(`(${any.map(() => "? = ANY(v.amenities)").join(" OR ")})`);
    params.push(...any);
  }
  return { clauses, params };
}

/** Somewhere to search around, and how far out. */
export interface Near {
  lat: number;
  lng: number;
  km: number;
}
export const NEAR_DEFAULT_KM = 10;
export const NEAR_MAX_KM = 50;

/**
 * `near=3.1390,101.6869` and `km=10` from a query string, or null. A point
 * outside the install's country, or not a point at all, is no point.
 */
export function readNear(near: string | null | undefined, km?: string | null): Near | null {
  if (!near) return null;
  const [lat, lng] = near.split(",").map((x) => Number(x.trim()));
  const point = readPoint(lat, lng);
  if (!point || !inCountry(point)) return null;
  const radius = Number(km);
  return {
    ...point,
    km: Number.isFinite(radius) && radius > 0 ? Math.min(radius, NEAR_MAX_KM) : NEAR_DEFAULT_KM,
  };
}

/**
 * Kilometres from a point to venue `v`, in SQL, along the ground. With its
 * parameters, which go wherever the expression does.
 */
function distanceKmSql(near: Near): { sql: string; params: number[] } {
  return {
    sql: `(6371 * acos(LEAST(1.0, GREATEST(-1.0,
            cos(radians(?)) * cos(radians(v.lat)) * cos(radians(v.lng) - radians(?))
            + sin(radians(?)) * sin(radians(v.lat))))))`,
    params: [near.lat, near.lng, near.lat],
  };
}

/** A box around the circle, which an index on the columns can answer, before the exact distance. */
function nearBox(near: Near): { sql: string; params: number[] } {
  const dLat = near.km / 111;
  const dLng = near.km / (111 * Math.max(Math.cos((near.lat * Math.PI) / 180), 0.01));
  return {
    sql: "v.lat BETWEEN ? AND ? AND v.lng BETWEEN ? AND ?",
    params: [near.lat - dLat, near.lat + dLat, near.lng - dLng, near.lng + dLng],
  };
}

/** Distinct venue areas, for the search filter. */
/** One page of the venue list, and how many venues there are in all. */
export interface VenuePage {
  venues: (Venue & { courts: Court[]; distanceKm?: number })[];
  total: number;
  page: number;
  pageSize: number;
}

export const VENUE_PAGE_SIZE = 24;
const MAX_VENUE_PAGE_SIZE = 100;

/** `WHERE` for the public venue list, shared by the page and its counts. */
function venueFilter(opts: {
  area?: string;
  sport?: Sport;
  /** With `sport`: a venue running it only as classes counts too (the front page, whose activity covers its classes). */
  classesToo?: boolean;
  venueIds?: number[];
  near?: Near;
  amenities?: AmenityFilter[];
  courtFilters?: CourtFilter[];
}): {
  sql: string;
  params: (string | number)[];
} {
  // Only venues customers may reach (lib/listing.ts) — in public lists, or
  // just these, for a storefront that named them — and of those not one with
  // nothing to book yet, rather than "0 courts" to somebody looking.
  const clauses: string[] = [
    listRule(opts.venueIds),
    "EXISTS (SELECT 1 FROM courts c WHERE c.venue_id = v.id AND c.retired_at IS NULL)",
  ];
  const params: (string | number)[] = [];
  if (opts.venueIds) {
    clauses.push(`v.id IN (${opts.venueIds.map(() => "?").join(",") || "NULL"})`);
    params.push(...opts.venueIds);
  }
  if (opts.area) {
    clauses.push("v.area = ?");
    params.push(opts.area);
  }
  // One court of the sport with every feature asked for, not one court with
  // air-con and another of a different sport that is indoor.
  const features = (opts.courtFilters ?? []).map(courtFilterSql);
  if (opts.sport || features.length > 0) {
    clauses.push(
      `EXISTS (SELECT 1 FROM courts c WHERE c.venue_id = v.id AND ${onSaleSql()}${opts.sport ? ` AND ${offersSql()}${opts.classesToo ? "" : " AND NOT c.classes_only"}` : ""}${features.map((f) => ` AND ${f}`).join("")})`
    );
    if (opts.sport) params.push(opts.sport);
  }
  const amenities = amenityClauses(opts.amenities);
  clauses.push(...amenities.clauses);
  params.push(...amenities.params);
  if (opts.near) {
    const box = nearBox(opts.near);
    const distance = distanceKmSql(opts.near);
    clauses.push(box.sql, `${distance.sql} <= ?`);
    params.push(...box.params, ...distance.params, opts.near.km);
  }
  return { sql: `WHERE ${clauses.join(" AND ")}`, params };
}

/**
 * The venues a visitor is browsing, a page at a time.
 *
 * `listVenues` hands back every venue and every court, which is right for a
 * business with a handful of branches and wrong for a marketplace with
 * thousands: measured with two thousand venues, the home page was 4 MB of
 * HTML and stopped answering under load. This reads one page of venues, and
 * only their courts.
 */
export async function listVenuePage(
  opts: {
    area?: string;
    sport?: Sport;
    classesToo?: boolean;
    venueIds?: number[];
    near?: Near;
    amenities?: AmenityFilter[];
    courtFilters?: CourtFilter[];
    page?: number;
    pageSize?: number;
  } = {}
): Promise<VenuePage> {
  const db = getDb();
  const pageSize = Math.min(Math.max(Math.trunc(opts.pageSize ?? VENUE_PAGE_SIZE), 1), MAX_VENUE_PAGE_SIZE);
  const page = Math.max(Math.trunc(opts.page ?? 1), 1);
  const filter = venueFilter(opts);
  const { total } = (await db
    .prepare(`SELECT COUNT(*) AS total FROM venues v ${filter.sql}`)
    .get(...filter.params)) as { total: number };
  // Near somewhere: nearest first, which nobody can game but by moving.
  const distance = opts.near ? distanceKmSql(opts.near) : null;
  const rows = (
    distance
      ? await db
          .prepare(
            `SELECT v.*, ${distance.sql} AS distance_km FROM venues v ${filter.sql}
              ORDER BY distance_km, v.id LIMIT ? OFFSET ?`
          )
          .all(...distance.params, ...filter.params, pageSize, (page - 1) * pageSize)
      : await db
          // A fair order, not an alphabetical one: by name, "AAA Badminton" would
          // sit at the top for good, and a venue could rename itself to get there.
          // Shuffled by the day, so every venue takes its turn near the top, and
          // the same all day, so paging through never shows one venue twice.
          .prepare(`SELECT v.* FROM venues v ${filter.sql} ORDER BY md5(v.id || ':' || ?), v.id LIMIT ? OFFSET ?`)
          .all(...filter.params, todayISO(), pageSize, (page - 1) * pageSize)
  ) as (VenueRow & { distance_km?: number })[];
  if (rows.length === 0) return { venues: [], total, page, pageSize };
  const courts = (
    (await db
      .prepare(`SELECT * FROM courts WHERE venue_id IN (${rows.map(() => "?").join(",")}) AND retired_at IS NULL ORDER BY id`)
      .all(...rows.map((r) => r.id))) as CourtRow[]
  ).map(toCourt);
  return {
    venues: rows.map((r) => ({
      ...toVenue(r),
      courts: courts.filter((c) => c.venueId === r.id),
      ...(r.distance_km !== undefined ? { distanceKm: Math.round(Number(r.distance_km) * 10) / 10 } : {}),
    })),
    total,
    page,
    pageSize,
  };
}

/** Each area with how many venues are in it, for browsing by area. */
export async function listAreaCounts(
  opts: { sport?: Sport; classesToo?: boolean; venueIds?: number[] } = {}
): Promise<{ area: string; venues: number }[]> {
  const filter = venueFilter(opts);
  return (await getDb()
    .prepare(`SELECT v.area, COUNT(*) AS venues FROM venues v ${filter.sql} GROUP BY v.area ORDER BY v.area`)
    .all(...filter.params)) as { area: string; venues: number }[];
}

/** The activities offered at these venues, or anywhere — anywhere customers can reach — in the catalogue's order. */
export async function sportsOfferedAt(venueIds?: number[], opts: { courtsOnly?: boolean } = {}): Promise<Sport[]> {
  // `courtsOnly`: what can be booked as a court, lane or place (search), leaving out what is only run as classes.
  const from = `SELECT DISTINCT ca.sport FROM court_activities ca JOIN courts c ON c.id = ca.court_id JOIN venues v ON v.id = c.venue_id WHERE ${
    listRule(venueIds)
  }${opts.courtsOnly ? " AND NOT c.classes_only" : ""}`;
  const rows = (
    venueIds === undefined
      ? await getDb().prepare(from).all()
      : await getDb()
          .prepare(`${from} AND c.venue_id IN (${venueIds.map(() => "?").join(",") || "NULL"})`)
          .all(...venueIds)
  ) as { sport: Sport }[];
  const offered = new Set(rows.map((r) => r.sport));
  // The catalogue's order, so search lists every activity where it belongs;
  // retired activities still offered somewhere stay findable, after the rest.
  const known = activityKeys();
  return [...known.filter((s) => offered.has(s)), ...[...offered].filter((s) => !known.includes(s)).sort()];
}

/**
 * The same activities, most popular here first: for the home page's few
 * buttons. Popular is what was booked over the last 30 days at the venues in
 * view (a storefront's, an area's), then how many of them offer it, then the
 * catalogue's order. Search keeps the catalogue's order and lists them all.
 */
/**
 * Popularity across the marketplace or an area, kept ten minutes: it counts
 * a month of bookings (about 200 ms at 400 venues) and only orders the home
 * page's buttons, so a few minutes old is as good as now. Asked about given
 * venues (a storefront), it is counted fresh.
 */
const POPULARITY_MS = 10 * 60_000;
const popularity = new Map<string, { at: number; order: Sport[] }>();

export async function activitiesByPopularity(scope: { venueIds?: number[]; area?: string } = {}): Promise<Sport[]> {
  if (scope.venueIds !== undefined) return countPopularity(scope);
  const key = scope.area ?? "";
  const kept = popularity.get(key);
  if (kept && Date.now() - kept.at < POPULARITY_MS) return kept.order;
  const order = await countPopularity(scope);
  if (popularity.size > 500) popularity.clear();
  popularity.set(key, { at: Date.now(), order });
  return order;
}

async function countPopularity(scope: { venueIds?: number[]; area?: string }): Promise<Sport[]> {
  const offered = await sportsOfferedAt(scope.venueIds, { courtsOnly: true });
  const params: unknown[] = [addDays(todayISO(), -30)];
  let where = `${listRule(scope.venueIds)} AND NOT c.classes_only`;
  if (scope.venueIds !== undefined) {
    where += ` AND c.venue_id IN (${scope.venueIds.map(() => "?").join(",") || "NULL"})`;
    params.push(...scope.venueIds);
  }
  if (scope.area) {
    where += " AND v.area = ?";
    params.push(scope.area);
  }
  const venues = (await getDb()
    .prepare(
      `SELECT ca.sport, COUNT(DISTINCT c.venue_id) AS n FROM court_activities ca JOIN courts c ON c.id = ca.court_id JOIN venues v ON v.id = c.venue_id
        WHERE ${where} GROUP BY ca.sport`
    )
    .all(...params.slice(1))) as { sport: Sport; n: number }[];
  const booked = (await getDb()
    .prepare(
      `SELECT b.sport, COUNT(*) AS n FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE b.status = 'confirmed' AND b.date >= ? AND ${where} GROUP BY b.sport`
    )
    .all(...params)) as { sport: Sport; n: number }[];
  const rows = venues.map((v) => ({ sport: v.sport, venues: v.n, booked: booked.find((b) => b.sport === v.sport)?.n ?? 0 }));
  const rank = new Map(rows.map((r) => [r.sport, r]));
  const order = (s: Sport) => offered.indexOf(s);
  return [...offered].sort((a, b) => {
    const x = rank.get(a);
    const y = rank.get(b);
    return Number(y?.booked ?? 0) - Number(x?.booked ?? 0) || Number(y?.venues ?? 0) - Number(x?.venues ?? 0) || order(a) - order(b);
  });
}

/**
 * How many courts a search would have to look at.
 *
 * Every free hour on every court is worked out to find the few shown, so a
 * search's cost is its number of courts. Narrowed to an area it is a few
 * hundred; across a national marketplace it is ten thousand or more, and
 * measured at that size one search took eight seconds. `SEARCH_COURT_LIMIT`
 * is where the search page asks for an area first.
 */
export const SEARCH_COURT_LIMIT = 400;

export async function countSearchCourts(input: {
  sport: Sport;
  area?: string;
  venueIds?: number[];
  near?: Near;
}): Promise<number> {
  const filter = venueFilter({ area: input.area, venueIds: input.venueIds, near: input.near });
  const { n } = (await getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM courts c JOIN venues v ON v.id = c.venue_id ${filter.sql} AND ${offersSql()} AND NOT c.classes_only`
    )
    .get(...filter.params, input.sport)) as { n: number };
  return n;
}

/** The areas with something to book, for the search page's area list. */
export async function listAreas(venueIds?: number[]): Promise<string[]> {
  return (await listAreaCounts({ venueIds })).map((a) => a.area);
}

/**
 * Find every court across all venues free for the length asked (`minutes`,
 * or `duration` in hours) from a start its booking policy allows inside the
 * window asked on `date`. One result per venue and start time, cheapest
 * first within it.
 */
/** Search's own reach: listed venues' resources offering the activity, not run as classes only, in the area or circle and with the filters asked. */
async function searchRows(input: Pick<SearchInput, "sport" | "area" | "venueIds" | "near" | "courtFilters" | "amenities">) {
  const db = getDb();
  const params: (string | number)[] = [input.sport];
  let sql = `
    SELECT c.*, v.id AS v_id, v.name AS v_name, v.area AS v_area,
           v.address AS v_address, v.phone AS v_phone, v.independent_location AS v_independent_location,
           v.cancel_cutoff_hours AS v_cutoff,
           v.open_min AS v_open, v.close_min AS v_close, v.week_hours AS v_week_hours, v.time_zone AS v_time_zone,
           v.staffed_from_min AS v_staffed_from_min, v.staffed_to_min AS v_staffed_to_min, v.partly_unstaffed AS v_partly_unstaffed,
           v.emergency_phone AS v_emergency_phone, v.emergency_info AS v_emergency_info,
           v.published_at AS v_published_at, v.lat AS v_lat, v.lng AS v_lng, v.amenities AS v_amenities,
           v.access AS v_access, v.book_ahead_days AS v_ahead
    FROM courts c JOIN venues v ON v.id = c.venue_id
    WHERE ${offersSql()} AND NOT c.classes_only AND ${listRule(input.venueIds)}
  `;
  if (input.area) {
    sql += " AND v.area = ?";
    params.push(input.area);
  }
  if (input.venueIds) {
    if (input.venueIds.length === 0) return [];
    sql += ` AND v.id IN (${input.venueIds.map(() => "?").join(",")})`;
    params.push(...input.venueIds);
  }
  if (input.near) {
    const box = nearBox(input.near);
    sql += ` AND ${box.sql}`;
    params.push(...box.params);
  }
  for (const f of input.courtFilters ?? []) sql += ` AND ${courtFilterSql(f)}`;
  const amenities = amenityClauses(input.amenities);
  for (const clause of amenities.clauses) sql += ` AND ${clause}`;
  params.push(...amenities.params);
  sql += " ORDER BY v.id, c.id";

  const rows = await db.prepare(sql).all(...params) as (CourtRow & {
    v_id: number;
    v_name: string;
    v_area: string;
    v_address: string;
    v_phone: string;
    v_independent_location: string | null;
    v_cutoff: number;
    v_open: number;
    v_close: number;
    v_week_hours: string | null;
    v_time_zone: string | null;
    v_staffed_from_min: number | null;
    v_staffed_to_min: number | null;
    v_partly_unstaffed?: "code" | "counter";
    v_emergency_phone: string | null;
    v_emergency_info: string | null;
    v_published_at: string | null;
    v_lat: number | null;
    v_lng: number | null;
    v_amenities: string[] | null;
    v_access: "public" | "members" | "private";
    v_ahead: number | null;
  })[];
  // Near somewhere, the box the database searched is cut to the circle before
  // anything is worked out about the courts in its corners.
  const near = input.near;
  const inReach = near ? rows.filter((r) => distanceM(near, { lat: r.v_lat!, lng: r.v_lng! }) / 1000 <= near.km + 0.05) : rows;
  return inReach;
}

export async function searchAvailability(input: SearchInput, mode?: "venue-card"): Promise<SearchResult[]> {
  // Internal card mode: the board's first eligible start per court, not the paginated search cadence.
  const venueCard = mode === "venue-card";
  // As long as any court may be booked; each court's own policy is applied below.
  const length = Math.min(Math.max(input.minutes ?? minutesOf(input.duration ?? 1), 1), MAX_COURT_HOURS * 60);
  // The window of starts asked for, clamped per court below to its own hours.
  const wantFrom = Math.max(input.fromMin ?? (input.fromHour === undefined ? 0 : minutesOf(input.fromHour)), 0);
  // Past midnight too, for a venue open late, unless a time of day was asked for.
  const wantTo = Math.min(input.toMin ?? (input.toHour === undefined ? LATEST_MINUTE : minutesOf(input.toHour)), LATEST_MINUTE);
  const limit = Math.min(Math.max(input.limit ?? 60, 1), 200);
  if (wantFrom > wantTo) return [];

  const inReach = await searchRows(input);
  if (inReach.length === 0) return [];
  const zoneOfRow = (row: (typeof inReach)[number]) => venueZoneOf({ time_zone: row.v_time_zone, lat: row.v_lat, lng: row.v_lng });
  // Each court as offered for the activity searched for: its rules and rates for it.
  const allCourts = inReach.map((r) => courtFor(toCourt(r), input.sport));
  // Not a court whose policy will not take a booking that long.
  const days = await courtDays(allCourts, input.date);
  // Sold by the game, a court takes one game, whatever the length asked (its board offers more).
  // How many people: a resource with places needs that many left, and one booking allowed to take them.
  const people = Math.max(1, Math.floor(input.places ?? 1));
  const placesOn = (court: Court) => (court.capacity > 1 ? people : 1);
  const candidates = inReach.filter(
    (row) =>
      (soldByGame(days.get(row.id)!.policy) || lengthAllowed(days.get(row.id)!.policy, length)) &&
      !days.get(row.id)!.closed &&
      (days.get(row.id)!.court.capacity <= 1 || people <= placesPerBooking(days.get(row.id)!.court))
  );
  if (candidates.length === 0) return [];
  const zones = new Map(candidates.map((row) => [row.v_id, zoneOfRow(row)]));
  const held = await occupantsOn(candidates.map(toCourt), input.date, (venueId) => zones.get(venueId)!);
  const rulesOf = await peakRulesFor(candidates.map((r) => r.v_id));
  // Search offers starts at least an hour apart (half an hour for a 90-minute
  // game, a quarter for 75), so a court bookable every five minutes does not
  // fill the page; its board shows every start.
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const apart = gcd(length, 60) >= 15 ? gcd(length, 60) : 15;

  const results: SearchResult[] = [];
  for (const row of candidates) {
    // Only on a day the venue takes bookings for, by everybody: a member's longer window is on its own page.
    const zone = zones.get(row.v_id)!;
    if (!isBookableDate(input.date, zone, Math.min(row.v_ahead ?? MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS))) continue;
    const day = days.get(row.id)!;
    const court = day.court;
    const venue: Venue = {
      id: row.v_id,
      name: row.v_name,
      area: row.v_area,
      address: row.v_address,
      phone: row.v_phone,
      cancelCutoffHours: row.v_cutoff,
      openMin: day.openMin,
      closeMin: day.closeMin,
      openHour: hoursOf(day.openMin),
      closeHour: hoursOf(day.closeMin),
      timeZone: zone,
      staffedFromMin: row.v_staffed_from_min,
      staffedToMin: row.v_staffed_to_min,
      partlyUnstaffed: row.v_partly_unstaffed ?? "code",
      emergencyPhone: row.v_emergency_phone,
      emergencyInfo: row.v_emergency_info,
      publishedAt: row.v_published_at,
      // Search only finds venues open to customers.
      suspendedAt: null,
      suspendedBy: null,
      suspendedReason: null,
      lat: row.v_lat,
      lng: row.v_lng,
      amenities: cleanAmenities(row.v_amenities),
      access: row.v_access,
    };
    // Inside the box, but is it inside the circle?
    let distanceKm: number | undefined;
    if (input.near) {
      distanceKm = Math.round(distanceM(input.near, { lat: row.v_lat!, lng: row.v_lng! }) / 100) / 10;
      if (distanceKm > input.near.km) continue;
    }
    const occupants = held.get(court.id)!;
    const buffers = policyBuffers(day.policy);
    // By the game: one game, for one player, held for the venue's estimate of it.
    const byGame = soldByGame(day.policy);
    const held1 = byGame ? gameHold(day.policy, 1) : length;
    // A booking of `length` must still finish by the court's close.
    const needs = needsOf(day.policy);
    if (venueCard && needs !== null) continue;
    let shownUpTo = -Infinity;
    for (const start of startsWithin(day.policy, Math.max(wantFrom, day.openMin), Math.min(wantTo, day.closeMin - held1) + 1)) {
      if (!venueCard && (start < shownUpTo + apart || start % apart !== 0)) continue;
      const ahead = minutesUntil(input.date, start, zone);
      if (ahead <= 0 || ahead < day.policy.noticeMinutes) continue;
      const span = { start, end: start + held1 };
      if (day.launch && !launchOk(day.launch, span)) continue;
      if (day.unsupervised?.some((g) => overlaps(g, span))) continue;
      if (!fits(occupants, court.capacity, span, buffers, undefined, placesOn(court))) continue;
      shownUpTo = start;
      results.push({
        venue,
        ...(row.v_independent_location ? { locationCredit: locationCredit(storedIndependentLocation(row.v_independent_location)) } : {}),
        court,
        startMin: start,
        endMin: start + held1,
        startHour: hoursOf(start),
        endHour: hoursOf(start + held1),
        totalPrice: priceBooking({ court, date: input.date, span, rules: rulesOf.get(row.v_id), pricing: day.policy.pricing, at: Date.now(), ...(byGame ? { games: 1 } : { players: people }) }).total,
        alsoFree: 0,
        pricesVary: false,
        needs,
        groups: [],
        ...(distanceKm !== undefined ? { distanceKm } : {}),
        ...(byGame ? { games: 1 } : {}),
        ...(day.policy.laneOnArrival ? { laneOnArrival: true as const } : {}),
        ...(!byGame && people > 1 && pricedByQuantity(court) ? { forPeople: people } : {}),
      });
      if (venueCard) break;
    }
  }

  results.sort(
    (a, b) =>
      a.startMin - b.startMin ||
      // Near somewhere, the nearest first at each time; otherwise the cheapest.
      (a.distanceKm ?? 0) - (b.distanceKm ?? 0) ||
      a.totalPrice - b.totalPrice ||
      a.venue.name.localeCompare(b.venue.name) ||
      a.court.name.localeCompare(b.court.name)
  );

  // The card needs only one public candidate per venue, never a later page of starts.
  // Sorted above by start and then price, so a restricted cheaper court cannot hide it.
  if (venueCard) {
    const first = new Map<number, SearchResult>();
    for (const r of results) if (!first.has(r.venue.id)) first.set(r.venue.id, r);
    return [...first.values()].slice(0, limit);
  }

  // One result per venue per start time — its cheapest court — before the
  // limit, not after. Otherwise a venue with a hundred courts fills every
  // place in the results and the venues around it disappear from the search:
  // adding courts would be a way to the top. The others are counted instead.
  const shown = new Map<string, SearchResult>();
  const fair: SearchResult[] = [];
  for (const r of results) {
    const key = `${r.venue.id}:${r.startMin}`;
    const first = shown.get(key);
    if (first) {
      first.alsoFree++;
      if (r.totalPrice !== first.totalPrice) first.pricesVary = true;
      continue;
    }
    shown.set(key, r);
    fair.push(r);
  }
  // Ordered as asked only now, so each venue and time is still its cheapest court.
  if (input.sort === "nearest" && input.near)
    fair.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || a.venue.id - b.venue.id || a.startMin - b.startMin);
  else if (input.sort === "cheapest")
    fair.sort((a, b) => a.totalPrice - b.totalPrice || a.startMin - b.startMin || (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || a.venue.id - b.venue.id);
  const page = fair.slice(0, limit);

  // Kinds under one heading, for the results shown: each kind at that time as
  // itself, from what was read above (no more queries), in the venue grid's order.
  const headed = new Map<number, { heading: string | null; items: typeof candidates }[]>();
  for (const row of candidates) if (row.heading) headed.set(row.v_id, []);
  for (const venueId of headed.keys())
    headed.set(venueId, groupByHeading(candidates.filter((r) => r.v_id === venueId), (r) => r.heading).filter((g) => g.heading !== null));
  for (const r of page) {
    for (const g of headed.get(r.venue.id) ?? []) {
      const kinds = g.items.map((row) => searchKind(row.id, r.startMin, r.endMin));
      if (kinds.some((k) => k.free)) r.groups.push({ heading: g.heading!, kinds });
    }
  }
  // Who is taking part, where anything shown asks for a sign-off: one query for the page, none otherwise.
  if (input.taking) {
    const asking = page.filter((r) => r.needs || r.groups.some((g) => g.kinds.some((k) => k.needs)));
    if (asking.length > 0) {
      const status = await eligibilityAt({ taking: input.taking, sport: input.sport, date: input.date, venueIds: asking.map((r) => r.venue.id) });
      for (const r of asking) {
        const own = status.lines(r.venue.id, r.needs);
        if (own) r.eligibility = own;
        for (const g of r.groups)
          for (const k of g.kinds) {
            const theirs = status.lines(r.venue.id, k.needs);
            if (theirs) k.eligibility = theirs;
          }
      }
    }
  }
  return page;

  /** One kind from `start` to `end`, by its own rules, places and prices. */
  function searchKind(courtId: number, start: number, end: number): SearchKind {
    const day = days.get(courtId)!;
    const court = day.court;
    const span = { start, end };
    const buffers = policyBuffers(day.policy);
    const occupants = held.get(courtId) ?? [];
    const ahead = minutesUntil(input.date, start, zones.get(court.venueId)!);
    const startsThen =
      start >= day.openMin && end <= day.closeMin && ahead > 0 && ahead >= day.policy.noticeMinutes && startsWithin(day.policy, start, start + 1).length > 0 &&
      (!day.launch || launchOk(day.launch, span));
    const shared = court.capacity > 1;
    return {
      courtId,
      name: court.name,
      free: startsThen && (court.capacity <= 1 || people <= placesPerBooking(court)) && fits(occupants, court.capacity, span, buffers, undefined, placesOn(court)),
      totalPrice: priceBooking({ court, date: input.date, span, rules: rulesOf.get(court.venueId), pricing: day.policy.pricing, at: Date.now(), players: people }).total,
      perPlayer: court.perPlayer === true,
      capacity: court.capacity,
      placesLeft: startsThen && shared ? Math.max(court.capacity - peakPlaces(occupants, occupiedFor(court.capacity, span, buffers)), 0) : null,
      needs: needsOf(day.policy),
      ...(people > 1 && pricedByQuantity(court) ? { forPeople: people } : {}),
    };
  }
}

/**
 * A venue where a search's activity lets people in with no set time on its
 * date (lib/entries.ts, a resource's `entryMode`): nothing to book and no
 * time to choose, so search shows it for the day alone.
 */
export interface WalkInResult {
  locationCredit?: LocationCredit | null;
  venue: { id: number; name: string; area: string; access: Venue["access"] };
  /** How far away, when the search was near somewhere. */
  distanceKm?: number;
  /** The activity as its resource here offers it, for its glyph. */
  sport: Sport;
  /** Its resources taking entries, by name. */
  names: string[];
  /** When it lets people in that day: the earliest opening and latest closing of those resources. */
  openMin: number;
  closeMin: number;
  /** The lowest walk-in price at the desk; null where only members and pass holders come in. */
  price: number | null;
  /** Somebody whose membership, pass or day pass admits them may let themself in. */
  selfCheckIn: boolean;
  /** How full now (the roomiest of them), on the venue's today while it is open; never who is there. */
  level?: Busyness;
  /**
   * The venue's cheapest day pass for this activity that it sells online (`dayPassOffers`), bought on its page's
   * passes; absent where it sells none.
   */
  dayPass?: DayPassOffer;
  /** All matching online day passes, cheapest first; dayPass remains the first for older callers. */
  dayPasses?: DayPassOffer[];
}

/** A day pass a venue sells online, as search shows it beside walking in (lib/pass-products.ts; docs/features/pricing.md#day-passes). */
export interface DayPassOffer {
  productId: number;
  name: string;
  price: number;
  /** Days it may be used in, from the day it is bought, that day included. */
  validDays: number;
}

/**
 * Each venue's day passes that admit on one of these resources and that it sells online now: a product marked
 * a day pass and *Also sold online*, not retired, for the activity of one of the resources or any (as `publicEntries`
 * and the door match a pass), at a venue taking payment online and not private (whose passes are sold only to its list).
 * Only what the venue page's *Passes* already sells: nothing is priced or sold here.
 */
async function dayPassOffers(courts: Map<number, Court[]>): Promise<Map<number, DayPassOffer[]>> {
  const out = new Map<number, DayPassOffer[]>();
  const venueIds = [...courts.keys()];
  if (venueIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT p.id, p.venue_id, p.name, p.price::float AS price, p.valid_days, p.sport FROM pass_products p JOIN venues v ON v.id = p.venue_id
        WHERE p.venue_id IN (${venueIds.map(() => "?").join(",")}) AND p.retired_at IS NULL AND p.sold_online AND p.day_pass
          AND p.kind = 'session' AND p.coach_id IS NULL AND p.scope <> 'resource' AND v.access <> 'private'
        ORDER BY p.price, p.id`
    )
    .all(...venueIds)) as { id: number; venue_id: number; name: string; price: number; valid_days: number; sport: Sport | null }[];
  const { takesPaymentOnline } = await import("./payments");
  const online = new Map<number, boolean>();
  for (const r of rows) {
    if (r.sport && !(courts.get(r.venue_id) ?? []).some((c) => courtOffers(c, r.sport as Sport))) continue;
    if (!online.has(r.venue_id)) online.set(r.venue_id, await takesPaymentOnline(r.venue_id));
    if (online.get(r.venue_id)) {
      const offers = out.get(r.venue_id) ?? [];
      offers.push({ productId: r.id, name: r.name, price: Number(r.price), validDays: r.valid_days });
      out.set(r.venue_id, offers);
    }
  }
  return out;
}

const ROOMIEST: Busyness[] = ["quiet", "filling", "busy", "full"];

/**
 * What a search's activity is like where it looks, whatever is free: whether
 * one booking of it counts people (places on a resource with them, or players
 * on a court priced per player), so the form asks how many; and the venues
 * letting people in with no time asked on the date (`walkIns`), nearest first
 * near somewhere, else by name.
 */
export async function searchShape(
  input: Pick<SearchInput, "sport" | "date" | "area" | "venueIds" | "near" | "courtFilters" | "amenities"> & { limit?: number }
): Promise<{ counted: boolean; walkIns: WalkInResult[]; reached: number; mostPeople: number | null }> {
  const reach = await searchRows(input);
  const offered = reach.map((r) => courtFor(toCourt(r), input.sport));
  const counted = offered.some((c) => placesPerBooking(c) > 1);
  // How many resources of the activity the search reaches at all: none says why nothing was found (DSC-16).
  const reached = reach.length;
  // The most people one booking takes, where every resource reached has places and so a limit (search finds a resource
  // held whole, or one place, for any number of people): null where any has none.
  const mostPeople = offered.length > 0 && offered.every((c) => c.capacity > 1) ? Math.max(...offered.map(placesPerBooking)) : null;
  // Only a resource with places takes entries: a search for courts held whole goes no further.
  const rows = reach.filter((r) => toCourt(r).capacity > 1);
  if (rows.length === 0) return { counted, walkIns: [], reached, mostPeople };
  const days = await courtDays(
    rows.map((r) => courtFor(toCourt(r), input.sport)),
    input.date
  );
  const { entryCount } = await import("./entries");
  const byVenue = new Map<number, WalkInResult>();
  const entryCourts = new Map<number, Court[]>();
  for (const row of rows) {
    const day = days.get(row.id)!;
    if (!day.policy.entryMode || day.court.capacity <= 1 || day.court.classesOnly || day.closed) continue;
    // Closed for the day already (today, after its hours): nobody walks in now.
    if (minutesUntil(input.date, day.closeMin, day.zone) <= 0) continue;
    if (!isBookableDate(input.date, day.zone, Math.min(row.v_ahead ?? MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS))) continue;
    let distanceKm: number | undefined;
    if (input.near) distanceKm = Math.round(distanceM(input.near, { lat: row.v_lat!, lng: row.v_lng! }) / 100) / 10;
    // Open now, on its own today: how full it is, as the venue page says it.
    const openNow = minutesUntil(input.date, day.openMin, day.zone) <= 0 && minutesUntil(input.date, day.closeMin, day.zone) > 0;
    const level = openNow ? (await entryCount({ courtId: row.id, capacity: day.court.capacity })).level : undefined;
    const price = day.policy.entryPrice;
    entryCourts.set(row.v_id, [...(entryCourts.get(row.v_id) ?? []), day.court]);
    const seen = byVenue.get(row.v_id);
    if (!seen) {
      byVenue.set(row.v_id, {
        venue: { id: row.v_id, name: row.v_name, area: row.v_area, access: row.v_access },
        ...(row.v_independent_location ? { locationCredit: locationCredit(storedIndependentLocation(row.v_independent_location)) } : {}),
        ...(distanceKm !== undefined ? { distanceKm } : {}),
        sport: day.court.sport,
        names: [day.court.name],
        openMin: day.openMin,
        closeMin: day.closeMin,
        price,
        selfCheckIn: day.policy.entrySelfCheckIn,
        ...(level ? { level } : {}),
      });
      continue;
    }
    seen.names.push(day.court.name);
    seen.openMin = Math.min(seen.openMin, day.openMin);
    seen.closeMin = Math.max(seen.closeMin, day.closeMin);
    if (price !== null) seen.price = seen.price === null ? price : Math.min(seen.price, price);
    seen.selfCheckIn ||= day.policy.entrySelfCheckIn;
    if (level && (!seen.level || ROOMIEST.indexOf(level) < ROOMIEST.indexOf(seen.level))) seen.level = level;
  }
  const out = [...byVenue.values()];
  out.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || a.venue.name.localeCompare(b.venue.name) || a.venue.id - b.venue.id);
  const walkIns = out.slice(0, Math.min(Math.max(input.limit ?? 60, 1), 200));
  // A day pass sold online beside walking in (the owner's brief of 12 December 2026, item 38).
  const passes = await dayPassOffers(new Map(walkIns.map((w) => [w.venue.id, entryCourts.get(w.venue.id) ?? []])));
  for (const w of walkIns) {
    const offer = passes.get(w.venue.id);
    if (offer?.length) {
      w.dayPass = offer[0];
      w.dayPasses = offer;
    }
  }
  return { counted, walkIns, reached, mostPeople };
}

const DROP_IN_MS = 10 * 60_000;
const dropInCache = new Map<string, { at: number; offer: DropInOffer }>();

/** Where people may walk in, for the front page's *Drop in* (ADR 0096): its activities, and a few places for each day looked at. */
export interface DropInOffer {
  /** The activities some venue lets people walk in for, today or tomorrow, most popular first. */
  sports: Sport[];
  /** A few of those places, today's first; without how full (that changes by the minute, and this is kept ten minutes). */
  places: (Omit<WalkInResult, "level"> & { date: string })[];
}

/**
 * What the front page offers to *Drop in* for: the activities with a resource that lets people in with no set time
 * (its booking rules' `entryMode`), found as court search finds them (`searchShape`), today and else tomorrow, so a
 * venue closed today still counts. Only resources with places can take entries, so only activities somebody offers
 * on one are looked at. Kept ten minutes per set of venues.
 */
export async function dropInOffer(opts: { venueIds?: number[]; places?: number; sport?: Sport; near?: Near } = {}): Promise<DropInOffer> {
  // Near a place (the front page's, chosen by the visitor): within its distance, nearest first. The point is taken to
  // about a hundred metres, so the offers kept for it serve everybody searching from the same spot.
  const near = opts.near ? { lat: Math.round(opts.near.lat * 1000) / 1000, lng: Math.round(opts.near.lng * 1000) / 1000, km: opts.near.km } : undefined;
  const key = `${opts.venueIds ? opts.venueIds.join(",") : "*"}${opts.sport ? `|${opts.sport}` : ""}${near ? `@${near.lat},${near.lng},${near.km}` : ""}`;
  const kept = dropInCache.get(key);
  if (kept && Date.now() - kept.at < DROP_IN_MS) return kept.offer;
  // One activity (the front page scoped to it, B128): the activities as for all, and that activity's own places,
  // looked for as for all, rather than those of the top few for every activity that happen to be it.
  if (opts.sport) {
    const all = await dropInOffer({ venueIds: opts.venueIds });
    const places = all.sports.includes(opts.sport) ? ((await dropInPlaces(opts.sport, opts.venueIds, new Set(), near)) ?? []) : [];
    const offer = { sports: all.sports, places: places.slice(0, opts.places ?? 4) };
    if (dropInCache.size > 500) dropInCache.clear();
    dropInCache.set(key, { at: Date.now(), offer });
    return offer;
  }
  const candidates = await sportsWithPlaces(opts.venueIds);
  const order = candidates.length > 0 ? await activitiesByPopularity({ venueIds: opts.venueIds }) : [];
  const ranked = [...candidates].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));
  const sports: Sport[] = [];
  const places: DropInOffer["places"] = [];
  const seenVenue = new Set<number>();
  for (const sport of ranked) {
    const found = await dropInPlaces(sport, opts.venueIds, seenVenue, near);
    if (found === null) continue;
    sports.push(sport);
    places.push(...found);
  }
  const placeOrder = near
    ? (a: DropInOffer["places"][number], b: DropInOffer["places"][number]) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || a.date.localeCompare(b.date)
    : (a: DropInOffer["places"][number], b: DropInOffer["places"][number]) => a.date.localeCompare(b.date);
  const offer = { sports, places: places.sort(placeOrder).slice(0, opts.places ?? 4) };
  if (dropInCache.size > 500) dropInCache.clear();
  dropInCache.set(key, { at: Date.now(), offer });
  return offer;
}

/**
 * The places letting people in for one activity, today and else tomorrow (`searchShape`, at most six, the nearest near
 * a place), each venue once across the calls sharing `seen`, without how full (it is now's, and the offer is kept ten minutes); null where none
 * lets people in either day.
 */
async function dropInPlaces(sport: Sport, venueIds: number[] | undefined, seen: Set<number>, near?: Near): Promise<DropInOffer["places"] | null> {
  const today = todayISO();
  for (const date of [today, addDays(today, 1)]) {
    const { walkIns } = await searchShape({ sport, date, venueIds, limit: 6, ...(near ? { near } : {}) });
    if (walkIns.length === 0) continue;
    const places: DropInOffer["places"] = [];
    for (const w of walkIns) {
      if (seen.has(w.venue.id)) continue;
      seen.add(w.venue.id);
      const { level: _now, ...rest } = w;
      places.push({ ...rest, date });
    }
    return places;
  }
  return null;
}

/** The activities offered on a resource with places (capacity above one), not only as classes, at venues listed. */
async function sportsWithPlaces(venueIds?: number[]): Promise<Sport[]> {
  if (venueIds && venueIds.length === 0) return [];
  const sql = `SELECT DISTINCT ca.sport FROM court_activities ca JOIN courts c ON c.id = ca.court_id JOIN venues v ON v.id = c.venue_id
    WHERE ${listRule(venueIds)} AND NOT c.classes_only AND c.capacity > 1${venueIds ? ` AND v.id IN (${venueIds.map(() => "?").join(",")})` : ""}`;
  const rows = (await getDb()
    .prepare(sql)
    .all(...(venueIds ?? []))) as { sport: Sport }[];
  return rows.map((r) => r.sport);
}

/** Forgets what `dropInOffer` kept (tests, and a venue changing its entry rules can wait ten minutes). */
export function forgetDropInOffer(): void {
  dropInCache.clear();
}

/**
 * What court time from `span.start` to `span.end` costs at the court's
 * rates, pro rata to the minute (lib/pricing.ts), with none of a policy's
 * pricing rules. A member pays the court's member rate where it has one;
 * where it does not, they pay the public rate, so a venue can discount only
 * some of its courts.
 */
export function computePrice(
  court: Court,
  date: string,
  span: Span,
  /**
   * A member pays the court's member rates; a number is a tier's own price
   * level, that percent of the public price (lib/membership-plans.ts).
   */
  member: MemberPricing = false,
  /** The venue's peak hours and holidays, from `peakRules`. */
  rules: PeakRules = DEFAULT_PEAK,
  /**
   * When the booking is being made, for the venue's last-minute prices. Left
   * out, none apply: what a booking already made cost, or a move.
   */
  at?: number
): number {
  return priceBooking({ court, date, span, member, rules, at }).court;
}

export type { MemberPricing };

/**
 * Whether a membership found by this number counts for a booking made this
 * way. The venue's staff and its own system take the number on their word:
 * they see, or know, the person. Online a number is something anybody can
 * type, so it counts only for the account the membership is linked to, or
 * for the account whose own number it is, proved with a code
 * (lib/phone-check.ts). Without `who` (the system re-pricing what it already
 * holds) it counts.
 */
export async function memberNumberTrusted(phone: string, who?: { userId?: number | null; by?: SignOffChannel }): Promise<boolean> {
  if (!who || (who.by ?? "customer") !== "customer") return true;
  if (!who.userId) return false;
  const row = await getDb()
    .prepare(
      `SELECT 1 AS ok FROM users WHERE id = ? AND verified_phone IS NOT NULL AND phone_key(verified_phone) = phone_key(?)
       UNION ALL
       SELECT 1 FROM memberships WHERE user_id = ? AND phone_key(holder_phone) = phone_key(?)
       LIMIT 1`
    )
    .get(who.userId, phone, who.userId, phone);
  return row !== undefined;
}

export async function memberPricing(
  venueId: number,
  phone: string,
  date?: string,
  /** Who is booking, where a number typed online must be the account's own (above). */
  who?: { userId?: number | null; by?: SignOffChannel }
): Promise<MemberPricing> {
  const m = await activeMembership(venueId, phone, date);
  if (!m) return false;
  if (!(await memberNumberTrusted(phone, who))) return false;
  return m.ratePercent ?? true;
}

/**
 * The price of a booking of a court as its policy prices it: the time (or a
 * fixed price), times the players on a court priced per player, at least the
 * minimum charge, and setup and cleanup fees.
 */
export function quoteBooking(
  court: Court,
  policy: BookingPolicy,
  date: string,
  span: Span,
  member: MemberPricing,
  rules: PeakRules,
  at: number | undefined,
  players = 1,
  /** Sold by the game: how many; priced per game where the policy has a price for one. */
  games: number | null = null
): Quote {
  return priceBooking({ court, date, span, member, rules, pricing: policy.pricing, at, players, games });
}

/**
 * A booking by time on a resource sold by the game, or the other way round:
 * the refusal the customer is told. A class enrolment is the class's.
 */
export function gamesRefusal(policy: BookingPolicy, when: WhenInput, sport: Sport): Refusal | null {
  if (soldByGame(policy) && when.games === undefined) return refuse("GAMES_NEEDED", { sport: activityName(sport), max: policy.maxGames });
  if (!soldByGame(policy) && when.games !== undefined) return refuse("GAMES_NOT_HERE");
  return null;
}

export { hasMemberRate } from "./pricing";

/**
 * What a booking would cost, before it is made: the price as the booking
 * would be priced now (member rates for a member's number, last-minute
 * prices), with its lines, and whether the court's policy allows that time.
 * Whether it is free is the booking's to find out.
 */
export async function quoteFor(input: {
  courtId: number;
  date: string;
  phone?: string | null;
  players?: number;
  /** The activity, on a court that offers several; its main one if not said. */
  sport?: Sport;
  /** Who is asking, online: a member's price only for the account's own proved or linked number. */
  userId?: number | null;
  by?: SignOffChannel;
  /**
   * Who takes part, where the booking names people (checked by the caller as
   * the booking route checks them): priced as the booking would be, each
   * member's own place at the member's price where their benefit is for
   * their place alone (lib/entitlements.ts `memberPrices`).
   */
  people?: { participants: { id: number }[]; customerTakesPart: boolean };
} & WhenInput): Promise<{ ok: true; span: Span; quote: Quote; allowed: true } | { ok: true; span: Span; quote: Quote; allowed: false; refusal: Refusal } | Refusal> {
  const found = await getCourt(input.courtId);
  if (!found) return refuse("COURT_NOT_FOUND");
  if (found.retiredAt) return refuse("COURT_RETIRED", { court: found.name });
  if (input.sport !== undefined && !courtOffers(found, input.sport)) return refuse("SPORT_NOT_HERE", { sport: activityName(input.sport) });
  const court = courtFor(found, input.sport ?? found.sport);
  if (!isValidDateString(input.date)) return refuse("NO_HOURS");
  const day = await courtDay(court, input.date);
  const players = Math.min(Math.max(1, input.players ?? 1), placesPerBooking(court));
  const wrongUnit = gamesRefusal(day.policy, input, court.sport);
  if (wrongUnit) return wrongUnit;
  const asked = spanFor(input, day.policy, players);
  if (!asked.ok) return asked;
  const span = asked.span;
  const games = input.games ?? null;
  const rules = await peakRules(court.venueId);
  let quote: Quote;
  if (input.people && input.phone) {
    // As the booking will be priced: by who takes part, each membership by its scope.
    const members = await memberPrices({
      venueId: court.venueId,
      court,
      booker: { phone: input.phone, userId: input.userId, ...(input.by ? { by: input.by } : {}) },
      participants: input.people.participants,
      customerTakesPart: input.people.customerTakesPart || input.people.participants.length === 0,
      date: input.date,
    });
    const now = Date.now();
    quote = quoteBooking(court, day.policy, input.date, span, members.booking?.level ?? false, rules, now, players, games);
    const off = roundMoney(
      members.places.reduce(
        (s, p) => s + Math.max(0, roundMoney((quote.court - quoteBooking(court, day.policy, input.date, span, p.level, rules, now, players, games).court) / players)),
        0
      )
    );
    if (off > 0) quote = { ...quote, court: roundMoney(quote.court - off), total: roundMoney(quote.total - off) };
  } else {
    const member = input.phone ? await memberPricing(court.venueId, input.phone, input.date, input.by ? { userId: input.userId, by: input.by } : undefined) : false;
    quote = quoteBooking(court, day.policy, input.date, span, member, rules, Date.now(), players, games);
  }
  const breaches = policyBreaches(day.policy, span, day, minutesUntil(input.date, span.start, day.zone));
  if (day.closed) return { ok: true, span, quote, allowed: false, refusal: refuse("VENUE_CLOSED") };
  if (breaches.length > 0) return { ok: true, span, quote, allowed: false, refusal: breachRefusal(day.policy, span, breaches[0], day.launch) };
  // Somebody qualified on shift for the whole of it, where the activity asks for one (lib/rosters.ts): the quote says so as the booking would.
  const bare = await supervisionRefusal({ venueId: court.venueId, courtId: court.id, sport: court.sport, date: input.date, span, zone: day.zone });
  if (bare) return { ok: true, span, quote, allowed: false, refusal: bare };
  return { ok: true, span, quote, allowed: true };
}

export function randomCode(prefix: string): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = prefix;
  // Unpredictable: a code and a phone number together unlock a booking.
  for (let i = 0; i < 6; i++) code += chars[randomInt(chars.length)];
  return code;
}

const generateCode = () => randomCode("MS-");
const generateSeriesCode = () => randomCode("SR-");

export type CreateBookingResult =
  | { ok: true; booking: Booking }
  | Refusal;

/** Bounded retries when two requests race for the same place. */
const MAX_SEAT_RETRIES = 5;

export interface SeriesSkip {
  date: string;
  reason: string;
}

export type CreateSeriesResult =
  | {
      ok: true;
      bookings: Booking[];
      skipped: SeriesSkip[];
      seriesCode: string | null;
      /** The court's rules staff went past, to be recorded (lib/activity.ts). */
      overrides?: PolicyBreach[];
    }
  | Refusal;

/** Who is booking, where staff book outside a court's policy. */
export interface StaffOverride {
  /** Go past the court's booking policy (starts, lengths, hours, notice, the booking window). Never past what is claimed. */
  override: boolean;
}

export async function createBooking(
  input: {
    courtId: number;
    date: string;
    name: string;
    phone: string;
    email?: string;
    userId?: number;
    players?: number;
    /** The activity, on a court that offers several; its main one if not said. */
    sport?: Sport;
    staff?: StaffOverride;
    /** Who is booking (createBookingSeries). */
    by?: SignOffChannel;
    /** Who takes part, where that is not (only) the customer (createBookingSeries). */
    participants?: { id: number; name: string }[];
    customerTakesPart?: boolean;
    addedBy?: { userId?: number | null; adminId?: number | null };
    /** Whose guest, where staff or the venue's API key book a member's or resident's guest (createBookingSeries). */
    guestOf?: number;
    /** A manager's override of an advisory launch or tide window (createBookingSeries; lib/window-overrides.ts). */
    windowOverride?: WindowOverrideRecord;
    /** Made through a test key: a test booking (createBookingSeries). */
    test?: boolean;
    /** Where it came from (createBookingSeries). */
    source?: BookingSource;
  } & WhenInput
): Promise<CreateBookingResult> {
  const result = await createBookingSeries({ ...input, weeks: 1 });
  if (!result.ok) return result;
  return { ok: true, booking: result.bookings[0] };
}

/** Why a week of a series is skipped, for the line saying so. */
function launchWhy(code: ReturnType<typeof launchRefusal>["code"]): string {
  return code === "TIDE_NO_DATA" ? "no tide data" : code === "LAUNCH_RETURN" ? "back after the last return" : "outside the launch window";
}

/** The refusal for a span outside a day's launch window, under the code the page translates. */
export function launchRefused(span: Span, launch?: LaunchDay | null): Refusal {
  if (!launch) return refuse("LAUNCH_CLOSED");
  const why = launchRefusal(launch, span);
  return { ...refuse(why.code, why.vars as Record<string, string | number>), strength: launch.strength };
}

/** A broken rule said as the customer is told, under the code the page translates. */
function breachRefusal(policy: BookingPolicy, span: Span, breach: PolicyBreach, launch?: LaunchDay | null): Refusal {
  const length = span.end - span.start;
  if (breach === "LENGTH" && !policy.lengths && length > policy.maxLength) return refuse("MAX_HOURS", { max: hoursOf(policy.maxLength) });
  if (breach === "LENGTH" && !policy.lengths && length < policy.minLength) return refuse("MIN_HOURS", { min: hoursOf(policy.minLength) });
  if (breach === "HOURS") return refuse("HOURS_OUTSIDE_OPENING");
  if (breach === "CLOCK") return refuse("CLOCK_CHANGE");
  // Outside the launch or tide window, said as the window is: closed that day, no tide data, or back too late (ADR 0037).
  if (breach === "WINDOW") return launchRefused(span, launch);
  // Checked apart from the court's rules, by who is booking (createBookingSeries).
  if (breach === "SIGN_OFF" || breach === "MEMBERSHIP") throw new Error("A sign-off or a membership is not one of the court's time rules.");
  const code = ({ START: "POLICY_START", LENGTH: "POLICY_LENGTH", NOTICE: "POLICY_NOTICE" } as const)[breach];
  return refuse(code, { rule: breachMessage(policy, breach) });
}

/**
 * Book a court for a time, weekly for `weeks` weeks. With `skipConflicts`,
 * weeks something else holds are skipped and reported; otherwise any clash
 * fails the whole series.
 *
 * The court's booking policy says what may be asked for; the database says
 * whether it is free. Each week's booking and its claims are written under
 * a savepoint, and the claims' constraints refuse anything that overlaps
 * what is there (lib/claims.ts), so the check that decides is the write
 * itself, not a read before it.
 */
export async function createBookingSeries(
  input: {
    courtId: number;
    date: string;
    weeks: number;
    name: string;
    phone: string;
    email?: string;
    userId?: number;
    skipConflicts?: boolean;
    /** Set when this booking is an enrolment: it holds a place in the class, which holds the court. */
    classId?: number;
    /** The waiting-list offer this booking claims: its own hold is let go for it. */
    waitlistId?: number;
    /**
     * The approval request this booking is made for (lib/approvals.ts): its
     * hold on the slot is let go for it. With `assessment`, the booking is the
     * session at which staff do the request's in-person step, so it is not
     * held to the sign-off the request is for. Set only by lib/approvals.ts,
     * never from a request's body.
     */
    approval?: { id: number; assessment: boolean };
    /**
     * Who takes part, where the signed-in adult books for somebody they
     * manage (lib/managed-people.ts): the sign-off checked is that person's
     * alone. Set by callers that checked the person is the account's own.
     * The same as `participants` with one.
     */
    participant?: { id: number; name: string };
    /**
     * Who takes part, where that is not (only) the customer: each a
     * participant (lib/participants.ts) the caller checked may be booked for
     * by whoever is booking (a guardian online, the venue's staff for one it
     * knows). Each takes a place and is checked on their own eligibility;
     * the customer takes one too only with `customerTakesPart`. Recorded in
     * `booking_participants`, the one record of who takes part.
     */
    participants?: { id: number; name: string }[];
    customerTakesPart?: boolean;
    /** Who put the participants on it, for the record: the account, or staff. */
    addedBy?: { userId?: number | null; adminId?: number | null };
    /**
     * How many: players on a court priced per player, or places on a shared
     * facility (people on a gym floor, kayaks from a fleet).
     */
    players?: number;
    /** The activity booked: one the court offers; its main one if not said. */
    sport?: Sport;
    staff?: StaffOverride;
    /**
     * Who is booking, for checks that depend on who is in front of whom
     * (sign-offs, lib/sign-offs.ts): the customer online (the default), the
     * venue's staff, or the venue's own system through its API key.
     */
    by?: SignOffChannel;
    /**
     * A manager's override of the venue's policies that let this booking
     * through (lib/policy-overrides.ts), authorised by the counter's route:
     * written with each booking, in its transaction.
     */
    policyOverride?: PolicyOverrideRecord;
    /**
     * A manager's override of an advisory launch or tide window (lib/window-overrides.ts), authorised by the counter's route:
     * the booking is made outside its day's window and the override is written with it, in its transaction. A hard
     * window, and every other refusal, still refuses.
     */
    windowOverride?: WindowOverrideRecord;
    /**
     * The path the booking is made on, kept with it (`bookings.made_on`):
     * `by` where not said. The limit on online bookings without an account
     * does not count the counter's (lib/limits.ts `guestSurge`).
     */
    madeOn?: SignOffChannel;
    /**
     * Made through a test key (migration 0380): a test booking as one made before the venue went live is (lib/test-bookings.ts), marked
     * as it is written so nothing written with it treats it as real; at a draft venue every booking is one anyway (migration 0254).
     */
    test?: boolean;
    /**
     * The host's entry on the venue's list, where staff or the venue's API
     * key booked the person as a member's or resident's guest
     * (lib/guest-invites.ts `registerGuest`), kept as `bookings.guest_of_entry`.
     */
    guestOf?: number;
    /**
     * Where the booking came from (lib/booking-source.ts, migration 0386): an online booking's, checked by
     * `onlineSource`, or an import's `other`. The counter's and the API's are set by who is booking (`sourceFor`),
     * whatever is given here; `other` where nothing is.
     */
    source?: BookingSource;
  } & WhenInput,
  attempt = 0
): Promise<CreateSeriesResult> {
  const { courtId, date, weeks, name, phone, email, userId } = input;
  // The name and email kept are bounded on every path that books (lib/contact-fields.ts).
  const unkept = nameRefusal(name, false) ?? emailRefusal(email, false);
  if (unkept) return unkept;
  const skipConflicts = (input.skipConflicts ?? false) && weeks > 1;
  const override = input.staff?.override === true;
  // Who takes part: the participants named, and the customer where they take a place too (or nobody else is named).
  const named = input.participants ?? (input.participant ? [input.participant] : []);
  if (new Set(named.map((p) => p.id)).size !== named.length) return refuse("PLAYERS_RANGE", { max: named.length });
  const customerPlays = named.length === 0 || input.customerTakesPart === true;
  const persons = named.length + (customerPlays && named.length > 0 ? 1 : 0);

  const found = await getCourt(courtId);
  if (!found) return refuse("COURT_NOT_FOUND");
  // A retired court is off sale for good, on every path that books, the counter's too (lib/court-retirement.ts); the
  // database refuses its claim as well, for a booking that read the court just before it was retired.
  if (found.retiredAt) return refuse("COURT_RETIRED", { court: found.name });
  // The court as offered for what is being booked: its rules and rates for that.
  if (input.sport !== undefined && !courtOffers(found, input.sport)) return refuse("SPORT_NOT_HERE", { sport: activityName(input.sport) });
  const court = courtFor(found, input.sport ?? found.sport);
  // How many: places on a shared facility, players on a court priced per player; else one booking, whoever plays.
  const mostPlayers = placesPerBooking(court);
  // Places sold one by one: each person named takes one.
  const players = mostPlayers > 1 && !input.classId ? (input.players ?? Math.max(1, persons)) : 1;
  if (!Number.isInteger(players) || players < 1 || players > mostPlayers) return refuse("PLAYERS_RANGE", { max: mostPlayers });
  if (mostPlayers > 1 && !input.classId && players < persons) return refuse("PLAYERS_RANGE", { max: mostPlayers });
  // Where it came from, written with each week's booking (lib/booking-source.ts).
  const source = sourceFor(input.madeOn ?? input.by ?? "customer", input.source);
  // As many weeks as the venue allows (eight unless it says), staff too.
  const weeksAllowed = await seriesWeeks(court.venueId);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > weeksAllowed)
    return refuse("WEEKS_RANGE", { max: weeksAllowed });
  if (!isValidDateString(date)) return refuse("NO_HOURS");
  const day = await courtDay(court, date);
  const { policy, zone } = day;
  // As far ahead as the venue takes bookings at all; who may book how far is lib/house-rules.ts.
  // A class the venue has put in the diary can be joined whenever it is (a term runs past the window).
  if (!input.classId && !override && !isBookableDate(date, zone, await venueAheadDays(court.venueId)))
    return refuse("DATE_OUT_OF_WINDOW_FIRST");
  // Sold by the game, a number of games; by time, a time (a class's place is the class's).
  if (!input.classId) {
    const wrongUnit = gamesRefusal(policy, input, court.sport);
    if (wrongUnit) return wrongUnit;
  }
  const asked = spanFor(input, policy, players);
  if (!asked.ok) return asked;
  const span = asked.span;
  const games = input.classId ? null : (input.games ?? null);
  // A lane given on arrival: the lane claimed is provisional, never named to the customer before check-in (lib/lanes.ts).
  const laneOnArrival = !input.classId && policy.laneOnArrival;
  // Closed that day (a closure, or a weekday it never opens) says so, rather than "outside the hours".
  if (day.closed && !input.classId) return refuse("VENUE_CLOSED");
  // The court's rules: customers keep to them; staff allowed to may go past them, and it is recorded.
  const allBreaches = input.classId ? [] : policyBreaches(policy, span, day, minutesUntil(date, span.start, zone));
  // An advisory launch or tide window is the venue's own judgement: a manager's override with a reason goes past it (ADR 0046, which
  // supersedes ADR 0037's F1). A hard one never is; the answer then says so.
  const windowPast = allBreaches.includes("WINDOW") && mayGoPastWindow(input.windowOverride, day.launch);
  if (allBreaches.includes("WINDOW") && input.windowOverride && day.launch?.strength === "hard") return refuse("SAFE1_WINDOW_HARD");
  const breaches = windowPast ? allBreaches.filter((b) => b !== "WINDOW") : allBreaches;
  // A change of the clocks is no rule a manager can waive: the booking would mean two moments, or none.
  if (breaches.includes("CLOCK")) return breachRefusal(policy, span, "CLOCK");
  if (breaches.length > 0 && !override) return breachRefusal(policy, span, breaches[0], day.launch);
  // A window the override does not reach (none asked, or not a manager's to go past) still refuses, whatever the court's rules allow.
  if (breaches.includes("WINDOW")) return breachRefusal(policy, span, "WINDOW", day.launch);
  if (minutesUntil(date, span.start, zone) <= 0) return refuse("SLOT_PAST");
  // A studio run as classes is booked through its classes; the venue's staff may still hire the room out.
  if (court.classesOnly && !input.classId && (input.by ?? "customer") === "customer" && !override) return refuse("CLASSES_ONLY", { sport: activityName(court.sport) });
  // An activity that needs a staff sign-off or a certification first (a belay
  // check, a range briefing; lib/sign-offs.ts), good until the last week
  // booked. Online it must be the customer's own; a manager going past the
  // rules may book without one, and it is recorded as an override. On an
  // unmanned resource that opens no door: the door code still waits for the
  // person's own sign-off (`accessCodeFor`), a safety prerequisite no
  // override goes past (ADR 0026).
  let signOffNeed: "certification" | "any" | null =
    input.classId || input.approval?.assessment ? null : policy.certification ? "certification" : policy.signOff ? "any" : null;
  // And at a time the door is the way in (an unmanned resource outside staffed hours), the door asks the same of everybody
  // (`accessCodeFor`): the customer learns it now, not at the door with the money taken (ADR 0058). A staffed time keeps its flow.
  if (signOffNeed === null && !input.classId && !input.approval && (await opensByDoor(found, span.start, span.end)))
    signOffNeed = await signOffNeeded(found, found.venueId, input.sport ?? found.sport);
  if (signOffNeed) {
    const channel = input.by ?? "customer";
    // Everybody taking part, each on their own: the customer's own, and each participant's.
    // The first without one is named, so a guardian ticking several knows whom it is for.
    let lacking: { name: string | null } | null = null;
    for (const who of [...(customerPlays ? [null] : []), ...named]) {
      const holds = await signOffHolds({
        venueId: court.venueId,
        sport: court.sport,
        until: addDays(date, 7 * (weeks - 1)),
        phone,
        userId,
        channel,
        need: signOffNeed,
        participant: who ? who.id : null,
      });
      if (!holds) {
        lacking = { name: who ? who.name : null };
        break;
      }
    }
    const held = lacking === null;
    if (lacking && !override) return signOffRefusal(signOffNeed, activityName(court.sport), lacking.name);
    if (!held) breaches.push("SIGN_OFF");
    // One person's sign-off is for one person: places for others are booked where staff see them.
    if (held && channel === "customer" && players > Math.max(1, persons) && !override) return refuse("SIGN_OFF_EACH", { sport: activityName(court.sport) });
  }
  // A place on a members' session is each person's own to hold (lib/entitlements.ts, ADR 0025): a
  // participant needs their own membership or a family one naming them, and the customer taking a
  // place their own (or a place on the venue's list), valid on every week booked, not just today.
  // Eligibility, which no override goes past, a manager's going past the court's rules included
  // (the owner's decision of 28 October 2026; ADR 0026): sell the membership instead.
  const membersAsk = {
    venueId: court.venueId,
    court,
    classId: input.classId ?? null,
    participants: named,
    customer: customerPlays ? { phone, userId: userId ?? null, ...(input.by ? { by: input.by } : {}) } : null,
    dates: Array.from({ length: weeks }, (_, w) => addDays(date, 7 * w)),
  };
  const notMember = await membersOnlyRefusal(membersAsk);
  if (notMember) return notMember;

  const db = getDb();
  const seriesCode = weeks > 1 ? generateSeriesCode() : null;
  // Member rates are decided per session, against the date that session falls
  // on: a membership that lapses part-way through a weekly series discounts
  // the weeks it covers and no more.
  // Online (`by: "customer"`, as the booking route says) a member's number counts only when it is the account's own, proved or linked.
  // A membership prices a booking its member takes part in, by the scope of its
  // benefit (lib/entitlements.ts `memberPrices`): the whole booking, or only its
  // members' own places on a session priced by the place. One made only for
  // others who are not members (a parent booking their children) is at the
  // public rate, whoever's number it is on (docs/features/pricing.md#memberships-and-member-rates).
  const membersOn = (weekDate: string) =>
    memberPrices({
      venueId: court.venueId,
      court,
      booker: { phone, userId, ...(input.by ? { by: input.by } : {}) },
      participants: named,
      customerTakesPart: customerPlays,
      date: weekDate,
    });
  const rules = await peakRules(court.venueId);
  // A last-minute price is for time nobody wanted, not for a number that
  // cancelled at this venue on this day and is booking again at the lower price.
  const cancelledHere = rules.lastMinute
    ? await db
        .prepare(
          `SELECT 1 FROM bookings b JOIN courts c ON c.id = b.court_id
            WHERE c.venue_id = ? AND b.date = ? AND b.status = 'cancelled' AND b.phone_key = phone_key(?) LIMIT 1`
        )
        .get(court.venueId, date, phone)
    : undefined;
  const bookedAt = cancelledHere ? undefined : Date.now();
  const buffers = policyBuffers(policy);
  const offer = input.waitlistId;
  // A resource with a launch or tide window: each week's own window is checked, as the first week's is above (ADR 0037).
  const windowed = !input.classId && weeks > 1 && ((await rulesForCourts([court.id])).get(court.id) ?? []).length > 0;

  /** What holds the court that week, said as the customer is told. */
  const reasonFor = async (weekDate: string): Promise<string> => {
    const held = (await occupantsOn([court], weekDate, zone)).get(court.id)!;
    const why = whyTaken(
      held,
      court,
      span,
      buffers,
      (o) => (o.waitlistId !== null && o.waitlistId === offer) || (input.approval !== undefined && o.approvalId === input.approval.id),
      players
    );
    if (why?.why === "class") return "reserved for a class";
    if (why?.why === "blocked") return "closed for maintenance";
    return court.capacity > 1 ? "fully booked" : "already booked";
  };

  // The court's rules a later week went past, where staff may (recorded as overrides).
  const laterBreaches: PolicyBreach[] = [];
  try {
    const result = await withTransaction(async () => {
      // Ids only: each booking is read back once the transaction has committed.
      // Reading them here, by id, put every booking at the same moment on the
      // same index page as every other, and Postgres stopped some (B13).
      const bookingIds: number[] = [];
      const skipped: SeriesSkip[] = [];
      let missing: Refusal | null = null;
      let supervisionSkips = 0;
      laterBreaches.length = 0;
      // Asked again in the booking's own transaction: a membership suspended, cancelled or ended while this
      // booking was being made is either seen here, or sees this booking when it flags its bookings
      // (lib/membership-suspensions.ts, lib/membership-flags.ts): the transactions are serializable, so never neither.
      const lapsed = await membersOnlyRefusal(membersAsk);
      if (lapsed) throw new MembershipLapsed(lapsed);
      // The cancellation terms in force now are the terms of every booking made here (ADR 0069, DEC-09): read in this transaction, once,
      // so a policy edit committing at the same moment is wholly before or wholly after it (never a mix), and a series' weeks all carry
      // what the customer was shown when they booked it.
      const termsKept = await (await import("./booking-terms")).cancelTermsSnapshot(court.venueId, court.sport);
      // The court as it is now: its own hours and rates set from a date, which the one read above may be older than.
      const liveFound = await getCourt(courtId);
      if (!liveFound) throw new MembershipLapsed(refuse("COURT_NOT_FOUND"));
      const liveCourt = courtFor(liveFound, input.sport ?? liveFound.sport);
      // The offer being claimed holds the time for this booking: let it go first.
      if (offer) await release({ kind: "offer", waitlistId: offer });
      // So does an approval request's hold on the slot it asked for.
      if (input.approval) await release({ kind: "approval", approvalId: input.approval.id });
      for (let week = 0; week < weeks; week++) {
        const weekDate = addDays(date, week * 7);
        let reason: string | null = null;
        // A manager's override of an advisory window, where this week is outside its day's window (ADR 0046): recorded with the booking.
        let windowWent: { code: WindowCode; day: LaunchDay } | null = week === 0 && windowPast && day.launch ? { code: launchRefusal(day.launch, span).code, day: day.launch } : null;
        // Asked in this transaction, for every week including the first: a day closed while this booking was being made is
        // either seen here, or sees this booking when it reads what is booked (closeVenueDay): never neither.
        if ((week > 0 || !input.classId) && (await getVenueClosure(court.venueId, weekDate)) !== null) {
          if (week === 0) throw new MembershipLapsed(refuse("VENUE_CLOSED"));
          reason = "venue closed";
        }
        // Each later week keeps to the hours, the closed weekdays and the court's rules in force on its own date, as its
        // price is its own (ADR 0027): a change from a later date reaches the weeks that fall after it.
        let weekOverridden = false;
        // The first week too, in this transaction and from the court as it is now (ADR 0069, B14): the hours and rules it was checked
        // against above are read before this transaction, so a manager narrowing them in between either is seen here, or sees this booking
        // when the edit reads what is booked (updateVenue, setHoursChange, updatePolicyKeepingBookings): the transactions are
        // serializable, so never neither. Nothing a manager's override goes past: a closed day or a changed clock is still refused.
        if (!reason && !input.classId) {
          const that = await courtDay(liveCourt, weekDate);
          if (week === 0 && that.closed) throw new MembershipLapsed(refuse("VENUE_CLOSED"));
          const out = policyBreaches(that.policy, span, that, minutesUntil(weekDate, span.start, that.zone)).filter((b) => b !== "NOTICE" && b !== "WINDOW");
          if (week === 0 && out.includes("CLOCK")) throw new MembershipLapsed(breachRefusal(that.policy, span, "CLOCK"));
          if (week === 0 && out.length > 0 && !override) throw new MembershipLapsed(breachRefusal(that.policy, span, out[0], that.launch));
          if (out.includes("CLOCK")) reason = "the clocks change that day";
          else if (out.length > 0 && !override) reason = out.includes("HOURS") ? "outside the opening hours" : "outside the court's booking rules";
          else if (out.length > 0) {
            weekOverridden = true;
            for (const b of out) if (!laterBreaches.includes(b)) laterBreaches.push(b);
          }
        }
        if (!reason && week > 0 && windowed) {
          const that = (await courtDay(liveCourt, weekDate)).launch;
          if (that && !launchOk(that, span)) {
            const why = launchRefusal(that, span).code;
            if (mayGoPastWindow(input.windowOverride, that)) windowWent = { code: why, day: that };
            else reason = launchWhy(why);
          }
        }
        const members = await membersOn(weekDate);
        const member: MemberPricing = members.booking?.level ?? false;
        const quote = quoteBooking(court, policy, weekDate, span, member, rules, bookedAt, players, games);
        // A member's own place at the member's price, the others' at the public one: each place's share of the court time.
        // (A class is priced at the class's rate instead.)
        const memberPlaces = input.classId
          ? []
          : members.places
              .map((p) => ({
                ...p,
                amount: roundMoney((quote.court - quoteBooking(court, policy, weekDate, span, p.level, rules, bookedAt, players, games).court) / players),
              }))
              .filter((p) => p.amount > 0);
        const placeOff = roundMoney(memberPlaces.reduce((s, p) => s + p.amount, 0));
        let bookingId: number | null = null;
        if (!reason) {
          try {
            bookingId = await withTransaction(async () => {
              // Somebody qualified on shift for the whole of it, where the activity here asks for one (lib/rosters.ts):
              // asked in this transaction, under the roster's lock. An enrolment is the class's, checked when it was made.
              if (!input.classId) {
                const bare = await supervisionRefusal({ venueId: court.venueId, courtId: court.id, sport: court.sport, date: weekDate, span, zone });
                if (bare) throw new SupervisorMissing(bare);
              }
              const bookingCode = generateCode();
              const id = (await db
                .prepare(
                  `INSERT INTO bookings (code, court_id, sport, date, start_min, end_min, starts_at, ends_at, name, phone, email, total_price,
                     fee_amount, user_id, series_code, check_in_token, class_id, players, policy_override, last_minute, made_on, guest_of_entry,
                     games, lane_on_arrival, cancel_terms, test, lights_fee, lights_from_min, came_from, campaign_tag)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?) RETURNING id`
                )
                .get(
                  bookingCode, courtId, court.sport, weekDate, span.start, span.end,
                  instantOf(weekDate, span.start, zone).toISOString(), instantOf(weekDate, span.end, zone).toISOString(),
                  name, phone, email ?? null, roundMoney(quote.total - placeOff), quote.fees,
                  userId ?? null, seriesCode, randomBytes(16).toString("hex"),
                  input.classId ?? null, players, breaches.length > 0 || weekOverridden,
                  quote.total < quoteBooking(court, policy, weekDate, span, member, rules, undefined, players, games).total ? 1 : 0,
                  input.madeOn ?? input.by ?? "customer", input.guestOf ?? null,
                  games, laneOnArrival, termsKept ? JSON.stringify(termsKept) : null, input.test === true,
                  // Its lights (lib/pricing.ts), kept apart inside the price: their own line, never discounted.
                  input.classId ? 0 : quote.lights,
                  !input.classId && quote.lights > 0 ? (ratesOn(court, weekDate).lights?.fromMin ?? null) : null,
                  // Where it came from (lib/booking-source.ts): the counter's and the API's by who is booking.
                  source.channel, source.tag
                )) as { id: number };
              // A booking whose confirmation is owed (made through the booking route) is found again if the server stops before it is written (lib/notices-owed.ts).
              await noticeOwed(id.id, "booking_confirmed");
              // Linked to the attempt key this request holds, with the booking or not at all; refused where a retry took the key over (B124).
              await attemptMade(id.id, weekDate);
              // Who takes part, where that is somebody other than (or as well as) the customer.
              await placeParticipants(id.id, {
                participants: named,
                customerTakesPart: customerPlays,
                customerName: name,
                addedBy: input.addedBy ?? { userId: userId ?? null },
              });
              // A manager's override of the venue's policies, kept with the booking it let through, or neither is.
              if (input.policyOverride) await recordOverrides(id.id, input.policyOverride);
              // A manager's override of an advisory window, with its reason, in this same transaction (lib/window-overrides.ts).
              if (windowWent && input.windowOverride)
                await recordWindowOverride(input.windowOverride, {
                  code: windowWent.code,
                  action: "booked",
                  courtId,
                  date: weekDate,
                  span,
                  day: windowWent.day,
                  booking: { id: id.id, code: bookingCode },
                  who: name,
                });
              // Each member's own place at the member's price, kept per place (lib/entitlements.ts).
              if (memberPlaces.length > 0) {
                const places = await placeRows(id.id);
                for (const p of memberPlaces) {
                  const place = places.find((x) => (p.participantId === null ? x.customer : x.participantId === p.participantId));
                  if (!place) continue;
                  await db
                    .prepare("INSERT INTO place_benefits (booking_id, place_id, participant_id, kind, membership_id, amount) VALUES (?, ?, ?, 'membership', ?, ?)")
                    .run(id.id, place.placeId, p.participantId, p.membershipId, p.amount);
                }
              }
              // An enrolment holds a place in its class; the class holds the court.
              if (!input.classId) {
                await claim({ court, source: { kind: "booking", bookingId: id.id }, date: weekDate, span, zone, places: players, ...claimBuffers(policy) });
                // Who is on shift, kept with the booking whatever the roster does afterwards (a coach's lock comes after the court's).
                await recordSupervisors({ session: { kind: "booking", id: id.id }, venueId: court.venueId, courtId: court.id, sport: court.sport, date: weekDate, span, zone });
              }
              return id.id;
            });
          } catch (err) {
            if (err instanceof SupervisorMissing) {
              // One booking says so as the customer is told; a week of a series is named with the role missing, and skipped if the customer said so.
              if (weeks === 1) throw err;
              missing ??= err.refusal;
              reason = `no ${String(err.refusal.vars?.role ?? "supervisor").replace(/:/g, " ")} rostered`;
              supervisionSkips++;
            } else {
              if (!isConflict(err)) throw err;
              reason = await reasonFor(weekDate);
            }
          }
        }
        if (reason || bookingId === null) {
          if (!skipConflicts) throw new Error(`CONFLICT:${weekDate}:${reason}`);
          skipped.push({ date: weekDate, reason: reason ?? "already booked" });
          continue;
        }
        bookingIds.push(bookingId);
      }
      // Every week refused for want of a supervisor says so, rather than that they were all taken.
      if (bookingIds.length === 0 && missing && supervisionSkips === skipped.length) throw new SupervisorMissing(missing);
      if (bookingIds.length === 0) throw new Error("ALL_CONFLICT");
      return { bookingIds, skipped };
    });
    const bookings: Booking[] = [];
    for (const id of result.bookingIds) bookings.push((await getBookingById(id))!);
    const overrides = [...new Set([...breaches, ...laterBreaches])];
    return { ok: true, bookings, skipped: result.skipped, seriesCode, ...(overrides.length > 0 ? { overrides } : {}) };
  } catch (err: unknown) {
    if (err instanceof MembershipLapsed) return err.refusal;
    if (err instanceof SupervisorMissing) return err.refusal;
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("CONFLICT:")) {
      const [, conflictDate, reason] = message.split(":");
      return {
        ok: false,
        error:
          weeks > 1
            ? `${conflictDate} is unavailable (${reason}). Enable "skip unavailable weeks" or pick another slot.`
            : reason === "closed for maintenance"
              ? "One or more of those slots is closed for maintenance. Please pick again."
              : reason === "fully booked"
                ? "That session filled up while you were booking. Please pick another time."
                : reason === "reserved for a class"
                  ? "That time is reserved for a class. Enrol in the class instead."
                  : "One or more of those slots was just booked by someone else. Please pick again.",
      };
    }
    if (message === "ALL_CONFLICT") {
      return refuse("SERIES_ALL_TAKEN");
    }
    if (isUniqueViolation(err, "bookings")) {
      // Astronomically rare code collision — one retry is plenty.
      if (attempt < MAX_SEAT_RETRIES) return await createBookingSeries(input, attempt + 1);
      throw err;
    }
    // Inside a group booking the group's transaction is the one that retries and answers.
    if (isBusy(err)) return refuse("BUSY");
    throw err;
  }
}

/** A membership that stopped covering somebody while their booking was being made: its refusal, out of the transaction. */
class MembershipLapsed extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.error);
  }
}

/** Nobody qualified rostered for the whole of a session (lib/rosters.ts `supervisionRefusal`): its refusal, out of the transaction that was making it. */
class SupervisorMissing extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.error);
  }
}

/** What cancelling one week of a series would do, shown before it is done. */
export interface SeriesWeek {
  code: string;
  date: string;
  startHour: number;
  endHour: number;
  /**
   * `free`: inside the free-cancellation window; `late`: past it, where the
   * venue lets late cancels go for a share; `stays`: past it where the venue
   * does not, or with kit still out on it.
   */
  outcome: "free" | "late" | "stays";
  /** What the venue keeps of what was paid, as a percentage, on a late cancel. */
  keptPercent: number | null;
  /** Paid for it so far (or its deposit), less shares players paid. */
  paid: number;
  /** Goes back on cancelling. */
  refund: number;
  /** Kept by the venue on cancelling. */
  kept: number;
  /** Still to pay where it stays booked. */
  owed: number;
  /** A late cancel of a week never paid counts towards the venue's strikes. */
  strike: boolean;
  /** Why it stays: the cutoff, kit on hire, or they have arrived for it (staff decide). */
  reason?: "cutoff" | "kit" | "arrived";
}

/** How a late cancel of this booking goes, if the venue allows one; null where it is free or not allowed. */
export async function lateTerms(booking: Booking): Promise<{ late: boolean; share: number; keptPercent: number | null; allowed: boolean }> {
  const cutoff = await cancelCutoffForBooking(booking.id);
  const zone = await courtZone(booking.courtId);
  if (isWithinCancelWindow(booking.date, booking.startHour, cutoff, zone)) return { late: false, share: 1, keptPercent: null, allowed: true };
  // The share kept, or all of it where the venue lets a court be given back late (lib/cancel-policy.ts): the booking's own terms (ADR 0069).
  const own = await bookingCancelTerms(booking.id);
  const terms = own ? lateCancelTerms(own) : null;
  if (terms === null || isPastSlot(booking.date, booking.startHour, zone)) return { late: true, share: 0, keptPercent: null, allowed: false };
  return { late: true, share: (100 - terms.keep) / 100, keptPercent: terms.keep, allowed: true };
}

async function seriesRows(seriesCode: string, phone: string): Promise<BookingRow[]> {
  return (await getDb()
    .prepare(
      "SELECT * FROM bookings WHERE UPPER(series_code) = UPPER(?) AND phone_key = phone_key(?) AND status = 'confirmed' ORDER BY date, start_min"
    )
    .all(seriesCode.trim(), phone.trim())) as BookingRow[];
}

/**
 * Each upcoming week of a series and what cancelling it would do: weeks
 * inside the free window go back in full; weeks past it go for the venue's
 * late-cancel share where it allows one, and otherwise stay booked (and
 * owed). Weeks already started are not listed.
 */
export async function seriesCancelPlan(
  seriesCode: string,
  phone: string
): Promise<{ ok: true; weeks: SeriesWeek[] } | Refusal> {
  const rows = await seriesRows(seriesCode, phone);
  if (rows.length === 0) return refuse("SERIES_NOT_FOUND");
  const zone = await courtZone(rows[0].court_id);
  const weeks: SeriesWeek[] = [];
  for (const row of rows) {
    if (isPastSlot(row.date, hoursOf(row.start_min), zone)) continue;
    const booking = toBooking(row);
    const terms = await lateTerms(booking);
    const paid =
      booking.paymentStatus === "paid"
        ? roundMoney((booking.totalPrice - (booking.sharesPaid ?? 0)) * (await paidPartLeft(booking.id)))
        : roundMoney(booking.depositPaid ?? 0);
    const kit = await hasOpenHire(booking.id);
    // A week they have arrived for stays: staff decide, as for a single booking (ADR 0069, DEC-45).
    const arrived = !kit && ["verified", "self_checked_in"].includes(await accessGivenTo(booking.id));
    const outcome = kit || arrived || !terms.allowed ? "stays" : terms.late ? "late" : "free";
    const kept = outcome === "stays" ? 0 : roundMoney(paid * (1 - terms.share));
    weeks.push({
      code: booking.code,
      date: booking.date,
      startHour: booking.startHour,
      endHour: booking.endHour,
      outcome,
      keptPercent: outcome === "late" ? terms.keptPercent : null,
      paid,
      refund: outcome === "stays" ? 0 : roundMoney(paid - kept),
      kept,
      owed: outcome === "stays" && booking.paymentStatus !== "paid" ? roundMoney(booking.totalPrice - (booking.sharesPaid ?? 0) - paid) : 0,
      strike: outcome === "late" && paid === 0,
      ...(outcome === "stays" ? { reason: kit ? ("kit" as const) : arrived ? ("arrived" as const) : ("cutoff" as const) } : {}),
    });
  }
  return { ok: true, weeks };
}

/**
 * Cancel weeks of a series (verified by phone), each on its own terms, all
 * in one transaction. With `choice`, exactly the weeks named, those past the
 * free window only where the customer accepted the late terms they were
 * shown; a week whose terms changed since (it crossed the cutoff) refuses the
 * lot, so nothing is cancelled on terms nobody saw. Without it, only the
 * weeks free to cancel; the rest are returned with why they were left.
 */
export async function cancelSeries(
  seriesCode: string,
  phone: string,
  choice?: { codes: string[]; acceptLate?: string[] }
): Promise<
  | { ok: true; cancelled: number; bookingIds: number[]; weeks: SeriesWeek[]; left: SeriesWeek[] }
  | (Refusal & { cancelled: number })
> {
  const plan = await seriesCancelPlan(seriesCode, phone);
  if (!plan.ok) return { ...plan, cancelled: 0 };
  const byCode = new Map(plan.weeks.map((w) => [w.code.toUpperCase(), w]));
  let chosen: SeriesWeek[];
  if (choice) {
    const accepted = new Set((choice.acceptLate ?? []).map((c) => c.toUpperCase()));
    chosen = [];
    for (const code of new Set(choice.codes.map((c) => c.toUpperCase()))) {
      const week = byCode.get(code);
      if (!week || week.outcome === "stays" || (week.outcome === "late" && !accepted.has(code)))
        return { ...refuse("SERIES_CHANGED"), cancelled: 0 };
      chosen.push(week);
    }
  } else chosen = plan.weeks.filter((w) => w.outcome === "free");
  const all = await seriesRows(seriesCode, phone);
  if (chosen.length === 0) return { ...refuse("SERIES_NONE_LEFT", { n: all.length > 0 ? await cancelCutoffForBooking(all[0].id) : 0 }), cancelled: 0 };

  const db = getDb();
  const rows = new Map(all.map((r) => [r.code.toUpperCase(), r]));
  // Claimed one by one, so a second request at the same moment cancels (and refunds) nothing twice.
  const claimed: BookingRow[] = [];
  // Each refunded in the same transaction that cancels it (M15): a crash part-way
  // leaves a week either booked or cancelled and refunded, never one without the other.
  await db.transaction(async () => {
    claimed.length = 0;
    for (const week of chosen) {
      const row = rows.get(week.code.toUpperCase());
      if (!row) continue;
      // Arrived since the plan was made: it stays, for staff (ADR 0069, DEC-45). Asked in this transaction, before it is claimed.
      if (["verified", "self_checked_in"].includes(await accessGivenTo(row.id))) continue;
      const done = await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'confirmed'").run(row.id);
      if (done.changes !== 1) continue;
      await releaseBooking(row.id);
      const share = week.outcome === "late" ? (100 - (week.keptPercent ?? 0)) / 100 : 1;
      if (week.outcome === "late")
        await db.prepare("UPDATE bookings SET late_cancelled = 1, late_kept_percent = ? WHERE id = ?").run(week.keptPercent, row.id);
      await refundBooking(row.id, share);
      // Paid at the counter: the credit note is not the refund. The venue owes it back there, less the late share (ADR 0074).
      await (await import("./counter-refunds")).oweCounterToCustomer(row.id, share);
      claimed.push(row);
    }
  })();
  // Each freed week goes to whoever has waited longest for it.
  // A term's class place goes to its class's waiting list, not to court-time queues (ADR 0060).
  for (const row of claimed) await offerFreedPlace({ classId: row.class_id, courtId: row.court_id, date: row.date });
  const done = new Set(claimed.map((r) => r.code.toUpperCase()));
  return {
    ok: true,
    cancelled: claimed.length,
    bookingIds: claimed.map((r) => r.id),
    weeks: chosen.filter((w) => done.has(w.code.toUpperCase())),
    left: plan.weeks.filter((w) => !done.has(w.code.toUpperCase())),
  };
}

export async function getBookingById(id: number): Promise<Booking | null> {
  const db = getDb();
  const row = await db.prepare("SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.id = ?").get(id) as BookingRow | undefined;
  return row ? toBooking(row) : null;
}

/** A booking by its code alone, for callers that have checked something else (a signed receipt link). */
export async function findBookingByCode(code: string): Promise<Booking | null> {
  const row = (await getDb()
    .prepare("SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE UPPER(b.code) = UPPER(?)")
    .get(normaliseBookingCode(code))) as BookingRow | undefined;
  return row ? toBooking(row) : null;
}

/** Bookings by id in one query, in the order asked (an id not found is left out): for lists read many at once (the public API, webhooks). */
export async function findBookingsByIds(ids: number[]): Promise<Booking[]> {
  if (ids.length === 0) return [];
  const rows = (await getDb()
    .prepare(`SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids)) as BookingRow[];
  const byId = new Map(rows.map((r) => [r.id, toBooking(r)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export async function findBooking(code: string, phone: string): Promise<Booking | null> {
  const db = getDb();
  const row = await db
    .prepare("SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE UPPER(b.code) = UPPER(?) AND b.phone_key = phone_key(?)")
    .get(normaliseBookingCode(code), phone.trim()) as BookingRow | undefined;
  return row ? toBooking(row) : null;
}

export type CancelResult =
  | {
      ok: true;
      booking: Booking;
      /** A late cancellation: what the venue kept of what was paid (0 for one never paid). */
      kept?: number;
    }
  | Refusal;

/**
 * The cancellation cutoff that governs a booking: the one it was sold on (ADR 0069), or for a booking made before that was
 * kept, the venue's current one for its sport.
 */
export async function cancelCutoffForBooking(bookingId: number): Promise<number> {
  return (await bookingCancelTerms(bookingId))?.cutoffHours ?? 0;
}

/** The notice sold for a customer move; never shorter than free cancellation notice. */
export async function rescheduleCutoffForBooking(bookingId: number): Promise<number> {
  const terms = await bookingCancelTerms(bookingId);
  return Math.max(terms?.cutoffHours ?? 0, terms?.rescheduleCutoffHours ?? 0);
}

/**
 * Why a customer may no longer change this booking's time, if they may not:
 * it is inside the effective rescheduling cutoff, or has started. Asked before
 * any time is offered, and again when one is chosen.
 */
export async function customerChangeRefusal(booking: Booking): Promise<Refusal | null> {
  const cutoff = await rescheduleCutoffForBooking(booking.id);
  const { zone } = await courtVenueHours(booking.courtId);
  if (isWithinCancelWindow(booking.date, booking.startHour, cutoff, zone)) return null;
  return cutoff === 0 ? refuse("RESCHEDULE_STARTED") : refuse("RESCHEDULE_CUTOFF", { n: cutoff });
}

/** The customer's allowance as sold, not the venue's current settings. Keep this out of public game and booking payloads. */
export async function customerRescheduleAllowance(bookingId: number): Promise<RescheduleAllowance | null> {
  const row = (await getDb().prepare(
    "SELECT cancel_terms, date, reschedule_original_date, reschedule_customer_changes FROM bookings WHERE id = ?"
  ).get(bookingId)) as { cancel_terms: unknown; date: string; reschedule_original_date: string | null; reschedule_customer_changes: number } | undefined;
  if (!row) return null;
  const terms = readStoredTerms(row.cancel_terms);
  const count = terms?.maxCustomerChanges;
  const days = terms?.maxPostponementDays;
  const maxCustomerChanges = typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null;
  const latestDate = typeof days === "number" && Number.isInteger(days) && days >= 0
    ? addDays(row.reschedule_original_date ?? row.date, days) : null;
  return {
    maxCustomerChanges,
    remainingChanges: maxCustomerChanges === null ? null : Math.max(0, maxCustomerChanges - row.reschedule_customer_changes),
    latestDate,
    ...(rescheduleFeeDue(terms, row.reschedule_customer_changes) > 0 ? { feeDueCents: rescheduleFeeDue(terms, row.reschedule_customer_changes) } : {}),
    ...(typeof terms?.rescheduleCutoffHours === "number" && Number.isInteger(terms.rescheduleCutoffHours) && terms.rescheduleCutoffHours >= 0
      ? { noticeHours: Math.max(terms.cutoffHours, terms.rescheduleCutoffHours) } : {}),
  };
}

/** Check before offering times and again under the booking lock. */
export async function customerRescheduleLimitRefusal(bookingId: number, targetDate: string): Promise<Refusal | null> {
  const allowance = await customerRescheduleAllowance(bookingId);
  if (!allowance) return refuse("BOOKING_NOT_FOUND");
  if (allowance.remainingChanges === 0) return refuse("RESCHEDULE_LIMIT");
  if (allowance.latestDate !== null && targetDate > allowance.latestDate)
    return refuse("RESCHEDULE_HORIZON", { date: allowance.latestDate });
  return null;
}

/** A fee-bearing change cannot go through any unattended customer path. */
export async function customerRescheduleFeeRefusal(bookingId: number): Promise<Refusal | null> {
  const cents = (await customerRescheduleAllowance(bookingId))?.feeDueCents ?? 0;
  return cents > 0 ? refuse("RESCHEDULE_FEE_COUNTER", { amount: money((cents / 100).toFixed(2)) }) : null;
}

/** A redeemed promotion is not a fresh redemption: no new use, no expiry of its redemption entitlement,
 * and no first-time or quota check. Only the booked promotion's session eligibility is checked, when sold on that rule. */
async function restrictedMovePromo(bookingId: number): Promise<PromoCode | null> {
  const row = (await getDb().prepare(
    "SELECT b.cancel_terms, u.promo_id FROM bookings b JOIN promo_uses u ON u.booking_id = b.id WHERE b.id = ?"
  ).get(bookingId)) as { cancel_terms: unknown; promo_id: number } | undefined;
  if (!row || readStoredTerms(row.cancel_terms)?.rescheduleKeepPromoWindow !== true) return null;
  return promoById(row.promo_id);
}

async function movePromoRefusal(promo: PromoCode | null, date: string, span: Span, court: Court, sport: Sport, price: number): Promise<Refusal | null> {
  if (!promo) return null;
  if (date < promo.validFrom || date > promo.validTo || promoWindowRefusal(promo, date, span))
    return refuse("RESCHEDULE_PROMO_WINDOW");
  if (promo.code.startsWith("FILL-")) {
    const blocked = await (await import("./court-fill-redeem")).fillRedeemRefusal(promo, { courtId: court.id, sport, date, startMin: span.start, endMin: span.end, price });
    if (blocked) return refuse("RESCHEDULE_PROMO_WINDOW");
  }
  return null;
}

/** The last moment a booking's customer may still change it: its start, less the effective rescheduling cutoff. */
export async function changeDeadline(bookingId: number): Promise<Date | null> {
  const row = (await getDb().prepare("SELECT starts_at FROM bookings WHERE id = ?").get(bookingId)) as { starts_at: string | Date | null } | undefined;
  if (!row?.starts_at) return null;
  return new Date(new Date(row.starts_at).getTime() - (await rescheduleCutoffForBooking(bookingId)) * 3_600_000);
}

/** What a customer's own cancellation of a booking would go by, once nothing refuses it (`customerCancelCheck`). */
export interface CustomerCancelAllowed {
  ok: true;
  /** Past the free-cancellation cutoff, where the venue allows late cancelling. */
  late: boolean;
  /** The share the venue keeps of a late one (100: the court given back, nothing refunded); null when not late. */
  keptPercent: number | null;
}

/**
 * Whether a customer may cancel this booking themselves now, and on what terms: refused when it is already cancelled, kit
 * hired on it is still out, they have arrived (a desk's check-in or their own tap: staff decide, ADR 0069, DEC-45), or it is
 * past the cutoff where its terms allow no late cancelling, or has started. Asked by the cancellation (`customerCancel`) and
 * by the preview shown before they confirm (lib/counter-refunds.ts `previewCustomerCancel`), so neither offers what the
 * other refuses. Writes nothing.
 */
export async function customerCancelCheck(booking: Booking): Promise<CustomerCancelAllowed | Refusal> {
  if (booking.status === "cancelled") return refuse("ALREADY_CANCELLED");
  if (await hasOpenHire(booking.id))
    return refuse("KIT_STILL_OUT");
  // Arrived (a desk's check-in, or their own tap on the QR link): the court is being used, so not a refund and the court freed for
  // somebody else in one click. Staff decide, on the record (ADR 0069, DEC-45). A door code only shown on their phone is not that:
  // it cancels on the booking's own terms, and the refund is never taken for having looked (`accessGivenTo`).
  const access = await accessGivenTo(booking.id);
  if (access === "verified" || access === "self_checked_in") return refuse("CANCEL_AFTER_ARRIVAL");
  const cutoff = await cancelCutoffForBooking(booking.id);
  const zone = await courtZone(booking.courtId);
  // Late: past the free-cancellation cutoff, which the venue may allow for a share of the price.
  if (isWithinCancelWindow(booking.date, booking.startHour, cutoff, zone)) return { ok: true, late: false, keptPercent: null };
  // The share the venue keeps; or, giving the court back where the venue allows that, all of it (lib/cancel-policy.ts):
  // the terms this booking was sold on (ADR 0069).
  const own = await bookingCancelTerms(booking.id);
  const terms = own ? lateCancelTerms(own) : null;
  if (cutoff === 0 || isPastSlot(booking.date, booking.startHour, zone)) return refuse("CANCEL_STARTED");
  if (terms === null) return refuse("CANCEL_CUTOFF", { n: cutoff });
  return { ok: true, late: true, keptPercent: terms.keep };
}

/** An arrival recorded while a customer's cancellation was being made: it is rolled back and goes to staff. */
class ArrivedWhileCancelling extends Error {
  constructor() {
    super("arrived while cancelling");
  }
}

async function cancelBookingOnce(code: string, phone: string): Promise<CancelResult> {
  const booking = await findBooking(code, phone);
  if (!booking) return refuse("BOOKING_NOT_FOUND_CODE");
  return customerCancel(booking);
}

/**
 * A customer cancelling their own booking. Free up to the venue's cutoff,
 * everything going back as it was paid. After the cutoff, only where the
 * venue allows late cancelling (lib/cancel-policy.ts): it keeps its share of
 * what was paid and the rest goes back; one never paid counts as a strike.
 * Once the booking has started it cannot be cancelled at all.
 */
async function customerCancel(booking: Booking): Promise<CancelResult> {
  const allowed = await customerCancelCheck(booking);
  if (!allowed.ok) return allowed;
  const { late, keptPercent } = allowed;
  const share = keptPercent === null ? 1 : (100 - keptPercent) / 100;

  const db = getDb();
  // What goes back of the booker's own payments and of a split's (lib/opponents.ts `lateCancelShares`): the same share, unless an
  // opposing team pays half, who then get all of it back and the venue's keep comes out of the booker's refund.
  let shares = { booker: share, split: share };
  // Claimed in one statement: of two cancels at the same moment, only one refunds.
  // Refunded in the same transaction (M15): cancelled means refunded, even if the server stops a moment later.
  let claimed: boolean;
  try {
    claimed = await db.transaction(async () => {
      const done = await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'confirmed'").run(booking.id);
      if (done.changes !== 1) return false;
      // Asked again with the row claimed: an arrival recorded at the same moment either is seen here or sees this cancellation
      // (its own transaction asks the status again), never neither (ADR 0069, DEC-45).
      const arrived = await accessGivenTo(booking.id);
      if (arrived === "verified" || arrived === "self_checked_in") throw new ArrivedWhileCancelling();
      await releaseBooking(booking.id);
      if (late) await db.prepare("UPDATE bookings SET late_cancelled = 1, late_kept_percent = ? WHERE id = ?").run(keptPercent, booking.id);
      if (late) shares = await (await import("./opponents")).lateCancelShares(booking.id, share);
      await refundBooking(booking.id, shares.booker, undefined, false, shares.split);
      // Paid at the counter: the credit note is not the refund. The venue owes it back there, less the late share kept (ADR 0074).
      await (await import("./counter-refunds")).oweCounterToCustomer(booking.id, shares.booker);
      // A make-up place given up before the cutoff gives its make-up back (lib/class-makeups.ts); after it, the make-up is lost.
      if (!late && booking.classId) await (await import("./class-makeups")).restoreMakeupTx(booking.id);
      // A class place a membership included, given up before the cutoff, goes back to the month; a late one stays used (lib/class-allowances.ts).
      if (!late && booking.classId) await (await import("./class-allowances")).giveBackIncludedTx(booking.id);
      // Both routes that call this tell the customer; a stop before they do is found again (lib/notices-owed.ts, C17).
      await noticeOwed(booking.id, "booking_cancelled", true);
      return true;
    })();
  } catch (err) {
    if (err instanceof ArrivedWhileCancelling) return refuse("CANCEL_AFTER_ARRIVAL");
    throw err;
  }
  if (!claimed) return refuse("ALREADY_CANCELLED");
  // A freed place goes to whoever has waited longest.
  if (booking.classId) await offerClassPlace(booking.classId);
  else await offerSlotPlace(booking.courtId, booking.date);
  const kept =
    booking.paymentStatus === "paid"
      ? roundMoney((booking.totalPrice - (booking.sharesPaid ?? 0)) * (await paidPartLeft(booking.id)) * (1 - shares.booker))
      : roundMoney((booking.depositPaid ?? 0) * (1 - shares.booker));
  return { ok: true, booking: { ...booking, status: "cancelled" }, ...(late ? { kept } : {}) };
}

export type AdminSlotStatus = "free" | "booked" | "blocked" | "past";

/** One thing on a court's day, as staff see it: exact times, and why. */
export interface ScheduleEntry {
  kind: "booking" | "offer" | "move" | "approval" | "recruitment" | "class" | "block" | "outage" | "buffer";
  /** Minutes of the day. */
  start: number;
  end: number;
  /** A booking's code and booker, a class's name, a block's reason; for a buffer, what it is kept for. */
  label: string;
  /** The label as a phrase a staff screen says in the staff language, where MySenam worded it. */
  phrase?: StaffText;
  bookingCode?: string;
  blockId?: number;
  /** Places it holds of a shared facility. */
  places?: number;
  /** Made on another court sharing this one's floor. */
  viaCourt?: number;
  /** Who supervises it, where the activity asks for somebody (lib/rosters.ts): the record kept when it was made. */
  supervisors?: SupervisorLine[];
}

/** One line of who is named on a session, for staff: the role, and the person (a manager's decision to let it stand has none). */
export interface SupervisorLine {
  role: string;
  roleKey: string;
  person: string | null;
  how: "rostered" | "covered" | "override";
  reason?: string;
  /** Counted although the qualification the role recommends is not recorded for them, or has ended (advisory, ADR 0046). */
  qualification?: { why: "not_recorded" | "expired"; qualification: string };
}

const supervisorLines = (list: Supervisor[] | undefined): SupervisorLine[] | undefined => {
  if (!list || list.length === 0) return undefined;
  // One line for each role and person, however many pieces of the session they cover.
  const seen = new Set<string>();
  const out: SupervisorLine[] = [];
  for (const s of list) {
    const k = `${s.roleKey}|${s.personKind ?? ""}${s.personId ?? ""}|${s.how}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ role: s.roleName, roleKey: s.roleKey, person: s.personName, how: s.how, ...(s.reason ? { reason: s.reason } : {}), ...(s.qualification ? { qualification: s.qualification } : {}) });
  }
  return out;
};

export interface AdminCourtSlots {
  court: Court;
  /** The schedule's column width in minutes. */
  grid: number;
  slots: {
    minute: number;
    hour: number;
    status: AdminSlotStatus;
    /** Places taken in this column (0 or 1 for an exclusive court). */
    booked: number;
    /** Something holds part of it, not all. */
    partly?: boolean;
    /** Only meaningful for an exclusive court. */
    bookingCode?: string;
    /** Places out of service, while some remain bookable. */
    blockedPlaces?: number;
    blockReason?: string;
    /** The reason as a phrase, where MySenam worded it ("Closed"). */
    blockReasonPhrase?: StaffText;
  }[];
  /** Everything on the court that day, with buffers, to the minute. */
  entries: ScheduleEntry[];
}

/** The staff schedule's column width at a venue: the finest any of its courts' policies draws, never under 15 minutes. */
export async function scheduleGrid(venueId: number): Promise<number> {
  const courts = (
    (await getDb().prepare("SELECT * FROM courts WHERE venue_id = ? AND retired_at IS NULL ORDER BY id").all(venueId)) as CourtRow[]
  ).map(toCourt);
  if (courts.length === 0) return 60;
  const policies = await policiesFor(courts);
  return Math.max(15, Math.min(...courts.map((c) => gridMinutes(policies.get(c.id)!))));
}

/** The staff schedule of a venue on a date: columns for blocking, and every entry to the minute. */
export async function getAdminSlots(venueId: number, date: string): Promise<AdminCourtSlots[]> {
  const db = getDb();
  const hours = await venueHours(venueId, date);
  const { zone } = hours;
  // A retired court is a column only on days before the one it was retired on, when what it held is still shown; it is
  // retired with nothing on it from that day (lib/court-retirement.ts), so no cell of it is offered from then.
  const courts = (
    await db.prepare("SELECT * FROM courts WHERE venue_id = ? ORDER BY id").all(venueId) as CourtRow[]
  )
    .map(toCourt)
    .filter((c) => !c.retiredAt || date < localDateOf(c.retiredAt, zone));
  if (courts.length === 0) return [];
  // Hours for this date only for some courts (lib/date-hours.ts): the grid runs from the earliest opening to the latest
  // close, and each such day's courts are shown shut outside their own hours (a court's day, `courtDays`).
  const ownDay = ((await readDateHours([venueId], date)).get(venueId) ?? []).filter((h) => h.courtId !== null);
  const openSpans = [...(hours.closed ? [] : [{ start: hours.openMin, end: hours.closeMin }]), ...ownDay.map((h) => ({ start: h.openMin, end: h.closeMin }))];
  const openMin = openSpans.length > 0 ? Math.min(...openSpans.map((x) => x.start)) : hours.openMin;
  const closeMin = openSpans.length > 0 ? Math.max(...openSpans.map((x) => x.end)) : hours.closeMin;
  const courtDayOf = ownDay.length > 0 ? await courtDays(courts, date) : null;
  // The day's own time, for its list to the minute: from where the evening before ran on past midnight (if it
  // did) to midnight, or this day's closing after it. Days share no minute, so a booking is listed on its own
  // day only; occupantsOn also reads the days either side, for what runs over into this one.
  const before = await venueHours(venueId, addDays(date, -1));
  const own: Span = {
    start: before.closed ? 0 : Math.max(0, before.closeMin - DAY_MINUTES),
    end: Math.max(DAY_MINUTES, closeMin),
  };
  const closure = await getVenueClosure(venueId, date);
  const grid = await scheduleGrid(venueId);
  const held = await occupantsOn(courts, date, zone);
  const all = [...held.values()].flat();
  const bookingIds = [...new Set(all.map((o) => o.bookingId).filter((id): id is number => id !== null))];
  const bookings = new Map(
    (bookingIds.length
      ? ((await db.prepare(`SELECT id, code, name FROM bookings WHERE id IN (${bookingIds.map(() => "?").join(",")})`).all(...bookingIds)) as {
          id: number;
          code: string;
          name: string;
        }[])
      : []
    ).map((b) => [b.id, b])
  );
  const blockIds = [...new Set(all.map((o) => o.blockId).filter((id): id is number => id !== null))];
  const blockReasons = new Map(
    (blockIds.length
      ? ((await db.prepare(`SELECT id, reason FROM blocks WHERE id IN (${blockIds.map(() => "?").join(",")})`).all(...blockIds)) as {
          id: number;
          reason: string | null;
        }[])
      : []
    ).map((b) => [b.id, b.reason ?? ""])
  );
  const outageIds = [...new Set(all.map((o) => o.outageId).filter((id): id is number => id !== null))];
  const outageReasons = new Map(
    (outageIds.length
      ? ((await db.prepare(`SELECT id, reason FROM court_outages WHERE id IN (${outageIds.map(() => "?").join(",")})`).all(...outageIds)) as {
          id: number;
          reason: string | null;
        }[])
      : []
    ).map((o) => [o.id, o.reason])
  );
  const classNames = await classNamesFor(all.map((o) => o.classId).filter((id): id is number => id !== null));
  // Who supervises each booking and class session, where the activity asks for somebody (lib/rosters.ts).
  const supervisedBookings = await supervisorsOf("booking", bookingIds);
  const supervisedClasses = await supervisorsOf("class", [...new Set(all.map((o) => o.classId).filter((id): id is number => id !== null))]);
  // An outage nobody gave a reason for is out of service: MySenam's words, so a phrase too.
  const unexplained = (o: Occupant) => o.outageId !== null && outageReasons.has(o.outageId) && outageReasons.get(o.outageId) === null;
  const reasonOf = (o: Occupant) =>
    o.blockId !== null
      ? (blockReasons.get(o.blockId) ?? "")
      : o.outageId !== null
        ? unexplained(o)
          ? englishOf(said("srv.sch.outOfService"))
          : (outageReasons.get(o.outageId) ?? "")
        : undefined;

  return courts.map((court) => {
    // As held, separation included: what each keeps free around it reads as a buffer.
    const occupants = asShown(held.get(court.id)!);
    // A shared facility turned over whole is closed to everybody while it is.
    const clear = occupants.flatMap(clearZones);
    const entries: ScheduleEntry[] = [];
    // Only what is in this day's own time: never a zero-minute line for yesterday's or tomorrow's bookings.
    for (const o of occupants.filter((x) => overlaps(x.span, own))) {
      const clip = (n: number) => Math.min(Math.max(n, 0), LATEST_MINUTE);
      const via = o.viaCourt !== court.id ? { viaCourt: o.viaCourt } : {};
      const places = court.capacity > 1 ? { places: o.places } : {};
      const b = o.bookingId !== null ? bookings.get(o.bookingId) : undefined;
      const label =
        o.kind === "booking"
          ? `${b?.code ?? ""} ${b?.name ?? ""}`.trim()
          : o.kind === "class"
            ? (classNames.get(o.classId!) ?? "Class")
            : o.kind === "offer"
              ? "Offered to the waiting list"
              : o.kind === "move"
                ? "Held for a game's proposed new time"
                : o.kind === "approval"
                  ? // Named by the schedule in the staff language, by its kind.
                    ""
                  : o.kind === "recruitment"
                    ? "Recruitment hold"
                    : (reasonOf(o) ?? "");
      const phrase =
        o.kind === "class" && !classNames.has(o.classId!)
          ? said("srv.sch.class")
          : o.kind === "offer"
            ? said("srv.sch.offer")
            : o.kind === "move"
              ? said("srv.sch.move")
              : o.kind === "recruitment"
                ? said("srv.sch.recruitment")
                : unexplained(o)
                ? said("srv.sch.outOfService")
                : undefined;
      const supervisors = supervisorLines(
        o.kind === "booking" && o.bookingId !== null ? supervisedBookings.get(o.bookingId) : o.kind === "class" && o.classId !== null ? supervisedClasses.get(o.classId) : undefined
      );
      entries.push({
        kind: o.kind,
        start: clip(o.span.start),
        end: clip(o.span.end),
        label,
        ...(phrase ? { phrase } : {}),
        ...(supervisors ? { supervisors } : {}),
        ...(b ? { bookingCode: b.code } : {}),
        ...(o.blockId !== null ? { blockId: o.blockId } : {}),
        ...places,
        ...via,
      });
      // Staff see the buffers, and what they are kept for.
      const kept = (side: "before" | "after") => {
        const said_ = label ? said(`srv.sch.kept.${side}`, { label: phrase ?? label }) : said(`srv.sch.kept.${side}.bare`);
        return { label: englishOf(said_), phrase: said_ };
      };
      if (o.occupied.start < o.span.start)
        entries.push({ kind: "buffer", start: clip(o.occupied.start), end: clip(o.span.start), ...kept("before"), ...via });
      if (o.occupied.end > o.span.end)
        entries.push({ kind: "buffer", start: clip(o.span.end), end: clip(o.occupied.end), ...kept("after"), ...via });
    }
    entries.sort((a, b) => a.start - b.start || a.end - b.end);
    const slots: AdminCourtSlots["slots"] = [];
    for (let minute = openMin; minute < closeMin; minute += grid) {
      const cell = { start: minute, end: Math.min(minute + grid, closeMin) };
      const inCell = occupants.filter((o) => overlaps(o.occupied, cell));
      const count = peakPlaces(
        inCell.filter((o) => o.kind === "booking" || o.kind === "offer" || o.kind === "move" || o.kind === "approval" || o.kind === "recruitment" || o.kind === "class"),
        cell
      );
      const blocks = inCell.filter((o) => o.kind === "block" || o.kind === "outage");
      const out = peakPlaces(blocks, cell);
      const block = blocks[0];
      // A court shut at this time on a day some courts have hours of their own reads as closed, as a closed day does.
      const own = courtDayOf?.get(court.id);
      const courtShut = !!own && (own.closed || cell.start < own.openMin || cell.end > own.closeMin);
      // A whole-day closure reads as a block on every column that is not sold.
      const blockReason =
        block !== undefined ? (reasonOf(block) ?? "") : closure ? (closure.reason ?? englishOf(said("srv.sch.closed"))) : courtShut ? englishOf(said("srv.sch.closed")) : undefined;
      const blockReasonPhrase =
        block !== undefined
          ? unexplained(block)
            ? said("srv.sch.outOfService")
            : undefined
          : (closure && closure.reason === null) || (!closure && courtShut)
            ? said("srv.sch.closed")
            : undefined;
      // A shared facility only reads as "booked" once every place is gone, and
      // a partial block only reads as "blocked" once it has taken the last one.
      const shutByBlock = closure !== null || courtShut || (block !== undefined && count + out >= court.capacity);
      const booking = inCell.find((o) => o.kind === "booking" && o.bookingId !== null);
      // While a facility turned over whole is kept clear, it reads as held, as a buffer does on a court of one place.
      const cleared = clear.filter((z) => overlaps(z, cell));
      const turning = cleared.some((z) => z.start <= cell.start && z.end >= cell.end);
      const status: AdminSlotStatus =
        count >= court.capacity || turning ? "booked" : shutByBlock ? "blocked" : minutesUntil(date, minute, zone) <= 0 ? "past" : "free";
      const covered =
        court.capacity === 1
          ? inCell.length > 0 && !inCell.some((o) => o.occupied.start <= cell.start && o.occupied.end >= cell.end)
          : !turning && cleared.length > 0;
      slots.push({
        minute,
        hour: hoursOf(minute),
        status,
        booked: count,
        ...(covered ? { partly: true } : {}),
        ...(court.capacity === 1 && booking ? { bookingCode: bookings.get(booking.bookingId!)?.code } : {}),
        ...(blockReason !== undefined ? { blockReason } : {}),
        ...(blockReasonPhrase ? { blockReasonPhrase } : {}),
        ...(out > 0 && !shutByBlock ? { blockedPlaces: out } : {}),
      });
    }
    return { court, grid, slots, entries };
  });
}

export type BlockResult = { ok: true; changed: number; blockIds: number[] } | Refusal;

/** What a block is for, beyond its time. */
export interface BlockDetails {
  reason?: string | null;
  /** Places out of a shared facility; omitted for the whole court. */
  places?: number | null;
  repeatCode?: string | null;
  tournamentId?: number | null;
  /** A competition's hold, shared by its divisions (lib/competitions.ts). */
  competitionId?: number | null;
  /** A team league's hold for one of its fixtures (lib/team-leagues.ts): the league owns it, so a staff block or unblock leaves it. */
  teamLeagueId?: number | null;
  teamFixtureId?: number | null;
  /** A ladder's hold of court time for an accepted challenge (lib/ladder-holds.ts): the hold owns it, so a staff block or unblock leaves it. */
  ladderHoldId?: number | null;
  /** A ladder hold not yet confirmed lapses then (ADR 0048): its claims stop holding the court from that moment, without anything running. */
  expiresAt?: Date | null;
  /** The venue marks it a safety closure (a rain-out for outdoor safety, a hazard): nothing overrides it, as nothing overrides any block, and it is named so (ADR 0046). */
  safety?: boolean;
}

/** Write one block and claim its time. Throws `23P01` when something holds it. */
async function writeBlock(court: Court, date: string, span: Span, zone: string, details: BlockDetails): Promise<number> {
  const row = (await getDb()
    .prepare(
      `INSERT INTO blocks (venue_id, court_id, date, start_min, end_min, reason, places, repeat_code, tournament_id, competition_id, team_league_id, team_fixture_id, ladder_hold_id, safety)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
    )
    .get(
      court.venueId,
      court.id,
      date,
      span.start,
      span.end,
      details.reason ?? null,
      details.places ?? null,
      details.repeatCode ?? null,
      details.tournamentId ?? null,
      details.competitionId ?? null,
      details.teamLeagueId ?? null,
      details.teamFixtureId ?? null,
      details.ladderHoldId ?? null,
      details.safety === true
    )) as { id: number };
  await claim({ court, source: { kind: "block", blockId: row.id }, date, span, zone, places: details.places ?? court.capacity, expiresAt: details.expiresAt ?? null });
  return row.id;
}

/**
 * Take block time within `span` off a court: blocks inside it go, and blocks
 * across its edges keep their parts outside it. Returns the minutes freed.
 */
async function carveBlocks(
  court: Court,
  date: string,
  span: Span,
  zone: string,
  only?: (b: { tournament_id: number | null; competition_id: number | null; team_league_id: number | null; ladder_hold_id: number | null }) => boolean
): Promise<number> {
  const db = getDb();
  const rows = (await db
    .prepare("SELECT * FROM blocks WHERE court_id = ? AND date = ? AND start_min < ? AND end_min > ?")
    .all(court.id, date, span.end, span.start)) as {
    id: number;
    start_min: number;
    end_min: number;
    reason: string | null;
    places: number | null;
    repeat_code: string | null;
    tournament_id: number | null;
    competition_id: number | null;
    team_league_id: number | null;
    team_fixture_id: number | null;
    ladder_hold_id: number | null;
  }[];
  let freed = 0;
  for (const b of rows) {
    if (only && !only(b)) continue;
    await db.prepare("DELETE FROM blocks WHERE id = ?").run(b.id);
    freed += Math.min(b.end_min, span.end) - Math.max(b.start_min, span.start);
    const keep = { reason: b.reason, places: b.places, repeatCode: b.repeat_code, tournamentId: b.tournament_id, competitionId: b.competition_id, teamLeagueId: b.team_league_id, teamFixtureId: b.team_fixture_id, ladderHoldId: b.ladder_hold_id };
    if (b.start_min < span.start) await writeBlock(court, date, { start: b.start_min, end: span.start }, zone, keep);
    if (b.end_min > span.end) await writeBlock(court, date, { start: span.end, end: b.end_min }, zone, keep);
  }
  return freed;
}

/** Turn what a block request gives into spans: exact minutes, or columns of the staff schedule (runs of them). */
async function blockSpans(court: Court, when: number[] | WhenInput, openMin: number, closeMin: number): Promise<{ spans: Span[]; cells: number[]; grid: number }> {
  const grid = await scheduleGrid(court.venueId);
  if (!Array.isArray(when) && when.start !== undefined) {
    const end = when.end ?? (when.minutes !== undefined ? when.start + when.minutes : undefined);
    if (!isMinute(when.start) || !isMinute(end) || end <= when.start) return { spans: [], cells: [], grid };
    const span = { start: Math.max(when.start, openMin), end: Math.min(end, closeMin) };
    return span.end > span.start ? { spans: [span], cells: [span.start], grid } : { spans: [], cells: [], grid };
  }
  const hours = Array.isArray(when) ? when : (when.hours ?? []);
  const cells = [...new Set(hours.filter((h) => typeof h === "number" && Number.isFinite(h)).map(minutesOf))]
    .filter((m) => m >= openMin && m < closeMin && (m - openMin) % grid === 0)
    .sort((a, b) => a - b);
  const spans: Span[] = [];
  for (const m of cells) {
    const end = Math.min(m + grid, closeMin);
    const last = spans[spans.length - 1];
    if (last && last.end === m) last.end = end;
    else spans.push({ start: m, end });
  }
  return { spans, cells, grid };
}

/**
 * Block time on a court (maintenance, a school's lessons, a tournament's
 * hold). What is already held is left to its holder: the block covers the
 * rest of the time asked for, and a shared facility's places are taken out
 * only where that many are free. Blocking time already blocked revises it.
 */
export async function blockSlots(
  courtId: number,
  date: string,
  /** Exact minutes, or the starts of the staff schedule's columns ([9, 10] on a schedule of hours). */
  when: number[] | WhenInput,
  reason?: string,
  /**
   * How many places to take out. Omitted means the whole resource, which is
   * the only thing a court can mean. On a shared facility a number takes that
   * many places out and leaves the rest bookable.
   */
  places?: number,
  details: Omit<BlockDetails, "reason" | "places"> = {}
): Promise<BlockResult> {
  const court = await getCourt(courtId);
  if (!court) return refuse("COURT_NOT_FOUND");
  const { openMin, closeMin, zone } = await courtVenueHours(courtId, date);
  const { spans, cells, grid } = await blockSpans(court, when, openMin, closeMin);
  if (spans.length === 0) return { ok: false, error: "No valid hours given." };

  const partial = places !== undefined && places !== null;
  if (partial) {
    if (!Number.isInteger(places) || places! < 1 || places! > court.capacity)
      return { ok: false, error: `Places out must be 1–${court.capacity}.` };
    if (court.capacity === 1)
      return { ok: false, error: "An exclusive court is blocked whole, not in parts." };
  }
  const wanted = partial ? places! : court.capacity;

  let blockIds: number[] = [];
  let strandedAt: number | null = null;
  let strandedFree = 0;
  const writeBlocks = () => withTransaction(async () => {
    // Blocking blocked time revises it, rather than stacking a second block. A
    // tournament's hold leaves blocks staff made where they are: that time is
    // simply not the tournament's.
    if (!details.tournamentId && !details.competitionId && !details.teamLeagueId && !details.ladderHoldId)
      for (const span of spans) await carveBlocks(court, date, span, zone, (b) => b.tournament_id === null && b.competition_id === null && b.team_league_id === null && b.ladder_hold_id === null);
    // A block keeps no buffers of its own, so it may go wherever nothing holds or keeps the time (separation included).
    const occupants = asShown((await occupantsOn([court], date, zone)).get(court.id)!);
    for (const span of spans) {
      // Where the time asked for can take this block: between what holds it, and where enough places are free.
      const edges = [...new Set([span.start, span.end, ...occupants.flatMap((o) => [o.occupied.start, o.occupied.end, ...clearZones(o).flatMap((z) => [z.start, z.end])])])]
        .filter((m) => m >= span.start && m <= span.end)
        .sort((a, b) => a - b);
      let run: Span | null = null;
      const flush = async () => {
        if (run) blockIds.push(await writeBlock(court, date, run, zone, { reason, places: partial ? places : null, ...details }));
        run = null;
      };
      for (let i = 0; i + 1 < edges.length; i++) {
        const piece = { start: edges[i], end: edges[i + 1] };
        // Nothing is held while a facility turned over whole is kept clear: the block goes either side.
        if (occupants.some((o) => clearZones(o).some((z) => overlaps(z, piece)))) {
          await flush();
          continue;
        }
        const used = peakPlaces(occupants, piece);
        if (used + wanted <= court.capacity) {
          run = run && run.end === piece.start ? { start: run.start, end: piece.end } : (await flush(), piece);
        } else {
          await flush();
          // Taking out more places than are free would strand a booking.
          if (partial && strandedAt === null) {
            strandedAt = piece.start;
            strandedFree = court.capacity - used;
          }
        }
      }
      await flush();
    }
  });
  // A booking made or moved between reading what holds the court and writing
  // the block makes the write conflict: read again, and block around it.
  for (let attempt = 0; ; attempt++) {
    blockIds = [];
    strandedAt = null;
    strandedFree = 0;
    try {
      await writeBlocks();
      break;
    } catch (err) {
      if (!isConflict(err) || attempt >= 4) throw err;
    }
  }
  if (blockIds.length === 0 && strandedAt !== null)
    return { ok: false, error: `Only ${strandedFree} place(s) are free at ${formatMinute(strandedAt)}.` };
  // Counted in the columns asked for (an hour is one), not in minutes.
  const blocked = (await getDb()
    .prepare(`SELECT start_min, end_min FROM blocks WHERE id IN (${blockIds.map(() => "?").join(",") || "NULL"})`)
    .all(...blockIds)) as { start_min: number; end_min: number }[];
  const changed = cells.filter((m) => blocked.some((b) => b.start_min < Math.min(m + grid, closeMin) && b.end_min > m)).length;
  return { ok: true, changed, blockIds };
}

/**
 * Take block time within `span` off a court, from one tournament's holds only
 * when `tournamentId` is given, or one competition's when `competitionId` is.
 * Returns the minutes freed.
 */
export async function releaseBlockTime(courtId: number, date: string, span: Span, tournamentId?: number, competitionId?: number): Promise<number> {
  const court = await getCourt(courtId);
  if (!court) return 0;
  const { zone } = await courtVenueHours(courtId);
  const only =
    competitionId !== undefined
      ? (b: { competition_id: number | null }) => b.competition_id === competitionId
      : tournamentId === undefined
        ? undefined
        : (b: { tournament_id: number | null }) => b.tournament_id === tournamentId;
  return withTransaction(() => carveBlocks(court, date, span, zone, only));
}

/** Take block time off a court: exact minutes, or columns of the staff schedule. */
export async function unblockSlots(courtId: number, date: string, when: number[] | WhenInput): Promise<BlockResult> {
  const court = await getCourt(courtId);
  if (!court) return refuse("COURT_NOT_FOUND");
  const { openMin, closeMin, zone } = await courtVenueHours(courtId, date);
  const { spans, cells, grid } = await blockSpans(court, when, openMin, closeMin);
  if (spans.length === 0) return { ok: false, error: "No valid hours given." };
  const before = (await getDb().prepare("SELECT start_min, end_min FROM blocks WHERE court_id = ? AND date = ?").all(courtId, date)) as {
    start_min: number;
    end_min: number;
  }[];
  await withTransaction(async () => {
    // A team league's hold for a fixture is the league's, and a ladder's hold for a challenge the ladder's: a manager moves the fixture
    // or the hold, staff do not unblock it.
    for (const span of spans) await carveBlocks(court, date, span, zone, (b) => b.team_league_id === null && b.ladder_hold_id === null);
  });
  const changed = cells.filter((m) => before.some((b) => b.start_min < Math.min(m + grid, closeMin) && b.end_min > m)).length;
  return { ok: true, changed, blockIds: [] };
}

/**
 * How staff settle the money on a booking they cancel (lib/counter-refunds.ts
 * works it out from the venue's terms and the outcome staff chose): what
 * share goes back, whether the venue's late share was kept, how the credit
 * note says it went back, and what else is written in the cancellation's own
 * transaction (the counter payout, or the credit given), so a booking is
 * cancelled and settled together or not at all.
 */
export interface StaffCancelSettlement {
  /** Of what was paid, the part that goes back: 1 all of it; less where the venue's late share is kept. */
  share: number;
  /** The venue's late-cancellation share kept, recorded on the booking as a late cancel; absent where none was. */
  keptPercent?: number;
  /** How the credit note says it went back, where not the way it was paid. */
  backAs?: string;
  /** Written after the refund, inside the same transaction, with the booking's row claimed. */
  settle?: (bookingId: number) => Promise<void>;
  /**
   * The venue's own bulk cancellations (lib/counter-refunds.ts `venueCancel`): before the refund, with the row
   * claimed, records a counter payment as owed back and says so (true); its credit note then waits until staff
   * hand it back or give it as credit, so the till and the credit note agree.
   */
  owe?: (bookingId: number) => Promise<boolean>;
}

/** Admin cancellation by code — no phone check, works even after start time. */
async function adminCancelBookingOnce(
  code: string,
  /** Staff at the counter: the outcome they chose, as terms for this booking, or why it may not be had. Others: all of it back. */
  settlement?: (booking: Booking) => Promise<StaffCancelSettlement | Refusal>,
  /**
   * Clearing a test booking (lib/test-bookings.ts): only one still a test, and one already played too, since
   * nothing was played for real; all of it back.
   */
  opts: {
    test?: boolean;
    /**
     * False when the venue is closing the time this booking held (a closed day, a rain-out, a court out of service):
     * the freed place is then offered to nobody, since the time is not open (lib/counter-refunds.ts `venueCancel`).
     */
    offer?: boolean;
    /** Written in the cancellation's own transaction, after the refund: how a closure takes the freed time in the same breath. */
    within?: (booking: Booking) => Promise<void>;
  } = {}
): Promise<CancelResult> {
  const db = getDb();
  const row = await db
    .prepare("SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE UPPER(b.code) = UPPER(?)")
    .get(code.trim()) as BookingRow | undefined;
  if (!row) return refuse("BOOKING_NOT_FOUND");
  const booking = toBooking(row);
  if (booking.status === "cancelled") return refuse("ALREADY_CANCELLED");
  if (opts.test && row.test !== true) return { ok: false, error: "This is not a test booking." };
  // Cancelling would drop the only record of what is out and what is held
  // against it, so settle the hire first even from the admin side.
  if (await hasOpenHire(booking.id))
    return { ok: false, error: "The kit for this booking is still out. Take it back in first." };
  // Over: there is nothing left to cancel, and a refund would be money out for
  // an hour that was used. One under way can still be called off (a leak, a
  // power cut) and refunded.
  const { zone } = await venueHours((await getCourt(booking.courtId))!.venueId);
  const played = isPastSlot(booking.date, booking.endHour, zone);
  if (played && !opts.test) return refuse("CANCEL_PLAYED");
  const plan = settlement ? await settlement(booking) : { share: 1 };
  if ("ok" in plan) return plan;

  const claimed = await db.transaction(async () => {
    const done = await db
      .prepare(`UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'confirmed'${opts.test ? " AND test" : ""}`)
      .run(booking.id);
    if (done.changes !== 1) return false;
    await releaseBooking(booking.id);
    // Where the route tells the customer (staff's cancellation, a closure), a stop before it does is found again (lib/notices-owed.ts, G11).
    if (!opts.test) await noticeOwed(booking.id, "booking_cancelled_by_venue");
    if (plan.keptPercent !== undefined)
      await db.prepare("UPDATE bookings SET late_cancelled = 1, late_kept_percent = ? WHERE id = ?").run(plan.keptPercent, booking.id);
    const owed = (await plan.owe?.(booking.id)) ?? false;
    await refundBooking(booking.id, plan.share, plan.backAs, owed);
    await plan.settle?.(booking.id);
    // Staff or the venue cancelling a make-up place: the make-up comes back (lib/class-makeups.ts). A test booking is none.
    if (booking.classId && !opts.test) await (await import("./class-makeups")).restoreMakeupTx(booking.id);
    // A class place a membership included goes back to the month, unless staff recorded it as a late cancellation (lib/class-allowances.ts).
    if (booking.classId && plan.keptPercent === undefined) await (await import("./class-allowances")).giveBackIncludedTx(booking.id);
    await opts.within?.({ ...booking, status: "cancelled" });
    return true;
  })();
  if (!claimed) return refuse("ALREADY_CANCELLED");
  // A freed place goes to whoever has waited longest (not one already played, nor time the venue is closing).
  if (played || opts.offer === false) return { ok: true, booking: { ...booking, status: "cancelled" } };
  if (booking.classId) await offerClassPlace(booking.classId);
  else await offerSlotPlace(booking.courtId, booking.date);
  return { ok: true, booking: { ...booking, status: "cancelled" } };
}

export type RescheduleResult =
  | {
      ok: true;
      booking: Booking;
      from: { date: string; startMin: number; endMin: number; startHour: number; endHour: number; courtId: number };
      /** What the price went up (or down) by; 0 when it stayed as it was. */
      priceChange: number;
      /** What the new time costs against the old at today's rates, when the price was left as paid. */
      unchargedDifference: number;
      /**
       * What the move does to the money (lib/move-money.ts): the price now and at the new time, and where the difference goes: the
       * price (unpaid), back the way it was paid (paid and cheaper), the account (invoiced), or nowhere (kept as paid). Shown before
       * the move is confirmed, in a preview, and the same as what the move then does.
       */
      money: MoveMoney;
      /** A lesson the venue moved: its price stays as agreed whatever the new time costs (lib/lesson-venue-moves.ts). */
      keepsAgreedPrice?: boolean;
      /** A deposit paid online was above the new, lower price: this much of it is owed back on its payment (lib/paid-within-price.ts). */
      owedBack?: number;
      /**
       * On an invoice to a company or school account already issued: the invoice stays as issued and the booking keeps
       * the price it was invoiced at; a move to a cheaper court or time is this much credited to the account, as a credit
       * note against that invoice (lib/accounts.ts `creditAccountForMove`). Absent when nothing was credited.
       */
      accountCredited?: number;
      /** The court's rules staff went past, to be recorded. */
      overrides?: PolicyBreach[];
      /** Where it went (or, previewed or held, would go). */
      to: { date: string; startMin: number; endMin: number; courtId: number; courtName: string };
      /** Previewed only: nothing was changed. */
      preview?: true;
      /** Held only, for a game's proposal: the booking has not moved. */
      held?: true;
      /** A lesson given to another coach (lib/lesson-coaches.ts): who from and to, and what it did to the money. */
      coachChange?: import("./lesson-coaches").CoachChange;
    }
  | Refusal;

/** An open game on a booking, as moving the booking needs it (lib/game-moves.ts). */
export async function gameUnder(bookingId: number): Promise<{ id: number; status: string; players: number; pendingMove: number | null } | null> {
  const row = (await getDb()
    .prepare(
      `SELECT g.id, g.status,
              (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status = 'accepted') AS players,
              (SELECT m.id FROM game_moves m WHERE m.game_id = g.id AND m.status = 'pending') AS pending_move
         FROM open_games g WHERE g.booking_id = ?`
    )
    .get(bookingId)) as { id: number; status: string; players: number; pending_move: number | null } | undefined;
  return row ? { id: row.id, status: row.status, players: row.players, pendingMove: row.pending_move } : null;
}

/** Shares players of a booking's open game have paid online and still count towards it. */
async function gameSharesPaid(bookingId: number): Promise<number> {
  const row = (await getDb()
    .prepare(
      `SELECT COALESCE(SUM(op.amount - op.refund_due), 0)::float AS paid
         FROM online_payments op JOIN open_game_players p ON p.id = op.game_player_id JOIN open_games g ON g.id = p.game_id
        WHERE g.booking_id = ? AND op.purpose = 'share' AND op.status = 'paid'`
    )
    .get(bookingId)) as { paid: number };
  return Number(row.paid);
}

/** The booking changed while it was being moved: it is refused rather than moved from a time it no longer has. */
class BookingChanged extends Error {}
/** A preview: everything done, then undone. */
class PreviewOnly extends Error {}
/** The new price is below what shares paid on the booking: the move is undone and refused (lib/paid-within-price.ts). */
class PaidAboveNewPrice extends Error {
  constructor(readonly refusal: Refusal) {
    super("PAID_ABOVE_PRICE");
  }
}
/** A lesson's coach was booked for the new time while it was being moved. */
class CoachTaken extends Error {}

/** The parts of `span` that `taken` does not cover. */
function outside(span: Span, taken: Span): Span[] {
  if (!overlaps(span, taken)) return [span];
  const parts: Span[] = [];
  if (span.start < taken.start) parts.push({ start: span.start, end: taken.start });
  if (taken.end < span.end) parts.push({ start: taken.end, end: span.end });
  return parts;
}

/** Move a booking's claims to another court and time, inside the caller's transaction. Throws `23P01` when it is held. */
async function reclaimBooking(booking: Booking, court: Court, date: string, span: Span, zone: string, policy: BookingPolicy): Promise<void> {
  await unclaim({ kind: "booking", bookingId: booking.id });
  await claim({
    court,
    source: { kind: "booking", bookingId: booking.id },
    date,
    span,
    zone,
    places: booking.players ?? 1,
    ...claimBuffers(policy),
  });
  await getDb()
    .prepare("UPDATE bookings SET court_id = ?, date = ?, start_min = ?, end_min = ?, starts_at = ?, ends_at = ? WHERE id = ?")
    .run(court.id, date, span.start, span.end, instantOf(date, span.start, zone).toISOString(), instantOf(date, span.end, zone).toISOString(), booking.id);
}

/** When a booking was made, for the last-minute price it was given. */
function bookedAtOf(booking: Booking): number | undefined {
  const at = Date.parse(`${booking.createdAt.replace(" ", "T")}${booking.createdAt.includes("Z") ? "" : "Z"}`);
  return Number.isFinite(at) ? at : undefined;
}

/**
 * Move a booking to another date or time — the same length, at the same
 * venue, for the same sport — keeping its code, how it was paid, its extras
 * and any promo. The alternative is cancel-and-book-again, which is a new
 * code, a refund to sort out and, for the customer, the risk the time they
 * had goes while they rebook.
 *
 * It stays on its court when that is free then, and otherwise goes to
 * another court of the same sport (or to `courtId`, for staff choosing one).
 *
 * Customers may change a booking up to the same cutoff as cancelling it, to a
 * time inside the booking window and the court's booking policy. Staff may
 * change it at any time before it has finished, outside the policy too
 * (returned as `overrides`, to be recorded).
 *
 * The price follows the court time: an unpaid booking is repriced at the new
 * time's rate, up or down. A paid one keeps what was paid — a customer may not
 * move it somewhere dearer (they would be playing peak hours for an off-peak
 * price), and staff who do so have chosen not to charge the difference.
 *
 * A lesson moves with its coach (lib/coaching.ts), or, a manager choosing
 * (`coachId`), to another active coach of the venue for its sport: the coach
 * must take lessons through the new time (their hours, not on time off),
 * which no manager's override passes, and is claimed for it in the same
 * transaction as the court, under the constraint that keeps a coach in one
 * lesson at a time. Another coach's fee is theirs for its length. Not yet
 * paid, the price changes by the difference; paid, `coachMoney` says whether
 * the price stays as paid or the difference is owed or given back, settled in
 * the same transaction under the booking's lock (lib/lesson-coaches.ts
 * applyCoachChange). The coach is told (lib/coach-schedule.ts
 * notifyLessonMoved).
 */
async function rescheduleBookingOnce(
  code: string,
  to: {
    date: string;
    start?: number;
    startHour?: number;
    courtId?: number;
    /** Staff allowed to (a manager) going past the new court's booking policy; recorded by the caller. */
    override?: boolean;
    /**
     * A manager's override of an advisory launch or tide window for the new time (lib/window-overrides.ts), authorised by the
     * caller's route; written with the move, in its transaction. A hard window and the clocks changing still refuse.
     */
    windowOverride?: WindowOverrideRecord;
    /** Work out what it would do, and undo it: nothing changes. */
    preview?: boolean;
    /**
     * The caller is moving the booking's open game with it, players and all
     * (lib/game-moves.ts): a manager's change, or a proposal the players
     * answered. Without it, a booking whose game has players is refused.
     */
    game?: boolean;
    /** Hold the new time for a game's proposal instead of moving: a claim of its own, until `expiresAt`. */
    hold?: { moveId: number; expiresAt: Date };
    /** Moving onto the time this proposal held. */
    fromHold?: number;
    /** A lesson, staff only: to this coach of the venue instead of its own. */
    coachId?: number;
    /**
     * Staff moving a paid booking to a cheaper time: give the difference back the way it was paid (`refund`, the default while the
     * customer could still have changed it themselves) or keep it (`keep`, the default after). A customer's move always gives it back.
     */
    difference?: DifferenceChoice;
    /** A paid lesson to another coach: keep the price as paid, or adjust it by the difference (lib/lesson-coaches.ts). */
    coachMoney?: "keep" | "adjust";
    /** Who gave it to another coach, for the record. */
    changedBy?: { adminId: number | null; name: string };
    /** A lesson's coach told by the caller instead, once for several weeks moved together (lib/series-moves.ts). */
    quietCoach?: boolean;
    /** Internal manager-authorised counter flow only; never accepted from customer routes. */
    counterFee?: { adminId: number; expectedCents: number; expectedDate: string; expectedStart: number; expectedCourtId: number; expectedChanges: number; via?: import("./types").CounterMethod; expectedMoney?: unknown };
  },
  by: "staff" | "customer"
): Promise<RescheduleResult> {
  const db = getDb();
  const row = (await db
    .prepare(
      "SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE UPPER(b.code) = UPPER(?)"
    )
    .get(code.trim())) as BookingRow | undefined;
  if (!row) return refuse("BOOKING_NOT_FOUND");
  const booking = toBooking(row);
  const fee = to.counterFee;
  const feeState = row as BookingRow & { reschedule_customer_changes: number; cancel_terms: unknown };
  const soldFee = by === "customer" ? rescheduleFeeDue(readStoredTerms(feeState.cancel_terms), feeState.reschedule_customer_changes) : 0;
  const matchesFee = (changes: number, cents: number) => !!fee && by === "customer" && !to.hold && to.fromHold === undefined && !to.game &&
    cents > 0 && fee.expectedCents === cents && fee.expectedChanges === changes && fee.expectedDate === booking.date &&
    fee.expectedStart === booking.startMin && fee.expectedCourtId === booking.courtId && (to.preview || !!fee.via);
  // Test bookings never generate real counter takings. A paid change for one stays staff-assisted without collection.
  if (fee && booking.test) return refuse("RESCHEDULE_FEE_SALE_FAILED");
  if (fee && !matchesFee(feeState.reschedule_customer_changes, soldFee)) return refuse("RESCHEDULE_CHANGED");
  if (soldFee > 0 && !fee) return refuse("RESCHEDULE_FEE_COUNTER", { amount: money((soldFee / 100).toFixed(2)) });
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  if (booking.classId !== null) return refuse("RESCHEDULE_CLASS");
  if (booking.checkedInAt) return refuse("RESCHEDULE_CHECKED_IN");
  // An open game: a called-off one changes nothing; one with nobody in it
  // moves with its booking; one with players moves only as an explicit change
  // they are asked about (lib/game-moves.ts), never once it has begun.
  const game = await gameUnder(booking.id);
  const live = game !== null && game.status !== "cancelled";
  if (live && game.pendingMove !== null && game.pendingMove !== to.hold?.moveId && game.pendingMove !== to.fromHold) return refuse("RESCHEDULE_PROPOSED");
  if (live && game.players > 0) {
    const { zone: z } = await courtVenueHours(booking.courtId);
    if (minutesUntil(booking.date, booking.startMin, z) <= 0) return refuse("RESCHEDULE_GAME_STARTED");
    if (!to.game) return refuse("RESCHEDULE_GAME");
  }
  // Friends have paid their share for this time: moving it is for the venue,
  // who can square it with them. A game's players are asked themselves.
  const friendsPaid = booking.sharesPaid - (booking.depositPaid ?? 0) - (booking.counterPart ?? 0) - (live ? await gameSharesPaid(booking.id) : 0);
  if (by === "customer" && friendsPaid > 0.005) return refuse("RESCHEDULE_SHARED");
  // A lesson keeps its coach unless staff choose another; an open game's proposal never holds a coach's time.
  if (to.coachId !== undefined && !booking.coachId) return refuse("COACH_NOT_FOUND");
  if (booking.coachId && (to.hold || to.fromHold !== undefined)) return refuse("RESCHEDULE_COACH");
  const coachChanging = !!booking.coachId && to.coachId !== undefined && to.coachId !== booking.coachId;
  if (coachChanging) {
    if (by === "customer") return refuse("RESCHEDULE_COACH");
    // A lesson pack's entries are not moved onto another coach's lesson; a paid one needs the manager's word on the money.
    const why = await (await import("./lesson-coaches")).coachChangeRefusal(booking, to.coachMoney);
    if (why) return why;
  }
  if (await hasOpenHire(booking.id)) return refuse("KIT_STILL_OUT");

  const fromCourt = await bookedCourt(booking);
  if (!fromCourt) return refuse("COURT_NOT_FOUND");
  const start = to.start ?? (to.startHour === undefined ? NaN : minutesOf(to.startHour));
  if (!isMinute(start) || !isValidDateString(to.date)) return refuse("SLOT_PAST");
  // Paid with a pass that is over before the new day: moved there it would be a session the pass could not have paid (ADR 0062).
  if (to.date > booking.date) {
    const ends = await passEndingBefore(booking.id, to.date);
    if (ends) return refuse("FX8_MOVE_PAST_PASS", { date: ends });
  }
  const length = booking.endMin - booking.startMin;
  const span = { start, end: start + length };
  const { zone } = await courtVenueHours(booking.courtId);
  if (by === "customer") {
    const tooLate = await customerChangeRefusal(booking);
    if (tooLate) return tooLate;
    const limited = await customerRescheduleLimitRefusal(booking.id, to.date);
    if (limited) return limited;
  } else if (minutesUntil(booking.date, booking.endMin, zone) <= 0) {
    return { ok: false, error: "That booking has already finished." };
  } else if (booking.coachId) {
    // A lesson already under way, or one the instructor has marked somebody present at, is not moved (lib/lesson-venue-moves.ts).
    if (minutesUntil(booking.date, booking.startMin, zone) <= 0) return refuse("LESSON_STARTED");
    if (await (await import("./attendance")).attendanceTaken({ kind: "lesson", id: booking.id })) return refuse("LESSON_ATTENDED");
  }
  if (by === "customer" && !isBookableDate(to.date, zone, await venueAheadDays(fromCourt.venueId))) return refuse("DATE_OUT_OF_WINDOW");
  if (by === "customer") {
    const house = await houseRuleRefusal({ venueId: fromCourt.venueId, phone: booking.phone, userId: row.user_id, dates: [to.date], excluding: booking.id, online: true });
    if (house) return house;
  }
  if (minutesUntil(to.date, span.start, zone) <= 0) return refuse("SLOT_PAST");
  if (await getVenueClosure(fromCourt.venueId, to.date)) return refuse("VENUE_CLOSED");
  // A lesson: its coach (or the one staff chose) takes lessons through the new time; whether they are free is the claim's to say.
  let lesson: { coachId: number; name: string; fee: number; fromName: string } | null = null;
  if (booking.coachId) {
    const { coachById, coachWorks } = await import("./coaching");
    const coach = await coachById(to.coachId ?? booking.coachId);
    if (!coach || !coach.active || coach.venueId !== fromCourt.venueId || !coach.sports.includes(booking.sport)) return refuse("COACH_NOT_FOUND");
    if (!coachWorks(coach, to.date, span)) return refuse("COACH_NOT_WORKING", { name: coach.name });
    const fromName = coach.id === booking.coachId ? coach.name : ((await coachById(booking.coachId))?.name ?? "");
    lesson = { coachId: coach.id, name: coach.name, fee: coach.id === booking.coachId ? (booking.coachFee ?? 0) : roundMoney((coach.rate * length) / 60), fromName };
  }
  const sameCoach = lesson === null || lesson.coachId === booking.coachId;

  // The courts it could go to, its own first.
  let candidates: Court[];
  if (to.courtId !== undefined) {
    const chosen = await getCourt(to.courtId);
    if (!chosen) return refuse("COURT_NOT_FOUND");
    if (chosen.retiredAt) return refuse("COURT_RETIRED", { court: chosen.name });
    if (chosen.venueId !== fromCourt.venueId)
      return { ok: false, error: "A booking can only move within the same venue." };
    if (!courtOffers(chosen, booking.sport))
      return {
        ok: false,
        error: `${chosen.name} is not booked for ${activityName(booking.sport)}.`,
      };
    candidates = [courtFor(chosen, booking.sport)];
  } else {
    candidates = [
      fromCourt,
      ...(
        (await db
          .prepare(`SELECT c.* FROM courts c WHERE c.venue_id = ? AND ${offersSql()} AND c.id != ? ORDER BY c.id`)
          .all(fromCourt.venueId, booking.sport, fromCourt.id)) as CourtRow[]
      ).map((r) => courtFor(toCourt(r), booking.sport)),
    ];
  }
  const sameTime = to.date === booking.date && span.start === booking.startMin;
  if (sameTime && sameCoach && candidates.length === 1 && candidates[0].id === fromCourt.id) return refuse("RESCHEDULE_SAME");
  if (sameTime && sameCoach && to.courtId === undefined) return refuse("RESCHEDULE_SAME");

  const days = await courtDays(candidates, to.date);
  // Moved by the customer, re-priced on the same terms as booking online: a member's rate for their own proved or linked number.
  const member = (date: string) =>
    memberPricing(fromCourt.venueId, booking.phone, date, by === "customer" ? { userId: (row as { user_id?: number | null }).user_id ?? null, by } : undefined);
  const rules = await peakRules(fromCourt.venueId);
  const players = booking.players ?? 1;
  // What the old time cost when booked: a last-minute price stays with the time
  // it was given for, so moving away from it costs the difference.
  const fromPolicy = await policyFor(fromCourt);
  // A booking given a last-minute price keeps it where its terms still hold at the new time (the minutes of it that start within the
  // window from when it was made), and not otherwise; one never given it never earns one by moving (pricing.md, last-minute prices).
  const lastMinuteAt = (row as { last_minute?: number | boolean }).last_minute ? bookedAtOf(booking) : undefined;
  const movePromo = by === "customer" ? await restrictedMovePromo(booking.id) : null;
  const oldPrice = quoteBooking(fromCourt, fromPolicy, booking.date, { start: booking.startMin, end: booking.endMin }, await member(booking.date), rules, lastMinuteAt, players, booking.games ?? null).total;
  const newMember = await member(to.date);
  let firstRefusal: Refusal | null = null;

  for (const court of candidates) {
    const day = days.get(court.id)!;
    // The court's rules for the new time, its length included: a court that
    // does not sell bookings that long does not take this one either.
    // Managers may go past them, and it is recorded.
    const allBreaches = policyBreaches(day.policy, span, day, minutesUntil(to.date, span.start, zone));
    // An advisory window a manager overrides with a reason (ADR 0046); a hard one, and the clocks changing, never.
    const windowPast = by === "staff" && allBreaches.includes("WINDOW") && mayGoPastWindow(to.windowOverride, day.launch);
    if (by === "staff" && to.windowOverride && allBreaches.includes("WINDOW") && day.launch?.strength === "hard") {
      firstRefusal ??= refuse("SAFE1_WINDOW_HARD");
      continue;
    }
    const breaches = windowPast ? allBreaches.filter((b) => b !== "WINDOW") : allBreaches;
    if (breaches.length > 0 && (breaches.includes("CLOCK") || breaches.includes("WINDOW") || !(by === "staff" && to.override === true))) {
      // The first it breaks; but where a manager's override is not the reason it stops, the clocks changing and the window are said.
      const goesPast = by === "staff" && to.override === true;
      firstRefusal ??= breachRefusal(day.policy, span, breaches.includes("CLOCK") ? "CLOCK" : goesPast ? "WINDOW" : breaches[0], day.launch);
      continue;
    }
    // A sign-off the activity asks for there must still hold on the new date, and be the customer's own.
    let need: "certification" | "any" | null = day.policy.certification ? "certification" : day.policy.signOff ? "any" : null;
    // And at a time the door is the way in (an unmanned resource outside staffed hours) the door asks the same of everybody, as it does at
    // booking (ADR 0058): a booking moved from the counter's hours into the dark is asked now, not at the door with the money taken. A
    // booking made for an approval's in-person step is the assessment itself and is not asked.
    if (need === null && !booking.classId && (await opensByDoor(court, span.start, span.end)) && !(await db.prepare("SELECT 1 FROM approval_requests WHERE booking_id = ?").get(booking.id)))
      need = await signOffNeeded(court, court.venueId, booking.sport);
    if (need) {
      const bookedBy =((await db.prepare("SELECT user_id FROM bookings WHERE id = ?").get(booking.id)) as { user_id: number | null }).user_id;
      // Everybody taking part, each still on their own (lib/participants.ts); the first without one named.
      let lacking: { name: string | null } | null = null;
      for (const place of await bookingPlaces(booking.id)) {
        const holds =
          place.customer !== (place.participantId !== null) &&
          (await signOffHolds({
            venueId: court.venueId,
            sport: booking.sport,
            until: to.date,
            phone: booking.phone,
            userId: bookedBy,
            channel: by,
            need,
            participant: place.customer ? null : place.participantId,
          }));
        if (!holds) {
          lacking = { name: place.customer ? null : place.name };
          break;
        }
      }
      const held = lacking === null;
      if (lacking && !(by === "staff" && to.override === true)) {
        firstRefusal ??= signOffRefusal(need, activityName(booking.sport), lacking.name);
        continue;
      }
      if (!held) breaches.push("SIGN_OFF");
    }
    // A members' session: each taking a place still a member on the new date (lib/entitlements.ts), the customer's own place too.
    const placesNow = await bookingPlaces(booking.id);
    const movedBy = ((await db.prepare("SELECT user_id FROM bookings WHERE id = ?").get(booking.id)) as { user_id: number | null } | undefined)?.user_id ?? null;
    const notMember = await membersOnlyRefusal({
      venueId: court.venueId,
      court,
      classId: booking.classId ?? null,
      participants: placesNow.flatMap((p) => (!p.customer && p.participantId !== null ? [{ id: p.participantId, name: p.name ?? "" }] : [])),
      customer: placesNow.some((p) => p.customer) ? { phone: booking.phone, userId: movedBy, by } : null,
      dates: [to.date],
    });
    // Eligibility: no override goes past it (ADR 0026).
    if (notMember) {
      firstRefusal ??= notMember;
      continue;
    }
    // Another coach's fee in place of the one on it.
    const feeChange = lesson ? lesson.fee - (booking.coachFee ?? 0) : 0;
    const newQuoted = quoteBooking(court, day.policy, to.date, span, newMember, rules, lastMinuteAt, players, booking.games ?? null);
    const newQuote = newQuoted.total;
    const promoRefusal = await movePromoRefusal(movePromo, to.date, span, court, booking.sport, newQuote);
    if (promoRefusal) { firstRefusal ??= promoRefusal; continue; }
    const delta = Math.round((newQuote - oldPrice + feeChange) * 100) / 100;
    const paid = booking.paymentStatus === "paid";
    // On an account's invoice already issued: its price stands as invoiced, as a paid booking's does (a move is never a
    // silent change to what was issued). Cheaper, the difference is credited to the account; dearer, it is not charged.
    const invoiced = (row as { account_invoice_id?: number | null }).account_invoice_id != null && !coachChanging;
    const settled = paid || invoiced;
    let coachChange: import("./lesson-coaches").CoachChange | undefined;
    if (settled && delta > 0 && by === "customer") return refuse("RESCHEDULE_DEARER", { amount: delta.toFixed(2) });
    // A lesson the venue moves keeps the price agreed: the new time may price differently, but the customer is not charged more or
    // given back less without a choice (a manager's price adjustment); only another coach's fee still changes it (lib/lesson-venue-moves.ts).
    const keepsAgreed = by === "staff" && !!booking.coachId;
    // Staff moving a booking on an issued invoice to a dearer time: it would not be billed (a debit line on the next invoice is a
    // receipt of its own, not built), so it is refused, with the way out, rather than reported and left uncharged (audit C5).
    if (invoiced && by === "staff" && !keepsAgreed && delta > 0.005) return refuse("RESCHEDULE_INVOICED_DEARER", { amount: delta.toFixed(2) });
    const chargeDelta = keepsAgreed ? (coachChanging ? feeChange : 0) : delta;
    // A payment page open for the old price would settle it short.
    if (!settled && chargeDelta > 0 && (await paymentPageOpen(booking.id))) return refuse("RESCHEDULE_PAGE_OPEN");
    // The price at the new time: the discounts it was given stay as the amounts they took off, but never make the time free (audit D3).
    const priceChange = settled ? 0 : roundMoney(movedTotal(booking.totalPrice, oldPrice, newQuote, chargeDelta) - booking.totalPrice);
    // The part of a cheaper move the account is credited for (a lesson keeps its agreed price, so nothing).
    const accountCredit = invoiced && !keepsAgreed && delta < 0 ? roundMoney(Math.min(-delta, booking.totalPrice)) : 0;
    // A paid booking moved to a cheaper time: the difference goes back the way it was paid (lib/move-money.ts), unless staff keep it. Staff's
    // move past the free cancellation deadline keeps it by default, as before. A stricter customer move rule does not alter staff money handling.
    const cheaperPaid = paid && !invoiced && !keepsAgreed && !coachChanging && !to.hold && delta < -0.005;
    const beforeCutoff = by === "customer" || isWithinCancelWindow(booking.date, booking.startHour, await cancelCutoffForBooking(booking.id), zone);
    const choice: DifferenceChoice = by === "customer" ? "refund" : (to.difference ?? (beforeCutoff ? "refund" : "keep"));
    const from = { date: booking.date, startMin: booking.startMin, endMin: booking.endMin, startHour: booking.startHour, endHour: booking.endHour, courtId: fromCourt.id };
    const where = { date: to.date, startMin: span.start, endMin: span.end, courtId: court.id, courtName: court.name };
    // The money as it is before the transaction reads the booking under its lock; what it finds there replaces this.
    let money: MoveMoney = {
      oldPrice: booking.totalPrice,
      newPrice: roundMoney(booking.totalPrice + priceChange),
      difference: settled ? delta : priceChange,
      settles: invoiced ? (accountCredit > 0 ? "account" : "kept") : paid ? "kept" : priceChange === 0 ? "none" : "price",
      ...(accountCredit > 0 ? { account: accountCredit } : {}),
      ...(soldFee > 0 ? { rescheduleFee: soldFee / 100 } : {}),
      // The booking was given a last-minute price at its first time, and none of the new time still qualifies for one.
      ...(lastMinuteAt !== undefined && !keepsAgreed && quoteBooking(court, day.policy, to.date, span, newMember, rules, undefined, players, booking.games ?? null).total - newQuote < 0.005
        ? { lastMinuteLost: true }
        : {}),
    };
    const result = {
      ok: true as const,
      from,
      to: where,
      priceChange,
      // A paid lesson's coach fee is settled as the manager chose (lib/lesson-coaches.ts), not left uncharged here.
      unchargedDifference: (paid && accountCredit === 0) || keepsAgreed || (invoiced && accountCredit === 0) ? Math.round((delta - (coachChanging ? feeChange : 0)) * 100) / 100 : 0,
      ...(accountCredit > 0 ? { accountCredited: accountCredit } : {}),
      ...(keepsAgreed ? { keepsAgreedPrice: true } : {}),
      ...(breaches.length > 0 ? { overrides: breaches } : {}),
    };
    // What the transaction gave back of a paid, cheaper booking, if it did.
    const gave: { back: { amount: number; how: "online" | "counter" | "credit" } | null } = { back: null };
    let owedBack = 0;
    let feeReceipt: { number: string; path: string } | undefined;
    try {
      await withTransaction(async () => {
        feeReceipt = undefined;
        owedBack = 0;
        gave.back = null;
        // Nothing changed since it was read: the game first, then the booking,
        // in the order every change to a game takes them (lib/games.ts).
        const g = live ? ((await db.prepare("SELECT status FROM open_games WHERE id = ? FOR UPDATE").get(game.id)) as { status: string }) : null;
        const now = (await db
          .prepare(
            `SELECT status, date, start_min, end_min, court_id, coach_id, payment_status, paid_via, user_id, phone, total_price::float AS total_price,
                    shares_paid::float AS shares_paid, deposit_paid::float AS deposit_paid, account_invoice_id
               FROM bookings WHERE id = ? FOR UPDATE`
          )
          .get(booking.id)) as {
          status: string; date: string; start_min: number; end_min: number; court_id: number; coach_id: number | null; payment_status: string; paid_via: string | null;
          user_id: number | null; phone: string; total_price: number; shares_paid: number; deposit_paid: number; account_invoice_id: number | null;
        };
        if (now.status !== booking.status || now.date !== booking.date || now.start_min !== booking.startMin || now.end_min !== booking.endMin || now.court_id !== booking.courtId)
          throw new BookingChanged();
        if ((now.coach_id ?? null) !== (booking.coachId ?? null)) throw new BookingChanged();
        if (by === "customer") {
          const limited = (await customerChangeRefusal(booking)) ?? (await customerRescheduleLimitRefusal(booking.id, to.date));
          if (limited) throw new MoveRefused(limited);
          // Every customer path (including open game holds and their completion) obeys the same household limits.
          // Read the target-day bookings in the serializable move transaction, so concurrent moves cannot both exceed the limit.
          const house = await houseRuleRefusal({ venueId: court.venueId, phone: now.phone, userId: now.user_id, dates: [to.date], excluding: booking.id, online: true });
          if (house) throw new MoveRefused(house);
          // Recheck attendance for every customer move, not only fee-bearing ones.
          if (await db.prepare("SELECT booking_id FROM check_ins WHERE booking_id = ? AND checked_in_at IS NOT NULL").get(booking.id)) throw new MoveRefused(refuse("RESCHEDULE_CHECKED_IN"));
          const liveFee = (await db.prepare("SELECT cancel_terms, reschedule_customer_changes FROM bookings WHERE id = ?").get(booking.id)) as { cancel_terms: unknown; reschedule_customer_changes: number };
          const cents = rescheduleFeeDue(readStoredTerms(liveFee.cancel_terms), liveFee.reschedule_customer_changes);
          if (fee ? !matchesFee(liveFee.reschedule_customer_changes, cents) : cents > 0) throw new MoveRefused(refuse("RESCHEDULE_CHANGED"));
          const promoRefusal = await movePromoRefusal(await restrictedMovePromo(booking.id), to.date, span, court, booking.sport, newQuote);
          if (promoRefusal) throw new MoveRefused(promoRefusal);
        }
        // Paid, part-paid, re-priced or put on an invoice meanwhile: what was decided about the money no longer holds, and the move is
        // refused rather than settled on figures that are not the booking's now.
        if (
          now.payment_status !== booking.paymentStatus ||
          (now.paid_via ?? null) !== (row.paid_via ?? null) ||
          Math.abs(Number(now.deposit_paid ?? 0) - Number(booking.depositPaid ?? 0)) > 0.005 ||
          Math.abs(Number(now.shares_paid) - booking.sharesPaid) > 0.005 ||
          Math.abs(Number(now.total_price) - booking.totalPrice) > 0.005 ||
          (now.account_invoice_id ?? null) !== ((row as { account_invoice_id?: number | null }).account_invoice_id ?? null)
        )
          throw new BookingChanged();
        if (g && g.status !== "cancelled" && !to.game) {
          const again = await gameUnder(booking.id);
          if (again && (again.players > 0 || (again.pendingMove !== null && again.pendingMove !== to.hold?.moveId))) throw new BookingChanged();
        }
        // Somebody qualified on shift for the new time, where the activity there asks for one (lib/rosters.ts): a move of
        // time or court is asked as a booking is. A change of coach alone moves nothing the roster is asked about.
        const movesSession = to.date !== booking.date || span.start !== booking.startMin || court.id !== booking.courtId;
        // A day closed while this was being moved onto it: asked again here, where a closure that reads what is booked meets it (closeVenueDay).
        if (to.date !== booking.date && (await getVenueClosure(court.venueId, to.date))) throw new SupervisorMissing(refuse("VENUE_CLOSED"));
        if (movesSession) {
          // The hours and rules at the new time, asked again here from the court as it is now (ADR 0069, B14): the ones it was checked
          // against above are older than this transaction. Only what is new since is refused (NOTICE is a matter of the clock, not an edit),
          // and a manager's override goes past what it went past before, never past the clocks changing or a window.
          const liveHome = await getCourt(court.id);
          if (liveHome) {
            const liveDay = await courtDay(courtFor(liveHome, booking.sport), to.date);
            const fresh = policyBreaches(liveDay.policy, span, liveDay, minutesUntil(to.date, span.start, liveDay.zone)).filter(
              (b) => b !== "NOTICE" && b !== "WINDOW" && !allBreaches.includes(b)
            );
            if (fresh.length > 0 && (fresh.includes("CLOCK") || !(by === "staff" && to.override === true)))
              throw new SupervisorMissing(breachRefusal(liveDay.policy, span, fresh.includes("CLOCK") ? "CLOCK" : fresh[0], liveDay.launch));
          }
          const bare = await supervisionRefusal({ venueId: court.venueId, courtId: court.id, sport: booking.sport, date: to.date, span, zone, exceptBookingId: booking.id });
          if (bare) throw new SupervisorMissing(bare);
        }
        if (to.hold) {
          // The booking keeps its own time; the new time is held beside it. Where
          // the two overlap on floor the booking already holds (the same court, or
          // a court sharing its floor: a pitch over it, a court under it), only the
          // part outside the booking's time is held there; the rest of the new
          // court's floor is held for all of it.
          // What the booking keeps now, as its claims were made, not as the rules are today: its `occupied`,
          // and the separation it keeps, which nothing else's time may enter (the hold included).
          const kept = (await db
            .prepare("SELECT buffer_before, buffer_after, separation_before, separation_after FROM claims WHERE booking_id = ? AND active LIMIT 1")
            .get(booking.id)) as { buffer_before: number; buffer_after: number; separation_before: number; separation_after: number } | undefined;
          const ownSpan = {
            start: booking.startMin - Math.max(Number(kept?.buffer_before ?? 0), Number(kept?.separation_before ?? 0)),
            end: booking.endMin + Math.max(Number(kept?.buffer_after ?? 0), Number(kept?.separation_after ?? 0)),
          };
          // The new time with its operational time; separation, on a court of one place, is kept by the hold's
          // outer edges (less what the operational time already keeps), and on a shared facility held as places.
          const p = policyBuffers(day.policy);
          const newSpan = occupiedFor(court.capacity, span, p);
          const edge = (part: Span) => ({
            separationBefore: part.start === newSpan.start ? Math.max(0, p.sepBefore - p.before) : 0,
            separationAfter: part.end === newSpan.end ? Math.max(0, p.sepAfter - p.after) : 0,
          });
          const source = { kind: "move" as const, moveId: to.hold.moveId };
          const sameDay = to.date === booking.date;
          if (court.capacity === 1 && fromCourt.capacity === 1 && sameDay) {
            const own = new Set(await spacesOf(fromCourt.id));
            const mine = await spacesOf(court.id);
            const shared = mine.filter((s) => own.has(s));
            const rest = mine.filter((s) => !own.has(s));
            if (rest.length > 0) await claim({ court, source, date: to.date, span: newSpan, zone, expiresAt: to.hold.expiresAt, onlySpaces: rest, ...edge(newSpan) });
            if (shared.length > 0)
              for (const part of outside(newSpan, ownSpan))
                await claim({ court, source, date: to.date, span: part, zone, expiresAt: to.hold.expiresAt, onlySpaces: shared, ...edge(part) });
          } else if (court.capacity === 1) {
            const parts = court.id === fromCourt.id && sameDay ? outside(newSpan, ownSpan) : [newSpan];
            for (const part of parts) await claim({ court, source, date: to.date, span: part, zone, expiresAt: to.hold.expiresAt, ...edge(part) });
          } else if (p.turnover === "facility") {
            // A facility turned over whole: the hold keeps it clear on its outer edges as a booking would, except
            // where its own booking already keeps it (newSpan is the time alone here).
            const beside = court.id === fromCourt.id && sameDay;
            const parts = beside ? outside(newSpan, ownSpan) : [newSpan];
            const roomBefore = beside && newSpan.start >= ownSpan.end ? newSpan.start - ownSpan.end : Infinity;
            const roomAfter = beside && newSpan.end <= ownSpan.start ? ownSpan.start - newSpan.end : Infinity;
            for (const part of parts) {
              const first = part.start === newSpan.start;
              const last = part.end === newSpan.end;
              await claim({
                court,
                source,
                date: to.date,
                span: part,
                zone,
                places: players,
                expiresAt: to.hold.expiresAt,
                turnover: "facility",
                bufferBefore: first ? Math.min(p.before, roomBefore) : 0,
                separationBefore: first ? Math.min(p.sepBefore, roomBefore) : 0,
                bufferAfter: last ? Math.min(p.after, roomAfter) : 0,
                separationAfter: last ? Math.min(p.sepAfter, roomAfter) : 0,
              });
            }
          } else {
            const parts = court.id === fromCourt.id && sameDay ? outside(newSpan, ownSpan) : [newSpan];
            for (const part of parts) await claim({ court, source, date: to.date, span: part, zone, places: players, expiresAt: to.hold.expiresAt });
          }
        } else {
          if (to.fromHold !== undefined) await unclaim({ kind: "move", moveId: to.fromHold });
          // The claims are what decide: a booking, class, block, waiting-list offer or held move there refuses it.
          await reclaimBooking(booking, court, to.date, span, zone, day.policy);
          if (movesSession) {
            await db.prepare("UPDATE bookings SET reschedule_original_date = COALESCE(reschedule_original_date, ?), reschedule_customer_changes = reschedule_customer_changes + ? WHERE id = ?")
              .run(booking.date, by === "customer" ? 1 : 0, booking.id);
            if (fee && !to.preview) {
              const sale = await (await import("./counter-sales")).sellAtCounter({
                venueId: court.venueId, adminId: fee.adminId, customerName: booking.name,
                customerPhone: booking.phone || undefined, via: fee.via,
                items: [{ name: "Rescheduling fee " + booking.code, price: soldFee / 100, quantity: 1 }],
              });
              if (!sale.ok || !sale.sale.receipt) throw new MoveRefused(refuse("RESCHEDULE_FEE_SALE_FAILED"));
              await db.prepare("INSERT INTO reschedule_fee_sales (booking_id, change_number, sale_id, fee_cents) VALUES (?, ?, ?, ?)")
                .run(booking.id, fee.expectedChanges + 1, sale.sale.id, soldFee);
              feeReceipt = sale.sale.receipt;
            }
            if (by === "customer" && !to.preview) {
              await (await import("./reschedule-observations")).recordCustomerReschedule(booking.id, (instantOf(booking.date, booking.startMin, zone).getTime() - Date.now()) / 60_000, to.date !== booking.date);
            }
          }
          // A manager's override of an advisory window, with its reason, in this same transaction (lib/window-overrides.ts).
          if (windowPast && to.windowOverride && day.launch)
            await recordWindowOverride(to.windowOverride, {
              code: launchRefusal(day.launch, span).code,
              action: "moved",
              courtId: court.id,
              date: to.date,
              span,
              day: day.launch,
              booking: { id: booking.id, code: booking.code },
              who: booking.name,
            });
          // Who is on shift at the new time, kept with the booking (the old record stays as history).
          if (movesSession) await recordSupervisors({ session: { kind: "booking", id: booking.id }, venueId: court.venueId, courtId: court.id, sport: booking.sport, date: to.date, span, zone });
          if (lesson) {
            // The coach for the new time, after the courts (the order every claim locks in): taken, and the move is refused.
            await lockCoach(lesson.coachId);
            // Named to supervise another session then: a coach is one person with one schedule (lib/rosters.ts).
            if (await coachSupervising(lesson.coachId, to.date, span, zone, booking.id)) throw new CoachTaken();
            await db.prepare("DELETE FROM coach_claims WHERE booking_id = ?").run(booking.id);
            try {
              await db
                .prepare("INSERT INTO coach_claims (coach_id, booking_id, during) VALUES (?, ?, ?::tstzrange)")
                .run(lesson.coachId, booking.id, rangeLiteral(to.date, span.start, span.end, zone));
            } catch (err) {
              if (isConflict(err)) throw new CoachTaken();
              throw err;
            }
            await db.prepare("UPDATE bookings SET coach_id = ?, coach_fee = ? WHERE id = ?").run(lesson.coachId, lesson.fee, booking.id);
            // Another coach: on the record, and the money settled as the manager chose, under the booking's lock taken above.
            if (coachChanging)
              coachChange = await (await import("./lesson-coaches")).applyCoachChange(booking.id, {
                from: { id: booking.coachId!, name: lesson.fromName, fee: roundMoney(booking.coachFee ?? 0) },
                to: { id: lesson.coachId, name: lesson.name, fee: lesson.fee },
                ...(to.coachMoney ? { money: to.coachMoney } : {}),
                by: to.changedBy ?? null,
              });
          }
          if (breaches.length > 0) await db.prepare("UPDATE bookings SET policy_override = true WHERE id = ?").run(booking.id);
          await db.prepare("UPDATE bookings SET total_price = total_price + ? WHERE id = ?").run(priceChange, booking.id);
          // Repriced at the new time (not paid, not on an issued invoice, not a lesson keeping its agreed price): its lights are the new time's.
          if (!settled && !keepsAgreed) await db.prepare("UPDATE bookings SET lights_fee = ?, lights_from_min = ? WHERE id = ? AND class_id IS NULL").run(newQuoted.lights, newQuoted.lights > 0 ? (ratesOn(court, to.date).lights?.fromMin ?? null) : null, booking.id);
          // On an issued invoice to an account: the cheaper move is a credit note against it, in this transaction (lib/accounts.ts).
          if (accountCredit > 0) await (await import("./accounts")).creditAccountForMove(booking.id, accountCredit, "receipt.why.movedCheaper");
          // Lowered below what a deposit or shares paid on it: that part owed back, or the move refused (lib/paid-within-price.ts).
          if (priceChange < 0) {
            const kept = await keepPaidWithinPrice(booking.id);
            if (!kept.ok) throw new PaidAboveNewPrice(kept);
            if (kept.owedBack > 0) owedBack = kept.owedBack;
          }
          // Paid and moved to a cheaper time: what the customer paid above the new price goes back the way it was paid, or is kept
          // where staff chose so, in this same transaction, under the booking's lock (lib/move-money.ts; ADR 0067).
          if (cheaperPaid) {
            const plan = await planDifference({
              bookingId: booking.id,
              paidVia: now.paid_via,
              totalPrice: Number(now.total_price),
              sharesPaid: Number(now.shares_paid),
              depositPaid: Number(now.deposit_paid ?? 0),
              oldQuote: oldPrice,
              newQuote,
              delta,
              choice,
            });
            if (!("kind" in plan)) throw new MoveRefused(plan);
            const total = Number(now.total_price);
            const priceAfter = plan.kind === "refund" ? plan.priceAfter : movedTotal(total, oldPrice, newQuote, delta);
            if (plan.kind === "refund") {
              await returnDifference(
                { id: booking.id, code: booking.code, venueId: court.venueId, paidVia: now.paid_via, userId: now.user_id },
                plan,
                { by, admin: by === "staff" && to.changedBy ? { adminId: to.changedBy.adminId, name: to.changedBy.name } : null },
                { date: booking.date, startMin: booking.startMin, courtId: fromCourt.id },
                { date: to.date, startMin: span.start, courtId: court.id }
              );
              gave.back = { amount: plan.amount, how: plan.how };
              money = {
                oldPrice: roundMoney(plan.paidBefore + Number(now.shares_paid)),
                newPrice: plan.priceAfter,
                difference: roundMoney(-plan.amount),
                settles: "refund",
                refund: { amount: plan.amount, how: plan.how },
                ...(by === "staff" ? { canKeep: true } : {}),
              };
            } else if (plan.kind === "pass") {
              money = { oldPrice: total, newPrice: total, difference: 0, settles: "pass" };
            } else if (plan.kind === "kept") {
              money = { oldPrice: total, newPrice: priceAfter, difference: roundMoney(priceAfter - total), settles: "kept", canKeep: true };
            } else {
              money = { oldPrice: total, newPrice: total, difference: 0, settles: "none" };
            }
          }
          // A lesson the venue moved to another day or time: on the record, with its customer's refund window, and its reminders re-armed.
          if (lesson && by === "staff" && (to.date !== booking.date || span.start !== booking.startMin))
            await (await import("./lesson-venue-moves")).recordLessonMove({
              bookingId: booking.id,
              venueId: fromCourt.venueId,
              zone,
              from: { date: booking.date, startMin: booking.startMin, endMin: booking.endMin, courtId: fromCourt.id },
              to: { date: to.date, startMin: span.start, endMin: span.end, courtId: court.id },
              priceKept: booking.totalPrice + priceChange,
              priceDifference: Math.round((delta - (coachChanging ? feeChange : 0)) * 100) / 100,
              by: to.changedBy ? { adminId: to.changedBy.adminId, name: to.changedBy.name } : null,
            });
          // A called-off game keeps where and when it was, not where its booking went.
          await db
            .prepare(
              `UPDATE open_games SET was_date = ?, was_start_min = ?, was_end_min = ?, was_court_id = ?
                WHERE booking_id = ? AND status = 'cancelled' AND was_date IS NULL`
            )
            .run(booking.date, booking.startMin, booking.endMin, fromCourt.id, booking.id);
        }
        if (fee && !to.preview && (!feeReceipt || !sameRescheduleCounterQuote(fee.expectedMoney, money))) throw new MoveRefused(refuse("RESCHEDULE_CHANGED"));
        if (soldFee > 0) money = { ...money, rescheduleFee: soldFee / 100, ...(feeReceipt ? { rescheduleFeeReceipt: feeReceipt } : {}) };
        if (to.preview) throw new PreviewOnly();
      });
    } catch (err) {
      if (err instanceof PreviewOnly)
        return { ...result, unchargedDifference: gave.back ? 0 : result.unchargedDifference, money, booking, preview: true, ...(owedBack > 0 ? { owedBack } : {}), ...(coachChange ? { coachChange } : {}) };
      if (err instanceof PaidAboveNewPrice) return err.refusal;
      if (err instanceof MoveRefused) return err.refusal;
      if (err instanceof BookingChanged) return refuse("RESCHEDULE_CHANGED");
      if (err instanceof SupervisorMissing) {
        firstRefusal ??= err.refusal;
        continue;
      }
      if (err instanceof CoachTaken) return refuse("COACH_TAKEN", { name: lesson?.name ?? "" });
      if (isConflict(err)) continue;
      throw err;
    }
    if (to.hold) return { ...result, money, booking, held: true };
    // The coach hears of it: the new time, or (another coach) the lesson now theirs and no longer the other's.
    if (lesson && !to.quietCoach) await (await import("./coach-schedule")).notifyLessonMoved(booking.id, { date: booking.date, startMin: booking.startMin, endMin: booking.endMin, coachId: booking.coachId! });
    // The time it left may now be free for somebody waiting on it.
    await offerSlotPlace(fromCourt.id, booking.date);
    // A game with nobody in it yet went with its booking: whoever asked, was
    // invited or is waiting hears the new time. (A game with players moves
    // through lib/game-moves.ts, which tells them itself.)
    if (live && !to.game) await (await import("./games")).gameTimeChanged(game.id);
    // Money owed back on an online payment goes back as the venue's one policy has it for what it changes: through the gateway where
    // that can, else listed for staff, never credit the customer did not choose (lib/payments.ts `refundCancelled`).
    if (gave.back?.how === "online" && money.refund) {
      const sent = (await (await import("./payments")).refundCancelled([booking.id], { byVenue: true })).find((r) => r.how !== "credit") ?? null;
      if (sent) money = { ...money, refund: { ...money.refund, sent: { how: sent.how === "gateway" ? "gateway" : "staff", ...(sent.pending ? { pending: true } : {}), ...(sent.dueBy ? { dueBy: sent.dueBy } : {}) } } };
    }
    return { ...result, unchargedDifference: gave.back ? 0 : result.unchargedDifference, money, booking: (await getBookingById(booking.id))!, ...(owedBack > 0 ? { owedBack } : {}), ...(coachChange ? { coachChange } : {}) };
  }
  return firstRefusal ?? refuse("RESCHEDULE_TAKEN");
}

/**
 * The start times a booking could be changed to on a date: each start a
 * court of its sport allows where it is free for the booking's whole length,
 * its own court first, with what the court time would cost and how that
 * compares with now. A lesson's, only while its coach (or `coachId`, another
 * staff may choose) takes lessons and is in no other; the difference then
 * includes that coach's fee in place of the one on it.
 */
export interface RescheduleOption {
  startMin: number;
  startHour: number;
  courtId: number;
  courtName: string;
  /** The court time at the new time. */
  price: number;
  /** That, less what the court time costs where it is now. */
  difference: number;
}

export async function rescheduleOptions(code: string, date: string, opts: { coachId?: number; customer?: boolean } = {}): Promise<RescheduleOption[]> {
  const booking = await bookingByCode(code);
  if (!booking || booking.status === "cancelled" || booking.classId !== null) return [];
  if (opts.coachId !== undefined && !booking.coachId) return [];
  const court = await bookedCourt(booking);
  if (!court) return [];
  const { zone } = await venueHours(court.venueId);
  if (!isBookableDate(date, zone, await venueAheadDays(court.venueId)) || (await getVenueClosure(court.venueId, date))) return [];
  if (opts.customer) {
    const owner = await getDb().prepare("SELECT user_id FROM bookings WHERE id = ?").get(booking.id) as { user_id: number | null } | undefined;
    if (await houseRuleRefusal({ venueId: court.venueId, phone: booking.phone, userId: owner?.user_id ?? null, dates: [date], excluding: booking.id, online: true })) return [];
  }
  const length = booking.endMin - booking.startMin;
  // A lesson: when its coach (or the one chosen) is free to take it, its own time counting as free.
  let coachFree: Span[] | null = null;
  let feeChange = 0;
  const otherCoach = booking.coachId && opts.coachId !== undefined && opts.coachId !== booking.coachId;
  if (booking.coachId) {
    const { coachById, coachFreeSpans } = await import("./coaching");
    const coach = await coachById(opts.coachId ?? booking.coachId);
    if (!coach || !coach.active || coach.venueId !== court.venueId || !coach.sports.includes(booking.sport)) return [];
    coachFree = await coachFreeSpans(coach, date, zone, booking.id);
    if (otherCoach) feeChange = roundMoney((coach.rate * length) / 60) - (booking.coachFee ?? 0);
  }
  const member = await memberPricing(court.venueId, booking.phone, date);
  const rules = await peakRules(court.venueId);
  const players = booking.players ?? 1;
  const ownPolicy = await policyFor(court);
  // A booking given a last-minute price is priced as it was made for the times that still qualify (see rescheduleBooking).
  const marked = ((await getDb().prepare("SELECT last_minute FROM bookings WHERE id = ?").get(booking.id)) as { last_minute: number } | undefined)?.last_minute;
  const lastMinuteAt = marked ? bookedAtOf(booking) : undefined;
  const now = quoteBooking(court, ownPolicy, booking.date, { start: booking.startMin, end: booking.endMin }, await memberPricing(court.venueId, booking.phone, booking.date), rules, lastMinuteAt, players, booking.games ?? null).total;
  const courts = [
    court,
    ...(
      (await getDb()
        .prepare(`SELECT c.* FROM courts c WHERE c.venue_id = ? AND ${offersSql()} AND c.id != ? ORDER BY c.id`)
        .all(court.venueId, booking.sport, court.id)) as CourtRow[]
    ).map((r) => courtFor(toCourt(r), booking.sport)),
  ];
  const days = await courtDays(courts, date);
  const held = await occupantsOn(courts, date, zone);
  // Its own time counts as free: it is what is being moved.
  const own = (o: Occupant) => o.bookingId === booking.id;
  const movePromo = opts.customer ? await restrictedMovePromo(booking.id) : null;
  const options = new Map<number, RescheduleOption>();
  for (const c of courts) {
    const day = days.get(c.id)!;
    if (day.closed) continue;
    for (const start of startsWithin(day.policy, day.openMin, day.closeMin - length + 1)) {
      if (options.has(start) || (date === booking.date && start === booking.startMin && !otherCoach)) continue;
      if (minutesUntil(date, start, zone) <= 0) continue;
      const span = { start, end: start + length };
      if (policyBreaches(day.policy, span, day, minutesUntil(date, start, zone)).length > 0) continue;
      if (coachFree && !coachFree.some((f) => f.start <= span.start && span.end <= f.end)) continue;
      if (day.unsupervised?.some((g) => overlaps(g, span))) continue;
      if (!fits(held.get(c.id)!, c.capacity, span, policyBuffers(day.policy), own, players)) continue;
      const price = quoteBooking(c, day.policy, date, span, member, rules, lastMinuteAt, players, booking.games ?? null).total;
      if (await movePromoRefusal(movePromo, date, span, c, booking.sport, price)) continue;
      options.set(start, {
        startMin: start,
        startHour: hoursOf(start),
        courtId: c.id,
        courtName: c.name,
        price,
        difference: Math.round((price - now + feeChange) * 100) / 100,
      });
    }
  }
  return [...options.values()].sort((a, b) => a.startMin - b.startMin);
}

/**
 * Where "Book again" takes a customer: the same court and time on the next
 * day they are free — the same weekday first, since most regulars play the
 * same night each week — else another court of the same sport, else just the
 * venue. Only a link: the customer still sees the price and taps Book.
 */
export async function bookAgainLink(code: string): Promise<string | null> {
  const booking = await bookingByCode(code);
  if (!booking || booking.classId !== null) return null;
  const court = await bookedCourt(booking);
  if (!court) return null;
  const today = todayISO();
  // After the booking itself: "again" from one still to come means another time. One further ahead than bookings are taken
  // (made by the venue, or cancelled) has no day after it to book: the days that can be booked, other than its own, instead,
  // the same weekday first, rather than today's grid with nothing chosen (B312).
  const bookable = Array.from({ length: MAX_ADVANCE_DAYS + 1 }, (_, i) => addDays(today, i));
  const after = bookable.filter((d) => d > booking.date);
  const days = after.length > 0 ? after : bookable.filter((d) => d !== booking.date);
  const sameWeekday = (d: string) =>
    new Date(`${d}T00:00:00Z`).getUTCDay() === new Date(`${booking.date}T00:00:00Z`).getUTCDay();
  const ordered = [...days.filter(sameWeekday), ...days.filter((d) => !sameWeekday(d))];
  const span = { start: booking.startMin, end: booking.endMin };
  const link = (date: string, courtId: number) =>
    `/venue/${court.venueId}?date=${date}&sport=${booking.sport}&court=${courtId}&start=${span.start}&minutes=${span.end - span.start}`;
  const courts = [
    court,
    ...(
      (await getDb()
        .prepare(`SELECT c.* FROM courts c WHERE c.venue_id = ? AND ${offersSql()} AND c.id != ? ORDER BY c.id`)
        .all(court.venueId, booking.sport, court.id)) as CourtRow[]
    ).map((r) => courtFor(toCourt(r), booking.sport)),
  ];
  for (const date of ordered) {
    const days2 = await courtDays(courts, date);
    const first = days2.get(court.id)!;
    if (first.closed || minutesUntil(date, span.start, first.zone) <= 0) continue;
    const held = await occupantsOn(courts, date, first.zone);
    for (const c of courts) {
      const day = days2.get(c.id)!;
      if (policyBreaches(day.policy, span, day, minutesUntil(date, span.start, day.zone)).length > 0) continue;
      if (day.unsupervised?.some((g) => overlaps(g, span))) continue;
      if (fits(held.get(c.id)!, c.capacity, span, policyBuffers(day.policy), undefined, booking.players ?? 1)) return link(date, c.id);
    }
  }
  return `/venue/${court.venueId}?sport=${booking.sport}`;
}

export type MoveResult =
  | { ok: true; booking: Booking; fromCourt: Court; toCourt: Court }
  | Refusal;

/** What is in the way of a booking on a court, said for staff. */
async function inTheWay(booking: Booking, court: Court, policy: BookingPolicy, zone: string): Promise<string> {
  const held = (await occupantsOn([court], booking.date, zone)).get(court.id)!;
  const span = { start: booking.startMin, end: booking.endMin };
  const why = whyTaken(held, court, span, policyBuffers(policy), (o) => o.bookingId === booking.id, booking.players ?? 1);
  if (why?.why === "class") return `${court.name} is running ${(await classNamesFor([why.classId])).get(why.classId) ?? "a class"} at that time.`;
  if (why?.why === "blocked") return `${court.name} is blocked off for part of that time.`;
  return `${court.name} is already taken at ${formatMinute(span.start)}.`;
}

/**
 * Move a confirmed booking to another court, keeping everything that makes it
 * the same booking: its code, what was paid and how, and any check-in. The
 * alternative staff have without this is cancel-and-rebook, which issues a new
 * code, drops the payment record and un-checks-in anyone already inside.
 *
 * The price does not change. A move is the venue's convenience, not the
 * customer's, so it never costs them more — nor do they gain from being put on
 * a cheaper court.
 */
async function moveBookingOnce(code: string, toCourtId: number): Promise<MoveResult> {
  const db = getDb();
  const row = await db
    .prepare(
      "SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE UPPER(b.code) = UPPER(?)"
    )
    .get(code.trim()) as BookingRow | undefined;
  if (!row) return refuse("BOOKING_NOT_FOUND");
  const booking = toBooking(row);

  if (booking.status === "cancelled")
    return refuse("BOOKING_WAS_CANCELLED");
  if (booking.classId !== null)
    return { ok: false, error: "A class enrolment moves with its class, not on its own." };
  // The kit came off this resource; moving the booking would file it against
  // another one.
  if (await hasOpenHire(booking.id))
    return { ok: false, error: "The kit for this booking is still out. Take it back in first." };

  const fromCourt = await bookedCourt(booking);
  const target = await getCourt(toCourtId);
  if (!fromCourt || !target) return refuse("COURT_NOT_FOUND");
  const toCourt = courtFor(target, courtOffers(target, booking.sport) ? booking.sport : target.sport);
  if (fromCourt.id === toCourt.id)
    return { ok: false, error: "That booking is already on that court." };
  if (fromCourt.venueId !== toCourt.venueId)
    return { ok: false, error: "A booking can only move within the same venue." };
  if (!courtOffers(target, booking.sport))
    return {
      ok: false,
      error: `${toCourt.name} is not booked for ${activityName(booking.sport)}.`,
    };

  const zone = await courtZone(booking.courtId);
  // A booking that is wholly in the past is history; there is nothing to move.
  if (minutesUntil(booking.date, booking.endMin, zone) <= 0)
    return { ok: false, error: "That booking has already finished." };

  const policy = await policyFor(toCourt);
  // The other resource's launch or tide window that day, where it has a rule (ADR 0037): the booking must still be wholly inside one (B76).
  const targetDay = await courtDay(toCourt, booking.date);
  if (targetDay.launch && !launchOk(targetDay.launch, { start: booking.startMin, end: booking.endMin })) return launchRefused({ start: booking.startMin, end: booking.endMin }, targetDay.launch);
  try {
    // Its claims go to the other court in one step; the constraints refuse it there if anything holds that time.
    await withTransaction(async () => {
      const span = { start: booking.startMin, end: booking.endMin };
      // Somebody qualified on shift on the court it goes to, where the activity there asks for one (lib/rosters.ts).
      const bare = await supervisionRefusal({ venueId: toCourt.venueId, courtId: toCourt.id, sport: booking.sport, date: booking.date, span, zone, exceptBookingId: booking.id });
      if (bare) throw new SupervisorMissing(bare);
      await reclaimBooking(booking, toCourt, booking.date, span, zone, policy);
      await recordSupervisors({ session: { kind: "booking", id: booking.id }, venueId: toCourt.venueId, courtId: toCourt.id, sport: booking.sport, date: booking.date, span, zone });
    });
  } catch (err) {
    if (err instanceof SupervisorMissing) return err.refusal;
    if (isConflict(err)) return { ok: false, error: await inTheWay(booking, toCourt, policy, zone) };
    throw err;
  }

  // The court it left may now be free for somebody waiting on it.
  await offerSlotPlace(fromCourt.id, booking.date);

  return {
    ok: true,
    booking: { ...booking, courtId: toCourtId },
    fromCourt,
    toCourt,
  };
}

/**
 * Check a booking in at the desk on the lane staff give it (a lane given on
 * arrival, lib/lanes.ts): moved there first, in one step under the claims'
 * constraints exactly as `moveBooking` moves any booking (refused, and
 * nothing checked in, where that lane is not free for its time), then
 * checked in. Its own lane checks it in where it is.
 */
export async function checkInOnLane(code: string, laneId: number, opts: { admit?: MembershipAdmit } = {}): Promise<DeskCheckInResult & { moved?: { from: Court; to: Court } }> {
  const booking = await bookingByCode(code);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  if (booking.checkedInAt) return { ok: false, error: "Already checked in." };
  // Not moved for a check-in that would not happen: a refused number, too early, or after it ended.
  const blocked = await deskBlockedRefusal(booking);
  if (blocked) return blocked;
  const windowError = checkInWindowError(booking, await courtZone(booking.courtId));
  if (windowError) return { ok: false, error: windowError };
  let moved: { from: Court; to: Court } | undefined;
  if (laneId !== booking.courtId) {
    const result = await moveBooking(code, laneId);
    if (!result.ok) return result;
    moved = { from: result.fromCourt, to: result.toCourt };
  }
  const checked = await checkIn(code, opts);
  return moved ? { ...checked, moved } : checked;
}

export type AddGamesResult = { ok: true; booking: Booking; added: number; priceChange: number } | Refusal;

/**
 * More games on a booking sold by the game, at the desk, when the players
 * want to play on: the lane is held on for the venue's estimate of them, from
 * where the booking ends, while that time on the same lane is free; the
 * claims' constraints decide, in one transaction with the new price. The
 * games are priced as a game is on the day (lib/pricing.ts), without the
 * discounts already on the booking, and added to what is still to pay. Only
 * a booking nothing is paid towards yet: one paid, part-paid, on an account,
 * or with a payment page open is not changed (book the extra games as a
 * booking of their own on the lane).
 */
async function addGamesOnce(code: string, extra: number): Promise<AddGamesResult> {
  const booking = await bookingByCode(code);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  if (!booking.games) return refuse("GAMES_NOT_HERE");
  const court = await bookedCourt(booking);
  if (!court) return refuse("COURT_NOT_FOUND");
  const day = await courtDay(court, booking.date);
  const { policy, zone } = day;
  if (!soldByGame(policy)) return refuse("GAMES_NOT_HERE");
  const games = booking.games + extra;
  if (!Number.isInteger(extra) || extra < 1 || games > policy.maxGames) return refuse("GAMES_RANGE", { max: policy.maxGames });
  if (booking.checkedOutAt || minutesUntil(booking.date, booking.endMin, zone) <= 0) return { ok: false, error: "That booking has already finished." };
  // Money already on it is settled on its price as it stands.
  if (booking.paymentStatus === "paid" || booking.sharesPaid > 0.005 || booking.accountId || (await paymentPageOpen(booking.id))) return refuse("GAMES_ADD_SETTLED");
  const players = booking.players ?? 1;
  const span = { start: booking.startMin, end: booking.endMin + gameHold(policy, extra, players) };
  if (span.end > day.closeMin) return refuse("HOURS_OUTSIDE_OPENING");
  // The extension must end inside the launch or tide window too, back by its buffer (ADR 0037).
  if (day.launch && !launchOk(day.launch, span)) return launchRefused(span, day.launch);
  const rules = await peakRules(court.venueId);
  const member = await memberPricing(court.venueId, booking.phone, booking.date);
  const priceChange = quoteBooking(court, policy, booking.date, { start: booking.endMin, end: span.end }, member, rules, undefined, players, extra).court;
  const db = getDb();
  try {
    await withTransaction(async () => {
      const now = (await db
        .prepare("SELECT status, end_min, court_id, payment_status, games FROM bookings WHERE id = ? FOR UPDATE")
        .get(booking.id)) as { status: string; end_min: number; court_id: number; payment_status: string; games: number | null };
      if (now.status !== booking.status || now.end_min !== booking.endMin || now.court_id !== booking.courtId || now.payment_status !== booking.paymentStatus || now.games !== booking.games)
        throw new BookingChanged();
      // The longer session needs somebody qualified on shift too, where the activity here asks for one (lib/rosters.ts).
      const bare = await supervisionRefusal({ venueId: court.venueId, courtId: court.id, sport: booking.sport, date: booking.date, span, zone, exceptBookingId: booking.id });
      if (bare) throw new SupervisorMissing(bare);
      // The claims decide: the next time on the lane booked, blocked or kept free refuses it.
      await reclaimBooking(booking, court, booking.date, span, zone, policy);
      await recordSupervisors({ session: { kind: "booking", id: booking.id }, venueId: court.venueId, courtId: court.id, sport: booking.sport, date: booking.date, span, zone });
      await db.prepare("UPDATE bookings SET games = ?, total_price = total_price + ? WHERE id = ?").run(games, priceChange, booking.id);
    });
  } catch (err) {
    if (err instanceof SupervisorMissing) return err.refusal;
    if (err instanceof BookingChanged) return refuse("RESCHEDULE_CHANGED");
    if (isConflict(err)) return refuse("GAMES_ADD_TAKEN", { court: court.name });
    throw err;
  }
  return { ok: true, booking: (await bookingByCode(code))!, added: extra, priceChange };
}

/** The lengths the desk may add to a booking by time (lib/store.ts `extendBooking`). */
export const EXTEND_MINUTES = [30, 60] as const;

/**
 * How the booking stands as time is added (lib/store.ts `extendBooking`): nothing paid towards it, part-paid (a deposit
 * or shares paid online), charged to a company or school account, or paid in full.
 */
export type ExtendArrangement = "unpaid" | "partPaid" | "account" | "paid";

/** What extending does to the money on a booking, for staff to see before they confirm it (all in the venue's currency). */
export interface ExtendBreakdown {
  arrangement: ExtendArrangement;
  /** The booking's price before: as sold, with time added after it was paid before now. */
  originalTotal: number;
  /** Paid towards it already: in full, or the deposit and shares paid online. */
  paid: number;
  /** Of `paid`, the booker's deposit online; the rest of a part-paid one is shares other people paid. */
  deposit: number;
  /** How a booking paid in full was paid (cash, online, a pass…); null otherwise. */
  paidVia: PaidVia | null;
  /** What the time added costs, and of it the lights. */
  added: number;
  lights: number;
  revisedTotal: number;
  /** Still to pay once the time is added: on the booking (unpaid, part-paid), on the account's next invoice, or (paid) to take now. */
  outstanding: number;
  /** The account the booking is charged to. */
  account?: string;
}

export type ExtendResult =
  | {
      ok: true;
      booking: Booking;
      added: number;
      priceChange: number;
      until: number;
      preview: boolean;
      /**
       * The booking was paid in full: its price and receipt stay as sold, and the time added is sold on a receipt of
       * its own, taken by the method staff said (lib/booking-extensions.ts). False: added to what is still to pay.
       */
      paid: boolean;
      breakdown: ExtendBreakdown;
      /** Paid: the extension recorded, and its receipt's number (null where the time added was free). */
      extensionId?: number;
      receipt?: string | null;
    }
  | Refusal;

/** Thrown to undo a preview's transaction: nothing it did is kept. */
class ExtendPreview extends Error {}

/** Thrown with the account's refusal, to undo the transaction it was found in. */
class ExtendRefused extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.error);
  }
}

/**
 * Thirty or sixty minutes more on a booking by time, at the desk, while the
 * court is free after it — a booking checked in included, one checked out or
 * over not. The booking is held on from where it ends exactly as any booking
 * is held: the claims' constraints (its buffers and the venue's setup and
 * cleaning time included) decide in one transaction with the new price, and
 * the court's rules for the new length, its hours, the clocks changing and a
 * launch or tide window refuse it as they refuse a booking (front desk books
 * nothing outside the rules; nobody overrides them here). The time added is
 * priced by the booking's own quote (`quoteBooking`, member rates for its
 * number, peak rules) as the whole new span less the span it had, without the
 * discounts already on it, by the court's rates, peak hours and lights in force
 * on the booking's date as they are set when the time is added (a set of rates
 * from a date included, lib/pricing.ts `ratesOn`); the booking keeps what it
 * was sold at.
 *
 * Nothing paid towards it yet, or part-paid (a deposit or shares paid online;
 * the owner's brief of 12 December 2026), the time added is added to what is
 * still to pay, its lights with it: what was paid, its receipts and the cash-up
 * stay as they are, and nothing is taken until staff mark it paid. Charged to a
 * company or school account, it is added the same way and so goes on the
 * account's next invoice with the booking, once (lib/accounts.ts
 * `accountTakesExtension` refuses it, saying why, once the booking is on an
 * invoice, or the account is closed, past its limit or overdue; never taken at
 * the counter: `EXTEND_ACCOUNT_COUNTER`). Paid in full (at the counter,
 * online, with credit or a pass; decided 22 November 2026), the booking's
 * price and receipt stay as sold and the time added is taken now by the
 * counter method staff say (`via`, never assumed: `EXTEND_PAID_METHOD`
 * without one), recorded with who took it and its lights (`booking_extensions`,
 * migrations 0360 and 0403) and sold on a receipt of its own
 * (`booking-extension:<id>`; lib/booking-extensions.ts). Held for payment
 * online or with a payment page open (`EXTEND_SETTLED`) is refused; a class, a
 * lesson (its coach's time), an open game with players and a booking by the
 * game (*Add a game*) are not extended here. `preview` works it out and undoes
 * it: the price, the new end and the breakdown, nothing kept. The booking's
 * row is locked and checked unchanged (its end, payment, shares and account),
 * so two extensions at once add the time once.
 */
async function extendBookingOnce(
  code: string,
  minutes: number,
  opts: { preview?: boolean; via?: CounterMethod | null; staff?: { id: number | null; name: string } } = {}
): Promise<ExtendResult> {
  if (!(EXTEND_MINUTES as readonly number[]).includes(minutes)) return refuse("EXTEND_MINUTES");
  const booking = await bookingByCode(code);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  if (booking.games) return refuse("EXTEND_GAMES");
  if (booking.classId !== null || booking.coachId) return refuse("EXTEND_NOT_HERE");
  const court = await bookedCourt(booking);
  if (!court) return refuse("COURT_NOT_FOUND");
  const day = await courtDay(court, booking.date);
  const { policy, zone } = day;
  if (soldByGame(policy)) return refuse("EXTEND_GAMES");
  if (booking.checkedOutAt || minutesUntil(booking.date, booking.endMin, zone) <= 0) return { ok: false, error: "That booking has already finished." };
  const game = await gameUnder(booking.id);
  if (game && game.status !== "cancelled" && game.players > 0) return refuse("EXTEND_NOT_HERE");
  const paid = booking.paymentStatus === "paid";
  const onAccount = !!booking.accountId;
  if (!paid && (booking.holdUntil || (await paymentPageOpen(booking.id)))) return refuse("EXTEND_SETTLED");
  const span = { start: booking.startMin, end: booking.endMin + minutes };
  // The court's rules for the longer booking; its start is the one it had, and the notice was given when it was made.
  const breaches = policyBreaches(policy, span, day, Infinity).filter((b) => b !== "START" && b !== "NOTICE");
  if (breaches.length > 0) return breachRefusal(policy, span, breaches.includes("CLOCK") ? "CLOCK" : breaches[0], day.launch);
  const players = booking.players ?? 1;
  const rules = await peakRules(court.venueId);
  const member = await memberPricing(court.venueId, booking.phone, booking.date);
  const beforeQuote = quoteBooking(court, policy, booking.date, { start: booking.startMin, end: booking.endMin }, member, rules, undefined, players);
  const afterQuote = quoteBooking(court, policy, booking.date, span, member, rules, undefined, players);
  const before = beforeQuote.total;
  const after = afterQuote.total;
  const priceChange = roundMoney(Math.max(0, after - before));
  const lightsAdded = Math.min(priceChange, roundMoney(Math.max(0, afterQuote.lights - beforeQuote.lights)));
  // Paid: the difference is taken now, the way staff say; it is never assumed. On an account: never at the counter.
  const via = opts.via && (COUNTER_METHODS as readonly string[]).includes(opts.via) ? opts.via : null;
  if (paid && !opts.preview && priceChange > 0 && !via) return refuse("EXTEND_PAID_METHOD");
  const db = getDb();
  let extensionId: number | undefined;
  let breakdown: ExtendBreakdown | undefined;
  try {
    await withTransaction(async () => {
      const now = (await db
        .prepare(
          `SELECT status, end_min, court_id, payment_status, total_price::float AS total_price, shares_paid::float AS shares_paid,
                  deposit_paid::float AS deposit_paid, account_id, paid_via
             FROM bookings WHERE id = ? FOR UPDATE`
        )
        .get(booking.id)) as {
        status: string;
        end_min: number;
        court_id: number;
        payment_status: string;
        total_price: number;
        shares_paid: number;
        deposit_paid: number;
        account_id: number | null;
        paid_via: PaidVia | null;
      };
      if (
        now.status !== booking.status ||
        now.end_min !== booking.endMin ||
        now.court_id !== booking.courtId ||
        now.payment_status !== booking.paymentStatus ||
        Math.abs(Number(now.shares_paid) - booking.sharesPaid) > 0.005 ||
        (now.account_id ?? null) !== (booking.accountId ?? null)
      )
        throw new BookingChanged();
      // On an account: what it costs goes on the account's next invoice with the booking, where it can (never once it is on
      // an invoice, paid by it or not). One marked paid at the counter before it was invoiced is extended as a paid one.
      let accountName: string | undefined;
      if (onAccount) {
        const takes = await (await import("./accounts")).accountTakesExtension(booking.id, paid ? 0 : priceChange);
        if (!takes.ok) throw new ExtendRefused(takes);
        if (!paid) {
          accountName = takes.name;
          if (via && !opts.preview) throw new ExtendRefused(refuse("EXTEND_ACCOUNT_COUNTER", { name: takes.name }));
        }
      }
      // The booking's price as staff see it before: as sold, with time added after it was paid before now.
      const earlier = paid
        ? Number(((await db.prepare("SELECT COALESCE(SUM(amount), 0)::float AS n FROM booking_extensions WHERE booking_id = ?").get(booking.id)) as { n: number }).n)
        : 0;
      const original = roundMoney(Number(now.total_price) + earlier);
      const paidSoFar = paid ? original : roundMoney(Number(now.shares_paid));
      const revised = roundMoney(original + priceChange);
      breakdown = {
        arrangement: paid ? "paid" : accountName ? "account" : paidSoFar > 0.005 ? "partPaid" : "unpaid",
        originalTotal: original,
        paid: paidSoFar,
        deposit: paid ? 0 : roundMoney(Number(now.deposit_paid ?? 0)),
        paidVia: paid ? (now.paid_via ?? null) : null,
        added: priceChange,
        lights: lightsAdded,
        revisedTotal: revised,
        outstanding: paid ? priceChange : roundMoney(Math.max(0, revised - paidSoFar)),
        ...(accountName ? { account: accountName } : {}),
      };
      // The longer session needs somebody qualified on shift too, where the activity here asks for one (lib/rosters.ts).
      const bare = await supervisionRefusal({ venueId: court.venueId, courtId: court.id, sport: booking.sport, date: booking.date, span, zone, exceptBookingId: booking.id });
      if (bare) throw new SupervisorMissing(bare);
      // The claims decide: the next time on the court booked, blocked, kept free as a buffer or for cleaning refuses it.
      await reclaimBooking(booking, court, booking.date, span, zone, policy);
      await recordSupervisors({ session: { kind: "booking", id: booking.id }, venueId: court.venueId, courtId: court.id, sport: booking.sport, date: booking.date, span, zone });
      if (opts.preview) throw new ExtendPreview();
      if (paid)
        // Paid: the booking's price and receipt stay as sold; the time added is its own sale, its lights a line of it (lib/booking-extensions.ts).
        extensionId = await (await import("./booking-extensions")).recordExtension({
          bookingId: booking.id,
          venueId: court.venueId,
          minutes,
          fromEnd: booking.endMin,
          amount: priceChange,
          lights: lightsAdded,
          lightsFromMin: lightsAdded > 0 ? (ratesOn(court, booking.date).lights?.fromMin ?? null) : null,
          via,
          staff: opts.staff ?? { id: null, name: "Staff" },
        });
      else
        // Not paid in full (nothing yet, part-paid, or on an account): the time added on its price, its lights with it
        // (lib/pricing.ts). What was paid towards it, and its receipts, stay as they are.
        await db.prepare(
          `UPDATE bookings SET total_price = total_price + ?,
             lights_from_min = CASE WHEN ?::numeric = 0 THEN lights_from_min
               WHEN lights_fee = 0 THEN ?
               WHEN lights_from_min IS NOT DISTINCT FROM ? THEN lights_from_min
               ELSE NULL END,
             lights_fee = lights_fee + ? WHERE id = ?`
        ).run(priceChange, lightsAdded, ratesOn(court, booking.date).lights?.fromMin ?? null,
          ratesOn(court, booking.date).lights?.fromMin ?? null, lightsAdded, booking.id);
    });
  } catch (err) {
    if (err instanceof ExtendPreview)
      return {
        ok: true,
        booking: { ...booking, endMin: span.end, endHour: hoursOf(span.end), totalPrice: paid ? booking.totalPrice : roundMoney(booking.totalPrice + priceChange) },
        added: minutes,
        priceChange,
        until: span.end,
        preview: true,
        paid,
        breakdown: breakdown!,
      };
    if (err instanceof ExtendRefused) return err.refusal;
    if (err instanceof SupervisorMissing) return err.refusal;
    if (err instanceof BookingChanged) return refuse("RESCHEDULE_CHANGED");
    if (isConflict(err)) return refuse("EXTEND_TAKEN", { court: court.name });
    throw err;
  }
  // Its receipt, as a dearer coach's difference is receipted once the transaction that took it is done.
  const receipt = extensionId !== undefined ? await (await import("./booking-extensions")).receiptExtension(extensionId) : null;
  return {
    ok: true,
    booking: (await bookingByCode(code))!,
    added: minutes,
    priceChange,
    until: span.end,
    preview: false,
    paid,
    breakdown: breakdown!,
    ...(extensionId !== undefined ? { extensionId, receipt: receipt?.number ?? null } : {}),
  };
}

/** Courts a booking could move to right now, for the staff picker. */
export async function moveTargetsFor(code: string): Promise<Court[]> {
  const booking = await bookingByCode(code);
  if (!booking || booking.status === "cancelled" || booking.classId !== null) return [];
  const court = await getCourt(booking.courtId);
  if (!court) return [];
  const candidates = (
    await getDb()
      .prepare(`SELECT c.* FROM courts c WHERE c.venue_id = ? AND ${offersSql()} AND c.id != ? ORDER BY c.id`)
      .all(court.venueId, booking.sport, court.id) as CourtRow[]
  ).map((r) => courtFor(toCourt(r), booking.sport));
  if (candidates.length === 0) return [];
  const days = await courtDays(candidates, booking.date);
  const held = await occupantsOn(candidates, booking.date, days.get(candidates[0].id)!.zone);
  const span = { start: booking.startMin, end: booking.endMin };
  // Booked, blocked, a class, or offered to somebody on the waiting list, as the move itself counts; its own time is free.
  return candidates.filter((c) => {
    const p = days.get(c.id)!.policy;
    // Nobody qualified rostered there for some of it is not a court it can go to (lib/rosters.ts).
    if (days.get(c.id)!.unsupervised?.some((g) => overlaps(g, span))) return false;
    return fits(held.get(c.id)!, c.capacity, span, policyBuffers(p), (o) => o.bookingId === booking.id, booking.players ?? 1);
  });
}

export interface OccupancyDay {
  date: string;
  perCourt: {
    courtId: number;
    /** Place-hours booked: each booking is its places for its minutes. */
    booked: number;
    /** Place-hours taken out of service by blocks and outages: two places of four for an hour is 2. */
    blocked: number;
    /** Place-hours that could have been sold: the day's hours times capacity, less `blocked`; none on a closed day. */
    sellable: number;
    /** People let in that day with no booking (lib/entries.ts); not place-hours, and not in `booked`. */
    entries?: number;
  }[];
  /**
   * The venue's day as the reports measure it (lib/reports.ts `measureUse`):
   * the courts' floor once, a pitch and the courts under it being the same
   * floor (B11), and shared facilities' places apart, never blended; null
   * where the venue has none of that kind. Not the sum of the lines above.
   */
  totals: { courts: UseSplit | null; shared: UseSplit | null };
}

export interface OccupancyReport {
  totalSlotsPerDay: number;
  courts: Court[];
  days: OccupancyDay[];
}

/**
 * Place-hours booked, taken out of service and sellable per court for
 * `numDays` days from `start`, measured as the reports measure utilisation
 * (docs/features/reporting.md): each day by its own hours, a closed day
 * offering nothing, and every place a block or outage takes out coming off
 * what could be sold for its time, so a block of two kayaks of six takes two
 * places, not the hour.
 */
export async function getOccupancy(venueId: number, start: string, numDays: number): Promise<OccupancyReport> {
  const db = getDb();
  const courts = (
    await db.prepare("SELECT * FROM courts WHERE venue_id = ? ORDER BY id").all(venueId) as CourtRow[]
  ).map(toCourt);
  const dates = Array.from({ length: numDays }, (_, i) => addDays(start, i));
  const { openMin, closeMin, zone } = await venueHours(venueId);
  const totals = await utilisationByDay(venueId, start, dates[dates.length - 1]);
  const days: OccupancyDay[] = [];
  const { entriesOn } = await import("./entries");
  for (const date of dates) {
    const held = await occupantsOn(courts, date, zone);
    const entered = await entriesOn(venueId, date, zone);
    const on = await venueHours(venueId, date);
    const shut = on.closed || (await getVenueClosure(venueId, date)) !== null;
    const day = { start: on.openMin, end: on.closeMin };
    const open = shut ? 0 : (day.end - day.start) / 60;
    const minutes = (list: Occupant[], each: (o: Occupant) => number) =>
      list.reduce((sum, o) => sum + Math.max(0, Math.min(o.span.end, day.end) - Math.max(o.span.start, day.start)) * each(o), 0);
    days.push({
      date,
      perCourt: courts.map((c) => {
        const occupants = held.get(c.id)!;
        // A retired court offers nothing from the venue's date it was retired on (lib/court-retirement.ts).
        const offered = c.retiredAt && date >= localDateOf(c.retiredAt, zone) ? 0 : open * c.capacity;
        const blocked = Math.min(
          offered,
          minutes(occupants.filter((o) => o.kind === "block" || o.kind === "outage"), (o) => Math.min(o.places, c.capacity)) / 60
        );
        return {
          courtId: c.id,
          booked: minutes(occupants.filter((o) => o.kind === "booking"), (o) => o.places) / 60,
          blocked,
          sellable: offered - blocked,
          ...(entered.has(c.id) ? { entries: entered.get(c.id)! } : {}),
        };
      }),
      totals: totals.get(date) ?? { courts: null, shared: null },
    });
  }
  return { totalSlotsPerDay: (closeMin - openMin) / 60, courts, days };
}

export type VenueEditResult = { ok: true; venue: Venue } | Refusal;

/** Validate a venue's usual hours (minutes, or hours as the older forms give them), defaulting anything not given. */
function normaliseHours(
  open: number | undefined,
  close: number | undefined
): { ok: true; openMin: number; closeMin: number } | Refusal {
  const openMin = open ?? DEFAULT_OPEN_HOUR * 60;
  const closeMin = close ?? DEFAULT_CLOSE_HOUR * 60;
  const checked = validateUsualHours(openMin, closeMin);
  if (!checked.ok) return { ok: false, error: checked.error };
  return { ok: true, openMin, closeMin };
}

/** Minutes from a request that may give minutes, or hours (18.5) the older way. */
/**
 * A staffed end as minutes: given in minutes, else in hours (the older form, whole hours times 60), else as it is.
 * null is "always staffed"; NaN, from hours that are not numbers, is refused by the caller's check.
 */
function staffedMinute(min: number | null | undefined, hour: number | null | undefined, current: number | null): number | null {
  if (min !== undefined) return min;
  if (hour === undefined) return current;
  return hour === null ? null : typeof hour === "number" ? hour * 60 : NaN;
}

function minutesFrom(min: number | undefined, hour: number | undefined): number | undefined {
  if (min !== undefined) return min;
  return hour === undefined ? undefined : minutesOf(hour);
}

export async function createVenue(input: {
  name: string;
  area: string;
  address: string;
  phone: string;
  /** Its usual hours, in minutes of the day (or hours, the older way). */
  openMin?: number;
  closeMin?: number;
  openHour?: number;
  closeHour?: number;
  /** A business setting itself up: nobody else sees it until it goes live. */
  draft?: boolean;
}): Promise<VenueEditResult> {
  const hours = normaliseHours(minutesFrom(input.openMin, input.openHour), minutesFrom(input.closeMin, input.closeHour));
  if (!hours.ok) return hours;
  // A late close may not run into the next morning's opening.
  const overlap = validateWeekHours(null, hours);
  if (!overlap.ok) return overlap;
  const db = getDb();
  const info = await db
    .prepare(
      `INSERT INTO venues (name, area, address, phone, open_min, close_min, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ${input.draft ? "NULL" : "datetime('now')"})`
    )
    .run(
      input.name.trim(),
      input.area.trim(),
      input.address.trim(),
      input.phone.trim(),
      hours.openMin,
      hours.closeMin
    );
  const venue = toVenue(
    await db.prepare("SELECT * FROM venues WHERE id = ?").get(info.lastInsertRowid) as VenueRow
  );
  return { ok: true, venue };
}

/**
 * Move a venue's pin. Returns how far it moved, in metres, or null when it
 * had none before.
 */
export async function setVenuePin(venueId: number, pin: { lat: number; lng: number }): Promise<number | null> {
  const db = getDb();
  const old = (await db.prepare("SELECT lat, lng FROM venues WHERE id = ?").get(venueId)) as
    | { lat: number | null; lng: number | null }
    | undefined;
  await db.prepare(`UPDATE venues SET
    pin_source = CASE WHEN lat IS DISTINCT FROM ? OR lng IS DISTINCT FROM ? THEN 'venue-submitted' ELSE pin_source END,
    lat = ?, lng = ? WHERE id = ?`).run(pin.lat, pin.lng, pin.lat, pin.lng, venueId);
  return old && old.lat !== null && old.lng !== null ? distanceM({ lat: old.lat, lng: old.lng }, pin) : null;
}

/** What a venue offers besides its courts, replaced whole: from the fixed list, nothing else. */
export async function setVenueAmenities(venueId: number, amenities: Amenity[]): Promise<void> {
  await getDb()
    .prepare("UPDATE venues SET amenities = string_to_array(?, ',') WHERE id = ?")
    .run(cleanAmenities(amenities).join(","), venueId);
}

/** What a court is like: indoor or outdoor, air-con, floodlights, surface. Only what is given changes. */
export async function setCourtFeatures(courtId: number, f: Partial<CourtFeatures>): Promise<Court | null> {
  const court = await getCourt(courtId);
  if (!court) return null;
  const next = { ...court, ...f };
  await getDb()
    .prepare("UPDATE courts SET setting = ?, aircon = ?, floodlit = ?, surface = ? WHERE id = ?")
    .run(next.setting, next.aircon ? 1 : 0, next.floodlit ? 1 : 0, next.surface, courtId);
  return getCourt(courtId);
}

export async function updateVenue(
  venueId: number,
  changes: {
    name?: string;
    area?: string;
    address?: string;
    phone?: string;
    cancelCutoffHours?: number;
    /** Usual hours in minutes of the day (or hours, the older way). */
    openMin?: number;
    closeMin?: number;
    openHour?: number;
    closeHour?: number;
    /** Weekdays with hours of their own, or closed (lib/week-hours.ts); null puts every day back on the usual hours. */
    weekHours?: unknown;
    /** Staffed times in minutes of the business day (or hours, the older way); null for both means always staffed, equal values never. */
    staffedFromMin?: number | null;
    staffedToMin?: number | null;
    staffedFrom?: number | null;
    staffedTo?: number | null;
    /** A booking staffed for only part of its time: the door code, or somebody stays on the desk. */
    partlyUnstaffed?: "code" | "counter";
    emergencyPhone?: string | null;
    emergencyInfo?: string | null;
    /** Customers may message the venue's number on WhatsApp (migration 0249). */
    phoneWhatsapp?: boolean;
    /** How to pay the venue, in its own words; blank or null says nothing (migration 0615). */
    paymentNote?: string | null;
    arrival?: VenueArrival | null;
  }
): Promise<VenueEditResult> {
  const db = getDb();
  // Hours set from a date that has come are the current ones before these change (ADR 0027).
  const dated = await import("./dated-changes");
  await dated.applyDueHours(venueId);
  // Read, checked against what is booked, and written in one transaction (ADR 0069, B14): a booking made while the hours are being
  // narrowed either is seen by the check below, or finds the new hours when it asks again in its own transaction
  // (`createBookingSeries`). Serializable, so never neither; one of them is run again.
  // Only an edit of the hours is checked against special dates and outages (B159, B160): a name or phone edit reads none of it.
  const { guardHoursEdit } = await import("./outages");
  const hoursEdited = ["openMin", "closeMin", "openHour", "closeHour", "weekHours"].some((k) => changes[k as keyof typeof changes] !== undefined);
  return guardHoursEdit<Awaited<ReturnType<typeof updateVenue>>>(hoursEdited ? [venueId] : [], async () => {
  const row = await db.prepare("SELECT * FROM venues WHERE id = ?").get(venueId) as VenueRow | undefined;
  if (!row) return refuse("VENUE_NOT_FOUND");
  const current = toVenue(row);

  const hours = normaliseHours(
    minutesFrom(changes.openMin, changes.openHour) ?? current.openMin,
    minutesFrom(changes.closeMin, changes.closeHour) ?? current.closeMin
  );
  if (!hours.ok) return hours;
  const week = validateWeekHours(changes.weekHours !== undefined ? changes.weekHours : current.weekHours ?? null, hours);
  if (!week.ok) return week;
  // Narrowing a day, or closing one, would strand anything already sold
  // outside the new hours: every such booking is listed. From today, up to
  // the first change set from a later date, which keeps its own hours.
  const before = { ...datedHoursOf(row), dateHours: await dated.dateHoursFrom(venueId, todayISO(current.timeZone)) };
  const after = { ...before, openMin: hours.openMin, closeMin: hours.closeMin, weekHours: week.week };
  const clash = dated.boundaryClash(after);
  if (clash) return { ok: false, error: clash };
  const stranded = await dated.strandedByHours(venueId, before, after, todayISO(current.timeZone));
  if (stranded.length > 0) return dated.strandedRefusal(stranded);

  const staffedFrom = staffedMinute(changes.staffedFromMin, changes.staffedFrom, current.staffedFromMin);
  const staffedTo = staffedMinute(changes.staffedToMin, changes.staffedTo, current.staffedToMin);
  if ((staffedFrom === null) !== (staffedTo === null))
    return { ok: false, error: "Give both ends of the staffed window, or neither." };
  for (const minute of [staffedFrom, staffedTo]) {
    if (minute !== null && !isMinute(minute))
      return { ok: false, error: "A staffed time must be a time of day between midnight and the latest close." };
  }
  // Unstaffed hours only mean anything where a resource can be let into, and
  // taking the counter away from kit that is on loan is the one combination
  // that cannot work at all.
  if (staffedFrom !== null && (await listOpenHires(venueId)).length > 0 && staffedFrom === staffedTo)
    return {
      ok: false,
      error: "Kit is out on hire at this venue. Somebody has to be here to take it back.",
    };

  await db.prepare(
    `UPDATE venues SET name = ?, area = ?, address = ?, phone = ?, cancel_cutoff_hours = ?,
                       open_min = ?, close_min = ?, week_hours = ?, staffed_from_min = ?, staffed_to_min = ?,
                       partly_unstaffed = ?, emergency_phone = ?, emergency_info = ?, phone_whatsapp = ?, payment_note = ?, arrival = ? WHERE id = ?`
  ).run(
    changes.name?.trim() ?? current.name,
    changes.area?.trim() ?? current.area,
    changes.address?.trim() ?? current.address,
    changes.phone?.trim() ?? current.phone,
    changes.cancelCutoffHours ?? current.cancelCutoffHours,
    hours.openMin,
    hours.closeMin,
    week.week ? JSON.stringify(week.week) : null,
    staffedFrom,
    staffedTo,
    changes.partlyUnstaffed ?? current.partlyUnstaffed ?? "code",
    changes.emergencyPhone !== undefined
      ? nullIfBlank(changes.emergencyPhone)
      : current.emergencyPhone,
    changes.emergencyInfo !== undefined
      ? nullIfBlank(changes.emergencyInfo)
      : current.emergencyInfo,
    changes.phoneWhatsapp ?? current.phoneWhatsapp === true,
    changes.paymentNote !== undefined ? nullIfBlank(changes.paymentNote) : current.paymentNote ?? null,
    changes.arrival === undefined ? row.arrival ?? null : changes.arrival === null ? null : JSON.stringify(changes.arrival),
    venueId
  );
  return {
    ok: true,
    venue: toVenue(await db.prepare("SELECT * FROM venues WHERE id = ?").get(venueId) as VenueRow),
  };
  });
}

/** Which venue a booking code belongs to — used to scope admin actions. */
export async function getVenueIdForBookingCode(code: string): Promise<number | null> {
  const row = await getDb()
    .prepare(`
      SELECT c.venue_id AS venue_id FROM bookings b
      JOIN courts c ON c.id = b.court_id
      WHERE UPPER(b.code) = UPPER(?)
    `)
    .get(code.trim()) as { venue_id: number } | undefined;
  return row?.venue_id ?? null;
}

/** Venues touched by a series — a series should never span venues, but check. */
export async function getVenueIdsForSeriesCode(seriesCode: string): Promise<number[]> {
  const rows = await getDb()
    .prepare(`
      SELECT DISTINCT c.venue_id AS venue_id FROM bookings b
      JOIN courts c ON c.id = b.court_id
      WHERE UPPER(b.series_code) = UPPER(?)
    `)
    .all(seriesCode.trim()) as { venue_id: number }[];
  return rows.map((r) => r.venue_id);
}

export interface AdminBookingRow extends Booking {
  /** Staff-only signal for fenced converted booking payments. */
  recruitmentCheckout?: boolean;
  courtName: string;
  sport: Sport;
  venueId: number;
  venueName: string;
  /** Prior no-shows by this phone number, so the desk can spot repeats. */
  priorNoShows: number;
  /** What this resource is hired out against, 0 when it stays put: for each item, on a resource hired by the item. */
  courtDeposit: number;
  /**
   * The items this booking hires (its places on a resource hired by the item, else 1), and the deposit expected for them
   * (`hireDeposit`); always set by `listBookingsForDate`, absent read as one item at `courtDeposit`.
   */
  hireItems?: number;
  depositExpected?: number;
  /** The hire against this booking, open or settled. */
  hire: HireRecord | null;
  /** Booked from an account that has proved, by a code, that it holds this number. */
  phoneChecked: boolean;
  /** Extras to hand over or sell with it. */
  addons: BookingAddon[];
  /** A lesson: who is coaching it (lib/coaching.ts). */
  coachName: string | null;
  /** This number's strikes at the venue, and its limit; null where the venue counts none. */
  strikes: { count: number; limit: number } | null;
  /** The company or school account it is charged to, and whether it is on an invoice yet (lib/accounts.ts). */
  accountName: string | null;
  invoiced: boolean;
  /** The venue's own note on this customer, by number (lib/customer-notes.ts). */
  staffNote: string | null;
  /** Agreed to the venue's waiver as it stands; true where it asks for none (lib/waivers.ts). */
  waiverSigned: boolean;
  /**
   * Where the booking names who takes part (lib/participant-bookings.ts):
   * each of them, and whether staff saw them arrive (`markPlace`). Empty for
   * a booking its customer takes alone.
   */
  people: { placeId: number; name: string | null; customer: boolean; arrivedAt: string | null; noShow: boolean }[];
  /** One person's concession on their own place (lib/entitlements.ts), and where its proof stands. */
  placeConcessions?: { id: number; name: string | null; concessionName: string; concessionPreset: string | null; amount: number; check: "due" | "seen" | "refused" | null }[];
  /**
   * A paid lesson given to a dearer coach, the price adjusted: each difference still owed, to take at the counter,
   * and until when a payment page for it is open (lib/lesson-coaches.ts).
   */
  coachOwed?: { changeId: number; amount: number; coach: string; pageOpenUntil?: string; zone?: string }[];
  /** Each such difference paid, and how (a counter method, or `online`): in the day's figures. */
  coachPaid?: { changeId: number; amount: number; coach: string; via: string }[];
  /** Time added after it was paid, each taken by a counter method on a receipt of its own (lib/booking-extensions.ts): in the day's figures. */
  extensionsPaid?: import("./booking-extensions").ExtensionPaid[];
  /** Extras added after it was made, owed or paid, each on a receipt of its own (lib/addon-purchases.ts): to hand over and to take. */
  addonPurchases?: import("./addon-purchases").AddonPurchaseView[];
  /** A manager's overrides of the venue's policies that let it through: which, why, by whom (lib/policy-overrides.ts). */
  policyOverrides?: BookingOverride[];
  /** A manager's overrides of an advisory launch or tide window that let it be made or moved: why, by whom, which window (lib/window-overrides.ts). */
  windowOverrides?: BookingWindowOverride[];
  /** Who supervises it, where the activity asks for somebody on shift: the record kept when it was made (lib/rosters.ts). */
  supervisors?: SupervisorLine[];
}

export interface UserBookingRow extends Booking {
  venueId: number;
  /** The open game on it, where there is one: its players pay their shares there. */
  openGameId?: number | null;
  /** Players in that game (accepted): with any, its time moves only through the game's own move (lib/game-moves.ts). */
  openGamePlayers?: number;
  /** A lesson: its coach's name, which its row names (*Lesson with Kumar*); null otherwise. */
  coachName?: string | null;
  courtName: string;
  sport: Sport;
  venueName: string;
  venueArea: string;
  venueAddress: string;
  /** The venue's time zone, which the booking's times are in. */
  venueTimeZone: string;
  /** Hours before the start it may be cancelled for free. */
  venueCancelCutoffHours: number;
  /** After that, the percent of what was paid the venue keeps; null: no cancelling online. */
  venueLateCancelKeep: number | null;
  /** With no late cancelling, a court may still be given back late, nothing refunded (lib/cancel-policy.ts). */
  venueLateGiveBack: boolean;
  /** Strikes before a number pays online to book here; null when the venue counts none. */
  venueStrikeLimit: number | null;
  /** Where to rate the visit, once it has been played (lib/reviews.ts); null otherwise. */
  reviewUrl: string | null;
  /** The most players an open game on it can look for (lib/court-activities.ts `gameSpotsOn`: on a resource with places, those it holds beyond the booker's own). */
  mostSpots: number;
  /** The venue's number, and its WhatsApp where it takes it (lib/venue-contact.ts). */
  venueContact?: VenueContact | null;
  /** A class place: the class's name, which its card shows with the room; null otherwise. */
  classTitle?: string | null;
}

/** SQL, for account `u`: bookings not linked to an account that are its holder's, a guest's under its confirmed email or claimed by it. */
const UNLINKED_OWN = `SELECT gb.id FROM bookings gb WHERE gb.user_id IS NULL AND gb.email IS NOT NULL AND u.email_confirmed_at IS NOT NULL AND lower(gb.email) = lower(u.email)
    UNION ALL SELECT cb.id FROM bookings cb WHERE cb.claimed_by_user_id = u.id`;

/**
 * The bookings an account sees as its own (two `?`: the account's id, twice):
 * those it made, and three kinds made without an account
 * (docs/features/booking.md#bookings-on-the-account, ADR 0109):
 *
 * - under the address the account has proved is its own
 *   (`users.email_confirmed_at`: by the sign-up link, a reset link, or
 *   Google), which is where every message about them went already. An
 *   address only typed in, never proved, shows nothing;
 * - one it claimed by its code, with the number it has checked being the
 *   booking's (`claimed_by_user_id`, lib/booking-recovery.ts);
 * - one the venue made for this account's children through its own live
 *   relationship to each of them (`HELD_THROUGH_RELATIONSHIP`).
 *
 * A number that matches is never enough on its own. The booking is not
 * moved: it keeps no account, and the venue's records stay as they were.
 */
export const ACCOUNT_BOOKING = (b: string) => `(${b}.user_id = ? OR (${b}.user_id IS NULL AND ${b}.id IN (
  SELECT ab.id FROM users u CROSS JOIN LATERAL (
    ${UNLINKED_OWN}
    UNION ALL ${HELD_THROUGH_RELATIONSHIP("u.id")}
  ) ab WHERE u.id = ?)))`;

/**
 * SQL, `ACCOUNT_BOOKING` less those held through a child's relationship: the bookings that are the account holder's own,
 * made by it, a guest's under its confirmed email or claimed by its checked number (never a shared phone alone). What
 * the account's data download and its closing take (lib/privacy.ts); a child's go with the child (`eraseManaged`).
 * Parameters: the account's id, twice.
 */
export const ACCOUNT_OWN_BOOKING = (b: string) => `(${b}.user_id = ? OR (${b}.user_id IS NULL AND ${b}.id IN (
  SELECT ab.id FROM users u CROSS JOIN LATERAL (
    ${UNLINKED_OWN}
  ) ab WHERE u.id = ?)))`;

/**
 * SQL, the ids of the bookings account `who` (an SQL expression, no parameter) holds through its relationships
 * (ADR 0109): every child named on it was put there by the venue through this account's own relationship to them
 * (`booking_participants.via_guardian_id`, lib/participants.ts `placeParticipants`), each still live (not revoked,
 * paused for a review or archived). One child on it booked through anybody else, or another family's child, and it is
 * not this account's: the child's other guardians see the session under *Your family's sessions*, never the booking.
 */
export const HELD_THROUGH_RELATIONSHIP = (who: string) => `SELECT bp.booking_id AS id FROM booking_participants bp
      JOIN participant_guardians g ON g.id = bp.via_guardian_id AND g.participant_id = bp.participant_id
     WHERE g.user_id = ${who} AND g.revoked_at IS NULL AND g.suspended_at IS NULL AND g.archived_at IS NULL AND bp.takes_part_as = 'participant'
       AND NOT EXISTS (SELECT 1 FROM booking_participants o
             LEFT JOIN participant_guardians og ON og.id = o.via_guardian_id AND og.participant_id = o.participant_id AND og.user_id = ${who}
                  AND og.revoked_at IS NULL AND og.suspended_at IS NULL AND og.archived_at IS NULL
            WHERE o.booking_id = bp.booking_id AND o.takes_part_as = 'participant' AND o.participant_id IS NOT NULL AND og.id IS NULL)`;

/** Is this one of the account's bookings (`ACCOUNT_BOOKING`)? */
export async function accountHasBooking(userId: number, bookingId: number): Promise<boolean> {
  return !!(await getDb().prepare(`SELECT 1 FROM bookings b WHERE b.id = ? AND ${ACCOUNT_BOOKING("b")}`).get(bookingId, userId, userId));
}

export async function listUserBookings(userId: number, options: { confirmedSince?: string } = {}): Promise<UserBookingRow[]> {
  const db = getDb();
  const rows = await db
    .prepare(`
      SELECT b.*, c.name AS court_name, b.sport AS court_sport,
             c.capacity AS court_capacity, c.per_player AS court_per_player, c.max_players AS court_max_players,
             v.name AS venue_name, v.area AS venue_area, v.address AS venue_address,
             v.time_zone AS venue_time_zone, v.lat AS venue_lat, v.lng AS venue_lng,
             -- The terms the booking was sold on where it kept them (ADR 0069), else the venue's current ones for its sport.
             COALESCE((b.cancel_terms->>'cutoffHours')::integer, sr.cancel_cutoff_hours, v.cancel_cutoff_hours) AS venue_cutoff,
             CASE WHEN b.cancel_terms->>'v' = '1' THEN (b.cancel_terms->>'lateKeep')::integer
                  WHEN sr.late_keep = -1 THEN NULL ELSE COALESCE(sr.late_keep, v.late_cancel_keep) END AS venue_late_keep,
             v.strike_limit AS venue_strike_limit,
             CASE WHEN b.cancel_terms->>'v' = '1' THEN (b.cancel_terms->>'giveBack')::boolean ELSE v.late_give_back END AS venue_give_back,
             v.id AS venue_id,
             v.phone AS venue_phone, v.phone_whatsapp AS venue_phone_whatsapp,
             ci.checked_in_at, ci.checked_out_at,
             (SELECT g.id FROM open_games g WHERE g.booking_id = b.id AND g.status <> 'cancelled' ORDER BY g.id DESC LIMIT 1) AS open_game_id,
             (SELECT COUNT(*)::int FROM open_game_players p JOIN open_games g ON g.id = p.game_id
               WHERE g.booking_id = b.id AND g.status <> 'cancelled' AND p.status = 'accepted') AS open_game_players,
             cl.name AS class_title, k.name AS coach_name
      FROM bookings b
      JOIN courts c ON c.id = b.court_id
      JOIN venues v ON v.id = c.venue_id
      LEFT JOIN sport_rules sr ON sr.venue_id = v.id AND sr.sport = b.sport
      LEFT JOIN check_ins ci ON ci.booking_id = b.id
      LEFT JOIN classes cl ON cl.id = b.class_id
      LEFT JOIN coaches k ON k.id = b.coach_id
      WHERE ${ACCOUNT_BOOKING("b")}${options.confirmedSince ? " AND b.status = 'confirmed' AND b.date >= ?" : ""}
      ORDER BY b.date DESC, b.start_min DESC
    `)
    .all(userId, userId, ...(options.confirmedSince ? [options.confirmedSince] : [])) as (BookingRow & {
    court_name: string;
    court_sport: Sport;
    court_capacity: number;
    court_per_player: number;
    court_max_players: number | null;
    venue_name: string;
    venue_area: string;
    venue_address: string;
    venue_time_zone: string | null;
    venue_lat: number | null;
    venue_lng: number | null;
    venue_cutoff: number;
    venue_late_keep: number | null;
    venue_strike_limit: number | null;
    venue_give_back: boolean;
    venue_id: number;
    venue_phone: string | null;
    venue_phone_whatsapp: boolean | null;
    open_game_id: number | null;
    open_game_players: number | null;
    class_title: string | null;
    coach_name: string | null;
  })[];
  return rows.map((r) => ({
    ...toBooking(r),
    venueId: r.venue_id,
    courtName: r.court_name,
    sport: r.court_sport,
    venueName: r.venue_name,
    venueArea: r.venue_area,
    venueAddress: r.venue_address,
    venueTimeZone: venueZoneOf({ time_zone: r.venue_time_zone, lat: r.venue_lat, lng: r.venue_lng }),
    venueCancelCutoffHours: r.venue_cutoff,
    venueLateCancelKeep: r.venue_late_keep,
    venueStrikeLimit: r.venue_strike_limit,
    venueLateGiveBack: r.venue_give_back === true,
    reviewUrl: mayReviewByDate(r, venueZoneOf({ time_zone: r.venue_time_zone, lat: r.venue_lat, lng: r.venue_lng })) ? reviewPath(r.code) : null,
    mostSpots: gameSpotsOn({ capacity: r.court_capacity, perPlayer: r.court_per_player === 1, maxPlayers: r.court_max_players }, r.court_sport, Number(r.players ?? 1)),
    venueContact: venueContact({ phone: r.venue_phone, phoneWhatsapp: r.venue_phone_whatsapp }),
    openGameId: r.open_game_id === null ? null : Number(r.open_game_id),
    openGamePlayers: Number(r.open_game_players ?? 0),
    classTitle: r.class_title ?? null,
    coachName: r.coach_name ?? null,
  }));
}

/** Played, on a day before today and within the window for reviews; the review page checks the hour. */
function mayReviewByDate(r: BookingRow, zone: string): boolean {
  const today = todayISO(zone);
  return r.status === "confirmed" && r.no_show !== 1 && r.date < today && r.date >= addDays(today, -60);
}

/** One of the account's own bookings (`ACCOUNT_BOOKING`), by its id; null for anybody else's. */
export async function userBooking(userId: number, bookingId: number): Promise<Booking | null> {
  const row = (await getDb()
    .prepare(`SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.id = ? AND ${ACCOUNT_BOOKING("b")}`)
    .get(bookingId, userId, userId)) as BookingRow | undefined;
  return row ? toBooking(row) : null;
}

/** Cancel a booking that belongs to this user (before it starts). */
export async function cancelUserBooking(userId: number, bookingId: number): Promise<CancelResult> {
  const booking = await userBooking(userId, bookingId);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  return customerCancel(booking);
}

export type PaymentResult = { ok: true; booking: Booking; /** This counter payment stood the converted hold. */ confirmedHoldLocale?: Locale; counterAmount?: number } | Refusal;

/** Front-desk payment toggle for a single booking (admin only). */
export async function setPaymentStatus(
  code: string,
  paid: boolean,
  via: CounterMethod | null = null,
  /** Front desk: may take back only a counter payment it marked today. */
  by: "manager" | "desk" = "manager",
  /** Who took the money, for the cash-up (lib/cash-up.ts); whoever is acting (lib/acting-staff.ts) where not said. */
  staff: ActingStaff | null = actingStaff(),
  /** The caller already authorised this venue; check it again under the booking lock. */
  venueScope?: number,
  /** Amount displayed and acknowledged by staff, before taking payment. */
  expectedCounterCents?: number
): Promise<PaymentResult> {
  return withTransaction(async () => {
    const db = getDb();
    const row = await db
      // Locked: a customer cancelling it at the same moment is either seen here (cancelled) or sees this (unpaid), never neither, so a
      // cancellation never writes a counter payment owed back for a tick being taken back (ADR 0074).
      .prepare("SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE UPPER(b.code) = UPPER(?) FOR UPDATE OF b")
      .get(code.trim()) as BookingRow | undefined;
    if (!row) return refuse("BOOKING_NOT_FOUND");
    const booking = toBooking(row);
    if (venueScope !== undefined && (await getCourt(booking.courtId))?.venueId !== venueScope) return refuse("BOOKING_NOT_FOUND");
    if (booking.status === "cancelled")
      return { ok: false, error: "This booking is cancelled." };
    if ((booking.paymentStatus === "paid") === paid)
      return { ok: false, error: `This booking is already marked ${paid ? "paid" : "unpaid"}.` };
    // On a company account: paid when its invoice is, never also at the counter (the account would pay for it again).
    if (paid && row.account_id != null) return refuse("BOOKING_ON_ACCOUNT");
    const converted = row.recruitment_resale_deadline != null;
    // The amount the desk was shown, where it says one: a deposit or a share that landed since makes it stale, and the
    // till would take the old amount (a recruitment booking always says one, below).
    if (paid && !converted && expectedCounterCents !== undefined && expectedCounterCents !== Math.round((booking.totalPrice - booking.sharesPaid) * 100))
      return refuse("COUNTER_AMOUNT_CHANGED", { amount: (booking.totalPrice - booking.sharesPaid).toFixed(2) });
    const clearedRecruitmentHold = converted && paid && row.hold_until != null;
    if (converted && paid) {
      if (!via) return { ok: false, error: "Choose how the counter payment was received before marking this recruitment booking paid." };
      const dueCents = Math.round((booking.totalPrice - booking.sharesPaid) * 100);
      if (!Number.isSafeInteger(expectedCounterCents) || expectedCounterCents !== dueCents || dueCents <= 0)
        return { ok: false, error: "The amount due has changed or was not confirmed. Refresh the booking and confirm the current counter payment amount." };
      // A desk payment may stand a still-live exact booking, never an expired
      // one whose space is due to go back. Compare the server's own clock.
      if (Number(row.released_unpaid) === 1 || await db.prepare(
        "SELECT 1 FROM bookings WHERE id = ? AND hold_until IS NOT NULL AND hold_until <= datetime('now')"
      ).get(booking.id)) return { ok: false, error: "This recruitment booking's payment hold has ended. Check availability and make a new booking instead." };
      // A provider-opening lease or an unresolved/possibly payable page is a
      // reason to check the gateway, not to collect again at the desk. Use the
      // full possible page window, not the shorter reuse window. Even older
      // Billplz pages may still pay; retire their local application explicitly.
      const opening = await db.prepare(
        "SELECT 1 FROM recruitment_checkout_openings WHERE booking_id = ? AND lease_until > clock_timestamp()"
      ).get(booking.id);
      const pending = await db.prepare(`SELECT 1 FROM online_payments p JOIN online_payment_bookings pb ON pb.payment_id = p.id
        WHERE pb.booking_id = ? AND p.recruitment_checkout = 1 AND p.status = 'pending'
          AND (p.settlement_issue IS NOT NULL OR (p.page_closed_at IS NULL AND p.created_at > datetime('now', '-24 hours')))
        LIMIT 1`).get(booking.id);
      if (opening || pending) return { ok: false, error: "An online payment for this recruitment booking is open or awaiting verification. Check the payment before taking money at the counter." };
      if (await recruitmentCollectionBlocked(booking.id)) return { ok: false, error: "A payment dispute for this booking needs reconciliation before collecting again." };
      // Known older pages may still receive money; if paid subsequently they
      // are owed back, even if a later counter correction makes a balance due.
      await db.prepare(`UPDATE online_payments SET page_closed_at = COALESCE(page_closed_at, datetime('now'))
        WHERE status = 'pending' AND recruitment_checkout = 1 AND id IN
          (SELECT payment_id FROM online_payment_bookings WHERE booking_id = ?)`).run(booking.id);
    }
    if (!paid) {
      // Paid online, with credit or a pass: that money is given back by refunding it, not by a tick.
      if (booking.paidVia === "online" || booking.paidVia === "credit" || booking.paidVia === "pass")
        return refuse("UNPAY_NOT_COUNTER");
      // The initial counter payment ended a real scarce-capacity hold; an
      // unpaid toggle must not leave that court reserved without a live hold.
      // A counter balance following a valid online deposit is still correctable.
      if (converted && Number(row.deposit_paid ?? 0) <= 0)
        return { ok: false, error: "This counter payment confirmed a recruitment hold. Do not undo it as an unpaid booking; ask a manager to correct or cancel it." };
      // The desk can put right its own slip on the day; anything older is a manager's.
      const zone = (await venueHours((await getCourt(booking.courtId))!.venueId)).zone;
      if (by === "desk" && (!booking.paidAt || localDateOf(booking.paidAt, zone) !== todayISO(zone)))
        return refuse("UNPAY_MANAGER");
    }

    // Marked by hand: whatever the desk says it was paid with, never the gateway.
    await db.prepare(
      "UPDATE bookings SET payment_status = ?, paid_at = ?, paid_via = ?, paid_by = ?, paid_by_name = ?, hold_until = CASE WHEN ? THEN NULL ELSE hold_until END WHERE id = ?"
    ).run(
      paid ? "paid" : "unpaid",
      paid ? new Date().toISOString() : null,
      paid ? via : null,
      paid ? (staff?.id ?? null) : null,
      paid ? (staff?.name ?? null) : null,
      // Paid at the counter, it stands: no hold left to lapse, so a page paid late is owed back as paid another way,
      // never told the booking was let go.
      paid,
      booking.id
    );
    return {
      ok: true,
      ...(clearedRecruitmentHold ? { confirmedHoldLocale: isLocale(row.locale) ? row.locale : "en" as const } : {}),
      ...(converted && paid ? { counterAmount: roundMoney(Math.max(0, booking.totalPrice - booking.sharesPaid)) } : {}),
      booking: {
        ...booking,
        ...(clearedRecruitmentHold ? { holdUntil: null } : {}),
        paymentStatus: paid ? "paid" : "unpaid",
        paidAt: paid ? new Date().toISOString() : null,
        paidVia: paid ? via : null,
        paidOnline: false,
      },
    };
  });
}

/** Mark every confirmed session in a series paid at once. */
export async function paySeries(
  seriesCode: string,
  via: CounterMethod | null = null
): Promise<{ ok: boolean; paid: number; error?: string }> {
  // One statement: a week paid online a moment ago is not still "unpaid" here,
  // so the counter never writes over it (and the online money is not lost).
  const paid = (await getDb()
    .prepare(
      `UPDATE bookings SET payment_status = 'paid', paid_at = ?, paid_via = ?, paid_by = ?, paid_by_name = ?
        WHERE UPPER(series_code) = UPPER(?) AND status = 'confirmed' AND payment_status = 'unpaid'
          AND recruitment_resale_deadline IS NULL AND account_id IS NULL
        RETURNING id`
    )
    // Who took the money, for the cash-up: whoever is acting (lib/acting-staff.ts).
    .all(new Date().toISOString(), via, actingStaff()?.id ?? null, actingStaff()?.name ?? null, seriesCode.trim())) as { id: number }[];
  if (paid.length === 0) return { ok: false, paid: 0, error: "No unpaid sessions found for that series." };
  return { ok: true, paid: paid.length };
}

export type CheckInResult = { ok: true; booking: Booking } | Refusal;

/**
 * At the desk, somebody whose membership no longer covers the session
 * (lib/entitlements.ts `participationLapses`): staff are told who and why,
 * and decide. Sent again with `admit`, they are checked in and the decision
 * is kept (`membership_admissions`) and logged by the caller.
 */
export type DeskCheckInResult = CheckInResult | { ok: false; error: string; code: "MV6_DESK_WARNING"; warnings: MemberCover[] };

/** Staff at the desk admitting somebody whose membership no longer covers the session: who decided, and why. */
export interface MembershipAdmit {
  adminId: number | null;
  adminName: string;
  note?: string | null;
}

/** The English sentence staff are warned with (their screen says it in their language, from `warnings`). */
function deskWarning(warnings: MemberCover[]): string {
  const lines = warnings.map((w) =>
    w.lapse?.kind === "ended"
      ? `${w.name}'s membership ended on ${w.lapse.until}`
      : w.lapse?.kind === "cancelled"
        ? `${w.name}'s membership was cancelled`
        : w.lapse?.kind === "suspended"
          ? `${w.name}'s membership is suspended on ${w.date}`
          : `${w.name} has no membership covering ${w.date}`
  );
  return `This session is for members: ${lines.join("; ")}. Check them in only if you decide to admit them.`;
}

/** Keep staff's decision to admit people their membership no longer covers. */
async function recordAdmission(bookingId: number, warnings: MemberCover[], admit: MembershipAdmit): Promise<void> {
  const note = admit.note?.trim().slice(0, 300) || null;
  for (const w of warnings)
    await getDb()
      .prepare(
        `INSERT INTO membership_admissions (booking_id, place_id, participant_id, person_name, lapse, ended_on, admin_id, admin_name, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        bookingId,
        w.placeId ?? null,
        w.participantId,
        w.name,
        w.lapse?.kind ?? "none",
        w.lapse?.kind === "ended" ? w.lapse.until : null,
        admit.adminId,
        admit.adminName,
        note
      );
}

/** What a person turned away unattended is told: why their membership does not cover the session. */
function lapseRefusal(channel: "CHECKIN" | "DOOR", w: MemberCover): Refusal {
  const door = channel === "DOOR";
  if (w.lapse?.kind === "ended") return refuse(door ? "MV6_DOOR_ENDED" : "MV6_CHECKIN_ENDED", { name: w.name, until: w.lapse.until, date: w.date });
  if (w.lapse?.kind === "cancelled") return refuse(door ? "MV6_DOOR_CANCELLED" : "MV6_CHECKIN_CANCELLED", { name: w.name, date: w.date });
  if (w.lapse?.kind === "suspended") return refuse(door ? "MS7_DOOR_SUSPENDED" : "MS7_CHECKIN_SUSPENDED", { name: w.name, date: w.date });
  return refuse(door ? "MV6_DOOR_NONE" : "MV6_CHECKIN_NONE", { name: w.name, date: w.date });
}

async function bookingByCode(code: string): Promise<Booking | null> {
  const row = await getDb()
    .prepare(
      "SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE UPPER(b.code) = UPPER(?)"
    )
    .get(code.trim()) as BookingRow | undefined;
  return row ? toBooking(row) : null;
}

/**
 * Check-in is only open from shortly before the slot until it ends, so an
 * early arrival cannot inflate the live headcount for the rest of the day.
 */
/**
 * Where now falls against a booking's check-in window: from CHECK_IN_OPENS_MINUTES_BEFORE before its start until it ends.
 * One window for the desk, the QR link, the door code and a door device.
 */
export function checkInWindow(booking: Pick<Booking, "date" | "startHour" | "endHour">, zone: string, now: number = Date.now()): "too-early" | "over" | null {
  if (now < slotStartsAt(booking.date, booking.startHour, zone).getTime() - CHECK_IN_OPENS_MINUTES_BEFORE * 60_000) return "too-early";
  if (now >= slotStartsAt(booking.date, booking.endHour, zone).getTime()) return "over";
  return null;
}

function checkInWindowError(booking: Booking, zone: string): string | null {
  const where = checkInWindow(booking, zone);
  if (where === "too-early") return `Check-in opens ${CHECK_IN_OPENS_MINUTES_BEFORE} minutes before your slot.`;
  if (where === "over") return "This booking has already ended.";
  return null;
}

/**
 * What stands in the way of a customer's own arrival on a booking while the counter is staffed: the QR link's checks, which a
 * venue's door device asks too (lib/entry-devices.ts). Inside the check-in window, and a place on a members' session still
 * covered by its person's membership on the date (the owner's decision of 27 October 2026). Null: nothing.
 */
export async function ownArrivalRefusal(booking: Booking): Promise<Refusal | null> {
  const windowError = checkInWindowError(booking, await courtZone(booking.courtId));
  if (windowError) return { ok: false, error: windowError };
  const lapses = await participationLapses(booking.id);
  if (lapses.length > 0) return lapseRefusal("CHECKIN", lapses[0]);
  return null;
}

/**
 * Record an arrival at the front desk. A place on a members' session whose
 * person's membership no longer covers it is not checked in silently:
 * staff are warned (`MV6_DESK_WARNING`, with who and why) and decide; with
 * `admit` the decision is kept and they are checked in.
 */
export async function checkIn(
  code: string,
  opts: { admit?: MembershipAdmit; by?: { adminId: number | null; name: string }; via?: StaffVerification } = {}
): Promise<DeskCheckInResult> {
  const booking = await bookingByCode(code);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  return await checkInBooking(booking, { desk: true, ...(opts.admit ? { admit: opts.admit } : {}), ...(opts.by ? { by: opts.by } : {}), ...(opts.via ? { via: opts.via } : {}) });
}

/**
 * How staff verified an arrival from *Scan to check in* (ADR 0097): the customer's QR code scanned (`scan`) or the booking
 * code typed (`code`). Kept on the check-in (`check_ins.verified_via`); the desk's other buttons leave it empty.
 */
export type StaffVerification = "scan" | "code";

/** A booking's arrival as recorded: when, how (`desk`, or the customer's own `self`, `door`, `device`), by whom, and whether staff confirmed it. */
export interface ArrivalRecord {
  at: string;
  source: string;
  byName: string | null;
  via: StaffVerification | null;
  confirmedAt: string | null;
  confirmedByName: string | null;
}

export async function arrivalRecord(bookingId: number): Promise<ArrivalRecord | null> {
  const row = (await getDb()
    .prepare("SELECT checked_in_at, source, checked_in_by_name, verified_via, confirmed_at, confirmed_by_name FROM check_ins WHERE booking_id = ?")
    .get(bookingId)) as
    | { checked_in_at: string; source: string; checked_in_by_name: string | null; verified_via: StaffVerification | null; confirmed_at: string | null; confirmed_by_name: string | null }
    | undefined;
  if (!row) return null;
  return { at: row.checked_in_at, source: row.source, byName: row.checked_in_by_name, via: row.verified_via, confirmedAt: row.confirmed_at, confirmedByName: row.confirmed_by_name };
}

/**
 * Self-service check-in from the QR code on a booking. Nobody is there to
 * decide, so a place whose membership no longer covers the session is
 * refused with the reason: check in at the desk.
 */
export async function checkInByToken(token: string): Promise<CheckInResult> {
  const trimmed = token.trim();
  if (trimmed === "") return refuse("BOOKING_NOT_FOUND");
  const row = await getDb()
    .prepare(
      "SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.check_in_token = ?"
    )
    .get(trimmed) as BookingRow | undefined;
  if (!row) return refuse("BOOKING_NOT_FOUND");
  return (await checkInBooking(toBooking(row), { desk: false })) as CheckInResult;
}

/**
 * Is this booking's arrival verified attendance (ADR 0058)? A desk's check-in, a register mark, and a self check-in or door
 * code that staff then confirmed are; a customer's own QR tap or door code on their phone, not yet confirmed, is recorded
 * and visible to staff but proves nothing: it clears no no-show, freezes no class move and does not count as having played.
 * Rows from before the source was kept are the desk's.
 */
export async function attendanceVerified(bookingId: number): Promise<boolean> {
  return !!(await getDb().prepare("SELECT 1 AS x FROM check_ins WHERE booking_id = ? AND (source = 'desk' OR confirmed_at IS NOT NULL)").get(bookingId));
}

/**
 * What a booking's customer has been given or has done at the venue, short of playing (ADR 0069, DEC-45), the strongest first:
 * `verified` (a desk's check-in, or one staff confirmed: attendance), `self_checked_in` (their own tap on the QR link, unconfirmed),
 * `code_viewed` (the door code was shown on their phone, nothing else) and `none`. A cancellation by the customer is judged on it
 * (`customerCancel`): the first two go to staff, the last two cancel on the booking's own terms.
 */
export type AccessGiven = "none" | "code_viewed" | "self_checked_in" | "verified";

export async function accessGivenTo(bookingId: number): Promise<AccessGiven> {
  const row = (await getDb()
    .prepare(
      `SELECT ci.source, ci.confirmed_at, EXISTS (SELECT 1 FROM access_reveals r WHERE r.booking_id = b.id) AS revealed
         FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.id = ?`
    )
    .get(bookingId)) as { source: string | null; confirmed_at: string | null; revealed: boolean } | undefined;
  if (!row) return "none";
  if (row.source === "desk" || (row.source !== null && row.confirmed_at !== null)) return "verified";
  // A door device letting them in on their booking is their arrival, as their own tap on the QR link is (ADR 0090).
  if (row.source === "self" || row.source === "device") return "self_checked_in";
  return row.revealed || row.source === "door" ? "code_viewed" : "none";
}

/** Staff confirm a customer's own check-in as attendance: on the record, and a no-show the desk had marked is cleared with it. */
async function confirmSelfCheckIn(booking: Booking, by: { adminId: number | null; name: string }, via?: StaffVerification): Promise<boolean> {
  const db = getDb();
  const done = await db
    .prepare(
      "UPDATE check_ins SET confirmed_at = datetime('now'), confirmed_by_admin_id = ?, confirmed_by_name = ?, verified_via = ? WHERE booking_id = ? AND source <> 'desk' AND confirmed_at IS NULL"
    )
    .run(by.adminId, by.name, via ?? null, booking.id);
  if (done.changes === 0) return false;
  if (booking.noShow) await db.prepare("UPDATE bookings SET no_show = 0 WHERE id = ?").run(booking.id);
  return true;
}

async function checkInBooking(
  booking: Booking,
  how: { desk: boolean; admit?: MembershipAdmit; by?: { adminId: number | null; name: string }; via?: StaffVerification }
): Promise<DeskCheckInResult> {
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  // A number the venue refuses is admitted by nobody (ADR 0058, ADR 0064): not the QR code, and not the desk either.
  if (await numberRefusedAt(booking.courtId, booking.phone)) return how.desk ? (await deskBlockedRefusal(booking))! : refuse("FX9_DOOR_BLOCKED");
  if (booking.checkedInAt) {
    // The desk meeting somebody who checked themselves in is the confirmation: the one tap on Arrived.
    if (how.desk && (await confirmSelfCheckIn(booking, how.by ?? { adminId: null, name: "Front desk" }, how.via)))
      return { ok: true, booking: (await bookingByCode(booking.code))! };
    return refuse("CHECKIN_ALREADY");
  }
  // The customer's own: the window, and (revalidated before taking part, the owner's decision of 27 October 2026) a
  // membership cancelled, voided or ended for this date since it was booked. Nobody admits them unattended.
  if (!how.desk) {
    const own = await ownArrivalRefusal(booking);
    if (own) return own;
  }
  const windowError = checkInWindowError(booking, await courtZone(booking.courtId));
  if (windowError) return { ok: false, error: windowError };
  const lapses = how.desk ? await participationLapses(booking.id) : [];
  if (lapses.length > 0 && !how.admit) return { ok: false, error: deskWarning(lapses), code: "MV6_DESK_WARNING", warnings: lapses };

  const db = getDb();
  let cancelledMeanwhile: boolean;
  try {
    cancelledMeanwhile = await db.transaction(async () => {
      // Asked again in this transaction (ADR 0069, DEC-45): a customer cancelling at the same moment either sees this arrival (and
      // goes to staff, `customerCancel`) or this sees the cancellation, never neither.
      const live = (await db.prepare("SELECT status FROM bookings WHERE id = ?").get(booking.id)) as { status: string } | undefined;
      if (!live || live.status === "cancelled") return true;
      // Who at the desk, and how they verified it (ADR 0097); the customer's own arrival names nobody.
      await db
        .prepare("INSERT INTO check_ins (booking_id, source, checked_in_by_admin_id, checked_in_by_name, verified_via) VALUES (?, ?, ?, ?, ?)")
        .run(booking.id, how.desk ? "desk" : "self", how.desk ? (how.by?.adminId ?? null) : null, how.desk ? (how.by?.name ?? null) : null, how.desk ? (how.via ?? null) : null);
      // Staff seeing somebody arrive contradicts a no-show, so clear any stale flag; a customer's own tap does not (ADR 0058).
      if (how.desk && booking.noShow) await db.prepare("UPDATE bookings SET no_show = 0 WHERE id = ?").run(booking.id);
      if (lapses.length > 0 && how.admit) await recordAdmission(booking.id, lapses, how.admit);
      return false;
    })();
  } catch (err) {
    // Two scans (or a scan and a tap) at the same moment: the booking's one check-in row is the first's, and the second is
    // told it is in already, as if it had come a moment later.
    if (isUniqueViolation(err, "check_ins")) return refuse("CHECKIN_ALREADY");
    throw err;
  }
  if (cancelledMeanwhile) return refuse("BOOKING_WAS_CANCELLED");
  return { ok: true, booking: (await bookingByCode(booking.code))! };
}

export async function checkOut(code: string): Promise<CheckInResult> {
  return withTransaction(async () => {
    const booking = await bookingByCode(code);
    if (!booking) return refuse("BOOKING_NOT_FOUND");
    if (!booking.checkedInAt) return { ok: false, error: "This booking has not checked in." };
    if (booking.checkedOutAt) return { ok: false, error: "Already checked out." };

    await getDb()
      .prepare("UPDATE check_ins SET checked_out_at = datetime('now') WHERE booking_id = ?")
      .run(booking.id);
    return { ok: true, booking: (await bookingByCode(code))! };
  });
}

// ---------------------------------------------------------------------------
// Inductions
//
// The 24-hour chains do not hand overnight access to a stranger who signed up
// on a phone. Somebody is shown round in person first: where the emergency
// button is, what not to do on a rack with nobody watching, and their identity
// and age are checked while they stand there. That visit is what turns an
// unstaffed gym from reckless into insurable, so it is recorded by an operator
// and can never be self-declared.
// ---------------------------------------------------------------------------

interface InductionRow {
  id: number;
  venue_id: number;
  phone: string;
  name: string;
  admin_id: number | null;
  note: string | null;
  created_at: string;
  revoked_at: string | null;
  admin_name: string | null;
  participant_id: number | null;
  for_participant: boolean;
  review_reason: string | null;
  reviewed_at: unknown;
  reviewed_by_name: string | null;
  review_note: string | null;
  assigned_from_name: string | null;
}

function toInduction(r: InductionRow): Induction {
  return {
    id: r.id,
    venueId: r.venue_id,
    phone: r.phone,
    name: r.name,
    adminName: r.admin_name,
    note: r.note,
    createdAt: r.created_at,
    revokedAt: r.revoked_at,
    participantId: r.participant_id,
    forParticipant: r.for_participant === true,
    needsReview: r.review_reason !== null && (r.reviewed_at === null || r.reviewed_at === undefined),
    reviewedBy: r.reviewed_by_name,
    reviewNote: r.review_note,
    assignedFromName: r.assigned_from_name,
  };
}

const INDUCTION_SELECT = `
  SELECT i.*, a.name AS admin_name
  FROM inductions i
  LEFT JOIN admins a ON a.id = i.admin_id
`;

/**
 * Has the holder of this number been shown round themself, and not since
 * been withdrawn? Never by an induction recorded for a participant on it
 * (lib/participants.ts participantInducted is theirs).
 */
export async function isInducted(venueId: number, phone: string): Promise<boolean> {
  const row = await getDb()
    .prepare(
      "SELECT 1 AS n FROM inductions WHERE venue_id = ? AND phone_key(phone) = phone_key(?) AND revoked_at IS NULL AND NOT for_participant"
    )
    .get(venueId, normalisePhone(phone)) as { n: number } | undefined;
  return row !== undefined;
}

export type InductionResult =
  | { ok: true; induction: Induction }
  | Refusal;

/**
 * Record that an operator has shown somebody round: the holder of this
 * number themself, or (`participant`) a participant this venue knows, whose
 * induction is theirs alone and keeps the number (a guardian's) only to
 * reach them. Callers check the participant is one the venue may act for.
 *
 * Re-inducting a person who was withdrawn revives the same row rather than
 * adding a second one, so the venue keeps one line per person and the history
 * of it stays on that line.
 */
export async function recordInduction(input: {
  venueId: number;
  phone: string;
  name: string;
  adminId?: number;
  note?: string;
  participant?: { id: number; name: string } | null;
}): Promise<InductionResult> {
  const made = await recordInductionNow(input);
  // An induction given again settles the bookings flagged when it was withdrawn (lib/safety-flags.ts).
  if (made.ok)
    await import("./safety-flags").then((m) => m.settleCoveredFlags(input.venueId)).catch((err) => console.error("[mysenam] could not settle flagged bookings after an induction:", err));
  return made;
}

async function recordInductionNow(input: {
  venueId: number;
  phone: string;
  name: string;
  adminId?: number;
  note?: string;
  participant?: { id: number; name: string } | null;
}): Promise<InductionResult> {
  if (input.participant) return recordParticipantInduction({ ...input, participant: input.participant });
  return withTransaction(async () => {
    const db = getDb();
    if (!await getVenue(input.venueId)) return refuse("VENUE_NOT_FOUND");
    const phone = normalisePhone(input.phone);
    if (phone.length < 7) return { ok: false, error: "Please give a valid phone number." };
    const name = input.name.trim();
    if (name.length < 2) return { ok: false, error: "Please give the person's name." };
    const note = nullIfBlank(input.note ?? null);

    const existing = await db
      .prepare("SELECT id, revoked_at FROM inductions WHERE venue_id = ? AND phone_key(phone) = phone_key(?) AND NOT for_participant")
      .get(input.venueId, phone) as { id: number; revoked_at: string | null } | undefined;

    if (existing && existing.revoked_at === null)
      return { ok: false, error: `${name} has already been inducted here.` };

    if (existing) {
      await db.prepare(`
        UPDATE inductions
        SET name = ?, admin_id = ?, note = ?, created_at = datetime('now'), revoked_at = NULL
        WHERE id = ?
      `).run(name, input.adminId ?? null, note, existing.id);
      return { ok: true, induction: (await inductionById(existing.id))! };
    }

    const info = await db
      .prepare(
        "INSERT INTO inductions (venue_id, phone, name, admin_id, note) VALUES (?, ?, ?, ?, ?)"
      )
      .run(input.venueId, phone, name, input.adminId ?? null, note);
    return { ok: true, induction: (await inductionById(info.lastInsertRowid as number))! };
  });
}

/** A participant's own induction: one line per participant and venue, revived when re-inducted. */
async function recordParticipantInduction(input: {
  venueId: number;
  phone: string;
  adminId?: number;
  note?: string;
  participant: { id: number; name: string };
}): Promise<InductionResult> {
  return withTransaction(async () => {
    const db = getDb();
    if (!await getVenue(input.venueId)) return refuse("VENUE_NOT_FOUND");
    const phone = normalisePhone(input.phone);
    if (phone.length < 7) return { ok: false, error: "Please give a valid phone number." };
    const note = nullIfBlank(input.note ?? null);
    const existing = await db
      .prepare("SELECT id, revoked_at FROM inductions WHERE venue_id = ? AND participant_id = ?")
      .get(input.venueId, input.participant.id) as { id: number; revoked_at: string | null } | undefined;
    if (existing && existing.revoked_at === null)
      return { ok: false, error: `${input.participant.name} has already been inducted here.` };
    if (existing) {
      await db
        .prepare("UPDATE inductions SET name = ?, phone = ?, admin_id = ?, note = ?, created_at = datetime('now'), revoked_at = NULL WHERE id = ?")
        .run(input.participant.name, phone, input.adminId ?? null, note, existing.id);
      return { ok: true, induction: (await inductionById(existing.id))! };
    }
    const info = await db
      .prepare("INSERT INTO inductions (venue_id, phone, name, admin_id, note, participant_id, for_participant) VALUES (?, ?, ?, ?, ?, ?, true)")
      .run(input.venueId, phone, input.participant.name, input.adminId ?? null, note, input.participant.id);
    return { ok: true, induction: (await inductionById(info.lastInsertRowid as number))! };
  });
}

/** Withdraw someone's out-of-hours access without losing the record of it. */
export async function revokeInduction(id: number): Promise<InductionResult> {
  return withTransaction(async () => {
    const db = getDb();
    const induction = await inductionById(id);
    if (!induction) return { ok: false, error: "Induction not found." };
    if (induction.revokedAt) return { ok: false, error: "That access is already withdrawn." };
    await db.prepare("UPDATE inductions SET revoked_at = datetime('now') WHERE id = ?").run(id);
    return { ok: true, induction: (await inductionById(id))! };
  });
}

export async function inductionById(id: number): Promise<Induction | null> {
  const row = await getDb().prepare(`${INDUCTION_SELECT} WHERE i.id = ?`).get(id) as
    | InductionRow
    | undefined;
  return row ? toInduction(row) : null;
}

/** Everyone cleared for out-of-hours use at a venue, newest first. */
export async function listInductions(venueId: number): Promise<Induction[]> {
  const rows = await getDb()
    .prepare(`${INDUCTION_SELECT} WHERE i.venue_id = ? ORDER BY i.revoked_at IS NOT NULL, i.created_at DESC`)
    .all(venueId) as InductionRow[];
  return rows.map(toInduction);
}

/**
 * How many people are inside this venue right now, from door codes and desk
 * check-ins alike. The honest answer to "will I be on my own in there?".
 */
export async function presentAtVenue(venueId: number): Promise<number> {
  const { zone } = await venueHours(venueId);
  const rows = await getDb()
    .prepare(`
      SELECT b.ends_at FROM check_ins ci
      JOIN bookings b ON b.id = ci.booking_id
      JOIN courts c ON c.id = b.court_id
      WHERE c.venue_id = ? AND ci.checked_out_at IS NULL
        AND b.status = 'confirmed' AND b.date = ?
    `)
    .all(venueId, todayISO(zone)) as { ends_at: Date }[];
  const now = Date.now();
  return rows.filter((r) => new Date(r.ends_at).getTime() > now).length;
}

// ---------------------------------------------------------------------------
// Unmanned resources
//
// A badminton court at 11 PM does not need anybody standing next to it. A
// kayak does, which is why this is a property of the resource rather than the
// venue: a centre can put its courts behind a keypad overnight and still keep
// someone at the counter where the hulls are.
//
// MySenam does not open the door. It relays a code that staff have programmed
// into the lock, to people who have earned the right to see it, and writes
// down every time it did so. Generating or rotating the code here would be
// worse than useless: the lock would not know, and the court would be
// unopenable by the one person entitled to be in it.
// ---------------------------------------------------------------------------

export interface CourtAccess {
  code: string | null;
  changedAt: string | null;
  /** True once the code has gone unchanged long enough to be worth nagging. */
  stale: boolean;
}

/** The door code for a resource. Admin-only: never goes near a public route. */
export async function courtAccess(courtId: number): Promise<CourtAccess> {
  const row = await getDb()
    .prepare("SELECT access_code, access_code_changed_at FROM courts WHERE id = ?")
    .get(courtId) as { access_code: string | null; access_code_changed_at: string | null } | undefined;
  if (!row) return { code: null, changedAt: null, stale: false };

  const changedAt = row.access_code_changed_at;
  const stale =
    row.access_code !== null &&
    (changedAt === null ||
      Date.now() - Date.parse(`${changedAt.replace(" ", "T")}Z`) >
        ACCESS_CODE_STALE_DAYS * 86_400_000);
  return { code: row.access_code, changedAt, stale };
}

/**
 * What the activity booked on this resource asks of everybody taking part before they do: nothing, a sign-off, or a
 * certification. The booked activity's own rules, on a resource that offers several, and an activity the venue takes approval
 * applications for needs its approval whatever its booking rules say (ADR 0020). One answer for the door, for flagging bookings
 * after a sign-off is taken back, and for an unstaffed slot at sale (ADR 0058).
 */
export async function signOffNeeded(court: Court, venueId: number, sport: Sport): Promise<"any" | "certification" | null> {
  const rules = await policyFor(courtFor(court, courtOffers(court, sport) ? sport : court.sport));
  const asked = (await getDb()
    .prepare("SELECT kind FROM approval_requirements WHERE venue_id = ? AND sport = ?")
    .get(venueId, sport)) as { kind: string } | undefined;
  return rules.certification || asked?.kind === "certification" ? "certification" : rules.signOff || asked ? "any" : null;
}

/** Is the door code the way in for this time on this resource (unmanned, with a code, outside the hours the counter is staffed)? */
async function opensByDoor(court: Court, startMin: number, endMin: number): Promise<boolean> {
  if (!court.unmanned || (await courtAccess(court.id)).code === null) return false;
  const venue = await getVenue(court.venueId);
  return !!venue && doorFor(venue, startMin, endMin).by === "code";
}

/**
 * An induction this booking still needs before the door gives its code: the booking is at a time the door is the way in, is not
 * staff-supervised, and somebody taking part has not been shown round. An induction is taken in person while the counter is
 * open, so it is told at booking (and on the booking's page), not refused (ADR 0058). False for a staffed time.
 */
export async function inductionStillNeeded(booking: Booking): Promise<boolean> {
  const court = await getCourt(booking.courtId);
  if (!court || !(await opensByDoor(court, Math.round(booking.startHour * 60), Math.round(booking.endHour * 60)))) return false;
  const row = (await getDb().prepare("SELECT user_id, staff_supervised FROM bookings WHERE id = ?").get(booking.id)) as
    | { user_id: number | null; staff_supervised: boolean }
    | undefined;
  if (!row || row.staff_supervised === true) return false;
  return !(await placesInducted(court.venueId, { id: booking.id, phone: booking.phone, userId: row.user_id }));
}

/** A sign-off, certification, induction or waiver taken back since this booking was made, and staff have not decided on it yet (ADR 0058). */
export async function openEligibilityFlag(bookingId: number): Promise<boolean> {
  return !!(await getDb()
    .prepare("SELECT 1 AS x FROM booking_safety_flags WHERE booking_id = ? AND kind = 'eligibility' AND resolved_at IS NULL LIMIT 1")
    .get(bookingId));
}

/**
 * The door code's checks of a booking once the counter is not there to make them (ADR 0058, ADR 0020): staff look first at a
 * booking flagged since it was booked; everybody taking part inducted, each by their own; never staff-supervised attendance;
 * every place on a members' session still covered; the activity's sign-off or certification in force for each; paid (the
 * door is the till); and inside the check-in window. The one set of rules for the door code (`accessCodeFor`) and a venue's
 * door device (lib/entry-devices.ts). Null: nothing stands in the way.
 */
export async function unstaffedDoorRefusal(booking: Booking, court: Court, venue: Venue): Promise<Extract<AccessResult, { ok: false }> | null> {
  const db = getDb();
  // A sign-off, certification, induction or waiver taken back since this was booked: staff look at it first (ADR 0058).
  if (await openEligibilityFlag(booking.id)) {
    const said = refuse("FX9_DOOR_FLAGGED");
    return { ok: false, reason: "flagged", message: said.error, code: "FX9_DOOR_FLAGGED" };
  }

  // Nobody is here to show a stranger where the emergency button is, so that
  // has to have happened already, in person, while somebody could check it:
  // to everybody taking part, each by their own induction (never a
  // guardian's, a sibling's or the number's when the booking is for somebody
  // else; lib/participants.ts).
  const bookedBy = ((await db.prepare("SELECT user_id FROM bookings WHERE id = ?").get(booking.id)) as { user_id: number | null } | undefined)?.user_id ?? null;
  if (!(await placesInducted(venue.id, { id: booking.id, phone: booking.phone, userId: bookedBy })))
    return {
      ok: false,
      reason: "no-induction",
      message:
        "Before using this outside staffed hours you need a one-off run-through at the desk. Drop in while the counter is open and it takes a few minutes.",
    };

  // Attendance a manager arranged under staff supervision is met by staff:
  // never a door code, whatever else the person holds (ADR 0020).
  const supervised = (await db.prepare("SELECT staff_supervised FROM bookings WHERE id = ?").get(booking.id)) as { staff_supervised: boolean } | undefined;
  if (supervised?.staff_supervised === true)
    return {
      ok: false,
      reason: "supervised",
      message: "Staff will meet you for this booking and let you in. There is no door code for it.",
    };

  // A place on a members' session whose person's membership was cancelled, voided or has ended for
  // this date since it was booked: nobody unattended decides that, so no door code (the owner's
  // decision of 27 October 2026). Staff at the desk may admit them, on the record.
  const lapses = await participationLapses(booking.id);
  if (lapses.length > 0) {
    const said = lapseRefusal("DOOR", lapses[0]);
    return { ok: false, reason: "membership", message: said.error, ...(said.code ? { code: said.code } : {}), ...(said.vars ? { vars: said.vars } : {}) };
  }

  // An activity whose rules ask for a sign-off or a certification opens no
  // door to a booking without one in force that day: a session booked for an
  // approval's in-person step (lib/approvals.ts), or one a manager booked
  // past the rules, waits for somebody to be there. A pending, refused,
  // lapsed or revoked approval is not one. The rules are the booked
  // activity's, on a resource that offers several, and an activity the venue
  // takes approval applications for needs its approval here whatever its
  // booking rules say (ADR 0020).
  const need = await signOffNeeded(court, venue.id, booking.sport);
  // Each taking part on their own sign-off: for somebody booked for, theirs, never the adult's or a sibling's.
  let signedOff = true;
  if (need)
    for (const place of await bookingPlaces(booking.id))
      signedOff =
        signedOff &&
        place.customer !== (place.participantId !== null) &&
        (await signOffHolds({
          venueId: venue.id,
          sport: booking.sport,
          until: booking.date,
          phone: booking.phone,
          userId: bookedBy,
          channel: "staff",
          need,
          participant: place.customer ? null : place.participantId,
        }));
  if (!signedOff)
    return {
      ok: false,
      reason: "approval-needed",
      message:
        need === "certification"
          ? "This activity needs a certification the venue has recorded for you before the door code is given. Ask at the counter while it is open."
          : "This activity needs a sign-off from the venue's staff before the door code is given. Ask at the counter while it is open.",
    };

  // Nobody is on site to take the money, so the door is the till.
  if (booking.paymentStatus !== "paid")
    return {
      ok: false,
      reason: "unpaid",
      message:
        "This booking is not paid yet. Nobody is on site to take payment, so the code appears once it is.",
    };

  const where = checkInWindow(booking, venue.timeZone);
  if (where === "too-early")
    return {
      ok: false,
      reason: "too-early",
      message: `Your code appears ${CHECK_IN_OPENS_MINUTES_BEFORE} minutes before your slot.`,
    };
  if (where === "over") return { ok: false, reason: "over", message: "This booking has already ended." };
  return null;
}

/**
 * Give the customer the code for their booking, and write down that we did.
 *
 * Every refusal here is a thing the customer can act on, so each carries its
 * own reason rather than a flat no. The window is the check-in window, because
 * they are the same event: on an unmanned court, opening the door *is*
 * arriving, so this also checks them in and the live headcount stays honest
 * without anybody at a desk to press a button.
 */
export async function accessCodeFor(code: string, phone: string): Promise<AccessResult | null> {
  const db = getDb();
  const booking = await findBooking(code, phone);
  if (!booking) return null;

  const court = await getCourt(booking.courtId);
  if (!court) return null;
  const access = await courtAccess(court.id);

  if (!court.unmanned || access.code === null)
    return {
      ok: false,
      reason: "not-unmanned",
      message: `Someone will let you in at ${court.name}. There is no door code for it.`,
    };
  if (booking.status === "cancelled")
    return { ok: false, reason: "cancelled", message: "This booking was cancelled." };

  const venue = await getVenue(court.venueId);
  if (!venue) return null;

  // A number the venue has refused, even after it booked and paid, is given no code (ADR 0058): the code is the only
  // control at a door nobody watches. The venue decides what becomes of the booking (needs-attention list).
  if (await numberRefusedAt(court.id, booking.phone)) {
    const said = refuse("FX9_DOOR_BLOCKED");
    return { ok: false, reason: "blocked", message: said.error, code: "FX9_DOOR_BLOCKED" };
  }

  // During staffed hours the counter does this, and a code handed out then is
  // a code in circulation for no reason. The booking's whole time decides,
  // not its start: one that runs on after the counter shuts gets the code
  // (so nobody is shut out, or in, at the end) unless the venue keeps
  // somebody on the desk until such bookings end.
  const door = doorFor(venue, Math.round(booking.startHour * 60), Math.round(booking.endHour * 60));
  if (door.by === "counter")
    return {
      ok: false,
      reason: "staffed-now",
      message: door.partly
        ? `Someone stays on the desk until your booking ends. Ask at the counter and they will let you in.`
        : `Someone is on the desk at that hour. Ask at the counter and they will let you in.`,
    };

  const refused = await unstaffedDoorRefusal(booking, court, venue);
  if (refused) return refused;

  const cancelledMeanwhile = await db.transaction(async () => {
    // Asked again in this transaction: a customer cancelling at the same moment either sees this reveal (and goes to staff,
    // `customerCancel`) or this sees the cancellation and gives no code, never neither (ADR 0069, DEC-45).
    const live = (await db.prepare("SELECT status FROM bookings WHERE id = ?").get(booking.id)) as { status: string } | undefined;
    if (!live || live.status === "cancelled") return true;
    await db.prepare("INSERT INTO access_reveals (booking_id) VALUES (?)").run(booking.id);
    // Opening the door is the arrival, so there is nothing else to press.
    // Recorded as the customer's own (a code on their phone proves nobody is at the door): counted in the headcount, not as
    // attendance until staff confirm it, and it clears no no-show (ADR 0058).
    if (!booking.checkedInAt) await db.prepare("INSERT INTO check_ins (booking_id, source) VALUES (?, 'door')").run(booking.id);
    return false;
  })();
  if (cancelledMeanwhile) return { ok: false, reason: "cancelled", message: "This booking was cancelled." };

  return {
    ok: true,
    accessCode: access.code,
    courtName: court.name,
    venueName: venue.name,
    until: formatHour(booking.endHour),
    emergencyPhone: venue.emergencyPhone,
    emergencyInfo: venue.emergencyInfo,
    // Counted after the check-in above, so it includes them.
    presentNow: await presentAtVenue(venue.id),
  };
}

/** Why a venue's door device refuses a booking (lib/entry-devices.ts), beside the door code's own reasons. */
export type DeviceBookingDenial = Extract<AccessResult, { ok: false }>["reason"] | "ask-desk" | "someone-else";

/**
 * Whether a venue's door device may let a booking's customer in now, by the rules the customer's own arrival already meets
 * (ADR 0090), never a second set: a cancelled booking and a number the venue refuses never; a booking for somebody other than
 * its customer (a child most often) only at the desk; then, where the door code would be the way in (an unmanned resource,
 * a booking the counter is not there for, `doorFor`), exactly the door code's checks (`unstaffedDoorRefusal`: induction,
 * sign-off, supervised, membership, paid, window); where the counter is, the QR link's (`ownArrivalRefusal`: window,
 * membership); and a resource that is not unmanned, at a time nobody is on the counter, is the desk's, as its door code is.
 * Already checked in is not refused: the door opens again for somebody coming back in.
 */
export async function deviceBookingRefusal(booking: Booking, court: Court, venue: Venue): Promise<{ reason: DeviceBookingDenial; refusal?: Refusal } | null> {
  if (booking.status === "cancelled") return { reason: "cancelled" };
  if (await numberRefusedAt(court.id, booking.phone)) return { reason: "blocked" };
  if ((await bookingPlaces(booking.id)).some((p) => !p.customer)) return { reason: "someone-else" };
  const door = doorFor(venue, Math.round(booking.startHour * 60), Math.round(booking.endHour * 60));
  if (door.by === "code") {
    if (!court.unmanned) return { reason: "ask-desk" };
    const refused = await unstaffedDoorRefusal(booking, court, venue);
    return refused ? { reason: refused.reason } : null;
  }
  const own = await ownArrivalRefusal(booking);
  if (!own) return null;
  const where = checkInWindow(booking, venue.timeZone);
  return { reason: where ?? "membership", refusal: own };
}

/**
 * A venue's door device let a booking's customer in: their arrival, recorded as the customer's own (`source = device`),
 * counted for the headcount and verified attendance only once staff confirm it (ADR 0058). Asked again in its transaction, so
 * a cancellation at the same moment is seen. False where it was cancelled meanwhile; true otherwise, already checked in too.
 */
export async function recordDeviceArrival(bookingId: number): Promise<boolean> {
  const db = getDb();
  return db.transaction(async () => {
    const live = (await db.prepare("SELECT status FROM bookings WHERE id = ?").get(bookingId)) as { status: string } | undefined;
    if (!live || live.status === "cancelled") return false;
    await db.prepare("INSERT INTO check_ins (booking_id, source) VALUES (?, 'device') ON CONFLICT (booking_id) DO NOTHING").run(bookingId);
    return true;
  })();
}

export interface AccessReveal {
  bookingCode: string;
  name: string;
  phone: string;
  courtName: string;
  revealedAt: string;
}

/** Who has been given a code at this venue, most recent first. */
export async function listAccessReveals(venueId: number, limit = 50): Promise<AccessReveal[]> {
  const rows = await getDb()
    .prepare(`
      SELECT b.code, b.name, b.phone, c.name AS court_name, r.revealed_at
      FROM access_reveals r
      JOIN bookings b ON b.id = r.booking_id
      JOIN courts c ON c.id = b.court_id
      WHERE c.venue_id = ?
      ORDER BY r.revealed_at DESC, r.id DESC
      LIMIT ?
    `)
    .all(venueId, limit) as {
    code: string;
    name: string;
    phone: string;
    court_name: string;
    revealed_at: string;
  }[];
  return rows.map((r) => ({
    bookingCode: r.code,
    name: r.name,
    phone: r.phone,
    courtName: r.court_name,
    revealedAt: r.revealed_at,
  }));
}

// ---------------------------------------------------------------------------
// Equipment hire
//
// Some resources leave the building. A kayak goes on the water, a racquet goes
// home in a bag. Against that the desk holds a deposit — cash or a card
// imprint, not account credit — and hands it back when the kit returns. What
// the system owes that process is a record of what is out, what is being held
// against it, and what came back in what state; the money itself never moves
// through the wallet, so nothing here writes a ledger entry.
// ---------------------------------------------------------------------------

interface HireRow {
  id: number;
  booking_id: number;
  deposit: number;
  deposit_via: CounterMethod | null;
  deposit_via_stated: CounterMethod | null;
  deposit_via_stated_by_name: string | null;
  deposit_via_stated_at: string | Date | null;
  taken_at: string;
  returned_at: string | null;
  withheld: number | null;
  condition: HireCondition | null;
  note: string | null;
  code: string;
  court_id: number;
  court_name: string;
  venue_id: number;
  name: string;
  phone: string;
  participant_name: string | null;
  booking_date: string;
  booking_end_min: number;
  booking_players: number | null;
  court_deposit: number;
  court_capacity: number;
  court_flat_rate: boolean | number | null;
  v_time_zone: string | null;
  v_lat: number | null;
  v_lng: number | null;
}

const HIRE_SELECT = `
  SELECT h.*, b.code, b.court_id, b.name, b.phone, b.participant_name, c.name AS court_name, c.venue_id,
         b.date AS booking_date, b.end_min AS booking_end_min, b.players AS booking_players,
         c.deposit AS court_deposit, c.capacity AS court_capacity, c.flat_rate AS court_flat_rate,
         v.time_zone AS v_time_zone, v.lat AS v_lat, v.lng AS v_lng
  FROM hire_records h
  JOIN bookings b ON b.id = h.booking_id
  JOIN courts c ON c.id = b.court_id
  JOIN venues v ON v.id = c.venue_id
`;

function toHire(r: HireRow): HireRecord {
  return {
    id: r.id,
    bookingId: r.booking_id,
    bookingCode: r.code,
    courtId: r.court_id,
    courtName: r.court_name,
    venueId: r.venue_id,
    name: r.name,
    phone: r.phone,
    // Who has the kit, where the booking is for somebody else; the customer holds the deposit.
    participantName: r.participant_name ?? null,
    deposit: r.deposit,
    depositVia: r.deposit_via ?? null,
    depositViaStated: r.deposit_via_stated
      ? { via: r.deposit_via_stated, by: r.deposit_via_stated_by_name ?? null, at: new Date(r.deposit_via_stated_at ?? 0).toISOString() }
      : null,
    takenAt: r.taken_at,
    returnedAt: r.returned_at,
    withheld: r.withheld,
    condition: r.condition,
    note: r.note,
    items: itemsHired({ deposit: Number(r.court_deposit), capacity: Number(r.court_capacity), flatRate: r.court_flat_rate === true || r.court_flat_rate === 1 }, r.booking_players ?? 1),
    // Due back when the booking ends, on the venue's clock (a booking past midnight ends the next day).
    dueAt: slotStartsAt(r.booking_date, Number(r.booking_end_min) / 60, venueZoneOf({ time_zone: r.v_time_zone, lat: r.v_lat, lng: r.v_lng })).toISOString(),
  };
}

/** The hire against a booking, open or settled. */
export async function hireFor(bookingId: number): Promise<HireRecord | null> {
  const row = await getDb()
    .prepare(`${HIRE_SELECT} WHERE h.booking_id = ?`)
    .get(bookingId) as HireRow | undefined;
  return row ? toHire(row) : null;
}

/** True while kit against this booking is physically out. */
export async function hasOpenHire(bookingId: number): Promise<boolean> {
  const row = await getDb()
    .prepare("SELECT 1 AS n FROM hire_records WHERE booking_id = ? AND returned_at IS NULL")
    .get(bookingId) as { n: number } | undefined;
  return row !== undefined;
}

async function openHireCountForCourt(courtId: number): Promise<number> {
  const row = await getDb()
    .prepare(`
      SELECT COUNT(*) AS n FROM hire_records h
      JOIN bookings b ON b.id = h.booking_id
      WHERE b.court_id = ? AND h.returned_at IS NULL
    `)
    .get(courtId) as { n: number };
  return row.n;
}

/**
 * Everything still out, from any day, the longest overdue first — the desk's chase list (*Kit still out* on the day's bookings): at a
 * venue, at several (a member of staff's), or everywhere (null).
 */
export async function listOpenHires(venueId: number | number[] | null): Promise<HireRecord[]> {
  const venues = venueId === null ? [] : Array.isArray(venueId) ? venueId : [venueId];
  if (venueId !== null && venues.length === 0) return [];
  const where = venueId === null ? "" : ` AND c.venue_id IN (${venues.map(() => "?").join(",")})`;
  const rows = await getDb()
    .prepare(`${HIRE_SELECT} WHERE h.returned_at IS NULL${where} ORDER BY b.date, b.end_min, h.taken_at, h.id`)
    .all(...venues) as HireRow[];
  return rows.map(toHire).sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
}

export type HireResult =
  | { ok: true; hire: HireRecord; booking: Booking }
  | Refusal;

/**
 * Hand the kit over and record the deposit held against it, and how it was held (`via`: cash, QR, transfer or card), so the
 * cash-up can list it under the right till and what is kept or given back later follows the same one. Said for any deposit
 * above nothing; there is no default.
 *
 * The deposit defaults to the court's own figure for each item hired (`hireDeposit`: two kayaks on one booking, twice it; a
 * resource hired whole, once); staff may override it, including down to nothing, because a waiver still needs the rest of the
 * record — the kayak is out either way. One hire record per booking, however many items. Handing over also checks the customer
 * in, so the desk does one thing instead of two, and the check-in window
 * applies unchanged: kit does not leave before the slot it belongs to.
 */
export async function takeHire(code: string, deposit?: number, via?: CounterMethod): Promise<HireResult> {
  const db = getDb();
  const booking = await bookingByCode(code);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  // Handing the kit over checks the customer in: a refused number is admitted by nobody (ADR 0064).
  const blockedHire = await deskBlockedRefusal(booking);
  if (blockedHire) return blockedHire;

  const court = await getCourt(booking.courtId);
  if (!court) return refuse("COURT_NOT_FOUND");
  if (court.deposit <= 0)
    return { ok: false, error: `${court.name} is not hired out. Set a deposit on it first.` };

  const existing = await hireFor(booking.id);
  if (existing)
    return {
      ok: false,
      error: existing.returnedAt
        ? "This booking's kit has already been taken back."
        : "A deposit is already held on this booking.",
    };

  // The most is the most a resource's deposit can be, for each item hired.
  const items = itemsHired(court, booking.players);
  const held = deposit ?? hireDeposit(court, booking.players);
  if (!isAmount(held))
    return { ok: false, error: `A deposit must be ${money(0)} or more, to the ${region().currency.minor}.` };
  if (held > MAX_DEPOSIT * items)
    return { ok: false, error: `A deposit cannot be more than ${money(MAX_DEPOSIT * items)}.` };
  if (held > 0 && !COUNTER_METHODS.includes(via as CounterMethod))
    return { ok: false, error: "Say how the deposit is held: cash, QR, transfer or card." };

  if (!booking.checkedInAt) {
    const windowError = checkInWindowError(booking, await courtZone(booking.courtId));
    if (windowError) return { ok: false, error: windowError };
  }
  if (booking.checkedOutAt)
    return { ok: false, error: "This booking has already checked out." };

  await db.transaction(async () => {
    if (!booking.checkedInAt) {
      await db.prepare("INSERT INTO check_ins (booking_id) VALUES (?)").run(booking.id);
      if (booking.noShow) await db.prepare("UPDATE bookings SET no_show = 0 WHERE id = ?").run(booking.id);
    } else await confirmSelfCheckIn(booking, { adminId: null, name: "Front desk" }); // handing kit over is seeing them
    const by = actingStaff();
    await db
      .prepare("INSERT INTO hire_records (booking_id, deposit, deposit_via, taken_by_admin_id, taken_by_name) VALUES (?, ?, ?, ?, ?)")
      .run(booking.id, held, held > 0 ? (via as CounterMethod) : null, by?.id ?? null, by?.name ?? null);
  })();

  return { ok: true, hire: (await hireFor(booking.id))!, booking: (await bookingByCode(booking.code))! };
}

/**
 * Take the kit back in, settling the deposit.
 *
 * `withheld` is what the venue keeps out of the hold — never more than it took,
 * so a damaged hull cannot turn into a bill through this screen. Anything kept
 * back, and any condition short of fine, needs a note: the customer is about to
 * be told why they are not getting all of their money, and "damaged" alone is
 * not a reason anyone can stand behind later.
 */
export async function returnHire(
  code: string,
  input: {
    condition: HireCondition;
    /** What is kept back, and why, reason by reason (lib/deposit-deductions.ts). */
    deductions?: { reason: unknown; amount: unknown }[];
    /** The older way: one amount, its reason taken from the condition (damaged, lost; otherwise "other"). */
    withheld?: number;
    note?: string;
    /**
     * How the deposit was held, for a deposit whose method was not recorded when the kit went out: what is kept is in the
     * takings under it. Never assumed: where the deposit's method is recorded it is that, and said otherwise is refused.
     */
    via?: CounterMethod;
  }
): Promise<HireResult> {
  const db = getDb();
  const booking = await bookingByCode(code);
  if (!booking) return refuse("BOOKING_NOT_FOUND");

  const hire = await hireFor(booking.id);
  if (!hire) return { ok: false, error: "No deposit is held on this booking." };
  if (hire.returnedAt) return { ok: false, error: "This kit has already been taken back." };

  if (!HIRE_CONDITIONS.includes(input.condition))
    return { ok: false, error: "Unknown condition." };

  const { isDeductionReason } = await import("./deposit-deductions");
  const fromCondition = input.condition === "damaged" ? "damage" : input.condition === "lost" ? "loss" : "other";
  const asked = input.deductions ?? (input.withheld ? [{ reason: fromCondition, amount: input.withheld }] : []);
  if (!Array.isArray(asked)) return { ok: false, error: "Deductions are a list of reasons and amounts." };
  const deductions: { reason: import("./deposit-deductions").DeductionReason; amount: number }[] = [];
  for (const d of asked) {
    if (!isDeductionReason(d?.reason)) return { ok: false, error: "Say why each amount is kept back." };
    if (typeof d.amount !== "number" || !isAmount(d.amount) || d.amount <= 0)
      return { ok: false, error: `An amount kept back must be more than ${money(0)}, to the ${region().currency.minor}.` };
    if (deductions.some((x) => x.reason === d.reason)) return { ok: false, error: "Each reason once: add its amounts together." };
    deductions.push({ reason: d.reason, amount: d.amount });
  }
  const withheld = roundMoney(deductions.reduce((sum, d) => sum + d.amount, 0));
  if (withheld > hire.deposit)
    return {
      ok: false,
      error: `Only ${money(hire.deposit)} is held on this booking, so ${money(withheld)} cannot be kept back.`,
    };

  const note = (input.note ?? "").trim();
  if (note.length > MAX_HIRE_NOTE)
    return { ok: false, error: `A note cannot be longer than ${MAX_HIRE_NOTE} characters.` };
  if ((input.condition !== "ok" || withheld > 0) && note === "")
    return { ok: false, error: "Say what happened — a note is required when the kit is not returned fine." };

  if (input.via !== undefined && !COUNTER_METHODS.includes(input.via)) return { ok: false, error: "Say how the deposit was held: cash, QR, transfer or card." };
  // The method recorded at handover is the one; a deposit taken before it was recorded needs it said for anything kept (never cash by default).
  // A method recorded at handover, or one staff stated since for a deposit taken before it was recorded (`stateDepositMethod`), is the one.
  const known = hire.depositVia ?? hire.depositViaStated?.via ?? null;
  if (known && input.via && input.via !== known)
    return { ok: false, error: `This deposit was held by ${known}, so what is kept back is too. Leave the method out, or say ${known}.` };
  const via: CounterMethod | null = known ?? input.via ?? null;
  if (withheld > 0 && via === null) return { ok: false, error: "Say how the deposit was held (cash, QR, transfer or card): the part kept goes in the takings under it." };
  const court = await getCourt(booking.courtId);

  const returned = await db.transaction(async () => {
    // Only the return that gets there first: two at once keep the deposit once.
    const done = await db.prepare(`
      UPDATE hire_records
      SET returned_at = datetime('now'), withheld = ?, condition = ?, note = ?, returned_via = ?, returned_by_admin_id = ?, returned_by_name = ?
      WHERE booking_id = ? AND returned_at IS NULL
      RETURNING id
    `).get(withheld, input.condition, note === "" ? null : note, hire.deposit > 0 ? via : null, actingStaff()?.id ?? null, actingStaff()?.name ?? null, booking.id) as { id: number } | undefined;
    if (!done) return false;
    // What is kept is income: rung up and receipted with the return (M13),
    // reason by reason, each with the tax its nature carries at this venue.
    const { sellKeptDeposit } = await import("./counter-sales");
    const { DEDUCTION_INFO } = await import("./deposit-deductions");
    for (const d of deductions)
      await sellKeptDeposit({
        venueId: court?.venueId ?? 0,
        hireRecordId: done.id,
        reason: d.reason,
        description: `${DEDUCTION_INFO[d.reason].label}: ${court?.name ?? "hired kit"} (${booking.code}). ${note}`,
        phrase: said("srv.line.kept", { reason: said(`srv.deduction.${d.reason}`), item: court?.name ?? said("srv.line.hiredKit"), code: booking.code, note }),
        amount: d.amount,
        via: via!,
        customerName: booking.name,
        customerPhone: booking.phone,
      });
    // The kit is back, so whoever brought it has left the desk.
    await db.prepare(
      "UPDATE check_ins SET checked_out_at = datetime('now') WHERE booking_id = ? AND checked_out_at IS NULL"
    ).run(booking.id);
    return true;
  })();
  if (!returned) return { ok: false, error: "This kit has already been taken back." };

  return { ok: true, hire: (await hireFor(booking.id))!, booking: (await bookingByCode(booking.code))! };
}

/**
 * Say how a hire deposit was held, once, for one taken before the method was recorded (migration 0308; ADR 0068): `deposit_via` stays null, the
 * marker that it was not recorded, and the statement is written beside it with who said it and when. From then on the deposit is counted under that
 * method (the cash-up's lines, what is held, what is kept back and given back). Not for a deposit whose method is recorded, nor one said when the kit
 * came back; saying the same again is not an error and changes nothing, saying something else is refused.
 */
export async function stateDepositMethod(code: string, via: unknown): Promise<HireResult & { changed?: boolean }> {
  if (!COUNTER_METHODS.includes(via as CounterMethod)) return { ok: false, error: "Say how the deposit was held: cash, QR, transfer or card." };
  const method = via as CounterMethod;
  const booking = await bookingByCode(code);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  const by = actingStaff();
  const claimed = await getDb().transaction(async () => {
    const db = getDb();
    const row = (await db
      .prepare("SELECT id, deposit, deposit_via, deposit_via_stated, returned_via FROM hire_records WHERE booking_id = ? FOR UPDATE")
      .get(booking.id)) as { id: number; deposit: number; deposit_via: CounterMethod | null; deposit_via_stated: CounterMethod | null; returned_via: CounterMethod | null } | undefined;
    if (!row || !(Number(row.deposit) > 0)) return { error: "No deposit is held on this booking." };
    if (row.deposit_via) return { error: `This deposit's method was recorded when it was taken (${row.deposit_via}).` };
    if (row.deposit_via_stated) return row.deposit_via_stated === method ? { changed: false } : { error: `This deposit was already stated as held by ${row.deposit_via_stated}.` };
    if (row.returned_via) return { error: `This deposit's method was said when the kit came back (${row.returned_via}).` };
    await db
      .prepare(
        `UPDATE hire_records SET deposit_via_stated = ?, deposit_via_stated_by_admin_id = ?, deposit_via_stated_by_name = ?, deposit_via_stated_at = now()
          WHERE id = ? AND deposit_via IS NULL AND deposit_via_stated IS NULL`
      )
      .run(method, by?.id ?? null, by?.name ?? null, row.id);
    return { changed: true };
  })();
  if ("error" in claimed) return { ok: false, error: claimed.error as string };
  return { ok: true, hire: (await hireFor(booking.id))!, booking: (await bookingByCode(booking.code))!, changed: claimed.changed };
}

/**
 * Who is inside each resource right now, from door check-ins.
 *
 * Someone counts as present when they have checked in, have not checked out,
 * and their booking has not ended yet — most people leave without telling the
 * desk, so the booking's end time is the backstop. People let in with no
 * booking count the same way, their longest stay the backstop (lib/entries.ts).
 */
export async function getLiveOccupancy(venueId: number): Promise<LiveOccupancy[]> {
  const db = getDb();
  const { zone } = await venueHours(venueId);
  const courts = (
    await db.prepare("SELECT * FROM courts WHERE venue_id = ? AND retired_at IS NULL ORDER BY id").all(venueId) as CourtRow[]
  ).map(toCourt);
  if (courts.length === 0) return [];

  const rows = await db
    .prepare(`
      SELECT b.court_id, b.ends_at FROM check_ins ci
      JOIN bookings b ON b.id = ci.booking_id
      JOIN courts c ON c.id = b.court_id
      WHERE c.venue_id = ? AND ci.checked_out_at IS NULL
        AND b.status = 'confirmed' AND b.date = ?
    `)
    .all(venueId, todayISO(zone)) as { court_id: number; ends_at: Date }[];

  const now = Date.now();
  const present = new Map<number, number>();
  for (const row of rows) {
    if (new Date(row.ends_at).getTime() <= now) continue;
    present.set(row.court_id, (present.get(row.court_id) ?? 0) + 1);
  }
  // People in with no booking (lib/entries.ts): each open entry, until checked out or its longest stay passes.
  const at = new Date(now).toISOString();
  const entered = (await db
    .prepare(
      `SELECT court_id, COUNT(*)::int AS n FROM entries
        WHERE venue_id = ? AND checked_out_at IS NULL AND admitted_at <= ?::timestamptz AND stay_until > ?::timestamptz GROUP BY court_id`
    )
    .all(venueId, at, at)) as { court_id: number; n: number }[];
  for (const e of entered) present.set(e.court_id, (present.get(e.court_id) ?? 0) + Number(e.n));

  return courts.map((court) => {
    const count = present.get(court.id) ?? 0;
    return {
      courtId: court.id,
      courtName: court.name,
      sport: court.sport,
      capacity: court.capacity,
      present: count,
      level: busyness(count, court.capacity),
    };
  });
}

export type NoShowResult = { ok: true; booking: Booking } | Refusal;

/** Flag a passed booking whose customer never turned up (staff only). */
export async function setNoShow(code: string, noShow: boolean): Promise<NoShowResult> {
  return withTransaction(async () => {
    const db = getDb();
    const row = await db
      .prepare("SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE UPPER(b.code) = UPPER(?)")
      .get(code.trim()) as BookingRow | undefined;
    if (!row) return refuse("BOOKING_NOT_FOUND");
    const booking = toBooking(row);

    if (booking.status === "cancelled")
      return refuse("BOOKING_WAS_CANCELLED");
    if (noShow && !isPastSlot(booking.date, booking.startHour, await courtZone(booking.courtId)))
      return { ok: false, error: "This booking has not started yet." };
    // Staff saw them arrive: not a no-show. A customer's own tap, not yet confirmed by staff, is not that (ADR 0058).
    if (noShow && booking.checkedInAt && (await attendanceVerified(booking.id)))
      return { ok: false, error: "This customer checked in, so they were not a no-show." };
    if (booking.noShow === noShow)
      return { ok: false, error: `Already marked ${noShow ? "a no-show" : "attended"}.` };

    await db.prepare("UPDATE bookings SET no_show = ? WHERE id = ?").run(noShow ? 1 : 0, booking.id);
    return { ok: true, booking: { ...booking, noShow } };
  });
}

/** One person taking a place on a booking, and whether staff saw them arrive (lib/participant-bookings.ts; migration 0147). */
export interface PlaceAttendance {
  placeId: number;
  /** The participant, by id (null for the customer, or once erased). */
  participantId: number | null;
  /** The booking's own customer, taking a place alongside others. */
  customer: boolean;
  name: string | null;
  arrivedAt: string | null;
  noShow: boolean;
  /** Staff who recorded it, by name as it was. */
  recordedBy: string | null;
}

/**
 * Who of the people a booking names arrived, did not, or is not yet known;
 * nothing for a booking taken by its customer alone (its check-in is theirs).
 */
export async function placeAttendance(bookingId: number): Promise<PlaceAttendance[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT bp.id, bp.takes_part_as, bp.participant_id, bp.name, pa.arrived_at, pa.no_show, pa.recorded_by_name
         FROM booking_participants bp LEFT JOIN place_attendance pa ON pa.place_id = bp.id
        WHERE bp.booking_id = ? ORDER BY bp.id`
    )
    .all(bookingId)) as {
    id: number;
    takes_part_as: "customer" | "participant";
    participant_id: number | null;
    name: string | null;
    arrived_at: unknown;
    no_show: boolean | null;
    recorded_by_name: string | null;
  }[];
  if (!rows.some((r) => r.takes_part_as === "participant")) return [];
  return rows.map((r) => ({
    placeId: r.id,
    participantId: r.participant_id,
    customer: r.takes_part_as === "customer",
    name: r.name,
    arrivedAt: r.arrived_at === null || r.arrived_at === undefined ? null : r.arrived_at instanceof Date ? r.arrived_at.toISOString() : String(r.arrived_at),
    noShow: r.no_show === true,
    recordedBy: r.recorded_by_name,
  }));
}

export type PlaceMarkResult =
  | { ok: true; booking: Booking; places: PlaceAttendance[] }
  | Refusal
  | { ok: false; error: string; code: "MV6_DESK_WARNING"; warnings: MemberCover[] };

/**
 * Staff record that one person a booking names arrived, did not, or clear
 * what was recorded (`clear`). An arrival checks the booking in (it counts
 * as checked in once anybody on it arrived), within the check-in window; a
 * no-show only once it has started, and never for somebody seen to arrive.
 * The booking is a no-show (the strike its customer may carry) only when
 * everybody it names was one and nobody checked it in. Who recorded it is
 * kept. Somebody arriving whose membership no longer covers a members'
 * session is a warning for staff to decide on (`MV6_DESK_WARNING`), as at
 * the booking's check-in; with `admit` they are marked arrived and the
 * decision kept.
 */
export async function markPlace(
  code: string,
  placeId: number,
  mark: "arrived" | "no_show" | "clear",
  admin: { id: number | null; name: string },
  opts: { admit?: MembershipAdmit } = {}
): Promise<PlaceMarkResult> {
  return withTransaction(async () => {
    const db = getDb();
    const found = await bookingByCode(code);
    if (!found) return refuse("BOOKING_NOT_FOUND");
    // One change at a time to a booking's attendance.
    await db.prepare("SELECT id FROM bookings WHERE id = ? FOR UPDATE").get(found.id);
    const booking = (await bookingByCode(code))!;
    if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
    // Marking somebody arrived checks the booking in: a refused number is admitted by nobody (ADR 0064).
    if (mark === "arrived") {
      const blocked = await deskBlockedRefusal(booking);
      if (blocked) return blocked;
    }
    const place = (await db
      .prepare("SELECT id FROM booking_participants WHERE id = ? AND booking_id = ?")
      .get(placeId, booking.id)) as { id: number } | undefined;
    if (!place || (await placeAttendance(booking.id)).length === 0) return { ok: false, error: "No such person on this booking." };
    const before = (await db.prepare("SELECT check_in_id FROM place_attendance WHERE place_id = ?").get(place.id)) as { check_in_id: number | null } | undefined;
    const zone = await courtZone(booking.courtId);

    if (mark === "arrived") {
      if (!booking.checkedInAt) {
        const windowError = checkInWindowError(booking, zone);
        if (windowError) return { ok: false, error: windowError };
      }
      // Their membership, revalidated for the session's date (lib/entitlements.ts): staff warned, and decide.
      const lapsed = (await participationLapses(booking.id)).filter((w) => w.placeId === place.id);
      if (lapsed.length > 0 && !opts.admit) return { ok: false, error: deskWarning(lapsed), code: "MV6_DESK_WARNING" as const, warnings: lapsed };
      if (lapsed.length > 0 && opts.admit) await recordAdmission(booking.id, lapsed, opts.admit);
      if (!booking.checkedInAt) await db.prepare("INSERT INTO check_ins (booking_id) VALUES (?)").run(booking.id);
      else await confirmSelfCheckIn(booking, { adminId: admin.id, name: admin.name }); // staff saw them arrive
      const checkIn = (await db.prepare("SELECT id FROM check_ins WHERE booking_id = ?").get(booking.id)) as { id: number };
      await db
        .prepare(
          `INSERT INTO place_attendance (place_id, booking_id, check_in_id, arrived_at, no_show, recorded_by_admin_id, recorded_by_name)
           VALUES (?, ?, ?, now(), false, ?, ?)
           ON CONFLICT (place_id) DO UPDATE SET check_in_id = EXCLUDED.check_in_id, arrived_at = EXCLUDED.arrived_at, no_show = false,
             recorded_by_admin_id = EXCLUDED.recorded_by_admin_id, recorded_by_name = EXCLUDED.recorded_by_name, recorded_at = now()`
        )
        .run(place.id, booking.id, checkIn.id, admin.id, admin.name);
      // Arriving contradicts a no-show, so clear any stale flag.
      if (booking.noShow) await db.prepare("UPDATE bookings SET no_show = 0 WHERE id = ?").run(booking.id);
    } else if (mark === "no_show") {
      if (!isPastSlot(booking.date, booking.startHour, zone)) return { ok: false, error: "This booking has not started yet." };
      if (before?.check_in_id) return { ok: false, error: "They checked in, so they were not a no-show." };
      await db
        .prepare(
          `INSERT INTO place_attendance (place_id, booking_id, check_in_id, arrived_at, no_show, recorded_by_admin_id, recorded_by_name)
           VALUES (?, ?, NULL, NULL, true, ?, ?)
           ON CONFLICT (place_id) DO UPDATE SET check_in_id = NULL, arrived_at = NULL, no_show = true,
             recorded_by_admin_id = EXCLUDED.recorded_by_admin_id, recorded_by_name = EXCLUDED.recorded_by_name, recorded_at = now()`
        )
        .run(place.id, booking.id, admin.id, admin.name);
    } else {
      await db.prepare("DELETE FROM place_attendance WHERE place_id = ?").run(place.id);
    }

    // The booking's own no-show: everybody it names was one, and nobody checked it in.
    const places = await placeAttendance(booking.id);
    const allAway = places.every((p) => p.noShow) && !(booking.checkedInAt && (await attendanceVerified(booking.id)));
    if (allAway !== booking.noShow && (allAway || mark !== "arrived"))
      await db.prepare("UPDATE bookings SET no_show = ? WHERE id = ?").run(allAway ? 1 : 0, booking.id);
    return { ok: true as const, booking: (await bookingByCode(code))!, places };
  });
}

/** How many times this phone number has been flagged a no-show. */
export async function countNoShows(phone: string): Promise<number> {
  const row = await getDb()
    .prepare("SELECT COUNT(*) AS n FROM bookings WHERE phone = ? AND no_show = 1")
    .get(phone.trim()) as { n: number };
  return row.n;
}

export type CourtEditResult = { ok: true; court: Court } | Refusal;

export async function createCourt(input: {
  venueId: number;
  name: string;
  sport: Sport;
  offPeakRate: number;
  peakRate: number;
  capacity?: number;
  deposit?: number;
}): Promise<CourtEditResult> {
  const db = getDb();
  if (!await getVenue(input.venueId)) return refuse("VENUE_NOT_FOUND");
  // An activity in the catalogue the venue may offer: the platform's, or its own business's.
  if (!(await venueMayOffer(input.venueId, input.sport))) return refuse("UNKNOWN_SPORT");
  const info = await db
    .prepare(
      "INSERT INTO courts (venue_id, name, sport, off_peak_rate, peak_rate, capacity, deposit) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
    .run(
      input.venueId,
      input.name.trim(),
      input.sport,
      input.offPeakRate,
      input.peakRate,
      input.capacity ?? 1,
      input.deposit ?? 0
    );
  // A court taking one booking at a time is given a space of its own by the database (lib/claims.ts).
  return { ok: true, court: (await getCourt(info.lastInsertRowid as number))! };
}

export async function updateCourt(
  courtId: number,
  changes: {
    name?: string;
    offPeakRate?: number;
    peakRate?: number;
    /** null clears it, so members pay the public rate on this court again. */
    memberOffPeakRate?: number | null;
    memberPeakRate?: number | null;
    capacity?: number;
    deposit?: number;
    unmanned?: boolean;
    /** null clears the stored code, which also switches unmanned off. */
    accessCode?: string | null;
    /** Priced per player, and the most one booking takes (null for DEFAULT_MAX_PLAYERS). */
    perPlayer?: boolean;
    maxPlayers?: number | null;
    /** With places: one price for the whole booking rather than per place. */
    flatRate?: boolean;
    /** Run as classes only: customers book its classes, not the room. */
    classesOnly?: boolean;
    /** Lower prices for larger bookings (lib/pricing.ts); null for none. */
    quantityPrices?: unknown;
  }
): Promise<CourtEditResult> {
  const db = getDb();
  // Rates set from a date that has come are the current ones before these change (ADR 0027).
  await (await import("./dated-changes")).applyDueCourtChanges({ courtId });
  const court = await getCourt(courtId);
  if (!court) return refuse("COURT_NOT_FOUND");

  // A linked court is sold whole: places would not hold the floor (lib/court-links.ts).
  if (changes.capacity !== undefined && changes.capacity > 1 && (await db.prepare("SELECT 1 FROM court_links WHERE whole_id = ? OR part_id = ?").get(courtId, courtId)))
    return { ok: false, error: "This court shares its floor with others, so it is booked whole. Unlink it first." };

  // What holds the court from now on, to check a change of capacity against.
  const upcoming = changes.capacity !== undefined && changes.capacity !== court.capacity
    ? ((await db
        .prepare(
          `SELECT lower(occupied) AS lo, upper(occupied) AS hi, COALESCE(places, 1) AS places FROM claims
            WHERE court_id = ? AND active AND (upper(occupied) IS NULL OR upper(occupied) > now())`
        )
        .all(courtId)) as { lo: Date; hi: Date | null; places: number }[])
    : [];
  // One booking at a time and places are held differently (lib/claims.ts): a
  // court changes between them only with nothing to come on it.
  if (changes.capacity !== undefined && (changes.capacity === 1) !== (court.capacity === 1) && upcoming.length > 0)
    return { ok: false, error: "This court has bookings or blocks to come. Change between one booking at a time and places once they are over." };
  // Shrinking capacity below what is already booked would strand those
  // bookings, so refuse rather than silently overbook.
  if (changes.capacity !== undefined && changes.capacity < court.capacity && court.capacity > 1) {
    const edges = upcoming
      .flatMap((c) => [[new Date(c.lo).getTime(), Number(c.places)], [c.hi === null ? Infinity : new Date(c.hi).getTime(), -Number(c.places)]] as [number, number][])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let load = 0;
    let peak = 0;
    for (const [, d] of edges) peak = Math.max(peak, (load += d));
    if (peak > changes.capacity)
      return {
        ok: false,
        error: `Capacity cannot go below ${peak} — that many places are already booked at an upcoming time.`,
      };
  }

  const memberOffPeak =
    changes.memberOffPeakRate !== undefined ? changes.memberOffPeakRate : court.memberOffPeakRate;
  const memberPeak =
    changes.memberPeakRate !== undefined ? changes.memberPeakRate : court.memberPeakRate;
  const offPeak = changes.offPeakRate ?? court.offPeakRate;
  const peak = changes.peakRate ?? court.peakRate;

  // A member rate above the public one is not a member rate.
  if (memberOffPeak !== null && memberOffPeak > offPeak)
    return { ok: false, error: "The off-peak member rate is higher than the public one." };
  if (memberPeak !== null && memberPeak > peak)
    return { ok: false, error: "The peak member rate is higher than the public one." };
  if ((memberOffPeak !== null && memberOffPeak < 0) || (memberPeak !== null && memberPeak < 0))
    return { ok: false, error: "A member rate cannot be negative." };

  const deposit = changes.deposit ?? court.deposit;
  if (deposit < 0) return { ok: false, error: "A deposit cannot be negative." };
  if (deposit > MAX_DEPOSIT)
    return { ok: false, error: `A deposit cannot be more than ${money(MAX_DEPOSIT)}.` };
  // Dropping the deposit to nothing while kit is out would leave those holds
  // unsettleable, so let them come back first.
  if (deposit === 0 && court.deposit > 0 && await openHireCountForCourt(courtId) > 0)
    return { ok: false, error: "Some kit is still out on hire. Take it back in first." };

  const stored = await courtAccess(courtId);
  const codeGiven = changes.accessCode !== undefined;
  const newCode =
    changes.accessCode === undefined
      ? stored.code
      : changes.accessCode === null || changes.accessCode.trim() === ""
        ? null
        : changes.accessCode.trim();
  let unmanned = changes.unmanned ?? court.unmanned;
  // Clearing the code takes the door with it: an unmanned resource with
  // nothing to hand out is one nobody can get into. Asking for both in the
  // same call is a contradiction, and is refused below rather than resolved.
  if (newCode === null && changes.accessCode !== undefined && changes.unmanned === undefined)
    unmanned = false;

  if (newCode !== null) {
    if (newCode.length < MIN_ACCESS_CODE || newCode.length > MAX_ACCESS_CODE)
      return {
        ok: false,
        error: `A door code must be ${MIN_ACCESS_CODE}–${MAX_ACCESS_CODE} characters.`,
      };
    if (!/^[A-Za-z0-9#*-]+$/.test(newCode))
      return { ok: false, error: "A door code can only use letters, digits, #, * and -." };
  }
  if (unmanned && newCode === null)
    return { ok: false, error: "An unmanned resource needs a door code. Set one first." };
  // Drowning is silent and fast. This is the one refusal a venue cannot talk
  // its way past, however good the rest of its arrangements are.
  const watched = court.activities.find((a) => activity(a.sport).supervised);
  if (unmanned && watched)
    return {
      ok: false,
      error: `${activityName(watched.sport)} cannot be left unmanned — someone has to be watching the water.`,
    };
  // A deposit is a person looking at a hull. There is nobody to hand the
  // kayak to, nobody to look it over, and nobody to hold the money.
  if (unmanned && deposit > 0)
    return {
      ok: false,
      error: "Something hired out against a deposit needs someone at the counter, so it cannot be unmanned.",
    };

  const perPlayer = changes.perPlayer ?? court.perPlayer ?? false;
  const capacity = changes.capacity ?? court.capacity;
  // A facility with places may take one a booking (a gym session each); a court priced per player at least two.
  const fewest = capacity > 1 ? 1 : 2;
  // As many as the venue likes, up to every place it has; a court priced per player up to MAX_PLAYERS.
  const most = mostPerBookingAllowed(capacity);
  let maxPlayers = changes.maxPlayers !== undefined ? changes.maxPlayers : court.maxPlayers ?? null;
  // Places changed under a limit set before: the limit follows them down, as
  // it already did for every booking (`placesPerBooking`), rather than refuse.
  if (changes.maxPlayers === undefined && maxPlayers !== null && (maxPlayers > most || maxPlayers < fewest))
    maxPlayers = maxPlayers > most ? most : null;
  if (maxPlayers !== null && (!Number.isInteger(maxPlayers) || maxPlayers < fewest || maxPlayers > most))
    return { ok: false, error: `Up to ${fewest} to ${most} in one booking.` };
  // A shared facility already sells places, one per person.
  if (perPlayer && capacity > 1)
    return { ok: false, error: "This sells places already, one per person: price it per place instead." };
  // One price for the whole booking only means something where a booking can take several places.
  const flatRate = changes.flatRate ?? court.flatRate ?? false;
  if (flatRate && capacity === 1)
    return { ok: false, error: "A court booked whole already has one price for the booking." };
  const bands = changes.quantityPrices !== undefined ? readQuantityPrices(changes.quantityPrices) : { ok: true as const, value: court.quantityPrices ?? null };
  if (!bands.ok) return { ok: false, error: bands.error };

  const codeChanged = codeGiven && newCode !== stored.code;

  await db.transaction(async () => {
    await db.prepare(`
      UPDATE courts SET name = ?, off_peak_rate = ?, peak_rate = ?,
                        member_off_peak_rate = ?, member_peak_rate = ?, capacity = ?,
                        deposit = ?, unmanned = ?, access_code = ?,
                        per_player = ?, max_players = ?, flat_rate = ?, quantity_prices = ?, classes_only = ?
      WHERE id = ?
    `).run(
      changes.name?.trim() ?? court.name,
      offPeak,
      peak,
      memberOffPeak,
      memberPeak,
      changes.capacity ?? court.capacity,
      deposit,
      unmanned ? 1 : 0,
      newCode,
      perPlayer ? 1 : 0,
      maxPlayers,
      flatRate,
      bands.value ? JSON.stringify(bands.value) : null,
      changes.classesOnly ?? court.classesOnly ?? false,
      courtId
    );
    // Only a genuine change restarts the clock, so re-saving the same code
    // cannot be used to make a stale door look fresh.
    if (codeChanged)
      await db.prepare("UPDATE courts SET access_code_changed_at = datetime('now') WHERE id = ?").run(
        courtId
      );
  })();
  return { ok: true, court: (await getCourt(courtId))! };
}

/** A day's bookings: everywhere, at one venue, or at several (a business's branches). */
export async function listBookingsForDate(date: string, venueId?: number | number[]): Promise<AdminBookingRow[]> {
  const db = getDb();
  const venue = venueCourts("b.court_id", venueId);
  const rows = await db
    .prepare(`
      SELECT b.*, c.name AS court_name, b.sport AS court_sport, c.deposit AS court_deposit, c.capacity AS court_capacity, c.flat_rate AS court_flat_rate,
             v.id AS venue_id, v.name AS venue_name, ci.checked_in_at, ci.checked_out_at,
             ci.source AS check_in_source, ci.confirmed_at AS check_in_confirmed_at,
             u.verified_phone AS user_verified_phone, k.name AS coach_name, ac.name AS account_name
      FROM bookings b
      JOIN courts c ON c.id = b.court_id
      JOIN venues v ON v.id = c.venue_id
      LEFT JOIN check_ins ci ON ci.booking_id = b.id
      LEFT JOIN users u ON u.id = b.user_id
      LEFT JOIN coaches k ON k.id = b.coach_id
      LEFT JOIN venue_accounts ac ON ac.id = b.account_id
      WHERE b.date = ?${venue.sql}
      -- In time order, who is due next first (audit R8 X2-15); at the same time by venue and court.
      ORDER BY b.start_min, v.id, c.id, b.id
    `)
    .all(date, ...venue.params) as (BookingRow & {
    court_name: string;
    court_sport: Sport;
    court_deposit: number;
    court_capacity: number;
    court_flat_rate: boolean | number | null;
    venue_id: number;
    venue_name: string;
    user_verified_phone: string | null;
    coach_name: string | null;
    account_name: string | null;
    account_invoice_id: number | null;
  })[];
  // One pass for the whole day rather than a lookup per row.
  const hires = new Map<number, HireRecord>();
  if (rows.length > 0) {
    const held = await db
      .prepare(`${HIRE_SELECT} WHERE h.booking_id IN (${rows.map(() => "?").join(",")})`)
      .all(...rows.map((r) => r.id)) as HireRow[];
    for (const row of held) hires.set(row.booking_id, toHire(row));
  }
  const extras = await addonsFor(rows.map((r) => r.id));
  const notes = await notesFor(rows.map((r) => ({ venueId: r.venue_id, phone: r.phone })));
  // What is owed for a dearer coach on a paid lesson, to take at the counter (lib/lesson-coaches.ts).
  const lessons = await import("./lesson-coaches");
  const coachOwed = await lessons.owedForCoachChanges(rows.filter((r) => r.coach_id).map((r) => r.id));
  const coachPaid = await lessons.paidForCoachChanges(rows.filter((r) => r.coach_id).map((r) => r.id));
  // Time added after a booking was paid, each on a receipt of its own (lib/booking-extensions.ts): collected once taken.
  const extended = await (await import("./booking-extensions")).extensionsPaidFor(rows.map((r) => r.id));
  // Extras added after it was made (lib/addon-purchases.ts): to hand over, and to take where still owed.
  const addedLater = await (await import("./addon-purchases")).purchasesFor(rows.map((r) => r.id));
  // Each person taking part: the customer's own agreement, or each participant's (lib/participants.ts).
  const places = new Map<number, (number | null)[]>();
  // And who of them arrived, for the counter to say person by person (`markPlace`).
  const people = new Map<number, AdminBookingRow["people"]>();
  if (rows.length > 0) {
    const named = (await db
      .prepare(
        `SELECT bp.id, bp.booking_id, bp.takes_part_as, bp.participant_id, bp.name, pa.arrived_at, pa.no_show
           FROM booking_participants bp LEFT JOIN place_attendance pa ON pa.place_id = bp.id
          WHERE bp.booking_id IN (${rows.map(() => "?").join(",")}) ORDER BY bp.id`
      )
      .all(...rows.map((r) => r.id))) as {
      id: number;
      booking_id: number;
      takes_part_as: string;
      participant_id: number | null;
      name: string | null;
      arrived_at: unknown;
      no_show: boolean | null;
    }[];
    for (const n of named) {
      places.set(n.booking_id, [...(places.get(n.booking_id) ?? []), n.takes_part_as === "customer" ? null : (n.participant_id ?? -1)]);
      people.set(n.booking_id, [
        ...(people.get(n.booking_id) ?? []),
        {
          placeId: n.id,
          name: n.name,
          customer: n.takes_part_as === "customer",
          arrivedAt: n.arrived_at === null || n.arrived_at === undefined ? null : n.arrived_at instanceof Date ? n.arrived_at.toISOString() : String(n.arrived_at),
          noShow: n.no_show === true,
        },
      ]);
    }
  }
  // One person's concession on their own place, for the desk to check their proof (lib/entitlements.ts).
  const placeConcessions = new Map<number, NonNullable<AdminBookingRow["placeConcessions"]>>();
  if (rows.length > 0) {
    const live = (await db
      .prepare(
        `SELECT pb.id, pb.booking_id, pb.concession_name, pb.concession_preset, pb.amount::float AS amount, pb.proof_check, bp.name
           FROM place_benefits pb LEFT JOIN booking_participants bp ON bp.id = pb.place_id
          WHERE pb.booking_id IN (${rows.map(() => "?").join(",")}) AND pb.kind = 'concession' AND (pb.reversed_at IS NULL OR pb.proof_check = 'refused')
          ORDER BY pb.id`
      )
      .all(...rows.map((r) => r.id))) as {
      id: number;
      booking_id: number;
      concession_name: string | null;
      concession_preset: string | null;
      amount: number;
      proof_check: "due" | "seen" | "refused" | null;
      name: string | null;
    }[];
    for (const c of live)
      placeConcessions.set(c.booking_id, [
        ...(placeConcessions.get(c.booking_id) ?? []),
        { id: c.id, name: c.name, concessionName: c.concession_name ?? "", concessionPreset: c.concession_preset, amount: Number(c.amount), check: c.proof_check },
      ]);
  }
  const placesOf = (r: { id: number }) => places.get(r.id) ?? [null];
  const waivers = await signaturesFor(
    rows.flatMap((r) => placesOf(r).map((p) => ({ venueId: r.venue_id, phone: r.phone, participant: p })))
  );
  const policies = new Map<number, Awaited<ReturnType<typeof cancelPolicy>>>();
  for (const r of rows) if (!policies.has(r.venue_id)) policies.set(r.venue_id, await cancelPolicy(r.venue_id));

  // No-shows and strikes for every number on the day in two queries, not two per row; and each
  // venue's own, by the number however it was typed: another venue's dealings are not its staff's.
  const keys = [...new Set(rows.map((r) => phoneKey(r.phone)))];
  const venueIds = [...policies.keys()];
  const history = new Map<string, { noShows: number; strikeDates: string[] }>();
  if (keys.length > 0) {
    const longest = Math.max(0, ...[...policies.values()].map((p) => p.strikeDays));
    const marked = (await db
      .prepare(
        `SELECT c.venue_id, b.phone_key, b.date, b.no_show,
                (b.no_show = 1 OR (b.late_cancelled = 1 AND b.payment_status <> 'paid' AND b.deposit_paid = 0))
                  AND b.date > COALESCE((SELECT forgiven_on FROM strike_forgiveness f WHERE f.venue_id = c.venue_id AND f.phone_key = b.phone_key), '')
                  AND b.date >= ? AS strike
           FROM bookings b JOIN courts c ON c.id = b.court_id
          WHERE c.venue_id IN (${venueIds.map(() => "?").join(",")}) AND b.phone_key IN (${keys.map(() => "?").join(",")}) AND NOT b.test
            AND (b.no_show = 1 OR (b.late_cancelled = 1 AND b.payment_status <> 'paid' AND b.deposit_paid = 0))`
      )
      .all(addDays(todayISO(), -longest), ...venueIds, ...keys)) as {
      venue_id: number;
      phone_key: string;
      date: string;
      no_show: number;
      strike: boolean | number;
    }[];
    for (const m of marked) {
      const key = `${m.venue_id}:${m.phone_key}`;
      const h = history.get(key) ?? { noShows: 0, strikeDates: [] };
      if (m.no_show === 1) h.noShows++;
      if (m.strike === true || m.strike === 1) h.strikeDates.push(m.date);
      history.set(key, h);
    }
  }

  // A manager's overrides of the venue's policies, on the bookings they let through (lib/policy-overrides.ts).
  const overridden = await overridesFor(rows.map((r) => r.id));
  const windowOverridden = await windowOverridesFor(rows.map((r) => r.id));
  const supervised = await supervisorsOf("booking", rows.map((r) => r.id));
  const list: AdminBookingRow[] = [];
  for (const r of rows) {
    const booking = toBooking(r);
    const policy = policies.get(r.venue_id)!;
    const h = history.get(`${r.venue_id}:${phoneKey(booking.phone)}`) ?? { noShows: 0, strikeDates: [] };
    const since = addDays(todayISO(), -policy.strikeDays);
    // What the resource is hired against, for the deposit this booking's items are expected to leave.
    const kit = { deposit: Number(r.court_deposit), capacity: Number(r.court_capacity), flatRate: r.court_flat_rate === true || r.court_flat_rate === 1 };
    list.push({
      ...booking,
      courtName: r.court_name,
      sport: r.court_sport,
      venueId: r.venue_id,
      venueName: r.venue_name,
      ...(r.recruitment_resale_deadline != null ? { recruitmentCheckout: true } : {}),
      // Exclude this booking so the count reads as history, not self-reference.
      priorNoShows: h.noShows - (booking.noShow ? 1 : 0),
      courtDeposit: r.court_deposit,
      hireItems: itemsHired(kit, booking.players),
      depositExpected: hireDeposit(kit, booking.players),
      hire: hires.get(booking.id) ?? null,
      phoneChecked: r.user_verified_phone !== null && phoneNumber(booking.phone) === r.user_verified_phone,
      addons: extras.get(booking.id) ?? [],
      coachName: r.coach_name,
      strikes:
        policy.strikeLimit === null
          ? null
          : { count: h.strikeDates.filter((d) => d >= since).length, limit: policy.strikeLimit },
      accountName: r.account_name,
      invoiced: r.account_invoice_id !== null,
      staffNote: notes.get(`${r.venue_id}:${phoneKey(booking.phone)}`) ?? null,
      waiverSigned: placesOf(r).every((p) => waivers.get(p !== null ? `${r.venue_id}:p${p}` : `${r.venue_id}:${phoneKey(booking.phone)}`) ?? true),
      people: (people.get(booking.id) ?? []).some((p) => !p.customer) ? people.get(booking.id)! : [],
      ...(placeConcessions.has(booking.id) ? { placeConcessions: placeConcessions.get(booking.id)! } : {}),
      ...(coachOwed.has(booking.id) ? { coachOwed: coachOwed.get(booking.id)! } : {}),
      ...(coachPaid.has(booking.id) ? { coachPaid: coachPaid.get(booking.id)! } : {}),
      ...(extended.has(booking.id) ? { extensionsPaid: extended.get(booking.id)! } : {}),
      ...(addedLater.has(booking.id) ? { addonPurchases: addedLater.get(booking.id)! } : {}),
      ...(overridden.has(booking.id) ? { policyOverrides: overridden.get(booking.id)! } : {}),
      ...(windowOverridden.has(booking.id) ? { windowOverrides: windowOverridden.get(booking.id)! } : {}),
      ...(supervisorLines(supervised.get(booking.id)) ? { supervisors: supervisorLines(supervised.get(booking.id))! } : {}),
    });
  }
  return list;
}

/* ---------------- Instructor-led classes ---------------- */

interface ClassRow {
  id: number;
  court_id: number;
  name: string;
  instructor: string;
  date: string;
  start_min: number;
  end_min: number;
  capacity: number;
  price: number;
  status: ClassStatus;
  series_code: string | null;
  court_name: string;
  sport: Sport;
  venue_id: number;
  venue_name: string;
  venue_area: string;
  venue_independent_location?: string | null;
  venue_lat?: number | null;
  venue_lng?: number | null;
  enrolled: number;
  who: ClassSession["who"];
  term_off_percent?: number | null;
  makeup_days?: number | null;
  customer_moves?: boolean | null;
  level?: ClassSession["level"];
  age_min?: number | null;
  age_max?: number | null;
  description?: string | null;
  equipment?: ClassSession["equipment"];
  equipment_note?: string | null;
  priority_ends_on?: string | null;
  /** The venue's coach teaching it, where its instructor is one (lib/class-coaches.ts); their name is then the instructor's. */
  coach_id?: number | null;
  instructor_name?: string | null;
}

const CLASS_SELECT = `
  SELECT cl.*, c.name AS court_name, k.name AS instructor_name,
         v.id AS venue_id, v.name AS venue_name, v.area AS venue_area, v.lat AS venue_lat, v.lng AS venue_lng, v.independent_location AS venue_independent_location,
         (SELECT COUNT(*) FROM bookings b
            WHERE b.class_id = cl.id AND b.status = 'confirmed') AS enrolled
  FROM classes cl
  JOIN courts c ON c.id = cl.court_id
  JOIN venues v ON v.id = c.venue_id
  LEFT JOIN coaches k ON k.id = cl.coach_id
`;

function toClass(r: ClassRow): ClassSession {
  return {
    id: r.id,
    courtId: r.court_id,
    courtName: r.court_name,
    venueId: r.venue_id,
    venueName: r.venue_name,
    venueArea: r.venue_area,
    ...(r.venue_independent_location ? { locationCredit: locationCredit(storedIndependentLocation(r.venue_independent_location)) } : {}),
    sport: r.sport,
    name: r.name,
    // A coach's own (public) name where the instructor is one of the venue's coaches.
    instructor: r.instructor_name ?? r.instructor,
    coachId: r.coach_id ?? null,
    date: r.date,
    startMin: r.start_min,
    endMin: r.end_min,
    startHour: hoursOf(r.start_min),
    endHour: hoursOf(r.end_min),
    capacity: r.capacity,
    price: r.price,
    status: r.status,
    seriesCode: r.series_code,
    enrolled: r.enrolled,
    who: r.who ?? "anyone",
    termOffPercent: r.term_off_percent ?? null,
    makeupDays: r.makeup_days ?? null,
    customerMoves: r.customer_moves === true,
    level: r.level ?? null,
    ageMin: r.age_min ?? null,
    ageMax: r.age_max ?? null,
    description: r.description ?? null,
    equipment: r.equipment ?? null,
    equipmentNote: r.equipment_note ?? null,
    priorityEndsOn: r.priority_ends_on ?? null,
  };
}

export async function getClass(id: number): Promise<ClassSession | null> {
  const row = await getDb().prepare(`${CLASS_SELECT} WHERE cl.id = ?`).get(id) as ClassRow | undefined;
  return row ? toClass(row) : null;
}

/** Upcoming scheduled classes, soonest first. */
export async function listClasses(filter: {
  venueId?: number;
  /** Only these venues — a storefront's. */
  venueIds?: number[];
  sport?: Sport;
  from?: string;
  to?: string;
  includeCancelled?: boolean;
  /** Only at venues customers may reach: the public listing. */
  openOnly?: boolean;
  /** Only within this distance of a point, each with how far it is. */
  near?: Near;
  /** Optional bounded preview; applied after the distance filter when present. */
  limit?: number;
} = {}): Promise<ClassSession[]> {
  const from = filter.from ?? todayISO();
  const clauses = ["cl.date >= ?"];
  // One venue's own classes (its page has already been let in) need only be
  // live; the public classes page needs venues in public lists.
  if (filter.openOnly) clauses.push(filter.venueId ? OPEN_TO_CUSTOMERS : listRule(filter.venueIds));
  const params: (string | number)[] = [from];
  if (!filter.includeCancelled) clauses.push("cl.status = 'scheduled'");
  if (filter.venueId) {
    clauses.push("v.id = ?");
    params.push(filter.venueId);
  }
  if (filter.venueIds) {
    if (filter.venueIds.length === 0) return [];
    clauses.push(`v.id IN (${filter.venueIds.map(() => "?").join(",")})`);
    params.push(...filter.venueIds);
  }
  if (filter.sport) {
    clauses.push("cl.sport = ?");
    params.push(filter.sport);
  }
  if (filter.to) {
    clauses.push("cl.date <= ?");
    params.push(filter.to);
  }
  if (filter.near) {
    const box = nearBox(filter.near);
    clauses.push(box.sql);
    params.push(...box.params);
  }

  const limit = filter.limit === undefined ? undefined : Math.min(200, Math.max(1, Math.trunc(filter.limit) || 1));
  const rows = await getDb()
    .prepare(`${CLASS_SELECT} WHERE ${clauses.join(" AND ")} ORDER BY cl.date, cl.start_min, cl.id${limit !== undefined && !filter.near ? ` LIMIT ${limit}` : ""}`)
    .all(...params) as ClassRow[];
  const near = filter.near;
  if (!near) return rows.map(toClass);
  const found: ClassSession[] = [];
  for (const r of rows) {
    if (r.venue_lat == null || r.venue_lng == null) continue;
    const km = Math.round(distanceM(near, { lat: r.venue_lat, lng: r.venue_lng }) / 100) / 10;
    if (km > near.km) continue;
    found.push({ ...toClass(r), distanceKm: km });
  }
  return limit === undefined ? found : found.slice(0, limit);
}

/**
 * Whether customers here have any class to find in the next `days` days: the
 * site's navigation offers *Classes* only then (ADR 0082), so nobody is sent
 * to a page that can only be empty. The same venues the classes page lists.
 */
export async function hasUpcomingClasses(venueIds?: number[], days = 14): Promise<boolean> {
  if (venueIds && venueIds.length === 0) return false;
  const from = todayISO();
  const params: (string | number)[] = [from, addDays(from, days)];
  const clauses = ["cl.date >= ?", "cl.date <= ?", "cl.status = 'scheduled'", listRule(venueIds)];
  if (venueIds) {
    clauses.push(`v.id IN (${venueIds.map(() => "?").join(",")})`);
    params.push(...venueIds);
  }
  const row = await getDb()
    .prepare(`SELECT 1 AS one FROM classes cl JOIN courts c ON c.id = cl.court_id JOIN venues v ON v.id = c.venue_id WHERE ${clauses.join(" AND ")} LIMIT 1`)
    .get(...params);
  return row !== undefined && row !== null;
}

export type CreateClassResult =
  | { ok: true; classes: ClassSession[]; seriesCode: string | null }
  | Refusal;

/**
 * Schedule a class, optionally repeating weekly for a term. A class holds its
 * court (all of a shared facility's places) for its time, with the court's
 * buffers: it cannot be laid over bookings, blocks or another class, and
 * nothing can be booked over it afterwards.
 */
export async function createClassSessions(input: {
  courtId: number;
  name: string;
  instructor: string;
  date: string;
  /** Its time, in minutes of the day (or hours, the older way). */
  start?: number;
  end?: number;
  startHour?: number;
  endHour?: number;
  capacity: number;
  price: number;
  weeks?: number;
  /**
   * The weekdays it runs on each of those weeks (0 Sunday … 6 Saturday), the first date's among them
   * (lib/class-schedule.ts); none, its first date's weekday only.
   */
  weekdays?: number[] | null;
  /** Anyone, women only or men only. */
  who?: ClassSession["who"];
  /** A share off each session for joining the whole term at once. */
  termOffPercent?: number | null;
  /** One of the venue's coaches as the instructor (lib/class-coaches.ts): held for every session, checked like a lesson's coach. */
  coachId?: number | null;
  /**
   * A manager's override of an advisory launch or tide window (lib/window-overrides.ts), authorised by the route: each session outside
   * its day's window is made and the override is written with it, in the transaction. A hard window still refuses.
   */
  windowOverride?: WindowOverrideRecord;
  /** What it says about itself, checked already (lib/class-entry.ts `readClassDetails`): on every session. */
  details?: ClassDetails;
  /**
   * Current students first (lib/class-entry.ts): until the end of `endsOn` (the venue's date), only people enrolled in the series
   * `series` may take places. Checked already by the route; on every session.
   */
  priority?: { series: string; endsOn: string };
}): Promise<CreateClassResult> {
  const { courtId, date } = input;
  const start = minutesFrom(input.start, input.startHour);
  const end = minutesFrom(input.end, input.endHour);
  const weeks = input.weeks ?? 1;
  const who = input.who ?? "anyone";
  if (who !== "anyone" && who !== "women" && who !== "men") return { ok: false, error: "Anyone, women only or men only." };
  const details = detailsOf(input.details ?? {});

  const court = await getCourt(courtId);
  if (!court) return refuse("COURT_NOT_FOUND");
  if (court.retiredAt) return refuse("COURT_RETIRED", { court: court.name });
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_CLASS_WEEKS)
    return { ok: false, error: `Weeks must be between 1 and ${MAX_CLASS_WEEKS}.` };
  const weekdaysWrong = weekdaysRefusal(date, input.weekdays);
  if (weekdaysWrong) return { ok: false, error: weekdaysWrong };
  // Every date of the series: weekly on the first date's weekday, or on each weekday chosen (lib/class-schedule.ts).
  const dates = classDates(date, weeks, input.weekdays);
  const termOff = input.termOffPercent ?? null;
  if (termOff !== null && (!Number.isInteger(termOff) || termOff < 0 || termOff > 50))
    return { ok: false, error: "Take 0 to 50 percent off for the whole term." };
  const day = await courtDay(court, date);
  if (!isMinute(start) || !isMinute(end) || start < day.openMin || end > day.closeMin || end <= start)
    return { ok: false, error: "Class hours are outside operating hours." };
  if (await getVenueClosure(court.venueId, date))
    return refuse("VENUE_CLOSED");
  // On a resource with a launch or tide window, every session must be inside its own day's window (ADR 0037).
  // A manager's override of an advisory window goes past it with a reason, session by session (ADR 0046); a hard one never.
  const gonePast = new Map<string, { code: WindowCode; day: LaunchDay }>();
  if (day.launch && !launchOk(day.launch, { start, end })) {
    if (input.windowOverride && day.launch.strength === "hard") return refuse("SAFE1_WINDOW_HARD");
    if (!mayGoPastWindow(input.windowOverride, day.launch)) return launchRefused({ start, end }, day.launch);
    gonePast.set(date, { code: launchRefusal(day.launch, { start, end }).code, day: day.launch });
  }
  // Each other weekday's first date is checked as the first date is: that weekday may keep other hours, or be shut.
  const firstOfEach = new Map<number, string>();
  for (const d of dates) if (!firstOfEach.has(dayOfWeek(d))) firstOfEach.set(dayOfWeek(d), d);
  // And every date with hours of its own (lib/date-hours.ts): a holiday's shorter hours may leave a session outside them.
  const special = (await readDateHours([court.venueId], dates[0], dates[dates.length - 1])).get(court.venueId) ?? [];
  const ownDates = dates.filter((d) => special.some((h) => h.date === d && (h.courtId === null || h.courtId === court.id)));
  for (const d of new Set([...firstOfEach.values(), ...ownDates])) {
    if (d === date) continue;
    const that = await courtDay(court, d);
    if (!isMinute(start) || !isMinute(end) || start < that.openMin || end > that.closeMin || end <= start)
      return { ok: false, error: `Class hours are outside operating hours on ${d}.` };
    if (await getVenueClosure(court.venueId, d)) return refuse("VENUE_CLOSED");
  }
  if (dates.length > 1 && ((await rulesForCourts([court.id])).get(court.id) ?? []).length > 0) {
    for (const weekDate of dates.slice(1)) {
      const that = (await courtDay(court, weekDate)).launch;
      if (that && !launchOk(that, { start, end })) {
        if (input.windowOverride && that.strength === "hard") return refuse("SAFE1_WINDOW_HARD");
        if (!mayGoPastWindow(input.windowOverride, that)) return { ...refuse("LAUNCH_WEEK", { date: weekDate }), strength: that.strength };
        gonePast.set(weekDate, { code: "LAUNCH_WEEK", day: that });
      }
    }
  }
  if (input.capacity < 1 || input.capacity > court.capacity)
    return {
      ok: false,
      error: `Capacity must be 1–${court.capacity}, the capacity of ${court.name}.`,
    };
  if (minutesUntil(date, start, day.zone) <= 0)
    return { ok: false, error: "That start time has already passed." };

  const span = { start, end };
  const db = getDb();
  const seriesCode = dates.length > 1 ? randomCode("CL-") : null;
  // An instructor who is one of the venue's coaches: theirs to teach every week, as a lesson's coach is theirs to coach.
  const coachId = input.coachId ?? null;
  const classCoaches = coachId !== null ? await import("./class-coaches") : null;
  if (classCoaches && coachId !== null) {
    const why = await classCoaches.coachTeachingRefusal(
      coachId,
      court.venueId,
      court.sport,
      dates.map((d) => ({ date: d, startMin: start, endMin: end })),
      day.zone
    );
    if (why) return why;
  }

  try {
    const created = await withTransaction(async () => {
      const sessions: ClassSession[] = [];
      // The first session's day closed, or the hours narrowed, while this was being made: asked again here, in this transaction and from the
      // court as it is now (ADR 0069, B14), where a closure or an edit that reads what is booked meets it (serializable: never neither).
      const liveDay = await courtDay((await getCourt(courtId)) ?? court, date);
      if (await getVenueClosure(court.venueId, date)) throw new SupervisorMissing(refuse("VENUE_CLOSED"));
      if (start < liveDay.openMin || end > liveDay.closeMin) throw new SupervisorMissing({ ok: false, error: "Class hours are outside operating hours." });
      for (const weekDate of dates) {
        // Somebody qualified on shift for the whole of it, where the activity here asks for one (lib/rosters.ts).
        const bare = await supervisionRefusal({ venueId: court.venueId, courtId, sport: court.sport, date: weekDate, span, zone: day.zone });
        if (bare) throw new SupervisorMissing(dates.length > 1 ? refuse("SV1_NO_SUPERVISOR_ON", { role: String(bare.vars?.role ?? ""), n: Number(bare.vars?.n ?? 1), date: weekDate }) : bare);
        const row = (await db
          .prepare(
            `INSERT INTO classes (court_id, name, instructor, date, start_min, end_min, capacity, price, series_code, who, term_off_percent, coach_id,
                                  level, age_min, age_max, description, equipment, equipment_note, priority_series, priority_ends_on)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
          )
          .get(
            courtId, input.name.trim(), input.instructor.trim(), weekDate,
            start, end, input.capacity, input.price, seriesCode, who, seriesCode ? termOff : null, coachId,
            details.level, details.ageMin, details.ageMax, details.description, details.equipment, details.equipmentNote,
            input.priority?.series ?? null, input.priority?.endsOn ?? null
          )) as { id: number };
        try {
          await withTransaction(() =>
            claim({
              court,
              source: { kind: "class", classId: row.id },
              date: weekDate,
              span,
              zone: day.zone,
              places: court.capacity,
              ...claimBuffers(day.policy),
            })
          );
        } catch (err) {
          if (!isConflict(err)) throw err;
          const held = (await occupantsOn([court], weekDate, day.zone)).get(court.id)!;
          const why = whyTaken(held, court, span, policyBuffers(day.policy));
          throw new Error(`${why?.why === "class" ? "CLASH" : "BOOKED"}:${weekDate}`);
        }
        // A manager's override of an advisory window, with its reason, in this same transaction (lib/window-overrides.ts).
        const went = gonePast.get(weekDate);
        if (went && input.windowOverride)
          await recordWindowOverride(input.windowOverride, {
            code: went.code,
            action: "class",
            courtId,
            date: weekDate,
            span,
            day: went.day,
            classId: row.id,
            who: input.name.trim(),
          });
        // The coach, after the court (the order every claim locks in): in a lesson or another class then, and the class is not made.
        if (classCoaches && coachId !== null) await classCoaches.holdCoach(row.id, coachId, { date: weekDate, startMin: start, endMin: end }, day.zone);
        await recordSupervisors({ session: { kind: "class", id: row.id }, venueId: court.venueId, courtId, sport: court.sport, date: weekDate, span, zone: day.zone });
        sessions.push((await getClass(row.id))!);
      }
      return sessions;
    });
    return { ok: true, classes: created, seriesCode };
  } catch (err) {
    if (classCoaches && err instanceof classCoaches.CoachHeld) return err.refusal;
    if (err instanceof SupervisorMissing) return err.refusal;
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("BOOKED:"))
      return {
        ok: false,
        error: `${message.slice(7)} already has bookings or blocks in those hours. Cancel them first.`,
      };
    if (message.startsWith("CLASH:"))
      return { ok: false, error: `${message.slice(6)} already has a class at that time.` };
    throw err;
  }
}

export type EnrolResult = { ok: true; booking: Booking } | Refusal;

/**
 * Take a place in a class. The enrolment is a booking of the class's time,
 * holding a place in the class (the class holds the court). The class row is
 * locked while its places are counted, so two people cannot take its last.
 */
async function enrolInClassOnce(input: {
  classId: number;
  name: string;
  phone: string;
  email?: string;
  userId?: number;
  /** The waiting-list offer being claimed, whose own hold does not count. */
  waitlistId?: number;
  /** For a class with an age range: the date of birth declared, or the adult's word (lib/class-entry.ts). */
  ages?: ClassAgeAnswers;
}): Promise<EnrolResult> {
  const made = await enrolPeopleOnce({ ...input, people: [null] });
  return made.ok ? { ok: true, booking: made.bookings[0] } : made;
}

/** `priorityOverridden`: a manager enrolled them during a next term's window, past it with a reason (lib/class-entry.ts). */
export type EnrolPeopleResult = { ok: true; bookings: Booking[]; priorityOverridden?: boolean } | Refusal;

/**
 * Enrol several people in a class at once, all or none: the customer
 * (`null`) and each participant (lib/participant-bookings.ts) a place and an
 * enrolment of their own, so each is on the roster, checked in, cancelled
 * and refunded as themself. The class is locked while its places are
 * counted, so two guardians cannot take its last places for different
 * children. Somebody already enrolled is refused, by who they are: the
 * customer by their number taking part themself, a participant by their id
 * (two children on one parent's number are two people).
 */
async function enrolPeopleOnce(input: {
  classId: number;
  name: string;
  phone: string;
  email?: string;
  userId?: number;
  waitlistId?: number;
  /** Who takes each place: `null` the customer themself, or a participant. */
  people: ({ id: number; name: string } | null)[];
  addedBy?: { userId?: number | null; adminId?: number | null };
  /** A manager's override of the venue's policies, kept with each enrolment (createBookingSeries). */
  policyOverride?: PolicyOverrideRecord;
  /** The path the enrolment is made on, kept with it (createBookingSeries `madeOn`); online where not said. */
  madeOn?: SignOffChannel;
  /**
   * A make-up being used (lib/class-makeups.ts `takeMakeup`): one person's place, at no price, the make-up held under its row lock after
   * the class's and marked used with the place, in this transaction; every other check here (capacity, eligibility) as for any enrolment.
   */
  makeup?: { id: number; byUserId: number | null };
  /**
   * Whether a membership that includes the class prices a place at nothing (lib/class-allowances.ts): yes unless said. A term
   * is sold as one at its share off, so it says no (`enrolInTerm`); a make-up place is free already.
   */
  membershipIncluded?: boolean;
  /**
   * For a class with an age range (lib/class-entry.ts): each person's declared date of birth, or the adult's word that they are
   * in it, or staff's reason for enrolling outside it at the counter. A claimed waiting-list offer uses what was declared on joining.
   */
  ages?: ClassAgeAnswers;
  /** A manager at the counter enrolling during a next term's window, with the reason (lib/class-entry.ts `readPriorityOverride`); the route logs it. */
  priorityOverride?: { reason: string; adminId: number };
  /** A checked code for one paid drop-in place, and the displayed class fee in cents (extras separate). */
  promotion?: { code: string; expectedCents: number };
}): Promise<EnrolPeopleResult> {
  if (input.people.length === 0) return refuse("PLAYERS_RANGE", { max: 1 });
  if (input.promotion && (input.people.length !== 1 || input.makeup || input.membershipIncluded === false || input.madeOn === "staff"))
    return { ok: false, error: "A promo code is for one paid drop-in class place booked online." };
  if (input.makeup && input.people.length !== 1) return refuse("PLAYERS_RANGE", { max: 1 });
  const makeups = input.makeup ? await import("./class-makeups") : null;
  return withTransaction(async () => {
    await getDb().prepare("SELECT id FROM classes WHERE id = ? FOR UPDATE").get(input.classId);
    const session = await getClass(input.classId);
    if (!session) return refuse("CLASS_NOT_FOUND");
    if (session.status === "cancelled") return refuse("CLASS_CANCELLED");
    const zone = (await venueHours(session.venueId)).zone;
    if (minutesUntil(session.date, session.startMin, zone) <= 0)
      return refuse("CLASS_STARTED");
    // Who may take a place (lib/class-entry.ts): during a next term's window only the last term's own students, and within the class's
    // ages by what each declares. A make-up is a place in the class the person is in already, so neither is asked again.
    const entry = await import("./class-entry");
    let priorityOverridden = false;
    if (!input.makeup) {
      const first = await entry.priorityRefusal(session, zone, input.people, { phone: input.phone, userId: input.userId ?? null });
      if (first && !input.priorityOverride) return first;
      priorityOverridden = first !== null;
    }
    const ages = input.makeup ? null : await entry.ageVerdicts(session, input.people, input.ages, input.waitlistId);
    if (ages && !ages.ok) return ages;
    // The make-up, locked after the class (the order every use takes): unused, unexpired, and for this class's other session.
    if (makeups && input.makeup) {
      const why = await makeups.holdMakeupTx(input.makeup.id, session);
      if (why) return why;
    }
    // Every place asked for, or none: never some of a family and not the rest.
    if (session.enrolled + (await classOfferHolds(session.id, input.waitlistId)) + input.people.length > session.capacity)
      return refuse("CLASS_FULL");
    // The day may have been closed after the class was put in the diary.
    if (await getVenueClosure(session.venueId, session.date))
      return refuse("VENUE_CLOSED");

    for (const person of input.people) {
      const already = person
        ? await getDb()
            .prepare(`SELECT b.id FROM bookings b WHERE b.class_id = ? AND b.status = 'confirmed' AND ${PARTICIPANT_TAKES_PART("b")}`)
            .get(session.id, person.id)
        : await getDb()
            .prepare(`SELECT b.id FROM bookings b WHERE b.class_id = ? AND b.phone_key = phone_key(?) AND b.status = 'confirmed' AND ${CUSTOMER_TAKES_PART("b")}`)
            .get(session.id, input.phone.trim());
      if (already) return refuse("ALREADY_ENROLLED");
    }

    const bookings: Booking[] = [];
    for (const [i, person] of input.people.entries()) {
      const result = await createBookingSeries({
        courtId: session.courtId,
        date: session.date,
        start: session.startMin,
        end: session.endMin,
        weeks: 1,
        name: input.name,
        phone: input.phone,
        email: input.email,
        userId: input.userId,
        classId: session.id,
        ...(person ? { participants: [person], addedBy: input.addedBy ?? { userId: input.userId ?? null } } : {}),
        ...(input.policyOverride ? { policyOverride: input.policyOverride } : {}),
        ...(input.madeOn ? { madeOn: input.madeOn } : {}),
      });
      // One place not had takes the others back with it (the transaction).
      // Its code and values ride along, so a refusal (a member's place, say) is said in the reader's language.
      if (!result.ok) throw new EnrolRefused({ ok: false, error: result.error, ...("code" in result && result.code ? { code: result.code } : {}), ...("vars" in result && result.vars ? { vars: result.vars } : {}) });

      // Price the enrolment at the class rate, not the court's; a make-up place at nothing, and the make-up used by it; a place a
      // membership includes at nothing, its benefit kept for the class's price (lib/class-allowances.ts). Who is booking counts as
      // for a member's price: online, a number the account has proved or is linked to (`memberNumberTrusted`).
      const included =
        !input.makeup &&
        input.membershipIncluded !== false &&
        (await (await import("./class-allowances")).takeIncludedPlaceTx({
          session,
          bookingId: result.bookings[0].id,
          participantId: person?.id ?? null,
          booker: { phone: input.phone, userId: input.userId ?? null, by: input.madeOn ?? "customer" },
        }));
      if (included && input.promotion) throw new EnrolRefused(refuse("MCI_INCLUDED"));
      const price = input.makeup || included ? 0 : session.price;
      await getDb()
        .prepare("UPDATE bookings SET total_price = ?, fee_amount = 0, lights_fee = 0, lights_from_min = NULL WHERE id = ?")
        .run(price, result.bookings[0].id);
      if (makeups && input.makeup) await makeups.markMakeupUsedTx(input.makeup.id, result.bookings[0].id, session.id, input.makeup.byUserId);
      // How the place met the class's ages, as declared, kept with it.
      const verdict = ages?.verdicts[i];
      if (verdict) await entry.recordAgeCheckTx(session, { bookingId: result.bookings[0].id }, person?.id ?? null, verdict);
      bookings.push({ ...result.bookings[0], totalPrice: price, feeAmount: 0 });
    }
    if (input.promotion) {
      // The same discount engine as court bookings, inside the enrolment transaction.
      // A refused code or a changed price rolls back the place, allowance and promo use together.
      const { applyAskedDiscounts, priceRefusal } = await import("./booking-discounts");
      const discounts = await applyAskedDiscounts(bookings, { promoCode: input.promotion.code });
      const wrong = priceRefusal(bookings, input.promotion.expectedCents, discounts, true);
      if (wrong) throw new EnrolRefused(wrong);
    }
    return { ok: true as const, bookings, ...(priorityOverridden ? { priorityOverridden: true } : {}) };
  }).catch((err: unknown) => {
    if (err instanceof EnrolRefused) return err.result;
    throw err;
  });
}

class EnrolRefused extends Error {
  constructor(readonly result: Refusal) {
    super("ENROL_REFUSED");
  }
}

export interface TermInfo {
  /** Sessions from this one on that still have a place. */
  sessions: ClassSession[];
  /** What they come to, the term's share off taken. */
  total: number;
  offPercent: number;
}

/** Every session left in a weekly class from this one, for joining the term at once. */
export async function classTerm(classId: number): Promise<TermInfo | null> {
  const session = await getClass(classId);
  if (!session?.seriesCode) return null;
  const zone = (await venueHours(session.venueId)).zone;
  const rows = (await getDb()
    .prepare(`${CLASS_SELECT} WHERE cl.series_code = ? AND cl.status = 'scheduled' AND cl.date >= ? ORDER BY cl.date`)
    .all(session.seriesCode, session.date)) as ClassRow[];
  const sessions = rows.map(toClass).filter((c) => c.enrolled < c.capacity && minutesUntil(c.date, c.startMin, zone) > 0);
  if (sessions.length < 2) return null;
  const offPercent = session.termOffPercent ?? 0;
  const total = roundMoney(sessions.reduce((sum, c) => sum + roundMoney((c.price * (100 - offPercent)) / 100), 0));
  return { sessions, total, offPercent };
}

export type TermResult =
  | { ok: true; bookings: Booking[]; skipped: SeriesSkip[]; seriesCode: string; priorityOverridden?: number[] }
  | Refusal;

/**
 * Join a weekly class for every session left, from this one: one enrolment
 * each, as `enrolInClass` makes them, sharing a series code so they are
 * confirmed and paid as one, at the term's share off. A session that has
 * filled, or that this number is in already, is skipped and said.
 */
export async function enrolInTerm(input: {
  classId: number;
  name: string;
  phone: string;
  email?: string;
  userId?: number;
  /** Who takes each place in every session (`enrolPeople`): the customer alone unless said. */
  people?: ({ id: number; name: string } | null)[];
  addedBy?: { userId?: number | null; adminId?: number | null };
  /** A manager's override of the venue's policies, kept with each session's enrolment (`enrolPeople`). */
  policyOverride?: PolicyOverrideRecord;
  /** The path it is made on (`enrolPeople`). */
  madeOn?: SignOffChannel;
  /** For a class with an age range, checked on each session's own date (`enrolPeople`, lib/class-entry.ts). */
  ages?: ClassAgeAnswers;
  /** A manager past a next term's window, with the reason (`enrolPeople`). */
  priorityOverride?: { reason: string; adminId: number };
}): Promise<TermResult> {
  const term = await classTerm(input.classId);
  if (!term) return refuse("CLASS_NO_TERM");
  const bookings: Booking[] = [];
  const skipped: SeriesSkip[] = [];
  let firstRefusal: Refusal | null = null;
  const overridden: number[] = [];
  const { people, ...who } = input;
  for (const session of term.sessions) {
    // Everybody named in each session, or that session is skipped and said: never some of them.
    const made = await enrolPeople({ ...who, classId: session.id, people: people ?? [null], membershipIncluded: false });
    if (!made.ok) {
      skipped.push({ date: session.date, reason: made.error });
      firstRefusal ??= made;
      continue;
    }
    bookings.push(...made.bookings);
    if (made.priorityOverridden) overridden.push(...made.bookings.map((b) => b.id));
  }
  // None joined: the first session's own refusal (full, outside the ages, a next term's students first…), said in the reader's language.
  if (bookings.length === 0) return firstRefusal?.code ? firstRefusal : ({ ok: false, error: skipped[0]?.reason ?? "No session left to join.", code: "CLASS_FULL" } as Refusal);
  const seriesCode = generateSeriesCode();
  const db = getDb();
  for (const b of bookings) {
    const price = roundMoney((b.totalPrice * (100 - term.offPercent)) / 100);
    await db.prepare("UPDATE bookings SET series_code = ?, total_price = ? WHERE id = ?").run(seriesCode, price, b.id);
    b.seriesCode = seriesCode;
    b.totalPrice = price;
  }
  return { ok: true, bookings, skipped, seriesCode, ...(overridden.length > 0 ? { priorityOverridden: overridden } : {}) };
}

/**
 * Cancel a class and release every enrolment in it. The class's row is locked and its roster read inside the
 * transaction, so an enrolment or a waiting-list claim that happens at the same moment either lands first (and is
 * cancelled, refunded and told with the rest) or finds the class cancelled and is refused (`enrolPeopleOnce` takes the
 * same lock). A class that is over is left alone, as a booking that is over is: there is nothing to call off, and the
 * money was for a session that was held. One under way may still be called off.
 */
export async function cancelClassSession(
  classId: number,
  /**
   * What called it off (lib/counter-refunds.ts): an enrolment paid at the counter is owed back, for staff to hand back
   * or give as credit, as when the venue cancels a booking (the class itself where not said).
   */
  cause: import("./counter-refunds").VenueCancelCause = "class"
): Promise<{
  ok: boolean;
  released: number;
  /** The enrolments this cancelled (not one its customer had cancelled a moment before). */
  cancelledIds?: number[];
  /** How each of them stood before the refund, by enrolment id, for what is said to them. */
  paymentBefore?: Record<number, "paid" | "unpaid">;
  /** The waiting-list entries this closed (waiting or holding an offer), by id: each is told once (lib/notify.ts `tellClassCancelled`). */
  closedWaitingIds?: number[];
  error?: string;
}> {
  const db = getDb();
  const { oweCounter } = await import("./counter-refunds");
  return db.transaction(async () => {
    await db.prepare("SELECT id FROM classes WHERE id = ? FOR UPDATE").get(classId);
    const session = await getClass(classId);
    if (!session) return { ok: false, released: 0, error: "Class not found." };
    if (session.status === "cancelled") return { ok: false, released: 0, error: "This class is already cancelled." };
    if (minutesUntil(session.date, session.endMin, (await venueHours(session.venueId)).zone) <= 0) {
      return { ok: false, released: 0, error: "This class is over, so it cannot be called off." };
    }
    const enrolments = (await db
      .prepare("SELECT id, payment_status FROM bookings WHERE class_id = ? AND status = 'confirmed' ORDER BY id")
      .all(classId)) as { id: number; payment_status: "paid" | "unpaid" }[];
    const cancelledIds: number[] = [];
    const paymentBefore: Record<number, "paid" | "unpaid"> = {};
    await db.prepare("UPDATE classes SET status = 'cancelled' WHERE id = ?").run(classId);
    // The court is free again for that time, and the coach (lib/class-coaches.ts) for any other.
    await release({ kind: "class", classId });
    await db.prepare("UPDATE coach_claims SET active = false WHERE class_id = ? AND active").run(classId);
    // Its waiting list closes with it (ADR 0060): nobody stays 'waiting' on their account for a class that will not run, and an
    // offer of a place in it stands no longer (its message, if not yet sent, is given up). Each entry is closed once, by the
    // conditional update, so a leave or a claim at the same moment either lands first or is refused.
    const waiting = (await db
      .prepare("SELECT id, offer_token FROM waitlist WHERE class_id = ? AND status IN ('waiting','offered') ORDER BY id")
      .all(classId)) as { id: number; offer_token: string | null }[];
    const closedWaitingIds: number[] = [];
    for (const w of waiting) {
      const closed = await db.prepare("UPDATE waitlist SET status = 'cancelled', offer_token = NULL WHERE id = ? AND status IN ('waiting','offered')").run(w.id);
      if (closed.changes !== 1) continue;
      await release({ kind: "offer", waitlistId: w.id });
      await withdrawOfferMessages(w.offer_token, "Not sent: the class was called off after the offer was made.");
      closedWaitingIds.push(w.id);
    }
    for (const row of enrolments) {
      // Only an enrolment still standing: one its customer cancelled a moment ago was refunded then.
      const done = await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'confirmed'").run(row.id);
      if (done.changes !== 1) continue;
      await releaseBooking(row.id);
      await refundBooking(row.id, 1, undefined, await oweCounter(row.id, cause));
      // A make-up place in the session called off: its make-up comes back (lib/class-makeups.ts).
      await (await import("./class-makeups")).restoreMakeupTx(row.id);
      // A place a membership included goes back to the month (lib/class-allowances.ts).
      await (await import("./class-allowances")).giveBackIncludedTx(row.id);
      cancelledIds.push(row.id);
      paymentBefore[row.id] = row.payment_status;
    }
    return { ok: true, released: cancelledIds.length, cancelledIds, paymentBefore, closedWaitingIds };
  })();
}

/** Who is coming to a class. */
export async function getClassRoster(classId: number): Promise<Booking[]> {
  const rows = await getDb()
    .prepare(`
      SELECT b.*, ci.checked_in_at, ci.checked_out_at, ci.source AS check_in_source, ci.confirmed_at AS check_in_confirmed_at FROM bookings b
      LEFT JOIN check_ins ci ON ci.booking_id = b.id
      WHERE b.class_id = ? ORDER BY b.status, b.id
    `)
    .all(classId) as BookingRow[];
  return rows.map(toBooking);
}

/* ---------------- Stored credit ---------------- */

interface WalletRow {
  id: number;
  amount: number;
  reason: string;
  reason_phrase?: string | null;
  booking_id: number | null;
  created_at: string;
  venue_id?: number | null;
  venue_name?: string | null;
}

const WALLET_SELECT = `
  SELECT w.id, w.amount, w.reason, w.reason_phrase, w.booking_id, w.created_at, w.venue_id, v.name AS venue_name
  FROM wallet_entries w LEFT JOIN venues v ON v.id = w.venue_id
`;

function toWalletEntry(r: WalletRow): WalletEntry {
  const phrase = readStaffText(r.reason_phrase);
  return {
    id: r.id,
    amount: r.amount,
    reason: r.reason,
    ...(phrase ? { reasonPhrase: phrase } : {}),
    bookingId: r.booking_id,
    createdAt: r.created_at,
    venueId: r.venue_id ?? null,
    venueName: r.venue_name ?? null,
  };
}

async function walletEntryById(id: number | bigint): Promise<WalletEntry> {
  return toWalletEntry(await getDb().prepare(`${WALLET_SELECT} WHERE w.id = ?`).get(id) as WalletRow);
}

/** Credit in one pot: a venue's (its business's), or (null) the one spendable anywhere. */
async function potBalance(userId: number, venueId: number | null): Promise<number> {
  const row = await getDb()
    .prepare(
      venueId === null
        ? "SELECT COALESCE(SUM(amount), 0) AS balance FROM wallet_entries WHERE user_id = ? AND venue_id IS NULL"
        : `SELECT COALESCE(SUM(amount), 0) AS balance FROM wallet_entries WHERE user_id = ? AND ${SAME_CREDIT}`
    )
    .get(...(venueId === null ? [userId] : [userId, venueId])) as { balance: number };
  return row.balance;
}

/**
 * What a customer can spend. Where credit is per venue and a venue is named,
 * that is the venue's own credit plus any spendable anywhere; otherwise all
 * of it.
 */
export async function getWalletBalance(userId: number, venueId?: number): Promise<number> {
  if (creditScope() === "venue" && venueId !== undefined)
    return await potBalance(userId, venueId) + await potBalance(userId, null);
  const row = await getDb()
    .prepare("SELECT COALESCE(SUM(amount), 0) AS balance FROM wallet_entries WHERE user_id = ?")
    .get(userId) as { balance: number };
  return row.balance;
}

/** A customer's credit, pot by pot — one line per venue it can be spent at. */
export async function walletBalances(userId: number): Promise<WalletBalance[]> {
  return (
    await getDb()
      .prepare(`
        SELECT MIN(w.venue_id) AS "venueId", MIN(COALESCE(b.name, v.name)) AS "venueName", SUM(w.amount) AS balance
          FROM wallet_entries w
          LEFT JOIN venues v ON v.id = w.venue_id
          LEFT JOIN businesses b ON b.id = v.business_id
         WHERE w.user_id = ?
         -- One pot per business, or per venue on its own, or the one spendable anywhere.
         GROUP BY CASE WHEN w.venue_id IS NULL THEN NULL
                       WHEN v.business_id IS NOT NULL THEN 'b' || v.business_id
                       ELSE 'v' || w.venue_id END
        HAVING SUM(w.amount) <> 0
         ORDER BY MIN(w.venue_id) IS NOT NULL, MIN(COALESCE(b.name, v.name))
      `)
      .all(userId) as WalletBalance[]
  );
}

/** Most recent movements first. */
export async function listWalletEntries(userId: number, limit = 50, venueId?: number): Promise<WalletEntry[]> {
  // A venue's counter sees that venue's credit, not what the customer has been doing elsewhere.
  const rows = (venueId === undefined
    ? await getDb()
        .prepare(`${WALLET_SELECT} WHERE w.user_id = ? ORDER BY w.id DESC LIMIT ?`)
        .all(userId, Math.min(Math.max(limit, 1), 200))
    : await getDb()
        .prepare(`${WALLET_SELECT} WHERE w.user_id = ? AND w.venue_id = ? ORDER BY w.id DESC LIMIT ?`)
        .all(userId, venueId, Math.min(Math.max(limit, 1), 200))) as WalletRow[];
  return rows.map(toWalletEntry);
}

export type WalletResult =
  | { ok: true; balance: number; entry: WalletEntry }
  | Refusal;

/**
 * Record credit bought at the counter. Where credit is per venue, it is the
 * credit of the venue that sold it, and `venueId` says which.
 */
export async function topUpWallet(input: {
  userId: number;
  amount: number;
  adminId: number;
  reason?: string;
  venueId?: number;
  /** How the desk took the money, for its receipt and the cash-up; "At the counter" where not said. */
  via?: CounterMethod | null;
  /** Where credit is the install's own: the venue whose counter took the money, for its cash-up. */
  counterVenueId?: number | null;
}): Promise<WalletResult> {
  return withTransaction(async () => {
    if (!isAmount(input.amount, 1, MAX_TOP_UP))
      return { ok: false, error: `Top-up must be ${money(1)}–${MAX_TOP_UP}.` };
    const db = getDb();
    const user = await db.prepare("SELECT id FROM users WHERE id = ?").get(input.userId);
    if (!user) return { ok: false, error: "Customer not found." };
    const perVenue = creditScope() === "venue";
    if (perVenue && (input.venueId === undefined || !await getVenue(input.venueId)))
      return { ok: false, error: "Credit belongs to a venue here: say which one sold it." };

    const info = await db
      .prepare(
        "INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, admin_id, venue_id) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(
        input.userId,
        input.amount,
        // What staff typed stays as typed.
        ...(input.reason?.trim() ? [input.reason.trim(), null] : withPhrase(said("srv.wallet.counterTopUp"))),
        input.adminId,
        perVenue ? input.venueId! : null
      );
    const venueId = input.venueId ?? null;
    await issueReceipt({
      source: `wallet:${info.lastInsertRowid}`,
      venueId: perVenue ? input.venueId! : venueId,
      userId: input.userId,
      name: ((await db.prepare("SELECT name FROM users WHERE id = ?").get(input.userId)) as { name: string }).name,
      // What staff typed stays as typed, inside the line's words.
      lines: [saidLine(said("srv.line.credit", { what: input.reason?.trim() || said("srv.line.counterTopUp") }), input.amount)],
      paidVia: paidViaLabel(input.via) ?? "At the counter",
      counterVenueId: input.counterVenueId ?? null,
      // Credit is taxed when it is spent, on what it buys.
      taxable: false,
      note: venueId !== null && (await venueTax(venueId)).registered ? "receipt.creditNoTax" : null,
    });
    return {
      ok: true,
      balance: await getWalletBalance(input.userId, perVenue ? input.venueId : undefined),
      entry: await walletEntryById(info.lastInsertRowid!),
    };
  });
}

/**
 * Settle a booking from its owner's stored credit. Balance is re-read inside
 * the transaction so two concurrent payments cannot overdraw it.
 */
/**
 * Mark a booking paid, and say whether this call is the one that did it.
 *
 * Every payment path checks "is it already paid?" before opening its
 * transaction. Two requests can both make that check before either writes —
 * every query is a point where another request can run — and the customer
 * would be charged twice for one hour, once from a wallet and once from a
 * pass. The database decides instead: exactly one UPDATE can move a booking
 * out of 'unpaid', everybody else gets no rows and throws, rolling their own
 * ledger entry back with them. The same shape promo codes already get from
 * their UNIQUE constraint.
 */
export async function claimPayment(bookingId: number, via: "pass" | "credit"): Promise<boolean> {
  return (
    (await getDb()
      .prepare(
        "UPDATE bookings SET payment_status = 'paid', paid_at = datetime('now'), paid_via = ? WHERE id = ? AND payment_status = 'unpaid' AND status = 'confirmed'"
      )
      .run(via, bookingId)).changes === 1
  );
}

/**
 * Read a booking about to be paid from credit or a pass, inside the paying transaction and under its row lock, so
 * a cancellation (staff, the customer, a closure, the hold sweep) that commits first is seen here and one that
 * comes after waits for this payment and then refunds it: credit or entries are never taken for a booking that is
 * cancelled. Throws `CANCELLED` / `RACED` for the caller to turn into its refusal; returns the price as it stands now.
 */
async function lockPayable(bookingId: number): Promise<number> {
  const live = (await getDb()
    .prepare("SELECT status, payment_status, total_price::float AS total_price, shares_paid::float AS shares_paid, account_id FROM bookings WHERE id = ? FOR UPDATE")
    .get(bookingId)) as { status: string; payment_status: string; total_price: number; shares_paid: number; account_id: number | null } | undefined;
  if (!live) throw new Error("CANCELLED");
  if (live.status !== "confirmed") throw new Error("CANCELLED");
  if (live.payment_status !== "unpaid") throw new Error("RACED");
  // On a company account, it is paid by its invoice: not from credit or a pass as well.
  if (live.account_id != null) throw new Error("ON_ACCOUNT");
  // Part of it paid already (a deposit or players' shares, online): credit or a pass would pay for the whole of it again.
  if (Number(live.shares_paid) > 0.004) throw new Error("PART_PAID");
  return Number(live.total_price);
}

export async function payBookingFromWallet(bookingId: number): Promise<WalletResult> {
  const db = getDb();
  const row = await db
    .prepare(
      "SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.id = ?"
    )
    .get(bookingId) as BookingRow | undefined;
  if (!row) return refuse("BOOKING_NOT_FOUND");
  const booking = toBooking(row);

  if (!row.user_id) return refuse("NO_ACCOUNT_TO_CHARGE");
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  if (booking.paymentStatus === "paid") return refuse("ALREADY_PAID");

  const userId = row.user_id;
  // Where credit is per venue, a booking is paid from this venue's credit
  // first and then from any spendable anywhere — a line for each, so a refund
  // puts each part back where it came from.
  const venueId = creditScope() === "venue" ? (await getCourt(booking.courtId))?.venueId : undefined;
  try {
    const entryId = await db.transaction(async () => {
      // The price as it stands now, and the booking still standing: read here, not before the transaction.
      const price = await lockPayable(booking.id);
      if (await getWalletBalance(userId, venueId) < price) throw new Error("INSUFFICIENT");
      const charge = db.prepare(
        "INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, booking_id, venue_id) VALUES (?, ?, ?, ?, ?, ?)"
      );
      const reason = withPhrase(said("srv.wallet.booking", { code: booking.code }));
      let first: number | bigint | null = null;
      if (venueId === undefined) {
        first = (await charge.run(userId, -price, ...reason, booking.id, null)).lastInsertRowid;
      } else {
        const fromVenue = Math.min(Math.max(await potBalance(userId, venueId), 0), price);
        if (fromVenue > 0)
          first = (await charge.run(userId, -fromVenue, ...reason, booking.id, venueId)).lastInsertRowid;
        if (price - fromVenue > 0) {
          const id = (await charge.run(userId, -(price - fromVenue), ...reason, booking.id, null)).lastInsertRowid;
          first ??= id;
        }
      }
      if (!await claimPayment(booking.id, "credit")) throw new Error("RACED");
      return first!;
    })();

    return {
      ok: true,
      balance: await getWalletBalance(userId, venueId),
      entry: await walletEntryById(entryId),
    };
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT")
      return refuse("NOT_ENOUGH_CREDIT");
    if (err instanceof Error && err.message === "CANCELLED") return refuse("BOOKING_WAS_CANCELLED");
    if (err instanceof Error && err.message === "RACED") return refuse("ALREADY_PAID");
    if (err instanceof Error && err.message === "ON_ACCOUNT") return refuse("BOOKING_ON_ACCOUNT");
    if (err instanceof Error && err.message === "PART_PAID") return refuse("BOOKING_PART_PAID");
    throw err;
  }
}

/** What this booking took from stored credit, line by line — one per pot. */
async function walletChargesFor(
  bookingId: number
): Promise<{ user_id: number; amount: number; venue_id: number | null }[]> {
  return await getDb()
    .prepare(
      "SELECT user_id, amount, venue_id FROM wallet_entries WHERE booking_id = ? AND amount < 0 ORDER BY id"
    )
    .all(bookingId) as { user_id: number; amount: number; venue_id: number | null }[];
}

/** The credit a cancelled booking's own refund put back (not a withdrawn place's, a coach change's or a move's); 0 when none. */
export async function creditReturnedFor(bookingId: number): Promise<number> {
  const row = (await getDb()
    .prepare(
      "SELECT COALESCE(SUM(amount), 0) AS back FROM wallet_entries WHERE booking_id = ? AND amount > 0 AND withdrawal_id IS NULL AND coach_change_id IS NULL AND move_refund_id IS NULL"
    )
    .get(bookingId)) as { back: number } | undefined;
  return roundMoney(Number(row?.back ?? 0));
}

/**
 * Put a wallet-paid booking's money back when it is cancelled. Refunding twice
 * is refused, so a double cancellation cannot mint credit.
 */
export async function refundBookingToWallet(bookingId: number, share = 1): Promise<WalletResult> {
  const charges = await walletChargesFor(bookingId);
  if (charges.length === 0) return { ok: false, error: "This booking was not paid from credit." };

  const db = getDb();
  // Credit given back for a place taken off it (lib/place-withdrawals.ts), or for a cheaper coach (lib/lesson-coaches.ts), is not the booking's own refund.
  const refunded = await db
    .prepare("SELECT id FROM wallet_entries WHERE booking_id = ? AND amount > 0 AND withdrawal_id IS NULL AND coach_change_id IS NULL AND move_refund_id IS NULL")
    .get(bookingId);
  if (refunded) return { ok: false, error: "This booking has already been refunded." };

  const code = (await db.prepare("SELECT code FROM bookings WHERE id = ?").get(bookingId) as
    | { code: string }
    | undefined)?.code;
  const put = db.prepare(
    "INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, booking_id, venue_id) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const reason = withPhrase(code ? said("srv.wallet.refund", { code }) : said("srv.wallet.refundBooking"));
  const ids = await db.transaction(async () => {
    const made: number[] = [];
    for (const c of charges) {
      const back = roundMoney(-c.amount * share);
      if (back <= 0) continue;
      made.push(
        (await put.run(c.user_id, back, ...reason, bookingId, c.venue_id)).lastInsertRowid as number
      );
    }
    return made;
  })();
  // A late cancellation where the venue keeps it all: nothing goes back.
  if (ids.length === 0) return { ok: false, error: "Nothing to give back." };

  const venueId = charges.find((c) => c.venue_id !== null)?.venue_id ?? undefined;
  return {
    ok: true,
    balance: await getWalletBalance(charges[0].user_id, venueId),
    entry: await walletEntryById(ids[0]),
  };
}

/**
 * Give back what a cancelled booking was paid, by whichever way it was paid
 * (credit, a pass or online: one at most, so the others are no-ops): all of
 * it (`share` 1), or what is left after a venue keeps its fee for a late
 * cancellation.
 */
/** What follows a booking being cancelled however it was, for callers outside this module (a hold let go). */
export async function settleCancelled(bookingId: number): Promise<void> {
  await refundBooking(bookingId);
}

/** What a booking cancelled with an account being closed frees, to offer once that change is committed. */
export interface ErasedBookingFreed {
  bookingId: number;
  courtId: number;
  date: string;
  classId: number | null;
}

/**
 * One booking of an account being closed (lib/privacy.ts `eraseCustomer`),
 * inside its transaction: cancelled on the customer's own terms, as if they
 * had cancelled it themselves, through the one cancellation money path
 * (`refundBooking`: credit notes, what is owed back online, credit and pass
 * entries given back, shares owed to friends and players, a company
 * account's credit). Free up to the venue's cutoff; after it, the venue
 * keeps its late-cancellation fee, or, where it allows no late cancelling,
 * all of what was paid, the court being freed rather than left empty.
 * One already started (or with kit still out) stands, as an hour played:
 * nothing to refund, and its record keeps the hour and the price.
 * Null when it stands or was not confirmed.
 */
export async function cancelForErasure(bookingId: number): Promise<ErasedBookingFreed | null> {
  const db = getDb();
  const row = (await db
    .prepare("SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.id = ?")
    .get(bookingId)) as BookingRow | undefined;
  if (!row) return null;
  const booking = toBooking(row);
  if (booking.status !== "confirmed") return null;
  const zone = await courtZone(booking.courtId);
  if (isPastSlot(booking.date, booking.startHour, zone) || (await hasOpenHire(booking.id))) return null;
  const cutoff = await cancelCutoffForBooking(booking.id);
  const late = !isWithinCancelWindow(booking.date, booking.startHour, cutoff, zone);
  let keep = 0;
  // On the terms the booking was sold on (ADR 0069).
  if (late) keep = ((await bookingCancelTerms(booking.id))?.lateKeep ?? null) ?? 100;
  const done = await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'confirmed'").run(booking.id);
  if (done.changes !== 1) return null;
  await releaseBooking(booking.id);
  if (late) await db.prepare("UPDATE bookings SET late_cancelled = 1, late_kept_percent = ? WHERE id = ?").run(keep, booking.id);
  // As the customer's own cancellation: an opposing team paying half gets all of it back (lib/opponents.ts `lateCancelShares`).
  const shares = late ? await (await import("./opponents")).lateCancelShares(booking.id, (100 - keep) / 100) : { booker: 1, split: 1 };
  await refundBooking(booking.id, shares.booker, undefined, false, shares.split);
  // A counter payment is owed back at the counter, as for any cancellation by the customer (ADR 0074).
  await (await import("./counter-refunds")).oweCounterToCustomer(booking.id, shares.booker);
  return { bookingId: booking.id, courtId: booking.courtId, date: booking.date, classId: booking.classId ?? null };
}

/** A place freed by an account closed, offered to whoever has waited longest (after the erasure is committed). */
export async function offerErasedPlace(freed: ErasedBookingFreed): Promise<void> {
  if (freed.classId) await offerClassPlace(freed.classId);
  else await offerSlotPlace(freed.courtId, freed.date);
}

/** Is a payment page for this booking still open, unpaid, within the day a page lasts? */
export async function paymentPageOpen(bookingId: number): Promise<boolean> {
  return !!(await getDb()
    .prepare(
      `SELECT 1 FROM online_payments p JOIN online_payment_bookings pb ON pb.payment_id = p.id
        WHERE pb.booking_id = ? AND p.status = 'pending' AND p.purpose = 'booking'
          AND p.created_at > datetime('now', '-24 hours')`
    )
    .get(bookingId));
}

/**
 * The part of a paid booking's price still on it: all of it, less places taken
 * off while it was paid (lib/place-withdrawals.ts), what went back for a
 * cheaper coach (lib/lesson-coaches.ts) and what a manager took off the price
 * after it was paid (lib/price-adjustments.ts), whose money was settled then.
 * What a cancellation gives back is of this part only. The booking's own part,
 * that is: what was settled from a deposit is the deposit's (`depositGone`).
 */
export async function paidPartLeft(bookingId: number): Promise<number> {
  const row = (await getDb()
    .prepare(
      `SELECT (b.total_price - b.shares_paid)::float AS base,
              ((SELECT COALESCE(SUM(w.price - w.deposit_part), 0) FROM place_withdrawals w WHERE w.booking_id = b.id AND w.paid)
               + (SELECT COALESCE(SUM(l.refunded), 0) FROM lesson_coach_changes l WHERE l.booking_id = b.id AND l.paid)
               + (SELECT COALESCE(SUM(-a.delta), 0) FROM booking_price_adjustments a WHERE a.booking_id = b.id AND a.paid)
               + (SELECT COALESCE(SUM(ac.amount), 0) FROM account_credits ac WHERE ac.booking_id = b.id AND ac.for_adjustment)
               -- What went back when it was moved to a cheaper time (lib/move-money.ts).
               + (SELECT COALESCE(SUM(m.amount), 0) FROM booking_move_refunds m WHERE m.booking_id = b.id))::float AS gone
         FROM bookings b WHERE b.id = ?`
    )
    .get(bookingId)) as { base: number; gone: number } | undefined;
  if (!row || Number(row.gone) <= 0 || Number(row.base) <= 0) return 1;
  return Math.max(0, (Number(row.base) - Number(row.gone)) / Number(row.base));
}

/**
 * What places taken off a booking took of its deposit (lib/place-withdrawals.ts,
 * `place_withdrawals.deposit_part`): given back then, or kept on a late
 * withdrawal. A cancellation gives back only the deposit that is left.
 */
export async function depositGone(bookingId: number): Promise<number> {
  const row = (await getDb()
    .prepare("SELECT COALESCE(SUM(deposit_part), 0)::float AS gone FROM place_withdrawals WHERE booking_id = ?")
    .get(bookingId)) as { gone: number } | undefined;
  return roundMoney(Number(row?.gone ?? 0));
}

async function refundBooking(
  bookingId: number,
  share = 1,
  /** How a counter payment went back where not as it was paid: as stored credit (lib/counter-refunds.ts). */
  backAs?: string,
  /** A counter payment owed back, not yet handed back (lib/counter-refunds.ts `venueCancel`): its credit note is written when staff settle it. */
  counterOwed = false,
  /** What goes back of friends' or an opposing team's split shares: `share`, unless the booker cancelled late on an opposing team's half. */
  splitShare = share
): Promise<void> {
  // Places already taken off it while paid were settled then: only what is left goes back now.
  const left = await paidPartLeft(bookingId);
  const why = share < 1 ? "receipt.why.lateCancelled" : "receipt.why.cancelled";
  // On a company or school account's invoice already issued (lib/accounts.ts): the invoice stays as issued, and
  // what goes back is a credit note on the account against it, paid or not, as for one person taken off.
  const { creditAccountForCancellation } = await import("./accounts");
  // Otherwise a paid booking's receipt is reversed, whoever gives the money back and how.
  if (!counterOwed && !(await creditAccountForCancellation(bookingId, share * left, why))) await creditBooking(bookingId, why, share, left, backAs);
  await refundBookingToWallet(bookingId, share * left);
  // A pass's spends are each given back once: a place taken off already settled its own.
  await refundBookingToPass(bookingId, share);
  await noteOnlineRefundDue(bookingId, share, left);
  // A difference collected for a dearer coach is credited as the lesson is; one still owed no longer is.
  await (await import("./lesson-coaches")).coachChangesCancelled(bookingId, share);
  // Time added after it was paid, on receipts of their own: credited by the same share (lib/booking-extensions.ts).
  await (await import("./booking-extensions")).extensionsCancelled(bookingId, share, backAs);
  // Extras added after booking, on receipts of their own: credited by the same share (a player's in full), the unpaid no longer owed (lib/addon-purchases.ts).
  await (await import("./addon-purchases")).addonPurchasesCancelled(bookingId, share, backAs);
  // The customer never had the benefit, so a limited code is not poorer for it.
  await releasePromoUse(bookingId);
  // An open game on it goes too, and its players' shares are owed back.
  // Imported here, not at the top: lib/games.ts reads from this module.
  const { bookingCancelled } = await import("./games");
  await bookingCancelled(bookingId);
  // A booking looking for an opposing team stops looking; whoever asked or was matched is told (lib/opponents.ts).
  await (await import("./opponents")).opponentBookingCancelled(bookingId);
  // A ladder challenge that carried this booking no longer does; its players are told (lib/ladders.ts).
  await (await import("./ladders")).ladderBookingCancelled(bookingId);
  // Friends who paid a share of it are owed it back.
  const { splitCancelled } = await import("./splits");
  await splitCancelled(bookingId, splitShare);
}

/**
 * A booking paid online and then cancelled has money sitting in the venue's
 * gateway account that is not the venue's to keep. Nothing here can send it
 * back — a refund is made in the gateway — so the amount is written against
 * the payment, and the venue is shown what it owes until staff say it is done.
 */
async function noteOnlineRefundDue(
  bookingId: number,
  share = 1,
  /** The part of a paid booking's own price still on it (`paidPartLeft`); a deposit has its own (`depositGone`). */
  left = 1
): Promise<void> {
  // What places taken off it took of its deposit was settled then: only the deposit left goes back now.
  const gone = await depositGone(bookingId);
  // What the payment took for this booking, where it says; never more than it took in all.
  await getDb()
    .prepare(`
      UPDATE online_payments p
         SET refund_due = LEAST(p.amount, p.refund_due + ROUND(CASE WHEN p.deposit = 1
               THEN GREATEST(0, COALESCE((SELECT pb.amount FROM online_payment_bookings pb WHERE pb.payment_id = p.id AND pb.booking_id = ?),
                                         (SELECT total_price - shares_paid FROM bookings WHERE id = ?)) - ${Number(gone)}) * ${Number(share)}
               ELSE COALESCE(
               (SELECT pb.amount FROM online_payment_bookings pb WHERE pb.payment_id = p.id AND pb.booking_id = ?),
               (SELECT total_price - shares_paid FROM bookings WHERE id = ?)) * ${Number(share * left)} END, 2))
       WHERE p.status = 'paid'
         AND p.id IN (SELECT payment_id FROM online_payment_bookings WHERE booking_id = ?)
         -- Paid for online, or a deposit or other part paid on it (the rest was never paid online).
         AND (p.deposit = 1 OR EXISTS (SELECT 1 FROM bookings WHERE id = ? AND paid_via = 'online')
              OR EXISTS (SELECT 1 FROM receipts r WHERE r.source IN ('booking-part:' || ? || ':' || p.id, 'booking-paid:' || ? || ':' || p.id)))
    `)
    .run(bookingId, bookingId, bookingId, bookingId, bookingId, bookingId, bookingId, bookingId);
  const why = share < 1 ? "receipt.why.lateCancelled" : "receipt.why.cancelled";
  const code = ((await getDb().prepare("SELECT code FROM bookings WHERE id = ?").get(bookingId)) as { code: string } | undefined)?.code ?? String(bookingId);
  // A deposit's own receipt is credited for what goes back: this booking's part
  // of it, since one deposit can hold several bookings (a weekly series).
  const deposits = (await getDb()
    .prepare(
      `SELECT p.id, pb.amount::float AS amount FROM online_payments p JOIN online_payment_bookings pb ON pb.payment_id = p.id
        WHERE pb.booking_id = ? AND p.deposit = 1 AND p.status = 'paid'`
    )
    .all(bookingId)) as { id: number; amount: number | null }[];
  for (const d of deposits)
    await creditReceipt(
      `payment:${d.id}`,
      why,
      share,
      d.amount === null ? undefined : { key: code, amount: roundMoney(Math.max(0, Number(d.amount) - gone)) }
    );
  // So is a part paid online or at the counter before a share it counted on was handed back (lib/games.ts, unpayShare),
  // or the part a chargeback left (lib/payments.ts, disputeLost): each is this booking's alone. A counter part goes back
  // whole (less a late share), as the counter hands it back (lib/counter-refunds.ts `counterMoney`): places taken off
  // since came off the rest of the price.
  const parts = (await getDb()
    .prepare("SELECT source, total::float AS total FROM receipts WHERE kind = 'receipt' AND (source LIKE ? OR source LIKE ?)")
    .all(`booking-part:${bookingId}:%`, `booking-paid:${bookingId}:%`)) as { source: string; total: number }[];
  for (const p of parts)
    await creditReceipt(p.source, why, p.source.startsWith(`booking-part:${bookingId}:counter-`) ? share : share * left, { key: code, amount: Number(p.total) });
}

/* ---------------- Memberships ---------------- */

interface MembershipRow {
  id: number;
  code: string;
  venue_id: number;
  venue_name: string;
  holder_name: string;
  holder_phone: string;
  starts_on: string;
  expires_on: string;
  price: number;
  status: MembershipStatus;
  plan_id: number | null;
  tier_id?: number | null;
  tier_name?: string | null;
  tier_rate?: number | null;
  tier_ahead?: number | null;
  tier_scope?: BenefitScope | null;
  /** The benefits the term was sold with (migration 0337), and where they came from; none: read from the tier as it is. */
  benefits?: Partial<MembershipBenefits> | string | null;
  benefits_version?: number | null;
  benefits_source?: "sold" | "backfilled" | null;
  tier_version?: number | null;
  /** Its tier's classes included, read where the term has no snapshot (migration 0370). */
  tier_classes?: string | null;
  tier_classes_n?: number | null;
  tier_classes_acts?: string[] | string | null;
  holder_kind?: "customer" | "participant";
  holder_participant_id?: number | null;
  holder_participant_name?: string | null;
  covers?: { id: number; name: string }[] | string | null;
  suspensions?: MembershipSuspensionSummary[] | string | null;
  import_id?: number | null;
}

const MEMBERSHIP_SELECT = `
  SELECT m.id, m.code, m.venue_id, v.name AS venue_name, m.holder_name, m.holder_phone,
         m.starts_on, m.expires_on, m.price, m.status, m.plan_id,
         m.tier_id, t.name AS tier_name,
         -- The benefits the term was sold with (ADR 0071); a row with no snapshot reads its tier as it is.
         CASE WHEN m.benefits IS NULL THEN t.rate_percent ELSE (m.benefits->>'ratePercent')::int END AS tier_rate,
         CASE WHEN m.benefits IS NULL THEN t.ahead_days ELSE (m.benefits->>'aheadDays')::int END AS tier_ahead,
         COALESCE(m.benefits->>'scope', t.scope) AS tier_scope,
         m.benefits, m.benefits_version, m.benefits_source, t.version AS tier_version,
         t.classes_included AS tier_classes, t.classes_per_month AS tier_classes_n, t.classes_activities AS tier_classes_acts,
         m.holder_kind, m.holder_participant_id, hp.display_name AS holder_participant_name, m.import_id,
         (SELECT json_agg(json_build_object('id', cp.id, 'name', cp.display_name) ORDER BY cp.id)
            FROM membership_participants mp JOIN participants cp ON cp.id = mp.participant_id WHERE mp.membership_id = m.id) AS covers,
         (SELECT json_agg(json_build_object('id', s.id, 'from', s.starts_on, 'until', s.until_on, 'endsOn', s.ends_on, 'reason', s.reason,
                 'liftedAt', s.lifted_at, 'liftReason', s.lift_reason, 'extendedDays', s.extended_days) ORDER BY s.starts_on, s.id)
            FROM membership_suspensions s WHERE s.membership_id = m.id) AS suspensions
  FROM memberships m JOIN venues v ON v.id = m.venue_id
  LEFT JOIN membership_plans t ON t.id = m.tier_id
  LEFT JOIN participants hp ON hp.id = m.holder_participant_id
`;

/** The benefits a term carries, for staff to see (ADR 0071): its snapshot, or its tier as it is where it has none. */
function membershipBenefits(r: MembershipRow): Membership["benefits"] {
  const raw = typeof r.benefits === "string" ? (JSON.parse(r.benefits) as Partial<MembershipBenefits>) : r.benefits;
  const snap = raw ?? null;
  return {
    ratePercent: snap ? (snap.ratePercent ?? null) : (r.tier_rate ?? null),
    aheadDays: snap ? (snap.aheadDays ?? null) : (r.tier_ahead ?? null),
    scope: snap ? (snap.scope ?? "booking") : (r.tier_scope ?? "booking"),
    admitsEntry: snap?.admitsEntry === true,
    admitsEntrySport: snap?.admitsEntry === true ? (snap.admitsEntrySport ?? null) : null,
    extendOnSuspension: snap?.extendOnSuspension === true,
    // A snapshot taken before plans could include classes has none, as it was sold (migration 0370).
    classesIncluded: snap
      ? classesFromColumns(snap.classesIncluded?.kind, snap.classesIncluded?.perMonth, snap.classesIncluded?.activities)
      : classesFromColumns(r.tier_classes, r.tier_classes_n, r.tier_classes_acts),
    source: snap ? (r.benefits_source ?? "sold") : "live",
    version: r.benefits_version ?? null,
    tierVersion: r.tier_version ?? null,
  };
}

function toMembership(r: MembershipRow): Membership {
  const m: Membership = {
    id: r.id,
    code: r.code,
    venueId: r.venue_id,
    venueName: r.venue_name,
    holderName: r.holder_name,
    holderPhone: r.holder_phone,
    startsOn: r.starts_on,
    expiresOn: r.expires_on,
    price: r.price,
    status: r.status,
    online: r.plan_id !== null,
    tierId: r.tier_id ?? null,
    tierName: r.tier_name ?? null,
    ratePercent: r.tier_rate ?? null,
    aheadDays: r.tier_ahead ?? null,
    scope: r.tier_scope ?? "booking",
    benefits: membershipBenefits(r),
    // A participant's membership whose participant has gone covers nobody: -1, never the number's holder.
    holderParticipantId: r.holder_kind === "participant" ? (r.holder_participant_id ?? -1) : null,
    holderParticipantName: r.holder_kind === "participant" ? (r.holder_participant_name ?? null) : null,
    covers: (typeof r.covers === "string" ? (JSON.parse(r.covers) as { id: number; name: string }[]) : r.covers) ?? [],
    suspensions: ((typeof r.suspensions === "string" ? (JSON.parse(r.suspensions) as MembershipSuspensionSummary[]) : r.suspensions) ?? []).map((x) => ({
      ...x,
      liftedAt: x.liftedAt === null || x.liftedAt === undefined ? null : String(x.liftedAt),
      extendedDays: Number(x.extendedDays),
    })),
    // Brought across from the venue's old records (lib/customer-import.ts), not sold here.
    ...(r.import_id ? { broughtAcross: true as const } : {}),
  };
  const reason = membershipBlocked(m);
  return reason ? { ...m, unusableReason: englishOf(reason), unusablePhrase: reason } : m;
}

/** Why a membership is not giving member rates today. */
function membershipBlocked(m: Membership): StaffText | null {
  if (m.status === "void") return said("srv.unusable.membershipCancelled");
  const today = todayISO();
  if (today < m.startsOn) return said("srv.unusable.membershipStarts", { date: m.startsOn });
  if (today > m.expiresOn) return said("srv.unusable.membershipExpired", { date: m.expiresOn });
  return null;
}

/**
 * Is this phone number a live member of this venue on this date?
 *
 * A membership of one branch is a membership of every branch of the same
 * business: the member pays each branch's member rate, wherever they play.
 *
 * Membership is held against the phone number, not an account, so someone who
 * booked as a guest still gets their rate. The date checked is the booking's,
 * not today's: a membership that lapses before the session does not discount it.
 *
 * The number holder's own only: a participant's own membership sold on their
 * guardian's number is the participant's (`participantMembership`), and never
 * makes the number's holder a member (ADR 0025).
 */
export async function activeMembership(
  venueId: number,
  phone: string,
  onDate?: string
): Promise<Membership | null> {
  const digits = normalisePhone(phone);
  if (digits.length < 6) return null;
  const date = onDate ?? todayISO();
  const rows = await getDb()
    .prepare(
      `${MEMBERSHIP_SELECT} WHERE ${inSameBusiness("m.venue_id")} AND m.status = 'active' AND m.holder_kind = 'customer' AND phone_key(m.holder_phone) = phone_key(?)
         AND NOT ${suspendedOn("m")}`
    )
    .all(venueId, phone, date, date) as MembershipRow[];
  const match = rows.find(
    (r) =>
      normalisePhone(r.holder_phone) === digits &&
      r.starts_on <= date &&
      r.expires_on >= date
  );
  return match ? toMembership(match) : null;
}

/**
 * The live membership a participant has here on this date (ADR 0025): their
 * own (`holder_participant_id`), or a family membership that names them
 * (`membership_participants`). Never their guardian's own: a parent's
 * membership does not make a child a member unless it names the child.
 */
export async function participantMembership(venueId: number, participantId: number, onDate?: string): Promise<Membership | null> {
  const date = onDate ?? todayISO();
  const row = (await getDb()
    .prepare(
      `${MEMBERSHIP_SELECT} WHERE ${inSameBusiness("m.venue_id")} AND m.status = 'active' AND m.starts_on <= ? AND m.expires_on >= ?
         AND (m.holder_participant_id = ? OR EXISTS (SELECT 1 FROM membership_participants mp WHERE mp.membership_id = m.id AND mp.participant_id = ?))
         AND NOT ${suspendedOn("m")}
       ORDER BY COALESCE(m.holder_participant_id = ?, false) DESC, m.id LIMIT 1`
    )
    .get(venueId, date, date, participantId, participantId, date, date, participantId)) as MembershipRow | undefined;
  return row ? toMembership(row) : null;
}

/** Every membership a phone number holds, newest first. */
/** What this account holds. Keyed on the account, for the reason above. */
export async function listMembershipsFor(userId: number): Promise<Membership[]> {
  const rows = await getDb()
    .prepare(`${MEMBERSHIP_SELECT} WHERE m.user_id = ? ORDER BY m.id DESC`)
    .all(userId) as MembershipRow[];
  return rows.map(toMembership);
}

export async function listMembershipsForVenue(venueId: number, limit = 200): Promise<Membership[]> {
  const rows = await getDb()
    .prepare(`${MEMBERSHIP_SELECT} WHERE m.venue_id = ? ORDER BY m.id DESC LIMIT ?`)
    .all(venueId, Math.min(Math.max(limit, 1), 500)) as MembershipRow[];
  return rows.map(toMembership);
}

/** What the counter's membership list filters by (lib/list-search.ts). */
export const MEMBERSHIP_LIST_STATUSES = ["active", "lapsing", "upcoming", "expired", "cancelled"] as const;

/**
 * A venue's memberships found by code, holder's or covered person's name, or
 * the holder's number; by status (`lapsing`: running and ending within 30
 * days, soonest first); a page at a time, newest first (lib/list-search.ts).
 */
export async function searchMembershipsForVenue(venueId: number, query: ListQuery): Promise<Page<Membership>> {
  const today = todayISO();
  const match = textMatch(query.q, {
    codes: ["m.code"],
    names: ["m.holder_name", "hp.display_name", "(SELECT string_agg(cp.display_name, ' ') FROM membership_participants mp JOIN participants cp ON cp.id = mp.participant_id WHERE mp.membership_id = m.id)"],
    phones: ["m.holder_phone"],
  });
  const STATUS: Record<string, { sql: string; params: unknown[] }> = {
    active: { sql: "m.status = 'active' AND m.starts_on <= ? AND m.expires_on >= ?", params: [today, today] },
    lapsing: { sql: "m.status = 'active' AND m.starts_on <= ? AND m.expires_on BETWEEN ? AND ?", params: [today, today, addDays(today, LAPSING_DAYS)] },
    upcoming: { sql: "m.status = 'active' AND m.starts_on > ?", params: [today] },
    expired: { sql: "m.status = 'active' AND m.expires_on < ?", params: [today] },
    cancelled: { sql: "m.status = 'void'", params: [] },
  };
  const status = query.status ? STATUS[query.status] : { sql: "TRUE", params: [] };
  const rows = (await getDb()
    .prepare(
      `${MEMBERSHIP_SELECT} WHERE m.venue_id = ? AND ${match.sql} AND ${status.sql}
        ORDER BY ${query.status === "lapsing" ? "m.expires_on, m.id" : "m.id DESC"} ${pageSql(query.page)}`
    )
    .all(venueId, ...match.params, ...status.params)) as MembershipRow[];
  const page = paged(rows, query.page);
  return { ...page, items: page.items.map(toMembership) };
}

export async function membershipById(id: number): Promise<Membership | null> {
  const row = await getDb().prepare(`${MEMBERSHIP_SELECT} WHERE m.id = ?`).get(id) as
    | MembershipRow
    | undefined;
  return row ? toMembership(row) : null;
}

export type MembershipResult =
  | { ok: true; membership: Membership }
  | Refusal;

/** Sell a membership, at the counter or (with no `adminId`) once paid for online. */
export async function sellMembership(input: {
  venueId: number;
  holderName: string;
  holderPhone: string;
  startsOn: string;
  expiresOn: string;
  price: number;
  /** Absent when it was bought online. */
  adminId?: number;
  userId?: number;
  planId?: number;
  /** The plan whose benefits it carries, sold at the counter (bought online, it is `planId`). */
  tierId?: number;
  /** How it was paid, for its receipt: "Online (Stripe)". At the counter when staff sell it. */
  paidVia?: string;
  /**
   * A participant's own membership, sold on their guardian's number (a child's
   * swim-club membership): the caller checked the venue knows them with a
   * guardian on `holderPhone`. It is theirs alone (ADR 0025).
   */
  holderParticipantId?: number | null;
  /** A family membership: the participants it covers besides its holder, checked by the caller as above. */
  covers?: number[];
  /** A price or term other than the plan's, or no plan: a manager's, with the reason (lib/counter-prices.ts), kept with the sale. */
  priceOverride?: CounterPriceOverride | null;
  /** Internal automatic-renewal settlement only: the protected terms to sell. */
  renewalBenefits?: { benefits: MembershipBenefits; version: number | null };
}): Promise<MembershipResult> {
  const covers = [...new Set(input.covers ?? [])];
  if (input.holderParticipantId && covers.includes(input.holderParticipantId))
    return { ok: false, error: "The holder is covered by their own membership already." };
  if (covers.length > MAX_MEMBERSHIP_COVERS) return { ok: false, error: `A family membership covers up to ${MAX_MEMBERSHIP_COVERS} people besides its holder.` };
  return withTransaction(async () => {
    const db = getDb();
    if (!await db.prepare("SELECT id FROM venues WHERE id = ?").get(input.venueId))
      return refuse("VENUE_NOT_FOUND");

    const holderName = input.holderName.trim();
    const holderPhone = input.holderPhone.trim();
    if (holderName.length < 2 || holderPhone.length < 6)
      return { ok: false, error: "A holder name and phone number are required." };
    if (!isAmount(input.price))
      return { ok: false, error: `Price must be ${money(0)} or more, to the ${region().currency.minor}.` };
    if (!isValidDateString(input.startsOn) || !isValidDateString(input.expiresOn))
      return { ok: false, error: "Invalid dates." };
    if (input.expiresOn < input.startsOn)
      return { ok: false, error: "The end date is before the start date." };
    if (input.expiresOn < todayISO())
      return { ok: false, error: "That membership would already have expired." };
    if (input.expiresOn > addDays(todayISO(), MAX_MEMBERSHIP_MONTHS * 31))
      return {
        ok: false,
        error: `A membership may not run more than ${MAX_MEMBERSHIP_MONTHS} months.`,
      };

    // Overlapping memberships would make "which rate?" ambiguous — at one
    // venue, or anywhere in its business, where one membership covers all.
    // One holder's: the number's holder's own, or one participant's own.
    const participantHolder = input.holderParticipantId ?? null;
    const clash = (
      await db
        .prepare(`${MEMBERSHIP_SELECT} WHERE ${inSameBusiness("m.venue_id")} AND m.status = 'active'`)
        .all(input.venueId) as MembershipRow[]
    ).find(
      (r) =>
        (participantHolder === null
          ? (r.holder_kind ?? "customer") === "customer" && normalisePhone(r.holder_phone) === normalisePhone(holderPhone)
          : r.holder_participant_id === participantHolder) &&
        r.starts_on <= input.expiresOn &&
        r.expires_on >= input.startsOn
    );
    if (clash)
      return {
        ok: false,
        error: participantHolder !== null
          ? `${clash.holder_participant_name ?? "That person"} already has a membership until ${clash.expires_on}.`
          : clash.venue_id === input.venueId
            ? `That number already has a membership here until ${clash.expires_on}.`
            : `That number already has a membership at ${clash.venue_name}, which covers this venue too, until ${clash.expires_on}.`,
      };
    // Nobody covered twice, the same rule as buying online (lib/membership-purchases.ts `coveredUntil`): the
    // participant it is for, or a dependant it covers, already holding or covered by a membership for any of these
    // days. Two sales naming one person at once: the transaction is serializable, so the second sees the first.
    const named = [...(participantHolder !== null ? [participantHolder] : []), ...covers];
    if (named.length > 0) {
      const { coveredUntil } = await import("./membership-purchases");
      for (const id of named) {
        const until = await coveredUntil(input.venueId, id, input.startsOn, input.expiresOn);
        if (!until) continue;
        const who = ((await db.prepare("SELECT display_name FROM participants WHERE id = ?").get(id)) as { display_name: string } | undefined)?.display_name ?? "That person";
        return { ok: false, error: `${who} is already a member here until ${until}.` };
      }
    }

    // The benefits it is sold with, from its tier as it is now (ADR 0071): a later edit of the tier does not change this
    // term, and a renewal, sold when its charge comes in, takes the tier as it is then.
    const tierId = input.tierId ?? input.planId ?? null;
    const { benefitsOf, PLAIN_BENEFITS, planById } = await import("./membership-plans");
    const tier = tierId === null ? null : await planById(tierId, { retired: true });
    const info = await db
      .prepare(`
        INSERT INTO memberships (code, venue_id, holder_name, holder_phone, user_id,
                                 starts_on, expires_on, price, admin_id, plan_id, tier_id, holder_kind, holder_participant_id,
                                 benefits, benefits_version, benefits_source, sold_until)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, 'sold', ?)
      `)
      .run(
        randomCode("MB-"), input.venueId, holderName, holderPhone, input.userId ?? null,
        input.startsOn, input.expiresOn, input.price, input.adminId ?? null, input.planId ?? null,
        tierId,
        participantHolder === null ? "customer" : "participant", participantHolder,
        JSON.stringify(input.renewalBenefits?.benefits ?? (tier ? benefitsOf(tier) : PLAIN_BENEFITS)), input.renewalBenefits ? input.renewalBenefits.version : (tier?.version ?? null),
        // The term as sold: days given back or a suspension's extension move `expires_on`, never the months it was sold for (lib/membership-refunds.ts).
        input.expiresOn
      );
    // The dependants a family membership covers, named as it is sold.
    for (const participantId of covers) {
      await db
        .prepare("INSERT INTO membership_participants (membership_id, participant_id, added_by_admin_id) VALUES (?, ?, ?)")
        .run(info.lastInsertRowid, participantId, input.adminId ?? null);
      // Who it covered when (migration 0192; lib/membership-purchases.ts): named from the sale on.
      await db
        .prepare("INSERT INTO membership_cover_changes (membership_id, participant_id, change, by_user_id, by_admin_id) VALUES (?, ?, 'named', ?, ?)")
        .run(info.lastInsertRowid, participantId, input.adminId ? null : (input.userId ?? null), input.adminId ?? null);
    }
    // A suspension of the holder's term before, in force when this one starts, carries on to it (lib/membership-suspensions.ts).
    const { carrySuspensions } = await import("./membership-suspensions");
    await carrySuspensions(Number(info.lastInsertRowid));
    const membership = (await membershipById(Number(info.lastInsertRowid)))!;
    // A manager's price or term, kept with the sale in its transaction (lib/counter-prices.ts).
    if (input.priceOverride) await recordPriceOverride("membership", membership.id, input.venueId, input.price, input.priceOverride);
    await issueReceipt({
      source: `membership:${membership.id}`,
      venueId: input.venueId,
      userId: input.userId ?? null,
      name: holderName,
      phone: holderPhone,
      // Whom it is for, where that is not the number's holder alone: the participant's own, or the family it covers.
      // Their names are kept apart from the words (`Line.who`), so retention and erasure clear them (lib/receipt-names.ts).
      lines: [
        membership.holderParticipantId !== null || (membership.covers ?? []).length > 0
          ? {
              ...saidLine(said("srv.mbo.line", { code: membership.code, who: WHO, from: input.startsOn, to: input.expiresOn }), input.price),
              who: [
                membership.holderParticipantId !== null ? (membership.holderParticipantName ?? "") : holderName,
                ...(membership.covers ?? []).map((c) => c.name),
              ],
            }
          : saidLine(said("srv.line.membership", { code: membership.code, from: input.startsOn, to: input.expiresOn }), input.price),
      ],
      paidVia: input.paidVia ?? "At the counter",
      taxable: true,
    });
    return { ok: true, membership };
  });
}

/**
 * Cancel a membership. Bookings already made keep the price they were given;
 * those from today on at a members-only venue that it no longer covers are
 * flagged for staff, never cancelled (lib/membership-flags.ts): `flagged`
 * says how many. Voiding is not a refund: what goes back is the manager's
 * choice (lib/membership-refunds.ts): `nothing` (the default; the sale stays
 * sold, no credit note), its `unused` whole months, or `all` of it (`refund:
 * true` is `all`). Its receipt is credited for that much (`refunded`), and
 * money taken at the counter is written as owed back there; the caller owes
 * back what an online payment took (lib/payments.ts `oweBackMembership`).
 * What it already gave (member prices on bookings made, classes included) is
 * not taken back.
 */
export async function voidMembership(
  id: number,
  opts: {
    refund?: boolean;
    giveBack?: "nothing" | "unused" | "all";
    /** The day its unused months are counted from: today, unless a venue closing for good stops it at its closing date (ADR 0093). */
    asOf?: string;
  } = {}
): Promise<MembershipResult & { flagged?: number; refunded?: number; months?: number; unusedMonths?: number }> {
  return withTransaction(async () => {
    const m = await membershipById(id);
    if (!m) return { ok: false as const, error: "Membership not found." };
    if (m.status === "void") return { ok: false as const, error: "This membership is already cancelled." };
    const giveBack = opts.giveBack ?? (opts.refund ? "all" : "nothing");
    // Worked out before it is voided, on the day it is cancelled.
    const { membershipRefundQuote } = await import("./membership-refunds");
    const quote = giveBack === "nothing" ? null : await membershipRefundQuote(id, opts.asOf);
    await getDb().prepare("UPDATE memberships SET status = 'void' WHERE id = ?").run(id);
    let refunded: number | undefined;
    if (quote) {
      const amount = quote.amounts[giveBack];
      const note =
        amount <= 0
          ? null
          : giveBack === "all" || amount >= quote.paid
            ? await creditReceipt(`membership:${id}`, "receipt.why.voided")
            : await creditReceipt(`membership:${id}`, "receipt.why.voided", 1, {
                key: "unused",
                amount,
                text: `${quote.unusedMonths} of ${quote.months} months unused`,
              });
      refunded = note?.total ?? 0;
      // Not cash paid until somebody hands it back: written as owed back at the counter (lib/entry-fee-refunds.ts, ADR 0068).
      if (note) await (await import("./entry-fee-refunds")).oweCounterRefund(note, { membershipId: id });
    }
    const { flagAfterMembershipLoss } = await import("./membership-flags");
    const flagged = await flagAfterMembershipLoss(id, "cancelled");
    return {
      ok: true as const,
      membership: (await membershipById(id))!,
      flagged,
      ...(refunded !== undefined ? { refunded, months: quote!.months, unusedMonths: quote!.unusedMonths } : {}),
    };
  });
}

/** The most days a membership can be given back at once. */
export const MAX_MEMBERSHIP_EXTENSION_DAYS = 90;

/**
 * Days given back on a membership: somebody injured, away, or shut out by a
 * long closure. Its end moves later; nothing is charged. Staff do it, and it
 * is logged; a membership already over cannot be brought back this way.
 */
export async function extendMembership(id: number, days: number): Promise<MembershipResult> {
  if (!Number.isInteger(days) || days < 1 || days > MAX_MEMBERSHIP_EXTENSION_DAYS)
    return { ok: false, error: `Give back 1 to ${MAX_MEMBERSHIP_EXTENSION_DAYS} days.` };
  return withTransaction(async () => {
    const m = await membershipById(id);
    if (!m) return { ok: false, error: "Membership not found." };
    if (m.status === "void") return { ok: false, error: "This membership is cancelled." };
    if (m.expiresOn < todayISO()) return { ok: false, error: "This membership has already ended. Sell a new one instead." };
    // Never into the holder's next term (or one covering somebody this covers): two live terms would price the same days twice and
    // leave "which tier applies" to chance. Refused, as a suspension's extension is (lib/membership-suspensions.ts), with how many days fit.
    const until = addDays(m.expiresOn, days);
    const later = await termAfter(id, until);
    if (later) {
      const fits = Math.max(0, Math.round((Date.parse(`${later.startsOn}T00:00:00Z`) - Date.parse(`${m.expiresOn}T00:00:00Z`)) / 86_400_000) - 1);
      return refuse(fits > 0 ? "FX8_EXTEND_INTO_NEXT" : "FX8_EXTEND_NEXT_FOLLOWS", { code: later.code, date: later.startsOn, max: fits });
    }
    await getDb().prepare("UPDATE memberships SET expires_on = ? WHERE id = ?").run(until, id);
    return { ok: true, membership: (await membershipById(id))! };
  });
}

/* ---------------- Promo codes ---------------- */

interface PromoRow {
  id: number;
  code: string;
  venue_id: number;
  venue_name: string;
  sport: Sport | null;
  description: string;
  kind: PromoKind;
  value: number;
  min_hours: number;
  valid_from: string;
  valid_to: string;
  max_uses: number | null;
  max_per_customer: number | null;
  status: PromoStatus;
  used: number;
  combinable: boolean | null;
  days: string | null;
  from_min: number | null;
  until_min: number | null;
  first_time: boolean | null;
  branches: string | { id: number; name: string }[] | null;
}

const PROMO_SELECT = `
  SELECT p.id, p.code, p.venue_id, v.name AS venue_name, p.sport, p.description,
         p.kind, p.value, p.min_hours, p.valid_from, p.valid_to, p.max_uses, p.max_per_customer, p.status, p.combinable,
         p.days, p.from_min, p.until_min, p.first_time,
         (SELECT json_agg(json_build_object('id', bv.id, 'name', bv.name) ORDER BY bv.name, bv.id)
            FROM promo_code_branches pb JOIN venues bv ON bv.id = pb.venue_id WHERE pb.promo_id = p.id) AS branches,
         (SELECT COUNT(*) FROM promo_uses u WHERE u.promo_id = p.id) AS used
  FROM promo_codes p JOIN venues v ON v.id = p.venue_id
`;

/** A code good at this venue: its own, or one of another branch of the business that names this one (`promo_code_branches`). */
const PROMO_AT_VENUE = "(p.venue_id = ? OR EXISTS (SELECT 1 FROM promo_code_branches pb WHERE pb.promo_id = p.id AND pb.venue_id = ?))";

function toPromo(r: PromoRow): PromoCode {
  const promo: PromoCode = {
    id: r.id,
    code: r.code,
    venueId: r.venue_id,
    venueName: r.venue_name,
    sport: r.sport,
    description: r.description,
    kind: r.kind,
    value: r.value,
    minHours: r.min_hours,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    maxUses: r.max_uses,
    maxPerCustomer: r.max_per_customer,
    used: r.used,
    status: r.status,
    combinable: r.combinable === true,
    days: r.days === null || r.days === undefined ? null : r.days.split(",").filter(Boolean).map(Number),
    fromMin: r.from_min ?? null,
    untilMin: r.until_min ?? null,
    firstTime: r.first_time === true,
    branches: (typeof r.branches === "string" ? (JSON.parse(r.branches) as { id: number; name: string }[]) : (r.branches ?? [])).map((b) => ({ id: Number(b.id), name: b.name })),
  };
  const reason = promoBlocked(promo);
  return reason ? { ...promo, unusableReason: englishOf(reason), unusablePhrase: reason } : promo;
}

/** Why a code is dead regardless of which booking it is put against. */
function promoBlocked(p: PromoCode): StaffText | null {
  if (p.status === "void") return said("srv.unusable.codeWithdrawn");
  if (p.maxUses !== null && p.used >= p.maxUses) return said("srv.unusable.codeClaimed");
  if (p.validTo < todayISO()) return said("srv.unusable.codeRanOut", { date: p.validTo });
  return null;
}

const promoBlockedReason = (p: PromoCode): string | null => {
  const reason = promoBlocked(p);
  return reason && englishOf(reason);
};

/**
 * The code by this name good at this venue: its own, or another branch's that names this one. A name is unique among the
 * codes good at any one venue (`createPromoCode` checks every venue a new code covers); the venue's own comes first.
 */
export async function getPromoCode(venueId: number, code: string): Promise<PromoCode | null> {
  const row = await getDb()
    .prepare(`${PROMO_SELECT} WHERE ${PROMO_AT_VENUE} AND UPPER(p.code) = UPPER(?) ORDER BY (p.venue_id = ?) DESC, p.id LIMIT 1`)
    .get(venueId, venueId, code.trim(), venueId) as PromoRow | undefined;
  return row ? toPromo(row) : null;
}

/** The codes good at this venue: its own, and other branches' that name it (each says whose it is). */
export async function listPromoCodes(venueId: number): Promise<PromoCode[]> {
  const rows = await getDb()
    .prepare(`${PROMO_SELECT} WHERE ${PROMO_AT_VENUE} ORDER BY p.id DESC`)
    .all(venueId, venueId) as PromoRow[];
  return rows.map(toPromo);
}

export type PromoEditResult = { ok: true; promo: PromoCode } | Refusal;

export async function createPromoCode(input: {
  venueId: number;
  code: string;
  description: string;
  kind: PromoKind;
  value: number;
  sport?: Sport | null;
  minHours?: number;
  validFrom: string;
  validTo: string;
  maxUses?: number | null;
  maxPerCustomer?: number | null;
  /** May go on a booking with a concession price, where the venue allows discounts together (lib/discounts.ts). */
  combinable?: boolean;
  /** Only for bookings on these weekdays (0 Sunday), by the venue's business day; null or absent, any day. */
  days?: number[] | null;
  /** Only for bookings wholly within these minutes of the day, in the venue's time (an end past 1440 is the next morning); null, all day. */
  fromMin?: number | null;
  untilMin?: number | null;
  /** Only for a customer's first booking in the code's scope (`firstTimeRefusal`). */
  firstTime?: boolean;
  /** Other branches of the same business where the code is also good. */
  branchIds?: number[];
  adminId: number;
}): Promise<PromoEditResult> {
  try {
    return await withTransaction(async () => {
    const db = getDb();
    if (!await db.prepare("SELECT id FROM venues WHERE id = ?").get(input.venueId))
      return refuse("VENUE_NOT_FOUND");

    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z0-9-]{3,20}$/.test(code))
      return { ok: false, error: "A code is 3–20 letters, digits or dashes." };
    if (input.description.trim().length < 3)
      return { ok: false, error: "Describe what the code is for." };
    if (input.kind !== "percent" && input.kind !== "amount")
      return { ok: false, error: "Unknown discount type." };
    if (!Number.isInteger(input.value) || input.value < 1)
      return { ok: false, error: "The discount must be a whole number above zero." };
    if (input.kind === "percent" && input.value > MAX_PROMO_PERCENT)
      return { ok: false, error: `A percentage cannot exceed ${MAX_PROMO_PERCENT}.` };
    if (input.kind === "amount" && input.value > MAX_PROMO_AMOUNT)
      return { ok: false, error: `A fixed discount cannot exceed ${money(MAX_PROMO_AMOUNT)}.` };

    const minHours = input.minHours ?? 1;
    if (!Number.isInteger(minHours) || minHours < 1 || minHours > MAX_HOURS_PER_BOOKING)
      return { ok: false, error: `Minimum hours must be 1–${MAX_HOURS_PER_BOOKING}.` };
    if (!isValidDateString(input.validFrom) || !isValidDateString(input.validTo))
      return { ok: false, error: "Invalid dates." };
    if (input.validTo < input.validFrom)
      return { ok: false, error: "The end date is before the start date." };
    if (input.maxUses !== undefined && input.maxUses !== null &&
        (!Number.isInteger(input.maxUses) || input.maxUses < 1))
      return { ok: false, error: "A usage limit must be a whole number above zero." };
    if (input.maxPerCustomer !== undefined && input.maxPerCustomer !== null &&
        (!Number.isInteger(input.maxPerCustomer) || input.maxPerCustomer < 1))
      return { ok: false, error: "A limit per customer must be a whole number above zero." };
    const window = readPromoWindow(input);
    if (!window.ok) return window;
    if (input.sport && !(await isActivity(input.sport)))
      return refuse("UNKNOWN_SPORT");
    if (input.sport) {
      const has = await db
        .prepare(`SELECT 1 FROM courts c WHERE c.venue_id = ? AND ${offersSql()} LIMIT 1`)
        .get(input.venueId, input.sport);
      if (!has) return { ok: false, error: "That venue has no courts for that sport." };
    }
    // Other branches: of the same business, each once, never the venue itself.
    const branchIds = [...new Set(input.branchIds ?? [])];
    if (branchIds.some((b) => !Number.isInteger(b) || b <= 0 || b === input.venueId))
      return { ok: false, error: "Choose other branches of this business." };
    for (const b of branchIds) if (!(await sameBusiness(input.venueId, b))) return { ok: false, error: "A code can cover only branches of the same business." };
    // One code by a name at any venue it is good at: here and at each branch named.
    for (const at of [input.venueId, ...branchIds]) {
      const there = await getPromoCode(at, code);
      if (there) return { ok: false, error: at === input.venueId ? `${code} already exists at this venue.` : `${code} already exists at another branch it would cover.` };
    }

    const info = await db
      .prepare(`
        INSERT INTO promo_codes (code, venue_id, sport, description, kind, value,
                                 min_hours, valid_from, valid_to, max_uses, max_per_customer, admin_id, combinable,
                                 days, from_min, until_min, first_time)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        code, input.venueId, input.sport ?? null, input.description.trim(), input.kind,
        input.value, minHours, input.validFrom, input.validTo, input.maxUses ?? null, input.maxPerCustomer ?? null, input.adminId,
        input.combinable === true,
        window.days === null ? null : window.days.join(","), window.fromMin, window.untilMin, input.firstTime === true
      );
    const id = Number(info.lastInsertRowid);
    for (const b of branchIds.sort((a, b) => a - b)) await db.prepare("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES (?, ?)").run(id, b);
    return { ok: true, promo: (await promoById(id))! };
    });
  } catch (err) {
    // A racing creation can win after the friendly pre-check. The database
    // reservation rejects the loser and the entire transaction is rolled back.
    const e = err as { code?: string; constraint?: string; message?: string } | null;
    if (e?.code === "23505" && (isUniqueViolation(err, "promo_venue_names") ||
        isUniqueViolation(err, "promo_codes") || `${e.constraint ?? ""} ${e.message ?? ""}`.includes("promo_venue_names_pkey"))) {
      const code = input.code.trim().toUpperCase();
      if (await getPromoCode(input.venueId, code)) return { ok: false, error: `${code} already exists at this venue.` };
      return { ok: false, error: `${code} already exists at another branch it would cover.` };
    }
    throw err;
  }
}

/**
 * The weekdays and hours a code is limited to, checked: days a set of 0–6 (all seven, or none given, is any day),
 * hours both or neither, the start within the day and the end after it, up to a day later (past midnight, as peak
 * hours run).
 */
function readPromoWindow(input: { days?: unknown; fromMin?: unknown; untilMin?: unknown }):
  | { ok: true; days: number[] | null; fromMin: number | null; untilMin: number | null }
  | { ok: false; error: string } {
  let days: number[] | null = null;
  if (input.days !== undefined && input.days !== null) {
    if (!Array.isArray(input.days) || input.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
      return { ok: false, error: "Days are 0 (Sunday) to 6 (Saturday)." };
    const set = [...new Set(input.days as number[])].sort((a, b) => a - b);
    if (set.length === 0) return { ok: false, error: "Pick at least one day, or leave the days out for any day." };
    days = set.length === 7 ? null : set;
  }
  const from = input.fromMin ?? null;
  const until = input.untilMin ?? null;
  if ((from === null) !== (until === null)) return { ok: false, error: "Give both times of day, or neither." };
  if (from !== null && until !== null) {
    if (!Number.isInteger(from) || !Number.isInteger(until)) return { ok: false, error: "Times of day are whole minutes." };
    const f = from as number;
    const u = until as number;
    if (f < 0 || f >= 1440 || u <= f || u > f + 1440) return { ok: false, error: "The end time must be after the start time, within a day of it." };
    if (f === 0 && u === 1440) return { ok: true, days, fromMin: null, untilMin: null };
  }
  return { ok: true, days, fromMin: from as number | null, untilMin: until as number | null };
}

/**
 * Why a code does not cover a booking at this time, if it does not: a weekday it is not for (by the venue's
 * business day), or time outside its hours. The whole booking must lie within them.
 */
function promoWindowRefusal(promo: PromoCode, date: string, span: Span | null): Refusal | null {
  if (promo.days && promo.days.length > 0 && !promo.days.includes(dayOfWeek(date))) return refuse("PROMO_OFF_DAY");
  if (promo.fromMin !== null && promo.fromMin !== undefined && promo.untilMin !== null && promo.untilMin !== undefined) {
    // Not said when: refused, rather than given on a time nobody checked.
    if (!span || span.start < promo.fromMin || span.end > promo.untilMin)
      return refuse("PROMO_OFF_HOURS", { from: clockOf(promo.fromMin), until: clockOf(promo.untilMin) });
  }
  return null;
}

export async function promoById(id: number): Promise<PromoCode | null> {
  const row = await getDb().prepare(`${PROMO_SELECT} WHERE p.id = ?`).get(id) as PromoRow | undefined;
  return row ? toPromo(row) : null;
}

/** Withdraw a code. Discounts already given stand. */
export async function voidPromoCode(id: number): Promise<PromoEditResult> {
  return withTransaction(async () => {
    const promo = await promoById(id);
    if (!promo) return { ok: false, error: "Code not found." };
    if (promo.status === "void") return { ok: false, error: "This code is already withdrawn." };
    await getDb().prepare("UPDATE promo_codes SET status = 'void' WHERE id = ?").run(id);
    return { ok: true, promo: (await promoById(id))! };
  });
}

export type PromoQuote =
  | { ok: true; promo: PromoCode; discount: number }
  | Refusal;

/**
 * Who a code is checked for: the signed-in account (null for a guest, the counter or a venue's API key) and the number
 * booked with, and the bookings of this same request (the booking itself, its weekly series, its several courts), which
 * are not earlier bookings.
 */
export interface PromoCustomer {
  userId: number | null;
  phone: string | null;
  bookingId?: number;
  seriesCode?: string | null;
  groupCode?: string | null;
}

/**
 * Where a first-time code's "first" is judged, and the key its one use per account is held by (`promo_uses.first_key`,
 * migration 0400): its venue alone, or every branch of the business for a code that covers other branches.
 */
async function firstTimeScope(promo: PromoCode, userId: number): Promise<{ venues: string; param: number; key: string }> {
  if ((promo.branches ?? []).length === 0) return { venues: "= ?", param: promo.venueId, key: `v${promo.venueId}:u${userId}` };
  const b = (await getDb().prepare("SELECT business_id FROM venues WHERE id = ?").get(promo.venueId)) as { business_id: number | null } | undefined;
  return {
    venues: "IN (SELECT id FROM venues WHERE COALESCE(business_id, -id) = (SELECT COALESCE(business_id, -id) FROM venues WHERE id = ?))",
    param: promo.venueId,
    key: b?.business_id ? `b${b.business_id}:u${userId}` : `v${promo.venueId}:u${userId}`,
  };
}

/**
 * Why a first-time code does not go to this customer, or null where it does. "First time" (decided 12 December 2026,
 * docs/features/pricing.md#first-time-codes): a signed-in account (never a number typed without one) that has, in the
 * code's scope, no booking that is not cancelled, apart from those of this same request, and no pass or membership
 * that is not void, by the account or with its number or the number booked with; and that has not taken a first-time
 * discount there already (one, whichever code). Checked before booking and again in the claim's transaction, where the
 * unique `first_key` decides between two requests at once.
 */
export async function firstTimeRefusal(promo: PromoCode, customer: PromoCustomer | null): Promise<Refusal | null> {
  if (!promo.firstTime) return null;
  if (!customer || customer.userId === null) return refuse("PROMO_FIRST_TIME_SIGN_IN");
  const scope = await firstTimeScope(promo, customer.userId);
  const db = getDb();
  // The number booked with and the account's own, as phone keys; none (a key of no digits) matches nothing.
  const phones = `(NULLIF(phone_key(?), ''), (SELECT NULLIF(phone_key(u.phone), '') FROM users u WHERE u.id = ?))`;
  const before = await db
    .prepare(
      `SELECT 1 FROM bookings b JOIN courts c ON c.id = b.court_id
        WHERE c.venue_id ${scope.venues} AND b.status <> 'cancelled'
          AND (b.user_id = ? OR b.phone_key IN ${phones}
            OR EXISTS (SELECT 1 FROM booking_participants bp JOIN participants p ON p.id = bp.participant_id
                        WHERE bp.booking_id = b.id AND bp.takes_part_as = 'participant' AND p.linked_user_id = ?))
          AND b.id <> ? AND (b.series_code IS NULL OR b.series_code <> ?) AND (b.group_code IS NULL OR b.group_code <> ?)
       UNION ALL
       SELECT 1 FROM passes x WHERE x.venue_id ${scope.venues} AND x.status <> 'void' AND (x.user_id = ? OR phone_key(x.holder_phone) IN ${phones})
       UNION ALL
       SELECT 1 FROM memberships m WHERE m.venue_id ${scope.venues} AND m.status <> 'void' AND (m.user_id = ? OR phone_key(m.holder_phone) IN ${phones})
       LIMIT 1`
    )
    .get(
      scope.param, customer.userId, customer.phone ?? "", customer.userId, customer.userId, customer.bookingId ?? 0, customer.seriesCode ?? "", customer.groupCode ?? "",
      scope.param, customer.userId, customer.phone ?? "", customer.userId,
      scope.param, customer.userId, customer.phone ?? "", customer.userId
    );
  if (before) return refuse("PROMO_FIRST_TIME_ONLY");
  // Taken already: by another week of this same weekly booking, or another court of it (the earlier check skips those).
  if (await db.prepare("SELECT 1 FROM promo_uses WHERE first_key = ? AND booking_id <> ?").get(scope.key, customer.bookingId ?? 0))
    return refuse("PROMO_FIRST_TIME_ONCE");
  return null;
}

/** How many bookings this number has used a code on (its limit per customer counts them so, however typed). */
async function promoUsesByPhone(promoId: number, phone: string): Promise<number> {
  const mine = (await getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM promo_uses u JOIN bookings b ON b.id = u.booking_id
        WHERE u.promo_id = ? AND b.phone_key = phone_key(?) AND b.status = 'confirmed'`
    )
    .get(promoId, phone)) as { n: number | string };
  return Number(mine.n);
}

/**
 * What a code would take off this particular booking, without claiming it.
 * The quote is advisory: the use count is only binding inside applyPromo().
 * With the customer it is for (`customer`), a first-time code is checked for them, and a signed-in customer's own uses
 * against the code's limit per customer.
 */
export async function quotePromo(input: {
  venueId: number;
  code: string;
  sport: Sport;
  date: string;
  hours: number;
  /** The minutes of the day it starts and ends, for a code limited to certain hours. */
  startMin?: number;
  endMin?: number;
  /** The court booked, for a code approved for certain courts (Fill My Empty Courts, lib/court-fill-redeem.ts); none for a class place. */
  courtId?: number;
  price: number;
  customer?: PromoCustomer | null;
}): Promise<PromoQuote> {
  const promo = await getPromoCode(input.venueId, input.code);
  if (!promo) return { ok: false, error: "That code is not valid at this venue." };

  const blocked = promoBlockedReason(promo);
  if (blocked) return { ok: false, error: blocked };

  if (input.date < promo.validFrom)
    return { ok: false, error: `This code starts on ${promo.validFrom}.` };
  if (input.date > promo.validTo)
    return { ok: false, error: `This code ran out on ${promo.validTo}.` };
  if (promo.sport && promo.sport !== input.sport)
    return { ok: false, error: `This code only covers ${activityName(promo.sport)}.` };
  if (input.hours < promo.minHours)
    return {
      ok: false,
      error: `This code needs a booking of at least ${promo.minHours} hour${promo.minHours === 1 ? "" : "s"}.`,
    };
  // An off-peak code: certain weekdays and hours of the day, in the venue's time.
  const outside = promoWindowRefusal(promo, input.date, input.startMin !== undefined && input.endMin !== undefined ? { start: input.startMin, end: input.endMin } : null);
  if (outside) return outside;
  // A Fill My Empty Courts code: what the manager approved it on, checked again now (ADR 0113).
  if (promo.code.startsWith("FILL-")) {
    const changed = await (await import("./court-fill-redeem")).fillRedeemRefusal(promo, input);
    if (changed) return changed;
  }
  const notFirst = await firstTimeRefusal(promo, input.customer ?? null);
  if (notFirst) return notFirst;
  // A signed-in customer's own uses, before booking (the claim counts them again, by the number booked with).
  if (promo.maxPerCustomer !== null && input.customer?.userId && input.customer.phone && input.customer.bookingId === undefined
      && (await promoUsesByPhone(promo.id, input.customer.phone)) >= promo.maxPerCustomer)
    return refuse("PROMO_YOUR_LIMIT");

  const discount = promoDiscount(promo, input.price);
  if (discount <= 0) return { ok: false, error: "This code takes nothing off that price." };
  return { ok: true, promo, discount };
}

/**
 * A code checked on every week of a weekly booking before it is made (`GET /api/quote?weeks=N&promoCode=`), as the
 * booking will claim it: each week on its own date, time and price (`quotePromo`), then, in date order, the uses each
 * week takes from what is left: the code's uses, this customer's (a signed-in customer's earlier ones counted) and a
 * first-time code's one. A week the booking will not make (`booked: false`) is null. Advisory, as `quotePromo` is: the
 * booking claims each week again, and the form sends each week's price so that none is charged above it.
 */
export async function quotePromoWeeks(input: {
  venueId: number;
  code: string;
  sport: Sport;
  courtId?: number;
  weeks: { date: string; hours: number; startMin: number; endMin: number; price: number; booked: boolean }[];
  customer: PromoCustomer | null;
}): Promise<(PromoQuote | null)[]> {
  const out: (PromoQuote | null)[] = [];
  const promo = await getPromoCode(input.venueId, input.code);
  let usesLeft = promo?.maxUses != null ? promo.maxUses - promo.used : Infinity;
  let mineLeft =
    promo?.maxPerCustomer != null
      ? promo.maxPerCustomer - (input.customer?.userId && input.customer.phone ? await promoUsesByPhone(promo.id, input.customer.phone) : 0)
      : Infinity;
  let firstLeft = promo?.firstTime ? 1 : Infinity;
  for (const week of input.weeks) {
    if (!week.booked) {
      out.push(null);
      continue;
    }
    const one = await quotePromo({ venueId: input.venueId, code: input.code, sport: input.sport, date: week.date, hours: week.hours, startMin: week.startMin, endMin: week.endMin, courtId: input.courtId, price: week.price, customer: input.customer });
    if (!one.ok) {
      out.push(one);
      continue;
    }
    if (usesLeft <= 0) out.push(refuse("STK_USED_UP"));
    else if (mineLeft <= 0) out.push(refuse("PROMO_YOUR_LIMIT"));
    else if (firstLeft <= 0) out.push(refuse("PROMO_FIRST_TIME_ONCE"));
    else {
      usesLeft--;
      mineLeft--;
      firstLeft--;
      out.push(one);
    }
  }
  return out;
}

/** The counter's use of a customer's permission (lib/counter-promo.ts): which, and the member of staff who looked it up. */
export interface CounterPromoAsk {
  permissionId: number;
  adminId: number;
}

export type PromoApplyResult =
  | { ok: true; discount: number; newTotal: number; promo: PromoCode }
  | Refusal;

/**
 * Claim a code against a booking: record the use and reduce what is owed.
 *
 * The use count is re-counted inside the transaction, so two customers
 * cannot both take the last use of a limited code. The booking's own
 * total_price is what changes, so everything downstream — paying from credit
 * or a pass, and the day's takings — sees the discounted figure without
 * knowing promo codes exist.
 */
export async function applyPromo(bookingId: number, code: string, counter?: CounterPromoAsk): Promise<PromoApplyResult> {
  const db = getDb();
  const row = await db
    .prepare(
      "SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.id = ?"
    )
    .get(bookingId) as BookingRow | undefined;
  if (!row) return refuse("BOOKING_NOT_FOUND");
  const booking = toBooking(row);
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  if (booking.paymentStatus === "paid")
    return refuse("PROMO_TOO_LATE");
  // A class place a membership included costs nothing: no code goes on it (lib/class-allowances.ts).
  if (booking.classId && (await (await import("./class-allowances")).includingMembership(booking.id))) return refuse("MCI_INCLUDED");

  const court = await getCourt(booking.courtId);
  if (!court) return refuse("COURT_NOT_FOUND");
  const asked = await getPromoCode(court.venueId, code);
  // The customer's permission at the counter (lib/counter-promo.ts): for the first-time check only, on the desk's own
  // booking of one court and date; it never makes the booking the account's.
  const counterUse = async (): Promise<{ ok: true; userId: number } | Refusal> =>
    counter && row.made_on === "staff" && asked?.firstTime && !booking.seriesCode && !booking.groupCode
      ? (await import("./counter-promo")).counterPromoUse({ permissionId: counter.permissionId, adminId: counter.adminId, venueId: court.venueId, promoCode: code, phone: booking.phone })
      : refuse("PROMO_COUNTER_PROOF");
  let proved: number | null = null;
  if (counter) {
    const used = await counterUse();
    if (!used.ok) return used;
    proved = used.userId;
  }
  const customer: PromoCustomer = { userId: row.made_on === "staff" || row.made_on === "api" ? proved : row.user_id ?? null, phone: booking.phone, bookingId: booking.id, seriesCode: booking.seriesCode ?? null, groupCode: booking.groupCode ?? null };
  // One discount at a time, unless the venue and the code both allow a concession with it (lib/discounts.ts).
  // (A code that is not there at all: where no code could go with what is on the booking, that is the reason.)
  const stacked = await stackRefusal(booking.id, { kind: "promo", combinable: asked?.combinable === true });
  if (stacked && (asked || stacked.code !== "STK_NOT_COMBINABLE")) return stacked;

  const quote = await quotePromo({
    venueId: court.venueId,
    code,
    sport: booking.sport,
    date: booking.date,
    hours: booking.endHour - booking.startHour,
    startMin: booking.startMin,
    endMin: booking.endMin,
    courtId: booking.courtId,
    // A code is for the court time, after member prices and concessions: a coach's fee is theirs, and
    // setup and cleanup fees and extras are not time, as with concessions.
    price: await courtBeforePromo(booking.id),
    // Whose booking it is, for a first-time code: the account that made it (none from the counter or an API key).
    customer,
  });
  if (!quote.ok) return quote;

  try {
    await withTransaction(async () => {
      // Under the booking's row lock, so a concession put on it at the same moment is seen, and the rule asked again.
      const live = (await db.prepare("SELECT status, payment_status FROM bookings WHERE id = ? FOR UPDATE").get(booking.id)) as {
        status: string;
        payment_status: string;
      };
      if (live.status !== "confirmed") throw new Error("REFUSED:BOOKING_WAS_CANCELLED");
      if (live.payment_status === "paid") throw new Error("REFUSED:PROMO_TOO_LATE");
      const fresh = (await promoById(quote.promo.id))!;
      const blocked = promoBlockedReason(fresh);
      if (blocked) throw new Error(`BLOCKED:${blocked}`);
      const stacked = await stackRefusal(booking.id, { kind: "promo", combinable: fresh.combinable === true });
      if (stacked) throw new PromoRefused(stacked);
      // One customer cannot take a code's every use: counted by phone, however it is typed.
      if (fresh.maxPerCustomer !== null && (await promoUsesByPhone(fresh.id, booking.phone)) >= fresh.maxPerCustomer) throw new Error("LIMIT");
      // A first-time code: asked again here; between two requests at once, the unique key on the use decides (migration 0400).
      if (counter) {
        const again = await counterUse();
        if (!again.ok) throw new PromoRefused(again);
        if (!fresh.firstTime || again.userId !== customer.userId) throw new PromoRefused(refuse("PROMO_COUNTER_PROOF"));
      }
      const notFirst = await firstTimeRefusal(fresh, customer);
      if (notFirst) throw new PromoRefused(notFirst);
      // Used up here, with the code's use, by a conditional update of its row: of two desks at once, one books with it.
      if (counter && !(await (await import("./counter-promo")).consumeCounterPromo(counter.permissionId, booking.id)))
        throw new PromoRefused(refuse("PROMO_COUNTER_USED"));
      const firstKey = fresh.firstTime && customer.userId !== null ? (await firstTimeScope(fresh, customer.userId)).key : null;
      // The use counts itself on the code's row, where the database refuses one past its limit (migration 0165).
      await db.prepare(
        "INSERT INTO promo_uses (promo_id, booking_id, discount, first_key) VALUES (?, ?, 0, ?)"
      ).run(fresh.id, booking.id, firstKey);
      // Worked out on the live price, after member prices and concessions, and shared between the places.
      const done = await allocatePromo(booking.id);
      if (!done || done.discount <= 0) throw new Error("BLOCKED:This code takes nothing off that price.");
      // Below what a deposit or shares paid on it: that part owed back, or the code refused (lib/paid-within-price.ts).
      const kept = await keepPaidWithinPrice(booking.id);
      if (!kept.ok) throw new PromoRefused(kept);
    });
  } catch (err) {
    if (err instanceof PromoRefused) return err.refusal;
    if (err instanceof Error && err.message.startsWith("REFUSED:")) return refuse(err.message.slice("REFUSED:".length) as ErrorCode);
    if (err instanceof Error && err.message.startsWith("BLOCKED:"))
      return { ok: false, error: err.message.slice("BLOCKED:".length) };
    if (err instanceof Error && err.message === "LIMIT") return refuse("PROMO_YOUR_LIMIT");
    if (isFirstTimeTaken(err)) return refuse("PROMO_FIRST_TIME_ONCE");
    if (isUniqueViolation(err, "promo_uses"))
      return refuse("PROMO_ALREADY_USED");
    if (isPromoUsedUp(err)) return refuse("STK_USED_UP");
    throw err;
  }

  const use = await db
    .prepare("SELECT discount::float AS discount FROM promo_uses WHERE booking_id = ?")
    .get(booking.id) as { discount: number };
  return {
    ok: true,
    discount: Number(use.discount),
    newTotal: (await getBookingById(booking.id))!.totalPrice,
    promo: (await promoById(quote.promo.id))!,
  };
}

class PromoRefused extends Error {
  constructor(readonly refusal: Refusal) {
    super("PROMO_REFUSED");
  }
}

/** The database refusing an account's second first-time discount in one scope (migration 0400). */
function isFirstTimeTaken(err: unknown): boolean {
  const e = err as { code?: string; message?: string; constraint?: string } | null;
  return !!e && e.code === "23505" && `${e.constraint ?? ""} ${e.message ?? ""}`.includes("promo_uses_first_once");
}

/** The database refusing a use past a code's limit (migration 0165). */
function isPromoUsedUp(err: unknown): boolean {
  const e = err as { code?: string; message?: string; constraint?: string } | null;
  return !!e && e.code === "23514" && `${e.constraint ?? ""} ${e.message ?? ""}`.includes("promo_codes_used_within_limit");
}

/**
 * Give a cancelled booking's use of a code back. The customer never had the
 * benefit, so a limited code should not be poorer for it.
 */
async function releasePromoUse(bookingId: number): Promise<void> {
  await getDb().prepare("DELETE FROM promo_uses WHERE booking_id = ?").run(bookingId);
  await releasePromoShares(bookingId);
}

/** The code used on a booking, for showing it back to staff and customers. */
export async function promoUseFor(bookingId: number): Promise<{ code: string; discount: number } | null> {
  const row = await getDb()
    .prepare(`
      SELECT p.code AS code, u.discount AS discount
      FROM promo_uses u JOIN promo_codes p ON p.id = u.promo_id
      WHERE u.booking_id = ?
    `)
    .get(bookingId) as { code: string; discount: number } | undefined;
  return row ?? null;
}

/* ---------------- Multi-visit passes ---------------- */

interface PassRow {
  id: number;
  code: string;
  venue_id: number;
  venue_name: string;
  sport: Sport | null;
  name: string;
  kind: PassKind;
  entry_minutes: number | null;
  max_minutes: number | null;
  entries: number;
  price: number;
  holder_name: string;
  holder_phone: string;
  expires_on: string;
  status: PassStatus;
  created_at: string;
  spent: number | null;
  coach_id: number | null;
  coach_name: string | null;
  scope: BenefitScope;
  holder_kind: "customer" | "participant";
  holder_participant_id: number | null;
  holder_participant_name: string | null;
  online_provider: string | null;
  online_bill: string | null;
  day_pass?: boolean | null;
  day_used_on?: string | null;
  import_id?: number | null;
}

const PASS_SELECT = `
  SELECT p.id, p.code, p.venue_id, v.name AS venue_name, p.sport, p.name,
         p.kind, p.entry_minutes, p.max_minutes, p.entries, p.price, p.holder_name, p.holder_phone, p.expires_on,
         p.status, p.created_at, p.coach_id, k.name AS coach_name,
         p.scope, p.holder_kind, p.holder_participant_id, hp.display_name AS holder_participant_name,
         (SELECT COALESCE(SUM(delta), 0) FROM pass_entries e WHERE e.pass_id = p.id) AS spent,
         (SELECT op.provider FROM online_payments op WHERE op.pass_id = p.id) AS online_provider,
         (SELECT op.bill_id FROM online_payments op WHERE op.pass_id = p.id) AS online_bill,
         p.day_pass, p.day_used_on::text AS day_used_on, p.import_id
  FROM passes p JOIN venues v ON v.id = p.venue_id LEFT JOIN coaches k ON k.id = p.coach_id
  LEFT JOIN participants hp ON hp.id = p.holder_participant_id
`;

function toPass(r: PassRow): Pass {
  const remaining = r.entries + (r.spent ?? 0);
  const pass: Pass = {
    id: r.id,
    code: r.code,
    venueId: r.venue_id,
    venueName: r.venue_name,
    sport: r.sport,
    coachId: r.coach_id,
    coachName: r.coach_name,
    name: r.name,
    kind: r.kind,
    entryMinutes: r.entry_minutes,
    maxMinutes: r.max_minutes,
    entries: r.entries,
    remaining,
    price: r.price,
    holderName: r.holder_name,
    holderPhone: r.holder_phone,
    scope: r.scope ?? "booking",
    // A participant's pass whose participant has gone covers nobody: -1, never the holder.
    holderParticipantId: r.holder_kind === "participant" ? (r.holder_participant_id ?? -1) : null,
    holderParticipantName: r.holder_kind === "participant" ? r.holder_participant_name : null,
    expiresOn: r.expires_on,
    status: r.status,
    createdAt: r.created_at,
    // Bought online (lib/pass-purchases.ts): through which gateway, and its payment's reference there.
    ...(r.online_bill ? { boughtOnline: { gateway: gatewayFor(r.online_provider ?? "")?.name ?? r.online_provider ?? "", reference: r.online_bill } } : {}),
    // A day pass (lib/entries.ts): the day it was first used, when it has been.
    ...(r.day_pass ? { dayPass: true, dayUsedOn: r.day_used_on ?? null } : {}),
    // Brought across from the venue's old records at no price (lib/customer-import.ts), not sold here.
    ...(r.import_id ? { broughtAcross: true as const } : {}),
  };
  const reason = passBlocked(pass);
  return reason ? { ...pass, unusableReason: englishOf(reason), unusablePhrase: reason } : pass;
}

/**
 * Why a pass cannot be spent today, or null when it can. For a session on a
 * later date (`onDate`: the booking's) the pass must also be good on that day,
 * as a membership is (ADR 0062): "valid until" means play by, not book by.
 */
function passBlocked(pass: Pick<Pass, "status" | "expiresOn" | "remaining" | "kind" | "dayPass" | "dayUsedOn">, onDate?: string): StaffText | null {
  if (pass.status === "void") return said("srv.unusable.passCancelled");
  // expires_on is inclusive, so a pass is good for the whole of that day.
  if (pass.expiresOn < todayISO()) return said("srv.unusable.passExpired", { date: pass.expiresOn });
  if (onDate && pass.expiresOn < onDate) return said("srv.unusable.passEndsBefore", { date: pass.expiresOn, session: onDate });
  // A day pass first used today still admits its person all day (lib/entries.ts), its one entry spent.
  if (pass.dayPass && pass.dayUsedOn && pass.dayUsedOn === todayISO()) return null;
  if (pass.remaining <= 0) return said(pass.kind === "time" ? "srv.unusable.passNoTime" : "srv.unusable.passNoEntries");
  return null;
}

const passBlockedReason = (pass: Pick<Pass, "status" | "expiresOn" | "remaining" | "kind">, onDate?: string): string | null => {
  const reason = passBlocked(pass, onDate);
  return reason && englishOf(reason);
};

export async function getPass(code: string): Promise<Pass | null> {
  const row = await getDb()
    .prepare(`${PASS_SELECT} WHERE UPPER(p.code) = UPPER(?)`)
    .get(code.trim()) as PassRow | undefined;
  return row ? toPass(row) : null;
}

/**
 * Every pass held by a phone number (and account, when signed in), newest
 * first. Spent and expired passes are kept so the holder can see the history.
 */
/**
 * What this account holds.
 *
 * Keyed on the account and nothing else. A phone number looks like a handle
 * for this — it is what a pass is sold against at a counter — but nothing
 * verifies the number somebody types when they register, so matching on it
 * hands whoever typed it first everything bought against it, and a pass code
 * is bearer money. The counter links a pass to an account by choosing it in
 * front of the customer, which is the only place anybody checks who they are.
 */
export async function listPassesFor(userId: number): Promise<Pass[]> {
  const rows = await getDb()
    .prepare(`${PASS_SELECT} WHERE p.user_id = ? ORDER BY p.id DESC`)
    .all(userId) as PassRow[];
  return rows.map(toPass);
}

/**
 * The passes a number holds at a venue that can be spent now: its own and
 * those it holds for a participant (each for that person's place), for the
 * counter to say which pays for whom (lib/pass-rules.ts `planPassSpends`).
 */
export async function usablePassesForHolder(venueId: number, phone: string, onDate?: string): Promise<Pass[]> {
  const rows = (await getDb()
    .prepare(`${PASS_SELECT} WHERE p.venue_id = ? AND phone_key(p.holder_phone) = phone_key(?) ORDER BY ${PASS_USE_ORDER_SQL}`)
    .all(venueId, phone)) as PassRow[];
  // Good today, and on the date of the session it would pay for (`passBlocked`).
  return rows.map(toPass).filter((p) => !p.unusableReason && !passBlocked(p, onDate));
}

/** Passes issued by one venue, newest first — the counter's list. */
export async function listPassesForVenue(venueId: number, limit = 100): Promise<Pass[]> {
  const rows = await getDb()
    .prepare(`${PASS_SELECT} WHERE p.venue_id = ? ORDER BY p.id DESC LIMIT ?`)
    .all(venueId, Math.min(Math.max(limit, 1), 500)) as PassRow[];
  return rows.map(toPass);
}

/** What the counter's pass list filters by (lib/list-search.ts). */
export const PASS_LIST_STATUSES = ["active", "lapsing", "used", "expired", "cancelled"] as const;

/**
 * A venue's passes found by code, holder's or the person's name, or the
 * holder's number; by status (`used`: nothing left; `lapsing`: usable and
 * ending within 30 days, soonest first); a page at a time, newest first.
 */
export async function searchPassesForVenue(venueId: number, query: ListQuery): Promise<Page<Pass>> {
  const today = todayISO();
  const left = "(p.entries + COALESCE((SELECT SUM(e.delta) FROM pass_entries e WHERE e.pass_id = p.id), 0))";
  const match = textMatch(query.q, { codes: ["p.code"], names: ["p.holder_name", "hp.display_name", "p.name"], phones: ["p.holder_phone"] });
  const STATUS: Record<string, { sql: string; params: unknown[] }> = {
    active: { sql: `p.status = 'active' AND p.expires_on >= ? AND ${left} > 0`, params: [today] },
    lapsing: { sql: `p.status = 'active' AND p.expires_on BETWEEN ? AND ? AND ${left} > 0`, params: [today, addDays(today, LAPSING_DAYS)] },
    used: { sql: `p.status = 'active' AND ${left} <= 0`, params: [] },
    expired: { sql: `p.status = 'active' AND p.expires_on < ? AND ${left} > 0`, params: [today] },
    cancelled: { sql: "p.status = 'void'", params: [] },
  };
  const status = query.status ? STATUS[query.status] : { sql: "TRUE", params: [] };
  const rows = (await getDb()
    .prepare(
      `${PASS_SELECT} WHERE p.venue_id = ? AND ${match.sql} AND ${status.sql}
        ORDER BY ${query.status === "lapsing" ? "p.expires_on, p.id" : "p.id DESC"} ${pageSql(query.page)}`
    )
    .all(venueId, ...match.params, ...status.params)) as PassRow[];
  const page = paged(rows, query.page);
  return { ...page, items: page.items.map(toPass) };
}

export async function listPassEntries(passId: number, limit = 50): Promise<PassEntry[]> {
  const rows = await getDb()
    .prepare(
      "SELECT id, delta, reason, booking_id, created_at FROM pass_entries WHERE pass_id = ? ORDER BY id DESC LIMIT ?"
    )
    .all(passId, Math.min(Math.max(limit, 1), 200)) as {
    id: number;
    delta: number;
    reason: string;
    booking_id: number | null;
    created_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    delta: r.delta,
    reason: r.reason,
    bookingId: r.booking_id,
    createdAt: r.created_at,
  }));
}

export type PassResult = { ok: true; pass: Pass } | Refusal;

/** Sell a pass at the counter. */
export async function issuePass(input: {
  venueId: number;
  sport?: Sport | null;
  name: string;
  /** Session (entries) or time (minutes of court time); session if not said. */
  kind?: PassKind;
  /** Entries sold on a session pass; minutes of court time on a time pass. */
  entries: number;
  /**
   * A session pass's entry: the minutes one covers (a booking spends one per
   * so many minutes or part), or null for one a booking. 60 if not said.
   */
  entryMinutes?: number | null;
  /** The longest booking the pass may pay for, in minutes; null: any. */
  maxMinutes?: number | null;
  price: number;
  holderName: string;
  holderPhone: string;
  expiresOn: string;
  /** null: given by the system itself, a loyalty reward (lib/loyalty.ts), or bought online (lib/pass-purchases.ts). */
  adminId: number | null;
  userId?: number;
  /** A pack of lessons with this coach. */
  coachId?: number | null;
  /** What one use covers (lib/entitlements.ts); the booking as a whole if not said. */
  scope?: BenefitScope;
  /**
   * A pass for one person's place held for a participant the holder acts for
   * (a child's swim pass, bought by the parent): the caller checked the venue
   * knows them with a guardian on the holder's number.
   */
  holderParticipantId?: number | null;
  /** How it was paid, for its receipt and the cash-up: "Cash". At the counter where not said. */
  paidVia?: string | null;
  /** The venue's pass product it was sold from (lib/pass-products.ts), whose terms the caller copied. */
  productId?: number | null;
  /** A price other than the product's, or no product: a manager's, with the reason (lib/counter-prices.ts), kept with the sale. */
  priceOverride?: CounterPriceOverride | null;
  /**
   * A day pass (lib/entries.ts): one entry for one person (`participant`
   * scope), admitting them again all the day it is first used. Pays for no booking.
   */
  dayPass?: boolean;
}): Promise<PassResult> {
  const scope = input.scope ?? "booking";
  if (input.dayPass && (scope !== "participant" || (input.kind ?? "session") !== "session" || input.entries !== 1))
    return { ok: false, error: "A day pass is one entry for one person." };
  if (!PASS_SCOPES.includes(scope)) return { ok: false, error: "A pass covers a booking, a resource hired whole, one person's place, or each place." };
  // Only a pass for one person's place is somebody else's to use.
  if (input.holderParticipantId !== undefined && input.holderParticipantId !== null && scope !== "participant")
    return { ok: false, error: "Only a pass for one person's place is held for somebody you act for." };
  return withTransaction(async () => {
    const db = getDb();
    const venue = await db.prepare("SELECT id FROM venues WHERE id = ?").get(input.venueId);
    if (!venue) return refuse("VENUE_NOT_FOUND");

    const name = input.name.trim();
    const holderName = input.holderName.trim();
    const holderPhone = input.holderPhone.trim();
    if (name.length < 2) return { ok: false, error: "Give the pass a name." };
    if (holderName.length < 2 || holderPhone.length < 6)
      return { ok: false, error: "A holder name and phone number are required." };
    const kind = input.kind ?? "session";
    if (kind !== "session" && kind !== "time") return { ok: false, error: "A pass spends entries or court time." };
    if (kind === "session" && (!Number.isInteger(input.entries) || input.entries < 1 || input.entries > MAX_PASS_ENTRIES))
      return { ok: false, error: `Entries must be 1–${MAX_PASS_ENTRIES}.` };
    if (kind === "time" && (!Number.isInteger(input.entries) || input.entries < 1 || input.entries > MAX_PASS_MINUTES))
      return { ok: false, error: `Court time must be 1–${MAX_PASS_MINUTES} minutes.` };
    // A time pass spends what was booked, to the minute: no entry to size.
    const entryMinutes = kind === "time" ? null : input.entryMinutes === undefined ? 60 : input.entryMinutes;
    if (entryMinutes !== null && (!Number.isInteger(entryMinutes) || entryMinutes < 1 || entryMinutes > DAY_MINUTES))
      return { ok: false, error: `An entry covers 1–${DAY_MINUTES} minutes, or a whole booking.` };
    const maxMinutes = input.maxMinutes ?? null;
    if (maxMinutes !== null && (!Number.isInteger(maxMinutes) || maxMinutes < 1 || maxMinutes > DAY_MINUTES))
      return { ok: false, error: `The longest booking a pass pays for is 1–${DAY_MINUTES} minutes.` };
    if (!isAmount(input.price))
      return { ok: false, error: `Price must be ${money(0)} or more, to the ${region().currency.minor}.` };
    if (!isValidDateString(input.expiresOn))
      return { ok: false, error: "Invalid expiry date." };
    if (input.expiresOn < todayISO())
      return { ok: false, error: "The expiry date has already passed." };
    if (input.expiresOn > addDays(todayISO(), MAX_PASS_MONTHS * 31))
      return { ok: false, error: `A pass may not run more than ${MAX_PASS_MONTHS} months.` };
    if (input.sport && !(await isActivity(input.sport)))
      return refuse("UNKNOWN_SPORT");
    // A sport-locked pass is pointless if the venue has no such courts.
    if (input.sport) {
      const has = await db
        .prepare(`SELECT 1 FROM courts c WHERE c.venue_id = ? AND ${offersSql()} LIMIT 1`)
        .get(input.venueId, input.sport);
      if (!has) return { ok: false, error: "That venue has no courts for that sport." };
    }
    if (input.coachId !== undefined && input.coachId !== null) {
      const coach = (await db.prepare("SELECT venue_id, active FROM coaches WHERE id = ?").get(input.coachId)) as
        | { venue_id: number; active: number }
        | undefined;
      if (!coach || coach.venue_id !== input.venueId || coach.active !== 1) return { ok: false, error: "That coach does not take lessons here." };
    }

    const info = await db
      .prepare(`
        INSERT INTO passes (code, venue_id, sport, name, kind, entry_minutes, max_minutes, entries, price, holder_name,
                            holder_phone, user_id, expires_on, admin_id, coach_id, scope, holder_kind, holder_participant_id, product_id, day_pass)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        randomCode("PS-"),
        input.venueId,
        input.sport ?? null,
        name,
        kind,
        entryMinutes,
        maxMinutes,
        input.entries,
        input.price,
        holderName,
        holderPhone,
        input.userId ?? null,
        input.expiresOn,
        input.adminId,
        input.coachId ?? null,
        scope,
        input.holderParticipantId ? "participant" : "customer",
        input.holderParticipantId ?? null,
        input.productId ?? null,
        input.dayPass === true
      );
    const pass = (await passById(Number(info.lastInsertRowid)))!;
    // A manager's price, kept with the sale in its transaction (lib/counter-prices.ts).
    if (input.priceOverride) await recordPriceOverride("pass", pass.id, input.venueId, input.price, input.priceOverride);
    await issueReceipt({
      source: `pass:${pass.id}`,
      venueId: input.venueId,
      userId: input.userId ?? null,
      name: holderName,
      phone: holderPhone,
      lines: [saidLine(said("srv.line.pass", { name, code: pass.code, amount: passUnits(pass, input.entries), date: input.expiresOn }), input.price)],
      paidVia: input.price === 0 ? null : (input.paidVia ?? "At the counter"),
      taxable: true,
    });
    return { ok: true, pass };
  });
}

export async function getPassById(id: number): Promise<Pass | null> {
  return await passById(id);
}

async function passById(id: number): Promise<Pass | null> {
  const row = await getDb().prepare(`${PASS_SELECT} WHERE p.id = ?`).get(id) as PassRow | undefined;
  return row ? toPass(row) : null;
}

/**
 * Cancel a pass. Entries already spent stay spent; the rest become unusable.
 * Voiding is not a refund: the sale stays sold, with no credit note. With
 * `refund`, staff hand back the unused part (its price times the share of
 * entries, or minutes, left), and a credit note is written for that much
 * only (`refunded`); what was spent stays revenue.
 */
export async function voidPass(passId: number, opts: { refund?: boolean } = {}): Promise<PassResult & { refunded?: number }> {
  return withTransaction(async () => {
    const db = getDb();
    const pass = await passById(passId);
    if (!pass) return refuse("PASS_NOT_FOUND");
    if (pass.status === "void") return { ok: false, error: "This pass is already cancelled." };
    // Whether the unused part was handed back is kept: a booking this pass still pays, cancelled later, gives its entry's value
    // back in money, never to a pass that can no longer be used (`giveBackToPass`, ADR 0062).
    await db.prepare("UPDATE passes SET status = 'void', void_refunded = ? WHERE id = ?").run(opts.refund === true, passId);
    let refunded: number | undefined;
    if (opts.refund) {
      const unused = pass.entries > 0 ? roundMoney((pass.price * Math.max(0, Math.min(pass.remaining, pass.entries))) / pass.entries) : 0;
      const note =
        unused <= 0
          ? null
          : unused >= pass.price
            ? await creditReceipt(`pass:${passId}`, "receipt.why.voided")
            : await creditReceipt(`pass:${passId}`, "receipt.why.voided", 1, { key: "unused", amount: unused, text: "unused" });
      refunded = note?.total ?? 0;
      // The credit note is the tax document, not cash paid: money taken at the counter is also written as owed back, until a named member of
      // staff says it was handed over (lib/entry-fee-refunds.ts, ADR 0068). Money paid online is owed on its payment by the caller.
      if (note) await (await import("./entry-fee-refunds")).oweCounterRefund(note, { passId });
    }
    return { ok: true, pass: (await passById(passId))!, ...(refunded !== undefined ? { refunded } : {}) };
  });
}

/**
 * Can this pass pay for this booking? Checks scope and standing but not the
 * entry count, which is only safe to read inside the paying transaction.
 */
async function passScopeError(pass: Pass, booking: Booking): Promise<string | null> {
  // A day pass lets its person in with no booking (lib/entries.ts); it is not a way to pay one.
  if (pass.dayPass) return "A day pass lets its holder in for a day with no booking. It does not pay for a booking.";
  const court = await getCourt(booking.courtId);
  if (!court) return "Court not found.";
  if (court.venueId !== pass.venueId && !(await sameBusiness(court.venueId, pass.venueId)))
    return "That pass is for a different venue.";
  if (pass.sport && booking.sport !== pass.sport)
    return `That pass only covers ${activityName(pass.sport)}.`;
  // A pack of lessons pays lessons with its coach; a court pass does not pay a coach.
  if (pass.coachId && booking.coachId !== pass.coachId)
    return `That pass is for lessons with ${pass.coachName ?? "one coach"} only.`;
  if (!pass.coachId && booking.coachId)
    return "A court pass does not cover a coach's fee. Use a lesson pack for this coach, or pay another way.";
  return null;
}

export type PassPayResult =
  | { ok: true; pass: Pass; spent: number }
  | Refusal;

/**
 * Settle a booking with a pass, all or nothing: a time pass spends the
 * minutes booked, a session pass its entries (`passCost`). The remaining
 * balance is re-read inside the transaction so two concurrent bookings
 * cannot spend the same entry.
 */
export async function payBookingWithPass(bookingId: number, passCode: string): Promise<PassPayResult> {
  return payBookingWithPasses(bookingId, [passCode]);
}

/**
 * Settle a booking with one pass, or with one person's pass for each place
 * (ADR 0025): all or nothing, never part-paid.
 *
 * What a pass spends follows its scope (lib/entitlements.ts): a `booking` or
 * `resource` pass spends `passCost` once for the booking as a whole (a
 * `resource` pass only on a resource hired whole); a `places` pass spends it
 * for each place the booking takes, one ledger line a place; a `participant`
 * pass pays one person's place, its holder's, so a booking is paid by such
 * passes only when every place on it is covered by its own person's pass.
 * Each line names the place it was spent for, so taking that place off the
 * booking gives back exactly that. The balances are re-read inside the
 * transaction, the booking is claimed paid once, and the database refuses a
 * second spend for one place: concurrent requests, the counter and the
 * customer cannot spend the same entry or pay the same place twice.
 */
export async function payBookingWithPasses(
  bookingId: number,
  passCodes: string[],
  /** Courts of a group, each with its own people: a person's pass pays where they are and is passed over elsewhere. */
  opts: { skipAbsent?: boolean } = {}
): Promise<PassPayResult> {
  const db = getDb();
  const row = await db
    .prepare(
      "SELECT b.*, ci.checked_in_at, ci.checked_out_at FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id = b.id WHERE b.id = ?"
    )
    .get(bookingId) as BookingRow | undefined;
  if (!row) return refuse("BOOKING_NOT_FOUND");
  const booking = toBooking(row);
  if (booking.status === "cancelled") return refuse("BOOKING_WAS_CANCELLED");
  if (booking.paymentStatus === "paid") return refuse("ALREADY_PAID");
  // A class place a membership included costs nothing: a pass is not spent on it (lib/class-allowances.ts).
  if (booking.classId && (await (await import("./class-allowances")).includingMembership(booking.id))) return refuse("MCI_INCLUDED");

  // A pass is for court time; rackets and drinks on the booking are paid another way.
  if (await hasAddons(booking.id)) return refuse("PASS_NOT_FOR_EXTRAS");

  const codes = [...new Set(passCodes.map((c) => c.trim().toUpperCase()).filter((c) => c !== ""))];
  if (codes.length === 0) return refuse("PASS_NOT_FOUND");
  const passes: Pass[] = [];
  for (const code of codes) {
    const pass = await getPass(code);
    if (!pass) return refuse("PASS_NOT_FOUND");
    const scope = await passScopeError(pass, booking);
    if (scope) return { ok: false, error: scope };
    // A pass is the holder's to spend, so it has to be their booking.
    if (normalisePhone(pass.holderPhone) !== normalisePhone(booking.phone)) return refuse("PASS_WRONG_PHONE");
    passes.push(pass);
  }
  const court = await getCourt(booking.courtId);
  if (!court) return refuse("COURT_NOT_FOUND");
  const minutes = booking.endMin - booking.startMin;

  // What each pass spends, and for which place (null: the booking as a whole, or a place nobody is named on):
  // the one plan the booking form and the counter show too (lib/pass-rules.ts).
  const plan = planPassSpends({
    passes,
    places: await placeRows(booking.id),
    players: booking.players ?? 1,
    minutes,
    soldByPlace: soldByPlace(court),
    bookerName: booking.name,
    skipAbsent: opts.skipAbsent,
  });
  if (!plan.ok) {
    if (plan.code === "PASS_TOO_LONG") return { ok: false, error: `That pass pays for bookings up to ${formatLength(plan.maxMinutes)}.` };
    return refuseEnt(plan.code, plan.vars ?? {});
  }
  const spends = plan.spends;
  if (spends.length === 0) return refuseEnt("ENT_PASS_UNCOVERED", { names: booking.name });

  try {
    await db.transaction(async () => {
      // Still standing and unpaid, under its row lock, before any entry is spent (see lockPayable).
      await lockPayable(booking.id);
      const needed = new Map<number, number>();
      for (const s of spends) needed.set(s.pass.id, (needed.get(s.pass.id) ?? 0) + s.units);
      for (const [passId, units] of needed) {
        const fresh = (await passById(passId))!;
        // Judged on the date of the session it pays for, not only today (a series: each week on its own date).
        const blocked = passBlockedReason(fresh, booking.date);
        if (blocked) throw new Error(`BLOCKED:${blocked}`);
        if (fresh.remaining < units)
          throw new Error(`BLOCKED:This pass has ${passAmount(fresh, fresh.remaining)} left, and this booking needs ${passAmount(fresh, units)}.`);
      }
      for (const s of spends)
        await db
          .prepare("INSERT INTO pass_entries (pass_id, delta, reason, booking_id, place_id) VALUES (?, ?, ?, ?, ?)")
          .run(s.pass.id, -s.units, `Booking ${booking.code}`, booking.id, s.placeId);
      if (!await claimPayment(booking.id, "pass")) throw new Error("RACED");
    })();
  } catch (err) {
    if (err instanceof Error && err.message === "CANCELLED") return refuse("BOOKING_WAS_CANCELLED");
    if (err instanceof Error && err.message === "RACED") return refuse("ALREADY_PAID");
    if (err instanceof Error && err.message === "ON_ACCOUNT") return refuse("BOOKING_ON_ACCOUNT");
    if (err instanceof Error && err.message === "PART_PAID") return refuse("BOOKING_PART_PAID");
    if (isDuplicateSpend(err)) return refuse("ALREADY_PAID");
    if (err instanceof Error && err.message.startsWith("BLOCKED:"))
      return { ok: false, error: err.message.slice("BLOCKED:".length) };
    throw err;
  }

  const first = spends[0].pass;
  return { ok: true, pass: (await passById(first.id))!, spent: spends.filter((s) => s.pass.id === first.id).reduce((n, s) => n + s.units, 0) };
}

/** "3 entries", "1 h 30 min": an amount of what a pass holds. */
export function passAmount(pass: Pick<Pass, "kind">, units: number): string {
  return englishOf(passUnits(pass, units));
}

/** The same, as a phrase a staff screen says in the staff language. */
function passUnits(pass: Pick<Pass, "kind">, units: number): StaffText {
  if (pass.kind === "time") return lengthText(units);
  return said(units === 1 ? "srv.pass.entries_one" : "srv.pass.entries_other", { n: units });
}

/** Empty is the same as unset for optional text a venue types in. */
function nullIfBlank(value: string | null): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}

/**
 * Phone numbers are typed loosely, so compare them by their key: the digits,
 * with the international and national forms of one number made the same
 * (lib/phone.ts).
 */
export function normalisePhone(phone: string): string {
  return phoneKey(phone);
}

/** The day a pass that still pays this booking ends, when that is before `date`; null when none does. */
async function passEndingBefore(bookingId: number, date: string): Promise<string | null> {
  const row = (await getDb()
    .prepare(
      `SELECT MIN(p.expires_on) AS ends FROM pass_entries e JOIN passes p ON p.id = e.pass_id
        WHERE e.booking_id = ? AND e.delta < 0 AND p.expires_on < ?
          AND NOT EXISTS (SELECT 1 FROM pass_entries r WHERE r.settles_entry_id = e.id)`
    )
    .get(bookingId, date)) as { ends: string | null } | undefined;
  return row?.ends ?? null;
}

/**
 * Entries given back to a pass for one spend of a cancelled booking (or a place taken off it): the ledger line that settles the spend,
 * and what keeps the entries from being dead (ADR 0062, audit 9 D1 and H5).
 *
 * - A pass that has **expired** and has the venue's grace set (`venues.pass_restore_grace_days`, default 30; 0 = off) is extended to
 *   today plus the grace, so the entries can be used; the extension is a line of its own in the pass's history, with its reason.
 * - A pass that was **cancelled with the unused part handed back** is never revived: the entries' value goes back in money instead,
 *   as a credit note on the pass's sale (never above what it took, `creditReceipt`), owed back through the gateway where the pass was
 *   bought online, and the ledger shows the entries handed back as money so the cancelled pass stays at what it was. A pass cancelled
 *   without a refund is the venue's decision to keep the sale: the entries go back to the ledger and no more (its history says so).
 */
export async function giveBackToPass(
  spend: { id: number; pass_id: number; place_id: number | null },
  back: number,
  bookingId: number,
  reason: string,
  bookingCode: string
): Promise<void> {
  const db = getDb();
  await db
    .prepare("INSERT INTO pass_entries (pass_id, delta, reason, booking_id, place_id, settles_entry_id) VALUES (?, ?, ?, ?, ?, ?)")
    .run(spend.pass_id, back, reason, bookingId, spend.place_id, spend.id);
  const pass = await passById(spend.pass_id);
  if (!pass || back <= 0) return;
  if (pass.status === "void") {
    const row = (await db.prepare("SELECT void_refunded FROM passes WHERE id = ?").get(pass.id)) as { void_refunded: boolean } | undefined;
    const receipt = await documentFor(`pass:${pass.id}`);
    if (!receipt) return;
    const credited = (await db
      .prepare("SELECT COALESCE(SUM(total), 0)::float AS t FROM receipts WHERE kind = 'credit_note' AND credits_id = ?")
      .get(receipt.id)) as { t: number };
    // Cancelled with a refund (or a chargeback, which credits its sale): its entries' value is the customer's.
    if (!(row?.void_refunded === true || Number(credited.t) > 0)) {
      await db
        .prepare("INSERT INTO pass_entries (pass_id, delta, reason) VALUES (?, 0, ?)")
        .run(pass.id, `Pass cancelled without a refund: ${passAmount(pass, back)} from ${bookingCode} are not usable and not handed back`);
      return;
    }
    const value = pass.entries > 0 ? roundMoney((pass.price * back) / pass.entries) : 0;
    const note = value > 0 ? await creditReceipt(`pass:${pass.id}`, "receipt.why.cancelled", 1, { key: `entry:${spend.id}`, amount: value, text: `${passAmount(pass, back)} from ${bookingCode}` }) : null;
    const handed = note?.total ?? 0;
    // The entries were handed back as money, not kept: the ledger of the cancelled pass stays as it was when it was cancelled.
    await db
      .prepare("INSERT INTO pass_entries (pass_id, delta, reason) VALUES (?, ?, ?)")
      .run(pass.id, -back, `Pass cancelled: ${passAmount(pass, back)} from ${bookingCode} handed back as ${handed > 0 ? money(handed) : "nothing (already refunded in full)"}`);
    if (handed > 0) {
      // Where the pass was bought online, the money is owed back on its payment, to refund through the gateway (as voiding it did).
      const owed = await (await import("./payments")).oweBackPass(pass.id, handed);
      // Not online: a counter sale's money is handed back at the counter, and is a task until somebody says it was (ADR 0068).
      if (owed === null && note) await (await import("./entry-fee-refunds")).oweCounterRefund(note, { passId: pass.id });
      const { logAction } = await import("./activity");
      await logAction(
        { id: null, name: "MySenam" },
        {
          venueId: pass.venueId,
          action: "pass.restored_after_void",
          bookingCode,
          detail: `Pass ${pass.code} was cancelled with a refund while it paid ${bookingCode}; the booking was cancelled, so ${passAmount(pass, back)} (${money(handed)}) is handed back as money${
            owed !== null ? `, owed back online (${money(owed)} in all)` : ": to be paid to the customer by the venue"
          }`,
        }
      );
    }
    return;
  }
  if (pass.expiresOn < todayISO()) {
    const grace = (await db.prepare("SELECT pass_restore_grace_days AS n FROM venues WHERE id = ?").get(pass.venueId)) as { n: number } | undefined;
    const days = grace?.n ?? 30;
    if (days <= 0) return;
    const until = addDays(todayISO(), days);
    await db.prepare("UPDATE passes SET expires_on = ? WHERE id = ? AND status = 'active' AND expires_on < ?").run(until, pass.id, until);
    await db
      .prepare("INSERT INTO pass_entries (pass_id, delta, reason) VALUES (?, 0, ?)")
      .run(pass.id, `Valid until ${pass.expiresOn} → ${until}: ${passAmount(pass, back)} given back for ${bookingCode} after the pass had ended, ${days} days to use them`);
  }
}

/**
 * Give a cancelled booking's entries back. Refunding twice is refused, so a
 * double cancellation cannot mint entries. An expired pass is still credited —
 * the ledger stays honest, even if the entries can no longer be spent.
 */
export async function refundBookingToPass(bookingId: number, share = 1): Promise<PassPayResult> {
  return withTransaction(async () => {
    const db = getDb();
    // Every spend on the booking: one for a booking paid as a whole, one a place for a pass spent per place.
    const charges = (await db
      .prepare(
        `SELECT e.id, e.pass_id, e.delta, e.place_id,
                EXISTS (SELECT 1 FROM pass_entries r WHERE r.settles_entry_id = e.id) AS settled
           FROM pass_entries e WHERE e.booking_id = ? AND e.delta < 0 ORDER BY e.id`
      )
      .all(bookingId)) as { id: number; pass_id: number; delta: number; place_id: number | null; settled: boolean }[];
    if (charges.length === 0) return { ok: false, error: "This booking was not paid with a pass." };

    // Given back before spends were matched to their refunds (every refund until migration 0155).
    const refunded = await db
      .prepare("SELECT id FROM pass_entries WHERE booking_id = ? AND delta > 0 AND settles_entry_id IS NULL")
      .get(bookingId);
    if (refunded) return { ok: false, error: "This booking has already been refunded." };
    // Each spend is given back once: a place taken off the booking already settled its own.
    const open = charges.filter((c) => !c.settled);
    if (open.length === 0) return { ok: false, error: "This booking has already been refunded." };

    const code = (await db.prepare("SELECT code FROM bookings WHERE id = ?").get(bookingId) as
      | { code: string }
      | undefined)?.code;
    for (const charge of open) {
      // Whole entries (or minutes) only: a late cancellation's share is rounded down.
      const back = Math.floor(-charge.delta * share);
      if (back > 0) await giveBackToPass(charge, back, bookingId, `Refund for ${code ?? "booking"}`, code ?? String(bookingId));
    }

    return { ok: true, pass: (await passById(open[0].pass_id))!, spent: open.reduce((n, c) => n + c.delta, 0) };
  });
}

/**
 * Find a customer by email or phone, for the counter. `scope` is the venues whose customers staff may find
 * (lib/customer-lookup.ts `customerScope`): only a customer with a relationship with one of them is found. Null: anybody.
 */
export async function findUserForWallet(
  query: string,
  venueId?: number,
  scope: number[] | null = null
): Promise<{ id: number; name: string; email: string; phone: string; balance: number } | null> {
  const trimmed = query.trim();
  if (trimmed === "") return null;
  const { connectedTo } = await import("./customer-lookup");
  const row = await getDb()
    .prepare(`SELECT u.id, u.name, u.email, u.phone FROM users u WHERE (u.email = ? OR u.phone = ?)${scope === null ? "" : ` AND ${connectedTo("u", scope)}`} ORDER BY u.id LIMIT 1`)
    .get(trimmed, trimmed) as
    | { id: number; name: string; email: string; phone: string }
    | undefined;
  return row ? { ...row, balance: await getWalletBalance(row.id, venueId) } : null;
}

/**
 * The account behind an email address, for the counter to link a sale to.
 *
 * Email rather than phone: an account is keyed on it, exactly one account can
 * hold it, and staff are looking at the person who just said it. A phone
 * number is none of those things — see `listPassesFor`.
 */
export async function findAccountByEmail(
  email: string
): Promise<{ id: number; name: string; email: string } | null> {
  const trimmed = email.trim();
  if (trimmed === "") return null;
  return (
    (await getDb()
      .prepare("SELECT id, name, email FROM users WHERE email = ?")
      .get(trimmed) as { id: number; name: string; email: string } | undefined) ?? null
  );
}

/* ---------------- Waitlists ---------------- */

interface WaitlistRow {
  id: number;
  class_id: number | null;
  court_id: number | null;
  date: string | null;
  start_min: number | null;
  end_min: number | null;
  name: string;
  phone: string;
  email: string | null;
  user_id: number | null;
  status: WaitlistStatus;
  offered_at: string | null;
  /** The minutes this offer was given (null on one made before they were kept: the default). */
  offer_minutes?: number | null;
  offer_token: string | null;
  locale: string;
  created_at: string;
  places?: number;
  customer_takes_part?: boolean;
  made_by?: WaitlistMadeBy;
  made_by_admin_id?: number | null;
  made_by_api_key_id?: number | null;
  made_by_name?: string | null;
}

/** Who put an entry on the list: its customer online, the venue's staff at the counter, or the venue's API key (migration 0180). */
export type WaitlistMadeBy = "customer" | "staff" | "api";

/**
 * The venue queuing somebody on their word, as its counter books
 * (lib/waitlist-venue.ts): the member of staff, or the venue's own system
 * through its API key, by name as it is kept.
 */
export type WaitlistMaker = { channel: "staff"; adminId: number; name: string } | { channel: "api"; apiKeyId: number; name: string };

function toWaitlistEntry(r: WaitlistRow, includeToken = false): WaitlistEntry {
  const entry: WaitlistEntry = {
    id: r.id,
    classId: r.class_id,
    courtId: r.court_id,
    date: r.date,
    startMin: r.start_min,
    endMin: r.end_min,
    startHour: r.start_min === null ? null : hoursOf(r.start_min),
    endHour: r.end_min === null ? null : hoursOf(r.end_min),
    name: r.name,
    phone: r.phone,
    status: r.status,
    offeredAt: r.offered_at,
    offerToken: includeToken ? r.offer_token : null,
    locale: r.locale,
    createdAt: r.created_at,
    places: r.places ?? 1,
    customerTakesPart: r.customer_takes_part !== false,
    madeBy: r.made_by ?? "customer",
    ...(r.made_by && r.made_by !== "customer" ? { madeByName: r.made_by_name ?? null } : {}),
  };
  if (r.status === "offered" && r.offered_at) {
    const deadline = offerEndsAt(r.offered_at, r.offer_minutes);
    entry.expiresInSeconds = Math.max(0, Math.round((deadline - Date.now()) / 1000));
  }
  return entry;
}

/** An entry as read back, with who it is for. */
async function readEntry(id: number, includeToken = false): Promise<WaitlistEntry> {
  const entry = toWaitlistEntry((await getDb().prepare("SELECT * FROM waitlist WHERE id = ?").get(id)) as WaitlistRow, includeToken);
  const names = (await entryPeople(id)).map((p) => p.name ?? "");
  if (names.length > 0) entry.participantNames = names;
  return entry;
}

/**
 * Who a waiting-list entry is for, besides (or instead of) its customer
 * (lib/participant-bookings.ts): each participant by id, null once their
 * record was erased.
 */
async function entryPeople(waitlistId: number): Promise<{ id: number | null; name: string | null }[]> {
  return (await getDb()
    .prepare("SELECT participant_id AS id, name FROM waitlist_participants WHERE waitlist_id = ? ORDER BY id")
    .all(waitlistId)) as { id: number | null; name: string | null }[];
}

/** The venue an entry is at, through its court or its class. */
async function entryVenue(row: WaitlistRow): Promise<number | null> {
  if (row.class_id) return (await getClass(row.class_id))?.venueId ?? null;
  return row.court_id ? ((await getCourt(row.court_id))?.venueId ?? null) : null;
}

/** How an entry is checked and booked: as it was made (online, the counter, the API). */
const channelOf = (row: WaitlistRow): SignOffChannel => row.made_by ?? "customer";

/**
 * Is an entry still for whom it was made, by whoever made it? Each
 * participant's record still there, and the account that queued still
 * acting for each (a guardian who ended or lost the relationship queues for
 * nobody); for an entry the venue made (the counter, its API key), each a
 * participant the venue knows with a live guardian on the entry's number, as
 * the counter checks a booking (lib/participant-bookings.ts `selectionAtVenue`).
 * Never resolved by putting the customer in a child's place.
 */
async function entryStillTheirs(row: WaitlistRow): Promise<{ id: number; name: string }[] | null> {
  const people = await entryPeople(row.id);
  if (channelOf(row) !== "customer") {
    if (people.length === 0) return [];
    if (people.some((p) => p.id === null)) return null;
    const venueId = await entryVenue(row);
    if (venueId === null) return null;
    const { selectionAtVenue } = await import("./participant-bookings");
    const known = await selectionAtVenue(venueId, row.phone, people.map((p) => p.id as number), row.customer_takes_part !== false);
    return "participants" in known ? known.participants : null;
  }
  const named: { id: number; name: string }[] = [];
  for (const p of people) {
    if (p.id === null || row.user_id === null) return null;
    const mine = await guardianshipOf(row.user_id, p.id, { live: true });
    if (!mine) return null;
    named.push({ id: p.id, name: mine.participant.displayName });
  }
  return named;
}

/** An entry that is no longer for whom it was made: taken out of the queue, its hold let go. */
async function dropEntry(id: number): Promise<void> {
  await getDb().prepare("UPDATE waitlist SET status = 'cancelled', offer_token = NULL WHERE id = ? AND status IN ('waiting','offered')").run(id);
  await release({ kind: "offer", waitlistId: id });
}

/**
 * May the entry still book at its venue, now that a place is offered or
 * claimed? Asked as the booking the claim makes would be asked on the path
 * the entry was made (lib/limits.ts `mayBookOn`, the one policy check every
 * booking path asks): online, the counter or the API, each paid as the claim
 * is, through its link (held until paid online where the venue takes payment
 * online). `leaves`: the venue refuses its number now (lib/limits.ts
 * `isBlocked`), and the entry leaves the queue, as one no longer for whom it
 * was made does. Otherwise it waits, keeping its place: the venue not open
 * to customers (a draft, or unlisted); who may book a members-only or
 * private venue (for an entry made online the account; for one the counter
 * or the API made, its number or each participant named, as at their
 * bookings); the house rules, the members' longer window among them, for
 * court time and a class place alike, as booking and enrolling ask them; the
 * unpaid-bookings limit; no-show strikes and the guest limit where the venue
 * takes nothing online (where it does, the claimed booking is held until
 * paid instead); a members' place that nobody's membership on the entry
 * covers on its date any more (lib/entitlements.ts). Null: it may.
 */
async function entryRefused(row: WaitlistRow, named: { id: number; name: string }[]): Promise<{ refusal: Refusal; leaves: boolean } | null> {
  const venueId = await entryVenue(row);
  if (venueId === null) return { refusal: refuse("OFFER_INVALID"), leaves: true };
  const { isBlocked, mayBookOn } = await import("./limits");
  if (await isBlocked(venueId, row.phone)) return { refusal: refuse("PHONE_BLOCKED"), leaves: true };
  const day = row.class_id ? (await getClass(row.class_id))?.date : row.date;
  const refused = await mayBookOn(channelOf(row), {
    venueId,
    phone: row.phone,
    userId: row.user_id,
    ...(day ? { dates: [day] } : {}),
    // Claimed through its link, by the customer: paid as a booking online is.
    settle: "online",
    // A class place is never held until paid, as enrolling asks: refused instead.
    ...(row.class_id ? { canPayOnline: false } : {}),
    // At the counter and through the API, who is booked: the number, or each person named where only they take places.
    participants: named,
    customerTakesPart: row.customer_takes_part !== false || named.length === 0,
    // As at the join: places only for people a parent books for, each a member themself, at a members-only venue.
    placesForOthers:
      row.customer_takes_part === false &&
      named.length > 0 &&
      (row.class_id !== null || ((row.court_id ? await getCourt(row.court_id) : null)?.capacity ?? 1) > 1),
  });
  if (refused) return { refusal: refused, leaves: false };
  // A members' place, offered or claimed, only to those a membership covers on its date: each named,
  // and the customer where they take a place (lib/entitlements.ts). A membership that has since ended
  // or been cancelled keeps the entry waiting in its place, to renew; the place goes to the next.
  const date = row.class_id ? (await getClass(row.class_id))?.date : row.date;
  const court = row.class_id ? null : row.court_id ? await getCourt(row.court_id) : null;
  if (date) {
    const takesPart = row.customer_takes_part !== false || named.length === 0;
    const notMember = await membersOnlyRefusal({
      venueId,
      court: { capacity: court?.capacity ?? 1 },
      classId: row.class_id,
      participants: named,
      customer: takesPart ? { phone: row.phone, userId: row.user_id, by: channelOf(row) } : null,
      dates: [date],
    });
    if (notMember) return { refusal: notMember, leaves: false };
  }
  return null;
}

/**
 * An offer's messages not yet gone (lib/outbox.ts), given up: the offer they
 * carry no longer stands for that number. One already sent stays as it was;
 * its link then says why the offer cannot be taken. How many were given up.
 */
async function withdrawOfferMessages(token: string | null, why: string): Promise<number> {
  if (!token) return 0;
  const { abandonUnsent } = await import("./outbox");
  return abandonUnsent([`offer:${token}`, `offer:${token}:%`], why);
}

/**
 * A number the venue has just refused (lib/limits.ts `blockPhone`): any
 * live offer of a place there to that number has its messages still waiting
 * to go taken out of the outbox, so nothing more is sent to it. The offer
 * itself stands (it may be on the account's own page) until its claim is
 * refused (`PHONE_BLOCKED`), the entry leaving and the place passing on, or
 * it runs out. How many messages were given up.
 */
export async function withdrawOffersTo(venueId: number, phone: string): Promise<number> {
  const rows = (await getDb()
    .prepare("SELECT * FROM waitlist WHERE status = 'offered' AND phone_key(phone) = phone_key(?) ORDER BY id")
    .all(phone.trim())) as WaitlistRow[];
  let messages = 0;
  for (const row of rows)
    if ((await entryVenue(row)) === venueId)
      messages += await withdrawOfferMessages(row.offer_token, "Not sent: the venue refused this number after the offer was made.");
  return messages;
}

/** Who an entry is for, as the queue asks it (lib/participant-bookings.ts). */
interface Queuer {
  /** Participants named. */
  participants: { id: number; name: string }[];
  /** The customer takes a place too (always, where nobody is named). */
  customerTakesPart: boolean;
}
const queuerOf = (s: { participants: { id: number; name: string }[]; customerTakesPart: boolean } | undefined): Queuer =>
  !s || s.participants.length === 0 ? { participants: [], customerTakesPart: true } : s;
const placesFor = (q: Queuer): number => q.participants.length + (q.customerTakesPart ? 1 : 0);

/**
 * Is anybody this entry would be for already waiting (or, `enrolled`, in the
 * class)? The customer by their number, where they take part themself; each
 * participant by their id. Two children on one parent's number are two
 * people, and the parent a third.
 */
async function alreadyQueued(
  q: Queuer,
  phone: string,
  where: { sql: string; params: unknown[] }
): Promise<boolean> {
  const db = getDb();
  if (
    q.customerTakesPart &&
    (await db
      .prepare(`SELECT 1 FROM waitlist w WHERE ${where.sql} AND phone_key(w.phone) = phone_key(?) AND w.customer_takes_part AND w.status IN ('waiting','offered')`)
      .get(...where.params, phone.trim()))
  )
    return true;
  for (const p of q.participants)
    if (
      await db
        .prepare(
          `SELECT 1 FROM waitlist w JOIN waitlist_participants wp ON wp.waitlist_id = w.id
            WHERE ${where.sql} AND wp.participant_id = ? AND w.status IN ('waiting','offered')`
        )
        .get(...where.params, p.id)
    )
      return true;
  return false;
}

/** A waiting-list entry's leave link as it is kept: its SHA-256, never the link itself (migration 0248). */
const leaveHash = (token: string) => createHash("sha256").update(token.trim()).digest("hex");

/**
 * Write an entry and who it is for, in the caller's transaction. With it, its
 * private link to leave the list again: returned this once, to whoever joined,
 * and kept only as its hash.
 */
async function insertEntry(
  cols: { class_id?: number; court_id?: number; date?: string; start_min?: number; end_min?: number },
  input: { name: string; phone: string; email?: string; userId?: number; locale?: string; madeBy?: WaitlistMaker },
  q: Queuer
): Promise<{ id: number; leaveToken: string }> {
  const db = getDb();
  const by = input.madeBy;
  const leaveToken = randomBytes(16).toString("hex");
  const row = (await db
    .prepare(
      `INSERT INTO waitlist (class_id, court_id, date, start_min, end_min, name, phone, email, user_id, locale, places, customer_takes_part,
                             made_by, made_by_admin_id, made_by_api_key_id, made_by_name, leave_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
    )
    .get(
      cols.class_id ?? null,
      cols.court_id ?? null,
      cols.date ?? null,
      cols.start_min ?? null,
      cols.end_min ?? null,
      input.name.trim(),
      input.phone.trim(),
      input.email?.trim() ?? null,
      input.userId ?? null,
      input.locale ?? "en",
      placesFor(q),
      q.customerTakesPart,
      by?.channel ?? "customer",
      by?.channel === "staff" ? by.adminId : null,
      by?.channel === "api" ? by.apiKeyId : null,
      by ? by.name.slice(0, 120) : null,
      leaveHash(leaveToken)
    )) as { id: number };
  for (const p of q.participants)
    await db.prepare("INSERT INTO waitlist_participants (waitlist_id, participant_id, name) VALUES (?, ?, ?)").run(row.id, p.id, p.name);
  return { id: row.id, leaveToken };
}

/** datetime('now') is UTC without a zone marker. */
function parseUtc(stamp: string): number {
  return new Date(stamp.includes("Z") ? stamp : `${stamp.replace(" ", "T")}Z`).getTime();
}

/** When an offer made at `offeredAt` for `minutes` (null: the default) ends, in epoch milliseconds. */
export function offerEndsAt(offeredAt: string, minutes?: number | null): number {
  return parseUtc(offeredAt) + (minutes ?? WAITLIST_OFFER_MINUTES) * 60_000;
}

/**
 * How many minutes an offer may be given for something that starts in `startsIn` minutes, at this venue: its own offer window
 * (`venues.waitlist_offer_minutes`, 30 unless set), never beyond the start. Null: it is too late to offer anybody the place
 * (the thing has started, or fewer than `WAITLIST_OFFER_LEAST_MINUTES` remain, when an offer could only lapse in the desk's way).
 */
async function offerMinutesFor(venueId: number, startsIn: number): Promise<number | null> {
  if (!(startsIn > 0)) return null;
  const row = (await getDb().prepare("SELECT waitlist_offer_minutes AS m FROM venues WHERE id = ?").get(venueId)) as { m: number | null } | undefined;
  const minutes = Math.min(row?.m ?? WAITLIST_OFFER_MINUTES, Math.floor(startsIn));
  return minutes < WAITLIST_OFFER_LEAST_MINUTES ? null : minutes;
}

/**
 * Time out offers nobody claimed, at the start of every waitlist operation
 * and on every scheduler tick. Returns where places came free again, for the
 * next person in each queue to be offered them.
 */
async function expireStaleOffers(): Promise<{ classIds: number[]; slots: { courtId: number; date: string }[] }> {
  const db = getDb();
  const rows = await db
    .prepare("SELECT id, offered_at, offer_minutes, class_id, court_id, date FROM waitlist WHERE status = 'offered'")
    .all() as { id: number; offered_at: string | null; offer_minutes: number | null; class_id: number | null; court_id: number | null; date: string | null }[];
  const now = Date.now();
  const freed = { classIds: [] as number[], slots: [] as { courtId: number; date: string }[] };
  for (const row of rows) {
    if (!row.offered_at) continue;
    if (offerEndsAt(row.offered_at, row.offer_minutes) <= now) {
      // `offer_lapsed_at`: the person is told once that the place has passed on (lib/notify.ts `notifyPendingOffers`).
      const done = await db.prepare(
        "UPDATE waitlist SET status = 'expired', offer_token = NULL, offer_lapsed_at = datetime('now') WHERE id = ? AND status = 'offered'"
      ).run(row.id);
      if (done.changes !== 1) continue;
      // Its hold on the court goes with it.
      await release({ kind: "offer", waitlistId: row.id });
      if (row.class_id) freed.classIds.push(row.class_id);
      else if (row.court_id && row.date) freed.slots.push({ courtId: row.court_id, date: row.date });
    }
  }
  return freed;
}

/**
 * Entries still waiting for a class or a time that has begun are closed (`expired`): a place freed now is never offered for
 * it (`offerClassPlace`, `offerSlotPlace`), so nobody should be left on, or shown, a list that can no longer move. By the
 * scheduler; nothing is said to them (they were never offered anything). How many were closed.
 */
async function closeStartedEntries(): Promise<number> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT w.id, COALESCE(cl.date, w.date) AS date, COALESCE(cl.start_min, w.start_min) AS start_min, COALESCE(cc.venue_id, ct.venue_id) AS venue_id
         FROM waitlist w
         LEFT JOIN classes cl ON cl.id = w.class_id
         LEFT JOIN courts cc ON cc.id = cl.court_id
         LEFT JOIN courts ct ON ct.id = w.court_id
        WHERE w.status = 'waiting' AND COALESCE(cl.date, w.date) <= ?`
    )
    .all(addDays(todayISO(), 2))) as { id: number; date: string | null; start_min: number | null; venue_id: number | null }[];
  const zones = new Map<number, string>();
  let closed = 0;
  for (const row of rows) {
    if (!row.date || row.start_min === null || row.venue_id === null) continue;
    if (!zones.has(row.venue_id)) zones.set(row.venue_id, (await venueHours(row.venue_id)).zone);
    if (instantOf(row.date, row.start_min, zones.get(row.venue_id)!).getTime() > Date.now()) continue;
    closed += (await db.prepare("UPDATE waitlist SET status = 'expired', offer_token = NULL WHERE id = ? AND status = 'waiting'").run(row.id)).changes;
  }
  return closed;
}

/**
 * The scheduler's part: offers that ran out pass straight to the next person
 * waiting, rather than sitting until somebody else happens to cancel. The
 * offers made are told by the outbox's sweep (notifyPendingOffers).
 */
export async function passOnExpiredOffers(): Promise<number> {
  const freed = await expireStaleOffers();
  await closeStartedEntries();
  // An offer that ran out while somebody was reading a list or claiming something else was let go there (every waitlist read and
  // write lets stale offers go) and nobody passed it on: the places of offers that lapsed in the last hour are offered again
  // here, so a lapse is never left with the place idle (ADR 0060). Nothing is offered twice: what is live is skipped.
  const lapsed = (await getDb()
    .prepare("SELECT DISTINCT class_id, court_id, date FROM waitlist WHERE status = 'expired' AND offer_lapsed_at > datetime('now', '-60 minutes')")
    .all()) as { class_id: number | null; court_id: number | null; date: string | null }[];
  for (const l of lapsed) {
    if (l.class_id) freed.classIds.push(l.class_id);
    else if (l.court_id && l.date) freed.slots.push({ courtId: l.court_id, date: l.date });
  }
  let offered = 0;
  for (const id of new Set(freed.classIds)) if (await offerClassPlace(id)) offered++;
  const seen = new Set<string>();
  for (const s of freed.slots) {
    const key = `${s.courtId}:${s.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (await offerSlotPlace(s.courtId, s.date)) offered++;
  }
  return offered;
}

export type WaitlistResult =
  /** `leaveToken`: the entry's private link to leave the list, given this once (`leaveWaitlistByToken`). */
  | { ok: true; entry: WaitlistEntry; position: number; leaveToken: string }
  | Refusal;

/**
 * Queue for a class place. Only possible while the class cannot take
 * everybody asked for. With `people`, for participants the signed-in account
 * acts for (lib/participant-bookings.ts, checked by the caller), and the
 * customer too where they take part: the entry keeps them all, and waits for
 * a place for each.
 */
export async function joinClassWaitlist(input: {
  classId: number;
  name: string;
  phone: string;
  /** The language to make the offer in, when one comes. */
  locale?: string;
  email?: string;
  userId?: number;
  people?: { participants: { id: number; name: string }[]; customerTakesPart: boolean };
  /** Queued by the venue, on its word (lib/waitlist-venue.ts): checked and booked as the counter would. */
  madeBy?: WaitlistMaker;
  /** For a class with an age range: what each person declared (lib/class-entry.ts), kept with the entry for when its offer is claimed. */
  ages?: ClassAgeAnswers;
}): Promise<WaitlistResult> {
  const unkept = nameRefusal(input.name, false) ?? emailRefusal(input.email, false);
  if (unkept) return unkept;
  return withTransaction(async () => {
    await expireStaleOffers();
    // The lock calling a class off takes (`cancelClassSession`): joining at the same moment either lands first (and is closed and
    // told with the rest of the list) or finds the class cancelled and is refused.
    await getDb().prepare("SELECT id FROM classes WHERE id = ? FOR UPDATE").get(input.classId);
    const session = await getClass(input.classId);
    if (!session) return refuse("CLASS_NOT_FOUND");
    if (session.status === "cancelled") return refuse("CLASS_CANCELLED");
    if (minutesUntil(session.date, session.startMin, (await venueHours(session.venueId)).zone) <= 0)
      return refuse("CLASS_STARTED");
    const q = queuerOf(input.people);
    const places = placesFor(q);
    if (places > session.capacity) return refuse("PLAYERS_RANGE", { max: session.capacity });
    if (session.capacity - session.enrolled >= places)
      return refuse("CLASS_HAS_PLACES");

    const db = getDb();
    if (await alreadyQueued(q, input.phone, { sql: "w.class_id = ?", params: [input.classId] })) return refuse("ALREADY_WAITING");
    if (q.customerTakesPart) {
      const enrolled = await db
        .prepare(`SELECT b.id FROM bookings b WHERE b.class_id = ? AND b.phone_key = phone_key(?) AND b.status = 'confirmed' AND ${CUSTOMER_TAKES_PART("b")}`)
        .get(input.classId, input.phone.trim());
      if (enrolled) return refuse("ALREADY_ENROLLED");
    }
    for (const p of q.participants)
      if (await db.prepare(`SELECT b.id FROM bookings b WHERE b.class_id = ? AND b.status = 'confirmed' AND ${PARTICIPANT_TAKES_PART("b")}`).get(input.classId, p.id))
        return refuse("ALREADY_ENROLLED");
    // The same who-may as enrolling (lib/class-entry.ts): a next term's own students first, and the class's ages as declared.
    const entry = await import("./class-entry");
    const who = [...(q.customerTakesPart ? [null] : []), ...q.participants];
    const first = await entry.priorityRefusal(session, (await venueHours(session.venueId)).zone, who, { phone: input.phone, userId: input.userId ?? null });
    if (first) return first;
    const ages = await entry.ageVerdicts(session, who, input.ages);
    if (!ages.ok) return ages;

    const { id, leaveToken } = await insertEntry({ class_id: input.classId }, input, q);
    for (const [i, person] of who.entries()) {
      const verdict = ages.verdicts[i];
      if (verdict) await entry.recordAgeCheckTx(session, { waitlistId: id }, person?.id ?? null, verdict);
    }
    return { ok: true, entry: await readEntry(id), position: (await classQueue(input.classId)).length, leaveToken };
  });
}

async function classQueue(classId: number): Promise<WaitlistRow[]> {
  return await getDb()
    .prepare(
      "SELECT * FROM waitlist WHERE class_id = ? AND status IN ('waiting','offered') ORDER BY id"
    )
    .all(classId) as WaitlistRow[];
}

/**
 * Places came free in a class: offer them to the person who has waited
 * longest and whose places they all are (an entry for two children is
 * offered two places, never one; an entry that does not fit waits, as a
 * time that is not free does on the slot queue). Each entry is checked
 * again first: still for whom it was made, by an account acting for them.
 * Every place that is free is offered, in turn, to the next entry it fits (ADR 0070): where three places are free and
 * the list is long, three entries hold one place each at the same time, never more places than are free, each for its
 * own window. Places already held by live offers (and by enrolments, held for payment or not) are not free. Answers the
 * first entry offered by this call, or null when nothing was.
 */
export async function offerClassPlace(classId: number): Promise<WaitlistEntry | null> {
  return withTransaction(async () => {
    await expireStaleOffers();
    // The class's lock, the one enrolling in it, claiming a place and calling it off take: two places freed at once are
    // each counted against the offers already made, so their offers can never promise more places than there are.
    await getDb().prepare("SELECT id FROM classes WHERE id = ? FOR UPDATE").get(classId);
    const queue = await classQueue(classId);

    const session = await getClass(classId);
    if (!session || session.status === "cancelled") return null;
    // Nothing is offered for a day the venue is shut.
    if (await getVenueClosure(session.venueId, session.date)) return null;
    let free = session.capacity - session.enrolled - (await classOfferHolds(classId));
    if (free <= 0) return null;
    // Nor for a class that has begun, nor with so little time left that the offer could only lapse in the desk's way; and never
    // for longer than the time left (ADR 0060): the claim would be refused `CLASS_STARTED`.
    const minutes = await offerMinutesFor(session.venueId, minutesUntil(session.date, session.startMin, (await venueHours(session.venueId)).zone));
    if (minutes === null) return null;

    const db = getDb();
    let first: number | null = null;
    for (const next of queue) {
      if (free <= 0) break;
      if (next.status !== "waiting" || (next.places ?? 1) > free) continue;
      const named = await entryStillTheirs(next);
      if (named === null) {
        await dropEntry(next.id);
        continue;
      }
      // A number the venue refuses now leaves; a venue not open, or no longer admitting the account, makes it wait.
      const refused = await entryRefused(next, named);
      if (refused?.leaves) await dropEntry(next.id);
      if (refused) continue;
      await db.prepare(
        "UPDATE waitlist SET status = 'offered', offered_at = datetime('now'), offer_minutes = ?, offer_token = ? WHERE id = ?"
      ).run(minutes, randomBytes(16).toString("hex"), next.id);
      free -= next.places ?? 1;
      first ??= next.id;
    }
    return first === null ? null : await readEntry(first, true);
  });
}

export type ClaimResult =
  | { ok: true; booking: Booking; bookings: Booking[]; entry: WaitlistEntry }
  | Refusal;

/**
 * Take up an offered place. The offer token is the only way in. Booked for
 * whom the entry was made, each checked again as any booking is (their own
 * sign-offs, the account still acting for them, the price as it stands now):
 * never the customer in a child's place, never fewer places than asked.
 */
async function claimWaitlistOfferOnce(token: string, opts: { agreeWaiver?: boolean } = {}): Promise<ClaimResult> {
  return withTransaction(async () => {
    await expireStaleOffers();
    const db = getDb();
    const row = await db
      .prepare("SELECT * FROM waitlist WHERE offer_token = ? FOR UPDATE")
      .get(token.trim()) as WaitlistRow | undefined;
    if (!row) return refuse("OFFER_INVALID");
    if (row.status !== "offered")
      return refuse("OFFER_EXPIRED");

    // Still for whom it was made, by somebody acting for them: else it goes, and the place to the next.
    const named = await entryStillTheirs(row);
    if (named === null) {
      await dropEntry(row.id);
      if (row.class_id) await offerClassPlace(row.class_id);
      else if (row.court_id && row.date) await offerSlotPlace(row.court_id, row.date);
      return refuse("OFFER_INVALID");
    }
    // The venue's say as at the join, for every channel: a number it refuses now leaves the queue and the
    // place goes to the next; a venue not open, or no longer admitting the account, puts the entry back to
    // wait in its place, its hold let go, and the place goes to the next who may take it.
    const refused = await entryRefused(row, named);
    if (refused) {
      if (refused.leaves) await dropEntry(row.id);
      else {
        await db.prepare("UPDATE waitlist SET status = 'waiting', offered_at = NULL, offer_token = NULL WHERE id = ?").run(row.id);
        await release({ kind: "offer", waitlistId: row.id });
      }
      if (row.class_id) await offerClassPlace(row.class_id);
      else if (row.court_id && row.date) await offerSlotPlace(row.court_id, row.date);
      return refused.refusal;
    }
    const takesPart = row.customer_takes_part !== false || named.length === 0;
    // The venue's waiver, asked here, where the booking is made, as a booking asks it (lib/waivers.ts): the
    // version in force now, for each person taking a place, agreed by the customer claiming through the link
    // (whoever made the entry). Not agreed yet: the offer stays as it is, to tick the box and claim again.
    const venueId = (await entryVenue(row))!;
    const who = [...(takesPart ? [null] : []), ...named];
    for (const p of who) {
      const unsigned = await waiverRefusal(venueId, row.phone, opts.agreeWaiver === true, p?.id ?? null);
      if (unsigned) return { ...unsigned, vars: { venueId, venue: (await getVenue(venueId))?.name ?? "" } } as Refusal;
    }

    let bookings: Booking[];
    if (row.class_id) {
      const enrolled = await enrolPeople({
        classId: row.class_id,
        name: row.name,
        phone: row.phone,
        email: row.email ?? undefined,
        userId: row.user_id ?? undefined,
        waitlistId: row.id,
        madeOn: channelOf(row),
        people: [...(takesPart ? [null] : []), ...named],
        addedBy: channelOf(row) === "customer" ? { userId: row.user_id } : { adminId: row.made_by_admin_id ?? null },
      });
      if (!enrolled.ok) return { ok: false, error: enrolled.error, ...(enrolled.code ? { code: enrolled.code } : {}) } as Refusal;
      bookings = enrolled.bookings;
    } else if (row.court_id && row.date && row.start_min !== null && row.end_min !== null) {
      // Booked as the customer would book it; the offer's own hold becomes the booking's.
      const created = await createBookingSeries({
        courtId: row.court_id,
        date: row.date,
        start: row.start_min,
        end: row.end_min,
        weeks: 1,
        name: row.name,
        phone: row.phone,
        email: row.email ?? undefined,
        userId: row.user_id ?? undefined,
        waitlistId: row.id,
        // As it was queued: an entry the counter or the API made is booked as they book (sign-offs on its number).
        ...(channelOf(row) !== "customer" ? { by: channelOf(row) } : {}),
        ...(named.length > 0
          ? { participants: named, customerTakesPart: takesPart, addedBy: channelOf(row) === "customer" ? { userId: row.user_id } : { adminId: row.made_by_admin_id ?? null } }
          : {}),
        ...((row.places ?? 1) > 1 ? { players: row.places } : {}),
      });
      if (!created.ok) {
        // Somebody beat them to it. Keep their place rather than burning it.
        await db.prepare(
          "UPDATE waitlist SET status = 'waiting', offered_at = NULL, offer_token = NULL WHERE id = ?"
        ).run(row.id);
        await release({ kind: "offer", waitlistId: row.id });
        return { ok: false, error: created.error, ...(created.code ? { code: created.code } : {}) } as Refusal;
      }
      bookings = created.bookings;
    } else {
      return refuse("OFFER_INVALID");
    }

    // Agreed now: kept, by the customer for themself where they take part and on behalf of each person named.
    if (opts.agreeWaiver === true)
      for (const p of who) await signWaiver(venueId, { phone: row.phone, name: row.name, bookingId: bookings[0].id, participant: p });
    await db.prepare("UPDATE waitlist SET status = 'claimed', offer_token = NULL WHERE id = ?").run(row.id);
    // Taken up: whoever else waits for a place that is free (other times that day, another place in the class) is offered it
    // now, not left until an unrelated event comes by (ADR 0060).
    await offerFreedPlace({ classId: row.class_id, courtId: row.court_id, date: row.date });
    return { ok: true, booking: bookings[0], bookings, entry: await readEntry(row.id) };
  });
}

/** Give up a place in the queue. */
export async function leaveWaitlist(entryId: number, phone: string): Promise<{ ok: true } | Refusal> {
  return withTransaction(async () => {
    const row = await getDb()
      .prepare("SELECT * FROM waitlist WHERE id = ? AND phone_key(phone) = phone_key(?) FOR UPDATE")
      .get(entryId, phone.trim()) as WaitlistRow | undefined;
    if (!row) return refuse("WAITLIST_NOT_FOUND");
    return await leaveRow(row);
  });
}

/**
 * Leave by the entry's private link (audit R8 X2-9): the guest who joined
 * from the grid or a class has no account to do it from. Asked twice, or
 * once the place is taken up or the entry has run its course, the link says
 * so and changes nothing.
 */
export async function leaveWaitlistByToken(token: string): Promise<{ ok: true } | Refusal> {
  return withTransaction(async () => {
    await expireStaleOffers();
    const row = await getDb().prepare("SELECT * FROM waitlist WHERE leave_hash = ? FOR UPDATE").get(leaveHash(token)) as WaitlistRow | undefined;
    if (!row) return refuse("WAITLIST_NOT_FOUND");
    if (row.status === "claimed") return refuse("PLACE_ALREADY_CLAIMED");
    if (row.status !== "waiting" && row.status !== "offered") return refuse("WAITLIST_NOT_FOUND");
    return await leaveRow(row);
  });
}

/**
 * Turn an offer down, by its own link (audit R8 X2-9): the entry leaves the
 * list and the place is offered at once to the next person waiting, as
 * leaving does, rather than held for the rest of the offer's time. Anybody
 * holding the offer's link may, as anybody holding it may claim it.
 */
export async function declineWaitlistOffer(offerToken: string): Promise<{ ok: true } | Refusal> {
  return withTransaction(async () => {
    await expireStaleOffers();
    const row = await getDb().prepare("SELECT * FROM waitlist WHERE offer_token = ? FOR UPDATE").get(offerToken.trim()) as WaitlistRow | undefined;
    if (!row) return refuse("OFFER_INVALID");
    if (row.status !== "offered") return refuse("OFFER_EXPIRED");
    return await leaveRow(row);
  });
}

/**
 * What an entry is waiting for, read by its leave link, for the page that
 * asks whether to leave: the class or the resource, the venue, the day and
 * the time, and whether it is still on the list. Nothing about who joined.
 */
export async function waitlistEntryByLeaveToken(token: string): Promise<{
  status: WaitlistStatus;
  what: string;
  venueName: string;
  date: string | null;
  startMin: number | null;
  endMin: number | null;
} | null> {
  await expireStaleOffers();
  const row = await getDb().prepare("SELECT * FROM waitlist WHERE leave_hash = ?").get(leaveHash(token)) as WaitlistRow | undefined;
  if (!row) return null;
  const venueId = await entryVenue(row);
  const venueName = venueId === null ? "" : ((await getVenue(venueId))?.name ?? "");
  if (row.class_id) {
    const session = await getClass(row.class_id);
    return { status: row.status, what: session?.name ?? "", venueName, date: session?.date ?? null, startMin: session?.startMin ?? null, endMin: session?.endMin ?? null };
  }
  const court = row.court_id ? await getCourt(row.court_id) : null;
  return { status: row.status, what: court?.name ?? "", venueName, date: row.date, startMin: row.start_min, endMin: row.end_min };
}

/**
 * An entry taken off its list, in the caller's transaction: its hold let go,
 * and the place offered to the next person waiting. Only one of two at once
 * changes it (the update is conditional on the status it was read in), so a
 * leave racing a claim or an expiry either wins or is told the entry has gone.
 */
async function leaveRow(row: WaitlistRow): Promise<{ ok: true } | Refusal> {
  if (row.status === "claimed") return refuse("PLACE_ALREADY_CLAIMED");
  const done = await getDb()
    .prepare("UPDATE waitlist SET status = 'cancelled', offer_token = NULL WHERE id = ? AND status = ?")
    .run(row.id, row.status);
  if (done.changes !== 1) return refuse("WAITLIST_NOT_FOUND");
  await release({ kind: "offer", waitlistId: row.id });
  // Someone dropping out may free a live offer for the next person.
  if (row.class_id) await offerClassPlace(row.class_id);
  else if (row.court_id && row.date) await offerSlotPlace(row.court_id, row.date);
  return { ok: true };
}

/** The queue for a class, for staff. */
export async function listClassWaitlist(classId: number): Promise<WaitlistEntry[]> {
  await expireStaleOffers();
  const rows = await getDb()
    .prepare(
      "SELECT * FROM waitlist WHERE class_id = ? AND status IN ('waiting','offered') ORDER BY id"
    )
    .all(classId) as WaitlistRow[];
  const out: WaitlistEntry[] = [];
  for (const r of rows) out.push(await readEntry(r.id));
  return out;
}

/** What this person is queuing for, with any live offer's token. */
export async function listWaitlistFor(phone: string): Promise<WaitlistEntry[]> {
  return listWaitlist("phone_key(phone) = phone_key(?)", [phone.trim()]);
}

/**
 * An account's own places in waiting lists: those it joined, and those on the
 * number it has proved. A number the account only typed in is not enough to
 * see who else queued on it.
 */
export async function listWaitlistForAccount(userId: number): Promise<WaitlistEntry[]> {
  return listWaitlist(
    `(user_id = ? OR EXISTS (SELECT 1 FROM users u WHERE u.id = ? AND u.verified_phone IS NOT NULL AND phone_key(u.verified_phone) = phone_key(waitlist.phone)))`,
    [userId, userId]
  );
}

async function listWaitlist(where: string, params: unknown[]): Promise<WaitlistEntry[]> {
  await expireStaleOffers();
  const rows = await getDb()
    .prepare(`SELECT * FROM waitlist WHERE ${where} AND status IN ('waiting','offered') ORDER BY id DESC`)
    .all(...params) as WaitlistRow[];
  const entries: WaitlistEntry[] = [];
  for (const row of rows) entries.push(await labelled(row, row.status === "offered"));
  return entries;
}

/** An entry with what it waits for, in words: the class, or the resource and the time. */
async function labelled(row: WaitlistRow, includeToken: boolean): Promise<WaitlistEntry> {
  const entry = await readEntry(row.id, includeToken);
  if (row.class_id) {
    const session = await getClass(row.class_id);
    if (session) {
      entry.label = `${session.name} · ${session.date} ${formatMinute(session.startMin)}`;
    }
  } else if (row.court_id && row.date && row.start_min !== null) {
    const court = await getCourt(row.court_id);
    if (court) {
      entry.label = `${court.name} · ${row.date} ${formatMinute(row.start_min)}`;
    }
  }
  return entry;
}

/**
 * A venue's queues on a day, for its staff and its own system: court and
 * facility time on its resources that day, and its classes that day, in the
 * order they will be offered, each saying who made it. Never an offer's
 * token: that is only ever the customer's.
 */
export async function listVenueWaitlist(venueId: number, date: string): Promise<WaitlistEntry[]> {
  await expireStaleOffers();
  const rows = (await getDb()
    .prepare(
      `SELECT w.* FROM waitlist w
         LEFT JOIN courts ct ON ct.id = w.court_id
         LEFT JOIN classes cl ON cl.id = w.class_id
         LEFT JOIN courts cc ON cc.id = cl.court_id
        WHERE w.status IN ('waiting','offered')
          AND ((w.class_id IS NULL AND ct.venue_id = ? AND w.date = ?) OR (w.class_id IS NOT NULL AND cc.venue_id = ? AND cl.date = ?))
        ORDER BY w.id`
    )
    .all(venueId, date, venueId, date)) as WaitlistRow[];
  const entries: WaitlistEntry[] = [];
  for (const row of rows) entries.push(await labelled(row, false));
  return entries;
}

/**
 * Staff (or the venue's API key) take an entry the venue made off its list:
 * one made at the counter or through the API, at this venue. One its
 * customer made online is theirs to leave. Its hold goes, and a live offer
 * passes to the next in line, as when somebody leaves.
 */
export async function removeVenueWaitlistEntry(entryId: number, venueId: number): Promise<{ ok: true; entry: WaitlistEntry } | Refusal> {
  return withTransaction(async () => {
    const db = getDb();
    const row = (await db.prepare("SELECT * FROM waitlist WHERE id = ? FOR UPDATE").get(entryId)) as WaitlistRow | undefined;
    // Another venue's entry is not there at all, as far as this venue is concerned.
    if (!row || (await entryVenue(row)) !== venueId) return refuse("WAITLIST_NOT_FOUND");
    if (channelOf(row) === "customer") return { ok: false, error: "That entry was made online by the customer: it is theirs to leave." } as Refusal;
    if (row.status === "claimed") return refuse("PLACE_ALREADY_CLAIMED");
    if (row.status !== "waiting" && row.status !== "offered") return refuse("WAITLIST_NOT_FOUND");
    await db.prepare("UPDATE waitlist SET status = 'cancelled', offer_token = NULL WHERE id = ?").run(row.id);
    await release({ kind: "offer", waitlistId: row.id });
    const entry = await labelled(row, false);
    if (row.class_id) await offerClassPlace(row.class_id);
    else if (row.court_id && row.date) await offerSlotPlace(row.court_id, row.date);
    return { ok: true as const, entry };
  });
}

/* ---------------- Waitlists for ordinary time ---------------- */

/** Is this time free on this resource right now, with its buffers, for `places` more? */
async function slotTimeFree(court: Court, date: string, span: Span, policy: BookingPolicy, zone: string, places = 1): Promise<boolean> {
  const held = (await occupantsOn([court], date, zone)).get(court.id)!;
  return fits(held, court.capacity, span, policyBuffers(policy), undefined, court.capacity > 1 ? places : 1);
}

/**
 * Queue for court or facility time that is currently taken. With `people`,
 * for participants the signed-in account acts for (checked by the caller):
 * each must be able to book it (their own sign-off), and the entry waits
 * for a place for each on a shared facility.
 */
export async function joinSlotWaitlist(input: {
  courtId: number;
  date: string;
  /** The language to make the offer in, when one comes. */
  locale?: string;
  /** The time wanted, in minutes of the day (or hours, the older way). */
  start?: number;
  end?: number;
  startHour?: number;
  endHour?: number;
  name: string;
  phone: string;
  email?: string;
  userId?: number;
  people?: { participants: { id: number; name: string }[]; customerTakesPart: boolean };
  /** Queued by the venue, on its word (lib/waitlist-venue.ts): checked and booked as the counter would. */
  madeBy?: WaitlistMaker;
}): Promise<WaitlistResult> {
  const unkept = nameRefusal(input.name, false) ?? emailRefusal(input.email, false);
  if (unkept) return unkept;
  return withTransaction(async () => {
    await expireStaleOffers();
    const { courtId, date } = input;
    const start = minutesFrom(input.start, input.startHour);
    const end = minutesFrom(input.end, input.endHour);

    const waitCourt = await getCourt(courtId);
    if (!waitCourt) return refuse("COURT_NOT_FOUND");
    if (!isValidDateString(date)) return refuse("THOSE_HOURS_OUTSIDE_OPENING");
    const day = await courtDay(waitCourt, date);
    if (!isMinute(start) || !isMinute(end) || end <= start) return refuse("THOSE_HOURS_OUTSIDE_OPENING");
    const span = { start, end };
    if (day.closed) return refuse("VENUE_CLOSED");
    // A waiting list is for a time, and its offer is booked by time: not for a resource sold by the game.
    if (soldByGame(day.policy)) return refuse("GAMES_NO_WAITLIST");
    // Asked for as a booking would be: the court's rules.
    const breaches = policyBreaches(day.policy, span, day, minutesUntil(date, start, day.zone)).filter((b) => b !== "NOTICE");
    if (breaches.includes("HOURS")) return refuse("THOSE_HOURS_OUTSIDE_OPENING");
    if (breaches.length > 0) return breachRefusal(day.policy, span, breaches[0], day.launch);
    if (!isBookableDate(date, day.zone, await venueAheadDays(waitCourt.venueId))) return refuse("DATE_OUT_OF_WINDOW");
    if (minutesUntil(date, start, day.zone) <= 0) return refuse("TIME_PAST");
    const q = queuerOf(input.people);
    const places = placesFor(q);
    // Places sold one by one (a shared facility, a court priced per player): one each. A court booked whole takes any party.
    if (placesPerBooking(waitCourt) > 1 && places > placesPerBooking(waitCourt)) return refuse("PLAYERS_RANGE", { max: placesPerBooking(waitCourt) });
    // Only somebody who could book it waits for it: an offer they could not take would go round for nothing.
    // Each taking part on their own sign-off: the customer's own where they take part, each participant's.
    const need = day.policy.certification ? "certification" : day.policy.signOff ? "any" : null;
    if (need)
      for (const who of [...(q.customerTakesPart ? [null] : []), ...q.participants])
        if (
          !(await signOffHolds({ venueId: waitCourt.venueId, sport: waitCourt.sport, until: date, phone: input.phone, userId: input.userId, channel: input.madeBy?.channel ?? "customer", need, participant: who ? who.id : null }))
        )
          return signOffRefusal(need, activityName(waitCourt.sport), who ? who.name : null);
    // Nor for time nobody qualified is rostered for, where the activity asks for somebody (lib/rosters.ts): the offer could not be booked.
    const unsupervised = await supervisionRefusal({ venueId: waitCourt.venueId, courtId: waitCourt.id, sport: waitCourt.sport, date, span, zone: day.zone });
    if (unsupervised) return unsupervised;

    if (await slotTimeFree(waitCourt, date, span, day.policy, day.zone, places))
      return refuse("SLOT_FREE_BOOK_IT");

    if (await alreadyQueued(q, input.phone, { sql: "w.court_id = ? AND w.date = ? AND w.start_min = ?", params: [courtId, date, start] }))
      return refuse("ALREADY_WAITING");

    const { id, leaveToken } = await insertEntry({ court_id: courtId, date, start_min: start, end_min: end }, input, q);
    return { ok: true, entry: await readEntry(id), position: (await slotQueue(courtId, date)).length, leaveToken };
  });
}

async function slotQueue(courtId: number, date: string): Promise<WaitlistRow[]> {
  return await getDb()
    .prepare(
      "SELECT * FROM waitlist WHERE court_id = ? AND date = ? AND status IN ('waiting','offered') ORDER BY id"
    )
    .all(courtId, date) as WaitlistRow[];
}

/**
 * Time freed up on a resource: offer it to the longest waiter whose wanted
 * time is now entirely free, for every place they wait for. The offer claims
 * that time (and those places) until it is taken up or runs out, so nobody
 * else can book it meanwhile. A live offer holds only its own time: several
 * waiters for different times on the day are offered theirs at once, and an
 * overlapping time is not free while an offer holds it, so one time is never
 * promised to two people (`slotTimeFree`, and the claim's own constraints).
 * Each entry is checked again first: still for whom it was made, by an
 * account acting for them (else it leaves the queue), and each of them still
 * able to book it (else it waits). Never for a time that has begun, and an
 * offer lasts the venue's offer window or the time left to the start if that
 * is less; with too little left, the entry is passed over (ADR 0060).
 */
export async function offerSlotPlace(courtId: number, date: string): Promise<WaitlistEntry | null> {
  return withTransaction(async () => {
    await expireStaleOffers();
    const queue = await slotQueue(courtId, date);
    const court = await getCourt(courtId);
    if (!court) return null;
    const day = await courtDay(court, date);
    // Nothing is offered for a day the venue is shut (a closure, or a weekday it never opens); blocked and out-of-service time is not free, so `slotTimeFree` leaves it.
    if (day.closed) return null;
    const need = day.policy.certification ? "certification" : day.policy.signOff ? "any" : null;
    // One place at a time for one person: somebody holding a live offer on this court and day is not offered a second.
    const holding = new Set(queue.filter((r) => r.status === "offered").map((r) => normalisePhone(r.phone)));
    let first: WaitlistEntry | null = null;

    for (const row of queue) {
      if (row.status !== "waiting" || row.start_min === null || row.end_min === null) continue;
      if (holding.has(normalisePhone(row.phone))) continue;
      const span = { start: row.start_min, end: row.end_min };
      const minutes = await offerMinutesFor(court.venueId, minutesUntil(date, span.start, day.zone));
      if (minutes === null) continue;
      const places = row.places ?? 1;
      if (!(await slotTimeFree(court, date, span, day.policy, day.zone, places))) continue;
      const named = await entryStillTheirs(row);
      if (named === null) {
        await dropEntry(row.id);
        continue;
      }
      // A number the venue refuses now leaves; a venue not open, or no longer admitting the account, makes it wait.
      const refused = await entryRefused(row, named);
      if (refused?.leaves) await dropEntry(row.id);
      if (refused) continue;
      // Eligibility as it stands now, each on their own: a sign-off that lapsed while they waited.
      if (need) {
        let eligible = true;
        for (const who of [...(row.customer_takes_part !== false ? [null] : []), ...named.map((p) => p.id)])
          eligible =
            eligible &&
            (await signOffHolds({ venueId: court.venueId, sport: court.sport, until: date, phone: row.phone, userId: row.user_id, channel: channelOf(row), need, participant: who }));
        if (!eligible) continue;
      }

      const db = getDb();
      try {
        await withTransaction(async () => {
          await db.prepare(
            "UPDATE waitlist SET status = 'offered', offered_at = datetime('now'), offer_minutes = ?, offer_token = ? WHERE id = ?"
          ).run(minutes, randomBytes(16).toString("hex"), row.id);
          await claim({
            court,
            source: { kind: "offer", waitlistId: row.id },
            date,
            span,
            zone: day.zone,
            ...claimBuffers(day.policy),
            // Every place it waits for, or no offer at all.
            places,
            expiresAt: new Date(Date.now() + minutes * 60_000),
          });
        });
      } catch (err) {
        // Taken in the moment between looking and offering: the next in line may want other time.
        if (isConflict(err)) continue;
        throw err;
      }
      // Every other waiter whose own time is free is offered it too (one offer per time): on to the rest of the queue.
      holding.add(normalisePhone(row.phone));
      first ??= await readEntry(row.id, true);
    }
    return first;
  });
}

/**
 * A place came free in a class or on a resource's day: offer it to its waiting list, the class's or the court time's.
 * Every way a place is freed that does not go through a cancellation of its own (a term's weeks cancelled one by one, an
 * unpaid place let go, a taken-up offer) comes here, so a class place is never offered as court time or the other way round.
 */
export async function offerFreedPlace(freed: { classId?: number | null; courtId?: number | null; date?: string | null }): Promise<void> {
  if (freed.classId) await offerClassPlace(freed.classId);
  else if (freed.courtId && freed.date) await offerSlotPlace(freed.courtId, freed.date);
}

/* ---------------- Finding a booking, for staff ---------------- */

export interface BookingHit {
  code: string;
  date: string;
  startMin: number;
  endMin: number;
  startHour: number;
  endHour: number;
  courtName: string;
  venueName: string;
  name: string;
  phone: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
}

/**
 * The bookings at these venues a customer at the desk is asking about: by
 * code, phone number (however typed, or five digits or more of it), email or
 * part of a name, from 90 days back to 90 ahead: today's first, then the days
 * to come soonest first, then those gone by latest first. Not the whole
 * history: a desk looking up somebody standing in front of it.
 */
export async function searchBookings(query: string, venueIds?: number[]): Promise<BookingHit[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const venues = venueIds === undefined ? { sql: "", params: [] as number[] } : { sql: ` AND c.venue_id IN (${venueIds.map(() => "?").join(",") || "NULL"})`, params: venueIds };
  const digits = q.replace(/\D/g, "");
  // Part of a number: what is typed, as typed and in the national form the keys are kept in (+60 12… is 012…).
  const part = digits.length >= 5 && digits.length === q.replace(/[\s+()-]/g, "").length ? digits : "";
  const national = part.startsWith("60") ? `0${part.slice(2)}` : part.startsWith("00") ? part.slice(2) : part;
  const today = todayISO();
  const rows = (await getDb()
    .prepare(
      `SELECT b.code, b.date, b.start_min, b.end_min, c.name AS court_name, v.name AS venue_name, b.name, b.phone, b.status, b.payment_status
         FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE b.date BETWEEN ? AND ?${venues.sql}
          AND (UPPER(b.code) = UPPER(?) OR (? <> '' AND b.phone_key = phone_key(?))
               OR (? <> '' AND (b.phone_key LIKE '%' || ? || '%' OR b.phone_key LIKE '%' || ? || '%'))
               OR LOWER(b.email) = LOWER(?) OR b.name ILIKE ?)
        ORDER BY CASE WHEN b.date = ? THEN 0 WHEN b.date > ? THEN 1 ELSE 2 END,
                 CASE WHEN b.date >= ? THEN b.date END ASC, b.date DESC, b.start_min ASC LIMIT 50`
    )
    .all(
      addDays(today, -90),
      addDays(today, 90),
      ...venues.params,
      q,
      digits.length >= 7 ? digits : "",
      q,
      part,
      part,
      national,
      q,
      `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      today,
      today,
      today
    )) as {
    code: string;
    date: string;
    start_min: number;
    end_min: number;
    court_name: string;
    venue_name: string;
    name: string;
    phone: string;
    status: BookingStatus;
    payment_status: PaymentStatus;
  }[];
  return rows.map((r) => ({
    code: r.code,
    date: r.date,
    startMin: r.start_min,
    endMin: r.end_min,
    startHour: hoursOf(r.start_min),
    endHour: hoursOf(r.end_min),
    courtName: r.court_name,
    venueName: r.venue_name,
    name: r.name,
    phone: r.phone,
    status: r.status,
    paymentStatus: r.payment_status,
  }));
}
