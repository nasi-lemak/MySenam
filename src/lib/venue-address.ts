/** Optional public venue-owned address components. The legacy street address stays authoritative. */
export const ADDRESS_LIMITS = { building: 100, unit: 40, floor: 40, locality: 80, city: 80, state: 80, postcode: 6 } as const;
export type AddressKey = keyof typeof ADDRESS_LIMITS;
export type AddressDetails = Partial<Record<AddressKey, string>>;
const keys = Object.keys(ADDRESS_LIMITS) as AddressKey[];

/** Undefined = invalid; null = no supplemental details. Never accept unknown keys or provider payloads. */
export function parseAddressDetails(raw: unknown, country: string): AddressDetails | null | undefined {
  if (raw == null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const result: AddressDetails = {};
  for (const [key, value] of Object.entries(obj)) {
    if (!keys.includes(key as AddressKey) || typeof value !== "string" || /[\x00-\x1f\x7f]/.test(value)) return undefined;
    const k = key as AddressKey;
    const text = value.trim();
    if (text.length > ADDRESS_LIMITS[k]) return undefined;
    if (!text) continue;
    if (k === "postcode" && !(country === "SG" ? /^\d{6}$/ : /^\d{5}$/).test(text)) return undefined;
    result[k] = text;
  }
  return Object.keys(result).length ? result : null;
}

/** Keep components tied to the underlying address: a later move does not silently reuse an old floor/unit. */
export function encodeAddressDetails(details: AddressDetails | null, address: string, area: string): string | null {
  return details ? JSON.stringify({ address: address.trim(), area: area.trim(), details }) : null;
}
export function storedAddressDetails(raw: unknown, address: string, area: string, country: string): AddressDetails | null {
  try {
    const p = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!p || p.address !== address.trim() || p.area !== area.trim()) return null;
    return parseAddressDetails(p.details, country) ?? null;
  } catch { return null; }
}

/** Public display, not a new geocoder input. Avoid repeating components already in the supplied street address. */
export function displayVenueAddress(address: string, details?: AddressDetails | null): string {
  const clean = address.trim();
  if (!details) return clean;
  const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const seen = new Set<string>();
  const unique = (v: string | undefined) => {
    if (!v?.trim()) return false;
    const n = norm(v);
    if (!n || seen.has(n) || (" " + norm(clean) + " ").includes(" " + n + " ")) return false;
    seen.add(n); return true;
  };
  const before = [details.unit, details.floor, details.building].filter(unique);
  const after = [details.locality, details.postcode, details.city, details.state].filter(unique);
  return [...before, clean, ...after].filter(Boolean).join(", ");
}
