"use client";
import { ArrivalGuidance } from "@/components/GettingHere";
import { useT } from "@/components/Language";
import { displayVenueAddress } from "@/lib/venue-address";
import dynamic from "next/dynamic";
import type { PreArrival } from "@/lib/pre-arrival";

// The map and its script load only after the details are opened, like this body.
const ArrivalMap = dynamic(() => import("./ArrivalMap").then(m => m.ArrivalMap), { ssr: false });

/** The parking and entrance details inside the next-session card's fold; loaded when the fold opens. */
export default function PreArrivalDetails({ venue, parkingKnown }: { venue: NonNullable<PreArrival["venue"]>; parkingKnown: boolean }) {
  const t = useT();
  return <div className="space-y-3 pb-2">
    {venue.address && <p className="text-sm text-fg-muted">{displayVenueAddress(venue.address, venue.addressDetails)}</p>}
    {venue.amenities.length > 0 && <div>
      <p className="text-sm text-fg-muted">{t("arrival.reported")}</p>
      <ul className="mt-1 flex flex-wrap gap-2 text-sm">{venue.amenities.map(a => <li key={a} className="rounded-lg border border-line px-2 py-1">{t(`fac.${a}`)}</li>)}</ul>
    </div>}
    <ArrivalGuidance t={t} arrival={venue.arrival} />
    <ArrivalMap venue={venue} />
    {!parkingKnown && <p className="text-sm text-fg-muted">{t("arrival.parkingUnknown")}</p>}
  </div>;
}
