import { readGooglePlaceId } from "./google-place-id";
export const GOOGLE_EMBED_ENABLED = !!process.env.NEXT_PUBLIC_MYSENAM_GOOGLE_EMBED_KEY?.trim();

/** Browser-restricted key only. Never use the server Places key here. */
export function googleEmbedUrl(placeId: unknown, key = process.env.NEXT_PUBLIC_MYSENAM_GOOGLE_EMBED_KEY): string | null {
  const id = readGooglePlaceId(placeId);
  if (!id || !key?.trim()) return null;
  return "https://www.google.com/maps/embed/v1/place?" + new URLSearchParams({ key: key.trim(), q: "place_id:" + id });
}
