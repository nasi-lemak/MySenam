"use client";
import { LocationAttribution } from "@/components/LocationAttribution";
import { displayVenueAddress } from "@/lib/venue-address";

import { useEffect, useState } from "react";
import { VenueArrivalDetails } from "./VenueArrivalDetails";
import { ArrivalMap } from "./ArrivalMap";
import { hasParkingGuidance } from "@/lib/arrival-details";
import { useT } from "@/components/Language";
import { PLAYER_LINK, PLAYER_PANEL } from "@/components/ui/player-surface";
import { arrivalDirections, showArrival, type ArrivalVenue } from "@/lib/venue-arrival";
import type { Booking } from "@/lib/types";

export function VenueArrival({ booking, venue, timeZone, entryAvailable }: {
  booking: Booking; venue?: ArrivalVenue; timeZone?: string; entryAvailable: boolean;
}) {
  const t = useT();
  // The same initial render on server and browser; refresh while the page is open.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!venue || now === null || !showArrival(booking, now, timeZone)) return null;
  const directions = arrivalDirections(venue);
  const parkingKnown = venue.amenities.some(a => a === "free_parking" || a === "paid_parking");
  return (
    <section aria-labelledby="booking-arrival-title" className={PLAYER_PANEL + " mt-4 space-y-2 p-4"} data-testid="booking-arrival">
      <h2 id="booking-arrival-title" className="font-bold text-fg">{t("arrival.title")}</h2>
      {venue.address && <p className="text-sm text-fg-muted">{displayVenueAddress(venue.address, venue.addressDetails)}</p>}
      <LocationAttribution source={venue.locationCredit} />
      {directions && (
        <a href={directions} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={PLAYER_LINK}>
          {t("arrival.directions")}
        </a>
      )}
      {venue.amenities.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm text-fg-muted">{t("arrival.reported")}</p>
          <ul className="flex flex-wrap gap-2 text-sm">
            {venue.amenities.map(a => <li key={a} className="rounded-lg border border-line px-2 py-1">{t(`fac.${a}`)}</li>)}
          </ul>
        </div>
      )}
      <VenueArrivalDetails details={venue.arrivalDetails} />
      <ArrivalMap venue={venue} />
      {!parkingKnown && !hasParkingGuidance(venue.arrivalDetails) && <p className="text-sm text-fg-muted">{t("arrival.parkingUnknown")}</p>}
      {entryAvailable && <a href="#booking-entry" className={PLAYER_LINK + " block"}>{t("arrival.entry")}</a>}
    </section>
  );
}
