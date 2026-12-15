import { applyConcession, applyPlaceConcession } from "./concessions";
import { placeFor, refuse } from "./entitlements";
import { applyPromo, getBookingById, type CounterPromoAsk } from "./store";
import type { Booking, Refusal } from "./types";
import { isValidDateString } from "./time";

/**
 * The discounts a booking just made asks for, put on in the one order
 * (lib/discounts.ts; docs/features/pricing.md#discounts-together): the
 * booking's own concession, then each person's own concession on their place,
 * then a promo code, worked out on what the court time costs by then. Every
 * path that makes a booking with discounts calls this, with what it was asked:
 * the booking form and the counter (app/api/bookings, the same route) and the
 * venue's API key (app/api/v1/bookings), so the same request gives the same
 * price, rounding, place shares, usage limits and refusals on each.
 *
 * Best-effort, as paying is: a discount refused leaves the booking standing at
 * the price before it, and says why (the first refusal of each kind). A
 * concession asked for is taken on the word of whoever booked (the customer
 * online, the venue at its counter or through its system): proof is looked at
 * when the person arrives (`concession_check`, lib/concessions.ts), as for any
 * concession. The bookings are updated in place to what they cost now.
 */

export interface AskedDiscounts {
  /** A concession for the whole booking (or the only place on it). */
  concessionId?: unknown;
  /** One person's own concession on their place (lib/entitlements.ts `readPlaceConcessions`); null is the customer's own. */
  placeConcessions?: { participantId: number | null; concessionId: number }[];
  /** A promo code, as typed. */
  promoCode?: unknown;
  /** The customer's permission at the counter, as the desk looked it up (lib/counter-promo.ts); checked again and used up at the claim, never the booking's owner. */
  counterPromo?: CounterPromoAsk;
}

export interface DiscountOutcome {
  concessionError: { error: string; code?: string; vars?: Record<string, string | number> } | null;
  promoError: string | null;
  /** Its code, where it has one (ONE_DISCOUNT, STK_NOT_COMBINABLE…), for the caller to say it in its own words. */
  promoErrorCode: string | null;
  /** What the code took off, over all the bookings. */
  discount: number;
}

export async function applyAskedDiscounts(bookings: Booking[], asked: AskedDiscounts): Promise<DiscountOutcome> {
  // A concession price the customer said is theirs (lib/concessions.ts), shown
  // at the counter. Like a code, best-effort: refused, the booking stands at
  // the full price and says why. Concessions come before a code, whose discount is worked out on the
  // lower price where the venue and the code allow both (lib/discounts.ts).
  let concessionError: DiscountOutcome["concessionError"] = null;
  if (Number.isInteger(asked.concessionId)) {
    for (const booking of bookings) {
      const applied = await applyConcession(booking.id, asked.concessionId as number);
      if (!applied.ok) {
        if (!concessionError) concessionError = { error: applied.error, code: applied.code, vars: applied.vars };
        continue;
      }
      // As stored now: the lower price, and which concession, for the confirmation.
      Object.assign(booking, (await getBookingById(booking.id)) ?? {});
    }
  }
  // Each person's own concession, on their own place (a child's price for one child of three).
  // On several courts, on the court that person is on.
  for (const one of asked.placeConcessions ?? []) {
    let applied = false;
    for (const booking of bookings) {
      if (!(await placeFor(booking.id, one.participantId))) continue;
      const done = await applyPlaceConcession(booking.id, one.concessionId, one.participantId);
      if (!done.ok) {
        if (!concessionError) concessionError = { error: done.error, code: done.code, vars: done.vars };
        applied = true;
        continue;
      }
      applied = true;
      Object.assign(booking, (await getBookingById(booking.id)) ?? {});
    }
    if (!applied && !concessionError) concessionError = { error: "That person is not taking part in this booking.", code: "ENT_NOT_ON_BOOKING" };
  }

  // A code is claimed before anything is settled, so paying from credit or a
  // pass charges the discounted figure. Like paying, it is best-effort: a code
  // that has run out leaves the booking standing at full price with the reason.
  let promoError: string | null = null;
  let promoErrorCode: string | null = null;
  let discount = 0;
  if (typeof asked.promoCode === "string" && asked.promoCode.trim() !== "") {
    for (const booking of bookings) {
      const applied = await applyPromo(booking.id, asked.promoCode, asked.counterPromo);
      if (!applied.ok) {
        if (!promoError) {
          promoError = applied.error;
          promoErrorCode = applied.code ?? null;
        }
      } else {
        booking.totalPrice = applied.newTotal;
        discount += applied.discount;
      }
    }
  }
  return { concessionError, promoError, promoErrorCode, discount };
}

/**
 * The total the customer was shown, in cents, as a request carries it (`expectedTotal`): null where none was given,
 * undefined where what was given is no whole number of cents (the caller answers 400).
 */
export function readExpectedTotal(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100_000_000 ? value : undefined;
}

/**
 * Each week's price the customer was shown for a weekly booking, as a request carries it (`expectedWeeks`: each week's
 * date to whole cents): null where none was given, undefined where it is not that shape (the caller answers 400).
 */
export function readExpectedWeeks(value: unknown): Map<string, number> | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0 || entries.length > 60) return undefined;
  const weeks = new Map<string, number>();
  for (const [date, cents] of entries) {
    if (!isValidDateString(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return undefined;
    const one = readExpectedTotal(cents);
    if (one === null || one === undefined) return undefined;
    weeks.set(date, one);
  }
  return weeks;
}

/**
 * Why a booking just made, with its discounts put on, must not go on to be settled or charged, or null (ADR 0054):
 * a discount or concession that was asked for and refused, where the request settles the booking at once (credit, a
 * pass, the counter, an account), is a refusal, never the full price taken quietly; and a total other than the one
 * the customer was shown (`expectedTotal`, cents: over all the bookings the request made, within a sen for each
 * booking's rounding) is refused with the price now, whatever the cause (a rate or tier edit, a code that ran out,
 * a lapsed membership). The caller discards the bookings (lib/coaching.ts `discardBooking`) and answers the refusal.
 */
export function priceRefusal(
  bookings: (Pick<Booking, "totalPrice"> & { date?: string })[],
  expectedCents: number | null,
  discounts: Pick<DiscountOutcome, "promoError" | "promoErrorCode" | "concessionError">,
  settlesNow: boolean,
  expectedWeeks: Map<string, number> | null = null
): Refusal | null {
  // A weekly booking whose every week's price was shown (`expectedWeeks`, the booking form's preview: each week priced
  // on its own date, with a code on the weeks it covers): no week is charged above what was shown for it (a sen for
  // rounding). A code refused on a week shown without it is what the customer accepted; one refused on a week shown
  // with it makes that week dearer, so the request is refused with the price now, which pressing Book again accepts
  // (`expectedTotal` then, the whole). A week skipped (taken meanwhile) is not charged. A concession refused still
  // refuses, as below.
  if (expectedWeeks && bookings.length > 0) {
    if (settlesNow && discounts.concessionError)
      return refuse("DISCOUNT_NOT_APPLIED", { reason: discounts.concessionError.error });
    const now = Math.round(bookings.reduce((sum, b) => sum + b.totalPrice, 0) * 100);
    const changed = () => refuse("PRICE_CHANGED", { amount: (now / 100).toFixed(2), cents: now });
    // A provided per-date preview must cover every booked date; never silently fall
    // back to an unchecked price because a date is missing. A weekly preview has
    // exactly one booking per date, not a group of courts on the same date.
    const dates = new Set<string>();
    for (const b of bookings) {
      if (!b.date || !expectedWeeks.has(b.date) || dates.has(b.date)) return changed();
      dates.add(b.date);
    }
    // Explicit acceptance of a revised total after a price-change refusal retains
    // the existing retry contract. Otherwise the ceiling is independent per date.
    const shown =
      expectedCents !== null
        ? Math.abs(now - expectedCents) <= bookings.length
        : bookings.every((b) => Math.round(b.totalPrice * 100) <= expectedWeeks.get(b.date!)! + 1);
    return shown ? null : changed();
  }
  if (settlesNow && (discounts.promoError || discounts.concessionError))
    return refuse("DISCOUNT_NOT_APPLIED", { reason: discounts.promoError ?? discounts.concessionError?.error ?? "" });
  if (expectedCents === null) return null;
  const now = Math.round(bookings.reduce((sum, b) => sum + b.totalPrice, 0) * 100);
  if (Math.abs(now - expectedCents) <= bookings.length) return null;
  return refuse("PRICE_CHANGED", { amount: (now / 100).toFixed(2), cents: now });
}
