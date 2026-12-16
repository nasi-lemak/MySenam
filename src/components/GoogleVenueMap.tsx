"use client";
import { googleEmbedUrl } from "@/lib/google-embed";
import { directionsUrl } from "@/lib/booking-links";

/** Mount only following the parent's visibility/consent decision. Referrer is origin only. */
export function GoogleVenueMap({ placeId, address }: { placeId: string; address?: string | null }) {
  const url = googleEmbedUrl(placeId);
  const directions = directionsUrl({ googlePlaceId: placeId, address });
  return <div className="space-y-2">
    {url && <iframe title="Google Maps" src={url} loading="lazy" referrerPolicy="origin"
      className="h-[220px] w-full rounded-lg border border-line" allowFullScreen />}
    {directions && <a className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline"
      href={directions} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Google Maps</a>}
  </div>;
}
