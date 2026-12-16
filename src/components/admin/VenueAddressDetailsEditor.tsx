"use client";
import { useState } from "react";
import { useT } from "@/components/Language";
import { useAnnounce } from "./useAnnounce";
import { AddressDetailsFields, addressCopy } from "@/components/AddressDetailsFields";
import { parseAddressDetails, type AddressDetails } from "@/lib/venue-address";
import { region } from "@/lib/region";
import { VenueReverseAddress } from "./VenueReverseAddress";
import type { ManagedVenue } from "./shared";

export function VenueAddressDetailsEditor({ venue, onRefresh }: { venue: ManagedVenue; onRefresh: () => void }) {
  const t = useT(); const c = addressCopy(t.locale);
  const [value, setValue] = useState<AddressDetails>(venue.addressDetails ?? {});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useAnnounce(message);
  const parsed = parseAddressDetails(value, region().country);
  const dirty = parsed === undefined || JSON.stringify(parsed ?? null) !== JSON.stringify(venue.addressDetails ?? null);
  async function save() {
    if (parsed === undefined || !dirty) return;
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/admin/venues/" + venue.id + "/address-details", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: venue.address, area: venue.area, addressDetails: parsed }),
      });
      if (!res.ok) throw new Error();
      setMessage(c.done); onRefresh();
    } catch { setMessage(c.failed); } finally { setBusy(false); }
  }
  return <div className="w-full space-y-2">
    <AddressDetailsFields value={value} onChange={setValue}/>
    {dirty && <button type="button" disabled={busy || parsed === undefined} className="min-h-11 rounded bg-brand-600 px-3 text-sm text-white disabled:opacity-40" onClick={() => void save()}>{c.save}</button>}
    {!dirty && <VenueReverseAddress key={JSON.stringify([venue.id, venue.address, venue.area, venue.lat, venue.lng, venue.googlePlaceId, venue.independentLocation, venue.addressDetails])} venue={venue} onRefresh={onRefresh} />}
    {message && <p className="text-sm">{message}</p>}
  </div>;
}
