"use client";

import { useT } from "@/components/Language";
import { ARRIVAL_TEXT_FIELDS, arrivalPoints, type ArrivalDetails } from "@/lib/arrival-details";
import { arrivalNavigation } from "@/lib/arrival-map";
import { PLAYER_LINK } from "@/components/ui/player-surface";

export function VenueArrivalDetails({ details }: { details?: ArrivalDetails | null }) {
  const t = useT();
  if (!details) return null;
  const points = arrivalPoints(details);
  return <div className="space-y-3 text-sm" data-testid="venue-arrival-details">
    <p className="font-medium text-fg-muted">{t("arrival.venueGuidance")}</p>
    {details.note && <p className="whitespace-pre-line break-words">{details.note}</p>}
    <dl className="space-y-2">
      {ARRIVAL_TEXT_FIELDS.filter(field => field !== "parkingName" && field !== "entranceName").map(field => details[field] && <div key={field}>
        <dt className="font-semibold">{t(`arrival.${field}`)}</dt>
        <dd className="whitespace-pre-line break-words">{details[field]}</dd>
      </div>)}
    </dl>
    {points.length > 0 && <ul className="space-y-2">
      {points.map((p, i) => <li key={i} className="rounded-lg border border-line p-2">
        <p className="font-semibold">{t(`arrival.${p.kind}`)}{p.name ? " · " + p.name : ""}</p>
        {p.note && <p className="whitespace-pre-line break-words">{p.note}</p>}
        {p.lat !== null && p.lng !== null && <div className="flex flex-wrap gap-x-4">
          {arrivalNavigation({ lat: p.lat, lng: p.lng }).map(link => <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={PLAYER_LINK + " inline-flex min-h-11 items-center"} aria-label={(p.name || t(`arrival.${p.kind}`)) + ": " + link.label}>{link.label}</a>)}
        </div>}
      </li>)}
    </ul>}
  </div>;
}
