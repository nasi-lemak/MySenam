import { getDb } from "./db";
import { inCountry, readPoint } from "./geo";
import { independentReverseFill, quickFillEnabled, verifyQuickFill } from "./independent-quick-fill";
import { storedIndependentLocation, type IndependentLocation } from "./independent-location";
import { sameLocationEvidence } from "./manual-location-recovery";
import { region } from "./region";
import { encodeAddressDetails, parseAddressDetails, storedAddressDetails, type AddressDetails } from "./venue-address";
import { seal, unseal } from "./secrets";

type Row = {
  address: string; area: string; lat: number | null; lng: number | null;
  google_place_id: string | null; pending_google_place_id: string | null;
  pending_google_unlink_id: string | null; independent_location: unknown;
  address_details: unknown; published_at: string | null;
};
const fields = ["city", "state", "postcode"] as const;
type Field = typeof fields[number];
async function snapshot(id: number, lock = false): Promise<Row | undefined> {
  return await getDb().prepare(`SELECT address, area, lat, lng, google_place_id, pending_google_place_id,
    pending_google_unlink_id, independent_location, address_details, published_at
    FROM venues WHERE id = ?${lock ? " FOR UPDATE" : ""}`).get(id) as Row | undefined;
}
async function reviewing(id: number): Promise<boolean> {
  return !!await getDb().prepare("SELECT id FROM venue_applications WHERE venue_id = ? AND status = 'pending' LIMIT 1").get(id);
}
function detailsOf(row: Row): AddressDetails {
  return storedAddressDetails(row.address_details, row.address, row.area, region().country) ?? {};
}
function eligible(row: Row): boolean {
  const pin = readPoint(row.lat, row.lng);
  return !!pin && inCountry(pin) && !row.pending_google_place_id && !row.pending_google_unlink_id &&
    fields.some(k => !(k === "state" && region().country === "SG") && !detailsOf(row)[k]) &&
    (row.independent_location == null || !!storedIndependentLocation(row.independent_location));
}
/** Snapshot of the exact public address, pin, listing and existing source. */
function anchor(row: Row): string {
  const d = detailsOf(row);
  return JSON.stringify([row.address, row.area, row.lat, row.lng, row.google_place_id, row.published_at,
    storedIndependentLocation(row.independent_location), Object.entries(d).sort(([a], [b]) => a.localeCompare(b))]);
}
export function missingReverseDetails(current: AddressDetails, location: IndependentLocation, country: string): Partial<Record<Field, string>> {
  const result: Partial<Record<Field, string>> = {};
  for (const k of fields) {
    if (current[k]?.trim() || !location[k]?.trim() || (k === "state" && country === "SG")) continue;
    const valid = parseAddressDetails({ [k]: location[k] }, country);
    if (valid?.[k]) result[k] = valid[k];
  }
  return result;
}
export async function venueReverseAddressStatus(id: number) {
  const row = await snapshot(id);
  return row ? { available: quickFillEnabled() && eligible(row) && !await reviewing(id) } : null;
}
export async function lookupVenueReverseAddress(id: number, adminId: number, input: Record<string, unknown>) {
  const row = await snapshot(id);
  if (!row || !quickFillEnabled() || !eligible(row) || await reviewing(id) ||
      input.confirmed !== true || input.address !== row.address || input.area !== row.area ||
      input.lat !== row.lat || input.lng !== row.lng) return null;
  const match = await independentReverseFill({ lat: row.lat!, lng: row.lng! });
  if (!match) return null;
  const previous = storedIndependentLocation(row.independent_location);
  // The schema has one source slot. Never replace evidence of an older accepted result.
  if (previous && !sameLocationEvidence(previous, match.location)) return null;
  const additions = missingReverseDetails(detailsOf(row), match.location, region().country);
  if (!Object.keys(additions).length) return null;
  const token = seal(JSON.stringify({ purpose: "venue-reverse-address", id, adminId, country: region().country,
    anchor: anchor(row), inner: match.token, expires: Date.now() + 15 * 60 * 1000 }));
  return { location: match.location, additions, token };
}
export async function saveVenueReverseAddress(id: number, adminId: number, input: Record<string, unknown>) {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!quickFillEnabled() || input.confirmed !== true || typeof input.token !== "string" || input.token.length > 24000)
    return fail("Confirm a current independent address suggestion.");
  let p: { purpose?: unknown; id?: unknown; adminId?: unknown; country?: unknown; anchor?: unknown; inner?: unknown; expires?: unknown } | null;
  try { const plain = unseal(input.token); p = plain ? JSON.parse(plain) : null; }
  catch { return fail("Invalid location suggestion."); }
  if (!p || p.purpose !== "venue-reverse-address" || p.id !== id || p.adminId !== adminId ||
      p.country !== region().country || typeof p.expires !== "number" || !Number.isFinite(p.expires) || p.expires <= Date.now())
    return fail("Location suggestion expired or belongs to another venue.");
  const location = verifyQuickFill(p.inner);
  if (!location) return fail("Location suggestion expired.");
  return await getDb().transaction(async () => {
    const row = await snapshot(id, true);
    if (!row || !eligible(row) || await reviewing(id) || anchor(row) !== p.anchor)
      return fail("Venue details or review state changed. Refresh and try again.");
    const previous = storedIndependentLocation(row.independent_location);
    if (previous && !sameLocationEvidence(previous, location)) return fail("Existing location source must be preserved.");
    const current = detailsOf(row);
    const additions = missingReverseDetails(current, location, region().country);
    if (!Object.keys(additions).length) return fail("No missing address details.");
    const updated = { ...current, ...additions };
    // Only supplemental details and their source; routing address and pin never change.
    await getDb().prepare("UPDATE venues SET address_details = ?, independent_location = ? WHERE id = ?")
      .run(encodeAddressDetails(updated, row.address, row.area), JSON.stringify(previous ?? location), id);
    return { ok: true as const, addressDetails: updated };
  })();
}
