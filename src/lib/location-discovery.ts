import { inCountry } from "./geo";
import { region } from "./region";

export type AddressSuggestion = {
  label: string; lat: number; lng: number; provider: "geoapify";
  attribution: string; license: string | null;
};
export type DiscoveryResult = { status: "ok" | "disabled" | "unavailable"; suggestions: AddressSuggestion[] };

/** Discovery only. Do not copy these suggestions into permanent venue records
 * until the save path preserves provider and data-source attribution. */
export function readGeoapifySuggestions(raw: unknown): AddressSuggestion[] {
  if (!raw || typeof raw !== "object") return [];
  const results = (raw as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];
  const suggestions: AddressSuggestion[] = [];
  for (const item of results.slice(0, 5)) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    if (typeof p.lat !== "number" || typeof p.lon !== "number" ||
        !Number.isFinite(p.lat) || !Number.isFinite(p.lon) ||
        !inCountry({ lat: p.lat, lng: p.lon }) ||
        p.country_code !== region().country.toLowerCase() ||
        typeof p.formatted !== "string" || !p.formatted.trim()) continue;
    const source = p.datasource as { attribution?: unknown; license?: unknown } | undefined;
    if (!source || typeof source.attribution !== "string" || !source.attribution.trim()) continue;
    suggestions.push({ label: p.formatted.slice(0, 500), lat: p.lat, lng: p.lon,
      provider: "geoapify", attribution: source.attribution,
      license: typeof source.license === "string" ? source.license : null });
  }
  return suggestions;
}

export async function discoverAddresses(query: string): Promise<DiscoveryResult> {
  const key = process.env.MYSENAM_GEOAPIFY_API_KEY?.trim();
  if (!key) return { status: "disabled", suggestions: [] };
  const q = query.trim();
  if (q.length < 3 || q.length > 300) return { status: "ok", suggestions: [] };
  const params = new URLSearchParams({ text: q, format: "json", limit: "5",
    filter: "countrycode:" + region().country.toLowerCase(), apiKey: key });
  try {
    const res = await fetch("https://api.geoapify.com/v1/geocode/autocomplete?" + params, {
      signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    if (!res.ok) return { status: "unavailable", suggestions: [] };
    return { status: "ok", suggestions: readGeoapifySuggestions(await res.json()) };
  } catch {
    // Never log a URL containing the API key or user-entered address.
    return { status: "unavailable", suggestions: [] };
  }
}
