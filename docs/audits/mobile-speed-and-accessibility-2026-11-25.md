# Mobile speed and accessibility, 25 November 2026

How the pages people use most load and work on a mid-range phone over
Malaysian mobile data, and how they meet WCAG 2.1 AA: measured, the defects
that mattered fixed, measured again. **A lab measurement on the development
VM** (a shared 4-CPU machine, Chromium throttled through the DevTools
protocol), not a real phone and not a real network: real devices and real
4G will differ, the relative change is the reliable part. Baseline: commit
`29750eb`; the fixes are on branch `claude/mobile-audit`.

## Method

- **Pages**: the home page; the booking page of the starter venue with the most
  courts (*SmashPoint Sports Centre*, nine courts, its six badminton courts
  shown, tomorrow, filled with the demo fortnight), then a free slot tapped,
  the name and phone given and *Book* pressed (the step where a customer pays
  online or is told to pay at the counter; the demo venue takes no online
  payment, so no gateway was involved); *My Booking* opened from the
  booking's own link, and signed in; the staff dashboard's day list for today,
  signed in as the venue's **front desk** (not the platform owner, whose view
  adds the platform's panels), on a tablet.
- **Data**: synthetic only. `scripts/mobile-audit.mjs` starts the production
  build on an in-memory database with the starter venues, as the end-to-end
  tests do, fills the demo fortnight through `POST /api/admin/demo`, books one
  court as a guest, signs a customer up (the link read from the server's
  output) and makes a front-desk account.
- **Device and network profile**: a 390 × 844 phone at 2× (the tablet 820 ×
  1180), touch; CPU slowed **4×** (`Emulation.setCPUThrottlingRate`); network
  by DevTools' request-level throttling (`Network.emulateNetworkConditions`):
  **400 ms added to each request, 1.6 Mbit/s down, 750 kbit/s up**, cache
  disabled (a first visit). Request-level latency is coarser than a real
  radio link: it adds the round trip per request, not per packet.
- **Measured per page**, median of three cold loads after one warming load:
  JavaScript transferred (compressed, as sent) and decoded (what the phone
  parses); first contentful paint and largest contentful paint from the
  browser's own entries; long tasks and total blocking time from first paint
  to *ready*; *ready*: the moment the page's first action has React's handler
  attached, so a tap would work (the grid's first free slot on the venue
  page; the first button elsewhere, once the booking or the day list is
  shown), a stand-in for time to interactive; every request, the API calls
  with their start and end, the longest chain of calls that waited on each
  other, and route prefetches made unasked.
- **Accessibility**: axe-core 4.14 injected into each page and into the open
  booking form and its confirmation, WCAG 2.0 and 2.1, A and AA rules. By
  script as well: every control on the phone smaller than 44 × 44 pixels (and
  than 24 × 24, WCAG 2.2's minimum; a link inside a sentence is exempt);
  booking a slot with the keyboard alone at laptop width, counting presses
  and checking each focused control shows its focus; the page's `lang` in
  each of the four languages. The colour tokens' contrast has its own test
  (`tests/brand-tokens.test.ts`).

Run again with `node scripts/mobile-audit.mjs` after `npm run build`
([testing](../development/testing.md#mobile-speed-and-accessibility)).

## Speed, before and after

English, median of three. *JS* is the JavaScript sent, compressed, then
decoded. *Ready* is when the first action answers a tap. Times from the start
of the navigation.

| Page | JS sent (kB) | JS decoded (kB) | First paint = LCP | Ready | Blocking time | Requests (API, longest chain, prefetches) |
| ---- | -----------: | --------------: | ----------------: | ----: | ------------: | ----------------------------------------- |
| Home | 673 → **378** | 2,776 → 1,290 | 1.3 s → 1.3 s | 4.8 s → **3.3 s** | 189 → 145 ms | 20 (2, 1, 4) → 19 (1, 1, 4) |
| Venue booking page | 1,393 → **474** | 5,037 → 1,607 | 1.3 s → 1.3 s | 9.1 s → **4.3 s** | 327 → 277 ms | 34 (4, 1, 3) → 32 (3, 1, 3) |
| My Booking from its link | 712 → **417** | 2,896 → 1,410 | 1.2 s → 1.2 s | 5.6 s → **4.1 s** | 195 → 165 ms | 35 (5, 2, 9) → 29 (4, 2, 4) |
| My Booking, signed in | 712 → **417** | 2,896 → 1,410 | 1.2 s → 1.2 s | 5.6 s → **4.0 s** | 292 → 170 ms | 35 (5, 2, 9) → 28 (4, 2, 3) |
| Staff day list (tablet, front desk) | 1,638 → 1,344 | 6,237 → 4,752 | 1.2 s → 1.2 s | 11.9 s → 10.3 s | 784 → 741 ms | 49 (14, 3, 6) → 44 (13, 3, 1) |

The booking itself, on the venue page: the form opened 293 → 319 ms after the
tap and the confirmation came 1.27 → 1.37 s after *Book* (one round trip to
book and one to read the grid again: unchanged, within the noise); the
requests from the tap to the confirmation went from 9 to 8.

In Chinese and Tamil (one load each, after): the home page sends 511 kB
(Chinese) and 542 kB (Tamil), the venue page 607 and 637 kB, ready in 4.4 to
5.6 s. Before, every language was sent the same 673 kB and 1,393 kB, all four
dictionaries in each.

Largest contentful paint equals first paint on every page in English: the
largest thing drawn is server-rendered text. The blocking-time figures vary by
about ±100 ms between runs on this shared machine; the JavaScript sizes and
request counts do not vary.

### What the speed measurement found

1. **Every page carried all four customer dictionaries**: one shared chunk of
   544 kB compressed (2.4 MB decoded), English, Malay, Chinese and Tamil,
   whatever language the page was in. **Fixed**: in the browser bundle the
   Chinese and Tamil dictionaries are fetched by the page that needs one
   (`src/lib/i18n-deferred.ts`, pointed at by `next.config.ts` through
   `src/lib/dictionary-split.ts`); the server and the tests import them as
   before. The page in Chinese or Tamil hydrates once its dictionary is here,
   with the server's HTML on the screen meanwhile. English and Malay stay
   together in a 249 kB chunk (B96).
2. **The venue booking page carried the staff dashboard's dictionaries**: 623
   kB compressed, in every language, because the booking form imported the
   counter's picker of who takes part, which only staff at the counter use.
   **Fixed**: loaded when the counter uses it (`src/components/BookingBoard.tsx`).
3. **A Suspense boundary at the root delayed first paint by about 300 ms**:
   found while fixing item 1, when a first version waited for the dictionary
   inside one; the server then sent every page's content after its frame, put
   in place by a script. The fix waits without a boundary of its own; first
   paint is as before.
4. **Unneeded requests on load**: who is signed in was asked twice on every
   page (the header's chip and the phone's); **fixed**, one question shared.
   The footer's six links were prefetched on any page short enough to show
   the footer at once (My Booking: nine prefetches); **fixed**,
   `prefetch={false}` on the footer. The booking form asked a guest's passes
   (refused, 401) and asked a signed-in customer's credit and passes one after
   the other; **fixed**, not asked for a guest, asked together for an
   account. The dashboard asked who is signed in a second time for the
   screens wanting the role; **fixed**, the first answer kept.
5. **Left as they are**: the dashboard's 282 kB page chunk holds every tab,
   and it still loads the staff dictionaries in all three staff languages (623
   kB), so it is ready only after about 10 s on this profile (B95). Requests
   (B98): the dashboard asks the approvals waiting at the venue twice on
   opening; the venue page loads its map (Leaflet, 42 kB, and four
   OpenStreetMap tiles, about 60 kB) on arrival though the map is far below
   the grid; *My Booking* is drawn in the browser, so the booking shows only
   after the JavaScript and its request (about 4 s here); `/favicon.ico` is
   asked for and missing on a first visit; My Booking from a link asks the
   account's bookings and is refused (401) when nobody is signed in; the
   venue page reads its booking terms again after a booking.

**Images**: the demo venues have no photos, so the venue's pictures and the
home page's covers were not measured with pictures in them; the only images
on these pages were the map's tiles, which Leaflet places at a fixed size (no
layout shift).

## Accessibility

### axe-core, WCAG 2.1 A and AA

| Rule (impact) | Where | Nodes before | After | What was done |
| ------------- | ----- | -----------: | ----: | ------------- |
| `label-content-name-mismatch` (serious) | Venue page, booking form, confirmation: the date strip | 15 each | 0 | Each day was named only by its full date (*Thursday, 26 November*) while it shows *Thu 26*: speech control could not say what it sees (WCAG 2.5.3). It is named by what it shows; the full date is its description (`src/components/DateStrip.tsx`) |
| `color-contrast` (serious) | Venue page: the *Any court* row's hint | 1 | 0 | `text-slate-500` on the pale blue was 4.46:1; now `text-slate-600` |
| `aria-allowed-attr` (critical) | Home: the facility filters | 7 | 0 | Links carried `aria-pressed`, which a link may not have; they say `aria-current` when chosen (`src/app/page.tsx`) |
| `color-contrast` (serious) | Staff day list: grey chips (*no-show*, *free*) | 5 (18 in an earlier run with more of the list on screen) | 0 | `text-slate-500` on `bg-slate-100` is 4.34:1; every such pair, eleven in five files, is `text-slate-600` |
| `scrollable-region-focusable` (serious) | The platform owner's error list (not the desk's) | 1, owner only | not re-checked | Left; seen only in a first run signed in as the owner |

My Booking had no violations before or after. axe also leaves some contrast
*incomplete* (text over a gradient or a picture, which it cannot judge: 1 to
12 elements a page); those were not judged by eye.

### By hand and by script

- **Keyboard only, booking a slot** (laptop width): 14 presses of Tab to the
  first free slot, then Enter. **Before**, the focus stayed in the grid: 105
  more presses through every other slot to reach the form, then 11 to *Book*;
  eight of the form's fields showed no focus at all (`focus:outline-none` with
  only a border colour change). **After**, a slot chosen from the keyboard
  moves the focus into the form (a tap or a click does not), 12 presses to
  *Book*; every field shows a ring in the focus colour, from one rule outside
  Tailwind's layers (`src/app/globals.css`). The confirmation takes the focus
  (it did before).
- **What a screen reader hears on the grid**: each free cell was named by its
  price alone (*12*). It is now named by its row, its time and what it shows
  (*Badminton Court 1, 8:00 AM: 12*), in all four languages; the price with
  its currency stays its description. A taken cell offering the waiting list
  is still named *+*, and a taken one *—* (B99).
- **Tap targets on the phone** (controls under 44 px, of all on the page):
  venue page 118 of 146 → 9; with the form open 130 of 158 → 19; home 36 of
  53 → 21; My Booking 9 of 28 → 8. The grid's cells (36 px tall), the
  activity tabs and the home page's search choices (32 px), *Book* (40 px),
  the form's × (28 × 20), *Show check-in code* (16 px) and *Ask about private
  hire* (20 px) are 44 px tall on a phone and as they were on a wider screen.
  What is left under 44 px (B97): the header's links and *Menu* (36 px), the
  home page's area and facility chips (30 px), the form's fields (34 px), the
  map's zoom buttons (30 px) and its credits (15 px), *Sign in to use your
  credit or passes* (15 px); on the dashboard's tablet view 90 of 147
  controls, 21 under 24 px (checkboxes of 13 px, the 📝 note and *+ Extras*
  buttons of 16 px).
- **Labels on inputs**: every field on these pages has a name (axe's `label`
  rule passes; the staff screens' fields are held by `tests/form-labels.test.ts`).
- **Contrast**: the brand tokens' pairs pass (`tests/brand-tokens.test.ts`);
  the two failures axe found were Tailwind greys written directly, now held by
  `tests/accessibility-rules.test.ts`.
- **Language attribute**: `en`, `ms`, `zh-Hans` and `ta` for the four
  languages, as it should be.

## How the fixes are tested

| Fix | Test |
| --- | ---- |
| Chinese and Tamil dictionaries deferred in the browser; the provider waits; an enquiry's reply subject waits for its language | `tests/page-weight.test.ts`, `tests/components/deferred-language.test.tsx` |
| The booking page reaches no staff dictionary by its static imports | `tests/page-weight.test.ts` |
| The footer prefetches nothing | `tests/page-weight.test.ts` |
| One sign-in check for both chips; the dashboard's answer reused for the role; no passes for a guest, credit and passes together | `tests/components/requests-on-load.test.tsx` |
| Grid cells named; focus into the form from the keyboard only; 44 px targets | `tests/components/booking-grid-access.test.tsx` |
| Date strip named by what it shows | `tests/components/date-strip.test.tsx` |
| Grey chips' contrast, no `aria-pressed` on links, the focus ring | `tests/accessibility-rules.test.ts` |

The built pages themselves (sizes, requests, axe, keyboard) are checked only
by `scripts/mobile-audit.mjs`, run by hand: it is not part of `npm test` and
was run on this VM only.

## What remains

Recorded in [known limitations](../roadmap/known-limitations.md#booking-and-availability-b):
B95 (the staff dashboard's weight on a tablet), B96 (English and Malay sent
together), B97 (the targets under 44 px left), B98 (the requests on load left,
the map among them), B99 (the grid's waiting-list and taken cells named by
their symbol). Never measured on a real phone or a real network: recorded in
[known limitations](../roadmap/known-limitations.md#gaps-in-verification-and-documentation).
