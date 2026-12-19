# Group planning: one link for a group's game

How a group of friends settles a game on one shared link: a date poll anyone
with the link can vote in, the organiser's date, a court suggested from live
search, the booking made in the ordinary booking flow and shown to the group,
calendar entries, the existing game and split-payment pages, and restarting
on the same link when the booking falls through (*Save My Game*). This
document is authoritative for the plan link and what it shows; the booking,
the game and the money stay in their own documents, which it links to. Its
rows in feature status are the *Group plans* rows
([feature status](../product/feature-status.md#marketplace-and-discovery)).

Built for a casual WhatsApp group: nobody but the organiser need sign in, there
is one link from first vote to the day played, each stage asks one thing of
the organiser and tells friends one thing ([below](#what-each-stage-asks)),
and the link never books, pays or names anybody. How votes are counted, what
the calendar entry is, how the payment link is consented to and how long a
plan is kept are decided in
[ADR 0112](../architecture/decisions/0112-group-plans-voting-modes-calendar-identity-and-retention.md).

## The journey

1. **Start.** A signed-in customer on a court search (`/search`, times view)
   chooses *Create a date poll*: the search's date and one more, with the
   search's activity, area, time window, length and headcount (shown only where
   the search asked for more than one: one is the search's *not asked*). The
   organiser may give the plan a name of their own, up to 60 characters of
   plain text with no phone number or email address (`PLAN_NAME_LONG`,
   `PLAN_NAME_CONTACT`), since anybody with the link reads it; it heads the
   plan and its row on `/my-plans`, with the activity under it. The exact map
   pin, named participants and host mode stay out of the plan, as they stay out
   of a [shared search](discovery.md#sharing-a-search-with-friends). The plan
   is at `/plan/<token>`; *Share on WhatsApp* and *Copy link* are offered as
   soon as it is made, beside *Open your plan*, and again at the top of the
   plan above its dates.
2. **Vote.** Anyone with the link votes for one date, without an account, and
   may change their vote from the same browser; or, where the organiser chose
   it before anybody voted, one vote per signed-in account with a confirmed
   email ([voting](#voting)). Everybody sees the totals and
   their own vote (marked *Your vote*), never who voted. *Check current prices* shows, per date,
   the lowest whole-court price search returns now ([prices on a
   card](discovery.md#prices-on-a-card)); *Check live courts* opens the
   ordinary search for that date.
3. **Pick a date.** The organiser picks one date (*Pick <date>* for the one
   with most votes, or *Pick this date* on any), which closes voting. Friends
   then read that the date is chosen and that the organiser still needs to
   book a court, so nobody goes to a venue yet. A chosen date is never changed; a poll closed through the
   API with no date can still be given one. Friends may separately express
   non-binding interest for that date and the plan's broad time window
   ([interest check](#pre-booking-interest-check)).
4. **Suggest a court** (optional). *Find a court for this date* lists up to
   eight of the cheapest public, whole-court, timed results for that date,
   hours and length; *Suggest this to the group* saves one after the server
   checks it against live search again. Only the organiser sees it, marked
   *suggested, not booked*: friends go on reading that the court is not
   booked yet. A suggestion holds nothing and can be replaced.
5. **Book.** *Book this court* opens the venue's ordinary booking flow with
   the date, court, start, length and headcount filled in (counted as come by a
   shared link, [where each booking came from](reporting.md#where-bookings-came-from)).
   Everything about price, holds, payment and the receipt is the booking's own.
6. **Show the group.** *Show the group my booking* links the organiser's
   booking to the plan. With a suggestion, only a booking on that court and
   start counts; without one (the organiser booked first), their one booking
   that day starting within the plan's hours and of its length, which then
   becomes the plan's court and time. Two such bookings are ambiguous and
   refused. The booking must be the organiser's own account's, confirmed, and
   not an unpaid online hold: paid, a deposit paid, or a counter-pay booking
   whose booking attempt finished. Once such a booking exists, showing it
   becomes the organiser's next step on the plan (`groupBookingReady`). Friends
   then see *Booked* with the venue, court, date, time, address and *How to
   get there* (the venue page's [getting here](discovery.md#getting-here)),
   and the organiser is offered *Tell the group on WhatsApp*, a message saying
   what is booked.
7. **Before the day.** Friends add it to a calendar (an `.ics` file or Google
   Calendar). A signed-in friend who can already see a game on the booking
   opens it (*Open group game*); the organiser can host one (*Organise game or
   invite friends*), which opens the ordinary game form for that booking,
   private and with no share. If the organiser has split the cost on My
   Booking and turns it on after reading what it shows ([below](#what-the-link-shows-and-what-it-never-does)),
   *Pay your share* appears for everyone with the link.
8. **If it falls through** (*Save My Game*). When the booking no longer stands
   as the group was told (cancelled, deleted, moved to another court or time,
   another account's, or at a venue no longer public), friends see that it
   changed and to check with the organiser before travelling. The organiser can
   restart the same link on one of the plan's dates (the votes stay, labelled
   *original votes*), or ask the group to vote on two or three new dates. Then
   steps 4 to 7 again, the plan saying a replacement is being arranged until
   the new booking is shown, then that its calendar entry replaces the old
   one. The organiser's way to the old booking and its refund is *My
   Booking*. Nothing about the old booking, its refund, its game or its
   payments changes, and none of it is carried to the replacement: the
   payment link is turned on again for the new booking's own split, if at all.

The organiser's controls sit apart, under *Only you see this*, and are drawn
only for the organiser's own session; every one of them is also refused by the
server to anybody else.

## What each stage asks

The page reads where the plan stands from what it already shows
(`src/lib/group-plan-stage.ts`) and gives one next action. The organiser's is a
card near the top, its heading *Your next step: …* and one primary button; a
friend's is the status line, and once booked the session itself.

| Stage | The organiser's next step | A friend reads, and can do |
| --- | --- | --- |
| Poll open, no votes | Send the poll (*Share on WhatsApp*); choose casual or verified voting | Vote for the date that suits them; voting books nothing |
| Poll open, votes in | *Pick <date>*, the date with most votes (any other date on its card) | Their vote, which they can change; *Email me updates* |
| Verified poll | as above | Signed out: *Sign in to vote*; email not confirmed: how to confirm it |
| Date picked | *Find a court for this date*; *Show the group my booking* if they booked already; private advisory interest total | *<date> it is. Not booked yet: the organiser still needs to book a court*; optional interest check and *Email me updates* |
| Court suggested | *Book this court* | the same (the suggestion is not shown) |
| Booked elsewhere, matching | *Show the group my booking* | the same |
| Booked | *Tell the group on WhatsApp*; host a game, manage the booking, the payment link | The booked game first: venue, court, date, time, address, *How to get there*, *Add to calendar*; *Pay your share* and *Open group game* where they apply |
| Booking changed | *Rearrange this game*: restart on a date (the chosen one first) or a fresh poll | It changed: check with the organiser before travelling |
| Date passed | nothing | the date has passed |

A friend never sees the organiser's unfinished work: a suggested court, the
court search and *Check live courts* once a date is chosen, or the payment
set-up. *Share on WhatsApp* is on every stage but the last, and its message
says where the plan stands: the poll; the date with *not booked yet*; *Booked:*
with the activity, date, time, venue and court; or that the booking changed
and not to travel. None of it names anybody. Laid out for a 390 px phone
(everything wraps; long venue names break), checked in components, not yet in a
browser.

## Voting

- **Casual** (the default): anyone with the link, no account; one ballot per
  browser, changeable from it. The plan says, while the poll is open, that this
  cannot guarantee one vote per person (B182).
- **Verified**: the organiser turns it on (*Allow only one vote per signed-in
  account*) before anybody has voted. One ballot per account whose email is
  confirmed (by the sign-up link, Google, or a password-reset link; nothing
  new), the same ballot from any browser or device. The ballot carries the
  account, nothing more about the person; nobody sees who voted for what.
- **Changing the mode** is allowed only while the poll is open and the current
  round has no ballot, so no ballot is ever counted under a mode it was not
  cast in. A fresh poll deletes the round's ballots, so the mode can be
  chosen again then. Either way voting reserves and buys nothing, and the
  organiser picks the date.

## Pre-booking interest check

Once the organiser chooses a date, but before a standing booking is shown,
friends with the link can separately say *I'm interested*. Date votes do not
count as interest, and there is no automatic enrolment or payment consent.
The response is for the chosen date, activity, broad area and time window,
not the private court suggestion, a particular price or the exact start.
It is optional and does not change the organiser's next booking action.

One response per signed-in account with confirmed email, on any device,
up to 50 accounts per plan. The organiser is not counted. Only the organiser
sees the aggregate; each friend sees their own response and may withdraw it
while the check is open. No names, contacts or response list are shared.
This counts accounts, not verified individual people, attendance or funds.
It never blocks or automatically proceeds with a booking, reserves inventory,
joins a game, sends an invitation, creates a liability, or guarantees payment.

The check opens only for a chosen, not-past date in the current recovery
revision, and closes when the proposed time window passes or the booking is
shown. Showing a booking deletes interest records; a successful recovery
also clears them, even when original date votes are retained. The same link
may then collect fresh interest after a choice is made. A stale revision
cannot add or withdraw a response. Rows go with their account or plan on
deletion, including the ordinary plan retention pass. The account's own
export includes the response without the plan link. No new marketing consent
or matching demand signal is inferred.

There is no extended court hold in this check. The ordinary court search,
availability revalidation and checkout still determine whether a court can
be booked and what it costs.

## What the link shows, and what it never does

Anyone with the link sees: the plan's name if the organiser gave one, the activity, broad area, time window, headcount,
dates and vote totals; once the booking is shown, the venue's public name and
address, the court and the time, and whether it is booked. Never the organiser's name or
contact, a voter, a player, the booking code, its price or payment status, or
a game's identifier.

- **Votes** are kept as a key derived from a random first-party, HTTP-only
  browser cookie and the plan, never the cookie itself, or on a verified plan
  from the account and the plan, with the account; the plan shows totals and
  the viewer's own choice only.
- **Interest** is separate from votes: only the organiser sees the number
  of responses, and a signed-in friend sees their own response; no names or
  identities are shown.
- **The booking** is linked by its row, not by a code or phone number; the
  plan answers *booked*, *changed* or nothing. Managing it, paying for it and
  its refunds stay on [My Booking](booking.md#my-booking-drawn-on-the-server), reached from
  the plan by the organiser only (`/api/plans/:id/payment`).
- **A game** opens from the plan only for a signed-in viewer who could already
  see it ([open games](matchmaking.md#hosting-and-joining)); blocks are
  respected, and the plan never invites anybody, adds a voter to a game or
  unlocks a private game. Being found or invited stays opt-in for declared
  adults (ADR [0016](../architecture/decisions/0016-matchmaking-on-open-games.md)).
- **Pay your share** is the booking's existing friends' split
  ([splitting the cost](payments-and-credit.md#splitting-the-cost-with-friends)), never an
  opponent's half or a game's share, and appears only after the organiser
  turns it on for that split and that round of the plan (owner decision D8).
  Turning it on first shows, in a dialog, who can open it (anyone with the
  plan's link, including anyone it is forwarded to) and exactly what they see:
  the organiser's first name; the venue, court, date and time; one share's
  amount; how many shares are paid. Never a phone number, email, booking code
  or who paid. Nothing is sent until the organiser agrees. Each friend pays the
  venue directly. Turning it off takes it off the plan; a copy of the split's
  own link already sent keeps working, as it would had the organiser pasted it
  into the chat. The plan never creates, changes or settles a split. A
  booking with a game cannot be split (B112): there the organiser is told
  that friends pay their share in the game, from its page, with *Open group
  game* beside it, instead of being sent to split the cost (B296;
  `tests/components/group-plan-panel.test.tsx`).
- **Calendar entries** carry the venue and court, the start and end in UTC
  (written from the venue's own time zone) and the venue's address: no
  booking code, price, plan link or participant. They are snapshots. Their
  identity is the plan's, not the booking's: one event id per plan, a sequence
  that rises on each restart, so importing a replacement's entry replaces the
  original's in a calendar that honours event ids, rather than standing beside
  a cancelled one ([ADR 0112](../architecture/decisions/0112-group-plans-voting-modes-calendar-identity-and-retention.md)).
  A Google Calendar link carries no id: after a replacement the page asks
  friends to delete the old entry there. Nothing updates an entry by itself.

## Following a plan by email

A signed-in friend or the organiser whose email is confirmed may choose *Email
me updates* on the plan. An email goes when the date is picked, a booking is
shown, the booking stops standing, or the plan is restarted; not for votes,
suggestions or payment sharing. Changes between two sweeps make one email.
Each is a generic message in the account's language, through the ordinary
outbox and its daily limits per recipient, linking to `/my-plans` (sign-in
required): no plan link, venue, booking or person is in it. Before sending, the
outbox checks again that the account still follows, its email is still
confirmed, the plan has not expired and has not changed again. *Stop email
updates*, on the plan or on `/my-plans`, ends it. An account follows at most
20 live plans and a plan has at most 100 followers. Voting never subscribes
anybody, and nothing is ever sent to someone who did not choose it.

`/my-plans` (linked from Play's personal plans shortcuts and returning to Play) lists the plans the account organises (the way back to a link the
organiser lost) and the ones it follows. With none organised it says where one
starts, with a link to the court search's times (`/search?way=times`).

## Rules and limits

| Rule | Value |
| --- | --- |
| Dates | Two or three different dates, today to 90 days ahead, not already past at the end of the time window; the poll on a search starts with two |
| How long a plan lasts | Until the end of the day after its last date, in the install's time zone (owner decision D9); a fresh poll extends it to the day after its new last date. Then it stops opening and sending, and the scheduler's retention step deletes it with its ballots, poll history, payment-link consent, followers, the notice emails sent to them, and its link to the booking ([privacy](../architecture/privacy.md#date-polls)) |
| Ballots | At most 50 per plan (browsers, or accounts on a verified plan); a voter can always change their vote |
| Voting mode | Casual or verified, changed only while the poll is open and has no ballot |
| Rate limits | Votes 30 per 10 minutes per address, and on a verified plan per account too; each organiser action and following 10 an hour per account; *Pay your share* follows the split-share limit |
| Revisions | Every change carries the plan's revision; a page left open across a restart is refused and asked to refresh |
| Courts suggested or shown | Public, listed venues only; whole courts sold by time (no shared-places resource, game-sold lane or lane given on arrival, nothing needing a sign-off); on a venue's own storefront, only its venues |

## Recruitment hold preferences (not active)

The plan itself reserves nothing, and an open game still requires a standing
booking. A future recruitment hold would reserve a public, paid, whole timed
court separately from a booking, without a promise that a player will pay or
that the host will be reimbursed. A venue manager may record proposed bounds
under Online payments, beside (but distinct from) the ordinary pay-to-hold
settings, once holds are ready or while the venue has recruitment requests to
see through; until then the section is not shown (B317), and a preference
saved before is kept. It is clearly labelled inactive; the default is no
preference.
Only managers of that venue may read or save its preference. The settings do
not approve a slot and neither a request nor an environment setting can turn
the feature on.

The candidate rules in `src/lib/recruitment-hold-policy.ts` are provisional
until reviewed:

- An upcoming unbooked proposal on the organiser's own current plan, from
  an account with confirmed email; only an ordinary whole paid court with
  live availability and an online-pay-to-hold checkout. No free, shared,
  private, approval-only, arrival-assigned or game-priced inventory.
- Separate manager approval of that exact proposal, not merely saving a
  venue preference. The proposed maximum duration is 15–120 whole minutes;
  the venue can select a maximum of 1–3 simultaneous holds and a resale
  window of 120–1440 minutes before session start.
- At most one capacity hold over the life of a plan, one active hold per
  organiser across venues and one new hold per organiser per 24 hours,
  including holds they let lapse or release. No automatic extension.
- Expire at the earliest of requested duration, plan expiry or the resale
  window before start, rounded down to whole minutes. Refuse if fewer than
  15 minutes remain. Never treat this calculation as a claim of capacity.

The preference editor alone creates no approval, request or claim. The
staged integrated writer below validates these facts and bounds transactionally
against the real inventory, using the existing [claims constraints](../architecture/booking-concurrency.md#mechanisms),
while coordinating with competing bookings and the venue's current policy.
A real capacity hold must use a dedicated expiring claim rather than an
artificial confirmed booking. Checkout must convert only its own live
claim through the ordinary, server-priced booking and payment rules, without
a release/reacquire race; expiration, cancellation or changed proposals
must relinquish capacity without creating a charge. Neither interest nor
date votes qualify as payment consent. Review expiry/sweep, buffer and
linked-court handling, venue closure, privacy, caps, staff release and
late/duplicate payments; require fresh venue approval on rollout and run
both database engines and mobile journeys before activating anything.

## Recruitment holds (staged, not enabled)

A group plan, an interest check or its votes still reserve nothing. Migration
0535 adds a private source for finite, exclusive-court recruitment claims in
the same capacity ledger as normal bookings. The claims use the regular space
locks, exclusion and buffer rules; when the expiry passes they are no longer
shown as occupying time and the expiry sweep or conflicting booking releases
them. A hold has no booking code, payment, game or player contact details, and
does not entitle anyone to check in. Staff see a generic temporary hold, not
the plan token or host's identity. The source binds the exact court, interval,
expiry and plan owner, with at most one record for the lifetime of a plan.

This is infrastructure only, with no customer or staff approval route or live
rollout; the internal approval-to-claim adapter is described below. Before activation, the approval and checkout transactions must
revalidate the current plan revision, venue opt-in, exact manager-approved
slot, public whole paid court eligibility, the host and venue quotas, the
global cooldown and resale window, and online pay-to-hold checkout. The
ordinary checkout converts to a time-limited, unconfirmed ordinary payment
hold, never a booking standing without its required payment or a platform
financial guarantee. The staged checkout adapter is described below;
payment failures and late-payment recovery remain to be verified. The database fixtures in
`tests/group-plan-recruitment-claims.test.ts` cover the staged capacity
source; PostgreSQL and PGlite verification is still required.

## Recruitment approval and quota fencing (staged, not enabled)

A host explicitly requests a hold for the exact currently proposed court,
date and interval. The private request expires after at most 30 minutes;
it occupies no time and uses no grant allowance. Each changed proposal,
including a change back to its former time, advances its separate generation
so a prior request cannot be approved. A freshly authenticated manager at
that venue must approve the exact request. Before recording a grant the
transaction checks verified ownership, expiry, current unbooked proposal,
current venue opt-in and bounds, available ordinary paid exclusive court
and active online pay-to-hold. It clips the grant to the venue's resale
window and plan expiry.

The grant transaction writes account and venue fences in that order to
serialize competing approvals. It checks one lifetime grant per plan, one
live grant across venues per host, each venue's configured simultaneous
limit (one to three), and a 24-hour cross-venue account cooldown. Its
watermark survives plan deletion; account erasure removes it. The integrated
capacity adapter writes the real shared-ledger claim in that transaction:
a failed adapter rolls back approval and cooldown. It may not perform
external side effects. Requests and approval records are not public; an owner
export excludes the share token and manager identifier.

No customer or staff route is enabled in this draft. The internal release
lifecycle and checkout adapter are described below. The approval list,
customer/manager interface, gateway settlement/recovery verification, retention
review, independent migration integration and real PostgreSQL race
verification remain prerequisites.
The approval tests substitute policy and eligibility, but now exercise the
real capacity adapter in the database. They do not make payments or bookings.

## Integrated recruitment grant (staged, not enabled)

The exact-slot manager-approval transaction now calls the ordinary claim writer
for the selected court with that activity's real operational buffers and
separation. An additive foreign key binds every recruitment hold to the
manager-approved request's plan, owner, venue, court, recovery revision,
interval and grant timestamps. Before approval commits the transaction
verifies that every space of the court has an active claim. A false return,
no-op writer, database conflict or other failure rolls back both grant and
cooldown. A real claim cannot be made by requesting approval alone.

Exact-court eligibility is checked from the ordinary public booking policy,
quote, advance window, approval requirements and occupancy; choosing a
different cheaper court is not a substitute. Shared-place, game-sold,
arrival-assigned, class-only, per-player, hired, free, private and
approval-required resources are excluded at this stage. No payments,
bookings or game access are created. Both readiness constants remain false.

Before activation: manager/host routes and interfaces, checkout and late
payment/refund handling verification, abuse throttling,
and real database and browser verification. See the [roadmap](../roadmap/roadmap.md).

## Recruitment release and waitlist recovery (staged, not enabled)

Migration 0603 gives an unapproved request a terminal withdrawal or decline;
a manager's decline is final for the same proposal generation. An approved
grant can be withdrawn by its authenticated owner or a freshly authorized
venue manager. Duplicate release is idempotent; the consumed plan and
24-hour cooldown remain consumed. No booking, charge, refund, or payment
obligation is created. The scheduler prunes expired cooldown watermarks.

Expiry (including an ordinary checkout's lazy expiry sweep), proposal
generation changes, shortened plan expiry, date closure, venue opt-out or
unavailability, payment account removal/disablement, overlapping court
outages and changes to a whole court's linked parts end the affected grant.
The grant's release reason, deactivation of its live/archived claims, and
deduplicated court/day work for the existing waitlist commit together.
A plan/account deletion cascades to inventory and also queues court/day
work without a personal identifier; a released grant cannot be revived.

The scheduler processes up to 100 due court/day entries per run with
the normal eligibility and offer writer. It retries still-waiting future
entries after 15 minutes; another successful release makes the day due again.
Ordinary bookings can take free inventory before the scheduler offers it;
this does not introduce an exclusive priority guarantee. Adjacent business
days affected by turnover or overnight intervals, arbitrary court configuration
edits, cross-connection lock contention, and recovery after migration
require further verification before activation. The regression fixtures
are authored but not executed.

## Recruitment checkout conversion (staged, not enabled)

The authenticated organiser can internally hand the exact active grant
to the ordinary booking engine, not to a separate provider or shared-money
ledger. The server rechecks account/phone, current proposal generation and
range, full court spaces, current venue policy and online pay-to-hold,
ordinary access, house rules, unpaid limits, safety and the current waiver
(already signed if required). The organiser supplies an explicitly accepted
total in cents; the ordinary booking price is authoritative. A changed or
zero price, refused booking or missing capacity rolls back the whole
handoff. No network operation takes place inside it.

Migration 0604 records the terminal conversion and its one booking ID,
replaces provisional claims with ordinary booking claims under the venue,
plan, request and space locks, and writes the payment hold and confirmation
owed record in the same transaction. The ordinary waitlist has no free
space from conversion. A deferred constraint refuses a terminal conversion
with no link, and the link writer checks the exact ordinary held booking.
A retry by the same host returns the same booking and payment status, even
if that booking has expired or been cancelled; it never restarts the timer
or grants another booking. A lost/erased booking cannot be replaced by
replaying the grant. Deleting the plan does not cancel the actual booking.

The ordinary initial hold and one payment-page extension cannot overrun the
approved resale floor (or a stricter current floor); the deadline belongs
to the booking independently of the plan. A new gateway page must fit the
full normal payment-page duration with a one-minute margin. Near the cutoff
only an otherwise reusable page is allowed. The venue's own required
payment or deposit determines when it stands. Remaining balance is the
booker's responsibility under normal terms, not a payout to the host or a
platform guarantee. The existing game and split restrictions refuse
unpaid held bookings, and the unpaid hold cannot confirm the shared plan.
Ordinary expiry cancels it and releases the booking for the waitlist.

This adapter and the gated private customer and manager routes below are
staged; neither readiness flag is switched on. No user-facing UI is exposed.
The route uses session authority and storefront scope, explicit current
booking terms and accepted price, rate limiting and private response filtering. Verify migrations 0604–0605 on PGlite and PostgreSQL, real
separate-connection races, gateway page start, counter settlement and all
booking/payment-hold consumers before activation. The staged settlement
rules below also require verification.

### Recruitment payment settlement (staged, not enabled)

Migration 0605 marks the ordinary online payment as a recruitment checkout;
the non-personal marker survives removal of its booking link. A payment
page is for precisely one converted booking, including subsequent balance
payments. It cannot be bundled with other unpaid bookings. An amount-less
or unconfirmed paid observation leaves it pending; an explicit gateway
mismatch uses the existing unapplied-payment and staff-review path.

For a matching gateway observation, the payment claim, confirmed payment
or required deposit, removal of the payment hold, recorded received amount,
and excess/unapplied refund liability commit together. A deposit stands
the booking but leaves the remaining balance due. Repeated callbacks do
not apply the money twice. A second distinct paid page, a paid report after
the hold expired, or a payment with no longer-valid booking linkage is owed
back rather than counted again. A trustworthy on-time provider timestamp
may settle a still-live booking, never one already released. An underpayment
does not stand the booking; an overpayment applies only what was owed and
records the excess for refund. Subsequent inconsistent observations need
staff reconciliation; no second automatic allocation takes place.

The normal venue refund and receipt mechanisms remain: Billplz refunds
are made by staff in the provider dashboard and marked refunded; Stripe
uses its existing refund mechanism. Returning unapplied excess does not
credit a valid deposit receipt; ordinary cancellation/adjustment rules
credit the actual sale. No host payout, new platform wallet or supplier
payment guarantee. These are staged rules, not verified results: the
regression fixtures cover synthetic Billplz page creation and settlement
observations, not actual signed provider reports, counter payment,
chargebacks or real refunds. Synthetic concurrent page-creation tests are
authored but not executed.
Billplz pages may remain payable after the hold ends; money arriving after
expiry is recorded as refundable, not as a reopened booking. Converted page
creation now takes a two-minute database lease per booking (migration 0609),
revalidates the credential, venue, price and payment window before reuse and
after provider creation, and refuses a competing deposit/full/provider page
during the ordinary reuse window. The payment API also enforces the request
storefront's venue scope. A stale provider response with a known bill
reference is recorded but its URL is not issued; any verified money received
on it is owed back. This is not provider-side idempotency: a crash or uncertain
network result may leave a bill with no known reference, and older Billplz
pages can still be payable. Independent-connection and real provider
verification remains necessary. Real gateway, database, refund and
recovery checks remain activation blockers.

### Counter settlement (staged, not enabled)

A converted booking can be marked fully paid at the authorised venue's
counter while its exact hold is still live (or for the remaining balance
after a deposit). The booking-list payment action shows the amount due,
asks for the payment method and sends the amount in cents that staff saw.
The booking lock verifies that amount again: a deposit or price change
makes the previous counter intent stale, even if payment status is still
unpaid. An expired or released hold, active gateway-opening lease, payment
page younger than 24 hours, or unresolved gateway evidence blocks counter
collection. Staff should confirm the payment before accepting cash; the
software cannot stop a physical payment independently of the record.

A counter payment clears the initial hold in the same transaction and
queues the normal booking confirmation, or records the outstanding balance
without changing an earlier deposit. An initial counter confirmation
cannot be toggled back to unpaid (use manager correction/cancellation);
a counter balance with a valid deposit can use the usual desk/manager
correction rules. Older known pending pages are retired for application
before taking counter payment; any later verified funds are refundable,
even after a counter balance correction. Converted callback settlement
locks the booking before the payment and rereads the closed-page flag
under that lock. No synchronous request to void a provider bill is implied.

Combined check-in-and-payment and unpaid extension-and-payment are not
offered for converted booking-list rows; record payment separately against
the current balance. An older client calling those combined routes without
the required amount cannot mark a converted booking paid; it may still
complete the attendance or time change, with a payment error. Other tender
paths (credit, passes, accounts), chargebacks and provider reconciliation
still require review before activation. Synthetic counter/online race cases
are authored, not executed.

### Chargeback reconciliation (staged, not enabled)

Migration 0610 records a converted payment's actual booking allocation at
settlement, and records the exact full/deposit payment identity on the
booking. A duplicate, late, retired or otherwise unapplied page has a zero
allocation, even though its original booking link may remain. Pre-migration
synthetic paid rows deliberately have an unknown allocation.

For a converted dispute, the signed provider report must identify the
payment and have a positive safe-integer amount in the install currency.
The dispute identity belongs to that payment, and a terminal outcome is
monotonic: duplicate or stale open observations cannot reapply a loss.
Contradictory terminal reports, changed evidence, unverified amounts, an
unknown settlement, or overlap with in-flight/unmatched refunds require
review. A verified loss covering only an outstanding unapplied/excess
amount is counted against that refund liability, with no booking or sale
reversal. A clean whole loss of the exact current online full payment (or
the exact sole deposit before another contribution), with no refund
overlap, credits that sale and removes only that allocation. It leaves
the booking confirmed but unpaid as applicable; there is no new hold or
automatic court release. Recover the debt through the ordinary booking
payment/cancellation flow.

Partial applied losses, mixed/adjusted sales and losses against a pending
payment are deliberately not guessed at. They are visible review cases
in the venue's dispute panel. Open or unresolved review disputes suspend
new outgoing refunds, credit refunds and retry of ambiguous refund claims
on that payment; incoming refund evidence is still recorded. Unresolved
applied/unknown disputes also prevent new online or counter collection
against the booking. A late successful settlement of a page with unresolved
dispute evidence is held unapplied with outgoing refunds paused. The
panel does not assert that a provider refund or chargeback has been
returned twice. Ordinary non-recruitment dispute processing is unchanged.

A venue manager (never the desk) reconciles one review case at a time
with *Reconcile* on that panel: the final result they checked in the
venue's own gateway dashboard, *won* (no money left the venue) or *lost*
with the whole amount the gateway took back on that dispute, and a note
of 3 to 500 characters, confirmed before it is sent. The money went
between the customer's bank and the venue's account; MySenam records
what the manager verified and holds none of it. The request carries the
case's token as the screen read it, and every provider report written to
the dispute changes it, so a stale screen is refused and reloaded.
Another venue's case is not found. In one transaction, under the
booking, payment and dispute locks:

- *Won* changes no booking, payment, refund or receipt.
- *Lost* is refused above the payment less what already went back
  (refunds, earlier reconciled losses and unmatched gateway refunds), on
  a payment not recorded as paid in full here, or while a refund on the
  payment still waits for the gateway's answer (it may or may not have
  gone through; reconcile once it has gone through or failed). What this dispute has
  not already reconciled first settles any refund still owed on the
  payment, as the customer has that money back; only the rest comes off
  what the booking counts as paid: a full online payment's booking is
  unpaid with all but that counted, a deposit counts that much less. The
  booking stays confirmed with exactly that balance due again (no hold,
  no court release, no cancellation), and its receipt is credited by
  exactly that amount (a credit note at the receipt's tax). No refund
  becomes owed for it; recover the balance through ordinary collection.
- Either way the outcome, who, when, the amount, the note and the review
  reason it cleared are kept on the dispute, the review reason is
  cleared, so refunds and online or counter collection on it resume,
  and the staff activity log records it (`payment.dispute_reconciled`).

A case is reconciled once: the same request again changes nothing, and a
different one is refused. Cases the screen cannot reconcile stay paused
and say so: a booking changed since the payment was applied (a deposit
then a balance, cancelled, several bookings), an earlier automatic
adjustment on the dispute that would need undoing, or a refund on the
payment still waiting for the gateway (M44 in
[known limitations](../roadmap/known-limitations.md#money-m)). The
cases in `tests/group-plan-recruitment-capacity.test.ts` and
`tests/recruitment-dispute-clearance.test.ts` were run on PGlite with a
fake gateway, not on PostgreSQL or against a real dispute.

### Private recruitment workflow (staged, not enabled)

The organiser's signed-in session, never the shared plan token alone, reads
and acts on the exact requested proposal. The owner read returns a current
eligibility candidate, the request/hold state with server expiry, and a
normal member-aware quote and versioned booking terms only when relevant.
Converted booking codes are visible only to their booking owner, never to
friends on the plan. The owner must explicitly accept the current ordinary
terms version and the exact price before conversion; stale terms or price
make no booking. Existing waiver checks remain, including a prior signature
where needed. Withdrawal remains possible regardless of the request
throttle, without cancelling an already converted booking. Storefront
scope limits all these reads and actions.

The manager queue is a private, branch-scoped read of still-pending requests
and active grants, with a maximum of 50 rows. Front desk cannot read or
decide it. It returns no host name, contact, plan ID, participant data or
booking credential; approval rechecks the exact snapshot and actual
capacity. Decline/release has no approval throttle. Successful decisions
are logged using the numeric request reference, not the plan token.
Expired rows do not occupy the queue.

Requests recheck current eligibility at admission and again at approval.
Pending admission reuses the real account and venue fences in the existing
lock order. Limits are three live unanswered requests per account across
plans/venues and 24 per venue across accounts, separate from the one
active grant and venue grant cap. A live grant or cooldown prevents a new
request. Retries of the same unanswered request return the same ID; a
withdrawal or expiry frees a pending allowance. Requests use a four-per-hour
account throttle and 20-per-hour address throttle; reads and checkout/
approval have independent limits. Neither changing a proposal nor moving
to another venue gives a fresh account request allowance. These fixed
limits are conservative initial defaults; shared rate-limit deployment is
needed for multi-instance HTTP limits. Empty account fences are pruned
once no unexpired pending request or recent grant remains.

Both readiness constants must be true and the shared operational switch
must be open for new requests or approvals. Both constants remain false.
Recovery endpoints for an already committed, correctly scoped request
remain available to its owner or venue manager during shutdown. Test
fixtures substitute only the code gates, not the database pause, and
exercise real synthetic database data, role checks and booking conversion;
they have not been run. Accessibility, native language review, actual
notification/Gateway/refund/terms verification and independent database
races remain activation prerequisites.

### Private recruitment screens (staged, not enabled)

Only the signed-in organiser sees the private request, exact interval, expiry and checkout state; no private fields enter friends' responses. A pending request does not reserve a court. A held grant replaces the ordinary court checkout action: the organiser must explicitly accept the current total and booking terms before converting. A changed quote clears consent. Conversion moves to ordinary My Booking for payment, not a group confirmation. An uncertain network result blocks conflicting actions until a verified refresh. Visible tabs poll at 30-second intervals; the countdown is informational and the server makes the expiry decision.

Managers see a venue-scoped pending/active queue beneath Online payments when admissions are open or their venue has recruitment history; paused queues have no approval action. Every approve, decline or release is confirmed against the displayed slot; an end decision requires the expected pending/held state so a stale decline cannot release an already approved grant. No organiser or participant contact is displayed. Customer copy is supplied in four languages and manager copy in three; native review is outstanding. Component and route regression tests are authored, not run. Automatic private email notices are staged below; shutdown and actual accessibility/browser verification remain prerequisites.

### Private recruitment decision notices (staged, not enabled)

An explicit request discloses that the organiser may receive status updates at their verified account email. The existing outbox tick looks once a minute for the latest request's approval, pending or grant expiry, manager decline/release or operational invalidation. It queues at most 100 per pass, prioritising live approvals. It does not send a message for submission, voluntary withdrawal or conversion; normal booking/payment notifications are unchanged. Queue progress and the outbox entry commit together, with at most one notice per request and state. A new request, linked booking, conversion, elapsed deadline, address change, lost verification, expired/erased plan suppresses obsolete messages and retries before delivery. An admission shutdown does not suppress notices for existing valid decisions. No friend, follower, venue email, booking contact or WhatsApp number receives these private messages. Managers see the existing authenticated queue, not a new automatic marketing or email campaign.

Notices contain no venue/slot details, share token, booking code or payment link. They direct the organiser to the signed-in My Plans list, where only organised plans display a private recruitment status; followed rows never do. Approval says clearly that it is not a confirmed booking. Ordinary email limits and transport rules apply; delivery is best effort, never authoritative. A verified email is not required for the in-app status read. The outbox cannot recall an already delivered notice, and the current page/server remains authoritative. Migration 0607 keeps a private progress marker on the existing request and erases corresponding queued/sent/abandoned notice copies atomically when the request is deleted, including plan/account/venue/court erasure. Native translations, provider delivery, outbox concurrency, accessibility, retention and shutdown verification remain outstanding.

### Operational pause and drain (staged, not enabled)

Migration 0608 creates a singleton shared admission switch. The two hard code readiness constants are still false; the operational switch cannot enable a build with either code gate false. The default unpaused database value is not activation. No public, staff or environment parameter can toggle this switch. New request and grant transactions first take a shared lock on the switch, and a database trigger enforces it for direct writes; the pause takes an exclusive row update and closes live unanswered requests atomically with reason `workflow_paused`. Existing grants, capacity claims, resale deadlines, account cooldowns and converted payment/refund records are not modified. Do not disable the venue payment account or ordinary pay-to-hold policy as a way to pause this feature.

**Operator procedure (after deployment of the migration; not executed):**

1. In an authorised database operator session, run `SELECT pause_recruitment_admissions();` and commit. The returned integer is the number of pending requests closed without reserving or charging anything. If the switch transaction is rejected for contention or serialization, retry the whole operator transaction and verify the result, rather than assuming it paused.
2. Read `SELECT paused FROM recruitment_operations WHERE singleton;` — it must be true. Check `SELECT COUNT(*) FROM group_plan_recruitment_requests WHERE approved_at IS NOT NULL AND released_at IS NULL AND grant_expires_at > clock_timestamp();` and verify there are no new approvals after the committed pause. For a staggered deployment, use the database pause before switching code gates off. Keep the recovery code and migration installed.
3. Signed-in organisers can view and withdraw their existing requests, release their held court or convert a still-active hold using ordinary accepted terms, price, verified account and eligibility checks. A converted booking's retry pointer and My Booking remain accessible; no new grant or extension is possible. Scoped managers can decline/release existing requests, not approve them. Pending closure, valid approval, expiry and release notices still run. Waitlist and expiry sweeps continue.
4. Leave the existing online payment callbacks, payment pages, expiry, reconciliation, refunds and provider processing running. A gateway payment or refund already in flight belongs to its ordinary booking ledger and must not be stopped or reversed by this switch. Review outstanding balances/refund liabilities independently; the grant count is not a payment-liability count. Do not remove tables, roll back migration or roll back to an incompatible build while any dependent booking/payment/refund workflow remains.
5. Only after incident review and verification, run `SELECT resume_recruitment_admissions();` and commit. Both hard readiness constants and ordinary venue eligibility still apply. Former closed requests/grants are not resurrected; a customer must explicitly make a fresh eligible request. No cooldown is reset.

In a hard-off build with no prior recruitment records, no customer candidate or manager queue is exposed. If a hard gate is closed without the database pause, scoped pending records can be withdrawn/declined or expire, but not approved by that build; use the shared pause for all-instance fencing and immediate pending closure. Independent-connection, concurrent pause/approval/conversion and actual payment/refund recovery checks are outstanding.

### Integration hardening: converted payment evidence and retry window (staged)

A signed paid observation on a converted page cannot establish funds if the gateway cannot match the account/collection or supply a positive safe integer received and billed amount in the installation's currency. Keep that page pending and visible under Payments to check (asked amount, not received); do not infer a refund, send a refund notice, mark the check complete or offer a second payment while the evidence remains incomplete. A later reliable report can settle or record its real refund liability normally, clearing or replacing the evidence-only alert. Contradictory observations after a verified settlement are flagged without changing the recorded amount or booking. A fully refundable duplicate or erased-link payment shows a refund status, not a successful confirmation, on the return page.

Converted pages get up to five additional minutes on their existing one-time **30-minute** payment-page extension only to allow a short retry after a failed gateway open; the original resale deadline remains absolute and a fresh page still needs a full payment window. Recheck booking status, charge and time after the extension; never renew the extension on retries. Ordinary booking extension and settlement behavior is unchanged. Real gateway creation latency, simultaneous independent page opens and provider evidence reconciliation remain unverified; duplicate received funds must still use the existing refund path. No live activation or test execution.

## Code

`src/lib/group-plans.ts` (the plan, ballots and voting modes, the date, expiry and retention),
`src/lib/group-plan-stage.ts` (the stage and each side's next action),
`src/lib/group-plan-court.ts` (suggestion and what the plan shows),
`src/lib/group-plan-booking.ts` (showing a booking; when it still stands),
`src/lib/group-plan-calendar.ts`, `src/lib/group-plan-recovery.ts`,
`src/lib/group-plan-payment-share.ts`, `src/lib/group-plan-notices.ts`;
`src/app/plan/[id]/page.tsx` and `src/components/GroupPlanPanel.tsx`,
`src/app/my-plans/page.tsx`, `src/components/CreateGroupPlan.tsx`,
`src/components/PlanFollow.tsx`; routes under `/api/plans` ([HTTP
API](../architecture/http-api.md)). Data: `group_plans` and its ballots,
poll history, payment-share consent and followers (migrations 0416 to 0423),
and the voting mode with verified ballots' accounts (migration 0495);
what is kept and for how long is in [privacy](../architecture/privacy.md#date-polls).

## Tests

`tests/group-plans.test.ts` (the whole journey through the routes on the
database: polls, casual and verified voting and the mode's rule, dates,
suggestions, showing a booking with and without a suggestion and knowing it is
ready, calendar, game and payment handoffs, payment sharing, restarts and fresh
polls with a replacement's calendar identity and payments kept apart, expiry,
retention and ballots, following and its emails);
`tests/components/group-plan-panel.test.tsx` (each stage's next action for a
friend and for the organiser, the WhatsApp text, the payment link's
disclosure); `tests/group-plan-voting-migration.test.ts` (migration 0495 on
existing plans); `tests/uat/group-plans.uat.ts` (the poll and the date on a
phone; not run in this change). The layout at 390 px is not yet checked in a
real browser.

## Known limitations

On a casual plan ballots are per browser, so one person can vote from several
browsers; the plan says so, the organiser decides, and an organiser who needs
one vote per person chooses verified voting
([known limitations](../roadmap/known-limitations.md#booking-and-availability-b),
`B182`). A booking moved by the venue to a court or time that the
plan cannot suggest (the slot is taken by that very booking) is shown again
only after a restart, through *Show the group my booking* with no suggestion.
Live email delivery is unverified ([email transports](../integrations/messaging.md#email-transports)).
