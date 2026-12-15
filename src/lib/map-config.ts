/**
 * The map's tiles, in one place (ADR 0114): read by components/PinMap.tsx, the content security policy and the
 * browser suites' local tiles (scripts/lib/local-tiles.mjs). No imports: the middleware, browser and scripts load it.
 */

export interface TileProvider {
  name: string;
  /** One tile's address: `{z}`, `{x}`, `{y}` and nothing else, no query or key, so nothing of the page can be put in it. */
  url: string;
  minZoom: number;
  maxZoom: number;
  /** The credit the provider's licence asks for. */
  attribution: { text: string; href: string };
  /** Each tile's referrer whatever the page's own policy: the origin only, none over plain HTTP (B221). */
  referrerPolicy: "strict-origin";
  /** Never four tiles at the next zoom for each one on a high-DPI screen. */
  detectRetina: false;
}

/** OpenStreetMap's own tile server: free, run by volunteers, for light use (S60). */
export const OSM_TILES: TileProvider = {
  name: "OpenStreetMap",
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  minZoom: 0,
  maxZoom: 19,
  attribution: { text: "© OpenStreetMap contributors", href: "https://www.openstreetmap.org/copyright" },
  referrerPolicy: "strict-origin",
  detectRetina: false,
};

/** `streetZoom`: a venue's street; `nearPx`: how near the screen before the map loads, about a phone's screen (B98). */
export const MAP = { tiles: OSM_TILES, streetZoom: 17, nearPx: 600 } as const;

const PLACEHOLDERS = new Set(["{z}", "{x}", "{y}"]);

/** The origins the content security policy allows the tiles from; an address with anything but z, x, y is refused. */
export function tileOrigins(provider: TileProvider = MAP.tiles): string[] {
  const placeholders = provider.url.match(/\{[^}]*\}/g) ?? [];
  const unknown = placeholders.filter((p) => !PLACEHOLDERS.has(p));
  if (unknown.length) throw new Error(`${provider.name}'s tile address has ${unknown.join(", ")}: only {z}, {x} and {y} are filled in`);
  const at = new URL(provider.url.replace(/\{[zxy]\}/g, "0"));
  if (at.protocol !== "https:") throw new Error(`${provider.name}'s tiles must come over HTTPS`);
  if (at.search || at.hash) throw new Error(`${provider.name}'s tile address carries a query or fragment`);
  return [at.origin];
}

/** One tile's address as Leaflet fills it in. */
export function tileUrl(coords: { z: number; x: number; y: number }, provider: TileProvider = MAP.tiles): string {
  return provider.url.replace(/\{([zxy])\}/g, (_, k: "z" | "x" | "y") => String(Math.trunc(coords[k])));
}

/** Leaflet's tile layer options. */
export function tileLayerOptions(provider: TileProvider = MAP.tiles) {
  return {
    minZoom: provider.minZoom,
    maxZoom: provider.maxZoom,
    referrerPolicy: provider.referrerPolicy,
    detectRetina: provider.detectRetina,
    attribution: "", // a link under the map instead, where it can be tapped (B97)
  };
}
