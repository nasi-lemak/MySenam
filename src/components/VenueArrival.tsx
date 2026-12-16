"use client";

import { LocationAttribution } from "@/components/LocationAttribution";
import { GettingHere } from "@/components/GettingHere";
import { useT } from "@/components/Language";
import { PLAYER_LINK } from "@/components/ui/player-surface";
import { hasParkingGuidance } from "@/lib/directions-url";
import type { ArrivalVenue, VenueArrival as ArrivalGuidance } from "@/lib/venue-arrival";

/**
 * Getting to a booking's venue on My Booking: the venue's own directions and destinations (components/GettingHere.tsx),
 * the facilities it reports that help getting there, a word when it says nothing about parking, the credit of the
 * address's source, and a link down to the booking's entry. No map: My Booking sends no referrer, so no page of it
 * fetches tiles from another site (ADR 0114).
 */
export function VenueArrival({ venue, entryAvailable }: {
  venue: Omit<Partial<ArrivalVenue>, "arrival"> & { name: string; address: string; lat?: number | null; lng?: number | null; arrival?: ArrivalGuidance | null };
  entryAvailable: boolean;
}) {
  const t = useT();
  const amenities = venue.amenities ?? [];
  const parkingKnown = amenities.some(a => a === "free_parking" || a === "paid_parking") || hasParkingGuidance(venue.arrival);
  return (
    <div className="mt-4 space-y-2" data-testid="booking-arrival">
      <GettingHere t={t} venue={venue} />
      <LocationAttribution source={venue.locationCredit} />
      {amenities.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm text-fg-muted">{t("arrival.reported")}</p>
          <ul className="flex flex-wrap gap-2 text-sm">
            {amenities.map(a => <li key={a} className="rounded-lg border border-line px-2 py-1">{t(`fac.${a}`)}</li>)}
          </ul>
        </div>
      )}
      {!parkingKnown && <p className="text-sm text-fg-muted">{t("arrival.parkingUnknown")}</p>}
      {entryAvailable && <a href="#booking-entry" className={PLAYER_LINK}>{t("arrival.entry")}</a>}
    </div>
  );
}
