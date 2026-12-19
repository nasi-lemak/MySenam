"use client";

import { useState } from "react";
import PinMap from "@/components/PinMap";
import { ARRIVAL_KINDS, ARRIVAL_NAME_LIMIT, ARRIVAL_NOTE_LIMIT, MAX_ARRIVAL_POINTS, readVenueArrival, type ArrivalPoint, type VenueArrival } from "@/lib/venue-arrival";
import type { ManagedVenue } from "./shared";
import { useStaffT } from "./StaffLanguage";
import { ManagerOnly } from "./StaffMay";
import { useDraft } from "./unsaved";
import "@/lib/phrases/dashboard";

type DraftPoint = Omit<ArrivalPoint, "lat" | "lng"> & { coordinates: string };
const field = "w-full rounded-md border border-slate-300 px-2 py-2 text-sm";

/** The draft's coordinates as a pin, when they make one. */
function draftPin(coordinates: string): { lat: number; lng: number } | null {
  const [lat, lng] = coordinates.split(",").map(s => Number(s.trim()));
  return coordinates.includes(",") && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

function pointForSave({ coordinates, ...point }: DraftPoint): ArrivalPoint {
  const parts = coordinates.trim().split(",").map(s => s.trim());
  if (!coordinates.trim()) return { ...point, lat: null, lng: null };
  const [lat, lng] = parts.length === 2 && parts.every(Boolean) ? parts.map(Number) : [NaN, NaN];
  return { ...point, lat, lng };
}

export function VenueArrivalEditor({ venue, onSave }: {
  venue: ManagedVenue;
  onSave: (url: string, method: string, body: unknown, okMessage: string) => Promise<void>;
}) {
  const t = useStaffT();
  // What is typed beside what was saved (the editor is drawn afresh once a save is read back): unsaved, it is asked
  // about before it is thrown away (./unsaved.tsx).
  const [note, setNote] = useDraft(venue.arrival?.note ?? "");
  const [points, setPoints] = useDraft<DraftPoint[]>(() => (venue.arrival?.points ?? []).map(({ lat, lng, ...p }) => ({
    ...p, coordinates: lat !== null && lng !== null ? `${lat}, ${lng}` : "",
  })));
  const [saving, setSaving] = useState(false);
  const [invalid, setInvalid] = useState(false);
  // The destination whose pin is being placed on the map, if any: one map at a time.
  const [mapIndex, setMapIndex] = useState<number | null>(null);
  const update = (index: number, changes: Partial<DraftPoint>) => {
    setInvalid(false);
    setPoints(current => current.map((p, i) => i === index ? { ...p, ...changes } : p));
  };
  async function save() {
    const input: VenueArrival = { note, points: points.map(pointForSave) };
    const arrival = readVenueArrival(input);
    if (arrival === undefined) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setSaving(true);
    try {
      await onSave(`/api/admin/venues/${venue.id}`, "PATCH", { arrival }, t.customer("arrival.saved"));
    } finally {
      setSaving(false);
    }
  }
  return (
    <details className="w-full border-t border-slate-100 pt-2 text-sm">
      <summary className="cursor-pointer py-2 font-medium text-brand-700">{t.customer("arrival.title")}</summary>
      <ManagerOnly may="venueDetails" note={false}>
        <fieldset disabled={saving} className="space-y-3 pb-2">
          <p className="text-slate-600">{t.customer("arrival.public")}</p>
          <label className="block">{t.customer("arrival.note")}
            <textarea className={field} value={note} maxLength={ARRIVAL_NOTE_LIMIT} onChange={e => { setNote(e.target.value); setInvalid(false); }} />
          </label>
          {points.map((p, i) => (
            <fieldset key={i} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
              {/* Each destination named, so its fields (all called Name, Coordinates…) are told apart by a screen reader. */}
              <legend className="px-1 font-semibold">{t.customer("arrival.point", { n: i + 1 })}</legend>
              <label>{t.customer("arrival.kind")}
                <select className={field} value={p.kind} onChange={e => update(i, { kind: e.target.value as ArrivalPoint["kind"] })}>
                  {ARRIVAL_KINDS.map(kind => <option key={kind} value={kind}>{t.customer(`arrival.${kind}`)}</option>)}
                </select>
              </label>
              <label>{t.customer("arrival.name")}
                <input className={field} value={p.name} maxLength={ARRIVAL_NAME_LIMIT} onChange={e => update(i, { name: e.target.value })} />
              </label>
              <label>{t.customer("arrival.coordinates")}
                {/* Typed or placed on the map, the form says which with the pin; the server records only that the venue sent it. */}
                <input className={field} value={p.coordinates} maxLength={60} placeholder="3.1092, 101.6094" onChange={e => update(i, { coordinates: e.target.value, coordinateOrigin: { source: "venue-submitted", reportedMethod: "manual" } })} />
              </label>
              <div className="sm:col-span-2">
                <button type="button" aria-expanded={mapIndex === i} className="min-h-11 text-brand-700 underline" onClick={() => setMapIndex(open => open === i ? null : i)}>
                  {t.customer("arrival.pickMap")}
                </button>
                {p.coordinates.trim() && (
                  <button type="button" className="ml-4 min-h-11 text-brand-700 underline" onClick={() => update(i, { coordinates: "", coordinateOrigin: undefined })}>
                    {t.customer("arrival.clearPin")}
                  </button>
                )}
                {mapIndex === i && (
                  <div className="mt-2 space-y-1">
                    <p className="text-slate-600">{t.customer("arrival.pickHint")}</p>
                    <PinMap
                      pin={draftPin(p.coordinates)}
                      focus={!draftPin(p.coordinates) && venue.lat !== null && venue.lng !== null ? { lat: venue.lat, lng: venue.lng } : null}
                      onPin={at => update(i, { coordinates: `${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}`, coordinateOrigin: { source: "venue-submitted", reportedMethod: "map" } })}
                    />
                  </div>
                )}
              </div>
              <label>{t.customer("arrival.pointNote")}
                <input className={field} value={p.note} maxLength={ARRIVAL_NOTE_LIMIT} onChange={e => update(i, { note: e.target.value })} />
              </label>
              <button type="button" className="min-h-11 justify-self-start text-brand-700 underline" onClick={() => { setPoints(points.filter((_, j) => i !== j)); setMapIndex(null); setInvalid(false); }}>
                {t.customer("arrival.remove")}
              </button>
            </fieldset>
          ))}
          {points.length < MAX_ARRIVAL_POINTS && (
            <button type="button" className="mr-4 min-h-11 text-brand-700 underline" onClick={() => setPoints([...points, { kind: "parking", name: "", note: "", coordinates: "" }])}>
              {t.customer("arrival.add")}
            </button>
          )}
          <button type="button" className="min-h-11 rounded-md bg-brand-600 px-4 font-semibold text-white" onClick={() => void save()}>{t("c.save")}</button>
          {invalid && <p role="alert" className="text-red-700">{t.customer("arrival.invalid")}</p>}
        </fieldset>
      </ManagerOnly>
    </details>
  );
}
