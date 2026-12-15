# ADR 0114: The map's tiles come from one configuration, each with an origin-only referrer, and no test asks the provider for one

- **Status:** current, decided 2026-12-15 (refinement round of 15 December 2026, workstream J, after the owner saw
  OpenStreetMap's tile usage-policy warning on the staging map of *List your venue*, which then worked again). The
  provider itself stays OpenStreetMap's public server until the owner's decision D-10 of the
  [product redesign audit](../../audits/product-redesign-2026-12-10.md) (map tiles before a wide launch). How the map
  behaves for venues and customers is [the map](../../product/marketplace.md#the-map).
- **Context:**
  - **Where the map is.** One component, `src/components/PinMap.tsx` (Leaflet 1.9, raster tiles from
    `tile.openstreetmap.org`): a venue's page, *List your venue*'s pin, a branch's and a venue's pin on the dashboard
    (`PinPicker`), and the owner's applications panel. It loads Leaflet and its tiles only once it comes within a
    screen of being seen (B98), and draws its credit as a link under the map (B97).
  - **What OpenStreetMap asks** ([tile usage policy](https://operations.osmfoundation.org/policies/tiles/), read on
    15 December 2026): browsers are expected to send a valid `Referer`, and a site must not set a restrictive
    `Referrer-Policy` that stops it being sent; attribution shown clearly; the server's caching honoured; no bulk
    downloading or prefetching, naming *headless bots that pan/zoom the map to force rendering*; access may be blocked
    without notice, and traffic it cannot identify is blocked.
  - **What the app sent.** Every response carries `Referrer-Policy: strict-origin-when-cross-origin`, so a page loaded
    fresh sends its origin to the tile server, never its path or query. The reverse proxy (`deploy/digitalocean/Caddyfile`)
    adds no referrer header and does not proxy tiles. But pages drawn for one person or whose address is a link's
    secret send no referrer: *My Booking*, a group plan, a split, a check-in QR page, *My plans* and *Make it happen* by
    the header (`PRIVATE_PAGE_SOURCES`), and sign-up, password reset and the three invitation pages by a
    `<meta name="referrer">` in their metadata. A document keeps the policy it was loaded with: an in-app navigation
    (Next.js changes the page without loading a new document, and the site's menu and footer link to *List your
    venue* from every page) does not undo a header, and removing a meta tag does not either. So a visitor who
    arrived on one of those pages and then opened *List your venue* or a venue's page asked for tiles with no
    `Referer` at all (B221). Shown in Chromium with Leaflet itself on made-up pages, every tile answered locally
    (`tests/e2e/map-tiles.e2e.ts`, run on 15 December 2026: no referrer after the sign-up page's meta tag and after
    My Booking's header; the origin only once the tile layer names its own policy).
  - **Automated traffic.** The acceptance scenarios (`tests/uat/`), the end-to-end tests (`tests/e2e/`) and the audit
    and screenshot scripts open venue pages, *List your venue* and the applications panel in fresh headless Chromium
    contexts, each with an empty cache, many times a run, on the AI VM; nothing stopped their tiles reaching
    OpenStreetMap (B222).
  - **Ruled out in the code:** a remount loop (the map is made once per mount; React's development double mount is
    abandoned by the `gone` flag before Leaflet resolves), re-creating it on render (its effect depends only on
    whether it is editable and near the screen), a `setView` storm (it moves only on an address looked up after a
    1.2-second pause or on *use my location*), and high-DPI doubling (`detectRetina` was off by default). The page
    of *List your venue* itself sends its origin when loaded fresh.
- **Decision:**
  - **One configuration** (`src/lib/map-config.ts`): the provider, its tile address (`{z}`, `{x}`, `{y}` only, over
    HTTPS, no query or key; `tileOrigins` refuses anything else), its zooms (0 to 19), its credit
    (*© OpenStreetMap contributors*, linked to the copyright page), the tile layer's options and the map's own
    settings (the street zoom, how near the screen it loads). The map component, the content security policy and the
    browser suites' local tiles read it; nothing else names the tile server.
  - **The content security policy is made from it:** `img-src` names each tile origin from `tileOrigins()` (besides
    `https:`, which stays for venue photos in a bucket), so a change of provider changes the policy in the same place.
    Raster tiles are images: no `connect-src` is needed. A vector provider later would add its `connect-src` (and a
    worker source) here.
  - **Each tile names its own referrer policy, `strict-origin`** (Leaflet's `referrerPolicy`, set on every tile
    image): the site's origin and nothing else, whatever the document's policy, and nothing over plain HTTP. On a
    public page loaded fresh this is what the site policy already sent cross-origin; after an in-app navigation from
    a page that sends none, it is what OpenStreetMap asks for. A booking code, a plan's or invitation's token, a
    customer's details and the page's query never reach the provider: the tile address holds only the tile's numbers
    and the referrer only the origin. `detectRetina` is set false explicitly.
  - **No page that sends no referrer carries the map** (`sendsNoReferrer` in `src/lib/security-headers.ts`, which
    also lists the pages whose metadata asks for none, `NO_REFERRER_META_PAGES`): there, no tile is fetched from
    another site at all. A test walks every such page's imports, `import()` included, and fails if one reaches the map.
  - **A quiet failure:** if the map's script cannot be had or cannot draw, or no tile loads, a line under the map
    says so (*The map couldn't load just now…*, in the page's language; on the venue form, that finding the address
    still places the pin); it goes once a tile loads, and one tile missing among those drawn says nothing. The
    address, the directions and the links to Google Maps, Apple Maps and Waze are the page's own and keep working.
    A warning tile the provider sends is an ordinary image and cannot be told apart (S60).
  - **No test, audit or screenshot asks the provider for a tile.** `scripts/lib/local-tiles.mjs` answers every
    request to the configured tile origins with a local grey tile and lets none through: `tests/e2e/browser.ts`'s
    `launch` wraps every context and page it opens, the acceptance harness answers on each actor's context, and
    `scripts/mobile-audit.mjs`, `scripts/for-venues-shots.mjs`, `scripts/measure-staff-targets.mjs` and
    `scripts/verify-integrations.mjs` wrap their browsers. A test fails if a file launches Chromium without it. The
    mobile audit's page weights therefore leave out third-party tiles, which a phone would fetch once the map is near.
- **The staging warning:** not reproduced and not diagnosed. Staging's tiles were not loaded for this decision, and no
  request log of the warning was at hand. The causes that fit *shown for a while, then working again*, most likely
  first: tiles asked for with no referrer after arriving on a page that sends none (B221, shown possible above; a
  reload or a fresh visit sends the origin again); OpenStreetMap throttling or briefly blocking the requests (by
  address, referrer or user agent), possibly helped by automated runs from the same machine or with staging's origin
  as referrer (B222); the warning tile kept by the browser's cache for as long as its own cache headers allow; a
  browser or extension set to send no referrer at all (S60). What to look at next time: whether the warning tile's
  request carried a `Referer`, the page visited before, and the response's status and cache headers.
- **Alternatives for decision D-10 (documented only; none is switched on, and no key or account is held).** Prices are
  indicative, from the providers' published plans as last known, and are to be confirmed before a decision:

  | Option | What it is | Indicative cost | For | Against |
  | ------ | ---------- | --------------- | --- | ------- |
  | OpenStreetMap's public server (now) | Raster tiles run by volunteers | Free | Nothing to run; Leaflet as it is | Light use only, no service commitment, blocked without notice; not for a wide launch (D-10) |
  | MapTiler Cloud | Commercial OSM-derived raster and vector tiles, Leaflet or MapLibre | Free plan for non-commercial use; paid plans from about USD 25 a month | Asia-Pacific delivery; raster keeps Leaflet; a contract | A key in the tile address (a key, not a visitor's data; `tileOrigins` would need to allow it as configuration), per-request billing |
  | Stadia Maps | Commercial OSM-derived raster and vector tiles | Free for non-commercial use; paid plans from about USD 20 a month | Key-less by domain on the web, so the tile address stays query-free | Billing by credits; the domain check relies on the referrer this ADR sends |
  | Thunderforest, Jawg, Mapbox | Commercial tiles (Mapbox's own data blended with OpenStreetMap's) | Free tiers of tens to hundreds of thousands of tiles or map loads a month, then per use | Mature | Keys, per-use bills, and for Mapbox its own terms and branding |
  | Protomaps PMTiles on the existing server | Vector tiles for Malaysia and Singapore cut from the OpenStreetMap planet (`pmtiles extract` with the two countries' bounds), one file served by Caddy with range requests, drawn by `protomaps-leaflet` (keeping Leaflet) or MapLibre GL | No provider bill; a few hundred MB of disk and the droplet's included transfer | No third party sees a visitor, so private pages could have a map; no rate limit but ours | A refresh job for the extract (monthly), fonts and sprites to host, a larger map script (MapLibre several hundred kB), `connect-src 'self'` and a worker source; our server carries the load |

  The cheapest change that keeps the code as it is would be a commercial raster provider named in
  `src/lib/map-config.ts`; the most private is the self-hosted extract. Either is the owner's choice (D-10), with the
  provider's terms read for attribution and caching.
- **Consequences:**
  - The tile requests of a public map carry the site's origin in every case, as the provider asks; a page's path,
    query and tokens never leave with them.
  - A map can be added to a page only if that page sends a referrer; a private page wanting one needs a provider that
    sees no visitor (the self-hosted option), decided first.
  - The browser suites and scripts no longer depend on, or load, a third-party tile server; their screenshots show grey
    tiles.
  - The credit is drawn immediately under the map's bottom-right edge, always visible, rather than over the map, so
    that it can be tapped (B97); the policy asks for it *on* the map, typically bottom-right. Kept, as it is neither
    hidden nor behind a toggle; recorded in S60.
- **Tests:** `tests/map-config.test.ts` (the configuration and its refusals, the content security policy from it, the
  referrer by kind of page and every page whose metadata asks for none, no private page reaching the map, the local
  tiles and that every browser launched uses them), `tests/components/pin-map.test.tsx` (the tile layer's options,
  the quiet line and when it shows), `tests/e2e/map-tiles.e2e.ts` (in Chromium: Leaflet's tiles after a page that
  sends no referrer, and the production build's venue page; the first part run on 15 December 2026 outside the
  end-to-end server, the second runs with the end-to-end suite), `tests/components/requests-on-load.test.tsx` (the
  map still loads only near the screen).
