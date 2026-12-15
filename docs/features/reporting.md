# Reports and exports

Authoritative for what venues can see about their business: period reports, customer reports, spreadsheet exports, the sales journal and the staff activity log.
Status: [feature status](../product/feature-status.md#reporting).

## Reporting

The daily dashboard answers *what is happening today*. A venue owner asks a
different set of questions once a month, and before this they could only be
answered by exporting the database.

Everything is keyed on the date the slot was **played**, not the date the
booking was taken, because that is how an operator thinks about a month.
[Test bookings](../product/marketplace.md#test-bookings-before-going-live),
made before the venue went live, are left out of the figures here and the
customer report, which are performance figures, but never hidden: the
period report adds one line under *Collected* saying how many paid tests stand
in the period and what was paid on them (`testTakings`), apart from the
figures, and the bookings export lists them with its *Test booking*
column.

- **Revenue** is split into *booked* and *collected*, so the gap between them is
  the number a venue chases. Cancellations are counted as their own figure
  rather than folded into revenue: a thin month should read as either "we sold
  less" or "they cancelled", never an ambiguous total. A no-show is counted only
  on a booking that stands; a hold that was let go unpaid
  ([paying online to hold a booking](payments-and-credit.md#paying-online-to-hold-a-booking)) is not a customer's cancellation and is counted apart,
  *holds let go unpaid* (`bookings.released`), outside *cancelled and no-shows*. Each figure has one
  definition, below, implemented once (`bookingMoney` in `src/lib/reports.ts`)
  and shown to reconcile with the sales journal over a scenario set
  (`tests/report-reconciliation.test.ts`;
  [ADR 0055](../architecture/decisions/0055-reports-reconcile-with-the-journal-and-einvoicing-keeps-going.md)).

  | Figure | Definition |
  | --- | --- |
  | **Booked** (`expected`) | The price of standing bookings played in the period (confirmed, and not an unpaid hold: [definitions](#definitions)), as booked, with any time added after a booking was paid ([more time on a booking](venue-operations.md#more-time-on-a-booking)); every breakdown of it (by activity, court, month, channel, tag and promotion) uses the same sum (`bookedValue` in `src/lib/accounting.ts`), so they add up to it. A manager's later adjustment does not change it (it is shown as *given back*). |
  | **Collected** (`collected`) | The money the venue holds for the bookings played in the period, as the sales journal has it: each booking's own receipt (the price less what friends paid on their own receipts) when it is paid and not paid with a pass; plus the deposit paid online and the friends' shares paid on it, and time added after it was paid, on their own receipts; less the credit notes taken off them (a goodwill price adjustment on a booking that stays confirmed, a place taken off, a cheaper coach, a refund); plus what the venue kept of bookings cancelled late (*kept*, below). The same figure, by how it was paid (`collectedBy`: a deposit or a share is *online*; time added, by the method it was taken), by activity and by month. |
  | **Still owed** (`outstanding`) | For standing bookings not paid in full, the price less the deposit and shares already paid on it (not the whole price). A booking paid in full, or with a pass, owes nothing. The headline says how many bookings it is across: only those with a balance above zero (`owingBookings`), never a booking given free or paid down to nothing, and no count at all when nothing is owed. The *Outstanding payments* list under *Money* names them (below). |
  | **Kept from late cancellations** (`lateKept`) | What the venue kept of a booking in the period cancelled late: its receipt, and the deposit and friends' shares paid on it, less the credit notes that gave the rest back (a late-cancellation fee, or all of it where late cancelling is not allowed; a deposit forfeited by one never paid in full). Inside *collected*. The tax on the fee is worked out on the fee itself, the credit note taking the rest of the receipt's. |
  | **Given back after payment** (`adjusted`) | Credit notes taken off the receipts of confirmed bookings in the period: price adjustments, places taken off, a cheaper coach. Inside no other figure; it bridges *booked* to *collected*. |
  | **Paid with a pass** (`passPaid`) | Confirmed bookings in the period paid with a pass, and what they came to at their price. **Not takings and not in *collected*:** the pass sale was the money (taken and taxed when the pass was sold, a row of the journal, *Passes*), and the booking is the pass being used. It is shown beside *collected* so the figures bridge. |
  | **Tax** (`tax`) | The sales tax inside *collected*: each booking's own, less its credit notes', plus that on the period's other receipts (passes, memberships, fees, deposits, shares) less their credit notes. |

  *Booked* is accounted for: *collected* less *kept*, plus *still owed*, plus
  *given back*, plus *paid with a pass*, is *booked* (a test asserts it). **The
  basis:** the report counts a booking on the day it was **played**, the sales
  journal on the day it was **paid**, so the two agree over a period that holds
  both dates of each booking; a booking paid before the period and played in it
  is in the report and not in that period's journal, and one paid in it and played
  after is the other way round. A deposit or share receipted by the gateway but
  never counted towards the booking (it was owed back) is in neither. A deposit
  that one payment held across several bookings (a weekly series) is shared
  between them by what each took of it. A share paid at the counter has no receipt of
  its own and so is in neither *collected* nor the journal. Counter sales, memberships, passes sold, fees and vouchers are not
  bookings: counter sales are their own line (`counterSales`), the rest are in the journal.
  Extras added to a booking after it was made, each on a receipt of its own
  ([extras added after booking](payments-and-credit.md#extras-added-after-booking)),
  are a line of their own too, *Plus extras added after booking* (`extrasAdded`:
  how many were paid for bookings played in the period and what their receipts
  hold, less their credit notes), outside the booking figures and in the journal.
- **Lights.** A court's [lights fee](pricing.md#lights) is inside each booking's
  price and so inside *expected* and *collected*; the report also shows it as a
  line of its own, *Lights* (`lights`: confirmed bookings in the period with a
  lights fee, and what the fees came to at the price booked).
- **Periods.** A report covers any dates from one to 400 days; the quick
  choices are the last 30 days (the default), **this week** (Monday to today)
  and **last week** (Monday to Sunday), this month, last month and the last
  three months. Every one is counted from the venue's own today, in its time
  zone, never the browser's or UTC's (at 1 a.m. on the 1st in Kuala Lumpur, UTC
  is still in the month before); weeks start on Monday (`RANGES`, `thisWeek`,
  `lastWeek` in `src/components/admin/ReportsTab.tsx`;
  `tests/components/reports-weeks.test.tsx`).
- **What changed.** Under each figure at the top (*collected*, *still owed*,
  *how full*, *cancelled and no-shows*) the report says how it moved against
  the period of the same length just before (`previousPeriod`,
  `headlineFigures` in `src/lib/reports.ts`, measured by the same functions as
  the figures themselves): this week so far against the same days of last
  week, a month against the 30 or 31 days before it. Money changes in ringgit
  and as a share of what it was, *how full* in percentage points, counts in
  number (`tests/reports-week-grid.test.ts`,
  `tests/components/reports-weeks.test.tsx`).
- **Utilisation** measures against hours that could *actually* have been sold —
  the trading day times capacity, less whole-day closures, any places staff
  took out of service and the time classes and competitions take
  ([definitions](#definitions)). Marking a court out for maintenance should not
  make the venue look idle, and an empty class is not an unsold hour.
- **Hours sold by time of day** is the one chart that changes a decision:
  it shows where peak really is, which is a question about the peak rate.
  An hour past midnight is labelled by the clock and *+1* (*1:00 AM +1*), in
  the chart, its busiest-hour line and its table, as the week grid's rows are,
  with a note saying the hours belong to the day they started on
  (`tests/components/report-answers.test.tsx`).
- **How full each hour of the
  week was** is the other side of it: a grid of weekdays (Monday first) by
  hours, each cell the court-hours booked over the court-hours open in that
  hour on that weekday across the period (`fullnessByWeekdayHour` in
  `src/lib/reports.ts`). Each piece of the courts' floor counts by **its own
  hours** on each date (a court's booking policy may keep hours of its own,
  `policyHoursOn`; ADR 0027 for hours set from a date), not on a day the
  venue was closed or the court out of service, and less its blocks; an hour
  is booked when a booking covers it, as the court or as a pitch over it
  (B11). An hour that was open and sold nothing reads 0%, so an empty Tuesday
  afternoon is visible; an hour nothing was open reads as closed. Hours past
  midnight belong to the day they started on, their row marked *+1*. On screen
  the weekdays are the columns and the hours the rows, so the grid fits a
  phone's width without scrolling sideways; each cell says its percentage and
  opens its hours booked and open. Shared facilities are measured
  in places (below) and are not in the grid
  (`tests/reports-week-grid.test.ts`).
- **Courts are measured by their floor.** Each piece of floor that can be sold
  on its own (a court, or each court under a pitch) is counted once: an hour of
  it is in use when any booking covers it, sold as the court or as the pitch
  over it, and it is taken out where a block or outage on either covers it. A
  hall sold as one futsal pitch every evening therefore reads full, not a
  third idle, and the pitch is not a third court's worth of hours to sell.
  Beside it the report gives what the courts took per hour of floor that could
  have been sold, and each court's line shows its own hours sold (a court with
  hours of its own is measured by them, as the week's grid is:
  `tests/reports-week-grid.test.ts`) and, where a
  court sharing its floor was booked, the hours it was **in use** (not free to
  sell) besides ([B11](../roadmap/known-limitations.md#fixed-since-the-audit);
  `tests/reports-floor.test.ts`).
- **The occupancy grid** (*Occupancy*, `getOccupancy` in `src/lib/store.ts`)
  shows each court's seven days from today, where the venue is, or from any
  day staff pick (a date, or a week before or after;
  `tests/components/reports-weeks.test.tsx`), by the same measure: place-hours booked
  against place-hours that could have been sold, which are the day's own
  hours times capacity, nothing on a closed day, less every place a block or
  outage takes out for its time. Two kayaks of six blocked for an hour take
  two place-hours, not the hour; the cell says how many were taken out
  (`tests/partial-blocks.test.ts`, `tests/components/occupancy-tab.test.tsx`).
  Under a resource taking [entries with no set time](venue-operations.md#entry-with-no-set-time)
  each cell also counts the people let in that day; they are a count, not
  place-hours, and are not in the percentage or the totals below.
  A court's cell counts the hours it was in use, so a court under a booked
  pitch shows that hour too. Below the courts each day has two totals,
  measured exactly as the report measures that day (`measureUse` in
  `src/lib/reports.ts`, shared by both): the courts' floor, counted once, and
  the shared facilities' places, apart. They are not the cells added up: a
  pitch over two courts booked for an hour is two hours of floor, not three,
  and a busy gym does not move the courts' figure. A row is left out where
  the venue has nothing of its kind (`tests/occupancy-totals.test.ts`).
- **Utilisation is reported twice**, for exclusive courts and for shared floors
  and pools (places sold against places offered: a booking takes as many
  places as it has players), never blended. The report's other hours (in all,
  by activity, by month and by hour of the day) count places the same way, so
  a gym session for three is three place-hours wherever it appears
  (`tests/occupancy-totals.test.ts`). A forty-place gym offers more place-hours in a
  fortnight than every court in the building put together, so one combined
  figure lets the gym decide the headline and teaches an owner nothing about
  either. The demo data is what made that obvious: courts read 13% while the
  building read 2%.

- <a id="what-the-venue-owes"></a>**What the venue owes** is the part a spreadsheet usually misses. Unspent pass
  entries are hours already paid for that somebody can still walk in and take,
  and lapsing memberships are next month's renewals. Beside them the report gives
  what the venue holds for customers **in ringgit**, as of today and not of the
  period (`liabilities.owed`, `venueOwes` in `src/lib/reports.ts`): stored credit
  where it is this venue's (credit is per venue on a marketplace); gift vouchers
  sold and not yet redeemed, unexpired (those past their date and neither redeemed
  nor cancelled are shown apart and left out of the total until the venue's adviser
  says how they are treated); deposits and friends' shares paid on confirmed bookings
  not paid in full and still to be played; deposits held on kit out on hire; and
  refunds owed (online refunds not yet made, and counter payments owed back and not
  yet handed back). The total is those, and **is provisional**: how each is
  treated in the venue's books is for its adviser, and the report says so. Passes are
  not in the total: they are sold as takings, and the one RM value the code already
  has for them, what voiding a pass with a refund gives back (its price times the
  share of entries left), is shown as an *estimate*, *unspent pass value*, apart.
  Memberships stay a count (no ringgit value is defensible). Stored credit is also shown
  to the platform owner for the whole install, because where credit is platform-wide it is
  bought at one counter and spendable at any: the platform owes it, not the venue that sold it.
  It is reported customer by customer, never netted: what customers hold
  (owed to them) is one figure, and apart from it what customers whose
  balance went below nothing after a chargeback owe (how many, and how much),
  labelled as not income. The two together are the ledger's total. A
  balance below nothing is a debt to collect, not revenue
  (`tests/report-venue-owes.test.ts`).
- **Money kept from a hire deposit** is a sale per reason: in the day's
  takings, on a receipt, and in the sales journal and exports under its own
  heading — *Hire: damage and loss*, *Hire: extra charges*, *Hire:
  penalties*, or *Hire deposits kept* for other reasons — and, in the
  export's *Tax basis* column, whether its tax treatment was a provisional
  default, the venue's unreviewed choice, or reviewed by the venue's adviser
  ([venue operations](venue-operations.md#money-kept-from-a-deposit)).

Two colours carry the whole tab and mean one thing each: the brand's blue is
money in hand, amber is money still owed. The pair is checked for colour-vision
separation and contrast rather than chosen by eye (in simulated protanopia,
deuteranopia and tritanopia the two stay at least ΔE 90 apart, against 58 for
the teal they replaced; [ADR 0081](../architecture/decisions/0081-the-brand-sky-blue-and-volt-lime-from-one-set-of-tokens.md)), both are direct-labelled and legended, and
every figure is also available as a number, so nothing is readable by colour
alone.

### Definitions

Each term the report uses has one written definition, here, and one in code
(`REPORT_DEFINITIONS` in `src/lib/report-definitions.ts`, which the management
CSV writes beside each figure); the SQL that decides which bookings a figure
counts is in the same file (`standingBooking`, `runningHold`, `lapsedHold`,
`staffCancelled`), so no query has its own reading
([ADR 0108](../architecture/decisions/0108-one-definition-per-report-term.md)).
Money and capacity are kept apart: a booking held for an online payment that
has not come is never money, and what it does now, take its slot, is shown
with capacity and beside *still owed*, not in it.

| Term | Definition |
| --- | --- |
| **Collected revenue** | Money the venue holds for bookings played in the period, as the sales journal has it: receipts less credit notes, with what was kept of late cancellations; never a pass's use and never an unpaid hold. |
| **Booked value** | The price of standing bookings played in the period (confirmed, not a test, not an unpaid hold), with time added after payment. |
| **Outstanding payments** | For standing bookings not paid in full and not paid with a pass, the price less the deposit and friends' shares already paid on them; the bookings it is across are those with a balance above zero. |
| **Active unpaid holds** | Bookings held now for an online payment that has not come (hold running, nothing paid): they take their slot, and are no money. |
| **Expired unpaid holds** | Bookings whose hold for an online payment ran out unpaid: let go, or about to be; neither booked nor cancelled. |
| **Customer cancellations** | Cancelled bookings in the period that the staff activity log does not record as cancelled by staff, the venue's API key or an AI assistant: by the customer, or by the app on their behalf. |
| **Staff cancellations** | Cancelled bookings in the period recorded in the staff activity log as cancelled by staff, the venue's API key or an AI assistant acting for staff (one by one, a day closed, a class called off). |
| **Physical occupancy** | Court-floor hours of standing bookings on finished days with a check-in recorded, over the sellable court-floor hours of those days; a floor, not a headcount, as only what was recorded counts. |
| **Reserved capacity** | Sellable court-floor hours taken by a booking that stands or is held now, whether priced or free. |
| **Revenue-generating utilisation** | Sellable court-floor hours taken by a standing booking with a price, over the sellable court-floor hours. |
| **Capacity occupied by classes and competitions** | Open court-floor hours taken by a class session (with or without enrolments) or a competition's court booking: occupied, not sellable and not paid utilisation. |
| **Unavailable capacity** | Open court-floor hours taken out of sale by an outage or a block staff set. |
| **Genuinely sellable court-hours** | Each piece of court floor's open hours on each date (its own, special hours for the date and hours from a date included), less unavailable and programme hours. |

What follows from them:

- **A hold.** A hold still running is not in *booked*, *still owed* or
  *collected*, and not counted as confirmed; the headline says apart how many
  are held now, at what price and for how many court-floor hours (*held for
  payment now*). Paid, it is booked and collected like any booking; run out,
  it is counted with the holds let go (*released*), whether or not the sweep
  has let it go yet. So the money reads the same whether the report is run
  during the hold or after it (`tests/report-definitions.test.ts`).
- **Cancellations** are split by who cancelled (*cancelled by*): a cancellation
  is the staff's where the activity log records it (a cancellation at the
  counter, a day closed, an outage, a rain-out, a class called off, the venue's
  API key, an AI assistant acting for staff), and the customer's otherwise. A
  customer's cancellation at a class-move link is logged for staff to read and
  stays the customer's. The [activity log](#staff-activity-log) is kept two
  years, so for a period older than that every cancellation reads as the
  customer's.
- **The capacity account** under *Capacity* adds up to the floor's open hours:
  open = unavailable + programme + sellable, and of the sellable hours, those
  reserved (paid, free or held now) and those not booked. Every piece of
  court floor is counted once on each date, by its own hours, special hours
  for one date and hours from a date included; an outage takes the whole day.
  In-use hours are clipped to the open hours, so no court and no floor reads
  over 100%. A staff booking outside opening hours is counted apart, *outside
  opening hours*, on the account and on its court's line, and in no
  utilisation figure; the hours booked (in all, by month and by hour of the
  day) still count each standing booking's whole length, as volume. A class session takes its court's floor for its time, with or
  without enrolments, as programme capacity; its enrolments are not bookings
  of the court. A competition's court booking is programme capacity too.
  Shared facilities keep their places and are not in the account.
- **Physical occupancy** counts only finished days, by the venue's own
  calendar, and says how many of those days' bookings have an arrival
  recorded, so a venue that does not check people in reads *not recorded*
  rather than empty.

Every date is the venue's own: periods, *today*, the counter's sales and the
journal are taken in the venue's time zone (`tests/report-definitions.test.ts`,
*dates on the venue's own calendar*). The same test reconciles the figures:
collected by method adds to *collected*, the booked identity holds, every
breakdown (activity, court, month, channel) adds to its total, the
outstanding list adds to *still owed*, and the two kinds of cancellation add
to *cancelled*.

### Where bookings came from

Each booking keeps the channel it came through and, from the venue's own link,
an optional campaign tag (`bookings.came_from` and `bookings.campaign_tag`,
migration 0386; `src/lib/booking-source.ts`), and the period report shows
**Bookings by where they came from**: for confirmed bookings played in the
period, how many, what they came to at the price booked, and what was collected
on them (the same *booked* and *collected* as by activity, kept from late
cancellations included), then **your own link, by tag**
(`bookingSources` in `src/lib/reports.ts`, `src/components/admin/BookingSources.tsx`).

| Channel | When |
| --- | --- |
| **MySenam search and listings** (`marketplace`) | Booked from a venue page reached through MySenam's own home page list, search results or open games list; their links say `?via=marketplace`. |
| **Your own link or website** (`venue_link`) | Booked on the venue's [storefront](../product/marketplace.md) (known by the address it was made to, whatever the link says), or from the venue's own link, QR code or poster, which say `?via=venue_link`. |
| **A link someone shared** (`shared`) | Booked from a venue page reached through somebody else's open game opened from its link, or from a [split](payments-and-credit.md)'s page for a friend's share (`?via=shared`). |
| **At the counter** (`counter`) | Made by the venue's staff: known server-side by who is booking, whatever the request says. |
| **Your API** (`api`) | Made with the venue's API key: known server-side. |
| **Other or not said** (`other`) | Online with no link saying where it came from, or one saying something not on this list (a booked-again link, a renewal, a waiting-list place claimed, an approval's booking, a class enrolment), and bookings brought across by a customer import. |
| **Not recorded** | Made before channels were kept. They stay empty: a channel is never guessed backwards. |

- **Set where it is known for certain.** The counter's and the API's come from
  who is booking. Online, the page that started the booking passes what its
  link said (the venue page, and the lesson pages it links to, carry `via` and
  `c` through the booking form and through a sign-in), and the booking route
  checks it against the list (`onlineSource`): a customer saying `counter` or
  `api`, or anything else, is recorded as `other`. It changes no price and no
  permission, so nobody gains by changing it.
- **A campaign tag** is the venue's own word for where it put a link (`?c=`):
  letters, digits, dashes and underscores, lower-cased, up to 40 characters;
  anything else is dropped, never trimmed into shape. It is kept only with a
  booking from the venue's own link. On the dashboard, under the venue's booking
  link, *Link for a poster or Instagram: add a tag* makes the tagged link, its
  QR code and its poster (the QR code carries the tag; the address printed under
  it stays the plain one, short enough to type).
- **Nothing tracks anybody.** A link says where it is from, and that is all: no
  cookie, no tracking pixel, no third-party script, and nothing about the person
  ([privacy](../architecture/privacy.md#where-a-booking-came-from)). The channel
  is kept for the booking's lifetime, as its other fields are.
- **In the exports and elsewhere.** The bookings export has *Came from* and
  *Campaign tag* columns (*Not recorded* for bookings from before); *all
  branches* adds the channels and the tags branch by branch; the platform
  owner's [overview](../operations/pilot-daily-operations.md#platform-overview)
  shows, of each venue's bookings in the last 30 days, how many came through
  MySenam's own search.

Tested in `tests/booking-source.test.ts` (the checks, every channel through the
booking route, the storefront, the counter, the API, the import, the database's
constraint, the report, all branches, the export and the overview) and
`tests/components/booking-sources.test.tsx` (the booking form sends what the
link said, the tagged link, the report section, the overview's column).

### All branches at once

A business of several branches (a badminton hall, a futsal centre and a gym,
say) reads its month in one place: under *Reports*, the venue list also offers
**All branches of** the business (`src/lib/business-reports.ts`,
`src/components/admin/AllBranchesReport.tsx`). It shows the period report of
each branch side by side, a column each, and a column for **all branches**:
booked, collected and by how it was paid, still owed, given back, kept from late
cancellations, paid with a pass, tax, counter sales, paid test bookings; bookings,
hours sold, how full (the courts' floor and the shared facilities apart, as
above), takings per hour of floor, cancellations and no-shows; what is still
owed to customers; and the four figures at the top for the period before.

- **Each branch's column is that branch's own report** (`venueReport`), exactly
  what choosing the branch alone shows, and **the total is those columns
  added**, figure by figure (`addBranches`), never a calculation of its own
  that could disagree. A share (how full) is worked out from the added hours,
  not by averaging the branches' percentages.
- **Stored credit is counted once.** Credit bought at one branch is spendable at
  every branch ([tenancy](../architecture/tenancy.md#businesses-with-several-branches)),
  so each branch's own report shows the business's whole credit. Here it is shown
  once, in the total, and each branch's *held for customers* is without it; the
  total is those added, plus the credit once. Passes, memberships, vouchers,
  deposits and refunds are each sold or held at one branch and add as they are.
- **One currency.** Venues have no currency of their own: every amount in an
  install is in its region's (`src/lib/region.ts`), so adding branches never adds
  ringgit to dollars. The report names it, and a test fails if a venue ever gains
  a currency column (`tests/business-reports.test.ts`).
- **The week's grid** is the branches' cells added: every branch's courts
  together, each hour in that branch's own time. **By activity** and **by where
  bookings came from** (each channel, and each tag by its words) are added the
  same way. **Money by month** (booked and collected amounts shown separately, once the
  period spans two months or more) is the branches' months added, month by month
  (`MonthTrend` in `src/components/admin/ReportsTab.tsx`, the chart one branch's
  report draws). Each court, the hours of the day, customers, coach pay,
  accounting and the activity log stay **per branch**, and the screen says to
  choose a branch for them.
- **The downloads** become one file of each kind (*Bookings*, *Online
  payments*, *Sales journal*, *Sales summary*) for all branches, each branch's
  rows as its own export has them under its name in a first `Branch` column; the
  summary adds *All branches* rows, the branches' summaries added
  (`addTotals` in `src/lib/accounting.ts`). One file with a column rather than a
  zip: the exports are already rows written by `toCsv`, the install has no zip
  library, and one file filters and pivots in Excel as it is. Each download is
  logged as an export in every branch's own activity log.
- **Who may:** a business's managers, for their business, and the platform owner,
  choosing any one business of more than one branch. A branch's own manager or
  front desk is refused (`403`), whichever business they name: they see their own
  branch and nothing else.
- **Up to 20 branches** (`MAX_BRANCHES`). Each branch's report is read on its
  own, one after another, which is quick for a business of a few branches; a
  business of more is asked to choose a branch.

Tested in `tests/business-reports.test.ts` (the total is the branches added, the
months added month by month, the credit once, the currency, who is refused, the
cap, the exports and the routes)
and `tests/components/reports-all-branches.test.tsx`.

### Customers

Below the money, *Reports* says who the customers were in the period
(`src/lib/customer-report.ts`): how many, how many booked here for the first
time ever and how many came back, bookings per customer, the share of bookings
played that nobody turned up for (a no-show today counts among them), and late cancellations. Then the ten best
customers by what they spent (money they paid: a paid booking at what its receipt shows less the credit notes
taken off it, plus a deposit paid online towards one; not the price of an unpaid booking, nor of one a pass paid, whose
entries are not money, nor a friend's share; a paid no-show counts, as the money was kept; [ADR 0068](../architecture/decisions/0068-money-hardening-credit-notes-are-not-cash-spent-is-money-paid-and-the-till-lists-every-payout.md),
`tests/customer-spent.test.ts`), with their hours and since when they have been
coming; and the regulars who have stopped: four or more bookings in the six
months before, none in the last 45 days and none coming, with a number to
call. A customer is a phone number however it was typed; demo bookings,
test bookings from before going live (a performance figure), class enrolments and bookings whose names the retention policy removed are
left out. Managers only, like the other reports.

**The period** is any from and to (up to 400 days), typed in the two date
fields, or one of *Last 30 days*, *This month*, *Last month* (its first day to
its last, as the accountant asks for at the start of the next) and *Last 3
months*; the exports below take the same period.

**Spreadsheets for the accountant.** *Reports* has *Bookings (CSV)*,
*Online payments (CSV)*, *Sales journal* and *Sales summary* for the period shown, its dates written in words on
the download line (*1 Oct 2026 to 30 Oct 2026*; the files' own date columns stay ISO for spreadsheets) (`src/lib/export.ts`): every
booking with its price, whether and how it was paid, promo discount, extras,
a manager's price adjustment, check-in and no-show, and
[where it came from](#where-bookings-came-from); and every payment taken
online with what is owed back.
They open straight in Excel (byte-order mark, quoted cells, and text that
would start a formula is kept as text; an amount is a number, so a credit
note's `-40.00` sums, pivots and imports: `toCsv` guards text columns only,
`tests/export-credit-note-numbers.test.ts`). Managers only, and each download is
in the activity log, since customers' names and numbers leave with it. For
every branch of a business in one file, see [all branches at once](#all-branches-at-once).

**The sales journal** (`src/lib/accounting.ts`) is what the accountant keys
into SQL Accounting, AutoCount, Xero or QuickBooks. It has one row for every
receipt and credit note dated in the period, on the venue's own calendar,
including booking receipts, which are drawn from the bookings when they were
paid; a booking that stops being paid (a chargeback lost) keeps its receipt in
its own period as a document of its own, and the credit note is dated when it
was lost. Each row carries the number, the customer, a category (*Court hire*,
*Classes*, *Memberships*, *Passes*, *Tournament entries*, *League fees*,
*Game shares*, *Stored credit*, *Gift vouchers*), the net, the tax inside it,
the gross and how it was paid, and in its last column whether it is a
[test booking's](../product/marketplace.md#test-bookings-before-going-live)
from before going live (kept, as every numbered document is, and shown in the
cash-up in a block of its own; left out only of the consolidated e-invoice). Credit notes are negative. Two categories are
marked *not takings*: **stored credit** and **gift vouchers** are owed to
customers until they are spent, so the booking they pay for is the sale (shown
as paid by *Stored credit*). A **booking paid with a pass** is not a row: the
pass was the sale, taxed when it was sold. *Sales summary* totals it by
category, the takings, and what was received each way. The journal and the
exports are the same whatever language the reader uses: each receipt's lines
are as written, even where the customer's own receipt says a built-in
concession's price in their language
([regions and tax](../product/regions-and-tax.md#tax-sst-and-gst)).

**Sending the same sales to Xero as they happen.** *Reports → Accounting* can connect the
venue's own Xero organisation and push this journal's rows (each row has a stable `ref`) as
sales invoices with their payments and credit notes with their refunds, instead of an import
by hand. It is optional, off by default, per venue, needs the install's approval of the
transfer abroad, and leaves the export and its two CSVs exactly as they are: they remain the
fallback and the way for SQL Account and AutoCount, which have no common cloud API. The
numbers cannot differ from the journal because they are the journal; a *Check against Xero*
compares the two and says plainly when they differ. How it works, what is sent and what is
never sent: [Xero](../integrations/xero.md).

### Staff activity log

**The staff activity log** (*Reports → Staff activity*, `src/lib/activity.ts`)
writes down who did what, when, at which venue and to which booking:
payments marked at the desk and how, bookings cancelled, moved or changed,
no-shows, court and price changes (as they were and as they are), refunds,
credit, passes and memberships sold or voided, promo codes, settings, and
staff added, removed or given another role. It answers "who cancelled my
booking?"; the till is squared at the end of a shift with the
[cash-up](payments-and-credit.md#cash-up), which front desk sees for its own
shift; search it by booking code
for one booking's history. Entries keep the person's name, so they read right
after an account is removed, and are kept two years.

A save of the venue's details is logged with only what it changed, by the names staff know (*Venue details: opening time,
closing time*), shown in the reader's staff language; a save that changed nothing writes no entry, and an entry written
before this, listing every field by its code name, reads as it was written (`src/lib/venue-changes.ts`).

A business's managers read, beside each of its venues' entries, what was done at **business level** (its managers invited,
removed, given another address or role, made managers by the owner, or the business suspended or lifted), which names no venue
(`staff_actions.business_id`, migration 0301). Entries from before that migration have no business and are read by the platform owner only.

The platform owner's own money and tenancy decisions are in it: an invoice marked paid or voided (with the reason they had to give),
a venue's fee and billing start and the plans by size (before and after), venues grouped into a business, staff made its managers,
a venue added, an application approved or refused, a venue or business suspended or lifted (each with its reason); and a booking
made or cancelled through a venue's **API key** is there as `booking.created` and `booking.cancelled` under `API key "<name>"`
([ADR 0057](../architecture/decisions/0057-staff-lookups-masked-secrets-and-an-audit-trail-for-owner-decisions.md)).

Every staff write is in it. A day closed writes one entry with what it
called off (`day.closed`: bookings, classes and their enrolments), a
`class.cancelled` for each class, and a `booking.cancelled` under each
booking's and enrolment's own code, worded as a single cancellation's with
why; cancelling a class, a rain-out and a court taken out of service do the
same for what they cancel. So do: opening a closed day again, scheduling
and changing classes ([changing a class](programmes.md#changing-a-class)),
blocking and unblocking a court, kit handed out and taken back with the money
kept from its deposit and how it was held, extras, notices, inductions
recorded and withdrawn (a participant by their id only), going live, new
tournaments, competitions and leagues, a tournament's details changed
([changing a tournament](tournaments.md#changing-a-tournament)), league fees
marked paid or not and players taken out, a failed message sent again (and
to which address, when staff corrected it), WhatsApp settings and packs,
photos, and an online payment account removed. Each kind of entry has words
in the staff languages (`src/lib/activity-labels.ts`, `ActivityPanel.tsx`).

`tests/staff-log-coverage.test.ts` reads every `POST`, `PUT`, `PATCH` and
`DELETE` handler under `src/app/api/admin` and fails for one that neither
writes to the log nor calls a function of `src/lib` that does, unless it is
on its list of handlers that need no entry, each with why: signing in and out
and one's own password, the platform owner's running of the install itself
(error reports, alerts, backups, retention runs, demo data, businesses,
storefronts, venue applications, the platform's invoices), a draft branch
added, and the set-up checklist. `tests/activity-labels.test.ts` fails for a
kind of entry without words, including one chosen by `? :`.


## Insights and the sections below the headline

The single-venue report opens with the period's headline figures and an
operational review, then folds the rest into sections that open on demand
(`ReportDisclosure`): money, capacity, demand, programme, competition and
attendance, customers, administration. The sections stay mounted while closed,
so folding them makes the page shorter, not faster to load. The all-branches
view asks for a compact report without the programme, demand and recurrence
queries it does not show.

Every insight is a figure from the period with the threshold that put it on
screen, and a link to where staff act on it under their own permissions;
nothing changes prices, sends a message or creates a promotion by itself, and
there is no generic advice and no estimate of what a change would earn.

- **The next seven days** (`upcomingFloor` in `src/lib/reports.ts`,
  `upcomingCapacity` in `src/lib/operational-opportunities.ts`): the courts'
  floor hours from tomorrow to a week on that are not booked yet, out of those
  that can be sold, measured exactly as utilisation is (`measureUse`: closures,
  blocks, outages, special hours, the floor once), and the day with most hours
  free, linking to that day's schedule and to the Occupancy tab, where
  [Fill My Empty Courts](pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour) offers them. Shown whenever the
  venue has floor to sell in those days.
- **Money still owed on days already played**: the day with the most still
  owed in the period, by the same balance as *still owed*, opening that day's
  unpaid bookings. Owed is not overdue; the venue's terms decide that.
- **Memberships and passes lapsing** between today and 30 days on, as of today
  whatever the period, linking to the lapsing list it counts (a membership
  already started; pass minutes and session entries never added together).
- **A court much emptier than its like**: at least 28 completed days, 20
  sellable hours per court, at least two peers of the same activity and
  capacity with comparable hours (within 0.75 of each other), the court at most
  40% used and at least 20 points under its peers' weighted figure.
- **An hour of the week that was nearly empty or nearly full**
  (`VenueOpportunities`): from the week grid, over at least 28 completed days
  ending before today, a slot with at least 20 available court-hours, at most
  25% used with at least 15 hours unsold, or at least 90% used; at most one of
  each. With recurrence evidence (at least four dates the slot was open, and
  the same pattern on at least 75% of them) it links to the schedule for the next
  such weekday, pricing and a promotion draft with the same-day hours filled in
  (an overnight slot is not prefilled).

These are observations, not causes or forecasts. Their thresholds are the
product's starting values, to be revisited with venues' data.

### The answer-first sentences

Each section that measures something opens with one sentence, in its summary
under the title, so it reads while the section is folded
(`ReportDisclosure`'s `answer`; `src/lib/report-answers.ts`, written in each
staff language by `src/components/admin/ReportAnswer.tsx`). The sentence is
worked out from the period's figures by fixed rules, never by a language model:
it compares with a real figure or says there is none, names no cause, and says
plainly when the data is missing.

| Section | The sentence | Without a comparison or data |
| --- | --- | --- |
| Money | Collected revenue against the period of the same length just before: rose, fell, or level (a change under half a percent is level), with both figures | Says what was collected and that the days before collected nothing to compare with; with nothing booked or collected, that there is no money to report |
| Capacity | The part of the week (weekday or weekend; morning to noon, afternoon to 5 p.m., evening, and after midnight) with the most sellable court-floor hours not booked, of those sellable; a tie goes to the earlier part | Every sellable hour booked; or no floor could be sold |
| Demand | The channel that brought the most bookings, of all of them | Not recorded (bookings made before channels were kept); or none played |
| Programmes | Class places filled of those offered; without classes, coached lessons; without either, competitions started and their entries | No classes, lessons or competitions |
| Customers | Identified customers who booked on the period's finished days, against those of the days before it, by number | No finished day yet; no customers; or nobody booked before to compare with |
| All branches | Collected revenue against the period before, for the total; and the branch with the most bookings, of all branches' | As above |

The administration section is tools, not a measure, and has no sentence.
`tests/report-answers.test.ts` covers every branch of every sentence (up,
down, flat, no comparison, missing) and that every language fills each one;
`tests/components/report-answers.test.tsx` that each reads in its folded
summary.

**Outstanding payments.** Under *Money*, the standing bookings not paid in
full, played or to come, by date, with the court, time (*+1* past midnight),
code, name, price and what is still owed, each date opening that day's unpaid
bookings; at most 50 rows, then how many more. It opens with which to follow up:
how many already played owe and how much, or, with none, how many still to be
played owe. A booking with nothing left to pay (given free, or paid down by a
deposit and shares) is hidden until staff ask to see it, and hidden again on
the same button (`tests/components/report-answers.test.tsx`).

No section adds a chart, a figure card or a colour for its sentence: amber is
still only money owed.

**Charts.** Every chart answers one question, starts its bars at zero, uses
the brand's tokens, fits 390 px without scrolling sideways, and has the same
figures as text or a table, so none is read by colour alone. The month trend
draws booked value and collected side by side on one scale from zero (a
negative month below the line), marks a month the period only partly covers,
and lists every month in a table beneath; outstanding is not their difference,
since adjustments, passes and late-cancellation money sit between them. Where a
table already holds the figures (sources, demand, customers), there is no
chart of them as well.

**Customers over time** (`src/lib/customer-retention.ts`): of the identified
customers who booked in the period's completed days (to yesterday), how many
also booked in the same number of days just before; and for the latest six
first-booking months whose following month is complete, how many booked again
in that next month. Fewer than five in a denominator shows the counts and no
rate. These are bookings by phone number, not attendance or churn; a name the
retention policy removed can move a customer's first booking.

**Demand** (`src/lib/demand-report.ts`): promotion uses on bookings that stand
(confirmed, not a test, not still held), counted by the booking's court's
venue, with the discount recorded and the booked value (not receipts, profit or
added revenue), the top 20 codes; a cancelled booking releases its use, so no
historic redemption rate is kept. [Fill My Empty Courts](pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour)
reads its offers' results by the same rule (`promoOutcomes`). Waiting-list
entries by the date asked for and their current status; at least five expired
on three dates for one resource and queue suggest reviewing it. A queue status
proves no payment, attendance or lost sale, and setup activity cannot be told
from real entries.

**Programme and resources** (`src/lib/programme-report.ts`,
`src/lib/activity-report-math.ts`): class sessions, the places offered and
confirmed non-test enrolments, coached lessons and their booked time, sessions
still to come in the period included; resources grouped by primary activity
and capacity model, the floor as utilisation measures it. Not attendance,
coach availability or profit; an inconsistent capacity shows no percentage.

**Competition and attendance** (`src/lib/competition-report.ts`): tournament
divisions, box league seasons and team leagues starting in the period, by
sport, counted for the whole event; entries are entry records, not people;
byes and void fixtures are left out, administrative outcomes kept apart from
results played. Check-ins on confirmed non-test bookings to yesterday say at
least one person arrived, not how many; a no-show flag wins; a register's marks
are declarations, apart from customers' absence notices, and a missing mark is
not an absence. No names, minors' details or rosters are returned. The SQL is
tested against a database (`tests/competition-report.test.ts`): entries and
withdrawals, no-shows, cancelled and void fixtures, administrative outcomes,
several competitions of each kind in and out of the period, check-ins and
register marks to yesterday by the venue's calendar, and another venue's
events, bookings and registers, the same in every respect, left out.

**The management CSV and print summary** (`src/lib/management-report.ts`,
`src/lib/management-report-csv.ts`, `ManagementPrint`): one aggregate row per
figure, each with its scope, dates, currency, unit and definition (a ratio as a
decimal, blank where unavailable); branch files have venue rows and
`business_total` rows that are not to be added together, and no customer
counts across branches. No customer's name or number is in it. The same
permissions, audit entry, 400-day limit and CSV writer as the other exports.
Print gives a headline summary for saving as PDF, not every chart and not a
statutory statement.

The liabilities summary shows pass minutes and session entries apart; the old
combined `passEntriesUnspent` field stays in the response but is not shown.
