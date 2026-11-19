"use client";

import { readJson } from "@/lib/read-response";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import type { MapPoint } from "./PinMap";

const PinMap = dynamic(() => import("./PinMap"), { ssr: false });

export interface PinPickerText {
  label: string;
  hint: string;
  find: string;
  useLocation: string;
  looking: string;
  found: string;
  notFound: string;
  pinned: string;
  locationFailed: string;
}

/** For the dashboard, which is in English. */
export const PIN_TEXT_EN: PinPickerText = {
  label: "Where is it on the map?",
  hint: "Tap the map on the entrance. Drag the pin to move it.",
  find: "Find the address",
  useLocation: "I'm there now: use my location",
  looking: "Looking…",
  found: "Pinned at the address. Drag the pin onto the entrance if it isn't quite right.",
  notFound: "That address isn't on the map. Move the map there and tap the entrance.",
  pinned: "Pinned. Drag the pin if it isn't quite right.",
  locationFailed: "Couldn't get your location. Tap the map instead.",
};

type Status = "idle" | "looking" | "found" | "notFound" | "locationFailed";

/**
 * Where a venue is, as a form field, without making anybody hunt for it on the map: the address they type is looked up and the
 * pin put there (and moved again if they change the address, until they move the pin themselves); or the phone's own location
 * from inside the venue puts the pin there and `onPlace` is told what the map calls that place, so the form can fill the address
 * in. Either way they can drag or tap the pin onto the entrance. The pin is still theirs to correct, and the platform owner's
 * review shows how far it is from where the address leads (docs/product/marketplace.md).
 */
export default function PinPicker({
  query,
  pin,
  onPin,
  text,
  onPlace,
}: {
  /** The address as typed so far. */
  query: string;
  pin: MapPoint | null;
  onPin: (p: MapPoint | null) => void;
  text: PinPickerText;
  /** What the map calls the place at the phone's location, once found: the form may fill its address in with it. */
  onPlace?: (place: string) => void;
}) {
  const [found, setFound] = useState<MapPoint | null>(null);
  // Where the map last flew to: a looked-up address, or where the phone is.
  const [view, setView] = useState<MapPoint | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  // The pin was put where the typed address leads, not by their own hand: a changed address moves it again.
  const [fromAddress, setFromAddress] = useState(false);

  const lookUp = useCallback(async (q: string) => {
    setStatus("looking");
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
      const data = (await readJson(res)) as { found?: MapPoint | null };
      if (res.ok && data.found) {
        const at = { lat: data.found.lat, lng: data.found.lng };
        setFound(at);
        setView(at);
        onPin(at);
        setFromAddress(true);
        setStatus("found");
      } else setStatus("notFound");
    } catch {
      setStatus("notFound");
    }
  }, [onPin]);

  // Once they have typed an address and paused, pin it on the map, and again whenever the address changes, until they have
  // put the pin down themselves.
  const q = query.trim();
  const [lookedUp, setLookedUp] = useState("");
  useEffect(() => {
    if ((pin && !fromAddress) || q.length < 8 || q === lookedUp) return;
    const timer = setTimeout(() => {
      setLookedUp(q);
      void lookUp(q);
    }, 1200);
    return () => clearTimeout(timer);
  }, [q, pin, fromAddress, lookedUp, lookUp]);

  /** A tap or a drag on the map: theirs, so the address no longer moves it. */
  const byHand = (p: MapPoint | null) => {
    setFromAddress(false);
    onPin(p);
  };

  function here() {
    if (!navigator.geolocation) return setStatus("locationFailed");
    setStatus("looking");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setFound(null);
        setView(p);
        byHand(p);
        setStatus("idle");
        // What the map calls this place, for the address field; nothing is lost if it cannot say.
        if (onPlace)
          void fetch(`/api/geocode?lat=${p.lat}&lng=${p.lng}`)
            .then((res) => (res.ok ? (readJson(res) as Promise<{ place?: string | null }>) : null))
            .then((data) => {
              if (data?.place) onPlace(data.place);
            })
            .catch(() => undefined);
      },
      () => setStatus("locationFailed"),
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  const message = pin && status !== "looking" ? text.pinned : status === "idle" ? text.hint : text[status];
  const button =
    "rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-700">{text.label}</span>
        <span className="flex gap-2">
          <button type="button" className={button} disabled={q.length < 3 || status === "looking"} onClick={() => void lookUp(q)}>
            {text.find}
          </button>
          <button type="button" className={button} onClick={here}>
            {text.useLocation}
          </button>
        </span>
      </div>
      <div className="mt-2">
        <PinMap pin={pin} onPin={byHand} found={found} focus={view} />
      </div>
      <p className={`mt-1 text-xs ${pin ? "text-emerald-700" : "text-slate-500"}`} aria-live="polite">
        {message}
      </p>
    </div>
  );
}
