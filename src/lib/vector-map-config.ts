/** A deployment opt-in, shared with CSP. No arbitrary remote style URLs. */
export const VECTOR_MAP_ENABLED = process.env.NEXT_PUBLIC_MYSENAM_MAP_RENDERER === "maplibre";
export const VECTOR_MAP_ORIGIN = "https://tiles.openfreemap.org";
export const VECTOR_MAP_STYLE = VECTOR_MAP_ORIGIN + "/styles/liberty";

export function vectorMapPolicy(enabled: boolean) {
  return enabled ? { connect: " " + VECTOR_MAP_ORIGIN, worker: "worker-src 'self' blob:" } : { connect: "", worker: null };
}

/** Leaflet orders coordinates lat/lng; MapLibre and GeoJSON order lng/lat. */
export function vectorPosition(p: { lat: number; lng: number }): [number, number] {
  return [p.lng, p.lat];
}

export function validMapPoint(p: { lat: number; lng: number } | null | undefined): boolean {
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 85.051129 && Math.abs(p.lng) <= 180;
}
