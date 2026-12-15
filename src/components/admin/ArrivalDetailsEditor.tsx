"use client";

import { useState } from "react";
import PinMap from "@/components/PinMap";
import { ARRIVAL_KINDS, ARRIVAL_TEXT_FIELDS, ARRIVAL_TEXT_LIMIT, MAX_ARRIVAL_POINTS, arrivalPoints, parseArrivalDetails, type ArrivalDetails, type ArrivalPoint } from "@/lib/arrival-details";
import type { ManagedVenue } from "./shared";
import { useStaffT } from "./StaffLanguage";
import { ManagerOnly } from "./StaffMay";

type DraftPoint = Omit<ArrivalPoint, "lat" | "lng"> & { lat: string; lng: string };
const FIELD = "block w-full rounded-md border border-slate-300 p-2 text-sm";
const GENERAL_FIELDS = ARRIVAL_TEXT_FIELDS.filter(f => f !== "parkingName" && f !== "entranceName");

export function ArrivalDetailsEditor({ venue, onSave }: {
  venue: ManagedVenue;
  onSave: (url: string, method: string, body: unknown, okMessage: string) => Promise<void>;
}) {
  const t = useStaffT();
  const c = t.customer;
  const [open, setOpen] = useState(false);
  const [mapIndex, setMapIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<ArrivalDetails>(() => {
    const rest = { ...venue.arrivalDetails };
    delete rest.parkingName;
    delete rest.entranceName;
    delete rest.parkingPin;
    delete rest.entrancePin;
    delete rest.points;
    return rest;
  });
  const [points, setPoints] = useState<DraftPoint[]>(() => arrivalPoints(venue.arrivalDetails).map(p => ({
    ...p, lat: p.lat?.toString() ?? "", lng: p.lng?.toString() ?? "",
  })));
  const update = (i: number, changes: Partial<DraftPoint>) => setPoints(old => old.map((p, j) => i === j ? { ...p, ...changes } : p));
  const pointValues = points.map(p => ({
    ...p, lat: !p.lat.trim() && !p.lng.trim() ? null : p.lat.trim() ? Number(p.lat) : NaN,
    lng: !p.lat.trim() && !p.lng.trim() ? null : p.lng.trim() ? Number(p.lng) : NaN,
  }));
  const details = parseArrivalDetails({ ...draft, points: pointValues });
  const dirty = details !== undefined && JSON.stringify(details) !== JSON.stringify(venue.arrivalDetails ?? null);
  async function save() {
    if (!dirty || details === undefined || saving) return;
    setSaving(true);
    try { await onSave(`/api/admin/venues/${venue.id}`, "PATCH", { arrivalDetails: details }, c("arrival.saved")); }
    finally { setSaving(false); }
  }
  return <div className="w-full border-t border-slate-100 pt-2 text-sm">
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-xs font-medium text-brand-700 underline">{c("arrival.title")}</button>
    {open && <ManagerOnly may="venueDetails" note={false}>
      <fieldset disabled={saving} className="mt-2 space-y-3">
        <p className="text-xs text-slate-600">{c("arrival.editorHint")}</p>
        <label className="block text-xs font-medium">{c("arrival.note")}
          <textarea className={FIELD} maxLength={ARRIVAL_TEXT_LIMIT} value={draft.note ?? ""} onChange={e => setDraft(old => ({ ...old, note: e.target.value }))} />
        </label>
        {GENERAL_FIELDS.map(field => <label key={field} className="block text-xs font-medium">
          {c(`arrival.${field}`)}
          <textarea maxLength={ARRIVAL_TEXT_LIMIT} rows={2} value={draft[field] ?? ""} onChange={e => setDraft(old => ({ ...old, [field]: e.target.value }))} className={FIELD} />
        </label>)}
        {points.map((p, i) => {
          const { lat, lng } = pointValues[i];
          const pin = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
          return <fieldset key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 p-3">
            <legend className="text-xs font-medium">{i + 1}. {c(`arrival.${p.kind}`)}</legend>
            <label className="text-xs">{c("arrival.kind")}
              <select className={FIELD} value={p.kind} onChange={e => update(i, { kind: e.target.value as ArrivalPoint["kind"] })}>
                {ARRIVAL_KINDS.map(kind => <option key={kind} value={kind}>{c(`arrival.${kind}`)}</option>)}
              </select>
            </label>
            <label className="text-xs">{c("arrival.name")}
              <input className={FIELD} maxLength={ARRIVAL_TEXT_LIMIT} value={p.name} onChange={e => update(i, { name: e.target.value })} />
            </label>
            <label className="col-span-2 text-xs">{c("arrival.pointNote")}
              <textarea className={FIELD} maxLength={ARRIVAL_TEXT_LIMIT} value={p.note} onChange={e => update(i, { note: e.target.value })} />
            </label>
            <div className="col-span-2 space-y-2">
              <button type="button" aria-expanded={mapIndex === i} onClick={() => setMapIndex(old => old === i ? null : i)} className="min-h-11 text-brand-700 underline">{c("arrival.pickMap")}</button>
              {mapIndex === i && <>
                <p className="text-xs text-slate-600">{c("arrival.pickHint")}</p>
                <PinMap pin={pin} focus={venue.lat !== null && venue.lng !== null && !pin ? { lat: venue.lat, lng: venue.lng } : null} onPin={v => update(i, { lat: v.lat.toFixed(6), lng: v.lng.toFixed(6), coordinateOrigin: { source: "venue-submitted", reportedMethod: "map" } })} />
              </>}
              <button type="button" className="ml-3 min-h-11 text-brand-700 underline" onClick={() => update(i, { lat: "", lng: "", coordinateOrigin: undefined })}>{c("arrival.clearPin")}</button>
            </div>
            {(["lat", "lng"] as const).map(axis => <label key={axis} className="text-xs">{c(axis === "lat" ? "arrival.latitude" : "arrival.longitude")}
              <input inputMode="decimal" value={p[axis]} onChange={e => update(i, { [axis]: e.target.value, coordinateOrigin: { source: "venue-submitted", reportedMethod: "manual" } })} className={FIELD} />
            </label>)}
            <button type="button" className="col-span-2 min-h-11 justify-self-start text-brand-700 underline" onClick={() => { setMapIndex(null); setPoints(old => old.filter((_, j) => i !== j)); }}>{c("arrival.remove")}</button>
          </fieldset>;
        })}
        {points.length < MAX_ARRIVAL_POINTS && <button type="button" className="mr-4 min-h-11 text-brand-700 underline" onClick={() => setPoints(old => [...old, { kind: "parking", name: "", note: "", lat: "", lng: "" }])}>{c("arrival.add")}</button>}
        {details === undefined && <p role="alert" className="text-sm text-red-700">{c("arrival.invalidDestination")}</p>}
        <button type="button" disabled={!dirty || saving} onClick={() => void save()} className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-30">{t("c.save")}</button>
      </fieldset>
    </ManagerOnly>}
  </div>;
}
