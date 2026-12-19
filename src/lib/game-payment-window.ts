import { getDb } from "./db";

// Activation requires integrated settlement, expiry, terms, UI and notification review: a constant in code, never an
// environment toggle or a venue-accessible switch (lib/game-settings-ready.ts, where staff screens read it too).
import { GAME_SHARE_DEADLINES_READY } from "./game-settings-ready";
export { GAME_SHARE_DEADLINES_READY };
export const MIN_SHARE_PAYMENT_MINUTES = 5;
export const MAX_SHARE_PAYMENT_MINUTES = 1440;

export type GamePaymentWindow = { minutes: number | null };

export function parseGamePaymentWindow(input: Record<string, unknown>): GamePaymentWindow | null {
  const minutes = input.minutes;
  return minutes === null || (typeof minutes === "number" && Number.isInteger(minutes) &&
    minutes >= MIN_SHARE_PAYMENT_MINUTES && minutes <= MAX_SHARE_PAYMENT_MINUTES) ? { minutes } : null;
}

export async function venueGamePaymentWindow(venueId: number): Promise<GamePaymentWindow | null> {
  const row = (await getDb().prepare("SELECT game_share_payment_minutes FROM venues WHERE id = ?").get(venueId)) as { game_share_payment_minutes: number | null } | undefined;
  return row ? { minutes: row.game_share_payment_minutes == null ? null : Number(row.game_share_payment_minutes) } : null;
}

export async function setVenueGamePaymentWindow(venueId: number, value: GamePaymentWindow): Promise<boolean> {
  const result = await getDb().prepare("UPDATE venues SET game_share_payment_minutes = ? WHERE id = ?").run(value.minutes, venueId);
  return result.changes === 1;
}

/** Pure selection, separate from the rollout gate. Free, counter-only, demo and group roll-call games are exempt.
 * Roll-call re-entry requires additional verification before deadlines can be enabled there.
 */
export function chooseGamePaymentWindow(input: {
  ready: boolean; minutes: number | null; share: number; courtPaid: boolean; online: boolean; demo: boolean; rollCall: boolean;
}): number | null {
  return input.ready && input.share > 0 && !input.courtPaid && input.online && !input.demo && !input.rollCall
    ? parseGamePaymentWindow({ minutes: input.minutes })?.minutes ?? null : null;
}

/** A new game's own snapshot; never reread the preference to shorten an existing place.
 * Called in the booking creation transaction. No activation while readiness remains false.
 */
export async function newGamePaymentWindow(bookingId: number, share: number, rollCall: boolean): Promise<number | null> {
  if (!GAME_SHARE_DEADLINES_READY) return null;
  const row = (await getDb().prepare(
    `SELECT v.game_share_payment_minutes, (b.payment_status = 'paid') AS court_paid, b.demo,
       EXISTS (SELECT 1 FROM venue_payment_accounts a WHERE a.venue_id = v.id AND a.enabled = 1) AS online
       FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id WHERE b.id = ?`
  ).get(bookingId)) as { game_share_payment_minutes: number | null; court_paid: boolean; demo: number; online: boolean } | undefined;
  if (!row) return null;
  return chooseGamePaymentWindow({ ready: GAME_SHARE_DEADLINES_READY, minutes: row.game_share_payment_minutes,
    share, courtPaid: Boolean(row.court_paid), online: Boolean(row.online), demo: Boolean(row.demo), rollCall });
}
