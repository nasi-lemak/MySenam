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
| State | All 48 non-superseded pull requests merged; typecheck, lint and documentation checks pass; independent review by area under way |
| Next action | Review and correct each area (below), merge the corrections, run the full release check, record it |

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
| #1 | Reporting accuracy, accessible charts and venue intelligence | `chatgpt/venue-reporting-intelligence` at `35f151ce` | release `1fbc785` | Reporting | Merged | Pending review |
| #2 | Draft: booking-price consistency, grid accessibility and league email privacy | `chatgpt/product-correctness-round1` at `31c45433` | release `1fbc785` | Booking and money | Merged | Pending review |
| #3 | Draft: prevent overlapping special hours and new outage gaps (B159/B160) | `chatgpt/hours-safety-round2` at `2bf1442e` | release `1fbc785` | Defects and workflow | Merged | Corrected: the venue save checked hours on every edit, now only when hours change; late minutes opened on an outage's last day stay closed for the outage instead of refusing the change (owner decision D3) |
| #4 | Draft: prevent same-account competition forfeits and conflicted captaincies (B156) | `chatgpt/competition-fairness-round3` at `8488bbf3` | release `1fbc785` | Defects and workflow | Merged | Corrected: the ladder still offered challenges the server refuses; now marked as a shared account |
| #5 | Draft: remove customer phone numbers from staff request URLs (B153) | `chatgpt/staff-phone-privacy-round4` at `a33677d6` | release `1fbc785` | Defects and workflow | Merged | Corrected: booker removal checked the phone before staff access and logged the raw body; seven tests still read the phone from the address |
| #6 | Draft: prevent expired booking attempts allocating again (B154) | `chatgpt/expired-booking-attempts-b154` at `def0d9b1` | release `1fbc785` | Booking and money | Merged | Pending review |
| #7 | Draft: venue managers reconcile interrupted booking requests individually (B150) | `chatgpt/interrupted-booking-manager-review-b150` at `8aa11401` | release `1fbc785` | Booking and money | Merged | Pending review |
| #8 | Draft: explicit friend consent and held invitation expiry (B175/B176) | `chatgpt/pair-invitation-consent-expiry-b175-b176` at `64fdd6d6` | release `1fbc785` | Defects and workflow | Merged | Accepted (documentation tidied) |
| #9 | Draft: preserve the sold lighting threshold on booking receipts (B165) | `chatgpt/booking-lights-receipt-snapshot-b165` at `8c19e97c` | release `1fbc785` | Booking and money | Merged | Pending review |
| #10 | Draft: historical and immediate counter refund visibility (B158) | `chatgpt/counter-refund-visibility-b158` at `3b18d429` | release `1fbc785` | Booking and money | Merged | Pending review |
| #11 | Draft: prevent overlapping branch promo names atomically (B163) | `chatgpt/atomic-branch-promo-names-b163` at `54bec358` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Pending review |
| #12 | Draft: extend weekly price ceilings to concessions and any-court bookings (B163) | `chatgpt/weekly-preview-price-ceilings-b163` at `72163fe2` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Pending review |
| #13 | Draft: distinguish resumed billing schedules from overdue membership renewals (B168) | `chatgpt/resumed-membership-billing-b168` at `b1182988` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Pending review |
| #14 | Draft: find the first publicly bookable board start on venue cards (B164) | `chatgpt/next-free-card-accuracy-b164` at `03413df6` | release `1fbc785` | Booking and money | Merged | Pending review |
| #15 | Draft: keep mobile navigation clear of booking controls on legacy browsers (B167) | `chatgpt/bottom-nav-legacy-b167` at `c5343861` | release `1fbc785` | Defects and workflow | Merged | Corrected (P2): range media queries hid the bottom bar on Safari 15.4–16.3; rewritten as min-/max- queries |
| #16 | Draft: invite previous players to the first game of a weekly repeat (B166) | `chatgpt/weekly-organise-again-b166` at `1f60f369` | release `1fbc785` | Defects and workflow | Merged | Accepted |
| #17 | Draft: match anonymous marketing visits by verified phone (B173) | `chatgpt/b173-verified-phone-segments` at `8bddda29` | release `1fbc785` | Defects and workflow | Merged | Corrected: the verified-number check ran per booking row; now once per consent, within the venue only |
| #18 | Draft: refresh cleared recent searches across tabs and test in a browser (B172) | `chatgpt/b172-recent-search-browser` at `0e1dfc04` | release `1fbc785` | Defects and workflow | Merged | Accepted |
| #19 | Draft: discover and select the right day pass (B171) | `chatgpt/b171-day-pass-discovery` at `dd6168cf` | release `1fbc785` | Defects and workflow | Merged | Corrected: the home page featured the cheapest of several day passes; now shows how many and from what price, linking to compare them |
| #20 | Draft: protect changed automatic-renewal benefits with advance notice (B169) | `chatgpt/b169-renewal-notice-protection` at `50a86b0f` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Pending review |
| #21 | Draft: checked promo codes for paid drop-in class places (B161) | `chatgpt/b161-class-promotions` at `dbce375b` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Pending review |
| #22 | Draft: customer-authorized first-time promotions at the counter (B162) | `chatgpt/b162-counter-promo-consent` at `a5f78c6b` | release `1fbc785` | Booking and money | Superseded by #24 (trial merge into #24 changed only documentation lines) | Pending review |
| #23 | Require signed proof for guest booking details and individual cancellation (S38) | `chatgpt/s38-guest-booking-access` at `55490631` | release `1fbc785` | Booking and money | Merged | Pending review |
| #24 | Reconcile promo and membership renewal drafts for joint verification | `chatgpt/promo-renewal-integration` at `4e34bfdc` | release `1fbc785` | Booking and money | Merged | Pending review |
| #25 | Add venue arrival details, shareable search and replacement court discovery | `chatgpt/venue-arrival-and-share-search` at `eceafa99` | release `1fbc785` | Group planning | Merged with the stack tip #54 | Pending review |
| #26 | Add shareable date polls and live court price comparison | `chatgpt/group-planning-vote` at `f2eb680d` | #25 | Group planning | Merged with the stack tip #54 | Pending review |
| #27 | Let organisers finalise a group poll date and find a court | `chatgpt/group-plan-final-date` at `45062380` | #26 | Group planning | Merged with the stack tip #54 | Pending review |
| #28 | Share an exact court and time proposal from a finalised group poll | `chatgpt/group-plan-court-proposal` at `7ec5441f` | #27 | Group planning | Merged with the stack tip #54 | Pending review |
| #29 | Share a confirmed booking's status with the group plan | `chatgpt/group-plan-booking-confirmation` at `9f4ae692` | #28 | Group planning | Merged with the stack tip #54 | Pending review |
| #30 | Add group-plan calendar exports and private game handoff | `chatgpt/group-plan-calendar-game-handoff` at `2dfe4f2e` | #29 | Group planning | Merged with the stack tip #54 | Pending review |
| #31 | Connect group plans to authorised games, payment management and recovery search | `chatgpt/group-plan-game-payment-recovery` at `52b8603e` | #30 | Group planning | Merged with the stack tip #54 | Pending review |
| #32 | Save My Game: recover a cancelled group session on the original plan link | `chatgpt/group-plan-same-link-recovery` at `94f32426` | #31 | Group planning | Merged with the stack tip #54 | Pending review |
| #33 | Save My Game: fresh date polling on the original link | `chatgpt/group-plan-fresh-date-poll` at `07dab7be` | #32 | Group planning | Merged with the stack tip #54 | Pending review |
| #34 | Add opt-in payment-share links to group plans | `chatgpt/group-plan-payment-share` at `38f0e805` | #33 | Group planning | Merged with the stack tip #54 | Pending review |
| #35 | Notify opted-in followers about group plan changes | `chatgpt/group-plan-change-notices` at `05ea9086` | #34 | Group planning | Merged with the stack tip #54 | Pending review |
| #36 | Make It Happen: unified play discovery and private saved requests | `chatgpt/make-it-happen` at `b29d050f` | #35 | Play and venue growth | Merged with the stack tip #54 | Corrected: classes were missing from the results; signed-in players' games were filtered by their profile's area and budget instead of the ones asked for; the page failed when the session lookup threw |
| #37 | Intelligent play matching: mutual opt-in court proposals | `chatgpt/intelligent-play-matching` at `e3db7579` | #36 | Play and venue growth | Merged with the stack tip #54 | Rejected: a second matchmaking system beside open games (its own opt-in, pairings tied to no game and made without a row lock, its own outbox step), against ADR 0016. Library, API, screens, 25 keys and migration 0425 (never released) removed; Make It Happen covers the need through open games' existing filters and suggestions (owner decision D5) |
| #38 | Fill My Empty Courts: consented demand and manager-approved off-peak offers | `chatgpt/fill-empty-courts` at `526725dc` | #37 | Play and venue growth | Merged with the stack tip #54 | Corrected (P2): counted distinct start times, not unused court-hours, so three empty courts showed as one; rewritten on the booking board's availability code (ordinary courts only, 60 bookable minutes, mandatory lights in the price, each court's own peak window, a code usable once per free court, offer history in one query) |
| #39 | Interactive venue demo: browser-only sample booking, front desk and manager | `chatgpt/interactive-venue-demo` at `9f9d56d4` | #38 | Play and venue growth | Merged with the stack tip #54 | Corrected: all text was hard-coded English (now 30 keys in four languages); it broke `tests/for-venues-sales.test.tsx`, so its tests had not run; QR check-in, lights and occupancy added; demo links counted; a test that it makes no network calls and stores nothing |
| #40 | IoT edge bridge: multi-brand court lighting via Home Assistant | `chatgpt/iot-edge-bridge` at `f00f8ad9` | #39 | Edge | Merged with the stack tip #54 | Pending review |
| #41 | Independent MySenam Edge service with native Shelly and MQTT adapters | `chatgpt/edge-native-adapters` at `23cb2bc8` | #40 | Edge | Merged with the stack tip #54 | Pending review |
| #42 | MySenam Edge: venue gateway registration and health monitoring | `chatgpt/edge-health-monitoring` at `0a98a414` | #41 | Edge | Merged with the stack tip #54 | Pending review |
| #43 | MySenam Edge: guided local setup and read-only commissioning | `chatgpt/edge-commissioning` at `fcd8deb7` | #42 | Edge | Merged with the stack tip #54 | Pending review |
| #44 | MySenam Edge: native Modbus TCP industrial lighting adapter | `chatgpt/edge-modbus-tcp` at `e5352503` | #43 | Edge | Merged with the stack tip #54 | Pending review |
| #45 | MySenam Edge: configurable local HTTP/REST lighting adapter | `chatgpt/edge-rest-adapter` at `0d5e4250` | #44 | Edge | Merged with the stack tip #54 | Pending review |
| #46 | MySenam Edge: native BACnet/IP lighting demand adapter | `chatgpt/edge-bacnet` at `1798d930` | #45 | Edge | Merged with the stack tip #54 | Pending review |
| #47 | MySenam Edge: separate online access decision preview and exit scope fix | `chatgpt/edge-access-decision` at `3ed2f301` | #46 | Edge access | Merged separately (sibling of #48 on #46) | Pending review |
| #48 | MySenam Edge: separate local access authorization adapter | `chatgpt/edge-access-authorizer` at `9a1e4168` | #46 | Edge access | Merged with the stack tip #54 | Pending review |
| #49 | MySenam Edge: booking-driven HVAC demand zones | `chatgpt/edge-hvac-demand` at `fbe40104` | #48 | Edge | Merged with the stack tip #54 | Pending review |
| #50 | MySenam Edge: read-only electricity consumption monitoring pilot | `chatgpt/edge-energy-monitoring` at `8eb5257c` | #49 | Edge | Merged with the stack tip #54 | Pending review |
| #51 | MySenam Edge: electricity cost attribution per booking | `chatgpt/edge-energy-cost` at `1cfc55a8` | #50 | Edge | Merged with the stack tip #54 | Pending review |
| #52 | MySenam Edge: privacy-preserving local digital court signage | `chatgpt/edge-digital-signage` at `0691a613` | #51 | Edge | Merged with the stack tip #54 | Pending review |
| #53 | MySenam Edge: signed release installation and rollback pilot | `chatgpt/edge-secure-updates` at `77d6d282` | #52 | Edge | Merged with the stack tip #54 | Pending review |
| #54 | MySenam Edge: resilience tests and hardware commissioning gate | `chatgpt/edge-verification` at `fb7d5365` | #53 | Edge | Merged (stack tip) | Pending review |

## Findings

Defects found by the independent review, with severity (P1 blocks a pilot,
P2 should be fixed before a pilot, P3 later) and what was done. Identifiers
are the known-limitations numbers where one was given.

| Area | Finding | Severity | Correction | Test |
| --- | --- | --- | --- | --- |
| Play (#38) | Fill My Empty Courts counted start times, not unused court-hours, and could price from a coached lane | P2 | Rebuilt on the booking board's availability | `tests/court-fill.test.ts` (PGlite and PostgreSQL 19) |
| Play (#37) | A parallel matchmaking system contrary to ADR 0016 | P2 | Removed | — |
| Play (#39) | Demo untranslated; its own test file broken | P3 | Translated, fixed, extended | `tests/for-venues-sales.test.tsx` |
| Play (#36) | Make It Happen ignored the area and budget asked for, when signed in | P3 | Uses the request's values | `tests/play-intents.test.ts` |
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
| 15 Dec 2026 | integration after merges | Edge package `node --test` (`edge/`, `edge/access/`) | 70 of 70, 5 of 5 |

## Decisions for the owner

Collected as the review finds them; each says what the default is meanwhile.

| # | Decision | Default meanwhile |
| --- | --- | --- |
| D1 | B175: only the friend's own yes adds them to a pair (adults; children only through an agreed group) | As built |
| D2 | B156: ladder challenges and forfeit reports between two places held by one account are refused, not arranged by the venue | Refused |
| D3 | B160: late minutes newly opened on an outage's last day stay closed for the outage (the PR refused the hours change instead) | Kept closed; refused only if a booking or claim holds them |
| D5 | Whether players may be paired directly outside an open game (#37, removed). Reinstating it needs ADR 0016 amended first | Removed; open games and Make It Happen only |
| D6 | How many times a Fill My Empty Courts code can be used, and its thresholds and demand bands (not privacy-reviewed) | Once per free court at approval; the PR's thresholds |
| D4 | B153: staff send a customer's phone in a request header, not the address | As built |

## External verification still required

Nothing in this integration has been checked against a real payment
provider, WhatsApp, email or SMS service, or on real venue equipment.
