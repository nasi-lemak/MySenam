# Integration of the December 2026 draft pull requests

A dated, maintained tracker for the integration and independent review of
the 54 draft pull requests opened against release `1fbc785` between 12 and
15 December 2026, started 15 December 2026. It is kept up to date while the
work runs so another session can resume from it. When the work is finished
it stays as the record of what was found; open items are carried to the
[roadmap](../roadmap/roadmap.md) and [known limitations](../roadmap/known-limitations.md).

## Where it stands

| | |
| --- | --- |
| Integration branch | `claude/integration-dec2026` |
| Base | release `1fbc785` (the last verified release, `99cf0e2` plus its record) |
| State | All 48 non-superseded pull requests merged; every pull request reviewed and given a verdict; corrections from seven area reviews, a guardrail fixer, a security sweep and a rendered review of the screens merged; new limitations numbered B178 to B190 and S43 to S48. The first full release check (`f33ebec`) failed on tests the integration left behind; corrected, and the second (`52e3308`) passed, recorded in `3cafbeb` and published as a build for staging |
| Next action | Deploy `3cafbeb` to staging (`mysenam-deploy 3cafbeb82ab7b30e0bb1f9103c953df1d4c444ae`, by the owner), walk the staging and pilot checklist, and take the owner decisions below; production is not authorised |

## What each verification word means here

These are kept apart and never used for one another:

| Word | Means |
| --- | --- |
| Code implemented | The change is on the integration branch |
| Code reviewed | A reviewer read the change against its requirement, independently of its author's description |
| Automated tests passed | The repository's own suite passed on the stated commit, on the stated database |
| Browser verified | A real browser drove the workflow (acceptance scenario or recorded walk-through) |
| Staging verified | Checked on the staging host after deployment |
| External provider verified | Checked against the real provider's sandbox or test mode |
| Hardware commissioned | Checked on real equipment at a venue |
| Approved | Legally or commercially approved by the owner or an adviser |
| Production ready | All of the above that apply, and the owner's authorisation |

## How the pull requests relate

- **#1 to #24** each start from `1fbc785` and are independent of one another.
- **#24** combines #11, #12, #13, #20, #21 and #22. A trial merge of each of
  those six into #24 changed only documentation lines and the lines #24
  had already reconciled, so the six are superseded by #24 and were not
  merged separately.
- **#25 to #54** are one stack, each built on the one before, except that
  **#47 and #48 both build on #46**; #49 continues from #48. #47 (an online
  access decision preview and an exit-scope fix) is therefore not in #54 and
  was merged separately.
- No independent pull request (#1 to #23) is contained in the stack.
- Migrations: `0410` to `0427`, one number each, no collisions; #24 carries
  `0413` and `0414` from #11 and #13.

Merge order on the integration branch: #2 to #10, #14 to #19, #23, #24, #1,
then #54 (the stack) and #47. Conflicts were only in documentation tables
(known limitations, feature status, one decision record), resolved row by
row; a row both sides changed would have stopped the merge, and none did.

## Pull requests

| PR | Title | Branch | Built on | Area | Integration | Review |
| --- | --- | --- | --- | --- | --- | --- |
| #1 | Reporting accuracy, accessible charts and venue intelligence | `chatgpt/venue-reporting-intelligence` at `35f151ce` | release `1fbc785` | Reporting | Merged | Corrected and simplified: period presets counted from the UTC or browser clock, not the venue's day (P2); the breakdowns by sport, court, month, source, tag and promotion left out paid time added to a booking, so did not add up to the headline (P2, older than the PR); lapsed unpaid holds counted as customer cancellations (P2); the month trend and week grid scrolled sideways on a phone (P2); a what-if calculator, a browser-only snooze, generic advice, a duplicate utilisation list and decorative bars removed; one booked-value definition (`bookedValue`) and one promotions definition (`promoOutcomes`) shared with Fill My Empty Courts; a new insight on the next seven days' unbooked court hours; the handover document folded into the reporting feature document |
| #2 | Draft: booking-price consistency, grid accessibility and league email privacy | `chatgpt/product-correctness-round1` at `31c45433` | release `1fbc785` | Booking and money | Merged | Accepted: grid prices include mandatory lights, consistent with the quote; S40 and B99 fixed |
| #3 | Draft: prevent overlapping special hours and new outage gaps (B159/B160) | `chatgpt/hours-safety-round2` at `2bf1442e` | release `1fbc785` | Defects and workflow | Merged | Corrected: the venue save checked hours on every edit, now only when hours change; late minutes opened on an outage's last day stay closed for the outage instead of refusing the change (owner decision D3) |
| #4 | Draft: prevent same-account competition forfeits and conflicted captaincies (B156) | `chatgpt/competition-fairness-round3` at `8488bbf3` | release `1fbc785` | Defects and workflow | Merged | Corrected: the ladder still offered challenges the server refuses; now marked as a shared account |
| #5 | Draft: remove customer phone numbers from staff request URLs (B153) | `chatgpt/staff-phone-privacy-round4` at `a33677d6` | release `1fbc785` | Defects and workflow | Merged | Corrected: booker removal checked the phone before staff access and logged the raw body; seven tests still read the phone from the address |
| #6 | Draft: prevent expired booking attempts allocating again (B154) | `chatgpt/expired-booking-attempts-b154` at `def0d9b1` | release `1fbc785` | Booking and money | Merged | Corrected (P2): a phone clock more than five minutes fast refused every booking; the allowance is now a day and a retired key's marker kept two days |
| #7 | Draft: venue managers reconcile interrupted booking requests individually (B150) | `chatgpt/interrupted-booking-manager-review-b150` at `8aa11401` | release `1fbc785` | Booking and money | Merged | Corrected (P3): reconciliation is under a lock and idempotent; the manager's worklist was cut to 21 rows before dropping branches where the person is only desk, hiding their own venue's items |
| #8 | Draft: explicit friend consent and held invitation expiry (B175/B176) | `chatgpt/pair-invitation-consent-expiry-b175-b176` at `64fdd6d6` | release `1fbc785` | Defects and workflow | Merged | Accepted (documentation tidied) |
| #9 | Draft: preserve the sold lighting threshold on booking receipts (B165) | `chatgpt/booking-lights-receipt-snapshot-b165` at `8c19e97c` | release `1fbc785` | Booking and money | Merged | Corrected: extending an unpaid booking with lights at a fractional rate failed with a SQL type error (P1); an extension's receipt line could say *Lights from 12:00 AM* (P2); bookings from before 0412 say *Lights* with the amount and no time |
| #10 | Draft: historical and immediate counter refund visibility (B158) | `chatgpt/counter-refund-visibility-b158` at `3b18d429` | release `1fbc785` | Booking and money | Merged | Accepted (documentation) |
| #11 | Draft: prevent overlapping branch promo names atomically (B163) | `chatgpt/atomic-branch-promo-names-b163` at `54bec358` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Superseded by #24; checked: nothing valid lost |
| #12 | Draft: extend weekly price ceilings to concessions and any-court bookings (B163) | `chatgpt/weekly-preview-price-ceilings-b163` at `72163fe2` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Superseded by #24; checked: nothing valid lost |
| #13 | Draft: distinguish resumed billing schedules from overdue membership renewals (B168) | `chatgpt/resumed-membership-billing-b168` at `b1182988` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Superseded by #24; checked: nothing valid lost |
| #14 | Draft: find the first publicly bookable board start on venue cards (B164) | `chatgpt/next-free-card-accuracy-b164` at `03413df6` | release `1fbc785` | Booking and money | Merged | Accepted (documentation) |
| #15 | Draft: keep mobile navigation clear of booking controls on legacy browsers (B167) | `chatgpt/bottom-nav-legacy-b167` at `c5343861` | release `1fbc785` | Defects and workflow | Merged | Corrected (P2): range media queries hid the bottom bar on Safari 15.4–16.3; rewritten as min-/max- queries |
| #16 | Draft: invite previous players to the first game of a weekly repeat (B166) | `chatgpt/weekly-organise-again-b166` at `1f60f369` | release `1fbc785` | Defects and workflow | Merged | Accepted |
| #17 | Draft: match anonymous marketing visits by verified phone (B173) | `chatgpt/b173-verified-phone-segments` at `8bddda29` | release `1fbc785` | Defects and workflow | Merged | Corrected: the verified-number check ran per booking row; now once per consent, within the venue only |
| #18 | Draft: refresh cleared recent searches across tabs and test in a browser (B172) | `chatgpt/b172-recent-search-browser` at `0e1dfc04` | release `1fbc785` | Defects and workflow | Merged | Accepted |
| #19 | Draft: discover and select the right day pass (B171) | `chatgpt/b171-day-pass-discovery` at `dd6168cf` | release `1fbc785` | Defects and workflow | Merged | Corrected: the home page featured the cheapest of several day passes; now shows how many and from what price, linking to compare them |
| #20 | Draft: protect changed automatic-renewal benefits with advance notice (B169) | `chatgpt/b169-renewal-notice-protection` at `50a86b0f` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Superseded by #24; checked: nothing valid lost |
| #21 | Draft: checked promo codes for paid drop-in class places (B161) | `chatgpt/b161-class-promotions` at `dbce375b` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Superseded by #24; checked: nothing valid lost |
| #22 | Draft: customer-authorized first-time promotions at the counter (B162) | `chatgpt/b162-counter-promo-consent` at `a5f78c6b` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Superseded by #24; checked: nothing valid lost |
| #23 | Require signed proof for guest booking details and individual cancellation (S38) | `chatgpt/s38-guest-booking-access` at `55490631` | release `1fbc785` | Booking and money | Merged | Corrected (P1): cancelling a series' weeks with refunds and getting the door code still worked with code and phone alone, as did nine other routes (time, extras, split, renew, book again); all now need the booking's signed link or its account (`BOOKING_MANAGEMENT_REQUIRED`). The token itself is sound |
| #24 | Reconcile promo and membership renewal drafts for joint verification | `chatgpt/promo-renewal-integration` at `4e34bfdc` | release `1fbc785` | Booking and money | Merged | Corrected: migration 0413 failed the whole upgrade where two branch codes already shared a name at one venue (P1 for deployment), corrected in place to keep the code customers already get; the counter-permission panel showed on every venue page; the account's renewal line now says proposed terms apply only after seven days' notice (B169). Checked: counter proof bound to account, venue, code, phone and ten minutes, unforgeable by staff, replay stopped; Stripe renewal duplicates ignored, paid time from Stripe's own field |
| #25 | Add venue arrival details, shareable search and replacement court discovery | `chatgpt/venue-arrival-and-share-search` at `eceafa99` | release `1fbc785` | Group planning | Merged with the stack tip #54 | Corrected: arrival pins were published unchecked (now refused outside the country or more than 2 km from the venue's pin); Apple Maps and Waze links fixed for older phones |
| #26 | Add shareable date polls and live court price comparison | `chatgpt/group-planning-vote` at `f2eb680d` | #25 | Group planning | Merged with the stack tip #54 | Corrected (P1): a plan expired seven days after it was made though its dates can be 90 days ahead, losing the booked status, calendar and payment links before the game; now lasts until the day after its last date. Ballots capped at 50 a plan |
| #27 | Let organisers finalise a group poll date and find a court | `chatgpt/group-plan-final-date` at `45062380` | #26 | Group planning | Merged with the stack tip #54 | Corrected (P2): a poll closed without a date could never be given one; the separate close-voting step removed |
| #28 | Share an exact court and time proposal from a finalised group poll | `chatgpt/group-plan-court-proposal` at `7ec5441f` | #27 | Group planning | Merged with the stack tip #54 | Accepted with the journey's corrections |
| #29 | Share a confirmed booking's status with the group plan | `chatgpt/group-plan-booking-confirmation` at `9f4ae692` | #28 | Group planning | Merged with the stack tip #54 | Corrected (P1): an organiser who booked before suggesting a court could never share the booking; their one matching booking that day is now linked (two are refused as ambiguous) |
| #30 | Add group-plan calendar exports and private game handoff | `chatgpt/group-plan-calendar-game-handoff` at `2dfe4f2e` | #29 | Group planning | Merged with the stack tip #54 | Accepted: calendar times in UTC from the venue's time zone; no code, price, link or attendee exported |
| #31 | Connect group plans to authorised games, payment management and recovery search | `chatgpt/group-plan-game-payment-recovery` at `52b8603e` | #30 | Group planning | Merged with the stack tip #54 | Accepted: the existing split page and normal booking flow are reused; nothing books or pays on its own |
| #32 | Save My Game: recover a cancelled group session on the original plan link | `chatgpt/group-plan-same-link-recovery` at `94f32426` | #31 | Group planning | Merged with the stack tip #54 | Corrected (P2): restart was offered for a moved, reassigned or unlisted booking but only allowed after cancellation; now allowed whenever the booking no longer stands as shown (one shared SQL condition, previously duplicated) |
| #33 | Save My Game: fresh date polling on the original link | `chatgpt/group-plan-fresh-date-poll` at `07dab7be` | #32 | Group planning | Merged with the stack tip #54 | Accepted with the lifetime change: a fresh poll extends the plan to its new last date |
| #34 | Add opt-in payment-share links to group plans | `chatgpt/group-plan-payment-share` at `38f0e805` | #33 | Group planning | Merged with the stack tip #54 | Accepted (owner decision D8: the organiser's first name and the share amount show to the link's holders once the organiser turns it on) |
| #35 | Notify opted-in followers about group plan changes | `chatgpt/group-plan-change-notices` at `05ea9086` | #34 | Group planning | Merged with the stack tip #54 | Corrected: organisers had no way back to a lost plan link; `/my-plans` lists plans organised and followed, with one-tap stop. Emails only to opted-in followers, rechecked before sending |
| #36 | Make It Happen: unified play discovery and private saved requests | `chatgpt/make-it-happen` at `b29d050f` | #35 | Play and venue growth | Merged with the stack tip #54 | Corrected: classes were missing from the results; signed-in players' games were filtered by their profile's area and budget instead of the ones asked for; the page failed when the session lookup threw |
| #37 | Intelligent play matching: mutual opt-in court proposals | `chatgpt/intelligent-play-matching` at `e3db7579` | #36 | Play and venue growth | Merged with the stack tip #54 | Rejected: a second matchmaking system beside open games (its own opt-in, pairings tied to no game and made without a row lock, its own outbox step), against ADR 0016. Library, API, screens, 25 keys and migration 0425 (never released) removed; Make It Happen covers the need through open games' existing filters and suggestions (owner decision D5) |
| #38 | Fill My Empty Courts: consented demand and manager-approved off-peak offers | `chatgpt/fill-empty-courts` at `526725dc` | #37 | Play and venue growth | Merged with the stack tip #54 | Corrected (P2): counted distinct start times, not unused court-hours, so three empty courts showed as one; rewritten on the booking board's availability code (ordinary courts only, 60 bookable minutes, mandatory lights in the price, each court's own peak window, a code usable once per free court, offer history in one query) |
| #39 | Interactive venue demo: browser-only sample booking, front desk and manager | `chatgpt/interactive-venue-demo` at `9f9d56d4` | #38 | Play and venue growth | Merged with the stack tip #54 | Corrected: all text was hard-coded English (now 30 keys in four languages); it broke `tests/for-venues-sales.test.tsx`, so its tests had not run; QR check-in, lights and occupancy added; demo links counted; a test that it makes no network calls and stores nothing |
| #40 | IoT edge bridge: multi-brand court lighting via Home Assistant | `chatgpt/iot-edge-bridge` at `f00f8ad9` | #39 | Edge | Merged with the stack tip #54 | Corrected with the stack: automatic off could cut lights mid-session when a booking was cancelled, marked a no-show or moved (P1); scenarios in `tests/iot-bridge.test.ts` updated |
| #41 | Independent MySenam Edge service with native Shelly and MQTT adapters | `chatgpt/edge-native-adapters` at `23cb2bc8` | #40 | Edge | Merged with the stack tip #54 | Corrected (P1): vitest collected the package's 17 `node --test` files and failed each, so the full suite could never pass; now excluded from vitest and run in full by `tests/edge-package.test.ts`. Also: a session seen in progress keeps its output until its end (P1); cloud replies must carry a `Date` within two minutes of the gateway clock (P2); configuration refused when group/other-writable or service-owned in apply mode (P2); image no longer lets the service own its code |
| #42 | MySenam Edge: venue gateway registration and health monitoring | `chatgpt/edge-health-monitoring` at `0a98a414` | #41 | Edge | Merged with the stack tip #54 | Corrected: the gateway panel's controls below the staff tap size; the `/api/v1/edge` folder named in the public-names rule. Migration 0427 accepted |
| #43 | MySenam Edge: guided local setup and read-only commissioning | `chatgpt/edge-commissioning` at `fcd8deb7` | #42 | Edge | Merged with the stack tip #54 | Reviewed with the Edge stack: Modbus framing and BACnet encoding match the specifications; BACnet writes only a BMS-owned demand point without command priority; REST addresses come only from local configuration; heartbeat takes a venue's own occupancy key. Corrected for the stack as a whole (below) |
| #44 | MySenam Edge: native Modbus TCP industrial lighting adapter | `chatgpt/edge-modbus-tcp` at `e5352503` | #43 | Edge | Merged with the stack tip #54 | Reviewed with the Edge stack: Modbus framing and BACnet encoding match the specifications; BACnet writes only a BMS-owned demand point without command priority; REST addresses come only from local configuration; heartbeat takes a venue's own occupancy key. Corrected for the stack as a whole (below) |
| #45 | MySenam Edge: configurable local HTTP/REST lighting adapter | `chatgpt/edge-rest-adapter` at `0d5e4250` | #44 | Edge | Merged with the stack tip #54 | Reviewed with the Edge stack: Modbus framing and BACnet encoding match the specifications; BACnet writes only a BMS-owned demand point without command priority; REST addresses come only from local configuration; heartbeat takes a venue's own occupancy key. Corrected for the stack as a whole (below) |
| #46 | MySenam Edge: native BACnet/IP lighting demand adapter | `chatgpt/edge-bacnet` at `1798d930` | #45 | Edge | Merged with the stack tip #54 | Reviewed with the Edge stack: Modbus framing and BACnet encoding match the specifications; BACnet writes only a BMS-owned demand point without command priority; REST addresses come only from local configuration; heartbeat takes a venue's own occupancy key. Corrected for the stack as a whole (below) |
| #47 | MySenam Edge: separate online access decision preview and exit scope fix | `chatgpt/edge-access-decision` at `3ed2f301` | #46 | Edge access | Merged separately (sibling of #48 on #46) | Consolidated: its separate `edge/access/` client (second environment variable, parser and result shape) folded into #48's client as an observe mode; its server exit-scope fix kept (an exit at an invalid door no longer closes the person's entries across the venue). The automatic merge of its documentation was broken (ADR 0090, known limitations, feature status, external API) and was repaired |
| #48 | MySenam Edge: separate local access authorization adapter | `chatgpt/edge-access-authorizer` at `9a1e4168` | #46 | Edge access | Merged with the stack tip #54 | Corrected: an admit request that may have reached MySenam without an answer is now `outcome_unknown`, not `unavailable`; the CLI exits non-zero unless it grants. Also fixed: the booking QR check-in (`POST /api/checkin`) returned the whole booking — phone, email, price, payment — to the token's holder (P1); entry keys can be bound to one door (migration 0460) (P2); tests that an occupancy key is refused on entry endpoints |
| #49 | MySenam Edge: booking-driven HVAC demand zones | `chatgpt/edge-hvac-demand` at `fbe40104` | #48 | Edge | Merged with the stack tip #54 | Corrected with the stack: demand withdrawal mid-session (the in-progress hold); BMS keeps authority (demand point only) |
| #50 | MySenam Edge: read-only electricity consumption monitoring pilot | `chatgpt/edge-energy-monitoring` at `8eb5257c` | #49 | Edge | Merged with the stack tip #54 | Accepted with the stack; status corrected to integration verification required (no real meter) |
| #51 | MySenam Edge: electricity cost attribution per booking | `chatgpt/edge-energy-cost` at `1cfc55a8` | #50 | Edge | Merged with the stack tip #54 | Accepted: the cost arithmetic checked; estimates labelled as estimates; nothing charged to customers |
| #52 | MySenam Edge: privacy-preserving local digital court signage | `chatgpt/edge-digital-signage` at `0691a613` | #51 | Edge | Merged with the stack tip #54 | Accepted: no names, codes or credentials shown; stale state shown; clock check added with the stack |
| #53 | MySenam Edge: signed release installation and rollback pilot | `chatgpt/edge-secure-updates` at `77d6d282` | #52 | Edge | Merged with the stack tip #54 | Accepted as a pilot: signature, replay and downgrade checks hold; an interrupted update blocks a retry until cleaned by hand (limitation). No unattended fleet upgrade |
| #54 | MySenam Edge: resilience tests and hardware commissioning gate | `chatgpt/edge-verification` at `fb7d5365` | #53 | Edge | Merged (stack tip) | Corrected: its test claims ('passed in an isolated V8 sandbox with shims') replaced by what actually runs; `edge/VERIFICATION.md` updated; hardware compatibility table added to `edge/README.md` |

## Findings

Defects found by the independent review, with severity (P1 blocks a pilot,
P2 should be fixed before a pilot, P3 later) and what was done. Identifiers
are the known-limitations numbers where one was given.

| Area | Finding | Severity | Correction | Test |
| --- | --- | --- | --- | --- |
| Money (#23, S38) | A guest's code and phone still cancelled a series' weeks with refunds and gave the door code; nine more routes likewise | P1 | Signed link or account required | guest access tests |
| Money (#24) | Migration 0413 failed the upgrade where two branch codes shared a name | P1 | Corrected in place; replayed on PGlite and PostgreSQL 19 | `tests/promo-branches.test.ts` |
| Money (#9) | Extending an unpaid booking with fractional-rate lights failed (SQL type error) | P1 | Fixed | lights snapshot tests |
| Money (#6) | A fast phone clock refused every booking | P2 | One day's allowance | booking attempt tests |
| Reporting (#1) | Period presets by UTC or browser clock, not the venue's day | P2 | Venue's today | `tests/report-metrics.test.ts` |
| Reporting | Breakdowns left out paid time added, not adding up to the headline (older than the PR) | P2 | One `bookedValue` | `tests/report-metrics.test.ts` |
| Reporting | Lapsed unpaid holds counted as cancellations (older than the PR) | P2 | Counted apart | `tests/report-metrics.test.ts` |
| Reporting (#1) | Charts scrolled sideways at 390 px | P2 | Bars from zero with a table; week grid turned | component tests |
| Guardrails | Migrations 0412 and 0415–0427 could not run a second time (no `IF NOT EXISTS`, unguarded constraints): an interrupted upgrade could not be resumed | P1 | Guarded as migration 0382 is | the three migration-upgrade tests; all migrations applied twice on PostgreSQL 19 |
| Guardrails | The group plan's booking reference was not checked at commit like every other | P3 | Deferred | `tests/booking-references-deferred.test.ts` |
| Guardrails | New staff and customer screens did not announce results, read answers by hand, left fields unnamed, wrote the site's name into phrases | P3 | Fixed at each screen | the guardrail tests |
| Guardrails | The counter's first-time code panel sat inside the booking area ahead of the grid | P3 | After the grid | `tests/venue-page-order.test.ts` |
| Guardrails | Three pages over their script budgets: 17.5 kB is the dictionary's 238 new phrases; My Booking carried all of the arrival module for one function | P3 | Function split out; three budgets raised with the reason (new limitation for the dictionary's cost) | `tests/page-weight.test.ts` |
| Security | Turning off a follow, a plan's payment link, a Make It Happen request or venue demand counted against the same hourly limit as turning on, so withdrawal could be refused | P2 | Only turning on is limited | security tests |
| Security | The error log, alerts and Sentry kept paths holding link secrets (`/plan/`, `/split/`, `/checkin/`, coach and calendar links) | P2 | Stored as `[token]` | `tests/error-log.test.ts` |
| Security | `/split/:token` and `/checkin/:token` were cacheable and sent a referrer | P3 | Private-page headers, one list `PRIVATE_PAGE_SOURCES` | `tests/launch-security.test.ts` |
| Security | A signed-in lookup without a phone told which booking codes exist | P3 | One answer | `tests/booking-phone.test.ts` |
| Security | Court-fill and play-intent routes borrowed other routes' rate-limit names | P3 | Named policies, same numbers | security tests |
| Edge (#41) | The full test suite could never pass: vitest collected the Edge package's `node --test` files | P1 | Excluded from vitest; `tests/edge-package.test.ts` runs them | `tests/edge-package.test.ts` |
| Edge (#40, #41, #49) | Lights or cooling demand could be cut mid-session when a booking was cancelled, a no-show or moved | P1 | A session seen in progress holds its output to its end plus the tail (in memory; a restart forgets it) | `edge/tests/*.test.mjs`, `tests/iot-bridge.test.ts` |
| Access (#48) | `POST /api/checkin` from a booking's QR (also a door credential) returned the whole booking: phone, email, price, payment | P1 | Returns first name, date, time, court, booking code only | `tests/entry-devices.test.ts` |
| Plans (#26) | Plans expired a week after creation, before dates up to 90 days ahead | P1 | Until the day after the last date | `tests/group-plans.test.ts` |
| Plans (#29) | Booking before suggesting a court made the booking impossible to share | P1 | Links the organiser's one matching booking | `tests/group-plans.test.ts` |
| Edge (#41) | Gateway clock drift could light the wrong hour | P2 | Cloud `Date` within two minutes or nothing sent | edge tests |
| Edge (#41) | Configuration file accepted when writable by others or owned by the service | P2 | Refused | edge tests |
| Access (#48) | An entry key admitted at any door of the venue | P2 | Keys can be bound to one door (migration 0460) | `tests/entry-devices.test.ts` |
| Access (#47/#48) | Two separate entry clients with different variables, parsers and results | P2 | One client, observe and admit modes | `edge/tests/access.test.mjs` |
| Plans (#32) | Restart offered but refused for a moved booking | P2 | Allowed when the booking no longer stands as shown | `tests/group-plans.test.ts` |
| Plans (#27) | A poll closed without a date was stuck | P2 | Date can still be chosen; close step removed | `tests/group-plans.test.ts` |
| Plans (#25) | Arrival pins unchecked (swapped coordinates published) | P2 | Refused outside the country or over 2 km from the venue | venue arrival tests |
| Plans (#35) | No way back to a lost plan link | P2 | `/my-plans` lists organised and followed plans | plan tests |
| Play (#38) | Fill My Empty Courts counted start times, not unused court-hours, and could price from a coached lane | P2 | Rebuilt on the booking board's availability | `tests/court-fill.test.ts` (PGlite and PostgreSQL 19) |
| Play (#37) | A parallel matchmaking system contrary to ADR 0016 | P2 | Removed | — |
| Play (#39) | Demo untranslated; its own test file broken | P3 | Translated, fixed, extended | `tests/for-venues-sales.test.tsx` |
| Play (#36) | Make It Happen ignored the area and budget asked for, when signed in | P3 | Uses the request's values | `tests/play-intents.test.ts` |
| Screens (rendered review) | Reports' liabilities list scrolled sideways at 390 px; its `<dl>` was invalid | P2 | Wrapping `dt`/`dd` rows | report component tests; measured live |
| Screens | Fill My Empty Courts' review opened below a long list, off screen | P2 | Opens inside the chosen row, focus moved in | `tests/components/court-fill-panel.test.tsx` |
| Screens | Group plan: "1 players", sharing at the bottom, *Book this court* a text link under a filled secondary action | P2 | Plurals, sharing at the top, emphasis corrected | `tests/components/group-plan-panel.test.tsx`, `tests/uat/group-plans.uat.ts` |
| Screens | Contrast short on the home page's Make It Happen link, the games empty text, the emerald pay and freeze buttons, pass labels, API code chips | P2 | Tokens or a darker shade | axe on the rendered pages |
| Screens | Make It Happen nested a `<main>`; its form hid the results on a phone | P3 | `div`; the form folds into a summary | axe on the rendered page |
| Screens | My Booking repeated the lookup over a shown booking; a failed link said "check the code and phone" when nothing was typed | P3 | Lookup folds; own message (the server's answer is unchanged) | `tests/my-booking-server.test.tsx`, `tests/uat/round8.uat.ts` |
| Screens | ISO dates and audit wording in Reports and the operational review | P3 | Written dates; plain notes | report component tests |
| Screens | Tap targets under 44 px (Book again, Booking as → Change, My plans' links) | P3 | `min-h-11` | `tests/components/tap-targets.test.tsx` |
| Screens | Tables that scroll inside a box cannot be reached by keyboard; schedule cells named unlike their count; grey staff labels short of contrast | P3 | Not fixed: shared change across many staff files | B187, B188, B189 |
| Release check | Eight acceptance scenarios and two component tests were left on what #1 (report folds), #23 (S38 lookup) and the screen review (wording) changed, so the release check could not pass | P2 | Scenarios open the folds and the emailed link; tests assert the current wording; nothing loosened | `tests/uat/*.uat.ts`, `tests/components/demand-report.test.tsx`, `tests/components/interactive-venue-demo.test.tsx` |
| Release check (#23) | A child booked at the counter on a guardian's number without an email cannot be opened by the guardian: no link, not on the account | P3 | Not changed: the owner's decision (D19) | B190 |
| Defects (#15) | The phone bottom bar never showed on Safari 15.4–16.3 (media range syntax) | P2 | `min-`/`max-` media queries | design-system CSS test |
| Defects (#5) | Removing a company account's booker checked the phone before staff access and logged the request body | P2 | Access checked first; only the account id logged | `tests/booking-phone.test.ts` |
| Defects (#3) | B160 fix refused any hours change that opened late minutes on an outage's last day | P3 | Those minutes stay closed for the outage; refused only if a booking or claim holds them | `tests/date-hours.test.ts` |
| Defects (S40) | A guardian holding both sides of a match was told about one side, their other child's name shortened | P3 | Both own players named in full; others shortened | `tests/leagues*.test.ts` |
| Defects (#4) | The ladder offered same-account challenges the server refuses | P3 | Marked `LD_SHARED_ACCOUNT` | ladder tests |
| Defects (#17) | Verified-number check ran per booking row (N+1) | P3 | Once per consent | marketing segment tests |
| Defects (#19) | Home page featured the cheapest day pass, not necessarily the right one | P3 | Count and lowest price, link to compare | day-pass test |

## Tests executed

| Date | Commit | What | Result |
| --- | --- | --- | --- |
| 15 Dec 2026 | integration after merges | `tsc --noEmit`, `eslint . --max-warnings 0`, `tests/docs.test.ts` | Typecheck one error, lint three warnings, documentation three failures (five routes not in the HTTP reference, a stale feature-status count); all fixed, then all pass |
| 15 Dec 2026 | integration after merges (`1ce6e03`), before any review | Full PGlite suite (`npx vitest run`) | 9,550 passed, 43 failed, 15 skipped, plus 17 Edge `node --test` files wrongly collected by vitest. The 43 failures were in 34 files of guardrail and other areas' tests the PRs broke (route classes, staff branches, announcements, field names, date words, page weight, three migration-upgrade tests, security headers, the venue page's order, the site's name in phrases): none of the PRs had run the full suite |
| 15 Dec 2026 | after the defects, play, Edge, access and plans corrections (`ce8f1e7`) | The 34 files again | 24 failures in 20 files remain; assigned to a fixer (guardrails), the reporting and the money reviewers |
| 15 Dec 2026 | after all area, guardrail and security corrections (`81871d9`) | The failing files again, plus each area's own tests | All pass (each reviewer's counts are in its section of the findings); the full suite follows |
| 15 Dec 2026 | `81871d9` | Full PGlite suite (`npx vitest run`, includes the Edge package through `tests/edge-package.test.ts`) | 9,632 passed, 1 failed, 15 skipped (PostgreSQL-only). The failure: the demo's phrases carried *20%*, which the sales pages' no-figures rule forbids (`tests/guide-public.test.ts`); reworded in four languages, then 70 of 70 in that file and its neighbours |
| 15 Dec 2026 | integration after merges | Edge package `node --test` (`edge/`, `edge/access/`) | 70 of 70, 5 of 5 (the `edge/access/` package was later folded into `edge/`) |
| 15 Dec 2026 | `f33ebec` | Full release check, `node scripts/verify.mjs release --pg docker` | Failed. Typecheck, lint, documentation (216 of 216), build and browser tests (21 of 21) passed; PGlite 9,635 passed, 2 failed, 15 skipped; PostgreSQL 19 9,652 passed, 2 failed; acceptance scenarios 105 of 113. None a product defect: two component tests asserted wording the review had changed (the demand note, the demo's offer button); six scenarios read report sections that #1 folds (they now open them, as a manager taps them); two opened a booking by code and phone, which S38 makes a lookup only (they now open it from its emailed link). The second of those found B190 |
| 15 Dec 2026 | `52e3308` | Full release check, `node scripts/verify.mjs release --pg docker`, on the AI VM with PostgreSQL 19 in a throwaway container | Passed, 6,452 seconds: typecheck, lint, documentation (216 of 216), PGlite 9,637 passed and 15 skipped (PostgreSQL-only), PostgreSQL 19 9,654 of 9,654, build, browser tests 21 of 21, acceptance scenarios 113 of 113. Recorded in [testing](../development/testing.md) (`3cafbeb`); build SHA-256 `22708aaf…f2ec`. Not CI, not a staging or production deployment, and no provider exercised |

## Decisions for the owner

Collected as the review finds them; each says what the default is meanwhile.

| # | Decision | Default meanwhile |
| --- | --- | --- |
| D1 | B175: only the friend's own yes adds them to a pair (adults; children only through an agreed group) | As built |
| D2 | B156: ladder challenges and forfeit reports between two places held by one account are refused, not arranged by the venue | Refused |
| D3 | B160: late minutes newly opened on an outage's last day stay closed for the outage (the PR refused the hours change instead) | Kept closed; refused only if a booking or claim holds them |
| D5 | Whether players may be paired directly outside an open game (#37, removed). Reinstating it needs ADR 0016 amended first | Removed; open games and Make It Happen only |
| D6 | How many times a Fill My Empty Courts code can be used, and its thresholds and demand bands (not privacy-reviewed) | Once per free court at approval; the PR's thresholds |
| D7 | Lights during a cloud outage: Edge holds outputs as they are but never switches on from a cached schedule, so a session starting during an outage needs the local switch (alternative: an on-only offline schedule) | Hold; never switch on offline |
| D8 | Payment share on a plan link shows the organiser's first name and the share amount to anyone with the link once turned on | As built (same as pasting the split link) |
| D9 | A group plan lasts until the day after its last date (at least a week); it holds no names | As built |
| D10 | A door admission recorded but not passed (door failure) gives nothing back automatically: a pass entry, a day pass's day or a travel visit stays used; recommended a staff undo within minutes, once, logged | Venue settles at the desk |
| D11 | A suspended venue's door still admits (suspension blocks writes only) | Unchanged |
| D12 | An occupancy key reads the whole venue's court times (no personal data); a key bound to one gateway needs a new key type | Unchanged |
| D13 | B169: seven days' notice before changed renewal benefits apply, for every change alike (changes ADR 0071's rule) | As built |
| D14 | S38: code and phone no longer manage a booking on any route; a guest without an email who lost the link can only ask the venue | Conservative reading kept |
| D15 | Migration 0413 keeps the code customers already get where two shared a name (the PR would have refused the upgrade) | As corrected |
| D16 | Reports: lapsed unpaid holds counted apart from cancellations; a running hold still counts as booked; opportunity thresholds are starting values | As built |
| D17 | Customer and staff screens stay light under a dark preference ([design system](../development/design-system.md#dark-mode)); the rendered review found no screen half dark | Light only |
| D18 | B188: the schedule's shared-court cells keep their deliberate accessible name (OPS-13) rather than the visible count | Unchanged |
| D19 | B190: whether a counter booking naming a guardian's child, made on their number without an email, counts as on the guardian's account (so they may open it and its door code) | Not on it (S38 as built); the guardian asks the venue |
| D4 | B153: staff send a customer's phone in a request header, not the address | As built |

## External verification still required

Nothing in this integration has been checked against a real payment
provider, WhatsApp, email or SMS service, or on real venue equipment.
