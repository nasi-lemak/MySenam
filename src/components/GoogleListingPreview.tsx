"use client";
import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useT } from "./Language";
import type { ListingPreview } from "@/lib/google-listing-preview";

export default function GoogleListingPreview({ placeId }: { placeId: string }) {
  const t = useT();
  const [preview, setPreview] = useState<ListingPreview | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let gone = false;
    void fetch("/api/venue-discovery/details", { method: "POST", cache: "no-store", signal: controller.signal,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: placeId, locale: t.locale }) })
      .then(async res => { if (res.ok && !gone) { const data = await readJson(res); if (!gone) setPreview(data.preview ?? null); } })
      .catch(() => undefined);
    return () => { gone = true; controller.abort(); };
  }, [placeId, t.locale]);
  return preview ? <div className="text-sm">
    <p className="font-semibold">{preview.name}</p>
    <p>{preview.address}</p>
    <p className="text-right text-xs" translate="no">Google Maps</p>
  </div> : null;
}
