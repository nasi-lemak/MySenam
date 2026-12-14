export const ARRIVAL_KINDS = ["parking", "entrance", "dropoff"] as const;
export const MAX_ARRIVAL_POINTS = 6;
export const ARRIVAL_NOTE_LIMIT = 300;
export const ARRIVAL_NAME_LIMIT = 80;

export interface ArrivalPoint {
  kind: (typeof ARRIVAL_KINDS)[number];
  name: string;
  note: string;
  lat: number | null;
  lng: number | null;
}

export interface VenueArrival {
  note: string;
  points: ArrivalPoint[];
}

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
    const { lat, lng } = p;
    if (lat === null && lng === null) {
      if (!detail) return undefined;
      points.push({ kind, name, note: detail, lat, lng });
    } else {
      if (!coordinate(lat, 90) || !coordinate(lng, 180)) return undefined;
      points.push({ kind, name, note: detail, lat, lng });
    }
  }
  return note || points.length ? { note, points } : null;
}

export function storedVenueArrival(value: string | null | undefined): VenueArrival | null {
  if (!value) return null;
  try {
    return readVenueArrival(JSON.parse(value)) ?? null;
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
 * Turn-by-turn links to one destination: its own pin when it has one, else the venue's address (never a guessed pin).
 * Google Maps' directions URL, Apple Maps' `daddr` (which every Apple Maps version opens as directions) and, for a
 * pin only, Waze's `ll` with `navigate=yes`; a pin is written as plain decimal degrees, which all three read.
 */
export function arrivalDirections(destination: { lat?: number | null; lng?: number | null; address?: string | null }) {
  const { lat, lng } = destination;
  const pin = coordinate(lat, 90) && coordinate(lng, 180) ? `${lat},${lng}` : null;
  const location = pin ?? destination.address?.trim();
  if (!location) return [];
  const encoded = pin ?? encodeURIComponent(location);
  return [
    { label: "Google Maps", href: `https://www.google.com/maps/dir/?api=1&destination=${encoded}` },
    { label: "Apple Maps", href: `https://maps.apple.com/?daddr=${encoded}` },
    ...(pin ? [{ label: "Waze", href: `https://waze.com/ul?ll=${pin}&navigate=yes` }] : []),
  ];
}
