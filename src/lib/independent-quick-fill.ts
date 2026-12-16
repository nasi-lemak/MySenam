import { inCountry, readPoint, distanceM } from "./geo";
import { region } from "./region";
import { seal, unseal } from "./secrets";
import { readIndependentLocation, type IndependentLocation } from "./independent-location";

export type QuickFill = { location: IndependentLocation; token: string };
export function quickFillEnabled(): boolean {
  return process.env.MYSENAM_GEOAPIFY_PERSISTENCE === "on" && !!process.env.MYSENAM_GEOAPIFY_API_KEY?.trim();
}

/** Never select a town/street centroid or competing distant high-confidence candidates.
 * Threshold is conservative product policy, not a guarantee of identity.
 */
export function chooseIndependentLocation(raw: unknown): IndependentLocation | null {
  if (!raw || typeof raw !== "object") return null;
  const results = (raw as { results?: unknown }).results;
  if (!Array.isArray(results)) return null;
  const candidates: IndependentLocation[] = [];
  for (const v of results.slice(0, 5)) {
    if (!v || typeof v !== "object") continue;
    const p = v as Record<string, unknown>;
    const rank = p.rank as { confidence?: unknown } | undefined;
    const source = p.datasource as { attribution?: unknown; license?: unknown } | undefined;
    const pin = readPoint(p.lat, p.lon);
    if (!pin || !inCountry(pin) || p.country_code !== region().country.toLowerCase() ||
        (p.result_type !== "building" && p.result_type !== "amenity") ||
        typeof rank?.confidence !== "number" || !Number.isFinite(rank.confidence) || rank.confidence < 0.85 ||
        !source || typeof source.attribution !== "string" || typeof source.license !== "string") continue;
    const str = (x: unknown, max = 100) => typeof x === "string" ? x.trim().slice(0, max) : "";
    const loc = readIndependentLocation({ provider: "geoapify", ...pin, attribution: str(source.attribution, 500),
      license: str(source.license, 500), address: str(p.formatted, 200),
      area: str(p.suburb || p.city || p.state, 60), name: str(p.name), city: str(p.city),
      state: str(p.state), postcode: str(p.postcode, 20) });
    if (loc) candidates.push(loc);
  }
  if (!candidates.length || candidates.some(p => distanceM(p, candidates[0]) > 50)) return null;
  return candidates[0];
}

/** A reverse result is a nearby address suggestion, never a replacement for the selected pin.
 * Conservative bounds: accept only attributed building/amenity results within 100m.
 * The existing confidence and ambiguity filters still apply.
 */
export function chooseReverseLocation(raw: unknown, point: { lat: number; lng: number }): IndependentLocation | null {
  if (!inCountry(point) || !raw || typeof raw !== "object") return null;
  const results = (raw as { results?: unknown }).results;
  if (!Array.isArray(results)) return null;
  return chooseIndependentLocation({ results: results.slice(0, 5).filter(item => {
    if (!item || typeof item !== "object") return false;
    const p = item as Record<string, unknown>;
    const candidate = readPoint(p.lat, p.lon);
    return !!candidate && inCountry(candidate) && distanceM(point, candidate) <= 100;
  }) });
}

export async function independentReverseFill(point: { lat: number; lng: number }): Promise<QuickFill | null> {
  const pin = readPoint(point.lat, point.lng);
  if (!quickFillEnabled() || !pin || !inCountry(pin)) return null;
  const params = new URLSearchParams({ lat: String(pin.lat), lon: String(pin.lng), format: "json", limit: "5",
    countrycodes: region().country.toLowerCase(), apiKey: process.env.MYSENAM_GEOAPIFY_API_KEY!.trim() });
  try {
    const response = await fetch("https://api.geoapify.com/v1/geocode/reverse?" + params, {
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const location = chooseReverseLocation(await response.json(), pin);
    if (!location) return null;
    return { location, token: seal(JSON.stringify({ purpose: "venue-quick-fill", country: region().country,
      expires: Date.now() + 2 * 60 * 60 * 1000, location })) };
  } catch { return null; }
}

export async function independentQuickFill(query: string): Promise<QuickFill | null> {
  const q = query.trim();
  if (!quickFillEnabled() || q.length < 3 || q.length > 300) return null;
  const params = new URLSearchParams({ text: q, format: "json", limit: "5",
    filter: "countrycode:" + region().country.toLowerCase(), apiKey: process.env.MYSENAM_GEOAPIFY_API_KEY!.trim() });
  try {
    const response = await fetch("https://api.geoapify.com/v1/geocode/search?" + params, {
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const location = chooseIndependentLocation(await response.json());
    if (!location) return null;
    return { location, token: seal(JSON.stringify({ purpose: "venue-quick-fill", country: region().country,
      expires: Date.now() + 2 * 60 * 60 * 1000, location })) };
  } catch { return null; }
}

/** Authenticated server-issued result; no client-supplied attribution accepted. */
export function verifyQuickFill(token: unknown, now = Date.now()): IndependentLocation | null {
  return readQuickFill(token, now, 0);
}

/** An accepted onboarding result is provenance, not an authorization. Give a form left open overnight
 * a bounded 24-hour total window without silently dropping credit or querying a provider again.
 * Enrichment and other callers still use the original two-hour deadline. */
export function verifyAcceptedQuickFill(token: unknown, now = Date.now()): IndependentLocation | null {
  return readQuickFill(token, now, 22 * 60 * 60 * 1000);
}

function readQuickFill(token: unknown, now: number, graceMs: number): IndependentLocation | null {
  if (!quickFillEnabled() || typeof token !== "string" || token.length > 12000) return null;
  const plain = unseal(token);
  if (!plain) return null;
  try {
    const p = JSON.parse(plain);
    if (p.purpose !== "venue-quick-fill" || p.country !== region().country ||
        typeof p.expires !== "number" || !Number.isFinite(p.expires) || p.expires + graceMs <= now) return null;
    const location = readIndependentLocation(p.location);
    return location && inCountry(location) ? location : null;
  } catch { return null; }
}
