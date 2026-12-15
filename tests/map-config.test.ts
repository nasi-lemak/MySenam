import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAP, OSM_TILES, tileLayerOptions, tileOrigins, tileUrl, type TileProvider } from "../src/lib/map-config";
import { contentSecurityPolicy, NO_REFERRER_META_PAGES, PRIVATE_PAGE_SOURCES, sendsNoReferrer } from "../src/lib/security-headers";
import { LOCAL_TILE, serveTilesLocally, TILE_REQUEST, withLocalTiles } from "../scripts/lib/local-tiles.mjs";

/** The map's one configuration (src/lib/map-config.ts, ADR 0114) and what is made from it. */

const ROOT = path.join(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const directive = (policy: string, name: string) => policy.split("; ").find((d) => d.startsWith(`${name} `))?.split(" ").slice(1) ?? [];

describe("the tile provider", () => {
  it("is OpenStreetMap's own server over HTTPS, as its usage policy gives the address, zoom 0 to 19, with its credit", () => {
    expect(MAP.tiles).toBe(OSM_TILES);
    expect(OSM_TILES.url).toBe("https://tile.openstreetmap.org/{z}/{x}/{y}.png");
    expect([OSM_TILES.minZoom, OSM_TILES.maxZoom]).toEqual([0, 19]);
    expect(OSM_TILES.attribution).toEqual({ text: "© OpenStreetMap contributors", href: "https://www.openstreetmap.org/copyright" });
  });

  it("makes the tile layer with an origin-only referrer, no high-DPI doubling and the provider's zooms", () => {
    expect(tileLayerOptions()).toEqual({ minZoom: 0, maxZoom: 19, referrerPolicy: "strict-origin", detectRetina: false, attribution: "" });
  });

  it("puts nothing in a tile's address but the tile's own numbers: no query, whatever page it is drawn on", () => {
    expect(tileUrl({ z: 17, x: 103_123, y: 65_000 })).toBe("https://tile.openstreetmap.org/17/103123/65000.png");
    const at = new URL(tileUrl({ z: 5, x: 25, y: 15 }));
    expect(at.search).toBe("");
    expect(at.hash).toBe("");
    // The template holds no other placeholder a page could fill (a token, a booking code, a search).
    expect(MAP.tiles.url.match(/\{[^}]*\}/g)).toEqual(["{z}", "{x}", "{y}"]);
  });

  it("refuses a provider whose address would carry anything else: a key, a query, plain HTTP, another placeholder", () => {
    const like = (url: string): TileProvider => ({ ...OSM_TILES, url });
    expect(() => tileOrigins(like("https://tiles.example.com/{z}/{x}/{y}.png?key=abc"))).toThrow(/query/);
    expect(() => tileOrigins(like("http://tiles.example.com/{z}/{x}/{y}.png"))).toThrow(/HTTPS/);
    expect(() => tileOrigins(like("https://{s}.tiles.example.com/{z}/{x}/{y}.png"))).toThrow(/\{s\}/);
    expect(() => tileOrigins(like("https://tiles.example.com/{z}/{x}/{y}.png#{page}"))).toThrow(/\{page\}/);
    expect(tileOrigins(like("https://tiles.example.com/osm/{z}/{x}/{y}.webp"))).toEqual(["https://tiles.example.com"]);
  });
});

describe("the content security policy, made from the same configuration", () => {
  it("names every tile origin among the image sources, in production and in development", () => {
    for (const dev of [false, true]) {
      const images = directive(contentSecurityPolicy("n0nce", dev), "img-src");
      for (const origin of tileOrigins()) expect(images).toContain(origin);
      expect(images).toContain("'self'");
    }
  });

  it("follows a change of provider: the policy is made from the configured origins, not a copy of them", () => {
    const source = read("src/lib/security-headers.ts");
    expect(source).toMatch(/img-src 'self' data: blob: \$\{tileOrigins\(\)\.join\(" "\)\}/);
    expect(source).not.toContain("tile.openstreetmap.org");
  });

  it("needs no connection source for the tiles: they are images (raster), not fetched by script", () => {
    expect(directive(contentSecurityPolicy("n0nce", false), "connect-src")).toEqual(["'self'"]);
  });
});

describe("the referrer by kind of page", () => {
  it("sends none from a page drawn for one person or whose address is a link's secret, and those show no third-party map", () => {
    for (const page of ["/my-booking", "/plan/abc123", "/split/tok", "/checkin/tok", "/my-plans", "/make-it-happen"]) expect(sendsNoReferrer(page), page).toBe(true);
    for (const page of ["/register", "/register/done", "/reset-password", "/player-invitation", "/partner-invitation", "/guest-invitation"]) expect(sendsNoReferrer(page), page).toBe(true);
    expect(PRIVATE_PAGE_SOURCES.every((s) => sendsNoReferrer(s.replace(/:[a-z]+/g, "x")))).toBe(true);
  });

  it("sends the origin from public pages and the dashboard, where the map is drawn", () => {
    for (const page of ["/", "/list-your-venue", "/venue/12", "/venue/12/rankings", "/admin", "/plans", "/plan", "/my-bookings", "/registered", "/search"])
      expect(sendsNoReferrer(page), page).toBe(false);
  });

  it("knows every page whose own metadata asks for no referrer", () => {
    const app = path.join(ROOT, "src", "app");
    const asking: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(file);
        else if (/^(page|layout)\.tsx?$/.test(entry.name) && /referrer:\s*"no-referrer"/.test(fs.readFileSync(file, "utf8")))
          asking.push(
            "/" +
              path
                .relative(app, dir)
                .split(path.sep)
                .filter((part) => part && !/^\(.*\)$/.test(part))
                .map((part) => (/^\[.*\]$/.test(part) ? "x" : part))
                .join("/")
          );
      }
    };
    walk(app);
    expect(asking.length).toBeGreaterThan(5);
    for (const page of asking) expect(sendsNoReferrer(page), `${page} asks for no referrer`).toBe(true);
    for (const page of NO_REFERRER_META_PAGES) expect(asking, page).toContain(page);
  });

  it("no such page carries the map, even loaded later, and its tiles carry the configured policy everywhere else", () => {
    const resolve = (from: string, spec: string): string | null => {
      const base = spec.startsWith("@/") ? path.join(ROOT, "src", spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
      if (!base) return null;
      for (const end of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) if (fs.existsSync(base + end) && fs.statSync(base + end).isFile()) return base + end;
      return null;
    };
    // Everything a file reaches, by static imports and `import()` alike (next/dynamic among them).
    const reached = (entries: string[]): Set<string> => {
      const seen = new Set<string>();
      const queue = [...entries];
      while (queue.length) {
        const file = queue.pop()!;
        if (seen.has(file) || !/\.tsx?$/.test(file)) continue;
        seen.add(file);
        for (const m of fs.readFileSync(file, "utf8").matchAll(/(?:from\s+|import\(\s*)["']([^"']+)["']/g)) {
          const next = resolve(file, m[1]);
          if (next) queue.push(next);
        }
      }
      return seen;
    };
    const app = path.join(ROOT, "src", "app");
    const map = path.join(ROOT, "src", "components", "PinMap.tsx");
    const privatePages = [...PRIVATE_PAGE_SOURCES, ...NO_REFERRER_META_PAGES].map((s) => s.replace(/^\//, "").replace(/:([a-z]+)/g, "[$1]"));
    for (const route of privatePages) {
      const dir = path.join(app, ...route.split("/"));
      expect(fs.existsSync(dir), route).toBe(true);
      const entries = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => /(^|\/)(page|layout)\.tsx?$/.test(f)).map((f) => path.join(dir, f));
      expect(entries.length, route).toBeGreaterThan(0);
      expect(reached([path.join(app, "layout.tsx"), ...entries]).has(map), `${route} reaches PinMap`).toBe(false);
    }
    // The check finds the map where it is.
    expect(reached([path.join(app, "venue", "[id]", "page.tsx")]).has(map)).toBe(true);
    expect(reached([path.join(app, "list-your-venue", "page.tsx")]).has(map)).toBe(true);
    expect(read("src/components/PinMap.tsx")).toMatch(/L\.tileLayer\(MAP\.tiles\.url, tileLayerOptions\(\)\)/);
  });
});

describe("browser suites and scripts answer the tiles themselves", () => {
  type Handler = (route: { request: () => { url: () => string; headers: () => Record<string, string> }; fulfill: (r: { status: number; contentType: string; body: Buffer }) => void; continue: () => void }) => unknown;

  it("answers every tile request with a local image, records its referrer, and lets none through", async () => {
    const routes: { pattern: RegExp; handler: Handler }[] = [];
    const seen: { url: string; referer: string | null }[] = [];
    await serveTilesLocally({ route: async (pattern: RegExp, handler: Handler) => void routes.push({ pattern, handler }) }, seen);
    expect(routes).toHaveLength(1);
    const { pattern, handler } = routes[0];
    expect(pattern).toBe(TILE_REQUEST);
    expect(pattern.test(tileUrl({ z: 3, x: 1, y: 2 }))).toBe(true);
    expect(pattern.test("https://www.openstreetmap.org/copyright")).toBe(false);
    expect(pattern.test("https://tile.openstreetmap.org.example.com/1/1/1.png")).toBe(false);
    let fulfilled: { status: number; contentType: string; body: Buffer } | null = null;
    let continued = false;
    await handler({
      request: () => ({ url: () => "https://tile.openstreetmap.org/3/1/2.png", headers: () => ({ referer: "http://127.0.0.1:3000/" }) }),
      fulfill: (r) => void (fulfilled = r),
      continue: () => void (continued = true),
    });
    expect(continued).toBe(false);
    expect(fulfilled).toMatchObject({ status: 200, contentType: "image/png", body: LOCAL_TILE });
    expect(LOCAL_TILE.subarray(1, 4).toString()).toBe("PNG");
    expect(seen).toEqual([{ url: "https://tile.openstreetmap.org/3/1/2.png", referer: "http://127.0.0.1:3000/" }]);
  });

  it("puts it on every context and page a wrapped browser opens", async () => {
    const routed: string[] = [];
    const context = (name: string) => ({ name, route: async () => void routed.push(name) });
    const browser = withLocalTiles({
      newContext: async () => context("context"),
      newPage: async () => ({ context: () => context("page's context") }),
    });
    await browser.newContext();
    await browser.newPage();
    expect(routed).toEqual(["context", "page's context"]);
  });

  it("every browser the suites and scripts launch is wrapped, and the acceptance harness answers on each actor's context", () => {
    const files = [
      ...fs.readdirSync(path.join(ROOT, "tests", "e2e")).map((f) => `tests/e2e/${f}`),
      ...fs.readdirSync(path.join(ROOT, "tests", "uat")).map((f) => `tests/uat/${f}`),
      ...fs.readdirSync(path.join(ROOT, "scripts")).map((f) => `scripts/${f}`),
    ].filter((f) => /\.(m?js|ts)$/.test(f));
    const launching = files.filter((f) => /chromium\.launch\(/.test(read(f)));
    expect(launching.sort()).toEqual(
      ["scripts/for-venues-shots.mjs", "scripts/measure-staff-targets.mjs", "scripts/mobile-audit.mjs", "scripts/verify-integrations.mjs", "tests/e2e/browser.ts", "tests/uat/harness.ts"].sort()
    );
    for (const f of launching.filter((f) => f !== "tests/uat/harness.ts")) expect(read(f), f).toMatch(/withLocalTiles\(await chromium\.launch\(/);
    const harness = read("tests/uat/harness.ts");
    expect(harness.match(/browser\.newContext\(/g)).toHaveLength(1);
    expect(harness).toMatch(/const context = await browser\.newContext\([\s\S]*?\}\);\s*await serveTilesLocally\(context\);/);
    // The end-to-end files open browsers only through tests/e2e/browser.ts's `launch`.
    for (const f of files.filter((f) => f.startsWith("tests/e2e/") && f.endsWith(".e2e.ts"))) expect(read(f), f).toMatch(/import \{ launch \} from "\.\/browser"/);
  });
});
