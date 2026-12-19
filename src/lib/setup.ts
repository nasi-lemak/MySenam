import { getDb } from "./db";
import { readGuide } from "./guide/answers";
import { setupComplete, setupSteps, takesMoneyOnline, type SetupFacts, type SetupStepState } from "./setup-steps";
import { holidayState } from "./peak";
import type { MyState } from "./holiday-calendar";
import { todayISO } from "./time";
import { venueZoneOf } from "./zones";

/**
 * How far a newly approved venue has got with setting itself up.
 *
 * An approved venue starts with a name, an address and nothing to book, and
 * its owner's first sight of the dashboard was an empty day list with eight
 * tabs and no word on where to start. The checklist built on this says where:
 * courts and rates, then opening hours, then a booking of their own to see
 * what a customer sees, and, where money is taken online, the cancellation
 * terms reviewed — with taking payment online, photos and facilities, the
 * public holidays priced like the weekend (filled in for the state its
 * address names), and what the counter sells (passes, membership plans) as
 * optional extras.
 *
 * This reads the venue's facts; which steps there are, which are needed and
 * whether each is done is `setupSteps` (lib/setup-steps.ts), the one rule the
 * venue guide's plan uses too (COM-04). Each step is read from what the venue
 * has actually done, not ticked by hand, except the hours: whether they are
 * right is the owner's call, so saving the venue's details, or saying they
 * are right as they are, counts. Saying they know their way round
 * (`dismissed`) folds the checklist to one line, with a way to show it again
 * (`restoreSetup`); it never hides it for good.
 */
export interface VenueSetup extends SetupFacts {
  venueId: number;
  dismissed: boolean;
  /** The steps, needed or not and done or not (`setupSteps`), in the checklist's order. */
  steps: SetupStepState[];
  /** Every needed step done. */
  complete: boolean;
  /** The state the venue's address names, whose holidays the holidays step fills in (Malaysia; null where none is named). */
  holidayState: MyState | null;
}

const key = (what: "details_checked" | "dismissed", venueId: number) => `setup.${what}.${venueId}`;

async function flag(name: string): Promise<boolean> {
  return (await getDb().prepare("SELECT 1 AS yes FROM settings WHERE key = ?").get(name)) !== undefined;
}

async function setFlag(name: string): Promise<void> {
  await getDb()
    .prepare("INSERT INTO settings (key, value) VALUES (?, datetime('now')) ON CONFLICT (key) DO NOTHING")
    .run(name);
}

export async function venueSetup(venueId: number): Promise<VenueSetup> {
  const db = getDb();
  const { courts } = (await db.prepare("SELECT COUNT(*) AS courts FROM courts WHERE venue_id = ?").get(venueId)) as {
    courts: number;
  };
  const testBooking =
    (await db
      .prepare("SELECT 1 FROM bookings b JOIN courts c ON c.id = b.court_id WHERE c.venue_id = ? LIMIT 1")
      .get(venueId)) !== undefined;
  const onlinePayment =
    (await db.prepare("SELECT 1 FROM venue_payment_accounts WHERE venue_id = ? AND enabled = 1").get(venueId)) !==
    undefined;
  const detailsChecked = await flag(key("details_checked", venueId));
  const photos = (await db.prepare("SELECT 1 FROM venue_photos WHERE venue_id = ? LIMIT 1").get(venueId)) !== undefined;
  const facilities =
    (await db.prepare("SELECT 1 FROM venues WHERE id = ? AND cardinality(amenities) > 0").get(venueId)) !== undefined;
  const counterSells =
    (await db
      .prepare(
        "SELECT 1 FROM pass_products WHERE venue_id = ? AND retired_at IS NULL UNION ALL SELECT 1 FROM membership_plans WHERE venue_id = ? AND retired_at IS NULL LIMIT 1"
      )
      .get(venueId, venueId)) !== undefined;
  // Money taken online, by the one rule (`takesMoneyOnline`): the facts the venue profile reads for it, read here the same way.
  const payToHold = (await db.prepare("SELECT 1 FROM venues WHERE id = ? AND pay_to_hold = 1").get(venueId)) !== undefined;
  const paidOnline = (await db.prepare("SELECT 1 FROM online_payments WHERE venue_id = ? AND status = 'paid' LIMIT 1").get(venueId)) !== undefined;
  // The guide's review of the cancellation terms, read as the guide reads it (lib/guide/answers.ts).
  const cancellationReviewed = (await readGuide(venueId)).acknowledged["cancellation-terms"] !== undefined;
  // Holidays to come on its list, read as the venue profile reads them (lib/guide/profile.ts `rates.holidays`).
  const where = (await db.prepare("SELECT time_zone, lat, lng FROM venues WHERE id = ?").get(venueId)) as
    | { time_zone: string | null; lat: number | null; lng: number | null }
    | undefined;
  const today = todayISO(venueZoneOf(where ?? {}));
  const holidays = (await db.prepare("SELECT 1 FROM venue_holidays WHERE venue_id = ? AND date >= ? LIMIT 1").get(venueId, today)) !== undefined;
  const facts: SetupFacts = {
    courts,
    detailsChecked,
    testBooking,
    onlinePayment,
    photos,
    facilities,
    counterSells,
    onlineMoney: takesMoneyOnline({ accountEnabled: onlinePayment, payToHold, paidOnline }),
    cancellationReviewed,
    holidays,
  };
  const steps = setupSteps(facts);
  return {
    venueId,
    ...facts,
    dismissed: await flag(key("dismissed", venueId)),
    steps,
    complete: setupComplete(steps),
    holidayState: await holidayState(venueId),
  };
}

/** The owner has looked at their hours and details: saved them, or said they are right. */
export async function markDetailsChecked(venueId: number): Promise<void> {
  await setFlag(key("details_checked", venueId));
}

/** "I know my way round": the checklist for this venue folded to its one line, until somebody shows it again. */
export async function dismissSetup(venueId: number): Promise<void> {
  await setFlag(key("dismissed", venueId));
}

/** "Show again": the checklist for this venue in full once more. */
export async function restoreSetup(venueId: number): Promise<void> {
  await getDb().prepare("DELETE FROM settings WHERE key = ?").run(key("dismissed", venueId));
}
