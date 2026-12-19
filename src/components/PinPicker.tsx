"use client";

import { readJson } from "@/lib/read-response";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LatestLocationRequest } from "@/lib/latest-location-request";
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
  /** Where this install looks no address up: the pin is put in by hand, and nothing claims an address is unknown. */
  noLookup: string;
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
  noLookup: "This site doesn't look addresses up, so put the pin in yourself: move the map to the venue and tap the entrance, or use your location while you're there.",
};

// Whether this install looks addresses up (`GET /api/geocode?status`), asked by each map as it opens.
async function addressLookup(): Promise<boolean> {
  try {
    const res = await fetch("/api/geocode?status");
    return res.ok && ((await readJson(res)) as { lookup?: boolean }).lookup === true;
  } catch {
    return false;
  }
}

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

  const [gate] = useState(() => new LatestLocationRequest());
  // Unknown until asked; only an install that looks addresses up offers to find one or fills an address in.
  const [lookup, setLookup] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void addressLookup().then((on) => { if (live) setLookup(on); });
    return () => { live = false; };
  }, []);
  const q = query.trim();
  const pinKey = pin ? pin.lat + ":" + pin.lng : "";
  const ownPin = useRef<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelDebounce = useCallback(() => { if (debounce.current !== null) clearTimeout(debounce.current); debounce.current = null; }, []);
  const lastQuery = useRef(q);
  const lastPin = useRef(pinKey);
  const callbacks = useRef({ onPin, onPlace });
  useLayoutEffect(() => {
    callbacks.current = { onPin, onPlace };
    const externalPin = lastPin.current !== pinKey && ownPin.current !== pinKey;
    if (lastQuery.current !== q || externalPin) {
      gate.cancel(); cancelDebounce();
      setStatus("idle");
      setFound(null);
      if (externalPin) setFromAddress(false);
    }
    lastQuery.current = q;
    lastPin.current = pinKey;
    ownPin.current = null;
  }, [q, pinKey, onPin, onPlace, gate, cancelDebounce]);
  useLayoutEffect(() => () => { gate.cancel(); cancelDebounce(); }, [gate, cancelDebounce]);

  const publishPin = useCallback((p: MapPoint | null) => {
    ownPin.current = p ? p.lat + ":" + p.lng : "";
    callbacks.current.onPin(p);
  }, []);

  const lookUp = useCallback(async (query: string) => {
    const request = gate.begin();
    setStatus("looking");
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`, { signal: request.signal });
      const data = (await readJson(res)) as { found?: MapPoint | null };
      if (!gate.current(request)) return;
      if (res.ok && data.found) {
        const at = { lat: data.found.lat, lng: data.found.lng };
        setFound(at);
        setView(at);
        setFromAddress(true);
        publishPin(at);
        setStatus("found");
      } else setStatus("notFound");
    } catch {
      if (gate.current(request)) setStatus("notFound");
    }
  }, [gate, publishPin]);

  // A manual pin or GPS request cancels both the pending debounce and in-flight lookup.
  const [lookedUp, setLookedUp] = useState("");
  const [manual, setManual] = useState(false);
  useEffect(() => {
    if (lookup !== true || manual || (pin && !fromAddress) || q.length < 8 || q === lookedUp) return;
    debounce.current = setTimeout(() => {
      debounce.current = null;
      setLookedUp(q);
      void lookUp(q);
    }, 1200);
    return cancelDebounce;
  }, [q, pin, fromAddress, lookedUp, lookUp, manual, cancelDebounce, lookup]);

  function find() {
    cancelDebounce();
    setManual(false);
    setLookedUp(q);
    void lookUp(q);
  }
  function byHand(p: MapPoint | null) {
    gate.cancel(); cancelDebounce();
    setManual(true);
    setFromAddress(false);
    setFound(null);
    setStatus("idle");
    publishPin(p);
  }

  function here() {
    cancelDebounce();
    const request = gate.begin();
    setManual(true);
    setFromAddress(false);
    setFound(null);
    if (!navigator.geolocation) return setStatus("locationFailed");
    setStatus("looking");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!gate.current(request)) return;
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setView(p);
        publishPin(p);
        setStatus("idle");
        if (callbacks.current.onPlace && lookup !== false)
          void fetch(`/api/geocode?lat=${p.lat}&lng=${p.lng}`, { signal: request.signal })
            .then((res) => (res.ok ? (readJson(res) as Promise<{ place?: string | null }>) : null))
            .then((data) => {
              if (gate.current(request) && data?.place) callbacks.current.onPlace?.(data.place);
            })
            .catch(() => undefined);
      },
      () => { if (gate.current(request)) setStatus("locationFailed"); },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  const message =
    pin && status !== "looking" ? text.pinned : status === "idle" ? (lookup === false ? text.noLookup : text.hint) : text[status];
  const button =
    "rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-700">{text.label}</span>
        <span className="flex gap-2">
          {lookup === true && (
            <button type="button" className={button} disabled={q.length < 3 || status === "looking"} onClick={find}>
              {text.find}
            </button>
          )}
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
