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
| State | Staging walked with the persona accounts (below); workstreams A to K, M and N merged; L (the dictionary split) and the adversarial security review running; then the rendered review, the limitation classification and the release check |
| Next action | Merge each workstream as it finishes, then the adversarial review, the full release check and the report |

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
| D5 | Direct pairing through the unified open-game architecture | Workstream F; ADR 0016 amended | In progress |
| D6 | Unused court-hours; better demand privacy, thresholds and redemption | Workstream H | In progress |
| D7 | Conservative offline default; optional commissioned on-only lighting schedule | Workstream B | In progress |
| D8 | Payment-share publishing with disclosure of what link holders see | Workstream G | In progress |
| D9 | Plans last to the day after their last date, with retention rules | Workstream G | In progress |
| D10 | Staff-assisted reversal of a failed physical admission | Workstream A | In progress |
| D11 | Commercial suspension apart from security revocation | Workstream A | In progress |
| D12 | Least-privilege, gateway-specific credentials | Workstream A (server) and B (gateway) | In progress |
| D13 | Seven days' notice for changed renewal benefits, legal check open | Workstream K | In progress |
| D14 | Stronger guest authorisation kept; better secure recovery | Workstream D | In progress |
| D15 | Corrected promo-name migration, with auditable reconciliation | Workstream K | In progress |
| D16 | Reporting definitions, capacity accounting, financial clarity | Workstream C | In progress |
| D17 | Light mode only; no dark theme | As built | Decided; documents updated |
| D18 | Schedule labels fixed, court and time context kept | Workstream I | In progress |
| D19 | Guardian access to a child's counter booking, S38 kept | Workstream D | In progress |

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
| J (maps) | Not reproduced on staging: the tiles loaded with the referrer `https://staging.mysenam.com/`, from the tile cache. A real cause shown in a browser: the private pages that send no referrer keep that policy through the app's own navigation, so *List your venue* reached from one asked OpenStreetMap with no `Referer` (B221, fixed: tiles carry an origin-only referrer from one map configuration, `src/lib/map-config.ts`, ADR 0114); the test suites now answer every tile locally (B222, fixed); a quiet line when tiles fail, address and directions kept. Open S60: OpenStreetMap's public server can block without notice and its warning tile cannot be told from a map. The provider is the owner's decision D-10 (ADR 0114 compares the options; none switched on) | Map configuration and pin-map tests 20 of 20; 20 neighbouring files pass; the build-backed part of `tests/e2e/map-tiles.e2e.ts` waits for the release check |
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

## Tests executed

| Date | Commit | What | Result |
| --- | --- | --- | --- |
| 15 Dec 2026 | each merge | `tsc --noEmit`, the documentation checks, and the merged workstream's own and neighbouring tests | All pass after each merge. The first-load budgets of `/venue/[id]`, `/login` and `/tournaments/[id]` are held 10 to 20 kB higher while the workstreams add English to the one dictionary; the split by page (L) restores them. The translation copy check now counts words, not placeholders |
| 15 Dec 2026 | `293e1b8` (A to G, J, K, M merged) | The full suite on PGlite (906 files) | 9,869 passed, 15 skipped, 6 failed: five rules the separate workstreams broke between them (a staff write that announced nothing, a booking reference not checked at commit, a date field without words, the site's name in a phrase, an OpenAPI check that misread a route's options and an operation's alternative keys) and one backup test timing out with two suites sharing the machine, which passes alone. The five fixed in `8bfdb40` and the six files then pass |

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
