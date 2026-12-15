import fs from "fs";
import path from "path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { launch } from "./browser";
import { serveTilesLocally } from "../../scripts/lib/local-tiles.mjs";
import { MAP, tileLayerOptions } from "../../src/lib/map-config";

/**
 * The map's tiles in a real Chromium (ADR 0114): each is answered locally, never fetched from OpenStreetMap
 * (scripts/lib/local-tiles.mjs), and here each request is recorded with the referrer it carried.
 *
 * - Leaflet itself, on pages made up here: a page that sends no referrer (a sign-up link's `<meta>`, My Booking's
 *   header) keeps that policy for the document after an in-app navigation, so tiles asked for without a policy of
 *   their own carry no referrer, which OpenStreetMap's usage policy asks for (B221); with the map's options, the site's
 *   origin and nothing else.
 * - The production build's venue page, opened with a booking's choices in its address: the tiles carry the origin
 *   only, never the page's path or query.
 */

const url = inject("e2eUrl");
const LEAFLET = path.join(import.meta.dirname, "..", "..", "node_modules", "leaflet", "dist");
const SITE = "https://site.test";
let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});
afterAll(async () => {
  await browser?.close();
});

type Seen = { url: string; referer: string | null };

/** A context whose tile requests are recorded (the later route is asked first, so it answers them). */
async function recording(): Promise<{ context: BrowserContext; page: Page; seen: Seen[] }> {
  const context = await browser.newContext();
  const seen: Seen[] = [];
  await serveTilesLocally(context, seen);
  return { context, page: await context.newPage(), seen };
}

async function tilesAsked(seen: Seen[], from: number): Promise<Seen[]> {
  for (let i = 0; i < 100 && seen.length <= from; i++) await new Promise((r) => setTimeout(r, 100));
  return seen.slice(from);
}

describe("Leaflet's tiles after a page that sends no referrer", () => {
  /** Pages of a made-up site: Leaflet from node_modules, a sign-up page with the meta tag, My Booking with the header. */
  async function site(context: BrowserContext) {
    await context.route(`${SITE}/**`, (route) => {
      const at = new URL(route.request().url());
      if (at.pathname === "/leaflet.js") return route.fulfill({ contentType: "text/javascript", body: fs.readFileSync(path.join(LEAFLET, "leaflet.js")) });
      const headers: Record<string, string> = { "content-type": "text/html", "referrer-policy": "strict-origin-when-cross-origin" };
      if (at.pathname === "/my-booking") headers["referrer-policy"] = "no-referrer";
      const meta = at.pathname === "/register" ? '<meta name="referrer" content="no-referrer">' : "";
      return route.fulfill({ headers, body: `<!doctype html><html><head>${meta}<script src="/leaflet.js"></script></head><body><div id="m" style="width:300px;height:200px"></div></body></html>` });
    });
  }

  /** An in-app navigation, as Next.js makes one: a new address, the old page's head gone, the same document. */
  const softNavigate = (page: Page, to: string) =>
    page.evaluate((to) => {
      history.pushState(null, "", to);
      document.querySelector('meta[name="referrer"]')?.remove();
    }, to);

  const drawMap = (page: Page, options: Record<string, unknown>) =>
    page.evaluate(
      ({ template, options }) => {
        const L = (window as unknown as { L: { map: (el: string) => { setView: (c: number[], z: number) => unknown }; tileLayer: (u: string, o: object) => { addTo: (m: unknown) => void } } }).L;
        const m = L.map("m");
        m.setView([3.1, 101.6], 15);
        L.tileLayer(template, options).addTo(m);
      },
      { template: MAP.tiles.url, options }
    );

  for (const [from, start] of [
    ["a sign-up link's page (no-referrer meta tag)", "/register?token=secret"],
    ["My Booking (no-referrer header)", "/my-booking?code=MS-ABC123&t=secret"],
  ] as const)
    it(`after ${from}: without their own policy the tiles carry no referrer; with the map's options, the origin only`, async () => {
      const { context, page, seen } = await recording();
      try {
        await site(context);
        await page.goto(`${SITE}${start}`);
        await softNavigate(page, "/list-your-venue");
        await drawMap(page, { maxZoom: MAP.tiles.maxZoom });
        const bare = await tilesAsked(seen, 0);
        expect(bare.length).toBeGreaterThan(0);
        for (const t of bare) expect(t.referer, t.url).toBeNull();

        await page.goto(`${SITE}${start}`);
        await softNavigate(page, "/list-your-venue");
        const before = seen.length;
        await drawMap(page, tileLayerOptions());
        const fixed = await tilesAsked(seen, before);
        expect(fixed.length).toBeGreaterThan(0);
        for (const t of fixed) {
          expect(t.referer, t.url).toBe(`${SITE}/`);
          expect(new URL(t.url).search).toBe("");
        }
      } finally {
        await context.close();
      }
    });
});

describe("the venue page's map on the production build", () => {
  it("asks for tiles with the site's origin as referrer and nothing of the page's address, all answered locally", async () => {
    const { venues } = (await (await fetch(`${url}/api/venues?sport=badminton`)).json()) as { venues: { id: number; lat?: number | null }[] };
    const venue = venues.find((v) => v.lat != null) ?? venues[0];
    const { context, page, seen } = await recording();
    try {
      await page.goto(`${url}/venue/${venue.id}?sport=badminton&hour=18&duration=1`, { waitUntil: "load" });
      const map = page.getByTestId("pin-map");
      await map.scrollIntoViewIfNeeded();
      await page.locator('[data-testid="pin-map"][data-state="shown"]').waitFor({ timeout: 30_000 });
      const tiles = await tilesAsked(seen, 0);
      expect(tiles.length).toBeGreaterThan(0);
      const origin = new URL(url).origin;
      for (const t of tiles) {
        expect(t.url.startsWith(MAP.tiles.url.split("{")[0]), t.url).toBe(true);
        expect(new URL(t.url).search).toBe("");
        expect(t.referer, t.url).toBe(`${origin}/`);
      }
      expect(await page.getByTestId("map-unavailable").count()).toBe(0);
    } finally {
      await context.close();
    }
  });
});
