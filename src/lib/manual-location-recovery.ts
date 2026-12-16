import type { IndependentLocation } from "./independent-location";
import type { AddressDetails } from "./venue-address";

export type ManualLocationSnapshot = {
  name: string;
  address: string;
  area: string;
  details: AddressDetails;
  pin: { lat: number; lng: number } | null;
};

/** Copy only location inputs; contact details, passwords and branch configuration never enter this snapshot. */
export function manualLocationSnapshot(input: ManualLocationSnapshot): ManualLocationSnapshot {
  return { name: input.name, address: input.address, area: input.area,
    details: { ...input.details }, pin: input.pin ? { ...input.pin } : null };
}

/** A refreshed token may replace the old one only for exactly the same provider evidence.
 * Different results require an explicit reset and a fresh acceptance, never silent re-attribution.
 */
export function sameLocationEvidence(a: IndependentLocation, b: IndependentLocation): boolean {
  return a.provider === b.provider && a.attribution === b.attribution && a.license === b.license &&
    a.lat === b.lat && a.lng === b.lng && a.address === b.address && a.area === b.area &&
    a.name === b.name && a.city === b.city && a.state === b.state && a.postcode === b.postcode;
}
