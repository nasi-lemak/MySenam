import { readGooglePlaceId } from "./google-place-id";
import { region } from "./region";

export type ListingPreview = { name: string; address: string };
/** Transient display only. Do not use to populate canonical application data. */
export async function googleListingPreview(rawId: unknown, locale: string): Promise<ListingPreview | null> {
  const id = readGooglePlaceId(rawId);
  const key = process.env.MYSENAM_GOOGLE_PLACES_API_KEY?.trim();
  if (!id || !key) return null;
  const params = new URLSearchParams({ languageCode: ["en", "ms", "zh", "ta"].includes(locale) ? locale : "en" });
  try {
    const res = await fetch("https://places.googleapis.com/v1/places/" + encodeURIComponent(id) + "?" + params, {
      cache: "no-store", signal: AbortSignal.timeout(5000),
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "id,displayName,formattedAddress,addressComponents" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const country = Array.isArray(data.addressComponents) ? data.addressComponents.find((p: { types?: string[] }) => p.types?.includes("country")) : null;
    if (data.id !== id || country?.shortText?.toUpperCase() !== region().country ||
        typeof data.displayName?.text !== "string" || typeof data.formattedAddress !== "string") return null;
    return { name: data.displayName.text.slice(0, 500), address: data.formattedAddress.slice(0, 500) };
  } catch { return null; }
}
