"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { region } from "@/lib/region";
import { BRAND } from "@/lib/brand-colours";
import { TAP } from "@/components/ui/Button";
import { useT } from "@/components/Language";
import { MAP, pinTap, tileLayerOptions } from "@/lib/map-config";
import { VECTOR_MAP_ENABLED } from "@/lib/vector-map-config";

export interface MapPoint {
  lat: number;
  lng: number;
}

/** A numbered, read-only destination: a car park or an entrance beside the venue's pin. */
export interface MapDestination extends MapPoint {
  label: string;
}

export interface PinMapProps {
  pin: MapPoint | null;
  onPin?: (p: MapPoint) => void;
  found?: MapPoint | null;
  /** Fly here whenever it changes — an address just looked up, say. */
  focus?: MapPoint | null;
  height?: number;
  /** Numbered, read-only destinations, in the same order as the list beside the map. */
  destinations?: readonly MapDestination[];
}

// MapLibre, drawn only where the install opts in (`NEXT_PUBLIC_MYSENAM_MAP_RENDERER=maplibre`, lib/vector-map-config.ts):
// its own chunk, fetched only then; should it fail to start, the Leaflet map below takes its place.
const VectorPinMap = dynamic(() => import("./VectorPinMap"), { ssr: false });

const STREET_ZOOM = MAP.streetZoom;
const NEAR_PX = MAP.nearPx;

/** A pin in the brand's blue drawn in place, so there are no marker images to ship. */
const PIN_HTML = `<svg width="28" height="40" viewBox="0 0 28 40" aria-hidden="true"><path d="M14 0C6.3 0 0 6.2 0 13.9 0 24.3 14 40 14 40s14-15.7 14-26.1C28 6.2 21.7 0 14 0z" fill="${BRAND.primary}"/><circle cx="14" cy="14" r="5.5" fill="${BRAND.white}"/></svg>`;

/**
 * A map with a venue's pin on it.
 *
 * Given `onPin`, it is a form field: a tap drops the pin and a drag moves it. A tap further out than a street
 * (`pinTap`, lib/map-config.ts) zooms in on that spot instead, and a line says to zoom in and tap the entrance: at the
 * country's zoom one tap is tens of kilometres wide (B313).
 * Without, it shows where a venue says it is — with `found`, where its
 * address leads, as a grey ring beside it — for somebody deciding whether to
 * believe it.
 *
 * Leaflet reaches for `window` the moment it loads, so it is loaded here,
 * in the browser, rather than imported where the server would run it too;
 * and only once the map comes within a screen of being seen (B98): on a
 * venue's page it is far below the grid, and its script and tiles wait until
 * somebody scrolls towards it. Where the tiles come from, and how, is
 * `lib/map-config.ts` (ADR 0114): OpenStreetMap's, which ask for credit and
 * light use; each tile is sent with the site's origin as its referrer and
 * nothing more, whatever the page that was open before. The credit is a link
 * under the map, 44 pixels tall on a phone and any touch screen (B97), as
 * Leaflet's own zoom buttons are made there (`.pin-map` in `app/globals.css`).
 *
 * If its script or its tiles cannot be had, a quiet line says so; the address,
 * the directions and the links to other maps are the page's own, beside it,
 * and keep working. No page that sends no referrer (`sendsNoReferrer`: My
 * Booking, a plan's or an invitation's link) carries it, so no tile is fetched
 * from another site there (tests/map-config.test.ts).
 *
 * An install that opts in to vector tiles draws it with MapLibre instead (components/VectorPinMap.tsx), with the same
 * props; Leaflet is the default and the fallback.
 */
export default function PinMap(props: PinMapProps) {
  const [fallback, setFallback] = useState(false);
  const fail = useCallback(() => setFallback(true), []);
  if (!VECTOR_MAP_ENABLED || fallback) return <LeafletPinMap {...props} />;
  return <VectorPinMap {...props} onFailure={fail} />;
}

function LeafletPinMap({
  pin,
  onPin,
  found,
  focus,
  height = 260,
  destinations,
}: PinMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const lib = useRef<typeof Leaflet | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const marker = useRef<Leaflet.Marker | null>(null);
  const ring = useRef<Leaflet.CircleMarker | null>(null);
  const onPinNow = useRef(onPin);
  onPinNow.current = onPin;
  const editable = onPin !== undefined;
  const t = useT();
  const [ready, setReady] = useState(false);
  // The script would not load, or not one tile has: the map says so quietly.
  const [failed, setFailed] = useState(false);
  // Near the screen, or a browser that cannot tell: the map is loaded.
  const [near, setNear] = useState(false);
  // A tap too far out to put a pin in: the map zoomed in on it instead, and says so until a pin is put in.
  const [zoomIn, setZoomIn] = useState(false);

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
      let shown = false;
      L.tileLayer(MAP.tiles.url, tileLayerOptions())
        .on("tileload", () => {
          shown = true;
          setFailed(false);
        })
        // One tile missing among those drawn is not worth a word; none drawn at all is.
        .on("tileerror", () => {
          if (!shown && !gone) setFailed(true);
        })
        .addTo(m);
      if (editable)
        m.on("click", (e: Leaflet.LeafletMouseEvent) => {
          const tap = pinTap(m.getZoom());
          if (!tap.pin) {
            m.setView(e.latlng, tap.zoom);
            setZoomIn(true);
            return;
          }
          setZoomIn(false);
          onPinNow.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
        });
      map.current = m;
      setReady(true);
    }).catch(() => {
      // The map's script could not be fetched (offline, a deploy in between) or could not draw: the page goes on without it.
      if (!gone) setFailed(true);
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
    // With the venue's own pin, the view takes it in too.
    if (pinLat !== undefined && pinLng !== undefined) points.push([pinLat, pinLng]);
    if (points.length === 1) m.setView(points[0], STREET_ZOOM);
    else m.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: STREET_ZOOM });
    return () => { layer.remove(); };
  }, [ready, destinations, editable, pinLat, pinLng]);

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
        data-state={failed ? "failed" : ready ? "shown" : "waiting"}
      />
      {zoomIn && editable && !failed && (
        <p className="mt-1 text-xs font-medium text-amber-800" role="status" data-testid="map-zoom-in">
          {t("map.zoomIn")}
        </p>
      )}
      {failed && (
        <p className="mt-1 text-xs text-fg-muted" role="status" data-testid="map-unavailable">
          {t(editable ? "map.unavailablePin" : "map.unavailable")}
        </p>
      )}
      <p className="text-right text-xs text-fg-muted">
        <a href={MAP.tiles.attribution.href} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center underline ${TAP}`} data-testid="map-credit">
          {MAP.tiles.attribution.text}
        </a>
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
