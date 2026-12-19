# The marketplace

Running MySenam as a shared marketplace of independent venues: sign-up, going live, billing, suspension and storefront domains. Authoritative for venue onboarding and marketplace billing rules.

## Running the marketplace

With `MYSENAM_MARKETPLACE=on`, the install is the shared MySenam marketplace:
independent venues, players booking across them.

- **Businesses sign themselves up** at `/list-your-venue` (linked from the
  footer) and start straight away. Where the install asks managers for a
  second step (every manager on a marketplace), the form says under the
  password, before they sign up, that managers sign in with a six-digit code
  from a free authenticator app on their phone, set up the first time. Once they confirm their email, their
  account opens with the venue as a **draft**: theirs to set up — courts,
  rates, hours, staff, classes, passes, test bookings — and nobody else's to
  see. A banner on their dashboard, the first thing under the tabs, says it is a draft, lists anything missing
  (a court, a pin), and sends it to **go live**. It promises an email when the venue is live only where the install
  sends email; one that cannot (or only logs it) is told to look there, where the banner goes once it is live. Before
  the request it states the offer as `/pricing` does (`venueOffer()`: free while launching, or the least a month and the
  free months, with no commission), and before and after it that the platform owner approves each venue by hand (with
  `MYSENAM_AUTO_APPROVE_BRANCHES=on`, that a clean branch goes live on its own); no time is promised, as no setting sets
  one. Bookings made meanwhile are [test bookings](#test-bookings-before-going-live).
- **Going live is what the platform owner approves**, under *Venues & staff →
  Going live*, with the evidence set out — see *Checking a venue is real*. Not
  yet? They are told why, keep everything they set up, and can ask again.
- **Nothing reaches the public before then.** A draft is not listed,
  searched, or shown on the classes page; its page answers only its own staff,
  as a preview; customers cannot book it, join its waitlist or pay it online;
  and nobody is messaged about its bookings. One rule decides all of it
  (`src/lib/listing.ts`).
- **Drafts nobody comes back to go.** A business that never went live, and
  that nobody has signed in to for 90 days, is deleted with what it set up —
  unless it holds something of a customer's (a pass, a membership, credit, a
  payment, an invoice), which is left for the owner to look at. Everything else it set up goes with it, found from the database's
  foreign keys rather than a list (`src/lib/drafts.ts`), and one that cannot be deleted is left and the owners are told
  (`retention:stale-draft-not-deleted`): it never stops the rest of the day's retention run or a dashboard from opening.
- **Signing up does not say who works at a venue.** An address that already holds a staff account, or has a sign-up waiting, gets
  the answer a new address does and an email saying what it can do (at most one an hour); the page never says whether an address belongs to somebody
  at a venue. On an install that cannot send email nobody could be asked to confirm either, and it says so
  ([ADR 0057](../architecture/decisions/0057-staff-lookups-masked-secrets-and-an-audit-trail-for-owner-decisions.md)).
- **Stored credit is per venue** — see *Whose credit it is*.
- **Venues are invoiced monthly.** Each pays its own agreed fee if it has
  one; else its tier by size, once the owner has set tiers (see *Plans by
  size*); else `MYSENAM_VENUE_FEE` a month — from the date billing starts — set when it goes live, after
  `MYSENAM_FREE_MONTHS` (one, unless set). Setting up is free however long it
  takes; the free months count from going live. Every full month from then is invoiced once, on the
  first; a venue joining on the 16th has the rest of that month free, and
  nothing is prorated or back-billed. Venues that predate billing are not
  billed until the owner gives them a start date. Invoices are due in 14 days.
  Venue staff see theirs under *Venues & staff → Billing* and can pay online
  into **the platform's own Billplz account** (`BILLPLZ_*`), which is never a
  venue's: this is the platform's income. The owner sets each venue's fee and
  start date there, and marks a bank transfer paid or voids an invoice. Marking paid and voiding each need a reason (5 to 300 characters),
  and every one of those decisions, the fees and plans by size, grouping venues into a business, making staff its managers, adding or
  approving a venue and suspending or lifting one is in the [staff activity log](../features/reporting.md#staff-activity-log) with the
  owner's name and the figures before and after, where the venue's or business's own managers read it.
- **How MySenam fits a business** is explained at `/for-venues` (linked from
  the site's navigation): the visitor picks the kinds of business and
  activities and sees a day in MySenam for them, what is and is not supported,
  and the way on to `/list-your-venue` with the choice carried. It writes
  nothing ([the public guide](../features/venue-guide.md#the-public-guide)).
- **Prices are published** at `/pricing` (linked from the footer and the
  sign-up page), worked out from the same tiers and settings the invoices
  use, so the page cannot say one thing and the bill another.
- **An invoice more than 14 days overdue** (28 days after it was issued) takes
  every venue on it off the marketplace until it is paid: not listed, not
  bookable, not payable online. The venue's managers are emailed the invoice
  when it is issued and again three days before it falls due
  ([messaging](../integrations/messaging.md#the-platforms-invoice-to-a-venue)); a week
  after the due date, its staff are emailed once with the amount and the date it happens. When it happens, they and the
  owner are emailed; the dashboard keeps working and bookings already made
  stand. Paying it, or the owner marking it paid or voiding it, puts the venue
  back at once. It is worked out afresh from the invoices by the scheduler,
  and whenever anybody opens *Billing* (`src/lib/payment-holds.ts`).
- **The owner can suspend a venue, or a whole business**, with a reason its
  staff are emailed: under *Venues & staff*, on the venue (*Suspend*) or under
  *Businesses* (*Suspend the business*). Customers stop seeing it at once, as
  for an unpaid invoice; staff can still sign in, and bookings already made
  stand — cancel them separately if they should not. A suspended business
  cannot add a branch or send one live. Only the owner lifts a suspension:
  paying an invoice does not, and lifting one on a venue that still owes
  leaves it off for that (`src/lib/suspensions.ts`).
- **What a suspension, or a hold for an invoice, does for customers**
  ([ADR 0063](../architecture/decisions/0063-a-suspended-venue-tells-its-customers-sells-nothing-new-and-an-overdue-one-can-be-given-time.md)).
  Customers with an upcoming booking, class or lesson, a pass, a membership or stored credit there are
  emailed once ([messaging](../integrations/messaging.md#a-venue-taken-off-the-marketplace)), by the suspension's kind
  ([doors](../features/venue-operations.md#doors-and-turnstiles)); bookings stand and
  can be cancelled and refunded as usual. Nothing new is sold: passes, memberships, credit and gift
  vouchers are refused at the counter and online until it is back. A membership that renews itself is
  paused at the gateway meanwhile (nothing is charged for the time) and carried on after; this is built and
  tested against a fake Stripe only, and not verified against the real one. **Not built, and the owner's
  to decide:** pausing or extending pass and membership validity for the time off (a manager can extend a
  membership by hand). A suspension settles nothing; closing a venue for good is a
  [close-down](#closing-a-venue-for-good).
- **The owner can give an overdue venue time** without marking an invoice paid or voiding it: *Give time*
  on an unpaid invoice (*Billing*), with a date (at most 90 days ahead) and a reason. The invoice stays
  owed and as issued; the venue is not held for it until after the date, and its managers are emailed the
  date. A venue already held comes back at once; lifting a hold for payment on the venue is the same act
  (a date and a reason are needed). Both are in the staff activity log. A venue given time is not sent
  the overdue warning for that invoice.
- **A branch is not approved on its own** (`MYSENAM_AUTO_APPROVE_BRANCHES`) under a business with a branch
  suspended or held for an invoice, or with no branch live and open: the request goes to the owner, whose
  email says why.
- **Terms** live at `/terms`, for players and, on a marketplace, for venues.
  They are a starting draft written to match what the software does — who
  holds the money, who refunds it, whose credit is whose — and **not legal
  advice: have a Malaysian lawyer review them before relying on them.** Set
  `OPERATOR_NAME`, `OPERATOR_REG_NO`, `OPERATOR_ADDRESS` and `OPERATOR_EMAIL`;
  until `OPERATOR_NAME` is set the page says it has not been completed.

### Closing a venue for good

A venue leaves the marketplace through a **close-down**: decided by the team on 25 November 2026, the owner having delegated it
(DEC-03 option (a); [ADR 0093](../architecture/decisions/0093-a-venues-close-down.md), `src/lib/venue-closedown.ts`, migration 0385).
It is a state after live: **closing** from the moment it starts, **closed** once the owner marks it so.

- **Asking and starting.** A venue's manager asks under *Venues & staff → Close-down* (with a note); the owners are emailed and the
  venue shows *Asked to close* in the owner's list. Only the platform owner starts one, there, with the **closing date** (the venue's
  last day open, by its clock, today or later) and a reason its staff are emailed.
- **From the start, nothing new is sold.** No booking (online, at the counter, by its API, a class, a lesson, a waiting list's
  offer), sign-up, membership, pass, gift voucher, top-up or entry (tournament, league, ladder, team, a day's entry): each is refused
  with `VC_CLOSING`, naming the venue and the date, in the customer's language and the staff's. The venue leaves search, the map and
  every list; its page stays, with a notice that it is closing on the date. **Bookings up to the closing date stand.** Memberships
  that renew themselves are stopped at the gateway (the one in force runs on), the reminders that a pass, membership or weekly booking
  is ending are not sent, and **no venue invoice is raised for a month that begins after the closing date** (the month it closes in is
  invoiced as usual).
- **Customers are told once** by email what happens to what they hold there
  ([messaging](../integrations/messaging.md#a-venue-closing-for-good)).
- **What the venue owes, by type.** The close-down screen lists, with counts and amounts, each read from where it is kept: bookings
  after the closing date; customers' stored credit; unused pass entries; memberships running past the date (with what their unused
  months come to); tournament and league fees paid for events after it; refunds already owed (online, and counter money owed back);
  the venue's unpaid invoices. The owner sees who holds credit the venue owes; the venue's managers read the list (not the desk).
- **Settling, with the paths that already exist.** The platform never moves money itself; where the money is in the venue's own
  gateway account, the refund is the venue's, through that account.
  - *Bookings after the date* (any time after the start): cancelled by the venue as a closed day cancels them and **refunded in full
    the way they were paid**: credit back as credit, online through *Refunds owed*, counter money owed back at the counter; each
    customer told as for any venue cancellation.
  - *Memberships* (from the day after the date): stopped, with their **unused whole months counted from the closing date** given back,
    as a [manager's cancellation](../features/pricing.md#cancelling-a-membership) gives them back.
  - *Passes* (from the day after the date): cancelled with the **entries left refunded at the price paid for each**.
  - *Refunds owed*: refunded through the gateway where the venue's account is still connected and can refund; otherwise refunded in
    the gateway and marked refunded by hand with a note under *Refunds owed*, as always. Counter money is handed back at the counter.
  - *Stored credit*: where the venue owes it (credit is per venue and no other branch of its business is open), **refunded in money**
    by the venue or the owner outside the app, and recorded per customer with how (*Refunded by hand*, from the day after the date).
    Where another branch of the business is open, credit stays valid there and is not owed; where credit is the install's
    (`MYSENAM_CREDIT_SCOPE=platform`), it is not the venue's.
  - *Tournament and league fees* and *invoices* are settled where they are kept (the tournament or league; *Billing*).
  - Any line may be **marked settled with a reason** (settled outside the app, or nothing to do), kept with who did it.
- **Closed.** After the closing date, with every line settled or marked settled, the owner marks it closed. Customers see a plain
  *This venue has closed* page and nothing to book; its staff can still sign in and read its records, kept for the retention period.
  A customer's account erasure is no longer refused for credit, a pass or a membership there
  ([privacy](../architecture/privacy.md#erasure-keeps-the-books)).
- **Calling it off.** A close-down started by mistake can be called off by the owner (*Call it off*, with a reason) on or before
  the closing date, while nothing of it has been settled or marked settled; otherwise it is refused with the reason
  (`VC_CALL_OFF_SETTLED`, `VC_CALL_OFF_PASSED`). The venue sells again and is back in every list; everybody sent the closing notice
  is told once that it is staying open ([messaging](../integrations/messaging.md#a-venue-closing-for-good)), and its staff are
  told. **Memberships whose renewal was stopped at the gateway are not restarted**: the screen lists them, for the owner to ask
  those members to renew. A manager can take back their own request (*Take back the request*) while no close-down has started.
- **Logged.** Each step is in the [staff activity log](../features/reporting.md#staff-activity-log) with the owner's name, as is each
  booking, class, membership and pass it settled.
- **Not yet:** see [known limitations](../roadmap/known-limitations.md#closing-a-venue-for-good), including the question for a
  Malaysian lawyer on notice and refund timing, which the code does not settle.

## Test bookings before going live

A booking made while its venue is a draft is a **test booking**: the set-up
checklist asks for one, and staff try the counter, take a payment and print a
receipt on them (`src/lib/test-bookings.ts`, migration 0254). The checklist
and the guide say that, signed in as staff, the venue's own page gives the
counter's booking form, the one the front desk books customers with; customers
see their own form, with the same times and prices. The test bookings panel
says a venue cannot go live with a paid test standing only while it is a
draft. The database
marks each as it is written (`bookings.test`), whichever path writes it.
Bookings already made at venues still in draft when the migration ran were
marked too; nothing at a venue already live changed.

**A test is synthetic, or it is accounted for. Marking a booking a test never
takes money out of the financial records.**

- **It stays a booking.** It holds its court, and its receipt and credit
  notes are kept and numbered as any are. A receipt is never deleted or
  numbered again: one given in a test is reversed by a credit note.
- **Left out only of performance and the e-invoice**: the occupancy measures,
  the customer report, strikes, loyalty and review requests, and the month's
  [consolidated e-invoice](../integrations/myinvois.md) (no sale was made
  while the venue is a draft; at a venue that is live a test standing with a
  payment on it is money taken, so it goes in).
- **Never out of the money.** Its payments, refunds owed, counter payouts and
  credit stay where staff and the owner look for them (the owed lists, the
  reconciliation, the integrity check, the wallet and pass ledgers); the sales
  journal and the bookings export list it marked *Test booking*; the
  [cash-up](../features/payments-and-credit.md#cash-up) shows its receipts
  and credit notes in a block of its own, with its own lines by method and
  totals, and one line telling staff that if any of it was real money they keep
  that booking as real; the period report says what was paid on tests, apart
  from its figures ([reporting](../features/reporting.md#reporting)). Nothing
  of it is added into the real totals.
- **A stale draft holding any of it is not purged.** The 90-day clean-up of a
  draft nobody came back to ([privacy](../architecture/privacy.md#retention))
  leaves a business holding a receipt or credit note, a refund owed or paid back,
  a counter sale, a booking marked paid, or a hire deposit: a receipt is never
  deleted, and the draft stays for the owner to look at
  ([ADR 0064](../architecture/decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md),
  `tests/draft-purge.test.ts`).
- **Staff see it marked** *Test* in the day list.
- **Nobody is messaged about one**, however the message is written: a confirmation,
  reminder or alert about a test booking is written down as given up, with the reason,
  never sent (`src/lib/outbox.ts`), at a live venue too.
- **A test key makes them at a live venue.** A read and write API key ticked as a
  *test key* books test bookings, so an integrator can try a live venue's API
  ([lights, the change feed and test keys](../integrations/external-api.md#lights-occupancy-the-change-feed-and-test-keys));
  they are listed here for clearing like any other.
- **A manager clears them**, from the go-live banner (*Clear all test
  bookings*; the banner then says how many were cleared, and the day list and
  schedule read themselves again at once), or by ticking *Also clear my test bookings* when sending the
  venue to go live (unticked until asked). Each test booking still standing
  is cancelled with everything paid given back the way it was paid (credit
  to credit, a pass's entry to the pass, money paid online owed back on the
  payment), played or not; nobody is messaged and no strike is counted. One
  with kit still out on hire is left, and said.
- **Clearing says whether real money moved.** Where any chosen booking has a
  counter payment on it (cash, QR, transfer, card terminal, or a tick whose
  method was never recorded) the manager must answer, with nothing chosen for
  them (`moneyTaken`): *No, a try-out*: its receipt is reversed by a credit
  note and nothing is handed back, and the log says it was **declared
  synthetic** and by whom. *Yes, real money was taken*: each counter payment is
  **owed back** exactly as the venue's own bulk cancellations owe it
  ([owed back](../features/payments-and-credit.md#owed-back-after-the-venue-cancels),
  cause *test booking cleared, real money taken*): no credit note and no payout
  until a named person hands it back or gives it as credit from the day list,
  never reported as handed back before then, one taken on an earlier day by a
  manager. The answer is not asked for what was paid online, with credit or
  with a pass, which go back as they were paid.
- **Or keeps one as real** (an advance booking entered while setting up):
  *Keep as real* puts it in the figures like any other booking, on the days
  it was played and paid; not once its receipt's month has gone to LHDN
  consolidated without it. The log says who said it is real. A regular's weekly
  slot [brought across](../features/venue-guide.md#bringing-your-customers-across)
  while the venue was a draft is a test like any other: the list marks it
  *Brought across*, the banner says that *Keep as real* includes those slots (and
  that clearing cancels them too), and *Keep the brought-across slots as real*
  keeps all of them at once (`TestBooking.broughtAcross`).
- **Real money after going live is never a test.** When a booking's payment
  becomes *paid* (counter, online confirmation, credit or a pass) at a venue
  that has gone live, the database makes it a real booking at once
  (`bookings_paid_real`, migration 0259), so what is taken after going live is
  in the figures and the e-invoice like any sale.
- **A venue cannot go live with a paid test standing.** Asking to go live is
  refused (409, naming the codes) while any standing test booking has a payment
  recorded (paid, or money paid online or as a share towards it), unless the
  same request clears them with the answer above; clear them or keep them as
  real first. The platform owner's approval is refused likewise, with the
  count, for a test paid after the request, until the venue has dealt with it.
  Unpaid tests may remain.
- Clearing and keeping are a manager's (`MANAGER_ONLY`), each in the
  activity log (`booking.test_cleared`, `booking.test_kept`). The list stays
  on the dashboard after going live until none is left.

Clearing is offered, never automatic: going live is decided by the platform
owner, and a venue may have entered real advance bookings while setting up.
Only a test paid at the counter, online, in credit or by a pass at a draft
venue is held; the answers are the manager's own word, recorded, not checked
against the till (`tests/test-bookings.test.ts`,
`tests/test-bookings-money.test.ts`, `tests/cash-up.test.ts`,
`tests/components/test-bookings-panel.test.tsx`). Online money in those tests
is a stand-in gateway's, not a live check.

## Checking a venue is real

Nothing about a venue is taken on trust before customers see it, and nothing
is decided automatically either: the platform owner decides whether it goes
live, with the evidence in front of them.

- **A pin on the map.** Nobody has to hunt for it: the form looks up the
  address they type and puts the pin there (moving it again if they change
  the address, until they move it themselves), or, from inside the venue,
  *use my location* puts the pin where the phone is and fills the address in
  with what the map calls that place, if they have not typed one. They drag
  or tap the pin onto the entrance if it is not quite right (OpenStreetMap,
  through Leaflet). A tap below street zoom (15) puts no pin: the map zooms
  in on that spot and says to zoom in and tap the entrance, so a pin is never
  put down from the whole country's view; Malaysia's map opens over
  Peninsular Malaysia (`pinTap` in `src/lib/map-config.ts`). No pin, or a pin outside Malaysia, and the form is not
  accepted; an address the map does not know still needs a tap. A pin left
  where the address leads is shown as such in the checks below (0 km from
  the address).
- **The address, looked up.** When they apply, the address is looked up
  (Nominatim), and so is what the map calls the place at the pin. The panel
  flags a pin more than 1 km from where the address leads, a pin whose
  place doesn't mention the area they typed, an address the map doesn't
  know, and another business's venue listed within 150 m of the pin — and
  links to Google Maps and Street View at the pin. A new taman missing from
  OpenStreetMap is common; a flag is a reason to look, not to refuse.
- **A confirmed email.** Signing up emails a link, good for 7 days, and no
  account opens until it is followed. Signing up again from the same
  unconfirmed email replaces the first, and an unconfirmed one is deleted
  after 7 days. An install that cannot send email opens the account at once,
  and the go-live request says the email was never confirmed.
- **What it has set up.** Each request shows its courts, sports and rates,
  with a link to its page, which the owner can open while it is a draft.
- **Looked up again when it asks.** The details checked are the venue's as
  they are when it asks to go live, not as they were at sign-up.
- **What the owner checked.** *Approve* stays greyed out until they tick
  that they looked at the map, phoned the venue's number, found the
  business somewhere besides this form, and that any photos show this
  venue, which is said under it on the page. A venue waiting has a line on
  the owner's *Today* that opens the applications. What was ticked is recorded with the
  approval, and the venue keeps its pin.
- **Branches** are added by a signed-in manager as drafts, so there is no
  email to confirm, but they have a pin and the same checks when they ask to
  go live. With `MYSENAM_AUTO_APPROVE_BRANCHES=on`, a branch of a business
  that is already live goes live on its own only when none of the location
  checks flag anything; otherwise it waits like any other, with the flags in
  the email to the owner. A business may have 5 branches in draft at once.

Lookups go only to a Nominatim-compatible service the operator runs or has
licensed and names in `MYSENAM_GEOCODER`, cached and rate limited per visitor.
Unset, `off`, or set to OpenStreetMap's public server, nothing is looked up
and the panel says so (`src/lib/geo.ts`, `tests/geo.test.ts`). So does every
map where a pin is put in (`GET /api/geocode?status`): it offers no *Find the
address*, fills no address in from the phone's location, and says to put the
pin in by hand rather than that the address is not on the map
(`tests/components/pin-picker.test.tsx`). The platform owner's *Add a venue*
has the same map, and the venue is added with its pin; a venue not yet on the
map opens its *Listing and location* with the map showing.

## The map

The pin is shown on one map, the same everywhere it appears: *List your
venue*, a venue's page, a venue's and a branch's details on the dashboard,
and the owner's applications panel ([ADR 0114](../architecture/decisions/0114-map-tiles-from-one-configuration-with-an-origin-only-referrer.md)).

- **Its tiles are OpenStreetMap's** (`tile.openstreetmap.org`, zoom 0 to 19),
  named once in `src/lib/map-config.ts`, from which the content security
  policy allows them. OpenStreetMap's server is run by volunteers for light
  use and may block without notice; a provider under contract before a wide
  launch is the owner's decision D-10, with the alternatives compared in the
  ADR (S60).
- **It loads only when near the screen**, about a phone's screen away, so a
  venue page far above it fetches nothing for it; one tile per tile, never
  the doubled requests of high-DPI tiles.
- **What the tile server learns:** each tile's address holds only the tile's
  numbers, and each tile is sent with the site's origin as its referrer and
  nothing else (`strict-origin`), never the page's path or query. This holds
  after arriving on a page that sends no referrer and moving on within the
  site (B221). No page drawn for one person or whose address is a link's
  secret (My Booking, a group plan, an invitation) shows the map.
- **The credit**, *© OpenStreetMap contributors*, is a link under the map's
  bottom-right corner, tall enough to tap (B97).
- **If it cannot load**, its script or every tile failing, a quiet line under
  it says so (on *List your venue*: finding the address still places the
  pin); the address, *Getting here* and the links to Google Maps, Apple Maps
  and Waze keep working. A warning image the tile server sends instead of a
  tile looks like any tile, so the line does not show for it.
- **No test or script fetches a tile:** the browser suites and the audit
  scripts answer tile requests themselves with a grey tile
  (`scripts/lib/local-tiles.mjs`, B222).

If OpenStreetMap's usage-policy warning appears on the map, note the page
visited just before, and whether the warning tile's request carried a
`Referer` (the browser's network panel); a reload sends the origin again. The
warning seen on staging on 15 December 2026 was not reproduced; its likely
causes are in the ADR.

Tested: `tests/map-config.test.ts`, `tests/components/pin-map.test.tsx`, and
in Chromium `tests/e2e/map-tiles.e2e.ts` (Leaflet's tiles with tiles answered
locally; its production-build part runs with the end-to-end suite). Not
checked against OpenStreetMap's own server.

## Storefront domains

A marketplace venue can have its own website on the same server: `abc.com`
shows ABC's venues, under ABC's name, tagline, logo and colour, and nothing
else. The platform owner sets one up under *Venues & staff → Storefront
domains* — the domain, the name, and which venues it shows — and then:

points the domain's A record at the server. Caddy gets the certificate on the
first visit, once it has asked the app (`/api/tls-check`) and been told the
domain is a registered storefront, so nobody can point domains of their own at
the box and have it request certificates for them.

What changes on a storefront is what the public pages show. The home page,
search, classes and the venue list are only its venues; another venue's page,
and its availability, are *not found*; a one-venue storefront opens straight on
that venue's booking page. The colour replaces the brand blue the interface is drawn
in, so every button and link takes it, and so do *Book* and *Pay* (which are
lime on the marketplace), with white writing; the field behind the home page's
search becomes its palest tint. A colour too light for white writing on its
buttons is refused ([ADR 0081](../architecture/decisions/0081-the-brand-sky-blue-and-volt-lime-from-one-set-of-tokens.md)). The footer says *Bookings by MySenam*.
Confirmation and waitlist messages, and the page a customer returns to after
paying online, link to the venue's storefront rather than the marketplace.

What does not change is everything behind those pages: bookings, payments,
staff accounts, credit and reports already belong to venues, and work as they
always have. Customer accounts are the marketplace's, so somebody with one can
use it on any storefront (signing in again, since sessions are per domain).
That makes a storefront a window onto part of the marketplace, **not a wall
around a business's data** — a business that needs its own customers and its
own database gets its own copy, below.

Which storefront a request is for comes from the hostname alone, matched
exactly against the registered ones, with `www.` ignored. Anything else is the
marketplace. `X-Forwarded-Host` is ignored unless `MYSENAM_TRUST_FORWARDED_HOST=on`
— set that only behind a proxy that rewrites the Host header and sets this one
itself. Caddy passes Host through as it is, so leave it off behind the
DigitalOcean kit.
