# Commercial readiness: recruitment and game-share money

18 December 2026. A review of the ChatGPT drafts #113 to #138 put together on
the preview branch `claude/preview-recruitment` (from `claude/preview-stack`
at `90eef352`), with the money they touch: group-plan recruitment, game shares,
booking payments, refunds, disputes and the screens that explain them. This
document is a working record: the findings, what was fixed and how it was
checked, what waits on the owner, and what comes next. Where a finding stands
later is kept in [known limitations](../roadmap/known-limitations.md) and the
[feature status](../product/feature-status.md); this record is not rewritten to
match later code.

**The money model this was checked against.** Customers pay the venue: into the
venue's own Billplz or Stripe account, or at its counter. MySenam holds nobody's
money, guarantees no payment and moves nothing between players. A refund is
something the venue owes and makes; the app keeps the list. Every finding
below was judged by whether the venue ends up with the right amount, whether
the organiser can see what they owe, and whether a player can get a place,
a court or money they should not.

## What was integrated

| Drafts | What they add | Live or staged |
| ------ | ------------- | -------------- |
| #113, #114, #124, #125 | Each share's payment tied to the place's generation; duplicate and over-balance money owed back; cumulative refunds and disputes on a share | Live |
| #118 | A venue's rules for paid games (shares allowed, online payment required, host's minimum paid) | Live, manager only |
| #119, #120, #121 | What joining costs, said before joining; the terms fingerprint checked on join, join with a friend and invitation acceptance | Live |
| #123 | What leaving owes back, reviewed before leaving | Live |
| #131 | The share's terms reviewed and recorded as consent before paying | Live |
| #132 | The host's money for a game | Live |
| #133 | Minimum players and paid shares checked before closing recruitment | Live |
| #116, #117, #122 | Payment deadlines for shares, their screens and a venue preference | Staged: `GAME_SHARE_DEADLINES_READY` false |
| #126 to #129 | Replacement-funded refunds: planner, records, transaction, reversal review | Staged: `REPLACEMENT_REFUND_READY` false |
| #130 | A proposed withdrawal cutoff | Staged: stored, read by nothing that refunds |
| #134 | Optional interest before booking on a group plan | Live |
| #138 (contains #135 to #137) | Bounded recruitment holds: approval, capacity, checkout conversion, payment lifecycle, notices, operational pause | Staged: `RECRUITMENT_APPROVAL_READY` and `RECRUITMENT_HOLDS_READY` false, and a database admission switch |

#135, #136 and #137 were not merged separately: #138 carries each of them.
The drafts' copies of shared migrations were byte-identical. Nothing staged
can be turned on by a setting, an environment variable or an API.

## How it was checked

- **Executed:** type-check, lint and `npm run docs:check` on the branch;
  every test file the drafts added or changed; the whole suite on PGlite on
  commit `8c9f5cce` (failures listed below, each fixed and rerun) and again on
  the fix commit ([results](#verified-results)).
- **Reproduced:** five independent reviews (recruitment, game-share money,
  booking payments, counter against online payment, Malaysian and Singapore
  tax) each wrote a failing test for what they reported; the
  tests for G1, G2, G5, P1-2 and P2-1 below were seen to fail without the fix
  and pass with it.
- **Not checked:** PostgreSQL 19 (16 was run, on the changed files); a
  browser; Billplz or Stripe themselves. Everything about real gateways stays
  `INTEGRATION_VERIFICATION_REQUIRED`.

## Findings

Severity: **P0** money, data or security wrong now; **P1** needed for a
reliable launch; **P2** important before wider use; **P3** worth doing;
**P4** polish. *Blocker* says whether the first launch (Malaysia, pilot
venues, Billplz or the counter) waits on it.

| ID | Who it affects | What was found (evidence) | Root cause | What was done | Tests | Blocker | Status |
| -- | -------------- | ------------------------- | ---------- | ------------- | ----- | ------- | ------ |
| G1 | Venue, player | A share paid after the host called the game off counted towards the court and marked the place paid (reproduced) | `settleShare` checked the booking, not the game | Money for a game that is off is owed back; no page opens for one | `tests/game-share-settlement-guards.test.ts` | Yes | P0, fixed |
| G2 | Venue, host | A page opened for a share larger than what was left on the court; paid, the excess was owed back but the page should not have been offered (reproduced) | No balance check before opening the page | Refused with `SHARE_OVER_BALANCE`: pay the venue at the counter | `tests/game-share-settlement-guards.test.ts` | Yes | P1, fixed |
| G5 | Venue, player | A page opened for an old share amount, paid after the host changed the share, counted the old amount (reproduced) | Settlement did not compare the page's amount with the game's share | Owed back in full when they differ | `tests/game-share-settlement-guards.test.ts` | Yes | P2, fixed |
| G3 | Venue, host | A share handed back on a booking the host paid at the counter leaves it marked paid; the venue refunds the share and nobody owes it | `unpayShare` reopens only online payments | The host owes the share at the counter as online; their counter payment kept on its own receipt and given back at the counter with the booking (M33, migration 0612). Credit, pass and account payments recorded as M46 | `tests/counter-share-handed-back.test.ts` | Yes | P1, [fixed](#owner-decisions) |
| G4 | Player | Staged deadlines are judged by when the callback arrives, not when the player paid | `settleShare` compares with `now()` | Recorded as M34; an activation blocker | — | No (staged) | P2, open |
| P1-1 | Venue, customer | Once a venue removes its payment account or connects another gateway, callbacks for pages opened before are refused and the money is never recorded | `accountForBill` uses the venue's account as it is now | The account as it was kept 7 days, sealed, for pages opened with it; none where the venue says the keys may have leaked (M32, migration 0613) | `tests/payment-account-retired.test.ts` | Yes | P1, [fixed](#owner-decisions) |
| P1-2 | Venue | Turning a cancelled booking's online payment into credit could credit money still owed back for another booking on the same payment | The credit step looked at one booking | No credit while the payment carries another cancelled booking; staff refund it | `tests/booking-refund-guards.test.ts` | Yes | P1, fixed |
| P2-1 | Customer, venue | A payment page could open for a booking whose hold had already lapsed | No hold check before opening | Refused with `HOLD_LAPSED` | `tests/booking-refund-guards.test.ts` | Yes | P2, fixed |
| P2-2 | Customer | Receipts and held-payment notices said "We received" | Copy | They say the venue received it, in all four languages | `tests/booking-refund-guards.test.ts` | Yes | P2, fixed |
| R1 | Operator | The new migrations failed when applied twice, as the runner requires from 0324 | Not written rerunnable | Rerunnable, with a test that applies each again | `tests/migrations-rerun.test.ts` | Yes | P1, fixed |
| R2 | Operator | 0609's booking key was not deferred, against the booking-reference rule | Draft | Deferred | `tests/booking-references-deferred.test.ts` | Yes | P1, fixed |
| R3 | Owner | Feature status said the recruitment tests were "authored, not run", and the drafts' live game-share work had no rows | Drafts could not run tests | Rows updated to what was run, six rows added | `tests/docs.test.ts` | No | P2, fixed |
| R4 | Operator | 0594's composite keys stopped a draft venue being purged | No delete action on multi-column keys | They cascade (the table has no writer) | `tests/draft-purge.test.ts` | Yes | P1, fixed |
| U1 | Player | *Leave the game* on a host's new-time notice left without the review the ordinary *Leave* shows | The notice called leave directly | It opens the same review | `tests/components/games-screens.test.tsx` | Yes | P2, fixed |
| U2 | Desk | The three game-payment editors loaded and showed for the desk, which the routes then refused | No role check in the components | Managers only, routes too | `tests/components/desk-sees-what-it-may.test.tsx`, `tests/admin-route-classes.test.ts` | No | P3, fixed |
| U3 | Customer | `CustomerExport` lacked the recruitment and interest records the export now writes | Type not updated | Added | type-check | No | P3, fixed |
| CR1 | Venue, company or school account | A booking on a company account, even invoiced, could be paid online, at the counter or with a pass while the invoice still asked for it: RM80 taken for RM40 of court time (reproduced) | No payment path looked at `account_id` | Every path refuses it (`BOOKING_ON_ACCOUNT`); the screens show *By invoice*. M36 | `tests/account-and-part-paid-guards.test.ts` | Where accounts are offered | P1, fixed |
| CR2 | Customer, venue | A pass or credit paid the whole price of a booking whose deposit was paid online, and the deposit was kept (reproduced) | Both pay `total_price`, ignoring what was paid | Refused while anything is paid on it (`BOOKING_PART_PAID`). M37 | `tests/account-and-part-paid-guards.test.ts` | Where deposits and passes are both on | P1, fixed |
| CR3 | Venue's till | A counter tick took the amount a stale screen showed after a deposit landed (reproduced, by ordering steps) | The amount was checked for recruitment bookings only | The desk sends the amount shown; a stale one is refused. M38 | `tests/account-and-part-paid-guards.test.ts` | No | P2, fixed |
| CR4 | Payer, desk | Money for a booking cancelled or counter-paid first was owed back, but the return page thanked the payer (reproduced) | The page knew only recorded settlement issues | Shown as *Payment received, owed back*. M39 | `tests/billplz-settlement.test.ts` | No | P2, fixed |
| CR5 | Payer | A held booking paid at the counter kept its hold; a page paid later said the booking was let go (reproduced) | The hold was cleared for recruitment bookings only | Any counter payment clears it. M40 | `tests/billplz-settlement.test.ts` | No | P3, fixed |
| TX1 | Venue's accountant | Credit notes for parts of a receipt gave back more tax than it carried (RM5.70 of RM5.66, reproduced) | Each part rounded its own tax | Cumulative tax. M35 | `tests/credit-note-tax-parts.test.ts` | No | P2, fixed |
| TX2 | Customer, venue | A booking's receipt is redrawn with the venue's current tax registration, so a change rewrites old receipts (reproduced) | Booking receipts are not stored documents | Recorded as M42 | — | Before a venue changes registration | P2, open |
| TX3 | Venue registering while trading | Bookings take tax when made, other sales when paid (reproduced) | A trigger at booking time | Recorded as M43; the adviser decides when tax falls due | — | No | P2, [adviser](#owner-decisions) |
| TX5 | Singapore install | MyInvois was hidden from Singapore only on screen; its route and scheduler would send to LHDN | No server check | Both refuse outside Malaysia. S67 | `tests/einvoice-country.test.ts` | No | P3, fixed |
| TX8 | Venue | Rates such as 1.1 were refused by float noise | Exact float comparison | Tolerant check. M41 | `tests/tax.test.ts` | No | P4, fixed |
| U4 | Customer, host, staff | Four of the drafts' screens (the organiser's recruitment panel, the hold-policy editor, the recruitment queue, the host's money) used phrases from parts they never import, so a language's chunk could be missing on a page that loads only them (ADR 0116) | Drafts written without running the phrase check | Each imports its part | `tests/phrase-parts.test.ts` | No | P2, fixed |
| U5 | Staff using a screen reader | The recruitment queue's decisions were shown but not announced | Draft | Announced, as other staff screens are | `tests/announce-staff.test.ts` | No | P3, fixed |
| RD1 | Venue manager, payer | A converted dispute held for review paused refunds and collection on its payment with no way to clear it | Clearance not built | A manager reconciles it with the gateway's result, won or lost with the amount taken back (refused while a refund awaits the gateway's answer, which could have counted the same money twice). M44 holds the cases it refuses | `tests/recruitment-dispute-clearance.test.ts`, `tests/components/dispute-reconcile.test.tsx` | Before recruitment holds | P1, built |
| RV1 | Player, venue | A roll call's *in after all* joined a game with a share to pay without showing or checking its terms: internal callers were exempt from the review | An exemption kept for "legacy" callers | Every paid join, leave and share payment needs the reviewed terms, whoever calls; the exemption is gone and the page shows the terms. M45 | `tests/roll-call.test.ts`, `tests/games.test.ts` | No | P2, fixed |
| VJ1 | Front desk, venue | A walk-in left unpaid at the counter of a pay-to-hold venue was held for online payment and let go when the hold ran out, freeing the court under the player (reproduced) | The route held whatever was unpaid while the policy was on, staff's included | Only a booking made online is held. B256 | `tests/holds.test.ts` | Yes, where pay-to-hold is on | P1, fixed |
| VJ2 | Venue's customers, parents | A stopped coach kept their private page, record and calendar feed, with students' names and numbers, for up to a year (reproduced) | The link lookup did not check the coach was active; only the routes that change something did | The lookup refuses a stopped coach; editing them back restores the link; the Stop dialog says so. S68 | `tests/coach-link-retired.test.ts` | Yes | P1, fixed |
| PJ1 | Returning player, parent | *Book again* and a moved lesson's cancellation answered not found for bookings the account lists as its own but did not make itself (reproduced) | Both checked `user_id`, the account's list uses `ACCOUNT_BOOKING` | Both use `accountHasBooking`. B257 | `tests/account-booking-again.test.ts` | No | P2, fixed |
| PJ2 | Player closing their account | The data download and erasure leave out guest bookings under the account's confirmed email that the account lists and can cancel; the dialog says every booking to come is cancelled (reproduced) | Export and erasure use `user_id` | Both take every booking the account lists as its holder's own (`ACCOUNT_OWN_BOOKING`), never one sharing only a phone number; the owner's go-ahead of 19 December. S70 | `tests/erasure-account-own-bookings.test.ts` | No | P2, fixed |
| PJ3 | Competitive player, anyone on a venue's Wi-Fi | A league night's results, all from one address, used up booking creation's 20 an hour there, so the next player could not book (reproduced) | One unscoped bucket shared by fifteen routes | Each has its own; the two promo checks the security document names still count in booking's. S69 | `tests/rate-limit-scopes.test.ts` | Yes, for venues running leagues | P1, fixed |
| T2 | Engineer | `tests/my-booking-server.test.tsx` failed when a random booking code held the letters RM (`MS-RMQGW8`) | It checked for "RM", not a price | It checks for an amount | `tests/my-booking-server.test.tsx` | No | P3, fixed |
| T1 | Engineer | Two Fill My Empty Courts tests failed on a Friday (tomorrow a weekend, peak all day) | Tests used tomorrow | They choose an off-peak day | `tests/court-fill.test.ts` | No | P3, fixed |

**A rule the drafts changed, kept:** leaving a game the host has called off is
now refused (*That game is no longer taking withdrawals*). Calling a game off
already owes every share back and tells every player, so leaving afterwards
had nothing left to do; it could only have recorded a second refund. Kept as
the drafts wrote it, recorded here so it is not silent.

**Looked at and not a defect:** a recruitment page that would outlast the
resale cutoff is not opened (`recruitmentPaymentWindow`); the documented rule
that a Stripe page closes with its hold holds for ordinary holds.

## Owner decisions

The owner asked, on 19 December 2026, for these to be decided here rather
than waiting on them. Each is decided as below; the tax answers stay the
venue's adviser's to confirm, and nothing in the app presents them as
verified.

1. **M32, decided and built.** A replaced or removed account is kept, sealed,
   for 7 days, so a page opened with it and paid in the venue's own gateway
   account is checked with the keys it was opened with and recorded. A venue
   that ticks *the keys may have leaked* keeps none. Refusing to remove an
   account was rejected: a venue whose key leaked must be able to stop it at
   once. Asking the gateway server to server was not chosen either: it needs
   the old API key too, and Billplz's own signature is already the evidence.
   `tests/payment-account-retired.test.ts`.
2. **M33, decided and built.** The host owes a handed-back share at the
   counter, by the same rule as online, rather than the venue absorbing it.
   It is the host's game, and one rule whichever way they paid is easier to
   explain. Before this fix, a later cancellation also handed the host the
   player's share. The host's counter payment stays on a receipt of its own,
   in its day's cash-up, and goes back at the counter with the booking.
   `tests/counter-share-handed-back.test.ts`. Credit, pass and account
   payments are not yet covered (M46, P2).
3. **Tax: provisional starting points, for the venue's adviser.** None of
   these is presented as verified, and the copy telling venues to ask their
   accountant stands.
   - Court hire: keep the 6% *rental or leasing* default.
   - When tax falls due: keep it at booking for launch (M43 stays recorded).
   - Rounding cash to 5 sen: not built, and on the
     [roadmap](../roadmap/roadmap.md) as deferred.
   - What a receipt carries: unchanged. Booking codes beside `R-…` numbers,
     with the registered name and number the venue enters.
   - Singapore: keeps English, Chinese and Tamil, with Malay offered where the
     install's languages allow.

   Any of these is a setting or a copy change if the adviser says otherwise.
4. **Closing the draft pull requests: done.** #87 to #138 are closed, each
   with a comment.

- **Closing an account (PJ2, S70): decided 19 December 2026.** The owner
  agreed with the recommendation: the download and the closing take every
  booking the account lists as its holder's own. Built.

## Activation blockers

None of these stops the first launch; each must be done before its switch.

- **Payment deadlines** (`GAME_SHARE_DEADLINES_READY`): M34 (judge by the
  gateway's paid time); delayed and repeated callbacks; roll-call games;
  disclosure of the deadline at joining checked in a browser; PostgreSQL.
- **Withdrawal cutoff**: approved late-withdrawal terms; consent to them
  recorded separately from today's full-refund consent; changed sessions and
  late joins treated; nothing reads the stored proposal as binding.
- **Replacement-funded refunds** (`REPLACEMENT_REFUND_READY`): a consent and
  vacancy writer; the allocation committed with the refund it creates; the
  replacement withdrawing or disputing; receipts and credit notes; whether a
  cheaper replacement earns a partial refund (an owner decision).
- **Bounded recruitment holds**: as in
  [group planning](../features/group-planning.md#recruitment-checkout-conversion-staged-not-enabled)
  and [known limitations](../roadmap/known-limitations.md#blockers-only-where-a-feature-is-switched-on);
  above all PostgreSQL and races on separate connections.

## Verified results

- On commit `8c9f5cce`, the whole PGlite suite: 11 files failed (docs, the
  desk's view, booking-attempt recovery, Fill My Empty Courts, draft purge,
  game pairs, the games query count, matchmaking and its routes, staff
  branches, who). Each is fixed above except `tests/staff-branches.test.ts`,
  which passed alone and failed only under the full run's load.
- After the fixes, each of those files run alone passes; the 9 files the
  recruitment rows cite: 127 tests, all passed.
- The whole PGlite suite on `0d46597d`: 946 files passed, 5 failed, 4 skipped
  as expected (10,369 tests passed): the three game-payment editors' tests,
  which rendered without a staff role once the editors became managers' (they
  now give one, and check the desk sees nothing), and U4 and U5. Two more found
  running the payment tests after CR4: the return page's owed-back screen took
  passes' and coaches' payments too, which say it their own way; it is for
  bookings only.
- On a local PostgreSQL 16 server (`TEST_DATABASE_URL`; production runs 19,
  not available here), the 24 database test files this branch changed or
  added, recruitment, migrations-rerun and draft purge among them: 373 tests,
  all passed.
- The tests written for CR1 to CR5, TX1, TX5 and TX8 each fail without their
  fix (CR4, CR5 and TX1 checked by reverting the fix; CR1 and CR2 by the
  reviewer's reproduction on the unfixed code) and pass with it.
- The whole PGlite suite on `fb0d8fb6`: 953 files passed, 1 failed, 4
  skipped as expected (10,383 tests passed): T2's four tests, which pass alone
  and failed only on the booking code that run happened to draw. Then on the
  throwaway PostgreSQL 16 server, the 30 database files this branch changed or
  added: 444 tests, all passed.
- RD1's, VJ1's, VJ2's, PJ1's and PJ3's tests each fail with their fix
  reverted and pass with it (run on PGlite).
- After PJ2's change, the 114 PGlite files on export, erasure, account
  bookings and phrases: 113 passed; `tests/guide-setup-ui.test.tsx`, which
  the testing guide records as timing-sensitive under load, failed one test
  there and passed alone (24 tests). PJ2's test fails with the change reverted.
- The whole PGlite suite on `76c6d3e5`, with every fix above: 960 files
  passed, 4 skipped as expected (10,409 tests passed, none failed). Then on
  the throwaway PostgreSQL 16 server, the 59 database files this branch
  changed or added, with privacy, holds, games and roll call: 751 tests, all
  passed. PostgreSQL 19, which production runs, was not available here.
- M33's and M32's tests each fail with their fix reverted and pass with it
  (PGlite): all three of M33's, and the three of M32's that need the old keys
  kept (the fourth, keys said to have leaked, passes either way, as it
  should). With the changes, the 55 PGlite files on games, counter refunds,
  cash-up, receipts, payments, regions, phrases, scheduler and migrations:
  624 tests, all passed; the 72 files on payment settings, languages and
  counter refunds: 1,247 tests, all passed. On the throwaway PostgreSQL 16
  server, 53 of those database files: 596 tests, all passed. There, the
  retired account's seven days were first checked as text, which the
  PostgreSQL driver returns as an object; it is now checked exactly, in
  seconds.
- The usability round's checks, the whole PGlite suite on `b013a354` among
  them, and its browser walk on a production build are in
  [its record](usability-review-2026-12-19.md#verified).

## Compatibility kept only where something was deployed

On the owner's direction of 18 December 2026 (now in `AGENTS.md`), code kept
only for compatibility with unreleased or internal callers was removed rather
than carried: the exemption from terms review for internal callers of joining,
leaving and paying a share (RV1), and the dispute clearance's refusal of
recruitment disputes recorded before migration 0610, which exist only in
staging's synthetic data. Kept, because something deployed depends on them:
share pages issued before consents were recorded (reused for their own
generation and amount), invitation links already sent, old fragment links and
no-show history. Applied migrations, released or on staging, are not edited.

## Next

1. **Recruitment dispute clearance**: built (RD1), migration 0611. Still open
   for it: the cases M44 refuses, and PostgreSQL.
   **M46**: a share handed back on a booking paid with credit, a pass or on an
   account (P2).
2. **The usability review** ([its record](usability-review-2026-12-19.md)): most
   findings fixed, B259 (P2) among them; left: B258 and B260 to B265 (P3), and
   the roadmap's proposed screens.
3. PostgreSQL 19: the whole suite, as the release profile does (16 was run on
   the changed files only).
4. A browser walk of the new screens (join, leave and pay reviews, the host's
   money, minimums, interest, the manager's editors, *By invoice* and the
   owed-back return page) on the preview build.
5. The persona journeys the brief lists, beyond the money paths already
   reviewed: first-time and returning player, parent, coach, front desk,
   single- and multi-venue owner, platform admin; empty, loading, failed,
   expired and interrupted states.
6. Restore the drafts' screens where the reconciliation kept the released ones
   ([reconciliation](draft-reconciliation-2026-12-16.md)).

## Handover

For an agent resuming this work without repeating it:

- **Branch** `claude/preview-recruitment` (pushed), built on
  `claude/preview-stack` at `90eef352` with the drafts #113 to #134 and #138
  merged. Previews are published with `node scripts/publish-preview.mjs`
  (staging only; it cannot delete old preview branches from this session).
- **Already reviewed, don't redo:** recruitment (#138), game-share money,
  booking payments, counter against online payment, Malaysian and Singapore
  tax. Their findings and fixes are in the table above; open ones are in
  [known limitations](../roadmap/known-limitations.md) (M34, M42, M43, M44,
  M46). M32 and M33 are fixed, as decided above.
- **Waiting on the owner:** nothing now. They delegated M32, M33 and the tax
  questions, which are decided above. The tax answers stay provisional for
  each venue's adviser. The draft pull requests are closed. Nothing on this
  branch is merged into the default branch; that needs a release check
  (`node scripts/verify.mjs release --pg docker`).
- **How it was tested here:** PGlite for the whole suite; a throwaway
  PostgreSQL 16 server (`TEST_DATABASE_URL`) for the changed database files.
  The reviewers' reproductions are kept outside the repository and are
  summarised in the findings, so they need not be rerun.
- **Rules that bite:** migrations from 0324 must be rerunnable
  (`tests/migrations-rerun.test.ts`); 0535 and 0590 onwards exist only on this
  branch; every client file imports the phrase parts it says
  (`tests/phrase-parts.test.ts`); staff screens that write announce it
  (`tests/announce-staff.test.ts`); manager-only routes are listed in
  `src/lib/roles.ts` and `tests/admin-route-classes.test.ts`; the next free
  limitation numbers are S71, B271 and M47.
