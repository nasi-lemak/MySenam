import { readGooglePlaceId } from "./google-place-id";
import { region } from "./region";

export type ListingPreview = { name: string; address: string };
/** Transient display only. Do not use to populate canonical application data. */
export async function googleListingPreview(rawId: unknown, locale: string, requireCurrent = false): Promise<ListingPreview | null> {
  const id = readGooglePlaceId(rawId);
  const key = process.env.MYSENAM_GOOGLE_PLACES_API_KEY?.trim();
  if (!id || !key) return null;
  const params = new URLSearchParams({ languageCode: ["en", "ms", "zh", "ta"].includes(locale) ? locale : "en" });
  try {
    const res = await fetch("https://places.googleapis.com/v1/places/" + encodeURIComponent(id) + "?" + params, {
      cache: "no-store", signal: AbortSignal.timeout(5000),
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "id,displayName,formattedAddress,addressComponents" + (requireCurrent ? ",businessStatus,movedPlaceId" : "") },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const country = Array.isArray(data.addressComponents) ? data.addressComponents.find((p: { types?: string[] }) => p.types?.includes("country")) : null;
    if (data.id !== id || country?.shortText?.toUpperCase() !== region().country ||
        typeof data.displayName?.text !== "string" || typeof data.formattedAddress !== "string") return null;
    if (requireCurrent && (data.businessStatus === "CLOSED_PERMANENTLY" || readGooglePlaceId(data.movedPlaceId))) return null;
    return { name: data.displayName.text.slice(0, 500), address: data.formattedAddress.slice(0, 500) };
  } catch { return null; }
}

export type ListingHealth = {
  status: "operational" | "temporary-closure" | "permanent-closure" | "moved" | "obsolete" | "different-country" | "unknown" | "unavailable";
  replacementId?: string;
};

/** On-demand diagnostic only; no caching, writes, coordinate lookup or automatic following of a replacement. */
export async function googleListingHealth(rawId: unknown): Promise<ListingHealth> {
  const id = readGooglePlaceId(rawId);
  const key = process.env.MYSENAM_GOOGLE_PLACES_API_KEY?.trim();
  if (!id || !key) return { status: "unavailable" };
  try {
    const res = await fetch("https://places.googleapis.com/v1/places/" + encodeURIComponent(id), {
      cache: "no-store", signal: AbortSignal.timeout(5000),
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "id,businessStatus,movedPlaceId,addressComponents" },
    });
    if (res.status === 404) return { status: "obsolete" };
    if (!res.ok) return { status: "unavailable" };
    const data = await res.json();
    const returned = readGooglePlaceId(data.id);
    if (!returned) return { status: "unknown" };
    const country = Array.isArray(data.addressComponents) ? data.addressComponents.find((p: { types?: string[] }) => p.types?.includes("country")) : null;
    const code = typeof country?.shortText === "string" ? country.shortText.toUpperCase() : null;
    if (code && code !== region().country) return { status: "different-country" };
    const moved = readGooglePlaceId(data.movedPlaceId);
    if (data.businessStatus === "CLOSED_PERMANENTLY" && moved && moved !== id)
      return { status: "moved", replacementId: moved };
    if (returned !== id) return { status: "moved", replacementId: returned };
    if (data.businessStatus === "CLOSED_PERMANENTLY") return { status: "permanent-closure" };
    if (data.businessStatus === "CLOSED_TEMPORARILY") return { status: "temporary-closure" };
    return { status: code && data.businessStatus === "OPERATIONAL" ? "operational" : "unknown" };
  } catch { return { status: "unavailable" }; }
}
