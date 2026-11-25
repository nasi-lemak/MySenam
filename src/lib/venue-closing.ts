import { getDb } from "./db";
import { errorText, translator } from "./i18n";
import type { Refusal } from "./types";

/**
 * Whether a venue is closing for good, for the paths that sell (ADR 0093; the close-down itself is lib/venue-closedown.ts).
 *
 * Kept apart from the close-down so the booking, sales and entry paths can ask without reading the money paths it settles with.
 * From the moment the platform owner starts a close-down (`venues.closed_at`, the venue's closing date, is set) nothing new is sold
 * there: no booking (online, at the counter, by its API or a class), no sign-up, membership, pass, gift voucher, credit or entry. What
 * was booked up to the closing date stands. The same refusal (`VC_CLOSING`, with the venue and its date) is said in the customer's
 * language and, by its code, in the staff's.
 */

const ENGLISH = translator("en");

/** The refusal for a venue closing on `date` (also once it is marked closed). */
export function closingRefusalFor(venue: { name: string; closedAt?: string | null }): Refusal | null {
  if (!venue.closedAt) return null;
  const vars = { venue: venue.name, date: venue.closedAt };
  return { ok: false, error: errorText(ENGLISH, "VC_CLOSING", vars), code: "VC_CLOSING", vars };
}

/** Why nothing new may be sold or booked at this venue because it is closing, or null. */
export async function closingRefusal(venueId: number | null | undefined): Promise<Refusal | null> {
  if (venueId === null || venueId === undefined) return null;
  const row = (await getDb().prepare("SELECT name, closed_at FROM venues WHERE id = ?").get(venueId)) as
    | { name: string; closed_at: string | null }
    | undefined;
  return row ? closingRefusalFor({ name: row.name, closedAt: row.closed_at }) : null;
}

/**
 * In SQL: the venues whose stored credit no longer keeps an account from being erased: marked closed, with every venue that shares
 * their credit (a business's branches share one pot) marked closed too. Credit that can still be spent somewhere is still the
 * customer's money, held for them.
 */
export const CREDIT_RELEASED_VENUES = `SELECT v.id FROM venues v WHERE v.closed_marked_at IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM venues o WHERE COALESCE(o.business_id, -o.id) = COALESCE(v.business_id, -v.id) AND o.closed_marked_at IS NULL)`;

/** In SQL: venues marked closed, whose passes and memberships can no longer be used and so keep no account from being erased. */
export const CLOSED_VENUES = "SELECT id FROM venues WHERE closed_marked_at IS NOT NULL";
