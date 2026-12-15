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
| State | Staging walked with the persona accounts (below); workstreams A to M assigned, B merged |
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

## Tests executed

| Date | Commit | What | Result |
| --- | --- | --- | --- |

## Decisions still for the owner

Each runs on the default shown until the owner says otherwise.

| # | Question | Default meanwhile |
| --- | --- | --- |
| R1 | When the gateway's file of sessions in progress cannot be trusted (corrupt, wrong checksum, dated in the future), automatic off is suspended on every output for a fixed four hours | Four hours |
| R2 | The offline lighting schedule is sealed by the gateway's own key, not signed by MySenam; a server signature needs workstream A's gateway keys | Gateway's key |
| R3 | A stale installer lock is cleared only by an operator's explicit command | By hand |
| R4 | Staging's demonstration data: press *Load demo data* so walks have classes and a fortnight of bookings | Owner's action on staging |
