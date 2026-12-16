import { readArrivalCoordinateOrigin, type ArrivalCoordinateOrigin } from "./coordinate-provenance";
import { locationCredit, type LocationCredit } from "./independent-location";
import type { AddressDetails } from "./venue-address";
import { directionsUrl } from "./booking-links";
import { readGooglePlaceId } from "./google-place-id";
import type { Amenity } from "./facilities";
import { slotStartsAt } from "./time";
import type { Booking, Venue } from "./types";

export const ARRIVAL_KINDS = ["parking", "entrance", "dropoff"] as const;
export type ArrivalKind = (typeof ARRIVAL_KINDS)[number];
export const MAX_ARRIVAL_POINTS = 6;
export const ARRIVAL_NOTE_LIMIT = 300;
export const ARRIVAL_NAME_LIMIT = 80;

export interface ArrivalPoint {
  kind: ArrivalKind;
  name: string;
  note: string;
  lat: number | null;
  lng: number | null;
  /** How a pin was submitted (the channel, never a verified data source); only on a pinned point (lib/coordinate-provenance.ts). */
  coordinateOrigin?: ArrivalCoordinateOrigin;
}

export interface VenueArrival {
  note: string;
  points: ArrivalPoint[];
}

export type ArrivalPin = { lat: number; lng: number };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim().length <= max ? value.trim() : undefined;
}

function coordinate(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;
}

/** Undefined represents an invalid edit. Null explicitly clears the public details. */
export function readVenueArrival(value: unknown): VenueArrival | null | undefined {
  if (value === null) return null;
  if (!record(value) || !Array.isArray(value.points) || value.points.length > MAX_ARRIVAL_POINTS) return undefined;
  const note = text(value.note, ARRIVAL_NOTE_LIMIT);
  if (note === undefined) return undefined;
  const points: ArrivalPoint[] = [];
  for (const p of value.points) {
    if (!record(p)) return undefined;
    const kind = ARRIVAL_KINDS.find(k => p.kind === k);
    const name = text(p.name, ARRIVAL_NAME_LIMIT);
    const detail = text(p.note, ARRIVAL_NOTE_LIMIT);
    if (!kind || !name || detail === undefined) return undefined;
    const origin = p.coordinateOrigin === undefined ? undefined : readArrivalCoordinateOrigin(p.coordinateOrigin);
    if (p.coordinateOrigin !== undefined && !origin) return undefined;
    const { lat, lng } = p;
    if (lat === null && lng === null) {
      if (!detail) return undefined;
      points.push({ kind, name, note: detail, lat, lng });
    } else {
      if (!coordinate(lat, 90) || !coordinate(lng, 180)) return undefined;
      points.push({ kind, name, note: detail, lat, lng, ...(origin ? { coordinateOrigin: origin } : {}) });
    }
  }
  return note || points.length ? { note, points } : null;
}

/** The arrival record as the venue shows it: without each pin's submission origin. */
export function arrivalWithoutOrigins(arrival: VenueArrival | null): VenueArrival | null {
  return arrival && { note: arrival.note, points: arrival.points.map(({ coordinateOrigin: _origin, ...point }) => point) };
}

/**
 * The stored arrival record. Each pin's `coordinateOrigin` (how it was submitted) is kept with it in the column but
 * left out of what the venue reads as (`Venue.arrival`, shown and edited as before); `withOrigins` reads it too, for
 * the save that carries it forward (`arrivalWithProvenance`, lib/store.ts's `venueArrivalWithOrigins`).
 */
export function storedVenueArrival(value: string | null | undefined, { withOrigins = false }: { withOrigins?: boolean } = {}): VenueArrival | null {
  if (!value) return null;
  try {
    const arrival = readVenueArrival(JSON.parse(value)) ?? null;
    return withOrigins ? arrival : arrivalWithoutOrigins(arrival);
  } catch {
    return null;
  }
}

/** How far a destination may be from the venue's own pin: a car park across the road, not a typo or swapped numbers. */
export const ARRIVAL_POINT_MAX_M = 2000;

/** Points whose pin is further than that from the venue's pin, in order: refused when staff save them. */
export function arrivalPointsTooFar(arrival: VenueArrival, venue: { lat: number | null; lng: number | null }, distance: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number): string[] {
  if (venue.lat === null || venue.lng === null) return [];
  const pin = { lat: venue.lat, lng: venue.lng };
  return arrival.points.filter(p => p.lat !== null && p.lng !== null && distance(pin, { lat: p.lat, lng: p.lng }) > ARRIVAL_POINT_MAX_M).map(p => p.name);
}

/**
 * The submission channel of each pin as saved: a pin already on record keeps what it had (`unknown` for one
 * saved before provenance was kept), matched by its coordinates so renaming, reordering or a new note keeps it; a new or
 * moved pin is `venue-submitted`, with only the editing method the form reported (map or typed). Never a data source.
 */
export function arrivalWithProvenance(next: VenueArrival | null, previous?: VenueArrival | null): VenueArrival | null {
  if (!next) return null;
  const before = previous?.points ?? [];
  return {
    note: next.note,
    points: next.points.map(({ coordinateOrigin: reported, ...point }) => {
      if (point.lat === null || point.lng === null) return point;
      const existing = before.find(b => b.lat === point.lat && b.lng === point.lng);
      const coordinateOrigin: ArrivalCoordinateOrigin = existing
        ? existing.coordinateOrigin ?? { source: "unknown" }
        : { source: "venue-submitted", ...(reported?.reportedMethod ? { reportedMethod: reported.reportedMethod } : {}) };
      return { ...point, coordinateOrigin };
    }),
  };
}

export { hasParkingGuidance } from "./directions-url";

// The directions links to a destination are `arrivalDirections` (lib/arrival-directions.ts).

const ARRIVAL_AMENITIES = ["free_parking", "paid_parking", "transit", "wheelchair"] as const satisfies readonly Amenity[];
export type ArrivalAmenity = (typeof ARRIVAL_AMENITIES)[number];
/** What a signed-in player's upcoming session shows of its venue: where it is and how to get there, nothing else. */
export type ArrivalVenue = { address: string; lat: number | null; lng: number | null; amenities: ArrivalAmenity[]; googlePlaceId?: string; addressDetails?: AddressDetails | null; locationCredit?: LocationCredit | null; arrival?: VenueArrival };

/** Only the venue destination and reported facilities; never booking or player credentials. */
export function arrivalVenue(venue: Pick<Venue, "address" | "lat" | "lng" | "amenities"> & Partial<Pick<Venue, "arrival" | "googlePlaceId" | "addressDetails" | "independentLocation">> & { locationCredit?: LocationCredit | null }): ArrivalVenue {
  const pin = typeof venue.lat === "number" && Number.isFinite(venue.lat) && Math.abs(venue.lat) <= 90 &&
    typeof venue.lng === "number" && Number.isFinite(venue.lng) && Math.abs(venue.lng) <= 180;
  const arrival = venue.arrival ? readVenueArrival(venue.arrival) : null;
  const googlePlaceId = readGooglePlaceId(venue.googlePlaceId);
  const credit = locationCredit(venue.independentLocation ?? venue.locationCredit);
  return { ...(credit ? { locationCredit: credit } : {}), address: venue.address?.trim() ?? "", lat: pin ? venue.lat : null, lng: pin ? venue.lng : null,
    ...(googlePlaceId ? { googlePlaceId } : {}),
    ...(venue.addressDetails ? { addressDetails: venue.addressDetails } : {}),
    amenities: ARRIVAL_AMENITIES.filter(a => venue.amenities?.includes(a)), ...(arrival ? { arrival } : {}) };
}

/** Google Maps directions to the venue: its listing, else its pin, else its address. */
export function arrivalDirections(venue: ArrivalVenue): string | null {
  return directionsUrl(arrivalVenue(venue));
}

/** Explicitly selected parking/entrance destination, never the booking or device location. */
export function arrivalPinDirections(pin: ArrivalPin): string | null {
  return directionsUrl(arrivalVenue({ address: "", lat: pin.lat, lng: pin.lng, amenities: [] }));
}

type ArrivalBooking = Pick<Booking, "status" | "noShow" | "releasedUnpaid" | "holdUntil" | "paymentStatus" | "endsAt" | "date" | "endHour">;

/** Display guidance only: never grants permission to enter or check in. */
export function showArrival(booking: ArrivalBooking, now: number, zone?: string): boolean {
  if (booking.status !== "confirmed" || booking.noShow || booking.releasedUnpaid ||
      (booking.holdUntil && booking.paymentStatus === "unpaid")) return false;
  const end = booking.endsAt ? Date.parse(booking.endsAt) : slotStartsAt(booking.date, booking.endHour, zone).getTime();
  return Number.isFinite(end) && now < end;
}
