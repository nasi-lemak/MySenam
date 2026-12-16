import { readGooglePlaceId } from "./google-place-id";

// Apart from lib/booking-links.ts (which re-exports directionsUrl) and lib/arrival-directions.ts, so a page that only
// draws a directions button (the next-session card on Home and Play) carries only this.

/** Directions to a venue in Google Maps: by its pin where it has one, else by its address; null with neither. */
export function directionsUrl(venue: { lat?: number | null; lng?: number | null; address?: string | null; googlePlaceId?: string | null }): string | null {
  const id = readGooglePlaceId(venue.googlePlaceId);
  if (id) return "https://www.google.com/maps/dir/?" + new URLSearchParams({ api: "1", destination: venue.address?.trim() || "Venue", destination_place_id: id });
  if (typeof venue.lat === "number" && typeof venue.lng === "number")
    return `https://www.google.com/maps/dir/?api=1&destination=${venue.lat},${venue.lng}`;
  const address = venue.address?.trim();
  return address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}` : null;
}

function degrees(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;
}

/** One Google Maps directions link to the venue, for a button: its listing, else its pin, else its address. */
export function venueDirectionsUrl(venue: { lat?: number | null; lng?: number | null; address?: string | null; googlePlaceId?: string | null }): string | null {
  const pin = degrees(venue.lat, 90) && degrees(venue.lng, 180);
  return directionsUrl({ ...venue, lat: pin ? venue.lat : null, lng: pin ? venue.lng : null });
}

/** Whether the venue said anything about parking: a parking destination among its arrival points. */
export function hasParkingGuidance(arrival?: { points: { kind: string }[] } | null): boolean {
  return !!arrival?.points.some(p => p.kind === "parking");
}
