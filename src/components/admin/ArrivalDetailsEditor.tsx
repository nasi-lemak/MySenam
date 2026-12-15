"use client";

import { useState } from "react";
import PinMap from "@/components/PinMap";
import { ARRIVAL_PIN_FIELDS, ARRIVAL_TEXT_FIELDS, ARRIVAL_TEXT_LIMIT, parseArrivalDetails, type ArrivalDetails } from "@/lib/arrival-details";
import type { ManagedVenue } from "./shared";
import { useStaffT } from "./StaffLanguage";
import { ManagerOnly } from "./StaffMay";

export function ArrivalDetailsEditor({ venue, onSave }: {
  venue: ManagedVenue;
  onSave: (url: string, method: string, body: unknown, okMessage: string) => Promise<void>;
}) {
  const t = useStaffT();
  const c = t.customer;
  const [open, setOpen] = useState(false);
  const [mapField, setMapField] = useState<(typeof ARRIVAL_PIN_FIELDS)[number] | null>(null);
  const [draft, setDraft] = useState<ArrivalDetails>(venue.arrivalDetails ?? {});
  const [pins, setPins] = useState(() => Object.fromEntries(ARRIVAL_PIN_FIELDS.map(field => [field, {
    lat: venue.arrivalDetails?.[field]?.lat.toString() ?? "", lng: venue.arrivalDetails?.[field]?.lng.toString() ?? "",
  }])) as Record<(typeof ARRIVAL_PIN_FIELDS)[number], { lat: string; lng: string }>);
  const input: Record<string, unknown> = { ...draft };
  for (const field of ARRIVAL_PIN_FIELDS) {
    const { lat, lng } = pins[field];
    input[field] = !lat.trim() && !lng.trim() ? null : { lat: lat.trim() ? Number(lat) : NaN, lng: lng.trim() ? Number(lng) : NaN };
  }
  const details = parseArrivalDetails(input);
  const dirty = details !== undefined && JSON.stringify(details) !== JSON.stringify(venue.arrivalDetails ?? null);
  return <div className="w-full border-t border-slate-100 pt-2 text-sm">
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-xs font-medium text-brand-700 underline">{c("arrival.title")}</button>
    {open && <ManagerOnly may="venueDetails" note={false}>
      <div className="mt-2 space-y-3">
        <p className="text-xs text-slate-600">{c("arrival.editorHint")}</p>
        {ARRIVAL_TEXT_FIELDS.map(field => <label key={field} className="block text-xs font-medium">
          {c(`arrival.${field}`)}
          <textarea maxLength={ARRIVAL_TEXT_LIMIT} rows={2} value={draft[field] ?? ""} onChange={e => setDraft(old => ({ ...old, [field]: e.target.value }))} className="block w-full rounded-md border border-slate-300 p-2 text-sm" />
        </label>)}
        {ARRIVAL_PIN_FIELDS.map(field => <fieldset key={field} className="grid grid-cols-2 gap-2">
          <legend className="text-xs font-medium">{c(field === "parkingPin" ? "arrival.parkingDirections" : "arrival.entranceDirections")}</legend>
          <div className="col-span-2 space-y-2">
            <button type="button" aria-expanded={mapField === field} onClick={() => setMapField(old => old === field ? null : field)} className="min-h-11 text-brand-700 underline">{c("arrival.pickMap")}</button>
            {mapField === field && <>
              <p className="text-xs text-slate-600">{c("arrival.pickHint")}</p>
              <PinMap pin={details?.[field] ?? null} focus={venue.lat !== null && venue.lng !== null ? { lat: venue.lat, lng: venue.lng } : null}
                onPin={p => setPins(old => ({ ...old, [field]: { lat: p.lat.toFixed(6), lng: p.lng.toFixed(6) } }))} />
              <button type="button" className="min-h-11 text-brand-700 underline" onClick={() => setPins(old => ({ ...old, [field]: { lat: "", lng: "" } }))}>{c("arrival.clearPin")}</button>
            </>}
          </div>
          {(["lat", "lng"] as const).map(axis => <label key={axis} className="text-xs">{c(axis === "lat" ? "arrival.latitude" : "arrival.longitude")}
            <input inputMode="decimal" value={pins[field][axis]} onChange={e => setPins(old => ({ ...old, [field]: { ...old[field], [axis]: e.target.value } }))} className="block w-full rounded-md border border-slate-300 p-2 text-sm" />
          </label>)}
        </fieldset>)}
        {details === undefined && <p role="alert" className="text-sm text-red-700">{c("arrival.invalid")}</p>}
        <button type="button" disabled={!dirty} onClick={() => void onSave(`/api/admin/venues/${venue.id}`, "PATCH", { arrivalDetails: details }, c("arrival.saved"))}
          className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-30">{t("c.save")}</button>
      </div>
    </ManagerOnly>}
  </div>;
}
