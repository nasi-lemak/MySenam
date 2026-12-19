"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as GLMap, Marker, LngLatBounds } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { PinMapProps } from "./PinMap";
import { region } from "@/lib/region";
import { BRAND } from "@/lib/brand-colours";
import { VECTOR_MAP_STYLE, validMapPoint, vectorPosition } from "@/lib/vector-map-config";
import { pinTap } from "@/lib/map-config";
import { useT } from "@/components/Language";

const STREET_ZOOM = 17;
const NEAR_PX = 600;
const START_TIMEOUT = 12_000;

function markerElement(label: string, number?: number) {
  const el = document.createElement("div");
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", label);
  el.title = label;
  el.className = "flex h-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11 w-8 items-center justify-center rounded-full border-2 border-white bg-brand-700 text-sm font-bold text-white shadow";
  el.style.backgroundColor = BRAND.primary;
  el.textContent = number === undefined ? "●" : String(number);
  return el;
}

export default function VectorPinMap({ pin, onPin, found, focus, height = 260, destinations, onFailure }: PinMapProps & { onFailure: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GLMap | null>(null);
  const lib = useRef<typeof import("maplibre-gl") | null>(null);
  const marker = useRef<Marker | null>(null);
  const latestPin = useRef(onPin);
  latestPin.current = onPin;
  const editable = onPin !== undefined;
  const initial = useRef(pin ?? focus ?? found ?? destinations?.[0] ?? null);
  const [near, setNear] = useState(false);
  const [ready, setReady] = useState(false);
  // A tap too far out to put a pin in zooms in on it instead, as the Leaflet map does (components/PinMap.tsx, B313).
  const [zoomIn, setZoomIn] = useState(false);
  const t = useT();

  useEffect(() => {
    if (near) return;
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setNear(true);
    }, { rootMargin: NEAR_PX + "px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near) return;
    let disposed = false;
    let loaded = false;
    let resized: ResizeObserver | undefined;
    const fail = () => { if (!disposed) onFailure(); };
    const timeout = window.setTimeout(fail, START_TIMEOUT);
    setReady(false);
    void import("maplibre-gl").then(gl => {
      if (disposed || !box.current) return;
      lib.current = gl;
      const at = initial.current;
      const country = region().map;
      const m = new gl.Map({
        container: box.current,
        style: VECTOR_MAP_STYLE,
        center: at && validMapPoint(at) ? vectorPosition(at) : [country.center[1], country.center[0]],
        zoom: at && validMapPoint(at) ? STREET_ZOOM : country.zoom,
        maxZoom: 19,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        scrollZoom: false,
        attributionControl: { compact: false },
        // The site's origin and nothing else, as the raster tiles send (ADR 0114).
        transformRequest: url => ({ url, referrerPolicy: "strict-origin" }),
      });
      map.current = m;
      m.addControl(new gl.NavigationControl({ showCompass: false }), "top-right");
      m.touchZoomRotate.disableRotation();
      m.once("load", () => {
        if (disposed) return;
        loaded = true;
        window.clearTimeout(timeout);
        setReady(true);
        m.resize();
      });
      m.on("error", () => { if (!loaded) fail(); });
      m.on("webglcontextlost", fail);
      if (editable) m.on("click", event => {
        const p = { lat: event.lngLat.lat, lng: event.lngLat.wrap().lng };
        if (!validMapPoint(p)) return;
        const tap = pinTap(m.getZoom());
        if (!tap.pin) { m.jumpTo({ center: [p.lng, p.lat], zoom: tap.zoom }); setZoomIn(true); return; }
        setZoomIn(false);
        latestPin.current?.(p);
      });
      if (typeof ResizeObserver !== "undefined") {
        resized = new ResizeObserver(() => { if (!disposed) m.resize(); });
        resized.observe(box.current);
      }
    }).catch(fail);
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      resized?.disconnect();
      marker.current?.remove();
      marker.current = null;
      map.current?.remove();
      map.current = null;
      lib.current = null;
    };
  }, [near, editable, onFailure]);

  const lat = pin?.lat, lng = pin?.lng;
  useEffect(() => {
    const m = map.current, gl = lib.current;
    if (!ready || !m || !gl) return;
    if (lat === undefined || lng === undefined || !validMapPoint({ lat, lng })) {
      marker.current?.remove(); marker.current = null; return;
    }
    if (marker.current) { marker.current.setLngLat([lng, lat]); return; }
    const next = new gl.Marker({ element: markerElement("Venue pin"), draggable: editable })
      .setLngLat([lng, lat]).addTo(m);
    next.on("dragend", () => {
      const p = next.getLngLat().wrap();
      latestPin.current?.({ lat: p.lat, lng: p.lng });
    });
    marker.current = next;
  }, [ready, lat, lng, editable]);

  const foundLat = found?.lat, foundLng = found?.lng;
  useEffect(() => {
    const m = map.current, gl = lib.current;
    if (!ready || !m || !gl || foundLat === undefined || foundLng === undefined ||
        !validMapPoint({ lat: foundLat, lng: foundLng })) return;
    const el = markerElement("Address lookup");
    el.style.backgroundColor = "transparent";
    el.style.border = "2px dashed " + BRAND.muted;
    el.textContent = "";
    const ring = new gl.Marker({ element: el }).setLngLat([foundLng, foundLat]).addTo(m);
    if (!editable && lat !== undefined && lng !== undefined && validMapPoint({ lat, lng }))
      m.fitBounds(new gl.LngLatBounds([lng, lat], [foundLng, foundLat]), { padding: 30, maxZoom: STREET_ZOOM, duration: 0 });
    return () => { ring.remove(); };
  }, [ready, foundLat, foundLng, lat, lng, editable]);

  useEffect(() => {
    const m = map.current, gl = lib.current;
    if (!ready || !m || !gl || editable || !destinations?.length) return;
    const markers: Marker[] = [];
    let bounds: LngLatBounds | undefined;
    destinations.forEach((p, i) => {
      if (!validMapPoint(p)) return;
      const at = vectorPosition(p);
      markers.push(new gl.Marker({ element: markerElement(p.label, i + 1) }).setLngLat(at).addTo(m));
      if (bounds) bounds.extend(at);
      else bounds = new gl.LngLatBounds(at, at);
    });
    if (bounds) m.fitBounds(bounds, { padding: 30, maxZoom: STREET_ZOOM, duration: 0 });
    return () => { markers.forEach(p => p.remove()); };
  }, [ready, destinations, editable]);

  const focusLat = focus?.lat, focusLng = focus?.lng;
  useEffect(() => {
    if (ready && focusLat !== undefined && focusLng !== undefined && validMapPoint({ lat: focusLat, lng: focusLng }))
      map.current?.jumpTo({ center: [focusLng, focusLat], zoom: STREET_ZOOM });
  }, [ready, focusLat, focusLng]);

  return <div>
    <div ref={box} style={{ height }} className="pin-map relative z-0 w-full overflow-hidden rounded-lg border border-slate-300 bg-slate-100"
      data-testid="pin-map" data-renderer="maplibre" data-state={ready ? "shown" : "waiting"} />
    {zoomIn && editable && <p className="mt-1 text-xs font-medium text-amber-800" role="status" data-testid="map-zoom-in">{t("map.zoomIn")}</p>}
    <p className="text-right text-xs text-fg-muted">
      <a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline" data-testid="map-credit">OpenFreeMap</a>
      {" · "}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline">© OpenStreetMap contributors</a>
    </p>
  </div>;
}
