import { region } from "./region";
import { readGooglePlaceId } from "./google-place-id";

export type GoogleVenuePrediction = { id: string; text: string };
export type GoogleDiscoveryResult = { status: "ok" | "disabled" | "unavailable"; predictions: GoogleVenuePrediction[] };

export function googleDiscoveryEnabled(): boolean {
  return !!process.env.MYSENAM_GOOGLE_PLACES_API_KEY?.trim();
}

export function readGooglePredictions(raw: unknown): GoogleVenuePrediction[] {
  if (!raw || typeof raw !== "object") return [];
  const suggestions = (raw as { suggestions?: unknown }).suggestions;
  if (!Array.isArray(suggestions)) return [];
  const output: GoogleVenuePrediction[] = [];
  for (const s of suggestions.slice(0, 5)) {
    const p = s?.placePrediction;
    const id = readGooglePlaceId(p?.placeId);
    if (!id || typeof p?.text?.text !== "string" || !p.text.text.trim() || output.some(v => v.id === id)) continue;
    output.push({ id, text: p.text.text.slice(0, 500) });
  }
  return output;
}

/** Discovery only. No coordinates, Place Details payload or persistent result cache.
 * Per-request billing intentionally: no artificial Details call just to terminate a session.
 */
export async function discoverGoogleVenues(input: string, language: string): Promise<GoogleDiscoveryResult> {
  const key = process.env.MYSENAM_GOOGLE_PLACES_API_KEY?.trim();
  if (!key) return { status: "disabled", predictions: [] };
  const q = input.trim();
  if (q.length < 3 || q.length > 200) return { status: "ok", predictions: [] };
  const country = region().country.toLowerCase();
  try {
    const response = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text" },
      body: JSON.stringify({ input: q, includedRegionCodes: [country], regionCode: country,
        languageCode: ["en", "ms", "zh", "ta"].includes(language) ? language : "en",
        includeQueryPredictions: false }),
    });
    if (!response.ok) return { status: "unavailable", predictions: [] };
    return { status: "ok", predictions: readGooglePredictions(await response.json()) };
  } catch {
    // Do not log query strings, provider responses or API credentials.
    return { status: "unavailable", predictions: [] };
  }
}
