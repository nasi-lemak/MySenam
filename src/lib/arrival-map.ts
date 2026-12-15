import { arrivalPoints, type ArrivalDetails, type ArrivalKind, type ArrivalPin } from "./arrival-details";

export type ArrivalMapKind = "venue" | ArrivalKind;
export type ArrivalMapDestination = ArrivalPin & { kind: ArrivalMapKind; name?: string };

/** Public destinations only; invalid or absent pins never become a fabricated map point. */
export function arrivalMapDestinations(venue: { lat?: number | null; lng?: number | null; arrivalDetails?: ArrivalDetails | null }): ArrivalMapDestination[] {
  const result: ArrivalMapDestination[] = [];
  const add = (kind: ArrivalMapKind, lat: unknown, lng: unknown, name?: string) => {
    if (typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) &&
        Math.abs(lat) <= 90 && Math.abs(lng) <= 180) result.push({ kind, lat, lng, ...(name ? { name } : {}) });
  };
  add("venue", venue.lat, venue.lng);
  for (const point of arrivalPoints(venue.arrivalDetails)) add(point.kind, point.lat, point.lng, point.name);
  return result;
}

/** Native navigation remains optional. No origin, proof, user or booking information. */
export function arrivalNavigation(p: ArrivalPin) {
  const destination = encodeURIComponent(p.lat + "," + p.lng);
  return [
    { label: "Google Maps", href: "https://www.google.com/maps/dir/?api=1&destination=" + destination },
    { label: "Apple Maps", href: "https://maps.apple.com/directions?destination=" + destination },
    { label: "Waze", href: "https://waze.com/ul?ll=" + destination + "&navigate=yes" },
  ];
}
