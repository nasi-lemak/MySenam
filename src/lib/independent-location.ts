/** Public attribution metadata, kept even if the manager later adjusts the pin. */
export type IndependentLocation = {
  provider: "geoapify"; attribution: string; license: string;
  lat: number; lng: number; address: string; area: string;
  name: string; city: string; state: string; postcode: string;
};

export function readIndependentLocation(value: unknown): IndependentLocation | null {
  if (!value || typeof value !== "object") return null;
  const p = value as Record<string, unknown>;
  if (p.provider !== "geoapify" || typeof p.lat !== "number" || typeof p.lng !== "number" ||
      !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  for (const k of ["attribution", "license", "address", "area", "name", "city", "state", "postcode"] as const)
    if (typeof p[k] !== "string" || (p[k] as string).length > 500) return null;
  if (!p.attribution || !p.license || !p.address || !p.area) return null;
  return { provider: "geoapify", lat: p.lat, lng: p.lng, attribution: p.attribution as string, license: p.license as string,
    address: p.address as string, area: p.area as string, name: p.name as string, city: p.city as string,
    state: p.state as string, postcode: p.postcode as string };
}

export function storedIndependentLocation(raw: unknown): IndependentLocation | null {
  try { return readIndependentLocation(typeof raw === "string" ? JSON.parse(raw) : raw); }
  catch { return null; }
}

/** Compact, display-only metadata for read models. No coordinates, original query or address. */
export type LocationCredit = Pick<IndependentLocation, "provider" | "attribution" | "license">;
export function locationCredit(raw: unknown): LocationCredit | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (p.provider !== "geoapify" || typeof p.attribution !== "string" || typeof p.license !== "string" ||
      !p.attribution.trim() || !p.license.trim() || p.attribution.length > 500 || p.license.length > 500) return null;
  return { provider: "geoapify", attribution: p.attribution, license: p.license };
}
