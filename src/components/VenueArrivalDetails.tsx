"use client";

import { useT } from "@/components/Language";
import { ARRIVAL_TEXT_FIELDS, type ArrivalDetails } from "@/lib/arrival-details";
import { arrivalPinDirections } from "@/lib/venue-arrival";
import { PLAYER_LINK } from "@/components/ui/player-surface";

export function VenueArrivalDetails({ details }: { details?: ArrivalDetails | null }) {
  const t = useT();
  if (!details) return null;
  const parking = details.parkingPin && arrivalPinDirections(details.parkingPin);
  const entrance = details.entrancePin && arrivalPinDirections(details.entrancePin);
  return <div className="space-y-3 text-sm" data-testid="venue-arrival-details">
    <p className="font-medium text-fg-muted">{t("arrival.venueGuidance")}</p>
    <dl className="space-y-2">
      {ARRIVAL_TEXT_FIELDS.map(field => details[field] && <div key={field}>
        <dt className="font-semibold">{t(`arrival.${field}`)}</dt>
        <dd className="whitespace-pre-line break-words">{details[field]}</dd>
      </div>)}
    </dl>
    <div className="flex flex-wrap gap-3">
      {parking && <a href={parking} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={PLAYER_LINK}>{t("arrival.parkingDirections")}</a>}
      {entrance && <a href={entrance} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={PLAYER_LINK}>{t("arrival.entranceDirections")}</a>}
    </div>
  </div>;
}
