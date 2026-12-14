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

export function arrivalDirections(destination: { lat?: number | null; lng?: number | null; address?: string | null }) {
  const { lat, lng } = destination;
  const pin = coordinate(lat, 90) && coordinate(lng, 180) ? `${lat},${lng}` : null;
  const location = pin ?? destination.address?.trim();
  if (!location) return [];
  const encoded = encodeURIComponent(location);
  return [
    { label: "Google Maps", href: `https://www.google.com/maps/dir/?api=1&destination=${encoded}` },
    { label: "Apple Maps", href: `https://maps.apple.com/directions?destination=${encoded}` },
    ...(pin ? [{ label: "Waze", href: `https://waze.com/ul?ll=${encoded}&navigate=yes` }] : []),
  ];
}
