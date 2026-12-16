import { getDb } from "./db";
import { inCountry, readPoint } from "./geo";
import { independentQuickFill, quickFillEnabled, verifyQuickFill } from "./independent-quick-fill";
import { seal, unseal } from "./secrets";
import type { IndependentLocation } from "./independent-location";

type Row = { address: string; area: string; lat: number | null; lng: number | null; google_place_id: string | null; pending_google_place_id: string | null; pending_google_unlink_id: string | null; independent_location: string | null; reviewing: boolean };
async function snapshot(id: number): Promise<Row | undefined> {
  return await getDb().prepare(`SELECT address, area, lat, lng, google_place_id, pending_google_place_id, pending_google_unlink_id, independent_location,
    EXISTS (SELECT 1 FROM venue_applications a WHERE a.venue_id = venues.id AND a.status = 'pending') AS reviewing
    FROM venues WHERE id = ?`).get(id) as Row | undefined;
}
function eligible(r: Row): boolean {
  return r.lat === null && r.lng === null && !r.pending_google_place_id && !r.pending_google_unlink_id && !r.reviewing && !r.independent_location;
}
export async function enrichmentStatus(id: number) {
  const r = await snapshot(id);
  return r ? { available: eligible(r), lookupEnabled: quickFillEnabled(), address: r.address, area: r.area } : null;
}

/** Read only the stored first-party address. Do not ask Google or send its listing data to another provider. */
export async function lookupVenueEnrichment(id: number, adminId: number) {
  const r = await snapshot(id);
  if (!r || !eligible(r) || !quickFillEnabled()) return null;
  const match = await independentQuickFill([r.address, r.area].filter(Boolean).join(", "));
  if (!match) return null;
  const token = seal(JSON.stringify({ purpose: "venue-enrichment", venueId: id, adminId,
    address: r.address, area: r.area, googlePlaceId: r.google_place_id, inner: match.token,
    expires: Date.now() + 15 * 60 * 1000 }));
  return { location: match.location, token };
}

export async function saveVenueEnrichment(id: number, adminId: number, input: Record<string, unknown>) {
  const refuse = (error: string) => ({ ok: false as const, error });
  const r = await snapshot(id);
  if (!r || !eligible(r)) return refuse("The venue location or review state changed. Refresh before trying again.");
  if (input.confirmed !== true || input.address !== r.address || input.area !== r.area)
    return refuse("Confirm the current venue address and independent location.");
  let location: IndependentLocation | null = null;
  let pin: { lat: number; lng: number } | null = null;
  const method = input.method;
  if (method === "geoapify") {
    if (!quickFillEnabled() || typeof input.token !== "string" || input.token.length > 20000) return refuse("Address lookup is unavailable.");
    try {
      const plain = unseal(input.token);
      const p = plain ? JSON.parse(plain) : null;
      if (!p || p.purpose !== "venue-enrichment" || p.venueId !== id || p.adminId !== adminId ||
          p.address !== r.address || p.area !== r.area || p.googlePlaceId !== r.google_place_id ||
          typeof p.expires !== "number" || p.expires <= Date.now()) return refuse("Location suggestion expired. Look up the address again.");
      location = verifyQuickFill(p.inner);
      pin = location && readPoint(location.lat, location.lng);
    } catch { return refuse("Invalid location suggestion."); }
  } else if (method === "gps" || method === "manual") {
    // A browser's GPS reading and manual coordinates are manager-reported, not server-verified proof.
    if (method === "gps" && (typeof input.accuracy !== "number" || !Number.isFinite(input.accuracy) || input.accuracy < 0 || input.accuracy > 100))
      return refuse("Location accuracy is too low. Try again at the venue.");
    pin = readPoint(input.lat, input.lng);
  } else return refuse("Choose an independent location source.");
  if (!pin || !inCountry(pin)) return refuse("The independent location is missing or outside the country.");
  // Atomic compare-and-set; no existing pin, attribution or Google listing is overwritten.
  const result = await getDb().prepare(`UPDATE venues SET lat = ?, lng = ?, pin_source = 'venue-submitted', independent_location = ?
    WHERE id = ? AND lat IS NULL AND lng IS NULL AND independent_location IS NULL
      AND address = ? AND area = ? AND google_place_id IS NOT DISTINCT FROM ?::text
      AND pending_google_place_id IS NULL AND pending_google_unlink_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM venue_applications a WHERE a.venue_id = venues.id AND a.status = 'pending')`)
    .run(pin.lat, pin.lng, location ? JSON.stringify(location) : null, id, r.address, r.area, r.google_place_id);
  if (result.changes !== 1) return refuse("The venue location changed. Refresh before trying again.");
  return { ok: true as const, method, pin };
}
