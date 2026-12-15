# Post-integration refinement, December 2026

The owner's brief of 15 December 2026, *Post-Integration Refinement, Owner
Decisions and Exceptional Product Experience*, given after the
[integration of the draft pull requests](pr-integration-2026-12-15.md). This
file is the round's tracker: another session resumes from it.

## Where it stands

| | |
| --- | --- |
| Baseline | Release `3cafbeb` (verified `52e3308` plus its record), kept as the branch `claude/baseline-3cafbeb`; its build is published and deployed to staging by the owner |
| Branch | `claude/refinement-dec2026`, from `a58eaa8` (the baseline plus the integration tracker's update) |
| State | Staging walked with the persona accounts (below); every workstream (A to N) merged, the adversarial security review merged and its findings fixed or recorded, every open limitation classified, the rendered review done; the release check of `ae39fda` passed and its build is published |
| Next action | Merge `claude/refinement-dec2026` into the default branch, as the owner approved; draft pull requests #55 to #82 are reconciled in a separate round with their own review and release check |

The verification words are those of the [integration tracker](pr-integration-2026-12-15.md#what-each-verification-word-means-here):
implemented, reviewed, tests passed, browser verified, staging verified,
provider verified, hardware commissioned, approved, production ready.

## Owner decisions

The owner's direction of 15 December 2026 replaces the defaults the
integration took meanwhile. *As built* means the integration already does it,
and only its documents change to say it is decided.

| # | Direction | Work | Status |
| --- | --- | --- | --- |
| D1 | Explicit friend consent, with the existing safeguarding | As built (B175) | Decided; documents updated |
| D2 | Refuse conflicted same-account challenges and forfeits | As built (B156) | Decided; documents updated |
| D3 | Newly opened hours stay closed during an existing outage | As built (B160) | Decided; documents updated |
| D4 | Staff phone numbers out of request addresses | As built (B153) | Decided; documents updated |
| D5 | Direct pairing through the unified open-game architecture | Workstream F; ADR 0016 amended | Built and release-checked (`ae39fda`); R10, R16 and R19 open |
| D6 | Unused court-hours; better demand privacy, thresholds and redemption | Workstream H | Built and release-checked (`ae39fda`); R14 and R18 open |
| D7 | Conservative offline default; optional commissioned on-only lighting schedule | Workstream B | Built and release-checked (`ae39fda`); R1 to R3 open; no hardware checked |
| D8 | Payment-share publishing with disclosure of what link holders see | Workstream G | Built and release-checked (`ae39fda`) |
| D9 | Plans last to the day after their last date, with retention rules | Workstream G | Built and release-checked (`ae39fda`) |
| D10 | Staff-assisted reversal of a failed physical admission | Workstream A | Built and release-checked (`ae39fda`); R13 open |
| D11 | Commercial suspension apart from security revocation | Workstream A | Built and release-checked (`ae39fda`) |
| D12 | Least-privilege, gateway-specific credentials | Workstream A (server) and B (gateway) | Built and release-checked (`ae39fda`); B236 open |
| D13 | Seven days' notice for changed renewal benefits, legal check open | Workstream K | Built and release-checked (`ae39fda`); the legal question is in the review packet (L17), not answered |
| D14 | Stronger guest authorisation kept; better secure recovery | Workstream D | Built and release-checked (`ae39fda`); R6 and R7 open |
| D15 | Corrected promo-name migration, with auditable reconciliation | Workstream K | Built and release-checked (`ae39fda`) |
| D16 | Reporting definitions, capacity accounting, financial clarity | Workstream C | Built and release-checked (`ae39fda`) |
| D17 | Light mode only; no dark theme | As built | Decided; documents updated |
| D18 | Schedule labels fixed, court and time context kept | Workstream I | Built and release-checked (`ae39fda`) |
| D19 | Guardian access to a child's counter booking, S38 kept | Workstream D | Built and release-checked (`ae39fda`) |

## Workstreams

Each workstream works in its own worktree and branch, runs its own tests and
documents, and is merged into the refinement branch; numbers for migrations
and limitations come from the ranges below so that merges do not collide, and
are made contiguous at merge.

| | Area (brief section) | Migrations | Limitations |
| --- | --- | --- | --- |
| A | Admission reversal, door events, suspension kinds, gateway credentials on the server (§10, §11, §12, §20) | 0461–0469 | B191–B194, S49–S50 |
| B | Edge: offline on-only schedule and restart persistence, slow read-back, interrupted updates, matrix, energy (§19, §21–§24). Merged (`0c2286f`) | — | B195–B198 |
| C | Reporting definitions and answer-first sections (§15, §16) | 0470–0474 | B199–B202 |
| D | Guest recovery and guardian access to children's bookings, B190 (§13) | 0475–0479 | B203–B205, S51–S52 |
| E | First-time counter promotions by a six-digit code and QR, B162 (§4) | 0480–0484 | B206–B208, S53–S54 |
| F | Matchmaking through open games, and alternatives when nothing matches (§5, §6) | 0485–0494 | B209–B212, S55–S56 |
| G | Group plans' next action, verified voting, payment share, retention (§7, §8, D8, D9) | 0495–0499 | B213–B215, S57 |
| H | Fill My Empty Courts by unused court-hours, and its privacy review (§9) | 0500–0504 | B216–B218, S58–S59 |
| I | Accessibility: scrolling container, schedule labels, staff contrast (§17) | — | B219–B220 |
| J | The OpenStreetMap tile warning and map configuration (§3) | — | B221–B222, S60 |
| K | Renewal notice and migration 0413's reconciliation (§14) | 0505–0509 | B223–B224 |
| L | Translation dictionaries by page (§18), after the others merge | — | B225–B226 |
| M | Defects from the staging walk (below) | 0510–0514 | B227–B232 |
| N | Follow-ups from the merged workstreams: the suspension email by kind (B192), Edge on a gateway's own keys, no-show from the start, Decline for team invitations, proposals raced on PostgreSQL (B212) | 0515–0519 | B236–B240, S61–S62 |

Then: the demonstration (§25), the rendered review of the customer journey
(§26), the classification of every open limitation (§27), the adversarial
review (§28), performance and cost (§29), the full release check (§30) and the
staging and pilot checklist (§31).

## Staging walk of build `3cafbeb`

Walked on 15 December 2026, 11:08 to 11:45 Malaysian time, at
`https://staging.mysenam.com` with the persona accounts (*Make test accounts*),
in Chromium driven by a script, on phone (390 × 844) and desktop sizes. About
150 page loads (5,100 requests, mostly static files from fresh browser
contexts); map tiles blocked except one deliberate look. Nothing was paid
online: the venue takes no online payment, so every booking was *pay at the
counter*. No other MySenam host was contacted. What the walk left on staging is
invented and labelled *Walk test* where a field allowed: six bookings, a coach
lesson, a Fill My Empty Courts code, a block on Court 4, a getting-here note and
car park, a group plan, a hosted game, a team invitation, a ladder challenge and
a saved Make It Happen request.

| Checklist item | Result |
| --- | --- |
| Invented-data banner, `noindex`, `robots.txt` | Staging verified: banner on every public and signed-in page; `noindex, nofollow` in the page; `Disallow: /` |
| Migrations 0410 to 0460 applied | Staging verified indirectly: the features on the new tables work (getting here, group plans, Make It Happen, Fill My Empty Courts, gateway health, door-bound keys); the migrations table itself was not read |
| Guest booking by signed link | Staging verified: the confirmation gives the signed link, which shows the whole booking; code and phone alone give *Booking found — verify access* and no door code |
| Group plan to booking, Save My Game | Staging verified: poll, a signed-out friend voting on a phone, date chosen, court found and booked; cancel, friends told, restart, the replacement confirmed. The friend saw court and time, no code, name, phone or price |
| Make It Happen | Staging verified: a matching search offered courts and booked; one with nothing suitable said so and offered fallbacks; the request saved |
| Fill My Empty Courts approval | Staging verified: a 10% off-peak code approved |
| Reports on a phone | Staging verified: no sideways scroll at 390 px; sections fold |
| Front desk limits | Staging verified: the desk is refused reports, prices, staff, Fill, gateways and integrations, on screen and by the API (`403 MANAGER_ONLY`); check-in with cash and a walk-in work |
| A child's name kept private | Staging verified: Arjun's name is on no public page after a court and a coach lesson booked for him |
| Coach's private link | Staging verified |
| Booking a class; a real no-show | Not checked: staging has no classes, and no booking had started |
| Payments, email, WhatsApp, SMS against real services | Not checked: no sandbox is connected to staging |

Defects found (no P1), each assigned:

| Severity | Defect | To |
| --- | --- | --- |
| P2 | The booking confirmation tells a guest to keep the code *with your phone number … to view or cancel*, which since S38 only finds the booking; nothing says to keep the signed link | D |
| P2 | The persona pack's games are dated 12 and 13 December, now past; pressing again makes nothing new, so accepting is refused (*That game has started*) while the page still offers Accept and Decline | M |
| P3 | My Booking opened by its signed link asks for extras without the link's proof (`403`), so a guest there never sees extras | D |
| P3 | *Still owed RM15 across 4 bookings* where one booking owed it | C |
| P3 | A booked plan's friend view omits the venue's address; *1 original votes* | G |
| P3 | *No-show?* offered before a booking starts; its dialog names a menu that does not exist | M |
| P3 | Raw ISO dates on the day list, tournaments, leagues, promo codes, team invitations, the coach's page | M (the report's download line: C) |
| P3 | A competitor's account page shows none of her current competitions (they are on Play) | M |
| P3 | A team invitation sent by email leaves no trace in the app | M |
| P3 | Calls that cannot succeed on every page load: a group page's youth check (`409`), opponents and people signed out (`401`) | M |
| P3 | An intermittent React hydration error (#418) on `/admin`, `/teams`, `/search`, not reproduced on demand | M |
| P3 | Staging's data is thin: *Load demo data* not run, no classes, a box league of one | Owner: press *Load demo data* on staging |

OpenStreetMap tiles on *List your venue* (one look, six tiles): all
`tile.openstreetmap.org` at zoom 5, `200`, sent with the referrer
`https://staging.mysenam.com/` (the page's policy is
`strict-origin-when-cross-origin`), served from the tile cache; no warning tile
appeared, so the owner's report was not reproduced (workstream J).

## Real-service checks

| Date | Check | Result |
| --- | --- | --- |
| 15 Dec 2026 | `node scripts/verify-integrations.mjs all`, without `--send` | Email partial: DMARC (`p=none`) and SPF for mysenam.com read; SPF names only Proton Mail, so SES mail passes DMARC by DKIM alone, and the key here may not read the SES account or identity to confirm DKIM. Stripe, Billplz, WhatsApp (no phone number id), SMS and off-site storage blocked: their test credentials are not in the environment |

## Findings

Collected as the workstreams report.

| Workstream | What it found or did | Verification |
| --- | --- | --- |
| B (Edge) | Sessions in progress kept in a checksummed local file across restarts (D7); an optional on-only offline lighting schedule, off unless commissioned, sealed with the gateway's key, bound to venue, outputs and boot, at most 240 minutes old (ADR 0107); bounded read-back waits for slow MQTT and Home Assistant devices, never repeating the command (B179 fixed); interrupted installs recoverable, a staged release reused only when it matches its signed manifest, `recover --no-installer-running` for a dead lock (B180 fixed); energy by meter scope, refusing overlapping meters; the hardware matrix split by software, protocol, simulated, real hardware and commissioned. New B195 to B198 | Edge `node --test` 101 of 101; documentation, Edge package and IoT bridge tests 225 of 225; typecheck and lint clean. Stand-ins only: no hardware |
| J (maps) | Not reproduced on staging: the tiles loaded with the referrer `https://staging.mysenam.com/`, from the tile cache. A real cause shown in a browser: the private pages that send no referrer keep that policy through the app's own navigation, so *List your venue* reached from one asked OpenStreetMap with no `Referer` (B221, fixed: tiles carry an origin-only referrer from one map configuration, `src/lib/map-config.ts`, ADR 0114); the test suites now answer every tile locally (B222, fixed); a quiet line when tiles fail, address and directions kept. Open S60: OpenStreetMap's public server can block without notice and its warning tile cannot be told from a map. The provider is the owner's decision D-10 (ADR 0114 compares the options; none switched on) | Map configuration and pin-map tests 20 of 20; 20 neighbouring files pass; `tests/e2e/map-tiles.e2e.ts` (3 tests, against a local tile fixture) passed in the release check of `ae39fda` |
| G (plans) | One next step at each stage for the organiser and one line for friends (who are told the organiser still has to book, and no longer see the suggested court); the booked session leads the page with address, getting there and calendar; casual voting says it cannot guarantee one vote per person, and a verified mode counts one ballot per confirmed account (migration 0495; B182 narrowed); the payment link's disclosure shown before it is turned on (D8); a plan ends the day after its last date and is deleted with its ballots, followers and their emails (D9); one calendar identity per plan (ADR 0112). B213 open; B214 and B215 (the staging walk) fixed | Plan tests 23, panel 19, migration 1, with neighbours; the group-plans acceptance scenario updated, run in the release check |
| D (booking access) | The booking's own link again by email to the address on it (same answer whatever matches, limited), re-issued at the counter with a reason in the activity log, or claimed by an account's checked number; a child's counter place on the guardian's account through the relationship it was booked through (migration 0475; B190 fixed); a permissions table for view, door code, cancel, refund and payment; confirmation wording now says to keep the link; My Booking's parts read the signed link before asking (the staging walk's extras `403`). S51, S52 and B203 open (ADR 0109) | 59 files, 1,320 passed; typecheck clean; the *Participants A* scenario now opens the child's booking from the parent's account, run in the release check |
| K (renewals, promo names) | Seven days' notice counted to the earlier of the payment and the start of the renewal day; the email and account page say which outcome applies; each notice and each renewal's terms recorded (migration 0505, ADR 0115); the legal question added to the review packet (L17), not answered. Migration 0413's set-aside codes recorded and shown to staff (migration 0506); B223 found and fixed; B224 open. D1 to D4 and D17 recorded as decided | 12 files, 605 passed; 19 neighbouring files, 511 passed; migration replays including a repeated and a part-failed upgrade |
| E (counter code) | The long permission string replaced by six digits and a QR code (`counter-offer:<digits>`), ten minutes, cancel or renew; the desk types or scans it; a keyed hash only, one open copy per venue, wrong codes the same answer, five per staff member and twenty per venue in 15 minutes then locked; a quote checks, the booking spends it in its own transaction, only by the staff member who looked it up (migration 0480, ADR 0110). B162 narrowed; B206, B207, S53 open | Counter-code tests 17 and component 13; BookingBoard's 28 files, 263 passed |
| F (matching) | Sessions proposed between two opted-in declared adults with confirmed email, by published rules with reasons (sport, area, date, length, overlapping windows, level within a step, intensity, distances, a real free court at its current price within both budgets), an open game first; both agree, then the proposer books normally and an ordinary game and invitation follow; blocking, withdrawal, expiry, row lock, limits (migration 0485, ADR 0111, ADR 0016 amended). Make It Happen offers up to four alternatives when nothing matches, each saying what changes. B209 to B212 and S55 open (B212, P2: simultaneous answers raced on PGlite only) | 8 files, 308 passed; 90 dependent files, 1,485 of 1,487 then fixed |
| C (reports) | One definition per term (`src/lib/report-definitions.ts`, ADR 0108); a running hold is held, not booked, owed or collected (B183); open hours split into unavailable, programme and sellable, use clipped to open hours, staff bookings outside them apart, check-ins as physical occupancy (B185); competition SQL tested on a database (B184); overnight hours as *1:00 AM +1* (B186); staff and customer cancellations apart; a sentence first in each section; zero balances folded away; *still owed* counts only bookings that owe (the staging walk). All four fixed | 4 new files, 42 tests; 118 neighbouring files pass |
| M (staging walk) | The test accounts' games, request, tournament and box league renewed when past (B227); started games offer no answers (B228); *No-show?* only from the start (B229); dates in words on seven more screens (B230); a team invitation by email shown in the app to its confirmed address (B231); calls that cannot succeed no longer made, and one hydration cause fixed (B232 in part; the others written down) | Batches of 35, 62, 63 and 6 files, all passing |
| A (doors, suspension, gateways) | Staff reverse an admission the person could not go through, within 15 minutes, with a reason, giving back the session or the pass use and recording it (D10; a booking's arrival is not reversed); the desk's recent door events (B178); a suspension's kind says what its doors do, a security revocation apart from an unpaid invoice or an administrative hold (D11); a gateway has keys of its own, one capability each, scoped to its doors and courts (D12, ADR 0105, ADR 0106). Open: MySenam never learns whether a person went through (B191); the suspension email is true only under a security suspension (B192, P2); keys made before gateways had their own stay *broad* (B193) | 129 access tests and the route classes pass |
| H (Fill My Empty Courts) | Unused court-hours from the booking board's own bookable starts and open slots, shared floors counted once at their largest simultaneous set; offers at a length the court sells; approval and redemption recheck the court, peak, lead time and price under the venue's lock, refusing a code whose price rose rather than changing it; the venue's own limits (discount 5–30%, uses 1–20, lead 1–48 h); the demand band counts only agreements made before the day began and is read 40 times a day per venue at most (D6, ADR 0113). Open: S45 narrowed, S58 (a manager can edit the area the band is read for), B216 to B218 | 24 files, 225 tests, on the merged tree |
| I (accessibility) | Every scrolling box on the staff screens, and the customer pages' wide tables, is a `ScrollRegion`: focusable, named and ringed only while its content overflows (B187); a schedule cell that shows a count or a code is named with it first (B188, D18); staff field labels and legends in the muted ink, checked at 4.5:1 on every pale panel (B189). Open: grey hints that are not labels (B219). axe's scrolling and name-mismatch rules need a browser's layout, so they wait for the rendered review | 148 files, 1,293 of 1,294 (the one was `BookingLinkReissue`, already fixed in `8bfdb40`); 36 on the merged tree |
| N (follow-ups) | The suspension email says what each kind stops (B192 fixed; a venue made security after customers were told is told again, migration 0515); Edge uses a gateway's own health key for its heartbeat, occupancy key for reads (B236 open: it cannot tell a gateway's key from a venue-wide one, nor pick up a rotated key without restarting); a person's *no-show?* only once the booking started, and *arrived* clears rather than turning into a refused no-show (B237); *Decline* for a team invitation, never rate-limited (B238, migration 0516); proposals raced on PostgreSQL, which found a person's limits counted outside the inserting transaction (B212, B239 fixed) | 20 files, 441 on the merged tree; session proposals 23/23 twice on a local PostgreSQL 19; Edge 106/106 |
| L (dictionaries) | English phrases in parts (`src/lib/phrases/`), each imported by the client modules that say it; about 2,200 server-only phrases (emails, notices) in no browser bundle; Malay, Chinese and Tamil still one deferred chunk each (B181 fixed, ADR 0116). Source in each route's first load: `/` 837 → 330 kB, `/venue/[id]` 1268 → 889, `/my-booking` 1057 → 559, `/login` 686 → 181, `/play` 823 → 353, `/classes` 1029 → 531, `/tournaments/[id]` 963 → 500, `/admin` 1923 → 1444; budgets set about a tenth above. Open: a phrase name that arrives as data is unseen by the guard (B225); a page in another language fetches every page's phrases in it, and the venue page carries every refusal's English (B226) | 302 files, 2,875 passed; 15 files, 384 on the merged tree |
| Security review (§28) | Server-side authorisation, venue isolation, gateway key scopes, S38 and D19, consent never rate-limited, CSRF, QR SVG, SQL, the map's referrer, Edge's sealed files: sound. Fixed: proposals' points and score kept on the server, the distance shown as a band (B241, P2); counter-code lookups counted before they are made, so a burst cannot pass the five-try lockout (S63); a malformed reply no longer counts as an unreachable MySenam at the gateway (B242). Recorded for the owner: S64, locating an opted-in adult's point by moving one's own (R16). Not fixed (P3, older): the two sign-in limits share S63's check-then-count race | The tests that failed first and pass now, named in each fixed row |
| Classification (§27) | 47 open B and S identifiers classified: 2 defects (B219 grey hints; B232 hydration, no cause proved), 7 workflows or tests, 11 technical, 8 decided, 13 owner questions, 5 external, 1 fixed but listed open (B168, now moved). The known-limitations page corrected to match: rows saying *decided* where the owner has not answered now name the R question; the summary table names every open identifier, with its kinds | `tests/docs.test.ts` |
| Rendered review (§25, §26, §29) | On a production build with synthetic data, at 1280 and 390 pixels, with axe (its scrolling, label-in-name and contrast rules on), the console, the keyboard and the mobile audit. No hydration error on any page; every overflowing table reached by Tab, ringed and scrolled by the arrow keys; a pass preselected on the booking sheet; Make It Happen's alternatives; one Malay chunk fetched for a Malay page. Decoded JavaScript against 25 November: home 1,290 → 515 kB, venue 1,607 → 964, My Booking 1,410 → 675, the staff day list 4,752 → 1,834 (the dictionary split and the B95, B96, B98 fixes together; not separable). Fixed: the counter code could not be checked at the desk (B243, P1); the Malay venue page too wide on a phone (B244); the Malay heart's name (B245); the schedule's past hours' contrast (B246); the poster's *below* (B254). Open: B247 (the sales page's screenshots and tour from before the redesign, P2), B248 (the day list moving as it loads, P2), B249 to B253 (P3). Not checked: reversing a door's admission (no admission granted on the test install), a counter code end to end beyond the fixed step, real services | The review's own scripts; the fixes' tests named in each fixed row |

## Tests executed

| Date | Commit | What | Result |
| --- | --- | --- | --- |
| 15 Dec 2026 | each merge | `tsc --noEmit`, the documentation checks, and the merged workstream's own and neighbouring tests | All pass after each merge. The first-load budgets of `/venue/[id]`, `/login` and `/tournaments/[id]` are held 10 to 20 kB higher while the workstreams add English to the one dictionary; the split by page (L) restores them. The translation copy check now counts words, not placeholders |
| 15 Dec 2026 | `293e1b8` (A to G, J, K, M merged) | The full suite on PGlite (906 files) | 9,869 passed, 15 skipped, 6 failed: five rules the separate workstreams broke between them (a staff write that announced nothing, a booking reference not checked at commit, a date field without words, the site's name in a phrase, an OpenAPI check that misread a route's options and an operation's alternative keys) and one backup test timing out with two suites sharing the machine, which passes alone. The five fixed in `8bfdb40` and the six files then pass |
| 15 Dec 2026 | `b7f6042` (H, I and N merged too) | The full suite on PGlite (908 files) | 9,931 passed, 18 skipped, 1 failed: the customer announce check still listed `/teams` as a silent writer after N gave it a status line for *Decline*; the entry removed in `3af07f0`, and the check and the teams component test then pass |
| 15 Dec 2026 | `63b9cbc` (L merged) | `next build`; `npm run lint` on the whole repository; the built chunks searched for the server-only English part | Build passed; lint clean; none of the 1,013 server-only phrases of 40 characters or more that no other part contains is in a browser chunk |
| 15 Dec 2026 | `a10b2cf` | `node scripts/verify.mjs release --pg docker` | Failed: PGlite 9,949 passed, 1 failed (a component test expecting the Malay favourite label changed for B245); acceptance scenarios 109 of 113 (three expecting dates as numbers where M writes them in words, one not scrolling to the Family section); PostgreSQL blocked, the Docker daemon having stopped when the container restarted. Fixed in the tests in `ae39fda`, no assertion loosened |
| 15 Dec 2026 | `ae39fda` | `node scripts/verify.mjs release --pg docker` | **PASS**: typecheck, lint, documentation 229 of 229, PGlite 9,950 passed and 18 skipped, PostgreSQL 19 9,972 of 9,972, build, browser tests 24 of 24, acceptance scenarios 113 of 113; recorded in [testing](../development/testing.md) in `91f2acf`, its build published. Not CI, not production, no real service checked |

## Limitation classification

Every open B and S identifier in [known limitations](../roadmap/known-limitations.md#suspected-defects)
at `b7f6042` (brief §27): the rows of the two tables of suspected defects, the
bullets S45, B209 to B211 and S55 under *Make It Happen and Fill My Empty
Courts*, and B232 under *The staging walk*, 47 in all. Each is classed by what
would close it: a row with something to work off (a defect, a workflow, a test)
is classed by that, even where the rest of it is decided. *Decided* needs a
traceable decision (an owner decision D-number, an ADR, or a dated owner
instruction). Where the tracker still asks the owner about it (R1 to R15), or
the row says the owner decides and nobody has, it is an *owner question*, not
decided: neither a defect nor an accepted limitation. Read against the code
and tests where the row was unclear; nothing in known limitations was changed
here, since other workstreams are editing it.

| Class | S | B | All |
| --- | --- | --- | --- |
| Defect (kind 1) | 0 | 2 | 2 |
| Workflow not finished, or a missing test (kinds 2, 4) | 0 | 7 | 7 |
| Technical limitation (kind 3) | 1 | 10 | 11 |
| Decided (kind 5) | 2 | 6 | 8 |
| Owner question, not decided | 4 | 9 | 13 |
| External: service, partner, legal or commercial approval (kinds 6–8) | 1 | 4 | 5 |
| Fixed in code, still listed open | 0 | 1 | 1 |
| **Total** | **8** | **39** | **47** |

| ID | Class | Severity | Reason | Next action |
| --- | --- | --- | --- | --- |
| S38 | Decided | P3 | Code and phone find a booking, the signed link or account manages it: D14 and D19 (*S38 kept*), ADR 0109; tests in `tests/booking-recovery.test.ts` | None; R7 (the emailed link's lifetime) stays open; the email integration's live check |
| S45 | Owner question | not recorded | The demand band is suppression, not anonymity; *whether more is needed is the owner's decision*: R14 | The owner answers R14 |
| S51 | Decided | P3 | The desk's re-issue rests on staff's check, logged: D14, ADR 0109; `tests/booking-recovery.test.ts` | None |
| S52 | Owner question | P3 | Claim by code and checked number; the row says *kept as decided (D14)* but R6 asks the owner about exactly this | The owner answers R6; the row then cites it |
| S53 | Owner question | P3 | Six digits and a lockout staff can trigger (ADR 0110); the venue's figure of 20 is R9 | R9; a real desk's mistype rate |
| S55 | Technical limitation | P3 | *Both free to start* shows the shared hours; repeated requests can narrow another's window; the bound is not privacy-reviewed and no R question covers it | A privacy review of the bound; add it to the owner's questions |
| S58 | Owner question | P3 | A manager may edit the area the demand band is read for: R14 (*whether to lock the venue's area*) | R14 |
| S60 | External | P3 | OpenStreetMap's public tiles, no service commitment: provider choice D-10 of the product redesign audit, R5, not yet decided | The owner chooses a provider (ADR 0114) |
| B120 | External (legal) | P3 | The privacy notice names no cookie; what it must say is a legal question; not in the legal review packet | Add the cookie question to the packet; a lawyer answers |
| B129 | Technical limitation | P3 | Calendars subscribed before migration 0392 stop updating; a one-off, cannot be redirected | None; staff tell coaches |
| B134 | Owner question | P3 | The demo's class and hire gaps wait on D-4 of the product redesign audit (roadmap row BLOCKED) and a minimum age on hire | The owner decides D-4 |
| B150 | Missing test | P3 | What the app cannot safely finish is left to a person (owner, 11 December 2026, ADR 0103 amendment); the fence is tested on PGlite only | Two servers racing a step, and a review during recovery, on PostgreSQL |
| B154 | Owner question | P3 | An opaque key from before 0410, or after its 400-day digest, for any court can book again; documented in [a booking sent twice](../features/booking.md#a-booking-sent-twice); the row leaves it to the owner, and no R question asks | Add to the owner's questions, or accept |
| B158 | Owner question | P3 | Counter refund status shown as documented; no deadline exists *if the owner wants one*; no R question asks | Add to the owner's questions, or move to the roadmap as proposed |
| B161 | Missing test | P3 | Codes on a single drop-in place only: deferred by the team on 23 November 2026 under the owner's delegation (roadmap row); a browser check of the class form and a refund of a discounted place are not written | The two tests; the row cites the roadmap decision |
| B162 | Missing test | P3 | Narrowed by ADR 0110; the hand-over, the phone card and a real camera untried | A browser scenario with a camera, then a real desk in the pilot |
| B163 | Technical limitation | P3 | An off-peak or one-person concession needs a finer server preview to get a weekly ceiling; the list of codes 0413 set aside is built (D15, migration 0506, `tests/promo-set-aside.test.ts`) | Remove the done action from the row |
| B164 | Technical limitation | P3 | The 30-minute start, restricted resources and a past business date are fixed (`tests/next-free.test.ts`, three *B164* tests); left: members-only cards give no time, and a start after midnight of the day before is not offered (checkout refuses it) | Rewrite the row to what is left; a member's own request if wanted |
| B165 | Technical limitation | P3 | A booking before migration 0412 has no lights time to show; not recoverable | None |
| B167 | Missing test | Low | The bottom bar not measured in a browser | A phone run of `scripts/mobile-audit.mjs` with a slot picked |
| B168 | Fixed in code, still listed open | P3 | The row's own test exists: `tests/membership-renewal-reminders.test.ts` (*does not infer an unpaid renewal before the resumed billing date, or when that date is unknown (B168)*), migration `0414_resumed_membership_billing.sql`; [where a renewal stands](../features/pricing.md#where-a-renewal-stands) describes it | Move to *fixed since the audit*; Stripe itself stays with the integration row |
| B169 | External (legal) | P3 | Seven days decided (D13, ADR 0115); whether it meets consumer law is L17 for a lawyer; Stripe not verified | L17 answered; the Stripe test-mode check |
| B170 | External | P3 | Stripe's cancellation reason read from its documentation, tested against a stand-in | The Stripe test-mode check |
| B172 | Missing test | Low | Searches kept on the device as the owner's brief of 12 December 2026 (item 36) asked; `tests/uat/recent-searches.uat.ts` written, not run | Run the scenario in the release check; cite item 36 in the row |
| B173 | Technical limitation | Low | Matching by another address needs proof it is the person's; a recycled number's earlier bookings counted | None planned |
| B181 | Technical limitation | P3 | One English dictionary on every first load; budgets raised | Workstream L's split by page |
| B182 | Decided | Low | Casual voting the default the owner kept (brief §8), verified voting built (ADR 0112) | None |
| B191 | External | P3 | No door reports a passage; R13 | A real door or gateway, once chosen |
| B193 | Decided | P3 | Broad keys keep working: ADR 0106 (*Backward compatible*) under D12 | A cut-off date if the owner sets one |
| B195 | Decided | P3 | The offline schedule is a snapshot: D7, ADR 0107 (R2 asks about a server signature) | None; R2 |
| B196 | Decided | P3 | Cached schedule only in its own boot: ADR 0107 under D7 | None |
| B197 | Owner question | P3 | Four hours fixed after an untrusted hold file: recorded in ADR 0107, but R1 asks the owner | R1 |
| B198 | Technical limitation | P3 | Overlapping meters not declared are summed on the operator's word; no remainder after sub-meters | Aligned intervals and a tolerance, if wanted |
| B203 | Decided | P3 | A child's counter place only through the relationship booked: D19, ADR 0109 | None |
| B206 | Owner question | P3 | Digits shown once: R9 | R9 (or keep the digits in the tab's session storage for ten minutes) |
| B207 | Owner question | P3 | Two counter bookings at once both lose the first-time code: R9 | R9 |
| B209 | Owner question | P3 | Two people only (ADR 0111); R10 asks the owner | R10 |
| B210 | Decided | P3 | The suggested court is not held: joining books no court (ADR 0016, `AGENTS.md`), ADR 0111 | None |
| B211 | Missing test | P3 | Bounds (50 read, four shown, three soonest requests) not measured at marketplace size; the three soonest are part of R10 | A measured run at marketplace size |
| B213 | Technical limitation | Low | A Google Calendar link carries no event identity; the `.ics` keeps it (ADR 0112) | A subscribed feed per plan, if wanted |
| B216 | Owner question | P3 | Unused court-hours count every minute a bookable start covers, as ADR 0113 defines; the row says the intended figure is to be decided first, and no R question asks | Add to the owner's questions (with R14) |
| B217 | Technical limitation | P3 | Offers start on the hour (ADR 0113) | Offers at each start, once wanted |
| B218 | Owner question | P3 | Each activity's figures are its own (ADR 0113); the intended limit for a shared floor is to be decided; no R question asks | Add to the owner's questions (with R14) |
| B219 | Defect | P3 | Grey hints (`text-slate-500`) under 4.5:1 on tinted staff panels; `tests/accessibility-rules.test.ts` shows `fg-muted` passes on every pale ground | The fix below |
| B224 | Workflow not finished | P3 | A late outbox email is no notice and is not corrected; no staff view of renewal records (R8) | A staff view; R8 |
| B232 | Defect | P3 | Hydration error 418 on `/admin` and `/teams`, cause not proved (one cause on `/search` fixed) | A hydration check in the browser scenarios that names the component, then the fix |
| B236 | Technical limitation | P3 | Edge cannot tell a gateway's occupancy key from a venue-wide one, takes a rotated key on restart only; not tried on a real gateway | A key that names its capability; a real gateway |

**Defects safe to fix in this round.** Neither is small and local:

- **B219** is safe: colour only, no business rule, and the ink it needs is
  proven by `tests/accessibility-rules.test.ts`. But it is broad: 881 uses of
  `text-slate-500` in 152 files under `src/components/admin`, files most
  workstreams touch. The smallest fix is one mechanical commit, made after the
  other workstreams merge: `text-slate-500` to `text-fg-muted` in
  `src/components/admin`, with the guard test extended to refuse
  `text-slate-500` there; or, narrower, only the hints axe finds on tinted
  panels in the rendered review (§26).
- **B232** is not safe to fix blind: no cause is proved. Its next step is the
  test (a hydration check per page in the browser scenarios).

The documentation corrections below (B168, B163, B164 and the summary table)
are safe now and change no rule.

### Inconsistencies found

**(a) Identifiers.** Every open ID appears once as an open entry and none is
reused: each open row's first appearance in the history describes the same
subject (checked where the history shows it), and no open ID is also a row in
*fixed since the audit*, except **B232**, which is both an open paragraph
(*open in part*) and a fixed row *B232, in part*; that is deliberate, but the
summary table does not name it. Numbers never assigned: B100 to B104, B155,
and the unused parts of this round's ranges (B194, B199 to B202, B204, B205,
B208, B220, B225, B226, B233 to B235, B240; S49, S50, S54, S56, S57, S59, S61,
S62). They are gaps, not reuse, and must stay unused. The page's opening
paragraph still says the defects found after the audit were fixed *all but
B11*; B11 is in *fixed since the audit*.

**(b) The summary table by kind.** Open IDs named in no summary row:
**B120, B181, B182, B193, B195, B196, B197, B198, B213, B224, B232, B236**.
Kinds that disagree with the classes above:

- *What the product redesign left* says kind 1; none of its IDs is a defect
  (S52, B134, B154 and B158 are owner questions, B150 a missing test, B129 a
  technical limitation, S38, S51 and B203 decided). It names B156, which is
  fixed, and calls S52 *kept as decided* though R6 is open.
- *A phone's speed and the grid's names* says kind 1; B99 and B153 are fixed,
  and only measuring outside a lab is left (kind 4).
- *Make It Happen and Fill My Empty Courts* says kind 1 and *B216 to B218 each
  by its test, then the fix*; none is a defect against ADR 0113, B216 and B218
  wait on the intended figure, B217 is kind 3, B210 is decided. The section's
  bullet *Fill My Empty Courts' own defects are S58 and B216 to B218* has the
  same error.
- *The next free time on a venue card* (B164) says kind 1 and *B164's test,
  then the fix*: the tests exist and what is left is kind 3.
- *Promo codes* says *kept as decided*; B206, B207 and S53 are R9, open.
- *Renewal reminders* (B168 to B170) says 2 / 3 / 4 and *a minimum notice
  before a changed renewal is the owner's decision*: B168 is fixed, the notice
  was decided (D13, ADR 0115), and what is left is kinds 6 and 7.
- *The map's tiles* calls D-10 *the owner's decision*; D-10 is still to be
  taken (R5, the roadmap row is BLOCKED).

**(c) Fixed but listed open, and fixed without a test.** **B168** is fixed
with the test its row asks for (above). Parts of **B163** (the list of codes
0413 set aside, D15) and **B164** (three *B164* tests) are fixed while their
rows still ask for them. In *fixed since the audit*, three S rows have no
automated test: **S6** (documented configuration), **S32** (the email check's
DNS over HTTPS, `scripts/verify-integrations.mjs` run by hand on 31 October
2026; `tests/verify-integrations.test.ts` does not cover DMARC or SPF) and
**S36** (rehearsed by hand, as its row says). **B174**'s only test is an
acceptance scenario, `tests/uat/matchmaking.uat.ts`, which runs in the
release check. Every other S and B fixed row cites a test file that exists;
the recent ones spot-checked (B214, B215, B222, B237 to B239, B157, S48) name
tests that exist.

**(d) Duplicate summary rows.** Two *What the product redesign left* rows:
keep the second (S38, S51, S52, B129, B134, B150, B154, B158, B203), drop the
first, take B156 out, and give its kinds as 2 / 3 / 4 / 5 with S52 and B134
as owner questions. Two *A phone's speed and the grid's names* rows: merge
into one *A phone's speed: measured only in a lab*, kind 4, naming no fixed
ID.

**Corrections recommended for known limitations** (for whoever edits it
next; nothing changed here):

1. Move B168 to *fixed since the audit* with
   `tests/membership-renewal-reminders.test.ts` and migration 0414.
2. B163: drop *a list for the venue of codes that lost a name to migration
   0413* from its last column and cite D15 and `tests/promo-set-aside.test.ts`.
3. B164: describe only what is left (members-only cards, a start after
   midnight belonging to the day before), the fixed part going to *fixed since
   the audit* with `tests/next-free.test.ts`.
4. S52: replace *kept as decided (D14 …)* with *the default while the owner
   answers R6*. The same for B197 (R1), B206 and B207 and S53 (R9), B209
   (R10), S45 and S58 (R14), which cite no decision of their own but sit under
   rows saying *kept as decided*.
5. B161 and B172: cite the decisions they rest on (the roadmap's deferral of
   23 November 2026; the owner's brief of 12 December 2026, item 36).
6. The summary table: the kind corrections in (b), the merges in (d), and rows
   for the IDs it misses: B120 with the terms and privacy row (7); B181 (3,
   workstream L); a group plans row for B182 (5) and B213 (3); B193 in the
   doors row (5); an Edge row for B195 and B196 (5), B197 (R1), B198 and B236
   (3); B224 in the renewal row (2); B232 (1).
7. The opening paragraph: B11 is fixed.
8. Under *Make It Happen and Fill My Empty Courts*, *own defects* to *own
   limitations*.

*Applied* in the commit that adds this line, each checked against its code
or tests first: all eight, with the fixes of (b) and (d), except B181's
summary row (item 6), left to workstream L, which moves B181 itself. Two
departures: the product redesign row's kinds are 3 / 4 / 5, not 2 / 3 / 4 / 5,
since none of its IDs is kind 2 and an owner question takes no kind (it is
named with its R question instead); and the Make It Happen row also names
S64 (R16), B216 and B218 (R18) and S55 (R19), asked since. The roadmap's
delivered rows 88 and 92 now say what B164 and B168 leave.

**Owner questions not in R1 to R15** (for the next list): B154 (refuse an old
opaque key's retry for any court?), B158 (a deadline for counter refunds?),
B216 and B218 (the intended unused court-hours on fixed lengths and on a
floor shared by two activities), S55 (the bound on *Both free to start*
after a privacy review). B134 waits on D-4 of the redesign audit, already
the owner's.

## Decisions still for the owner

Each runs on the default shown until the owner says otherwise.

| # | Question | Default meanwhile |
| --- | --- | --- |
| R1 | When the gateway's file of sessions in progress cannot be trusted (corrupt, wrong checksum, dated in the future), automatic off is suspended on every output for a fixed four hours | Four hours |
| R2 | The offline lighting schedule is sealed by the gateway's own key, not signed by MySenam; a server signature needs workstream A's gateway keys | Gateway's key |
| R3 | A stale installer lock is cleared only by an operator's explicit command | By hand |
| R4 | Staging's demonstration data: press *Load demo data* so walks have classes and a fortnight of bookings | Owner's action on staging |
| R5 | D-10: which map tile provider (ADR 0114 compares them; prices indicative) | OpenStreetMap's public server, origin-only referrer |
| R6 | A guest booking can be claimed by an account holding its code and the booking's number, checked (S52: a shared household phone or a number's next owner can too) | Allowed, a participant's booking never |
| R7 | The emailed link again is the booking's own long-lived link, not 30 minutes | Long-lived, to the booking's own address only |
| R8 | D13's deadline counts to the earlier of the payment and the start of the renewal day; staff view of renewal records not built | As built; no staff view |
| R9 | Counter code: digits shown once (B206), two simultaneous counter bookings both lose the offer (B207), the venue lockout of 20 (S53) | As built |
| R10 | Session proposals: the proposer books; a decline sends no email; two people only; suggestions for the three soonest requests | As built |
| R11 | A class's time counts as programme capacity even when enrolled; cancellations the log does not show as staff's count as the customer's | As built |
| R12 | The account page links to Play for current competitions rather than listing them; a team invitation in the app has no Decline (it runs out) | As built |
| R13 | A door's admission is reversible for 15 minutes, by the desk as well as managers; a booking's arrival is not reversed (B191: MySenam never learns whether somebody went through) | As built |
| R14 | Fill My Empty Courts: the demand band stays suppression at 10 adults counting agreements from the next day; withdrawals leave at once; a code whose price rose is refused, not adjusted; codes have no member or concession price; whether to lock the venue's area against edits (S58) | As built; the area not locked |
| R15 | Customers of venues already suspended for an unpaid invoice or administratively, who had the old wording, are not emailed again; easing a security suspension to another kind tells customers nothing, as a lift does not; a captain is not told when an invitation is declined | As built |
| R16 | S64: somebody who moves their own point or narrows their travel distance and reloads Make It Happen can locate another opted-in adult's point to about 1 km. Options: count a point moved while proposals are on only from the next day, hold the travel distance to the bands, or match by area alone | As built; recorded open |
| R17 | B154: refuse a retry of an old opaque booking key for any court; B158: a deadline for counter refunds owed | As built: neither |
| R18 | B216 and B218: the unused court-hours intended on a court sold only in fixed lengths, and on a floor sold for two activities | Counted as built: whole minutes, each activity on its own |
| R19 | S55: the bound on what *Both free to start* shows of another's window, after a privacy review | As built: the overlap only |
