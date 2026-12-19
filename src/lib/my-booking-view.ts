import type { User } from "./auth";
import { accountBookings, type AccountBooking } from "./account-summary";
import { checkBookingLink } from "./booking-access";
import { normaliseBookingCode } from "./booking-code";
import { bookingCancelTerms, cancelPolicy, cancelPolicyFor, struckOut } from "./cancel-policy";
import { coachById } from "./coaching";
import { getDb } from "./db";
import { refuse } from "./entitlements";
import { openGameOn } from "./games";
import { holdPolicy } from "./holds";
import { windowFor } from "./house-rules";
import { customerCourt, laneHidden } from "./lanes";
import { coachDifferences } from "./lesson-coaches";
import { counterRefundStatus } from "./counter-refunds";
import { openLessonMove } from "./lesson-venue-moves";
import { currentLocale } from "./locale";
import { refundStatusFor, takesPaymentOnline } from "./payments";
import { receiptPath } from "./receipts";
import { reviewable, reviewPath } from "./reviews";
import { rolesOnBookings } from "./rosters";
import { addonsFor } from "./addons";
import { cutoffFor } from "./sport-rules";
import { ACCOUNT_BOOKING, findBooking, gameUnder, getClass, getCourt, getVenue, inductionStillNeeded } from "./store";
import { addDays, todayISO } from "./time";
import { doorFor, type Booking } from "./types";
import { venueContact } from "./venue-contact";
import { arrivalVenue } from "./venue-arrival";

/**
 * My Booking drawn on the server (`/my-booking`, B98; docs/features/booking.md#finding-your-booking).
 *
 * A booking is put in the page only where the request itself proves the page may show it, by the proofs that already
 * open it: the booking's own signed link (`?code=…&t=…`, lib/booking-access.ts), still working; or a signed-in account
 * whose booking it is (lib/store.ts `ACCOUNT_BOOKING`: made with the account, under the address it proved, claimed by the
 * number it checked, or made by the venue for its children through its own relationship to them), which is what the
 * account's own list opens. Any other guardian of a child on it is not its booker and is shown none of it here
 * (lib/family-bookings.ts). Anything else draws the lookup form as before, with no more said for a code
 * that exists than for one that does not; a working link to a booking that has gone, and an expired one, say what the
 * lookup by link says.
 */

/**
 * What My Booking shows of one booking: what `GET /api/bookings` answers but its `link`, which the page never adds (the
 * two are held equal by a test).
 */
export async function myBookingView(booking: Booking) {
  const found = (await getCourt(booking.courtId))!;
  const venue = (await getVenue(found.venueId))!;
  // A lane given on arrival is not named before check-in (lib/lanes.ts).
  const court = laneHidden(booking) ? customerCourt(found, booking, await currentLocale()) : found;
  // The terms this booking was sold on (ADR 0069); the venue's current ones for a booking made before they were kept.
  const terms = (await bookingCancelTerms(booking.id)) ?? { ...(await cancelPolicyFor(venue.id, booking.sport)), cutoffHours: await cutoffFor(venue.id, booking.sport, venue.cancelCutoffHours) };
  const game = await gameUnder(booking.id);
  return {
    booking,
    court,
    venue: {
      id: venue.id,
      name: venue.name,
      area: venue.area,
      address: venue.address,
      lat: venue.lat,
      lng: venue.lng,
      arrival: venue.arrival ?? null,
      // What the arrival guidance shows besides: the facilities that help getting there, the address's details and its
      // source's credit (lib/venue-arrival.ts); nothing of the booking or the person.
      arrivalVenue: arrivalVenue(venue),
      // This sport's own, where the venue gave it rules of its own (lib/sport-rules.ts).
      cancelCutoffHours: terms.cutoffHours,
      timeZone: venue.timeZone,
      lateCancelKeep: terms.lateKeep,
      // Or, with none, giving the court back late, nothing refunded (lib/cancel-policy.ts).
      lateGiveBack: terms.giveBack,
      strikeLimit: (await cancelPolicy(venue.id)).strikeLimit,
      // As far as it can be moved: the venue's window, a member's where this number is one.
      lastDate: addDays(todayISO(venue.timeZone), await windowFor(venue.id, [booking.phone])),
      // Its number, and its WhatsApp where it takes it: for whatever on the page says to call it (lib/venue-contact.ts).
      contact: venueContact(venue),
      // How to pay it, in its own words, where payment is at the counter (migration 0615, B316).
      paymentNote: venue.paymentNote ?? null,
    },
    payOnline: await takesPaymentOnline(venue.id),
    // On an unmanned resource: whether the door code or the counter lets them in, by the booking's whole time.
    door: court.unmanned ? doorFor(venue, Math.round(booking.startHour * 60), Math.round(booking.endHour * 60)) : null,
    // The run-through at the desk still to be had before the door gives its code (ADR 0058).
    inductionNeeded: booking.status === "confirmed" ? await inductionStillNeeded(booking) : false,
    // A deposit to hold it, while it is held and none is paid yet.
    depositPercent:
      booking.holdUntil && (booking.depositPaid ?? 0) === 0 && !(await struckOut(venue.id, booking.phone)).out
        ? (await holdPolicy(venue.id)).depositPercent
        : null,
    addons: (await addonsFor([booking.id])).get(booking.id) ?? [],
    // Who supervises it, where the activity asks for somebody on shift: the role, never the person (lib/rosters.ts).
    supervisedBy: (await rolesOnBookings([booking.id])).get(booking.id) ?? [],
    // Its receipt (a tax invoice where the venue charges SST or GST), once paid.
    receiptUrl: booking.paymentStatus === "paid" && booking.totalPrice > 0 ? receiptPath(booking.code) : null,
    // Once played: where to rate the visit.
    reviewUrl: (await reviewable(booking.code)).ok ? reviewPath(booking.code) : null,
    // Paid online and owed back, or refunded: by when, as the venue promised.
    refunds: await refundStatusFor([booking.id]),
    // Paid at the counter and owed back, handed back, given as credit, or kept on its terms: where it stands, for as long as the
    // booking is listed, from the venue's own records and never because a credit note was written (lib/counter-refunds.ts).
    counterRefund: (await counterRefundStatus([booking.id]))[0] ?? null,
    // A dearer coach's difference on a paid lesson: owed (to pay online where the venue takes it, or at the counter),
    // being paid, or paid and how, with its own receipt (lib/lesson-coaches.ts).
    coachDifferences: booking.coachId
      ? (await coachDifferences({ bookingId: booking.id }))
          .flatMap((d) => (d.state === "cleared" ? [] : [{ ...d, state: d.state }]))
          .map((d) => ({ changeId: d.changeId, amount: d.amount, coach: d.toCoach, state: d.state, via: d.via, receiptUrl: d.receipt ? receiptPath(d.receipt) : null }))
      : [],
    // A lesson the venue moved, while its customer may still cancel it with everything back (lib/lesson-venue-moves.ts).
    movedLesson: booking.coachId && booking.status === "confirmed" ? await openLessonMove(booking.id) : null,
    // The open game on it, where there is one: its players pay their shares there, so the cost is not split here.
    openGameId: await openGameOn(booking.id),
    // Players in it: with any, its time moves through the game's own move, which asks them (lib/game-moves.ts).
    openGamePlayers: game && game.status !== "cancelled" ? game.players : 0,
    // What it is, for the page to say (FAM-10 of the product redesign audit): a class place's class, a lesson's coach.
    classTitle: booking.classId ? ((await getClass(booking.classId))?.name ?? null) : null,
    coachName: booking.coachId ? ((await coachById(booking.coachId))?.name ?? null) : null,
    // A week of a weekly booking: which of how many, by its date among the series' weeks (cancelled ones counted, so a
    // week keeps its number), for the page to say *Week 2 of 8* (B306).
    seriesWeek: booking.seriesCode && booking.classId === null ? await seriesWeekOf(booking.seriesCode, booking.date) : null,
  };
}

async function seriesWeekOf(seriesCode: string, date: string): Promise<{ week: number; of: number } | null> {
  const weeks = ((await getDb().prepare("SELECT DISTINCT date FROM bookings WHERE UPPER(series_code) = UPPER(?) ORDER BY date").all(seriesCode)) as { date: string }[]).map((r) => String(r.date));
  const at = weeks.indexOf(date);
  return weeks.length > 1 && at >= 0 ? { week: at + 1, of: weeks.length } : null;
}

export type MyBookingView = Awaited<ReturnType<typeof myBookingView>>;

/** What the page starts from, read on the server for this request. */
export interface MyBookingStart {
  /** Whether an account is signed in: the page needs not ask. */
  signedIn: boolean;
  /** Signed in: the account's bookings, as `GET /api/my/bookings` answers them; null signed out. */
  mine: AccountBooking[] | null;
  /** The code the address names, made the code it is, to fill the form with; null for none. */
  code: string | null;
  /** Opened from the "your weekly booking ends" email: its renewal unfolded. */
  renew: boolean;
  /** The booking, where the request proved the page may show it; null otherwise. */
  found: MyBookingView | null;
  /** How it was proved: its own link (kept on this device, lib/device-bookings.ts), or the account. */
  via: "link" | "account" | null;
  /** A link that did not open it: run out, or not a working link to a booking (said as the lookup by link says it). */
  refused: { error: string; code?: string } | null;
}

/** The page's start for this request: the address's `code`, `t` and `renew`, and who is signed in (or nobody). */
export async function myBookingStart(input: { user: User | null; code?: string | null; token?: string | null; renew?: boolean }): Promise<MyBookingStart> {
  const { user } = input;
  const typed = input.code?.trim() ? input.code.trim().slice(0, 40) : null;
  const code = typed ? normaliseBookingCode(typed).toUpperCase() : null;
  const token = input.token?.trim() ? input.token.trim().slice(0, 100) : null;
  const start: MyBookingStart = {
    signedIn: user !== null,
    mine: user ? (await accountBookings(user.id)).bookings : null,
    code,
    renew: input.renew === true,
    found: null,
    via: null,
    refused: null,
  };
  if (!code) return start;
  // The booking's own link: the same check as the lookup by link (lib/booking-access.ts `phoneForLink`).
  const check = token ? checkBookingLink(code, token) : null;
  if (check === "ok") {
    const row = (await getDb().prepare("SELECT phone FROM bookings WHERE UPPER(code) = UPPER(?)").get(code)) as { phone: string } | undefined;
    const booking = row ? await findBooking(code, row.phone) : null;
    // No link is put in the page: the address already carries it, and the browser keeps it from there.
    if (booking) return { ...start, found: await myBookingView(booking), via: "link" };
  }
  // One of the signed-in account's own bookings: opened as its list opens it, by its code and the number it was booked with.
  // Not by a link that is not this booking's own (forged, or another booking's with this code put in): that opens nothing,
  // whoever asks, so a link never shows more than the booking it was made for. Its own link run out is still the account's.
  if (user && check !== "invalid") {
    const own = (await getDb()
      .prepare(`SELECT b.phone FROM bookings b WHERE UPPER(b.code) = UPPER(?) AND ${ACCOUNT_BOOKING("b")}`)
      .get(code, user.id, user.id)) as { phone: string } | undefined;
    const booking = own ? await findBooking(code, own.phone) : null;
    if (booking) return { ...start, found: await myBookingView(booking), via: "account" };
  }
  // A link that opened nothing says so, as the lookup by link does; a code alone fills the form and says nothing.
  if (token) {
    const expired = refuse("Q8A_LINK_EXPIRED");
    start.refused = check === "expired" ? { error: expired.error, code: expired.code } : { error: "Booking not found. Check the code and phone number." };
  }
  return start;
}
