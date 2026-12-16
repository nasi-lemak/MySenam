import { locationCredit } from "@/lib/independent-location";

/** Geocoder credit, not map tile attribution or proof of the current pin's source. */
export function LocationAttribution({ source }: { source?: unknown }) {
  const credit = locationCredit(source);
  if (!credit) return null;
  return <span data-testid="location-attribution" className="block text-xs text-fg-muted break-words" translate="no">
    <a href="https://www.geoapify.com/" target="_blank" rel="noopener" referrerPolicy="no-referrer" className="underline">Geoapify</a>
    {" · "}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" referrerPolicy="no-referrer" className="underline">© OpenStreetMap contributors</a>
    {credit.attribution !== "© OpenStreetMap contributors" && credit.attribution !== "OpenStreetMap contributors" && <>{" · "}{credit.attribution}</>}
    {" · "}{credit.license}
  </span>;
}
