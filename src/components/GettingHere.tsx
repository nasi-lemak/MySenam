import type { T } from "@/lib/i18n";
import { arrivalDirections } from "@/lib/arrival-directions";
import type { VenueArrival } from "@/lib/venue-arrival";
import { displayVenueAddress, type AddressDetails } from "@/lib/venue-address";

type Destination = Parameters<typeof arrivalDirections>[0];

function MapLinks({ destination, name }: { destination: Destination; name: string }) {
  const links = arrivalDirections(destination);
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap gap-x-4">
      {links.map(({ label, href }) => (
        <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label} · ${name}`}
          className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline">
          {label}
        </a>
      ))}
    </div>
  );
}

/** What the venue wrote about arriving: its note, then each destination with the directions to it. */
export function ArrivalGuidance({ t, arrival }: { t: T; arrival?: VenueArrival | null }) {
  if (!arrival) return null;
  return (
    <>
      {arrival.note && <p className="whitespace-pre-line text-sm text-slate-700">{arrival.note}</p>}
      {!!arrival.points.length && (
        <ul className="mt-2 divide-y divide-slate-100">
          {arrival.points.map((point, index) => (
            <li key={index} className="py-2">
              <p className="text-sm font-medium">{t(`arrival.${point.kind}`)} · {point.name}</p>
              {point.note && <p className="whitespace-pre-line text-sm text-slate-700">{point.note}</p>}
              <MapLinks destination={point} name={point.name} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function GettingHere({ t, venue, open }: { t: T; venue: Destination & { name: string; arrival?: VenueArrival | null; addressDetails?: AddressDetails | null }; open?: boolean }) {
  const arrival = venue.arrival;
  if (!arrival && !arrivalDirections(venue).length) return null;
  return (
    <details id="getting-here" open={open} className="scroll-mt-24 rounded-xl border border-slate-200 px-4 py-2">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{t("arrival.title")}</summary>
      {venue.address && <p className="text-sm text-slate-700">{displayVenueAddress(venue.address, venue.addressDetails)}</p>}
      {/* With entrances or a car park listed below, say what these first links lead to: the venue's own pin or address. */}
      {!!arrival?.points.length && !!arrivalDirections(venue).length && <p className="mt-2 text-sm font-medium">{t("arrival.toVenue")}</p>}
      <MapLinks destination={venue} name={venue.name} />
      <ArrivalGuidance t={t} arrival={arrival} />
    </details>
  );
}
