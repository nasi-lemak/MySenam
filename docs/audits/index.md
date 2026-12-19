# Audits

Dated assessments of MySenam: what was found at one point in time. An audit is
never rewritten to match later code; where its findings stand now is tracked
here, and accepted work is carried to the [roadmap](../roadmap/roadmap.md) or
[known limitations](../roadmap/known-limitations.md), which are maintained.

| Audit | Date | What it covered |
| ----- | ---- | --------------- |
| [Usability review](usability-review-2026-12-19.md) | 19 December 2026 | Everyday use by a customer, front desk staff and an owner on `claude/preview-recruitment`: hidden actions, navigation, needless steps, inconsistent controls and recovery; what was fixed (EP, ES, EO) and what is recorded (B258, B260 to B265, roadmap) |
| [Commercial readiness: recruitment and game-share money](commercial-readiness-2026-12-18.md) | 18 December 2026 | The drafts #113 to #138 put together on `claude/preview-recruitment`: what is live and what is staged, the money findings (G, P, R, U), what was fixed and how it was checked, the owner's decisions and the activation blockers |
| [Reconciliation of the draft stack](draft-reconciliation-2026-12-16.md) | 16 December 2026 | The ChatGPT drafts #56 to #94 put on the released code on the preview branch `claude/preview-stack`, not reviewed and not release-checked: which design was kept where they differ, the renumbered migrations, phrases, adapted tests and open problems |
| [Post-integration refinement](refinement-2026-12-15.md) | 15 December 2026 | The owner's nineteen decisions after the integration, the workstreams that carry them out, the staging walk of build `3cafbeb`, findings, tests and what is left for the owner |
| [Integration of the draft pull requests](pr-integration-2026-12-15.md) | 15 December 2026 | The 54 draft pull requests opened against release `1fbc785`: their dependency graph, what was merged, superseded or rejected, an independent review of each area, the corrections, and the tests run; maintained while the integration runs |
| [Product redesign](product-redesign-2026-12-10.md) | 10 December 2026 | Six investigators used every persona's journeys at phone, tablet and desktop size on the staging build, measured the design system, accessibility, speed and languages, and tested permissions over HTTP; the product assessed, a target structure chosen, 143 findings and 10 owner decisions; what the same change built ([where it stands](#product-redesign-10-december-2026)) |
| [Mobile speed and accessibility](mobile-speed-and-accessibility-2026-11-25.md) | 25 November 2026 | The home page, a venue's booking page through to the pay step, My Booking and the staff day list, measured in a throttled Chromium as a mid-range phone on Malaysian mobile data (a lab measurement, not a real phone) and checked with axe-core and by keyboard; what was fixed, before and after ([where it stands](#mobile-speed-and-accessibility-25-november-2026)) |
| [Business-process audit](findings-register-2026-11-06.md) | 6 November 2026 | Eight auditors read the whole product as a venue platform should behave: 149 workflows, 140 findings, 59 owner decisions; the fix round that followed and what it left ([record documents](#business-process-audit-6-november-2026)) |
| [Operations audit](operations-2026-10-28.md) | 28 October 2026 | Operating a venue without support, the customer's and staff's flows, and money, security and concurrency, walked in the production build; 50 findings |
| [Documentation audit](documentation-2026-10-24.md) | 24 October 2026 | This reorganisation: research and audits into `docs/`, programmes split into tournaments and matchmaking, conventions, discrepancies found |
| [Launch audit](launch-2026-10-23.md) | 23 October 2026 | The research's 28 market gaps, where each stood after the launch batches, and what was still open |
| [Documentation audit](documentation-2026-10-22.md) | 22 October 2026 | The README split into `docs/`; the feature-status matrix, known limitations, decision records and documentation checks created |
| [Product audit](../research/go-to-market/product-audit.md) | 18 October 2026 | What the code did, written for the go-to-market research (kept with that research) |

Earlier audits of defects (the S, B and M identifiers) are tracked, fixed or
open, in [known limitations](../roadmap/known-limitations.md).

## Product redesign, 10 December 2026

Where the findings of the [product redesign audit](product-redesign-2026-12-10.md) stand. Filled in by the change
that made the audit; findings not built there are carried to the [roadmap](../roadmap/roadmap.md) (structure and
features) or [known limitations](../roadmap/known-limitations.md) (defects).

| Finding | Status |
| ------- | ------ |
| The component layer and design rules (SYS-D1, SYS-A12) | Built: `src/components/ui/`, [design system](../development/design-system.md), ADR 0101 |
| Privacy: a child's name the rule cannot shorten (FAM-01), withdrawn entrants and fees in public answers (FAM-03, FAM-26), the coach's link and feed (FAM-04, FAM-24, FAM-17, FAM-22) | Built: names fail closed for declared minors (`tests/public-names.test.ts`); the feed has its own secret and no booking codes (`tests/coach-feed-secret.test.ts`); D-1 and D-6 stay the owner's. Codes in the coach's emails removed too (S37, `tests/coach-email-no-code.test.ts`) |
| Staff safety: voids need a give-back choice (OPS-15), another venue's code answered 404 (OPS-17), every admin handler checks a session (OPS-16), assistant tools name their staff action (OPS-18) | Built (`tests/admin-handlers-check-session.test.ts`, `tests/mcp-writing-tools.test.ts`); routes by booking id are S39 |
| Booking: a repeat request books once (DSC-01), a failed request keeps the form (DSC-07, DSC-08), how it was paid (FAM-05), series totals (FAM-20), the lesson's price first (FAM-14), focus and Escape (SYS-A5, SYS-A9), the grid's nouns and legend (DSC-09, DSC-21, COM-11, DSC-23) | Built (`tests/booking-attempts.test.ts`, `tests/components/booking-sheet-safety.test.tsx`, `tests/components/coach-booking-price.test.tsx`); B124, B125 |
| Discovery: prices per activity (DSC-02, D-3), the chosen activity scopes the front page (DSC-03, D-2), choices kept in links (DSC-04, DSC-05, DSC-17), defaults (DSC-11), *Your usual* after the search (DSC-06), the venue page's offer, *Play here* and sharing (DSC-14, COM-08), nouns (DSC-09, COM-05), empty search causes (DSC-16), DSC-18, SYS-L2, SYS-A3, SYS-A4 | Built ([ADR 0096](../architecture/decisions/0096-the-front-page-offers-four-ways-in-from-real-inventory.md) amended; `tests/activity-prices.test.ts`, `tests/search-why.test.ts`, `tests/components/home-venues.test.tsx`); B128 |
| Play: counts and games in the database (PLY-04, B121), *Your competitions* (PLY-01, PLY-17), answers owed (PLY-02), *Waiting on others* (PLY-05), hosting without a booking (PLY-03), PLY-08 to PLY-12, PLY-14 to PLY-16, the level notice (DSC-13) | Built (`tests/open-game-counts.test.ts`, `tests/play-dashboard.test.ts`, `tests/components/tell-me-when.test.tsx`); PLY-03 through search is B127; B126 |
| *You*: the account hub (DSC-12, FAM-16, COM-09), who, what and how paid (FAM-10), cancelling says what happens (FAM-07, PLY-06, PLY-07), money refreshed and receipts (FAM-08, FAM-09, FAM-11, FAM-12), fewer requests (FAM-15, SYS-P2, SYS-P3), entry defaults (FAM-13, FAM-18, FAM-19), sign-in errors (SYS-A1, SYS-A8, SYS-A10) | Built (`tests/components/account-hub.test.tsx`, `tests/components/sign-in-errors.test.tsx`, `tests/account-summary.test.ts`); B132, B133, B136 |
| Staff: *Today* (OPS-1, OPS-2, SYS-D9), five areas (OPS-3, first phase), panels in view (OPS-5), blocks over bookings (OPS-6), busy, sizes and names (OPS-10, OPS-11, OPS-13, SYS-A7, SYS-A13, SYS-A14, SYS-D8), the desk's read-only fields (OPS-7), competition links (OPS-8), what the counter sells (OPS-14), wording (OPS-19), settings by relevance (COM-03, OPS-4), tabs loaded when opened (SYS-P1, part of B95) | Built (`tests/components/today-overview.test.tsx`, `tests/block-over-booking.test.ts`, `tests/dashboard-areas.test.ts`, `tests/dashboard-split.test.ts`, `tests/components/more-settings.test.tsx`); SYS-L3 in part (B131); COM-04 in the roadmap; B130 |
| Commercial: pricing says only what is set (COM-01), payments not promised (COM-02), the business-type result on a phone (COM-10), gym renewals (COM-12), Tamil (COM-13), the offer at going live (COM-14), the demo (COM-06, COM-07, FAM-06, DSC-10's demo part) | Built (`tests/for-venues-sales.test.tsx`, `tests/guide-public.test.ts`, `tests/demo-marketplace.test.ts`, `tests/components/go-live-offer.test.tsx`); B134, B135 |
| Checked on the merged build (10 December 2026: a local production build, synthetic data, headless Chromium, one run each) | axe (WCAG 2.0, 2.1 and 2.2 A and AA rules) on the front page, a venue's page, search, pricing, listing a venue, sign-in, Play, the account, *My Booking* and the dashboard as manager and desk, on a desktop and a phone: no violations (before: a contrast failure on sign-in and four on the dashboard, 26 targets under 24 px on the day list). The dashboard's first-load script 1.39 MB → 1.12 MB as the build reports it. Layout shift before and after: B137. Not checked on a real phone, a slow network or with a screen reader |
| Built in phase 2 (11 December 2026) | The staff booking sheet for walk-ins (OPS-9, `tests/components/walk-in-sheet.test.tsx`); *Your agenda* with clashes marked (PLY-13, `tests/agenda.test.ts`, `tests/agenda-reads.test.ts`); classes and coaching as a destination and search by venue (DSC-24, DSC-15 without the map, `tests/coach-finder.test.ts`, `tests/components/classes-coaching.test.tsx`, `tests/components/search-by-venue.test.tsx`); one setup plan (COM-04, `tests/setup-plan-agreement.test.ts`); every native `confirm()` and `prompt()` replaced by the page's own dialogs (SYS-A6, `tests/no-native-dialogs-customer.test.ts`, `tests/no-native-dialogs-admin-a.test.ts`, `tests/no-native-dialogs-admin-b.test.ts`) and results announced on those screens and on every customer screen (SYS-A2 in part, `tests/announced-results-customer.test.ts`, `tests/components/announced-results.test.tsx`); the staff dashboard's Malay and Chinese, and the customer's Malay, fetched only when a page is in them, and a script budget for the main routes held without a build (SYS-P1, B95, B96, `tests/page-weight.test.ts`); S39, B124 in part, B125 to B128, B130 to B133, B135, B136 and B138 fixed ([known limitations](../roadmap/known-limitations.md#fixed-since-the-audit)) |
| Not built | OPS-12, COM-15, the map beside search (D-10), a calendar feed of the agenda, and the section moves: [roadmap](../roadmap/roadmap.md); FAM-02 and D-1 to D-10 (those not made): the owner's; the remaining P3 polish stays in the audit's register; defects found in phase 2: S41, B139, B140 to B149 and the rest of B124 are fixed, under [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit); B156, found while fixing B149, is open in [known limitations](../roadmap/known-limitations.md#booking-and-availability-b) |

## Mobile speed and accessibility, 25 November 2026

Where the findings of the [mobile audit](mobile-speed-and-accessibility-2026-11-25.md)
stand, on the day it was written.

| Finding | Status |
| ------- | ------ |
| Every page carried all four customer dictionaries (544 kB compressed) | Fixed: Malay, Chinese and Tamil come only to a page in that language (B96, 11 December 2026); not measured again on a build |
| The venue booking page carried the staff dashboard's dictionaries (623 kB) | Fixed: the counter's picker loads when the counter uses it |
| Requests on load not needed (who is signed in asked twice, the footer prefetched, a guest's passes, credit and passes one after the other, the dashboard's role asked twice) | Fixed; the last, *My Booking* drawn in the browser, by drawing it on the server (B98, 11 December 2026); not measured again on a build |
| The staff dashboard's weight on a tablet | Fixed in the code: each tab is loaded when opened, and the staff dictionaries' Malay or Chinese only when the dashboard is read in it (B95, 10 and 11 December 2026); not measured again on a build |
| Date strip named apart from what it shows; a filter link with `aria-pressed`; grey text under 4.5:1 | Fixed |
| The grid's cells named by price only; the keyboard left in the grid after choosing a slot; no visible focus on the form's fields | Fixed; taken cells named by their symbol (B99) |
| Tap targets under 44 px on the phone | Fixed: the booking path's are 44 px; the staff dashboard's are 44 px on a touch screen, measured on a build on 11 December 2026 with `scripts/measure-staff-targets.mjs` (B97, under *fixed since the audit* in [known limitations](../roadmap/known-limitations.md#fixed-since-the-audit)) |
| Measured only in a lab, never on a real phone or network | Open: [gaps in verification](../roadmap/known-limitations.md#gaps-in-verification-and-documentation) |

## Business-process audit, 6 November 2026

An independent review of MySenam at commit
`2aabdd406626c9f1bdbd32e65addf599d0751c6f` (the end of round 13), by eight
auditors (A to H) working read-only with scratch repro tests: the marketplace
lifecycle and permissions, court reservations, money, memberships and passes,
classes and safety, competitions and messaging, communications and privacy, and
adversarial sequences across modules. No real provider was called and no browser was
walked. It found 140 findings (19 P1, 71 P2, 50 P3; no P0), listed 149
workflows, and put 59 questions to the owner. A fix round of eleven workers then
changed the code ([ADRs 0053 to 0063](../architecture/decisions/)); the
validation of the integration branch is in
[testing](../development/testing.md#release-records).

| Record | What it holds |
| ------ | ------------- |
| [Findings register](findings-register-2026-11-06.md) and its [second half](findings-register-2026-11-06-e-to-h.md) | Every finding once, with evidence, cause, recommendation and status |
| [Remediation roadmap](remediation-roadmap-2026-11-06.md) | What is open, in the order it matters, the owner decisions that gate it, the integrations still to verify, and a controlled-pilot recommendation |
| [Post-audit hardening round, 7 November 2026](hardening-2026-11-07.md) | The bounded round that followed: baseline, what happened to each remaining finding, severity changes, decisions built, the restricted-pilot policy for a venue exit; the [pilot readiness assessment](../operations/pilot-readiness-2026-11-07.md) |
| [Final operational hardening, 7 November 2026](final-operational-hardening-2026-11-07.md) | The three last operational defects (security mail dropped by the daily limit, no refund task for a customer's counter-paid cancellation, production without working email), the tournament-day timeout, and what is still unverified against real providers |
| [Final bounded housekeeping, 9 November 2026](final-bounded-housekeeping-2026-11-09.md) | Recording refunds for cancellations from before money owed back was written down, the owners' daily refund summary and email on *System health*, a stale limitation corrected, and the mark-unpaid and cheaper-coach questions traced for the owner |
| [Business-process inventory](business-process-inventory-2026-11-06.md) | 149 workflows, who starts them, and how far the audit followed each |
| [Cross-domain consistency matrix](cross-domain-consistency-2026-11-06.md) | The same concept in two places, and whether they differ |
| [State transitions and recovery](state-transitions-and-recovery-2026-11-06.md) | Each long-lived object as a state machine, where something strands, and who recovers it |
| [Business decisions](business-decisions-2026-11-06.md) | The 59 questions with a business answer, the recommended default, and (at the end) which were built |

The earlier records keep their baseline text and end with a *status after the fix
round*. Open items are tracked in [known limitations](../roadmap/known-limitations.md#business-process-audit-6-november-2026-open-items)
(fixed ones under [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit)),
and the deferred and proposed work in the [roadmap](../roadmap/roadmap.md).

Where the findings stand (identifiers are the auditors': A to H, then the number):

| Domain | Findings | Fixed | Partly | Open for a decision | Open |
| ------ | -------- | ----- | ------ | ------------------- | ---- |
| A Marketplace lifecycle, tenancy and permissions | 15 | 9 | 1 | 2 | 3 |
| B Court reservations | 16 | 9 | 2 | 2 | 3 |
| C Money | 19 | 11 | 1 | 5 | 2 |
| D Memberships, passes, prices and standing | 24 | 7 | 1 | 6 | 10 |
| E Classes, coaching, venue operations and safety | 19 | 11 | 1 | 1 | 6 |
| F Competitions, matchmaking and messaging | 14 | 7 | 2 | 1 | 4 |
| G Communications, reports, privacy and the scheduler | 20 | 15 | 1 | 0 | 4 |
| H Adversarial sequences across modules | 13 | 8 | 1 | 3 | 1 |
| **All** | **140** | **77** | **10** | **20** | **33** |

"Fixed" means changed with a regression test and a decision record, tested against
stand-ins where a provider is involved: it is not a live check. The one P1 not fixed is
C2 (the e-invoice of stored-credit sales), a tax adviser's question. Of the 59
decisions, 19 were built as recommended, 13 in part, and 27 remain for the owner.

## Operations audit, 28 October 2026

Where each finding of the [operations audit](operations-2026-10-28.md) stands
after round 8 (28 October 2026). Numbers are the register's defect
identifiers.

| Finding | Status |
| ------- | ------ |
| X1-1: Cancelling a booking paid at the counter writes a full cash refund with no choice, no record of the payout, and the front desk can do it for any booking | Fixed: M22 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X1-2: Passes, memberships, credit top-ups and competition fees sold at the counter record no payment method; there is no cash-up for a shift | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-3: Staff cannot correct a booking's name, phone number or email | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-4: Closing a day, cancelling a class, blocking a court and keeping a hire deposit are missing from the staff activity log | Fixed: S28 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X1-5: Front desk is shown manager-only controls everywhere, then refused | Fixed in round 9: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-6: The schedule's "day to the minute" lists yesterday's and tomorrow's bookings as zero-minute entries | Fixed: B51 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X1-7: Membership, pass, receipt and voucher lists show the newest N with no search, so older records cannot be acted on | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-8: Reports and the accountant's exports offer only "last 30 days", "this month" and "last 3 months" | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) (a custom range already existed; *last month* added) |
| X1-9: No way to start a booking from the dashboard; clicking a free schedule cell blocks the court instead | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-10: Staff cannot cancel or move a weekly series as a whole | Fixed: the weeks left cancelled together (round 8) and moved together (round 9): [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-11: Staff are not alerted when customers cancel or change online | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-12: Classes and tournaments cannot be edited after they are set up, only cancelled | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-13: Opening hours and prices cannot be changed from a future date | Fixed in round 9: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-14: Staff accounts: a branch manager cannot add or remove desk staff; passwords are set by the manager with no invitation | Fixed in round 9: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-15: A new branch cannot copy an existing branch's set-up | Fixed in round 9: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-16: Draft-period test bookings stay in the books after going live | Fixed in round 9: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-17: No manager price adjustment or complimentary booking | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-18: The day list has no filters and hides its actions at laptop width | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X1-19: Counter memberships and passes are priced freely by the desk, not from the venue's plans | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-1: Sign-in sends people to another site: open redirect through `?next=` (and text injection through `?error=`) | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-2: A waiting-list place claimed at a venue that holds unpaid bookings is said to be "payable at the counter", and is let go | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-3: After a failed or abandoned online payment, a held booking is said to "still stand: pay at the counter" | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-4: The account page shows a held booking as "Confirmed (pay at counter)", with no way to pay, move or split it | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-5: A wrong promo code is found out only after the booking is made at full price | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-6: On a phone, the booking form covers the grid and hides its own errors; the Book button comes before what is still to be chosen | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-7: A 502 or an HTML error page shows "Unexpected token '<' … is not valid JSON" to customers and staff, in English | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-8: Emails and pages send customers to My Booking without their booking: the code and phone are typed again every time | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-9: A guest cannot leave a waiting list, and nobody can turn an offer down | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-10: "Please call the venue", with no venue number on the page that says it | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-11: Past the cancellation cutoff a customer cannot even give the court back | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number); whether it starts on is with the owner |
| X2-12: A booking made as a guest never reaches the account made later with the same email | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-13: The staff dashboard has no addresses: a reload, the Back button or a link always lands on Bookings | Partly: tab, day and venue in the address; no links to a section inside *Venue details* |
| X2-14: The front desk's day list and court schedule never refresh themselves | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-15: On a laptop the bookings table hides its actions; rows are by court, not by time | Done: the actions are in a menu that fits a laptop and the list filters; rows are in time order, then by court (`tests/series-moves.test.ts`) |
| X2-16: Dates are printed as `2026-10-31` in the booking form, confirmation, My Booking, account and emails | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) (no year shown) |
| X2-17: The booking confirmation, waiting-list and class dialogs are not dialogs to a keyboard or screen reader | Fixed: one dialog for all; the grid's free cells named by row, time and price and its hint text darker since the [mobile audit](mobile-speed-and-accessibility-2026-11-25.md); taken cells still named by their symbol (B99) |
| X2-18: Staff forms labelled by placeholder only | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X2-19: Enrolling in a class ends without a way to pay online | Fixed: [resolved without a number](../roadmap/known-limitations.md#resolved-limitations-without-a-number) |
| X3-1: Erasing an account cancels its paid upcoming bookings with no refund, nothing owed back and no credit note | Fixed: M24 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-2: Voiding a pass, or a membership without "money back", issues a full credit note though nothing is refunded and entries were used | Fixed: M25 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-3: A booking cancelled after its account invoice is issued stays on the invoice at full price, with no credit note; the account's "owing" figure disagrees with the invoice | Fixed: M26 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-4: A tournament takes more entries than `maxEntries` when people enter at once (`enterAs` runs outside any transaction) | Fixed: B53 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-5: The install's two-factor requirement is bypassed through public routes that act as the counter | Fixed: S26 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-6: Money a venue keeps from late cancellations is missing from the period report's revenue and tax, which then disagree with the sales journal | Fixed: M27 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-7: A venue's staff calendar feed is a plaintext bearer token that never expires (every other link is hashed) | Fixed: S27 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-8: Booking names and emails have no length bound | Fixed: B48 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-9: Eighteen routes answer 500 to a JSON body of `null` | Fixed: B49 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-10: A customer's data export leaves out the details they gave for their own e-invoice | Fixed: the export carries the e-invoice details given (`tests/einvoice-retention.test.ts`) |
| X3-11: The refund date given to customers is a UTC date, a day early for refunds noted between 00:00 and 08:00 in Malaysia | Fixed: B50 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |
| X3-12: Splitting a booking races: two first splits at once give a 500, and re-splitting can change the share after a friend has paid | Fixed: B54 in [fixed since the audit](../roadmap/known-limitations.md#fixed-since-the-audit) |

## Launch audit, 23 October 2026

Where each item the [launch audit](launch-2026-10-23.md) left open stands on
24 October 2026. *Fixed* means the code changed and a test shows it;
*unresolved* items name where they are tracked; *accepted* means behaviour is
in place and documented with no change planned; *no longer applicable* means
the question went away.

### Market gaps

| Finding | Status | Tracked in |
| ------- | ------ | ---------- |
| Admin in English only | Unresolved: none of the 63 admin components reads the dictionaries | [Roadmap](../roadmap/roadmap.md) (proposed) |
| Passes not sold online | Unresolved: no `pass` payment purpose | [Roadmap](../roadmap/roadmap.md) (proposed) |
| Malaysian gateways beyond Billplz | Unresolved | [Roadmap](../roadmap/roadmap.md) (proposed) |
| No DUPR or player ratings | Partly: self-declared levels now drive [matchmaking](../features/matchmaking.md); no earned rating | [Roadmap](../roadmap/roadmap.md): matchmaking on earned levels |
| No IoT court lighting | Unresolved; needs a hardware partner | [Roadmap](../roadmap/roadmap.md) (proposed) |
| No Apple sign-in | Unresolved; needs an Apple developer account | [Roadmap](../roadmap/roadmap.md) (proposed) |
| No native app, service worker, offline mode or web push | Unresolved | [Roadmap](../roadmap/roadmap.md): web push (planned), native app and offline (proposed) |
| No live accounting integration (export only) | Unresolved | [Roadmap](../roadmap/roadmap.md) (proposed) |
| No marketplace demand: zero venues, zero players | Unresolved; not software | [Business: pricing](../business/pricing.md#open-decisions) |

### Live verification

All still unresolved: every payment, messaging, e-invoicing, sign-in, storage
and geocoding integration is tested against stand-ins only, now 22 rows
`INTEGRATION_VERIFICATION_REQUIRED` in
[feature status](../product/feature-status.md#integrations). The real-service
checks can run them once sandbox credentials exist
([testing](../development/testing.md#staging-and-real-services)).

### Decisions for review

| # | Finding | Status | Tracked in |
| - | ------- | ------ | ---------- |
| 1 | A lost dispute on what a venue paid the platform is reported, not undone | Unresolved, awaiting a decision | [Known limitations](../roadmap/known-limitations.md#money-m) |
| 2 | A deposit charged back after the rest was paid online leaves the booking paid | Unresolved, awaiting a decision | [Known limitations](../roadmap/known-limitations.md#money-m) |
| 3 | A Stripe refund with no clear answer stays claimed and is asked again after ten minutes | Accepted: in place and documented; no review recorded | [Payments and credit](../features/payments-and-credit.md#refunds-that-are-interrupted) |
| 4 | Inline scripts allowed by the content security policy | Unresolved (P3) | [Known limitations](../roadmap/known-limitations.md#operations-and-security-s) |
| 5 | The default owner password opens nothing in production | Accepted: in place and tested | [Authentication](../architecture/authentication.md) |
| 6 | Pricing defaults unchanged | Unresolved, a business decision | [Business: pricing](../business/pricing.md#open-decisions) |
| 7a | Cancelling a weekly series skips weeks inside the cutoff | Unresolved, awaiting a decision | [Known limitations](../roadmap/known-limitations.md#booking-and-availability-b) |
| 7b | Rescheduling does not check the target court's length rules | Fixed: customers and staff are held to them, a manager may go past on record | [Booking](../features/booking.md#changing-the-date-or-time); `tests/reschedule.test.ts` |
| 8 | Web push left planned | Unresolved, planned | [Roadmap](../roadmap/roadmap.md) |
| 9 | The half-hour diary (ADR 0009) | No longer applicable: replaced by interval booking before production | [ADR 0010](../architecture/decisions/0010-interval-booking.md) |
| 10 | `/terms` and `/privacy` are drafts no lawyer has read | Unresolved (P1 before public launch) | [Known limitations](../roadmap/known-limitations.md#gaps-in-verification-and-documentation) |

## Documentation audit, 24 October 2026

Where each item the [documentation audit](documentation-2026-10-24.md) left
open stands, as of 24 October 2026 (later the same day).

| Finding | Status | Tracked in |
| ------- | ------ | ---------- |
| A booking that ever had an open game could not be moved by anybody | Fixed: decided by the owner and built; a called-off game does not block its booking, a game with players moves by its host's proposal or a manager's change with a reason | [Moving a game](../features/matchmaking.md#moving-a-game-to-another-time); `tests/game-moves.test.ts`; [ADR 0018](../architecture/decisions/0018-moving-open-games-by-consent.md) |
| Venue pricing: research prices and built tiers differ, nothing decided | Unresolved, a business decision; a comparison and recommendation are prepared, no price changed | [Business: pricing](../business/pricing.md#pricing-for-launch-comparison-and-recommendation) |
| No incident-response procedure | Fixed; its breach-notification rules await a lawyer | [Incident response](../operations/incident-response.md); [known limitations](../roadmap/known-limitations.md#gaps-in-verification-and-documentation) |
| No document of users, roles and journeys | Fixed | [Users and journeys](../product/users-and-journeys.md) |
| The HTTP route reference is partial | Partly: how every route behaves (sign-in, roles, errors), the main workflows, and a check that each route's methods are listed; fields per route remain one line each | [HTTP routes](../architecture/http-api.md) |
| The booking time model was named as a review | Fixed: renamed `booking-time-model.md`, every link updated | [Booking time model](../architecture/booking-time-model.md) |

## Adding an audit

Name it `<subject>-<yyyy-mm-dd>.md`, say what it covered and how it was
verified, and never edit its findings afterwards. Carry accepted work into the
roadmap or known limitations, and add its open items to a table here
([documentation](../development/documentation.md)).
