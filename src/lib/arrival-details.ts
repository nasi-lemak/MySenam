/** Public, venue-authored arrival guidance. Never put access codes or personal information here. */
export const ARRIVAL_TEXT_FIELDS = ["parkingName", "parkingCharges", "parkingInstructions", "entranceName", "floor", "landmarks", "accessibility"] as const;
export const ARRIVAL_PIN_FIELDS = ["parkingPin", "entrancePin"] as const;
export type ArrivalTextField = (typeof ARRIVAL_TEXT_FIELDS)[number];
export type ArrivalPinField = (typeof ARRIVAL_PIN_FIELDS)[number];
export type ArrivalPin = { lat: number; lng: number };
export type ArrivalDetails = Partial<Record<ArrivalTextField, string> & Record<ArrivalPinField, ArrivalPin>>;
export const ARRIVAL_TEXT_LIMIT = 500;

/** Undefined = invalid, null = explicitly clear. Reject unexpected keys and partial pins. */
export function parseArrivalDetails(input: unknown): ArrivalDetails | null | undefined {
  if (input === null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const raw = input as Record<string, unknown>;
  if (Object.keys(raw).some(k => ![...ARRIVAL_TEXT_FIELDS, ...ARRIVAL_PIN_FIELDS].some(f => f === k))) return undefined;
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
  return Object.keys(result).length ? result : null;
}

export function storedArrivalDetails(raw: unknown): ArrivalDetails | null {
  try { return parseArrivalDetails(typeof raw === "string" ? JSON.parse(raw) : raw) ?? null; }
  catch { return null; }
}
