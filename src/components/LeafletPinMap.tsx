"use client";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { region } from "@/lib/region";
import { BRAND } from "@/lib/brand-colours";
import { TAP } from "@/components/ui/Button";
import { RASTER_TILES } from "@/lib/map-tiles";

export interface MapPoint {
  lat: number;
  lng: number;
}

export interface MapDestination extends MapPoint {
  label: string;
}

const STREET_ZOOM = 17;
/** OpenStreetMap's tiles, which ask for credit (drawn under the map) and light use. */
export const TILES = RASTER_TILES?.url ?? "";
/** How near the screen the map is before its script and tiles are fetched, in pixels: about a phone's screen. */
const NEAR_PX = 600;

/** A pin in the brand's blue drawn in place, so there are no marker images to ship. */
const PIN_HTML = `<svg width="28" height="40" viewBox="0 0 28 40" aria-hidden="true"><path d="M14 0C6.3 0 0 6.2 0 13.9 0 24.3 14 40 14 40s14-15.7 14-26.1C28 6.2 21.7 0 14 0z" fill="${BRAND.primary}"/><circle cx="14" cy="14" r="5.5" fill="${BRAND.white}"/></svg>`;

/**
 * A map with a venue's pin on it.
 *
 * Given `onPin`, it is a form field: a tap drops the pin and a drag moves it.
 * Without, it shows where a venue says it is — with `found`, where its
 * address leads, as a grey ring beside it — for somebody deciding whether to
 * believe it.
 *
 * Leaflet reaches for `window` the moment it loads, so it is loaded here,
 * in the browser, rather than imported where the server would run it too;
 * and only once the map comes within a screen of being seen (B98): on a
 * venue's page it is far below the grid, and its script and tiles wait until
 * somebody scrolls towards it. Tiles are OpenStreetMap's, which ask for
 * credit and light use; an application form and an approvals list are both.
 * The credit is a link under the map, 44 pixels tall on a phone and any touch
 * screen (B97), as Leaflet's own zoom buttons are made there (`.pin-map` in
 * `app/globals.css`).
 */
export default function LeafletPinMap({
  pin,
  onPin,
  found,
  focus,
  height = 260,
  destinations,
}: {
  pin: MapPoint | null;
  onPin?: (p: MapPoint) => void;
  found?: MapPoint | null;
  /** Fly here whenever it changes — an address just looked up, say. */
  focus?: MapPoint | null;
  height?: number;
  /** Numbered, read-only destinations, in the same order as the accessible list. */
  destinations?: readonly MapDestination[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const lib = useRef<typeof Leaflet | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const marker = useRef<Leaflet.Marker | null>(null);
  const ring = useRef<Leaflet.CircleMarker | null>(null);
  const onPinNow = useRef(onPin);
  onPinNow.current = onPin;
  const editable = onPin !== undefined;
  const [ready, setReady] = useState(false);
  // Near the screen, or a browser that cannot tell: the map is loaded.
  const [near, setNear] = useState(false);

  // Where it opens: on the pin, on what the address found, or on the country.
  const start = useRef(pin ?? focus ?? found ?? destinations?.[0] ?? null);

  useEffect(() => {
    if (near) return;
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: `${NEAR_PX}px 0px` });
    watch.observe(el);
    return () => watch.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near) return;
    let gone = false;
    void import("leaflet").then((mod) => {
      if (gone || !box.current) return;
      const L = (mod as unknown as { default?: typeof Leaflet }).default ?? mod;
      lib.current = L;
      const at = start.current;
      // The credit is drawn under the map instead (below), where it can be tapped.
      const m = L.map(box.current, { scrollWheelZoom: false, attributionControl: false }).setView(
        // With nothing on it yet: the whole country.
        at ? [at.lat, at.lng] : region().map.center,
        at ? STREET_ZOOM : region().map.zoom
      );
      // Send the site origin, never a private booking path/query, to the tile service.
      if (TILES) L.tileLayer(TILES, { maxZoom: 19, referrerPolicy: "origin" }).addTo(m);
      if (editable) m.on("click", (e: Leaflet.LeafletMouseEvent) => onPinNow.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
      map.current = m;
      setReady(true);
    });
    return () => {
      gone = true;
      map.current?.remove();
      map.current = marker.current = ring.current = null;
    };
  }, [editable, near]);

  const [pinLat, pinLng] = [pin?.lat, pin?.lng];
  useEffect(() => {
    const L = lib.current;
    const m = map.current;
    if (!ready || !L || !m) return;
    if (pinLat === undefined || pinLng === undefined) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (marker.current) {
      marker.current.setLatLng([pinLat, pinLng]);
      return;
    }
    const icon = L.divIcon({ html: PIN_HTML, className: "", iconSize: [28, 40], iconAnchor: [14, 40] });
    const placed = L.marker([pinLat, pinLng], { icon, draggable: editable, title: "The venue" }).addTo(m);
    placed.on("dragend", () => {
      const p = placed.getLatLng();
      onPinNow.current?.({ lat: p.lat, lng: p.lng });
    });
    marker.current = placed;
  }, [ready, pinLat, pinLng, editable]);

  const [foundLat, foundLng] = [found?.lat, found?.lng];
  useEffect(() => {
    const L = lib.current;
    const m = map.current;
    if (!ready || !L || !m) return;
    ring.current?.remove();
    ring.current = null;
    if (foundLat === undefined || foundLng === undefined) return;
    ring.current = L.circleMarker([foundLat, foundLng], {
      radius: 10,
      color: BRAND.muted,
      weight: 2,
      dashArray: "4 4",
      fillOpacity: 0.1,
    }).addTo(m);
    // Looking, not placing: show the pin and the address together.
    if (!editable && pinLat !== undefined && pinLng !== undefined)
      m.fitBounds(L.latLngBounds([pinLat, pinLng], [foundLat, foundLng]), { padding: [30, 30], maxZoom: STREET_ZOOM });
  }, [ready, foundLat, foundLng, pinLat, pinLng, editable]);

  useEffect(() => {
    const L = lib.current;
    const m = map.current;
    if (!ready || !L || !m || !destinations?.length || editable) return;
    const layer = L.layerGroup().addTo(m);
    const points: Leaflet.LatLngTuple[] = [];
    destinations.forEach((destination, i) => {
      const at: Leaflet.LatLngTuple = [destination.lat, destination.lng];
      points.push(at);
      const icon = L.divIcon({
        html: String(i + 1),
        className: "rounded-full bg-brand-700 text-white font-bold text-center leading-7 border-2 border-white shadow",
        iconSize: [28, 28], iconAnchor: [14, 14],
      });
      L.marker(at, { icon, title: destination.label, alt: destination.label }).addTo(layer);
    });
    if (points.length === 1) m.setView(points[0], STREET_ZOOM);
    else m.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: STREET_ZOOM });
    return () => { layer.remove(); };
  }, [ready, destinations, editable]);

  const [focusLat, focusLng] = [focus?.lat, focus?.lng];
  useEffect(() => {
    if (ready && focusLat !== undefined && focusLng !== undefined)
      map.current?.setView([focusLat, focusLng], STREET_ZOOM);
  }, [ready, focusLat, focusLng]);

  return (
    <div>
      <div
        ref={box}
        style={{ height }}
        className="pin-map relative z-0 w-full overflow-hidden rounded-lg border border-slate-300 bg-slate-100"
        data-testid="pin-map"
        data-state={ready ? "shown" : "waiting"}
      />
      <p className="text-right text-xs text-fg-muted">
        {RASTER_TILES && <a href={RASTER_TILES.creditUrl} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center underline ${TAP}`} data-testid="map-credit">
          &copy; {RASTER_TILES.name}
        </a>}
      </p>
    </div>
  );
}

/** Google Maps at a point, for a closer look and Street View. */
export function googleMapsLink(p: MapPoint): string {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

export function streetViewLink(p: MapPoint): string {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lng}`;
}
