import { getDb } from "./db";
import { readGooglePlaceId } from "./google-place-id";
import { googleListingPreview } from "./google-listing-preview";

export async function venueGoogleLocation(venueId: number) {
  const row = await getDb().prepare("SELECT google_place_id, pending_google_place_id, pending_google_unlink_id, published_at, lat, lng, address, area FROM venues WHERE id = ?").get(venueId) as
    { google_place_id: string | null; pending_google_place_id: string | null; pending_google_unlink_id: string | null; published_at: string | null; lat: number | null; lng: number | null; address: string; area: string } | undefined;
  if (!row) return null;
  return { placeId: readGooglePlaceId(row.google_place_id), pendingId: readGooglePlaceId(row.pending_google_place_id),
    pendingUnlinkId: readGooglePlaceId(row.pending_google_unlink_id), address: row.address, area: row.area, lat: row.lat, lng: row.lng,
    live: row.published_at !== null, independent: row.lat !== null && row.lng !== null };
}

/** A proposal does not alter a live venue's public destination. Only an owner may accept or reject. */
export async function changeVenueGoogleLocation(venueId: number, action: unknown, rawId: unknown, owner: boolean) {
  const id = readGooglePlaceId(rawId);
  if (!id || (action !== "propose" && action !== "approve" && action !== "reject"))
    return { ok: false as const, error: "Invalid listing request." };
  if (action !== "propose" && !owner) return { ok: false as const, error: "Only the platform owner can review a listing change." };
  // Validate a new listing through a transient country-restricted provider lookup. Existing location stays usable if unavailable.
  if (action !== "reject" && !await googleListingPreview(id, "en", true))
    return { ok: false as const, error: "Could not verify a current Google listing. Select a current listing or try again." };
  const db = getDb();
  return await db.transaction(async () => {
    const row = await db.prepare("SELECT google_place_id, pending_google_place_id, pending_google_unlink_id, published_at FROM venues WHERE id = ? FOR UPDATE").get(venueId) as
      { google_place_id: string | null; pending_google_place_id: string | null; pending_google_unlink_id: string | null; published_at: string | null } | undefined;
    if (!row) return { ok: false as const, error: "Venue not found." };
    if (row.pending_google_unlink_id) return { ok: false as const, error: "Resolve the disconnection request first." };
    if (action !== "propose") {
      if (row.pending_google_place_id !== id) return { ok: false as const, error: "The listing request changed. Refresh and review it again." };
      if (action === "approve") await db.prepare("UPDATE venues SET google_place_id = ?, pending_google_place_id = NULL WHERE id = ?").run(id, venueId);
      else await db.prepare("UPDATE venues SET pending_google_place_id = NULL WHERE id = ?").run(venueId);
      return { ok: true as const, changed: true, pending: false };
    }
    if (id === row.google_place_id || id === row.pending_google_place_id)
      return { ok: true as const, changed: false, pending: id === row.pending_google_place_id };
    // Even a draft can be awaiting publication review. Do not change the evidence behind that review.
    const pending = await db.prepare("SELECT id FROM venue_applications WHERE venue_id = ? AND status = 'pending' LIMIT 1").get(venueId);
    if (pending) return { ok: false as const, error: "This venue is awaiting publication review. Change the listing after that review." };
    if (row.published_at !== null) {
      await db.prepare("UPDATE venues SET pending_google_place_id = ? WHERE id = ?").run(id, venueId);
      return { ok: true as const, changed: true, pending: true };
    }
    await db.prepare("UPDATE venues SET google_place_id = ?, pending_google_place_id = NULL WHERE id = ?").run(id, venueId);
    await db.prepare("UPDATE venue_applications SET google_place_id = ? WHERE venue_id = ? AND status IN ('draft','rejected')").run(id, venueId);
    return { ok: true as const, changed: true, pending: false };
  })();
}

/** Removal never requires Google to respond, never changes venue coordinates, and never closes a venue. */
export async function disconnectVenueGoogleLocation(venueId: number, action: unknown, input: Record<string, unknown>, owner: boolean) {
  const id = readGooglePlaceId(input.placeId);
  const fail = (error: string) => ({ ok: false as const, error });
  if (!id || !["request-unlink", "approve-unlink", "cancel-unlink"].includes(String(action))) return fail("Invalid listing request.");
  if (action === "approve-unlink" && !owner) return fail("Only the platform owner can approve a live disconnection.");
  const db = getDb();
  return await db.transaction(async () => {
    const row = await db.prepare(`SELECT google_place_id, pending_google_place_id, pending_google_unlink_id, published_at, address, area, lat, lng
      FROM venues WHERE id = ? FOR UPDATE`).get(venueId) as { google_place_id: string | null; pending_google_place_id: string | null; pending_google_unlink_id: string | null; published_at: string | null; address: string; area: string; lat: number | null; lng: number | null } | undefined;
    if (!row || row.google_place_id !== id) return fail("The listing changed. Refresh and review it again.");
    if (action === "cancel-unlink") {
      if (row.pending_google_unlink_id !== id) return fail("The disconnection request changed.");
      await db.prepare("UPDATE venues SET pending_google_unlink_id = NULL WHERE id = ?").run(venueId);
      return { ok: true as const, changed: true, pending: false };
    }
    if (row.pending_google_place_id) return fail("Resolve the pending replacement before disconnecting.");
    const reviewing = await db.prepare("SELECT id FROM venue_applications WHERE venue_id = ? AND status = 'pending' LIMIT 1").get(venueId);
    if (reviewing) return fail("Wait for the publication review to finish.");
    const independent = row.lat !== null && row.lng !== null;
    if (input.confirmed !== true || input.address !== row.address || input.area !== row.area || input.independent !== independent || input.lat !== row.lat || input.lng !== row.lng)
      return fail("Confirm the current fallback destination before disconnecting.");
    if (row.published_at !== null && !independent && !row.address?.trim()) return fail("A live venue needs a usable fallback address or independent pin.");
    if (action === "request-unlink" && row.published_at !== null) {
      if (row.pending_google_unlink_id === id) return { ok: true as const, changed: false, pending: true };
      await db.prepare("UPDATE venues SET pending_google_unlink_id = ? WHERE id = ?").run(id, venueId);
      return { ok: true as const, changed: true, pending: true };
    }
    if (action === "approve-unlink" && (row.published_at === null || row.pending_google_unlink_id !== id))
      return fail("The disconnection request changed. Refresh and review it again.");
    await db.prepare("UPDATE venues SET google_place_id = NULL, pending_google_unlink_id = NULL WHERE id = ?").run(venueId);
    await db.prepare("UPDATE venue_applications SET google_place_id = NULL WHERE venue_id = ? AND status IN ('draft','rejected')").run(venueId);
    return { ok: true as const, changed: true, pending: false };
  })();
}
