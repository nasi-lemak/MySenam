import { ENTRY_COUNTS_FOR } from "./access";
import { getDb } from "./db";
import { OPEN_TO_CUSTOMERS, mayShowVenue } from "./listing";
import { listVenuesByIds } from "./store";
import { todayISO } from "./time";
import type { Court, Venue } from "./types";

/**
 * Favourite venues (docs/features/discovery.md#favourite-venues): venues a signed-in customer saved by hand, with the
 * heart on a venue's page or card. Never worked out from what they book (that is [Your usual](./usual.ts)), never shared,
 * counted or used to suggest anything.
 *
 * A saved row is not a way in: who may see each venue is decided every time the list is read, by the rules every list
 * follows (lib/listing.ts). Live, not closing or closed for good, and either not private or private with this account on
 * its list today (lib/access.ts `ENTRY_COUNTS_FOR`). A venue that drops out of sight drops out of the list and comes back
 * if it returns; its row stays until the customer takes it off.
 */

/** The most venues one account may keep: plenty for anybody, not a way to fill a table. */
export const MAX_FAVOURITES = 100;

/** In SQL, for venue `v`: one this account may see in its favourites. Two parameters: the date, then the account twice. */
const VISIBLE = `${OPEN_TO_CUSTOMERS} AND v.closed_at IS NULL AND (v.access <> 'private' OR EXISTS (
  SELECT 1 FROM venue_access_list a WHERE a.venue_id = v.id AND (a.expires_on IS NULL OR a.expires_on >= ?) AND ${ENTRY_COUNTS_FOR}))`;

export type FavouriteResult = { ok: true } | { ok: false; status: 404 | 409; error: string };

/**
 * Save a venue: only one this account may see now (a private one only while it is on its list; a draft or a venue off
 * the marketplace never). Saving again changes nothing.
 */
export async function addFavourite(userId: number, venueId: number): Promise<FavouriteResult> {
  const seen = await mayShowVenue(venueId, { admin: null, userId });
  if (!seen.show || seen.preview) return { ok: false, status: 404, error: "Venue not found." };
  const closing = (await getDb().prepare("SELECT closed_at FROM venues WHERE id = ?").get(venueId)) as { closed_at: string | null } | undefined;
  if (!closing || closing.closed_at !== null) return { ok: false, status: 404, error: "Venue not found." };
  const db = getDb();
  const { n } = (await db.prepare("SELECT COUNT(*)::int AS n FROM favourite_venues WHERE user_id = ?").get(userId)) as { n: number };
  if (n >= MAX_FAVOURITES) {
    const already = await db.prepare("SELECT 1 FROM favourite_venues WHERE user_id = ? AND venue_id = ?").get(userId, venueId);
    if (!already) return { ok: false, status: 409, error: `You can keep up to ${MAX_FAVOURITES} favourite venues.` };
  }
  await db.prepare("INSERT INTO favourite_venues (user_id, venue_id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(userId, venueId);
  return { ok: true };
}

/** Take a venue off: whether or not it can still be seen, and whether or not it was saved. */
export async function removeFavourite(userId: number, venueId: number): Promise<void> {
  await getDb().prepare("DELETE FROM favourite_venues WHERE user_id = ? AND venue_id = ?").run(userId, venueId);
}

/** The ids of the venues this account saved and may see, the latest saved first; on a storefront, only its venues. */
export async function favouriteIds(userId: number, opts: { venueIds?: number[] } = {}): Promise<number[]> {
  if (opts.venueIds && opts.venueIds.length === 0) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT f.venue_id FROM favourite_venues f JOIN venues v ON v.id = f.venue_id
        WHERE f.user_id = ? AND ${VISIBLE}${opts.venueIds ? " AND v.id = ANY(?::int[])" : ""}
        ORDER BY f.created_at DESC, f.venue_id DESC`
    )
    .all(userId, todayISO(), userId, userId, ...(opts.venueIds ? [opts.venueIds] : []))) as { venue_id: number }[];
  return rows.map((r) => r.venue_id);
}

/** The venues themselves, with their resources, for their cards: the latest saved first, at most `limit`. */
export async function favouriteVenues(userId: number, opts: { venueIds?: number[]; limit?: number } = {}): Promise<(Venue & { courts: Court[] })[]> {
  const ids = (await favouriteIds(userId, opts)).slice(0, opts.limit ?? MAX_FAVOURITES);
  const venues = await listVenuesByIds(ids);
  return ids.map((id) => venues.find((v) => v.id === id)).filter((v): v is Venue & { courts: Court[] } => v !== undefined);
}

/** For *Download my data*: every venue this account saved, as saved, whether it can still be seen or not. */
export async function favouritesExport(userId: number): Promise<{ venue: string; saved_at: string }[]> {
  return (await getDb()
    .prepare(
      `SELECT v.name AS venue, f.created_at AS saved_at FROM favourite_venues f JOIN venues v ON v.id = f.venue_id
        WHERE f.user_id = ? ORDER BY f.created_at`
    )
    .all(userId)) as { venue: string; saved_at: string }[];
}
