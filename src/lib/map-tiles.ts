/** Browser-visible configuration only. Never put an unrestricted secret here. */
const OSM = { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", name: "OpenStreetMap", creditUrl: "https://www.openstreetmap.org/copyright" };
export function rasterTiles(url?: string, name?: string, creditUrl?: string) {
  if (!url && !name && !creditUrl) return OSM;
  try {
    const tile = new URL(url ?? "");
    const credit = new URL(creditUrl ?? "");
    if (tile.protocol !== "https:" || credit.protocol !== "https:" ||
        tile.username || tile.password || credit.username || credit.password ||
        !url?.includes("{z}") || !url.includes("{x}") || !url.includes("{y}") || !name?.trim()) return null;
    return { url, name: name.trim(), creditUrl: credit.href };
  } catch { return null; }
}

export const RASTER_TILES = rasterTiles(
  process.env.NEXT_PUBLIC_MYSENAM_RASTER_TILES,
  process.env.NEXT_PUBLIC_MYSENAM_TILE_CREDIT,
  process.env.NEXT_PUBLIC_MYSENAM_TILE_CREDIT_URL,
);
