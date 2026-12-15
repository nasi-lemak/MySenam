import { readArrivalCoordinateOrigin, type ArrivalCoordinateOrigin } from "./coordinate-provenance";

/** Public, venue-authored arrival guidance. Never put access codes or personal information here. */
export const ARRIVAL_TEXT_FIELDS = ["parkingName", "parkingCharges", "parkingInstructions", "entranceName", "floor", "landmarks", "accessibility"] as const;
export const ARRIVAL_PIN_FIELDS = ["parkingPin", "entrancePin"] as const;
export type ArrivalTextField = (typeof ARRIVAL_TEXT_FIELDS)[number];
export type ArrivalPinField = (typeof ARRIVAL_PIN_FIELDS)[number];
export type ArrivalPin = { lat: number; lng: number };
export const ARRIVAL_KINDS = ["parking", "entrance", "dropoff"] as const;
export type ArrivalKind = (typeof ARRIVAL_KINDS)[number];
export type ArrivalPoint = { kind: ArrivalKind; name: string; note: string; lat: number | null; lng: number | null; coordinateOrigin?: ArrivalCoordinateOrigin };
export const MAX_ARRIVAL_POINTS = 6;
export type ArrivalDetails = Partial<Record<ArrivalTextField, string> & Record<ArrivalPinField, ArrivalPin>> & {
  note?: string;
  points?: ArrivalPoint[];
};
export const ARRIVAL_TEXT_LIMIT = 500;

/** Undefined = invalid, null = explicitly clear. Reject unexpected keys and partial pins. */
export function parseArrivalDetails(input: unknown): ArrivalDetails | null | undefined {
  if (input === null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const raw = input as Record<string, unknown>;
  if (Object.keys(raw).some(k => ![...ARRIVAL_TEXT_FIELDS, ...ARRIVAL_PIN_FIELDS, "note", "points"].some(f => f === k))) return undefined;
  const result: ArrivalDetails = {};
  for (const field of ARRIVAL_TEXT_FIELDS) {
    const value = raw[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string" || value.length > ARRIVAL_TEXT_LIMIT) return undefined;
    if (value.trim()) result[field] = value.trim();
  }
  for (const field of ARRIVAL_PIN_FIELDS) {
    const value = raw[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "object" || Array.isArray(value)) return undefined;
    const { lat, lng } = value as Record<string, unknown>;
    if (Object.keys(value).some(k => k !== "lat" && k !== "lng") ||
        typeof lat !== "number" || typeof lng !== "number" ||
        !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
    result[field] = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
  }
  if (raw.note !== undefined && raw.note !== null) {
    if (typeof raw.note !== "string" || raw.note.length > ARRIVAL_TEXT_LIMIT) return undefined;
    if (raw.note.trim()) result.note = raw.note.trim();
  }
  if (raw.points !== undefined) {
    if (result.parkingPin || result.entrancePin || result.parkingName || result.entranceName) return undefined;
    if (!Array.isArray(raw.points) || raw.points.length > MAX_ARRIVAL_POINTS) return undefined;
    const points: ArrivalPoint[] = [];
    const seen = new Set<string>();
    for (const item of raw.points) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return undefined;
      const p = item as Record<string, unknown>;
      if (Object.keys(p).some(k => !["kind", "name", "note", "lat", "lng", "coordinateOrigin"].includes(k))) return undefined;
      const kind = ARRIVAL_KINDS.find(k => k === p.kind);
      if (!kind || typeof p.name !== "string" || p.name.length > ARRIVAL_TEXT_LIMIT ||
          typeof p.note !== "string" || p.note.length > ARRIVAL_TEXT_LIMIT) return undefined;
      let lat: number | null = null, lng: number | null = null;
      if (p.lat !== null || p.lng !== null) {
        if (typeof p.lat !== "number" || typeof p.lng !== "number" ||
            !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return undefined;
        lat = Math.round(p.lat * 1e6) / 1e6;
        lng = Math.round(p.lng * 1e6) / 1e6;
      }
      const point = { kind, name: p.name.trim(), note: p.note.trim(), lat, lng };
      if (!point.name && !point.note && lat === null) return undefined;
      const key = JSON.stringify(point);
      if (seen.has(key)) return undefined;
      seen.add(key);
      const origin = readArrivalCoordinateOrigin(p.coordinateOrigin);
      if (p.coordinateOrigin !== undefined && !origin) return undefined;
      points.push({ ...point, ...(lat !== null && origin ? { coordinateOrigin: origin } : {}) });
    }
    if (points.length) result.points = points;
  }
  return Object.keys(result).length ? result : null;
}

export function storedArrivalDetails(raw: unknown): ArrivalDetails | null {
  try { return parseArrivalDetails(typeof raw === "string" ? JSON.parse(raw) : raw) ?? null; }
  catch { return null; }
}

/** Legacy singleton destinations project into the same list without duplicate records. */
export function arrivalPoints(details?: ArrivalDetails | null): ArrivalPoint[] {
  if (!details) return [];
  if (details.points) return details.points;
  const points: ArrivalPoint[] = [];
  for (const kind of ["parking", "entrance"] as const) {
    const name = details[kind === "parking" ? "parkingName" : "entranceName"] ?? "";
    const pin = details[kind === "parking" ? "parkingPin" : "entrancePin"];
    if (name || pin) points.push({ kind, name, note: "", lat: pin?.lat ?? null, lng: pin?.lng ?? null });
  }
  return points;
}

export function hasParkingGuidance(details?: ArrivalDetails | null): boolean {
  return !!(details?.parkingCharges || details?.parkingInstructions || arrivalPoints(details).some(p => p.kind === "parking"));
}


/** Record submission channel, not a verified upstream data source.
 * Match by coordinates so name, note, kind and ordering edits preserve provenance.
 */
export function arrivalWithProvenance(next: ArrivalDetails | null, previous?: ArrivalDetails | null): ArrivalDetails | null {
  if (!next) return null;
  const before = arrivalPoints(previous);
  const result = { ...next };
  delete result.parkingName;
  delete result.entranceName;
  delete result.parkingPin;
  delete result.entrancePin;
  const points = arrivalPoints(next).map(p => {
    const point = { ...p };
    delete point.coordinateOrigin;
    if (p.lat === null || p.lng === null) return point;
    const existing = before.find(b => b.lat === p.lat && b.lng === p.lng);
    const coordinateOrigin: ArrivalCoordinateOrigin = existing
      ? existing.coordinateOrigin ?? { source: "unknown" }
      : { source: "venue-submitted", ...(p.coordinateOrigin?.reportedMethod ? { reportedMethod: p.coordinateOrigin.reportedMethod } : {}) };
    return { ...point, coordinateOrigin };
  });
  if (points.length) result.points = points;
  else delete result.points;
  return Object.keys(result).length ? result : null;
}
