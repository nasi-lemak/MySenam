/**
 * The map's tiles answered inside the test browser, never fetched from the provider (ADR 0114, B222).
 *
 * A browser suite or audit opens pages with the map on them (the venue page, *List your venue*, the owner's
 * applications) in fresh headless contexts with empty caches, again and again. OpenStreetMap's tile server is run by
 * volunteers for light use by people looking at a map, and its usage policy names headless bots among the traffic it
 * blocks; whatever those requests carried (this machine's address, the site's origin as referrer) would be counted
 * against them. So every context these scripts and suites open answers the provider's tile addresses itself, with a
 * plain grey tile, and lets none through. The provider's origins come from `src/lib/map-config.ts`.
 */
import { tileOrigins } from "../../src/lib/map-config.ts";

/** A one-pixel light grey PNG; Leaflet draws each tile at 256 × 256 whatever the image's own size. */
export const LOCAL_TILE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGN4CgAA5wDmLEIwLgAAAABJRU5ErkJggg==", "base64");

/** Every address on the tile provider's origins. */
export const TILE_REQUEST = new RegExp(`^(?:${tileOrigins().map((o) => o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})/`);

/**
 * Answers every tile request made in this context (or page) locally. `seen`, if given, receives each tile request's
 * address and the referrer it carried, for a test that checks them.
 *
 * @param {{ route: (url: RegExp, handler: (route: any) => unknown) => Promise<unknown> }} target a Playwright BrowserContext or Page
 * @param {{ url: string; referer: string | null }[]} [seen]
 */
export async function serveTilesLocally(target, seen) {
  await target.route(TILE_REQUEST, (route) => {
    const request = route.request();
    seen?.push({ url: request.url(), referer: request.headers()["referer"] ?? null });
    return route.fulfill({ status: 200, contentType: "image/png", body: LOCAL_TILE, headers: { "cache-control": "public, max-age=604800" } });
  });
}

/**
 * The same browser, every context and page it opens answering tiles locally: for suites that call `browser.newPage()`
 * or `browser.newContext()` in many places.
 *
 * @template {{ newContext: (...a: any[]) => Promise<any>; newPage: (...a: any[]) => Promise<any> }} B
 * @param {B} browser a Playwright Browser
 * @returns {B}
 */
export function withLocalTiles(browser) {
  const newContext = browser.newContext.bind(browser);
  const newPage = browser.newPage.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    await serveTilesLocally(context);
    return context;
  };
  browser.newPage = async (...args) => {
    const page = await newPage(...args);
    await serveTilesLocally(page.context());
    return page;
  };
  return browser;
}
