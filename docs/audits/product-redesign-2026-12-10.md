# Product redesign audit, 10 December 2026

A redesign audit of MySenam as one product: every persona's journeys tried by hand at phone, tablet and desktop size,
the design system measured, and a target structure chosen. The owner asked for it on 10 December 2026, with permission
to restructure pages, navigation and journeys where that makes a materially better product, and without changing
business rules, privacy policy, money handling or commercial terms silently.

This document records what was found, decided and proposed on that day. It is not rewritten later: where each finding
stands now is in [the audits index](index.md#product-redesign-10-december-2026),
[known limitations](../roadmap/known-limitations.md) and the [roadmap](../roadmap/roadmap.md). What was built in the
same change is in [section 9](#9-built-in-this-change).

## 1. Scope and method

- **Build tested:** the exact build staging serves (build id `pO7RGTmXxJUhCg0GSUnC5`, commit `7a2cede`), served locally
  with invented data: *Load demo data* and *Make test accounts*
  ([test accounts](../operations/deployment.md#test-accounts-on-staging)), marketplace mode. The staging site itself was
  read only for its public pages, which matched; its test accounts' password is held by the owner and was not used.
- **Who did it:** six investigators working at once, each in one area, each signing in as the personas and using the
  screens through a real browser (Playwright, Chromium): discovery and the new player (*DSC*), organisers and
  competitive players (*PLY*), families, money and the coach (*FAM*), the venue manager, the front desk and permissions
  (*OPS*), the design system, accessibility, speed and languages (*SYS*), and the commercial side, many kinds of
  business and competitors (*COM*). Their identifiers are kept below.
- **Sizes and networks:** phone 390×844 with touch, tablet 1024×768 for the desk, desktop 1440×900; a slow network
  emulated (150 ms, 1.6 Mbit/s; 4× CPU slow-down for speed figures); going offline and losing a response at *Book*.
- **Tools:** axe-core (WCAG 2.0–2.2 A/AA and best practice) in 48 runs over 22 page states; Event Timing, layout-shift
  and request waterfalls; a census of the class names in all 405 component files; a standalone simulation of the Play
  hub's query (PGlite, no shared data).
- **Evidence labels:** *observed* (seen in the browser or an HTTP answer, with a screenshot or a response kept),
  *source* (read in the code, with a file and line), *inferred* (a risk reasoned from evidence), *untested*.
- **Not tested:** online payment, payment failure, deposits and split payment (no gateway on the test install; every
  integration stays [awaiting live verification](../roadmap/known-limitations.md#integrations-awaiting-live-verification-or-a-partner));
  a real camera scan; a real screen reader; a real phone's text-size setting; emails (they go to the server's log);
  a multi-branch business manager (no such test account); the In/Out roll call and opening a new game (the shared
  booking limit of 20 an hour per address stopped those attempts); the quality of the Malay, Chinese and Tamil wording,
  which needs native speakers.
- **Data changed while testing** was invented data on the local copy only; each investigator listed theirs. Two
  changes were mistakes and are findings in themselves: a membership and a pass voided by sending an empty request
  (OPS-15). One investigator made one read-only page request to the production site's pricing page against its brief;
  nothing was submitted.
- **Competitors** were researched from public pages; the notes, with sources and dates, are kept with the research
  ([competitor friction, 10 December 2026](../research/2026-12-10-competitor-friction.md)).

## 2. The product as it stands

MySenam is far more complete than its screens suggest. The feature-status matrix holds 487 capabilities implemented
and tested, 36 awaiting a check against a real service, 5 partial, 4 blocked, 1 planned and 1 deferred. The domain is
deep and careful: the participant model keeps the account holder, payer, booking contact, participant and guardian
apart; money is per venue with a ledger and credit notes; competitions are configured by data; matchmaking is built
on open games with consent; staff authority is checked on the server for every write.

**What held up under hands-on testing**

- A guest books a court in 2 taps and 2 typed fields from a venue's page, and never needs an account to book a court
  or a class. Cancellation terms show before booking; the confirmation offers the code, check-in QR, calendar,
  directions and sharing.
- Answering anything waiting for an organiser takes 2 taps from Play, landing on the right card in view. The ladder
  works end to end across two players (challenge, accept, report, confirm, new ranks). Moving a game with players in it
  shows an exemplary preview and moves nothing until every player has answered.
- Prices changed now and from a date showed correctly on each date to a guest, at the desk and through the quote API.
  Takings agreed across the day list, the cash-up and the reports. Credit is never spent unasked and comes back exactly
  on cancelling, with its credit note; a per-person pass cannot pay for the wrong person; the soonest-ending pass is
  chosen first, said so, and can be changed.
- Permissions held: all 57 manager- and owner-only endpoints refused the front desk; signed-out and customer sessions
  were refused on every staff endpoint tried; all 36 attempts at another venue's data were refused or kept to the
  caller's own venue; the assistant (MCP) endpoint refused calls without a key.
- Customer text is complete in English, Malay, Chinese and Tamil; no critical accessibility violation was found on any
  page; no customer page scrolls sideways at 320 px; public pages first paint in about 0.85 s on the throttled phone.

**Where it falls short**

The weaknesses are of coherence, not capability. The product reads as an accumulation of features:

1. **A person's own things are scattered.** A player's upcoming bookings, games, classes and matches are on four pages;
   competitions she has entered appear nowhere until a match is drawn; the account page shows every section to
   everybody, guardian forms first, in 24 separate requests.
2. **The staff dashboard is organised by feature, not by the day.** Eleven tabs mix daily work, setup, money and
   programmes; a live venue still opens on its setup checklist; settings pages reach 10,000 px and show a plain
   badminton centre rosters, approvals, webhooks and e-invoicing; nothing gathers what needs a decision today.
3. **One sport's words for every business.** The pool, the gym floor and a fleet of kayaks are all "courts"; a venue
   card's "from RM4/hr" is the pool's per-person entry, not its RM12 badminton.
4. **Some failure paths lose or misstate.** Retrying a booking whose answer was lost books a second court; going
   offline at *Book* wipes the form; a booking paid from credit or a pass says "pay at counter".
5. **Privacy holds by rule but not in every case.** A child's name typed without spaces is shown whole on a public
   tournament; withdrawn entries stay in the public API; a coach's calendar feed reaches far enough to cancel a lesson.
6. **No shared component layer.** The same action is drawn many ways; 122 native confirmation pop-ups; a wrong
   password is silent to a screen reader.

**Maturity by area** (1 is a sketch, 5 is ready for real customers once integrations are verified)

| Area | Maturity | In one line |
| --- | --- | --- |
| Booking engine, money, ledger, refunds | 5 | Correct and reconciled; presentation misstates some states (FAM-05, FAM-07, FAM-08) |
| Guest booking and lookup | 4 | Fast and honest; not safe to retry (DSC-01) |
| Discovery: home, search, venue pages | 3 | Works for courts; mixed prices and court words for everything else |
| Play: games, groups, ladders | 4 | Strong flows; personal overview incomplete |
| Competitions | 4 | Each format complete; entries invisible until drawn |
| Families and minors | 4 | Careful model; name shortening fails open in edge cases |
| Account page | 2 | Every section to everybody; slow and shifting |
| Staff day work | 3 | Day list and scanner good; row actions off-screen on a tablet; walk-ins leave the dashboard |
| Staff setup | 2 | Complete but overwhelming |
| Coach link | 3 | Self-service works; link reaches too far |
| Venue acquisition | 3 | Clear pitch; pricing words contradict each other |
| Design system | 2 | Tokens solid; no component layer |

## 3. Persona journeys

Measured where marked; every number is from a real run.

### Visitor and Nadia, new player

| Journey | Steps (measured) | Pain points |
| --- | --- | --- |
| Guest books a court from the home page on a phone | 4 taps, 2–3 picks, 2 typed fields | Booking length not kept in the address; results one row per hour per venue |
| Guest books from a venue's page | 2 taps, 2 typed fields | Confirmation lost on a weak signal: retry books twice (DSC-01) |
| Nadia, signed in, books her first court | 3 picks, 3 taps, nothing typed | Smooth; confirmation offers to find players |
| Nadia joins a game with nobody she knows | Find on Play, *Ask to join* | Can instantly join an Advanced game with no word about the level gap (DSC-13); her own request is not on Play (PLY-05) |
| Nadia looks for a beginner class | *Join a class* offers only Gym | The demo class is filed under its room's activity (DSC-10) |
| Nadia looks for "what's next for me" | `/account`, `/my-booking`, `/play`, `/games` | Her game is on none of the account pages (DSC-12) |
| Guest finds and cancels a booking | 1 tap, 2 typed fields | Browser's own `confirm()` |

Emotional read: Play's copy (*You don't need a group to play*) welcomes a beginner, but the home page assumes she knows
her sport and her way around; there is no "new to badminton?" path.

### Hafiz, organiser, and Siti, competitive player

| Journey | Steps (measured) | Pain points |
| --- | --- | --- |
| Answer a join, group, challenge or result request | 2 taps each | Accept and Decline 22–24 px tall beside Block and Report (PLY-08) |
| Host another game with no booking that can take one | About 8 clicks over 3 pages | "+ Host a game" ends on text with no link (PLY-03) |
| Move a game with a player in it | 3 clicks; the player 1 tap | The player's Play page does not show the time to answer; it lapses within a day (PLY-02) |
| Siti finds what she has entered | Opens each competition page | Tournament, box league and ladder place listed nowhere (PLY-01) |
| Siti challenges the player above her, to new ranks | Challenge 3 clicks; report 1 field and 1 tap | Waiting on the other player never shows on her own Play |

### Priya, parent

| Journey | Steps (measured) | Pain points |
| --- | --- | --- |
| Enrol Arjun in a class | 3 taps, 0 typed | Error shown before any input; confirmation does not say who or how to pay |
| Book a court for Arjun with his pass | 4 taps | Confirmation says "pay at counter" though the pass paid (FAM-05) |
| Book a lesson with Kumar for Arjun | 3 taps | Price shown only after booking (FAM-14) |
| Enter Arjun in a tournament | Select, Enter | The selector starts on "Myself" (FAM-13) |
| See what is booked for whom | `/my-booking` | Rows say "Badminton Court 2", never who or what (FAM-10) |
| Cancel | 3 taps | Confirmation misstates where the money or pass entry goes (FAM-07) |

### Aiman, credit and passes

Credit shows per venue with its ledger; paying with credit takes 4 taps and is never ticked for him. A weekly series
with credit shows "Total RM25" for a RM100 series against RM50 of credit, with no shortfall warning (FAM-20). After
cancelling, the receipt says "any refund is made by the venue" though the credit came back at once (FAM-08), and the
account page shows the old pass balance until reloaded (FAM-09).

### Kumar, coach (private link)

Hours, time off, the register and messages to everyone booked work without the manager. The hours editor re-sorts rows
while editing, so a new row overwrote his Tuesday (FAM-17). His calendar feed is the same secret as his page, and both
carried booking codes with the booker's phone: with those two, an anonymous lookup returned the parent's email and
cancelled the lesson (FAM-04). He sees a phone number with no label and nothing saying the student is a child (FAM-24).

### Maya, venue manager

| Task | Where | Steps or size |
| --- | --- | --- |
| Open the dashboard | `/admin` | First screen is the setup checklist of a live venue; today's totals start at y≈1,040 (y≈1,844 on a phone) (OPS-1) |
| Change a price now / from a date | *Courts & rates* | 1 field + Save / 4 inputs + 1 click; correct everywhere; on a 10,114 px page (OPS-4) |
| Block a court | *Court schedule* | 2 clicks; over a booking it silently does nothing (OPS-6) |
| Find the cash-up, promo codes, staff | *Credit & passes*, *Venue details* | Staff accounts at y=9,235 (OPS-3) |
| Run competitions | *Tournaments*, *Leagues* | No link of its own; the ladder folded under Leagues (OPS-8) |

### Danial, front desk (tablet)

| Task | Taps / typed / page changes | Pain points |
| --- | --- | --- |
| Find a booking | 1 / 1 / 0 | First row below the fold under a marketing card |
| Check in from the row | 1 / 0 / 0 | Good |
| Take a counter payment | 2 / 0 / 0 | "unpaid" with no busy state while the server answers (OPS-11) |
| Book a walk-in | 3 / 2 / 2 | Leaves for the public page and its customer wording (OPS-9) |
| Move, change or cancel | 2 + choice | The panel opens 609–1,368 px above the screen; the tap looks dead (OPS-5) |
| Sell a pass | blocked | Nothing configured; the checklist does not say so (OPS-14) |

### Cross-persona results

| Flow | Result |
| --- | --- |
| Nadia asks, Hafiz accepts, Nadia sees it | Works; Nadia's side shows only on `/games`, her share owed not on Play |
| Nadia asks to join the group, Hafiz accepts | Works |
| Siti challenges Hafiz through to new ranks | Works end to end |
| Hafiz moves the game, Nadia keeps her place | Works; Nadia not told on Play (PLY-02) |
| Maya changes a price (now and dated); desk and guest see it | Correct on every date |
| Maya blocks a court | Free time: correct; over a booking: silent no-op logged as done (OPS-6) |
| Danial takes a walk-in in cash; reports reconcile | Day list, cash-up and reports agree |
| Priya books a class for Arjun; the coach sees it | The coach sees the parent's number unlabelled and the booking code (FAM-04, FAM-24) |
| Aiman pays with credit and cancels | Credit restored exactly; wording and balances wrong (FAM-05, FAM-08, FAM-09) |
| A booking answer is lost; the customer retries | A second court is booked (DSC-01) |

## 4. Target information architecture

Three structures were compared for customers, against the journeys above:

- **A. Keep the pages, fix within them.** Cheapest; leaves four places to look for "what's next for me".
- **B. Intention-based: Book, Classes & coaching, Play, You** (chosen). Discovery is by what a person wants to do; one
  personal place answers "what's coming up and what needs me"; account settings move under it.
- **C. One personal feed as the home page for signed-in people.** Strong for regulars, but takes discovery away from the
  person who came to book, and duplicates Play.

**Customers (B)**

| Destination | Address | Responsible for |
| --- | --- | --- |
| Home | `/` | Choosing an activity and a way in (book a time, join a game, a class, walk in); the chosen activity scopes the whole page; a strip of "your usual" places |
| Book | `/search`, `/venue/[id]` | Finding and booking any resource, named by its own noun and priced in its own unit; the venue page says first what can be done there |
| Classes & coaching | `/classes`, `/venue/[id]/coach/...` | Classes and coaches, findable from home and Play, not only a venue page |
| Play | `/play`, `/games`, competitions | Finding games, groups, competitions; *Your play* at the top: what needs you, what you wait on, what's next, your competitions |
| You | `/account` | The personal hub: coming up (every kind, every person on the account), money (credit by venue, passes for whom, memberships with benefits, receipts), family, settings and data, in that order; sections shown only when they hold something |
| My Booking | `/my-booking` | A guest's lookup by code and phone, and the signed links in emails; signed in, it points to *You* |

The menu stays four items (Book, Classes, Play, You); on a phone it is the existing menu, not a bottom bar: the
journeys did not show a bottom bar would complete tasks faster, and storefronts and staff need different navigation.

**Staff (five areas)**

Weighed: reordering the eleven tabs (cheap, leaves setup mixed with the day), five job-based areas (chosen), a separate
desk application (clearest per role, but navigation duplicated and drifting).

| Area | Holds | Who |
| --- | --- | --- |
| Today | What needs a decision, what needs doing now, the day in numbers; the day list and the court grid; check-in and scanning; walk-ins; counter sales; the cash-up | Desk and managers (default) |
| Customers & sales | Look-up and notes, passes, memberships, vouchers, credit, company accounts, promo codes, receipts | Desk (sales) and managers |
| Programmes | Classes and coaches; competitions (tournaments, box leagues, leagues of teams, ladders, ratings), each with its own link | Desk runs them; managers set them up |
| Money & reports | Reports, money owed and owed back, exports, e-invoicing, accounting, billing | Managers |
| Setup | Venue and hours, courts and prices, booking rules, staff and rosters, integrations, the checklist and guide; sections shown by what the venue offers | Managers |

Existing `?tab=` addresses keep working; each item that can be opened gets its own `&id=`.

**Coach**: the private link keeps its page, with its own header (not the customer's), a separate read-only calendar
feed, and the booker's role and a declared minor shown on each lesson.

## 5. Design system

The assessment and the rules adopted are in [design system](../development/design-system.md) and
[ADR 0101](../architecture/decisions/0101-a-thin-component-layer-and-design-rules.md). In short:

- **Keep:** the brand tokens and their contrast test (ADR 0081), `Dialog`, `EmptyState`, `Glyph`, the hatched "taken"
  pattern, one level of shadow, the booking path's 44 px targets, server-rendered public pages.
- **Consolidate:** 100 primary-button styles into `Button`; four ways of showing a status into `StatusPill`; six copied
  overlays into `Dialog`; 122 `confirm()` calls into `ConfirmDialog`; 104 card styles into objects and sections.
- **Introduce:** `FormError`, `announce`, a skip link, two densities, four radii, role tokens in components.
- **Census at the audit** (the baseline): radius `md` 785, `lg` 671, `xl` 445; `text-xs` 2,322 uses (the most common
  size, on customer screens too); 131 background colours; `bg-primary` 4 uses against `bg-brand-600` 288.

## 6. Findings register

Severity: **P0** data, money or privacy wrong, or a core task impossible; **P1** a core task confusing, error-prone or
slow for many; **P2** friction or inconsistency; **P3** polish. *Built* marks what this change fixed (section 9);
everything else is carried to the [roadmap](../roadmap/roadmap.md) or [known limitations](../roadmap/known-limitations.md).

### Privacy, security and money

| ID | Sev | Finding | Evidence | Fix | Acceptance |
| --- | --- | --- | --- | --- | --- |
| FAM-01 | P0 | A minor's name typed without spaces (李明轩, ArjunKrishnan) shown whole on a public tournament and its API, while the guardian is told it is shortened | Observed; `src/lib/public-names.ts` `shortName` | Fail closed: a name the rule cannot shorten shows an initial only; the guardian sees the exact public form | No unshortened one-word name of a declared minor in any public page or payload |
| FAM-03 | P1 | Withdrawn entries, children's names included, stay in the public tournament API | Observed | Public payloads list entered entrants only | Withdrawn rows absent from public answers |
| FAM-04 | P1 | A coach's calendar feed is the page's own secret, and feed and page carry booking codes with the booker's phone: enough to look up the parent and cancel the lesson | Observed; `coach-schedule.ts`, `coach-calendar` route | Separate read-only feed secret; no booking codes in the feed or page | The feed address opens no page; no code in either |
| DSC-01 | P1 | Retrying after a lost answer books a second court | Observed (two bookings, same person and hour); no repeat key in `api/bookings` | A key per booking attempt; a repeat returns the first booking | Replayed request returns the same code; one booking |
| FAM-05 | P1 | Confirmation says "pay at counter" after credit or a pass paid | Observed; `BookingBoard.tsx` confirmation | Say how it was paid | Credit- and pass-paid confirmations name the method |
| OPS-15 | P2 | Membership and pass voids run on an empty request, giving nothing back | Observed (two voided by mistake) | Require an explicit give-back choice | Empty request refused |
| OPS-6 | P1 | Blocking over a booking does nothing, says nothing, logs "block added" | Observed; `ScheduleTab.tsx`, `api/admin/blocks` | Refuse with the bookings in the way; log only a change | Codes shown; no log line when nothing changed |
| FAM-02 | P1 | A surname-first name publishes the surname ("Tan Wei Ming" is "Tan W.") | Observed; documented as accepted | Owner decision D-1 | — |
| PLY-10 | P2 | Ladder entrants not told their phone is shown to opponents | Observed | The box league's notice on the ladder form | Disclosure on joining |
| FAM-26 | P3 | Public tournament answer shows each entrant's paid status and fee | Observed | Leave it out of the public answer | — |
| FAM-24 | P2 | Coach sees an unlabelled booker number and no minor flag | Observed | Label the booker's role; show a declared minor | — |
| OPS-16 | P2 | The desk role is a deny-list; a new route is safe only if its class is right | Source; tests run by hand | Keep the route-class test; add a test that every handler checks a session | — |
| OPS-17 | P3 | Another venue's code answers 403, an unknown one 404 | Source | Answer 404 | — |
| OPS-18 | P3 | Assistant tools' role check is a second list | Source | Test every writing tool names its staff action | — |
| FAM-25 | P2 | Rate limits key on the first forwarded address | Source; inferred | Check the proxy replaces the header; document | — |

### Customer journeys

| ID | Sev | Finding | Fix |
| --- | --- | --- | --- |
| DSC-02 | P1 | Venue card's "from" price is the lowest across unrelated activities and units | Price per activity with its unit |
| PLY-01 | P1 | Entered competitions listed nowhere until a match exists | *Your competitions* on Play |
| PLY-02 | P1 | A host's new time to answer is not on the player's Play | An item that needs them, with its deadline |
| PLY-03 | P1 | "+ Host a game" dead-ends without a booking | A link to book a court to host, and why a booking cannot take a game |
| FAM-10 | P1 | Booking lists never say who it is for or what it is | Who, what and how paid on every row |
| DSC-12 | P2 | Four competing personal pages; account guardian-heavy | *You* hub (section 4) |
| DSC-03 | P2 | Home's venue list ignores the chosen activity | The activity scopes the whole page |
| DSC-04 | P2 | Area, filter and page links drop the panel's choices | Carry them in the address |
| DSC-05 | P2 | Booking length not kept in the home page's address | Write and read it |
| DSC-06 | P2 | *Your usual* pushes the search down as it loads (CLS 0.49 on a slow phone) | Reserved space after the search |
| DSC-07 | P2 | Going offline at *Book* wipes the form and says "no courts" | Keep the form and say nothing was booked |
| DSC-09 | P2 | Everything called a court | Each resource's own noun in customer text |
| DSC-10 | P2 | A class takes its room's activity | Owner decision D-4; demo corrected |
| DSC-11 | P2 | Home defaults to the most popular activity (Gym), search to Badminton | A guest starts on all activities |
| DSC-13 | P2 | No word on joining a game far above one's level | A soft notice, never a block |
| DSC-14 | P2 | Venue page omits its games and competitions | *Play here* section |
| DSC-24 | P2 | Coaching findable only on a venue page | Classes & coaching destination |
| PLY-04 | P2 | Play hub reads the first 200 games then filters by sport: rarer sports vanish (B121) | Filter and count in the database |
| PLY-05 | P2 | What you wait on others for is invisible on Play | A collapsed *Waiting on others* |
| PLY-06 / PLY-07 | P2 | Cancelling or re-timing a booking with a game says nothing of the game | Say it, and link to the game's move |
| PLY-08 | P2 | Answer buttons 22–24 px beside Block and Report | 44 px; safety actions apart |
| PLY-09 / PLY-11 | P2 | ISO dates, "1 players", counts that disagree, dates without "by" or "at" | One date format; one count |
| PLY-12 | P2 | An empty sport offers only hosting | "Tell me when a game opens" |
| PLY-13 / PLY-14 | P2 | No single schedule or clash warning; *My matches* can lead to nothing | Agenda in *You*; link fixed |
| PLY-17 | P2 | Competition cards don't show the viewer's own place | A chip: entered, ranked |
| FAM-07 / FAM-08 / FAM-09 | P2 | Cancellation and receipt words misstate money; balances stale after cancelling | Words from the cancellation preview; refresh money |
| FAM-11 / FAM-12 | P2 | Passes don't say whose place; memberships show no benefits | Say both |
| FAM-13 / FAM-14 | P2 | Entry defaults to "Myself"; lesson price only after booking | No default when managing people; price first |
| FAM-15 / SYS-P2 | P2 | Account page: 24 requests, 5 deep, CLS 0.23 | Fewer requests; reserved space |
| FAM-16 | P2 | Account shows every section to everybody | Sections by use |
| FAM-17 | P2 | Coach's hours editor re-sorts while editing | Rows stay put |
| FAM-20 | P2 | Weekly series with credit understates the total | The series total and any shortfall |
| COM-08 / COM-09 / COM-11 | P2 | Venue page cannot be shared; *Book again* buried; waiting list invisible on phones | Share; *Book again* up top; the waiting list in the legend |
| DSC-15..DSC-23, PLY-15, PLY-16, FAM-18, FAM-19, FAM-21..FAM-23, FAM-27 | P3 | Polish (search grouping, empty-search causes, a Back race, personal game cards, two location controls, page length, grid legend, `confirm()`, promo disclosure, stale forms, wording) | In the roadmap |

### Staff

| ID | Sev | Finding | Fix |
| --- | --- | --- | --- |
| OPS-5 | P1 | Move, change and cancel open their panel off-screen on a tablet | Open under the row, focused |
| OPS-1 | P1 | A live venue opens on its setup checklist | One line on Today once live |
| OPS-2 | P1 | Nothing gathers today's exceptions and decisions | *Today*: needs a decision, needs doing now, the day in numbers |
| OPS-3 | P1 | Eleven tabs mix daily work, setup, money and programmes | Five areas (section 4) |
| COM-03 / OPS-4 | P1 | Settings pages to 10,000 px, specialised sections for every venue | Sections by what the venue offers; *More settings* |
| OPS-7 | P2 | Desk's read-only fields look editable | Plain text, or hidden |
| OPS-8 | P2 | Competitions have no link of their own | `&id=` |
| OPS-9 | P2 | Walk-ins leave the dashboard | A staff booking sheet |
| OPS-10 / SYS-A7 | P2 | Desk targets 15–32 px | 32 px staff size |
| OPS-11 | P2 | A pending payment shows "unpaid", not busy | *Recording…* until answered |
| OPS-12 | P2 | No way to ask a manager | Owner decision D-7 |
| OPS-13 | P2 | Free grid cells named "·" to a screen reader | Name court, time and "free" |
| OPS-14 | P2 | Nothing to sell until products exist; checklist silent | A setup step |
| COM-04 | P2 | Two setup checklists disagree | One plan |
| SYS-P1 | P1 | Dashboard usable after about 9 s on a mid-range phone (1,392 kB of script; B95) | Load each area when opened |
| SYS-D9 | P2 | Day list opens with a marketing card | Move it to Setup |
| SYS-L3 | P2 | Staff date fields in the browser's order | Written date beside them |
| OPS-19 | P3 | "1 players", months as numbers, a vast percentage | Wording |

### Accessibility, design and speed

| ID | Sev | Finding | Fix |
| --- | --- | --- | --- |
| SYS-A1 | P1 | A wrong sign-in is silent to a screen reader; focus lost | `FormError` |
| SYS-D1 | P2 | No component layer (100 primary-button styles) | `src/components/ui/` (ADR 0101) |
| SYS-A2 | P2 | Results of actions not announced (107 of 191 files) | `announce()` |
| SYS-A3 | P2 | Empty date-strip days at 2.16:1 | No opacity on text |
| SYS-A4 | P2 | Header runs 211 px off a phone at 200% text | Header wraps |
| SYS-A5 | P2 | Focus lost after the booking confirmation closes | A fallback focus target |
| SYS-A6 | P2 | 122 native `confirm()` | `ConfirmDialog` |
| SYS-A8 | P2 | Guardian actions are 16 px links | Buttons |
| SYS-A12 | P3 | No skip link | Skip link |
| SYS-D3..D5 | P2 | Status four ways; everything a card; 12 px the commonest size | Design rules |
| SYS-P3 | P3 | Who is signed in asked twice again (a regression) | One request |
| SYS-P4 | P2 | 110–200 ms long task opening the booking sheet | Profile and memoise |
| SYS-L2 | P2 | Tamil home tiles cut their labels | Stack on narrow screens |
| SYS-A9..A15, SYS-D6..D11, SYS-L1, SYS-L4..L7, SYS-P5, SYS-P6 | P3 | Polish | In the roadmap |

### Commercial

| ID | Sev | Finding | Fix |
| --- | --- | --- | --- |
| COM-01 | P1 | Pricing says "free while we launch" and describes invoices; "your size sets the price" with no prices set | Say only what the price settings say |
| COM-02 | P1 | Sign-up and pricing promise online payment with no word that it is not yet verified | The unverified note |
| COM-05 | P2 | Court words for gyms, pools and boats (poster, footer, search) | As DSC-09 |
| COM-06 / COM-07 / FAM-06 | P2 | Demo data: kayak with no waiver, gym sold hourly, class under Gym, demo credit never made on a marketplace | Correct the demo |
| COM-10 | P2 | Business-type result on a phone buries its action | Action first |
| COM-12 | P2 | No automatic gym membership renewal in Malaysia | Say so in the gym guide; roadmap |
| COM-13..COM-15 | P3 | Tamil missing from one line; no terms on going live; public map tiles | Roadmap |

## 7. Roadmap

Ordered by dependency, user value and regression risk. Phase 1 is this change.

1. **Phase 1, correctness and foundations (this change).** The privacy, money and safety fixes above; the component
   layer; the customer and staff fixes that need no owner decision; the Play hub's queries; *Your play* completed;
   the account page reorganised; *Today* on the dashboard.
2. **Phase 2, structure.** The five staff areas with settings by relevance; the staff booking sheet for walk-ins; the
   personal agenda with clash warnings and a wider calendar feed; Classes & coaching as a destination; search grouped by
   venue with a map toggle.
3. **Phase 3, consolidation.** Remaining screens onto the component layer; the dashboard split by area (B95);
   `confirm()` gone; a per-route script budget.
4. **Phase 4, decisions taken.** Whatever the owner decides in section 8 (children's public names, a class's own
   activity, demand signals, desk powers).

## 8. Decisions for the owner

| # | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| D-1 | How a child's name appears in public. Today: first name and initial (owner decision of 4 November), the full name with a guardian's authorisation; AGENTS.md says a child's name is never public | (a) never public; (b) a nickname or entrant number; (c) first name and initial (today); (d) the full name with a guardian's say; (e) by age | (c) only where it is reliable (two or more words in Latin or Tamil script), else (b); never the name as typed; a preview for the guardian; (d) stays opt-in; then align AGENTS.md. Until decided, this change makes a name the rule cannot shorten show an initial only, which tightens and does not loosen today's rule |
| D-2 | A guest's starting activity on the home page | Most popular (ADR 0096); none; the same as search | None: all activities until chosen (made in this change as a design choice; reversible) |
| D-3 | Prices on cards | Lowest of all; per activity with its unit; none | Per activity with its unit (made in this change: the lowest of all misled) |
| D-4 | A class's own activity | Keep the room's; add one (a migration and a decision record) | Add it, defaulting to the room's |
| D-5 | Demand signals at low density | None; counts of opted-in players to venues (never under 3) | Counts to venues only, never under 3 |
| D-6 | Coach link scope | Accept; split secrets and remove codes (made in this change); require a coach account for writing | Split secrets (done); a coach account later |
| D-7 | The desk asking a manager | None; requests for price changes, earlier-day refunds and voids | Requests, logged |
| D-8 | Desk powers with wide effect (rain-out, weekly blocks, bulk resend) | Keep; manager approval above a count; per-venue switch | Per-venue switch, on by default, with a count in the confirmation |
| D-9 | Pricing on the install during the pilot | — | Free while launching, with no invoice wording; the approved plans entered when pilot agreements are signed |
| D-10 | Map tiles before a wide launch | Public OpenStreetMap tiles; a provider under contract | A provider under contract |

## 9. Built in this change

Filled in by the same change: see [section 9 of the audit's index entry](index.md#product-redesign-10-december-2026)
for where each finding stands, and the [release record](../development/testing.md) for the verification run.

## 10. Commercial readiness

Grounded in [production readiness](../roadmap/known-limitations.md#production-readiness) and the integrations awaiting
live verification.

| Stage | Ready? | Why |
| --- | --- | --- |
| Initial venue pilots | Nearly, with accepted risks | Needs: email production access, the first off-site backup and a restore drill, the operating entity and hosting country, an incident lead, native review of each language or the risk accepted. Online payment stays off until Billplz is verified. No pilot venue is recorded yet |
| Public marketplace launch | No | Few venues mean little reason for customers to come; online payment unverified; terms await legal review |
| Paid venue subscriptions | No | Platform invoices need a verified gateway; prices are not entered; no evidence yet that venues will pay |
| Broader Malaysian expansion | No | Also reviewed translations, approved WhatsApp templates, a MyInvois sandbox check; refunds by hand do not scale |
| More kinds of sporting business | The product partly, the offer no | Court words, the demo, automatic gym renewals (COM-05, COM-06, COM-12); door integrations unverified |
| Other countries | No | One country per install; Stripe unverified; Singapore's e-invoicing not built |
