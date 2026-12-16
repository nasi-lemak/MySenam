# Reconciliation of the ChatGPT draft stack, 16 December 2026

**This branch is a preview: not reviewed, not release-checked.** `claude/preview-stack` puts the stacked ChatGPT
drafts #56 to #94 on top of the released code (with #55 and #93, which `claude/preview-drafts` already carried) so
that they can be looked at together. Nobody has reviewed the result, no release check
(`node scripts/verify.mjs release --pg docker`) has run on it, nothing was opened in a browser or deployed, and no
CI ran. The suite was run by hand on PGlite only; the results are under [checks](#checks-run). It is not to be
deployed to production, and none of the draft pull requests is merged or changed by it.

## What is included

The branch starts from `claude/preview-drafts`: the released code with draft #93 (rescheduling limits) and #55
(landing on discovery after sign-in). It merges the stack head, #94 (`chatgpt/existing-venue-reverse-address-20261216`),
which contains #56 to #93's predecessors in order. Each draft and the head it had when it was read (from
`GET /repos/nasi-lemak/mysenam/pulls?state=open`):

| PR | Head | Branch | Title |
| -- | ---- | ------ | ----- |
| #55 | `14af41e2142ced6f3db3388e02b5ef6bf5dbd665` | `chatgpt/customer-login-ux-20261215` | UX-001: Land customers on discovery after sign-in |
| #56 | `f98f934242d0d15af7a9764db102f8367e9ca659` | `chatgpt/account-focused-views-20261215` | UX-002–006: Focused responsive customer account views |
| #57 | `6a6b8bcc2f9fd465807b88f5421230aa368500e4` | `chatgpt/player-focused-navigation-20261215` | UX-007: Player-focused navigation and venue workspace entry |
| #58 | `60273eb3c2a20ba12ae44003c8f13919a7a754a6` | `chatgpt/player-journey-20261215` | UX-008: Connect signed-in player discovery, Play and booking journeys |
| #59 | `b55d6199ab71148f35fa70e512758083945d265c` | `chatgpt/player-upcoming-20261215` | UX-009: Shared upcoming activity and learning previews |
| #60 | `22dc30fd6f76b1fef7a773f54ccb5c43d04c22d8` | `chatgpt/player-discovery-guidance-20261215` | UX-010: Personalised learning suggestions and contextual search recovery |
| #61 | `f84f1f91f0290a0b2edfb585cb99e5548fc040fe` | `chatgpt/player-saved-discovery-20261215` | UX-011: Explicit saved discovery shortcut across player pages |
| #62 | `9b5e90d05d7f51dae92971428219d4f42e28096f` | `chatgpt/player-favourite-coaches-20261215` | UX-012: Private account-synced favourite instructors |
| #63 | `51a2705919d185acf3b9e18611c1d9059080b987` | `chatgpt/player-alternative-slots-20261215` | UX-013: Checked alternative court slots after empty search |
| #64 | `35fa766a6831435d1b11566f0cc2584a12aba1b9` | `chatgpt/player-visual-system-20261215` | UX-014: Shared player visual language across discovery and bookings |
| #65 | `9706f72cc61fd9c314bdf4dc7fc93117aa946980` | `chatgpt/player-venue-arrival-20261215` | UX-015: Contextual arrival guidance on My Booking |
| #66 | `e3faec9577215d99393077d965d44c734435bf50` | `chatgpt/detailed-venue-arrival-20261215` | UX-016: Venue-authored parking and entrance guidance |
| #67 | `8e8c0cbaac6b87005365dee27265f887ce9a4631` | `chatgpt/proactive-arrival-20261215` | UX-017: Proactive next-session arrival on Home and Play |
| #68 | `b3aa0cc2dddc47d77c3ab1ae69467ffa2847f1f5` | `chatgpt/post-session-20261215` | UX-018: Contextual post-session follow-up on Home and Play |
| #69 | `e74158d793e64bea5fe8be4d754abe974409a46d` | `chatgpt/sporting-continuity-20261215` | UX-019: Conflict-aware sporting routines on Home and Play |
| #70 | `1fe5086ceb900a5210af263cfeb23e7d387fb686` | `chatgpt/player-preferences-20261215` | UX-020: Account-scoped sporting preferences and personalisation control |
| #71 | `53abb7864e0d891bcf461ed057fc0d847fe982b7` | `chatgpt/newcomer-opportunities-20261215` | UX-021: Preference-based starter opportunities without booking history |
| #72 | `b5e8169ea7901182cc1ba074a3f67a9ce9e1486c` | `chatgpt/player-journey-consolidation-20261215` | UX-022: Consolidate player journey and reduce redundant discovery |
| #73 | `78cbeb3dec17c037470fe4e4b3b7fd58e105e5e7` | `chatgpt/shared-arrival-maps-20261215` | UX-023: Shared interactive arrival maps and manager pin placement |
| #74 | `cab0e188b61bcdf0cc954073315b4793f1ec34e4` | `chatgpt/canonical-arrival-destinations-20261215` | UX-024: Canonical multi-destination arrival guidance |
| #75 | `e8da11999c48ddd4b1000a9f745b0ad6032c6385` | `chatgpt/map-provider-foundation-20261215` | UX-025: Licensed location discovery and configurable map providers |
| #76 | `807d0e8a44fc5725eb1b30ed6a2b3c9c7e772113` | `chatgpt/coordinate-provenance-20261215` | UX-026: Persist venue and arrival coordinate submission provenance |
| #77 | `70b0a22ebf03134973e39b40b41703a25f1f91be` | `chatgpt/maplibre-renderer-20261215` | UX-027: Opt-in MapLibre vector renderer with Leaflet fallback |
| #78 | `be38decbc766eac78eb4aafa981443f26e4d11a3` | `chatgpt/google-venue-discovery-20261215` | UX-028: Google venue discovery for first-party onboarding |
| #79 | `4212e88b3c4c5445e5d5e127985d9df602a8d801` | `chatgpt/independent-quick-fill-20261215` | UX-029: Independent venue quick-fill and authenticated source attribution |
| #80 | `bde71d846fa941872361dec5725b2f304f54ba8b` | `chatgpt/google-only-venue-onboarding-20261215` | UX-030: Google-first onboarding without GPS or independent coordinates |
| #81 | `876bcbcc67278830fb0573264031c70a28579be9` | `chatgpt/shared-venue-location-linking-20261215` | UX-031: Shared Google-first branch onboarding and reviewed venue linking |
| #82 | `39d0be2d542de0035b5ad64a4d0e2b522ded2538` | `chatgpt/progressive-independent-location-20261215` | UX-032: Optional independent location enrichment for Google-only venues |
| #83 | `5a1c5cc65dbabe40a4cdf2f20e89acd311bb93e4` | `chatgpt/structured-venue-address-20261215` | UX-033: Optional structured venue addresses throughout onboarding and arrival |
| #86 | `9da9010a1b9f5b526173217ce6fc08e1ca9c5f32` | `chatgpt/google-listing-lifecycle-20261216` | UX-034: On-demand Google listing health and reviewed replacement |
| #87 | `e852898bfd62d310f8e84e03de8b7e36417dd939` | `chatgpt/google-listing-disconnect-20261216` | UX-035: Reviewed Google listing disconnection with independent arrival fallback |
| #88 | `7a327cb6047ff8315c49b8d51140f1cc1f310923` | `chatgpt/location-attribution-20261216` | UX-036: Shared independent location credit across core booking and onboarding surfaces |
| #89 | `afb0a69447b6563e3cb8c5f8e2bc828d37bb8090` | `chatgpt/discovery-share-attribution-20261216` | UX-037: Discovery cards and shared booking address attribution |
| #90 | `771ebb74bd70a61d63ac9cb8cdaf38b97d3b4ad4` | `chatgpt/independent-reverse-geocode-20261216` | UX-038: Optional independent reverse geocoding for venue and branch onboarding |
| #91 | `c182bd806dfef376c42db9d47d65fa63bf7b1e91` | `chatgpt/location-lookup-recovery-20261216` | UX-039: Latest location intent and accepted onboarding lookup recovery |
| #92 | `799f4575d2fcda220416575d5ba995213c2fdfca` | `chatgpt/manual-location-recovery-20261216` | UX-040: Provider-independent private onboarding and manual location recovery |
| #93 | `4ecfb82af70d2c58ce5699eef059e6c7c34bdb54` | `chatgpt/reschedule-policy-guardrails` | Draft: prevent unlimited customer booking postponements |
| #94 | `7a93629f21c1fb9575e08d2684fab7438fe45541` | `chatgpt/existing-venue-reverse-address-20261216` | UX-041: Reviewed reverse address suggestions for existing venues |

#84 and #85 were not open when the list was read and are not listed; the stack's branches carry whatever of theirs
their successors kept. The stack branched from `1fbc785`; the released code has moved on since (migrations 0461 to
0521 are on the released side).

## Design choices

Where the released code and the drafts did the same thing differently, the released design was kept and the
drafts' added value carried onto it. Where a user would see a difference, the released behaviour stands and the
drafts' alternative is recorded here.

| Area | Kept | The drafts' alternative, not kept |
| ---- | ---- | --------------------------------- |
| Arrival record | The released `venues.arrival` (migration 0415, `src/lib/venue-arrival.ts`): a note and up to six named car parks, entrances and drop-off points, edited in the released `VenueArrivalEditor` | A second record, `venues.arrival_details` (draft migration 0500), with its own parser (`src/lib/arrival-details.ts`), editor (`ArrivalDetailsEditor`) and display (`VenueArrivalDetails`). The drafts' own document said it had to be reconciled with the released `arrival` before merging. Its extra free-text fields (parking charges, parking instructions, floor, landmarks, accessibility) and its single parking and entrance pins are not carried; a venue writes them in the note or a point's note |
| Map picker and pin provenance | Carried onto the released editor: *Choose on map* and *Remove pin* for each point, and each pinned point records `coordinateOrigin` (`venue-submitted`, with the editor's reported method, map or manual). The server keeps the origin of a pin it already had and marks a pin saved before provenance existed `unknown` (`arrivalWithProvenance`) | — |
| My Booking | The released *Getting here* for a confirmed booking, with the drafts' reported amenities, the note that parking is not known, the geocoder credit and a link to the entry section; **no map** | The drafts' arrival map on My Booking. My Booking sends no referrer (ADR 0114, `PRIVATE_PAGE_SOURCES`), so no tile request may start from it. The drafts' time window for showing arrival (`showArrival`) is not used there: the released rule, a confirmed booking, stands |
| Payment return page | The released condition (a confirmed booking at a known venue) and *Getting here*, with the drafts' credit and the tap-to-open arrival map | The drafts' `VenueArrivalDetails` block |
| Venue page | The released pin map and *Getting here*; the map also numbers the arrival points, and a venue known only by its Google listing shows the listing's embed where an embed key is configured | The drafts' arrival map opened by default with its own list |
| Next-session card (Home, Play) | The drafts' card, reading the released arrival record; its parking and entrance details and their map load only when the fold is opened | — |
| Map tiles | The released `src/lib/map-config.ts` and its origin-only referrer (ADR 0114); the content security policy built from it | The drafts' configurable raster tiles (`src/lib/map-tiles.ts`, `NEXT_PUBLIC_MYSENAM_RASTER_TILES` and its credit variables) and their `LeafletPinMap`. The released `PinMap` keeps the Leaflet code; the drafts' numbered destinations were added to it |
| MapLibre | The drafts' renderer, off unless `NEXT_PUBLIC_MYSENAM_MAP_RENDERER=maplibre` is set at build; `PinMap` switches to it and falls back to Leaflet. Its tile requests send the origin only (`strict-origin`), as the raster tiles do; the lockfile now carries `maplibre-gl` 5.24.2 | The drafts' `no-referrer` for the vector tiles |
| Directions links | The released `arrivalDirections` (Google Maps, Apple Maps' `daddr`, Waze); the drafts' single Google button (`directionsUrl`, listing first, then pin, then address) moved to `src/lib/directions-url.ts` | The drafts' `arrivalNavigation` with Apple Maps' `destination` |
| Search page | The released rule that a search runs only while the results are read (`takingRead`), with the drafts' cancelling of an outdated answer | — |
| Account hub | The released one page with every part on it, under the released names (*Coming up*, *Money*, *Family*, *Settings & data*), with the drafts' *Saved venues* part, their menu (a column on a wide screen) marking the part a link names, their first-use discovery actions, and the released *My plans* and *Make it happen* links and competitions on Play. A signed-out visitor is sent to the released `/login` | The drafts' focused views, one part shown at a time, under the names *Activities*, *Payments & passes*, *Family & guests*, *Settings*, and their `/login?next=…` |
| My Booking | The released order: the panel to the account first (DSC-12), then the entry pass, *Your usual* always, then the bookings | The drafts' links to the account at the bottom and *Your usual* only in the marketplace journey |
| Classes page | The released invitation to list classes, for every visitor | The drafts' invitation shown only to a confirmed guest |
| Search with nothing found | The released plain link to `/games` | The drafts' link carrying the sport, date and place searched |
| Pin provenance in the read model | Kept in the `venues.arrival` column and read only by the dashboard's save (`venueArrivalWithOrigins`); `Venue.arrival`, which pages and the API serve, carries no `coordinateOrigin` | The drafts' `coordinateOrigin` on every reader's arrival |
| The venue's location tools (Google listing, independent lookup, address from the pin, structured address) | A manager's, reading included (`MANAGER_ONLY` in `src/lib/roles.ts`, as the routes already refused front desk); the dashboard does not show them to front desk | The drafts showed them to front desk read-only, which asked routes that refuse it |
| Sporting preferences route | A stranger is answered 401, as every `/api/my/` route is; outside the marketplace or on a storefront 403 | The drafts' 403 for both |
| Cards on Home, Play and Search | Read the current path from the window (`pagePath()` in `src/components/signed-in.ts`) | The drafts' `usePathname()`, which the released tests' router mocks do not offer |

Paid and external services stay off by default: Google Places only with `MYSENAM_GOOGLE_PLACES_API_KEY`, the
Google embed only with `NEXT_PUBLIC_MYSENAM_GOOGLE_EMBED_KEY`, Geoapify only with `MYSENAM_GEOAPIFY_API_KEY` (and
its persistence opt-in), MapLibre only with `NEXT_PUBLIC_MYSENAM_MAP_RENDERER=maplibre`; the geocoder refuses an
unset service and the public Nominatim host. Directions and map links send no referrer and carry no booking token,
private parameter or customer data. The suite sets `MYSENAM_GEOCODER=off` and stubs every provider it calls.

## Migrations

The drafts' migrations were renumbered after the released ones, in their original order, as new files; no applied
migration was edited. Each `add column` was made `if not exists`.

| Draft file | Now |
| ---------- | --- |
| `0499_favourite_coaches.sql` | `0522_favourite_coaches.sql` |
| `0500_venue_arrival_details.sql` | Dropped: it duplicated the released `venues.arrival` (0415) |
| `0501_player_preferences.sql` | `0523_player_preferences.sql` |
| `0502_venue_pin_provenance.sql` | `0524_venue_pin_provenance.sql` |
| `0503_google_place_references.sql` | `0525_google_place_references.sql` |
| `0504_independent_location_provenance.sql` | `0526_independent_location_provenance.sql` |
| `0505_pending_google_listing.sql` | `0527_pending_google_listing.sql` |
| `0506_venue_address_details.sql` | `0528_venue_address_details.sql` |
| `0520_google_listing_disconnect.sql` | `0529_google_listing_disconnect.sql` (0520 is #93's) |

No code or test named the old file names; [map provider migration](../architecture/map-provider-migration.md)
was changed to the new numbers.

## Phrases

The phrase files were taken from the released side (ADR 0116's parts) and the drafts' phrases carried onto them by a
script that parsed `src/lib/i18n*.ts` at `1fbc785` and at the stack head: 126 keys added in each of English, Malay,
Chinese and Tamil, none changed or removed.

- **Already released, same value:** `arrival.parking`, `entrance`, `dropoff`, `note`, `kind`, `name`, `pointNote`,
  `remove`, `add`.
- **Conflicting, the released value kept:** `arrival.invalid` (released "Give each destination a name and valid
  coordinates or instructions.", drafts "Enter valid latitude and longitude together, or leave both empty."),
  `arrival.saved` ("Arrival details saved." against "Arrival guidance saved."), `arrival.title` ("Getting here"
  against "Plan your arrival").
- **Not carried, their feature not kept:** the drafts' arrival-details editor's `arrival.invalidDestination`,
  `venueGuidance`, `parkingName`, `parkingCharges`, `parkingInstructions`, `entranceName`, `floor`, `landmarks`,
  `accessibility`, `parkingDirections`, `entranceDirections`, `editorHint`, `latitude`, `longitude`.
- **Placed by who says them:** `common` (said in several areas) 51, among them the next-session, follow-up, starter
  and saved-discovery cards and `arrival.pickMap`, `pickHint`, `clearPin`; `classes` 11 (favourite instructors,
  learning suggestions); `venue` 15 (alternative slots); `account` 20 (sporting preferences, the hub's workspace
  links); `games` 1 (`routine.reason`); `server` 2 (`journey.homeTitle`, `journey.playEmpty`). Each block is marked
  with a comment naming this record.
- **Released phrases moved to `common`,** because the drafts' modules in other areas now say them:
  `home.mode.venue`, `home.mode.class`, `home.mode.game` (from `home`), `agenda.you`, `youAnd`, `when`, `gameHost`,
  `gamePlayer`, `hostingGame`, `match`, `challenge`, `fixture`, `clash` (from `account`; `lib/agenda-words.ts` is
  used on Home), `hub.settings` (from `account`), `acct.upcoming` (from `booking`), `nav.tournaments` (from
  `competitions`), `prefs.save` (from `games`), `home.allAreas` (from `classes`). Values unchanged.
- Part imports added: `FavouriteCoaches` and `LearningSuggestions` (classes), `AlternativeCourtSlots` (venue),
  `PlayerPreferences` (account), `VenueArrivalEditor` (dashboard).
- **Placed after the checks:** the released `hub.comingUp` moved to `common` (the next-session links say it);
  `hub.activities`, `hub.paymentsPasses` and `hub.familyGuests` dropped with the drafts' part names; the drafts'
  five phrases that wrote the site's name (`hub.venueOwnerHint`, `starter.reason`, `sportPrefs.routineReason`,
  `routine.reason`, `location.healthNote`) now say `{site}`, as `tests/site.test.ts` asks; the location editors'
  headings and results (`location.healthNote`, `enrichTitle`, `reverseTitle`, `reverseHint`, `listingSaved`,
  `reverseSaved`) added to `dashboard`, and `journey.coachSaved`, `journey.coachRemoved` to `classes`, in all four
  languages. The Tamil of the drafts' phrases has not been read by a native speaker.

## Tests adapted

Tests the drafts added were changed only where they asserted behaviour this reconciliation deliberately did not
keep. Released tests were changed only to list what the drafts added (a route's class, an allowed colour, a
read-only form) or to offer what a released helper calls; no released assertion was removed or weakened.

| Test | Change |
| ---- | ------ |
| `tests/arrival-details.test.ts` | Rewritten onto the released record: `arrivalVenue` and its pin directions, `storedVenueArrival` on invalid JSON, the note and points read, a partial pin and a seventh point refused, and the drafts' four provenance cases through `arrivalWithProvenance`. The drafts' cases for their free-text fields, their single parking and entrance pins and their refusal of duplicate destinations are gone with that model (the released reader does not refuse duplicates) |
| `tests/arrival-map.test.ts` | Input in the released shape (`arrival: { note, points }`); navigation through the released `arrivalDirections`, so Apple Maps is asserted with `daddr`, not `destination`; a point keeps its name in the destinations |
| `tests/location-discovery.test.ts` | The cases for the drafts' configurable raster tiles removed with that module |
| `tests/components/site-nav.test.tsx` | Its mock of `@/components/signed-in` also offers `forgetSignedInUser`, which the released `tests/setup-dom.ts` calls after every test; no assertion changed |
| `tests/arrival-details.test.ts` (again) | Provenance is read with `storedVenueArrival(…, { withOrigins: true })`, and a new assertion holds that the plain read carries none |
| `tests/location-enrichment.test.ts` | Its venue is given a court, since a venue without courts is not listed (released `venueFilter`) |
| `tests/components/account-hub.test.tsx` | The drafts' changes to released labels and the sign-in redirect undone (back to *Coming up*, *Money*, *Family*, *Settings & data*, `/login`); the drafts' test of a new customer's first screen rewritten for one page (every part present, the menu marking the part a link names) and its venue-entry test checks one entry inside *Settings & data* |
| `tests/geo.test.ts` | The drafts replaced the released case that public Nominatim is asked at most once a second with one that it is never asked, which the brief requires (paid and external services off by default); kept, and `docs/product/marketplace.md` now says so |
| `tests/staff-i18n.test.ts` | "Google Maps" added to what reads the same in every language (Google's attribution) |
| `tests/announced-results-customer.test.ts` | Three read-only searches the drafts added (`VenueDiscovery`, `GoogleListingPreview`, `ReverseVenueAddress`) listed with their reasons |
| `tests/brand-tokens.test.ts` | Google's grey for its "Google Maps" attribution allowed in `VenueDiscovery` |
| `tests/admin-route-classes.test.ts` | The drafts' seven location-tool handlers classified `manager` |

## Checks run

Run by hand in this worktree on 16 December 2026, on the code of `f76f2e8` (later commits change documents only).
None of it is CI, and none of it is a release check.

| Check | Result |
| ----- | ------ |
| `npx tsc --noEmit` | Clean |
| `npx eslint . --max-warnings 0` | Clean |
| `npx vitest run` on PGlite (four shards, `--shard=i/4`) | 934 files passed, 1 failed, 3 skipped; 10,169 tests passed, 1 failed, 18 skipped. The failure was the page-weight budget of `/`, fixed afterwards: the file passes, 18 of 18 (below) |
| `npm run docs:check` | 232 of 232 passed |
| `npm run build` | Succeeded (MapLibre off, no Google or Geoapify key set) |

Not run: the release check, the suite against Postgres, the acceptance scenarios, anything in a browser, and
any call to Google, Geoapify or a tile server (no test calls one; the suite stubs every provider).

## Open problems

- **`/` was over its script budget**, fixed: `tests/page-weight.test.ts` measured 380 kB of the application's own
  source against a budget of 365 kB (the released code carried about 331), from the drafts' cards on Home and the
  phrases they say, now in `common`. The four cards only a signed-in customer is shown (next session, what is still
  coming up, the session just played, saved discovery) are now loaded when one is on the page (`next/dynamic` in
  `src/app/page.tsx`, still rendered on the server): 350 kB, the budget not raised. `/play` is at 389.9 kB of its 390,
  and passes narrowly; `/my-booking` 594 of 615, `/classes` 574 of 585, `/venue/[id]` 914 of 980 (B255 in
  [known limitations](../roadmap/known-limitations.md#fixed-since-the-audit)).
- **Unauthenticated paid lookups**: `/api/venue-discovery`, `/api/venue-quick-fill` and `/api/venue-reverse-fill`
  answer anybody (rate limited per visitor) and, once `MYSENAM_GOOGLE_PLACES_API_KEY` or `MYSENAM_GEOAPIFY_API_KEY`
  is set, each answer can cost a call to Google or Geoapify. Whether a signed-up applicant should be required, or a
  daily cap set, is undecided (S66).
- **Copy outside the dictionaries**: the drafts' dashboard location editors still carry their own English, Malay,
  Chinese and Tamil text objects beside the staff dictionaries; only what the staff guard flagged was moved.
- **Not checked by a person**: no page of the merge was opened in a browser, on a phone or with a screen reader;
  the Tamil of the drafts' phrases is not reviewed by a native speaker; MapLibre has never been drawn (its row is
  `IMPLEMENTED_UNTESTED`); Google and Geoapify stay `INTEGRATION_VERIFICATION_REQUIRED`.
- **Not reviewed**: the drafts were reconciled, not reviewed; the choices above are the released behaviour by
  rule, and each alternative recorded here is for the product owner to decide on.
