"use client";

import { useMemo, useState } from "react";
import PinMap from "./PinMap";
import { GoogleVenueMap } from "./GoogleVenueMap";
import { readGooglePlaceId } from "@/lib/google-place-id";
import { useT } from "./Language";
import { arrivalMapDestinations } from "@/lib/arrival-map";
import { arrivalDirections } from "@/lib/arrival-directions";
import type { VenueArrival } from "@/lib/venue-arrival";
import { PLAYER_LINK } from "./ui/player-surface";

type MapVenue = { lat?: number | null; lng?: number | null; arrival?: VenueArrival | null; googlePlaceId?: string | null; address?: string | null };

/**
 * The venue and its arrival destinations on a map, numbered as in the list beside it, opened by a tap so no tile is
 * fetched before somebody asks. Only on pages that send a referrer (ADR 0114): Home, Play and the payment's return page,
 * never My Booking.
 */
export function ArrivalMap({ venue, initiallyOpen = false }: { venue: MapVenue; initiallyOpen?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(initiallyOpen);
  const points = useMemo(() => arrivalMapDestinations(venue), [venue]);
  const labels = useMemo(() => points.map(p => ({ ...p, label: p.name || t(p.kind === "venue" ? "arrival.mapVenue" : `arrival.${p.kind}`) })), [points, t]);
  const googlePlaceId = readGooglePlaceId(venue.googlePlaceId);
  if (!points.length && !googlePlaceId) return null;
  return <div className="space-y-2" data-testid="arrival-map">
    <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className={PLAYER_LINK + " min-h-11"}>{t(open ? "arrival.hideMap" : "arrival.showMap")}</button>
    {open && <>
      {googlePlaceId && <GoogleVenueMap placeId={googlePlaceId} address={venue.address} />}
      {labels.length > 0 && (!googlePlaceId || points.some(p => p.kind !== "venue")) && <PinMap pin={null} destinations={labels} height={220} />}
      <ol className="space-y-2 text-sm">
        {labels.map((p, i) => <li key={i} className="rounded-lg border border-line p-2">
          <p className="font-semibold">{i + 1}. {p.label}</p>
          <div className="flex flex-wrap gap-x-4">
            {arrivalDirections(p).map(link => <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={PLAYER_LINK + " inline-flex min-h-11 items-center"} aria-label={p.label + ": " + link.label}>{link.label}</a>)}
          </div>
        </li>)}
      </ol>
    </>}
  </div>;
}
