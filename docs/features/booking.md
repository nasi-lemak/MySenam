# Booking and availability

Authoritative for how courts and shared facilities are booked: booking rules (starts, lengths, buffers, notice), capacity, linked courts, opening hours, blocks and outages, waitlists, moving, cancelling and who may book. How time is stored and protected underneath is the [booking time model](../architecture/booking-time-model.md).
Status: [feature status](../product/feature-status.md#booking-and-availability).

## Activities

What a court (any bookable resource: a court, pitch, lane, bay, wall, studio
or fleet) is booked for comes from the activity catalogue, not the code:
racket and team sports, the pool, the water, fitness, studio classes and
specialist activities, and any an operator adds ([activities](activities.md)).
A court can offer several activities, one booking at a time; each booking
records which one it is for, and that activity's rates and rules apply.
Customers are offered only the activities somebody on the site (or the
storefront) has a court for, most-offered first (`GET /api/sports`).

**Padel** is played in 90-minute games, so unless a venue says otherwise it
starts on any half hour, runs in half hours and offers 90 minutes first
([booking rules](#booking-rules-starts-lengths-buffers)); badminton beside it
still starts on the hour. Search asks for 90 minutes when padel is picked. A
**football** pitch that is also two smaller pitches is a set of
[linked courts](#courts-that-share-a-floor).

## Exclusive courts vs shared facilities

Every bookable resource carries a `capacity`:

| Capacity | Behaves like | Example |
| -------- | ------------ | ------- |
| 1 | Exclusive use — one booking at a time | Badminton court |
| > 1 | Shared — that many people at the same moment | Gym floor, lap pool, class |

A booking of an exclusive court claims its space for exactly its minutes; a
booking of a shared facility claims as many places as it says it takes
(three climbers, four kayaks), up to the most one booking may take, priced
as the venue chose ([per place, flat or by quantity](activities.md#pricing-a-booking-with-places)).
A room run as **classes only** is not on the grid or in search: customers
book its [classes](programmes.md), and the venue's own staff can still hire
the room. The
database refuses an overlapping claim on a space, and a claim that would put
a facility over its capacity at any moment, partly blocked places,
waiting-list offers and slots held for an [approval application](activities.md#registering-online-for-approval)
included, whatever path wrote it
([booking time model](../architecture/booking-time-model.md#claims);
guarantees in [booking concurrency](../architecture/booking-concurrency.md)).
A refused claim is "just taken" to the customer.

Capacity cannot be reduced below the places already booked at any upcoming
moment, so shrinking a gym never strands a customer.

A resource with places can also let people in with no booked time, while it
has room, where the venue turns that on: [entry with no set
time](venue-operations.md#entry-with-no-set-time). Its bookings keep their
places; entries are not claims, and are counted against what bookings leave.

For a customer this is the forward-looking crowd signal: a shared facility shows
**places left** rather than a price in each cell, shaded from quiet through
filling to busy, so you can see that Monday 7pm is always packed.

## Courts that share a floor

A multi-purpose hall is often sold more than one way: one futsal pitch, or
four badminton courts on the same floor. Under *Courts → Courts that share a
floor* (`src/lib/court-links.ts`), a manager says which courts the bigger one
takes. Then:

- Booking the pitch takes all four courts for those hours; booking any one of
  the four takes the pitch. The four do not take each other, and two big
  courts over the same small one (futsal and netball over the same badminton
  courts) take each other through it.
- Customers and staff see the other courts as booked, two big courts over the
  same small one included; the staff grid shows which booking has them.
- A block, a tournament's courts or a court out of service closes the courts
  it shares the floor with too (another big court over the same small one
  included), and a class on one holds the others.
- It holds under races the same way a single court does: the pitch covers
  the spaces of the courts under it as well as its own, and a booking claims
  every space its court covers, so the database refuses the second booking.
  Reports count only the court actually booked.
- Only courts booked whole can be linked, one level deep (a court that takes
  others is not itself part of one), and a linked court cannot start selling
  places. Linking is refused, naming the first date, while both sides are
  already booked at the same time; what is sold from today on takes the new
  court as soon as it is linked, and lets go when unlinked.

A waiting-list offer is held like a booking, on every space its court
covers, so it keeps the linked courts too.

Utilisation counts such a floor once, whether it was sold as the pitch or
as its courts ([reporting](reporting.md)).

## Booking rules: starts, lengths, buffers

Any minute can be stored; what a customer may pick on a court is its
**booking rules** (*Courts & rates → Booking rules*, managers only;
`POST /api/admin/booking-policies`; the settings and their defaults are in
the [booking time model](../architecture/booking-time-model.md#booking-policies)):

- **When bookings start**: every so many minutes from a first start past the
  hour (on the hour; every 15 minutes; every 90 from 08:00), or only at
  listed times (18:00, 19:30, 21:00).
- **How long they run**: from a shortest to a longest in steps (60 to 240 in
  hours; 60 to 120 in 15s), or only listed lengths (60, 90, 120), with a
  length offered first.
- **Buffers**, two kinds, before and after each booking. A **minimum gap**
  (separation) is time kept free between bookings that neighbours share:
  where two meet, the larger is needed, so 10 minutes after one and 10
  before the next leave them 10 apart, and 10 against 25 leaves 25.
  **Setup and cleaning** (operational time) is work that needs the court,
  and adds up: 10 minutes of cleaning after one and 10 of setup before the
  next leave 20. With both, the larger of the setup and cleaning added up
  and the gaps applies. Nobody can book into either, managers included.
  Customers just see the time as taken; the staff schedule shows what each
  booking keeps free and what for. Buffers are not charged; a setup or
  cleanup **fee** is a separate rule, shown to the customer apart from the
  time ([pricing](pricing.md#prices-to-the-minute)). Each booking keeps the
  buffers it was made with when the rules change; the details are in the
  [booking time model](../architecture/booking-time-model.md#buffers-separation-and-operational-time).
- **On a shared facility, what the buffers are for** (*turnover*): each
  place a booking takes, held over its setup, cleaning and gap added together
  (the default, as before), or over the longer of them each side (a kayak
  rinsed for 10 minutes is out until 11:10 while the rest of the fleet stays
  bookable); or the **whole facility**, cleared between sessions: bookings in
  the same session share its places, nobody is let in while it is set up,
  cleaned or kept free, and between sessions the larger gap applies and setup
  and cleaning add up, as on a court. Per place, a gap still adds up with the
  next booking's, since places are not told apart; the
  [booking time model](../architecture/booking-time-model.md#shared-facilities-how-they-are-turned-over)
  says why, and which is exact.
- **Notice**: how long before it starts a booking may be made at the latest.
- **The court's own hours**, weekday by weekday, inside the venue's: the
  venue's, closed, or its own opening and closing time for each day.
- **Sign-off or certification**: whether a customer needs a staff sign-off,
  or a recorded certification, for the activity before booking it; online it
  must be on their own account ([sign-offs](activities.md#sign-offs)), and
  where the venue takes applications online the customer can apply for one
  from its page ([registering online](activities.md#registering-online-for-approval)).

Each rule is inherited where it is not set: one activity's on one court,
else the court's own, else its activity's at the venue, else the venue's,
else the business's for every branch, else the activity's usual rules in the
catalogue, else the platform's (on the hour, an hour to four, an hour first;
padel from any half hour, 90 minutes first). The editor shows what each level sets and what
a court ends up with (*Now: every 15 minutes, 60 to 120 minutes…*). Clearing
a setting goes back to inheriting it. Changing the rules moves nothing
already booked.

**The board** shows each court's day in columns as wide as its rules need
(an hour, a half hour, 15 minutes), cells marked free, partly taken (*½*) or
taken. Tapping a free cell picks the court's earliest start in it and its
first length; tapping a later cell stretches the booking to it, as far as the
rules and the free time allow. The form below has the start and the length
as lists of what is allowed (or a time and a number where there are many),
and asks the server for the price as they change
([`GET /api/quote`](../architecture/http-api.md)), so the price on the
*Book* button is the one charged. The same rules hold for every way in:
booking, any court, several courts, weekly bookings, waiting lists, moving,
rescheduling, the public API.

**Weekly bookings** run up to eight weeks by default; *House rules* can allow
up to 26, for a team's season or a school's term, staff's bookings included.
As it ends, its customer is told and can renew it in one step
([renewing a weekly booking](#renewing-a-weekly-booking)). It is not a fair-use rule, so on its own it does not put house rules on the
venue page. Where the venue limits how far ahead people may book, every week
must still fall in that window. Classes are not held to the booking rules.

### Weekly slots brought across

A venue moving onto MySenam brings its regulars' weekly slots across with
[bringing your customers across](venue-guide.md#bringing-your-customers-across)
(`src/lib/customer-import.ts`): a row each, with the number and name, the court
(by its name), the weekday, the start, the length, the date from which and the
number of weeks (no more than the venue's weekly-booking limit). Each is a weekly
booking made **as the counter makes one**, by the manager importing:

- from the first such weekday on or after the date given, never today or before;
- the venue's [policies](#the-same-policies-on-every-path) asked first as at the
  counter. A weekly booking needs the customer's account; a slot brought across for
  a customer without one is made as the importing manager's
  [assisted booking](#manager-overrides) whether or not the venue lets its managers
  override at the counter, since the import is the manager's own deliberate act (the
  team's decision of 22 November 2026). It is recorded with each week as any override
  is, its reason the import (*Brought across from the venue's records by* the
  manager*, import #*its number), so it is listed wherever overrides are. The
  unpaid-bookings limit and the house rules apply as ever;
- safety agreements are never brought across: where the venue has a waiver the
  number has not agreed to, or the activity needs a sign-off or certification the
  number does not hold, the row is refused, saying the customer must agree (or be
  signed off) at the desk first;
- the courts the paste names locked first, each week claimed as any booking is,
  at today's prices; a week something else holds is skipped and listed, as
  *skip unavailable weeks* does;
- unpaid, to pay at the counter, made on the counter's path (`made_on` staff);
- **no confirmation**, owed or sent: the customer is told nothing until they next
  book or are booked as usual.

A slot already brought across for that number (the same court and time on those
dates) is left as it is. Each booking names its import (`bookings.import_id`,
migration 0369). Before the venue goes live they are
[test bookings](../product/marketplace.md#test-bookings-before-going-live), as any
booking made then is, and a manager keeps them as real.

### Staff booking outside the rules

A manager can book, move or reschedule outside a court's rules: a 50-minute
lesson on a court sold by the hour, a start at 18:10, a booking with less
notice than customers get. The board's *Book outside this court's rules*
box, and *Change time*, offer any minute and length. The booking is marked
as an exception, and the activity log records who made it and which rules it
went past (*Booked or moved outside a court's booking rules*). Front-desk staff cannot, and nobody
can book over another booking, a block, a class, an outage or a buffer: the
database refuses those whoever asks. It is not a way round the venue's
policies either: those are the same on every path, and a manager goes past
only those the venue lets them, one booking at a time
([manager overrides](#manager-overrides)). Nor does it go past eligibility
for a members' place ([who a venue is for](#who-a-venue-is-for-public-members-only-private)).

## Rules by sport

A venue's cancellation cutoff, late-cancel share and peak hours apply to all
its courts. Where one sport needs its own (tennis cancelled a day ahead while
badminton is two hours; pickleball at peak from 5 PM), *Courts → Rules by
sport* sets it for that sport (`src/lib/sport-rules.ts`). Anything left on
*venue's* follows the venue. A sport's starts and lengths are its
[booking rules](#booking-rules-starts-lengths-buffers) at the venue.

- **Cancellation:** free until the sport's own cutoff; after it, the sport's
  own late-cancel share, or no cancelling online. The booking terms shown
  before booking, `/my-booking` and the venue page say the sport's rule.
- **Peak hours:** the sport's own weekday and weekend windows decide which of
  its courts' two rates each minute costs; the weekend days and holidays stay the
  venue's. Off-peak-only last-minute prices and concessions follow them.

## Booking without naming a court

Courts are chosen cinema-seat style: the grid is a row per court, and tapping a
cell books that court. Courts genuinely differ — a premium court costs more, and
regulars have preferences — so auto-assigning by default would take a real
choice away and make the price column meaningless.

For customers who *don't* mind, an **Any court** row sits above the grid. Each
column shows the cheapest rate among the courts free then (so it reads RM18
when only the premium court is left), and booking it takes the cheapest court
free for the **whole** booking whose rules allow it — nobody is moved
mid-session. The price on the form is that court's price for the whole time,
not the cheapest part of each court added up, and a stretch no single
court is free for cannot be picked.

`createBookingOnAnyCourt()` re-reads the candidate list server-side rather than
trusting the client, orders it by what that booking actually costs (peak-aware, so
the order can differ morning to evening), and walks it: if the cheapest is
taken between choosing and inserting, the next is tried. That is the point of
not naming a court — a race should cost the customer a different court, not the
booking. It stops walking as soon as an error applies to every court equally.

Each attempt goes through the ordinary `createBookingSeries()` path, so the
database's refusal of overlaps, booking rules, trading hours, closures and series
handling are the same code as a named-court booking. When nothing is free the
error says so, rather than reporting the last court's "someone just took it";
structural reasons — venue closed, outside trading hours, no courts of that
sport — are surfaced as themselves.

## By the game, and a lane given on arrival

Bowling lanes are sold by the game, and the lane is given at the counter
when the customer arrives. Both are booking rules
(*Courts & rates → Booking rules → Sold by the game*; `lib/booking-rules.ts`),
inherited like the rest, and the [activity catalogue](activities.md#selling-units-by-time-or-by-the-game)
gives them to bowling; any lane activity can be sold so, and a venue selling
its lanes by time sets the minutes for a game to 0 and the lane to *chosen
when booking*.

**By the game.** The customer chooses a number of games, 1 to the most the
venue sells in one booking (6 unless it says), and how many play. The lane is
held for the venue's estimate: the minutes for one game of one player, and
more for each other player (on a lane priced per lane players are not
counted, so the venue gives the minutes of a usual game), times the games,
rounded up to the length step (`gameHold`; bowling: 12 minutes, 10 more each,
in quarter hours, so two games for three take 75 minutes). Starts, hours,
notice, buffers, closures and the venue's policies are as for any booking;
lengths by time are not asked. Asked for by time on a lane sold by the game,
a booking is refused (`GAMES_NEEDED`), as are games on a court sold by time
(`GAMES_NOT_HERE`) and more games than the most (`GAMES_RANGE`). The price is
the venue's price for a game, for each player where the lane is priced per
player ([pricing](pricing.md#a-price-per-game)). The booking keeps how many
games it was for (`bookings.games`, migration 0265). Cancelling, late
cancellation, no-shows, holds and deposits to pay online, discounts and
receipts treat it as any booking, on its price.

**A lane given on arrival.** The booking holds one lane like any other: the
cheapest free for the whole time, as [any court](#booking-without-naming-a-court)
is taken, so the database refuses an overlap and decides a race for the last
lane. But the lane is provisional (`bookings.lane_on_arrival`):

- The board shows **lanes free** at each time, one row, not lane by lane, and
  books *a lane, given when you arrive*; search says *a lane* too.
- Until it is checked in, the customer is never told which lane: not in the
  booking's answer, *My booking*, the account's bookings, the times offered
  for a change, the confirmation, reminder, change, cancellation or payment
  messages, the calendar file or a receipt issued before then. They read
  *Lane given on arrival* (`lib/lanes.ts`).
- Staff see the lane held, marked *lane given on arrival*. *Check in* asks
  which lane: keep the one held, or any other free for the booking's whole
  time. It is moved there as [moving a booking](#moving-a-booking) moves one,
  in one step under the claims, then checked in; a lane not free then is
  refused and nothing is checked in. The move is in the activity log, and the
  customer is not sent a message about it (they were never told a lane).
- Checked in, at the desk or by the QR code (which keeps the lane held), the
  lane is theirs and is shown.

**Playing on.** *Add a game* at the desk holds the lane on from where the
booking ends for the estimate of one more game, while that time on the same
lane is free (`GAMES_ADD_TAKEN` otherwise), up to the most games. The game is
priced as one is that day, without the discounts already on the booking, and
added to what is still to pay; a booking anything is paid towards already
(paid, a deposit or a friend's share, on an account, a payment page open) is
not changed (`GAMES_ADD_SETTLED`): book the extra games as a booking of their
own on the lane. In the activity log as *Added games to a booking*. A
booking by time plays on with *Extend*, 30 or 60 minutes, on the same terms
([more time on a booking](venue-operations.md#more-time-on-a-booking)).

**Where games are taken.** The booking board (any lane or a named lane),
the counter, weekly bookings, the quote, `POST /api/v1/bookings` and the MCP
server's `create_booking` take `games`. What cannot take them refuses rather
than book by time: the waiting list for a taken time (`GAMES_NO_WAITLIST`),
an approval application's slot, and anything else that books a fixed time
(`GAMES_NEEDED`). *Change time* and moving keep the time the games hold.

## Several courts in one booking

A company night or a club session wants three badminton courts at 8 PM, not
three separate bookings. With a court and its hours picked, the booking form
offers *Book more courts at the same time*: the other courts free for every
one of those hours (and that take a booking that long), with what each costs.

- Each court is its own booking with its own code, exactly as if booked one by
  one, so the desk, check-in, cancelling and moving work as ever. They share
  a group code (`bookings.group_code`, `GR-…`).
- All or nothing (`createGroupBooking` in `src/lib/store.ts`): if any court
  cannot be had, none are kept, and the refusal names the court.
- One confirmation lists every court and its code, with a calendar entry for
  each; the venue's new-booking alert names them all. Held for payment, they
  are paid in one bill and confirmed once when it is paid.
- Each court counts against the venue's house rules, as each week of a weekly
  booking does. 2 to 6 courts, at one venue, on one date, without extras or a
  coach (book those on one court).
- A concession and a promo code are put on each court's booking by the same
  rule as on one ([discounts together](pricing.md#discounts-together)); a
  limited code spends a use for each court.
- **Kinds of kit** work the same way: beside a shared resource (single
  kayaks), the form offers the venue's other shared resources free at that
  time (*Add other kinds at the same time*: double kayaks, boards), each with
  how many, up to what one booking may take. Each kind is its own booking at
  its own price; all or none are kept. Whole courts and shared resources are
  not mixed in one. Kinds the venue put under one heading are listed together
  under it and offered first ([activities](activities.md#pricing-a-booking-with-places)),
  in search as on the grid; arriving from a search result for the heading,
  the grid marks it ([discovery](discovery.md#the-front-page)).

## Booking for somebody else

Who takes part is not assumed to be whoever is signed in, booking or paying
([ADR 0023](../architecture/decisions/0023-participants-apart-from-accounts.md);
`src/lib/participant-bookings.ts`). Every booking path names the people
taking part in the same way, and books them through the same engine
(`createBookingSeries`), with nothing of its own:

- **Who.** A booking names nobody (its customer takes part alone, as every
  booking always has), or a list of participants (`participantIds`), with
  `customerTakesPart` where the customer takes a place alongside them. A
  participant is never re-entered at each booking: they are chosen from the
  people the adult manages (online) or the venue knows (at the counter).
- **Who may name them.** Online, only people the signed-in account acts for
  now (a live relationship, not archived, and not paused for a manager's
  review; anybody else's is refused `GUARD_NOT_FOUND`). At the counter and
  through the venue's API key, only participants the venue knows
  (`participantAtVenue`) with such a guardian on the booking's number: the
  booking is made with, and told to, somebody who acts for them. A number
  typed in never makes anybody a guardian (`PBK_NOT_GUARDIAN`); somebody new
  is recorded first with the guardian's declaration to the member of staff
  ([inductions](venue-operations.md#inductions)). An adult not yet on record
  for a child the venue knows is invited to become a guardian of that same
  child: a code they accept on their own account, then an existing
  guardian's agreement or a manager's exception
  ([another guardian by invitation](venue-operations.md#another-guardian-by-invitation)).
  Until then their request grants nothing: they book for the child neither
  online nor at the counter. A guardian paused for a manager's review, or
  whose relationship ended, books for nobody on any path: online, a booking
  of several courts, the counter and the venue's API key on their number,
  and a waiting-list entry they made is offered to nobody. A guardian the
  venue recorded by name and number acts only through its staff, by a code
  to their number, or takes the relationship over with their own account
  ([guardians without an account](venue-operations.md#guardians-without-an-account)).
- **Places.** Each person takes a place: a parent booking two children on a
  shared facility takes two, and takes a third only when ticked as taking
  part; a court booked whole is one booking whoever plays. An account that
  books for others starts the form (court, class, lesson or waiting list) with
  whoever it chose on the search page in this tab, else with nobody ticked, its
  own place included, so nobody is charged a place they did not choose; an
  account that books for nobody else takes the place itself, as before. The
  class form shows no price while nobody is ticked, and asks to tick somebody
  only once enrolling is tried, sending nothing
  (`components/WhoTakesPart.tsx` `useStartingWho`;
  `tests/components/booking-form-discounts.test.tsx`, `tests/components/booking-as.test.tsx`). The same person
  twice is refused (`PBK_TWICE`); up to 12 people on one booking.
- **Eligibility, each on their own.** Age rules, sign-offs, certifications
  and approvals ([sign-offs](activities.md#sign-offs)), inductions and the
  venue's waiver are checked for each participant, and for the customer only
  when they take part; one child's never covers a sibling or the adult. A
  sign-off that ends before the last day booked does not count. The door
  asks for everybody's ([venue operations](venue-operations.md#resources-nobody-is-standing-next-to)).
- **Money.** The customer (the guardian) pays, is held to pay where the venue
  holds bookings until paid, and is refunded on cancelling, as for any
  booking. A membership prices a booking its holder, or a person it names,
  takes part in, by the scope of its benefit; one person's own pass,
  concession or membership covers their own place
  ([pricing](pricing.md#what-a-benefit-applies-to)). One child can be taken
  off a booking of several, the others staying booked
  ([taking one person off a booking](#taking-one-person-off-a-booking));
  class enrolments are already one each.
- **Several courts.** In a booking of several courts each court has its own
  people (`moreCourts: [{ courtId, participantIds, customerTakesPart }]`): a
  child is on one court of the group at most, and the guardian is not on
  every court because they placed the order. A court nobody is named on is
  the customer's party, a count of places with nobody assigned. On the
  booking page (online, and at the counter) the people ticked are put on
  courts under *Who is on which court?*: one choice each, so nobody is on two
  courts; everybody starts on the court picked first; the customer, where
  they take part, is on one court too; each court says who is on it, or that
  nobody is named and it is booked for the party. A court dropped from the
  booking sends its people back to the first. A shared resource's places
  rise to at least the people put on it (`src/lib/people-per-court.ts`).
- **On record.** Each participant's history says who made the booking for
  them, where and how (online, at the counter, through the API, a class, a
  waiting list); staff bookings for a participant are also in the activity
  log (`booking.for_participant`), and `booking_participants.added_by_*` says
  who put each person on it.
- **Told.** Confirmations, waiting-list offers and enrolments go to the
  customer (the guardian) through their usual channels and name who it is
  for ("Court 1, for Alya"); a participant needs no email or phone of their
  own ([messaging](../integrations/messaging.md)). The customer's own pages
  say it too: each booking on the account page, *My booking* and a place
  claimed from the waiting list (*For Alya*); the staff activity log names a
  counter booking or class enrolment for a participant as such. Every live
  guardian of the child sees it on their account page, whoever booked it, and
  may ask for a copy of its day-before reminder
  ([a family's sessions](#a-familys-sessions)).
- **Never discoverable.** A booking naming a participant is never opened as
  an open game, and participants never appear in matchmaking
  ([open games](matchmaking.md)).

Tests: `tests/participant-bookings.test.ts` (each path, refusals, and races
on Postgres), `tests/participants.test.ts` (the model),
`tests/guardian-contact.test.ts` (a paused or ended guardian on every path),
`tests/components/people-per-court.test.tsx` (people per court on the
booking page) and `tests/people-per-court.test.ts` (what the page sends, as
the route books it, online and at the counter).

## Operating hours and closed days

Hours are a property of the venue, not the platform. Every venue carries an
opening and a closing time to the minute (`open_min` and `close_min`,
08:00 and 23:00 to begin with, up to 04:00 the next morning; a venue is open
at least an hour). Bookings start no earlier and end no later. That pair
(or that weekday's, below) sizes the customer grid, the admin schedule, the
occupancy denominator, and the times accepted by booking, class scheduling,
blocking and waitlist joins; a court's
[booking rules](#booking-rules-starts-lengths-buffers) may narrow it. Cross-venue search clamps the requested window to each
venue's own day, so a 7 AM search only ever returns the venues that are open at
7 AM, and a 2-hour block is only offered if it still finishes by that venue's
close.

Narrowing a venue's day, or a court's, a sport's or the business's hours in
the booking rules, is refused while bookings exist outside the proposed
hours — otherwise a customer would hold time the venue no longer sells. The
refusal lists every such booking (date, time, court and code), and staff
cancel or move them first. Hours saved in the editor apply from today; hours
can also be set [from a later date](#hours-from-a-date), or for
[one date only](#special-hours-for-one-date).

**An edit and a booking at the same moment cannot both win** ([ADR 0069](../architecture/decisions/0069-the-terms-a-booking-was-sold-on-govern-it-arrival-goes-to-staff-and-edits-meet-bookings-in-one-transaction.md)).
The check that lists the stranded bookings and the save that follows it are one transaction (the venue's hours,
a court's own hours from a date, the booking rules: `updateVenue`, `setHoursChange`, `setCourtHoursChange`,
`updatePolicyKeepingBookings`, the empty case too), and a booking, a class's first session and a class move ask
the hours, the closed days and the court's rules again **inside their own transaction, from the court as it is
now**, not as it was when they were first checked. The transactions are serializable, so either the booking is
among the bookings the edit lists (and the edit is refused), or the booking finds the new hours and is refused
as outside them; never a booking standing outside hours that were already changed. A manager's override
(`staff.override`) goes past what it went past before, never past a closed day or a change of the clocks.
(`tests/policy-edit-races.test.ts`, also on Postgres, where two connections really overlap.)

**A weekly series is checked week by week** against the hours, the closed weekdays, the closures and the court's
booking rules (starts, lengths) in force **on that week's own date**, as its price is each week's own: a change of
hours or a closed weekday from a later date reaches the weeks that fall after it. A week that does not fit is
**skipped with the reason** (*outside the opening hours*, *outside the court's booking rules*, *venue closed*) with
*skip unavailable weeks*, as a clash or a closed day is; without it the whole series is refused, naming the first week
and the reason, and nothing is made. Staff who may go past the court's rules (`staff.override`) book those weeks
anyway, and the series answers with the rules gone past (`overrides`), each such week marked as an override.

A **closure** shuts one venue for one whole date (`venue_closures`, unique on
venue + date). Closed days read as blocked everywhere: no slot is selectable,
booking, series, class scheduling, enrolment and waitlist joins are all refused
with "The venue is closed that day", the venue disappears from search for that
date, and customers see the reason both as an upcoming-closures banner on the
venue page and on the grid itself. Staff still see the day in the schedule,
marked with the closure reason rather than blank, so bookings taken before the
closure was declared remain visible for them to handle.

**Closing a day over bookings** (*Venues → Closures*; `POST /api/admin/venues/{id}/closures`)
is one decision, taken in this order ([ADR 0053](../architecture/decisions/0053-a-closure-is-written-first-and-what-has-been-played-is-left-alone.md)):
a past date is refused first, before anything is cancelled; with bookings or classes still to be played that day it
asks for a yes (a 409 naming the counts); the **closure is then written first**, in a transaction that also reads what
is booked, and live waiting-list offers for the day are let go (the entry goes back to waiting, not burned); only then
is each booking cancelled, refunded and its customer told (a counter payment owed back), and each class called off,
with nothing offered to the waiting list (a closed day is not offered). A booking made at the same moment either
completes before the closure (and is cancelled with the rest) or is refused after it, never left confirmed on the closed
day; the sweep runs again for anything that arrived before the closure was written. What has **been played** (a
booking or class that has ended) is left alone, and not counted; one under way is called off. A booking whose **kit is
still out** cannot be cancelled: it stays confirmed and is **named in the response (`left`) and the activity log** for
the desk to settle after the kit is back; asked again, the same request carries on with what is left.

### Hours by weekday, and after midnight

A weekday can keep the usual hours, have its own, or be closed every week
(*Venues & staff → the venue → Different hours on some days*;
`venues.week_hours`, migration 0070, `src/lib/week-hours.ts`). A weekday
closed every week is a closure like any other: nothing can be booked, it is
out of search, weekly bookings skip it, and the report counts it as a closed
day. A venue open from midnight to midnight is *Open 24 hours, every day* on its
page (a weekday line *24 hours*). The venue page lists the week (Mon–Thu 4:00 PM – 12:00 AM, Fri 4:00 PM
– 2:00 AM, Sun closed) when the days differ, and search engines get one
opening-hours entry per run of days.

Hours may run **past midnight**, to 4 AM at the latest: a close of 02:00 is
stored as minute 1560 of the day. Those hours belong to the evening they
started on, so a futsal booking from 1 AM on a Friday night is a Friday
booking (minute 1500), on Friday's grid,
priced by Friday's rules (after midnight is off-peak unless the venue's
peak window says otherwise), and its check-in, reminders and "has it
started" are worked out from the real time. A day's late hours may not run
into the next day's own opening, so the same moment is never on two days. The
desk sees a 1 AM booking on the evening's date in the Bookings tab.

Every check that used the venue's one pair of hours now asks for that
date's: the grid, booking, moving a booking, blocks, classes, waiting lists,
coaching times, tournaments and the report's "could have been sold". Changing
the hours, or closing a weekday, is refused while bookings already sold fall
outside them, listing every one.

### Hours from a date

Winter hours, or longer evenings from the new year, are set ahead: under the
hours, *Change the hours from a date* takes a date after today and the usual
hours and week from then, as a whole (`venue_hours_changes`, migration 0252;
`src/lib/dated-changes.ts`; [ADR 0027](../architecture/decisions/0027-hours-and-rates-from-a-date.md)).
A court's own hours from a date are set the same way, under *Courts & rates →
Rates and a court's own hours from a date* (its own hours from then, or the
venue's).

- **The date asked about decides.** Every check above, search, the venue's
  closed weekdays and the API answer for a date by the hours set for it: the
  latest set from that date or an earlier one, else today's. The hours saved
  in the editor are today's, and apply up to the first date set ahead.
- **Bookings already made stay as they are.** Setting, changing or
  withdrawing hours from a date is refused while confirmed bookings on the
  dates it changes would fall outside the hours, and the refusal lists every
  one of them (date, time, court, code) for staff to move or cancel; so is a
  set whose evening before would run into its first morning.
- **Waiting to apply**: each set from a later date is listed under the
  editor, and can be changed (another date, other hours) or withdrawn, after
  which what applied before carries on.
- **When its date comes** it applies by that rule alone: no scheduled job is
  involved. The next time staff open or change the hours it becomes today's
  hours in the editor and leaves the list.
- Managers only; each set, change and withdrawal is in the activity log, with
  the hours before and after and the date (`hours.scheduled`,
  `hours.withdrawn`).

### Special hours for one date

A public holiday's hours, a late opening, an early close for a staff shortage, a private event, or opening on a
weekday the venue is usually closed: *Venues & staff → Closed days and special hours → Special hours for one date*
(`venue_date_hours`, migration 0399; `src/lib/date-hours.ts`; [ADR 0104](../architecture/decisions/0104-special-hours-for-one-date.md)).
A manager gives a date from today on, an opening and a closing (to the minute, up to 4 AM the next morning, at least
an hour), the whole venue or some courts, and a reason if they like.

- **On that date only.** The hours replace whatever would apply that day (the usual hours, the weekday's own, hours
  [from a date](#hours-from-a-date), a court's own); a court's own special hours come before the whole venue's. A
  weekday the venue is usually closed is open for what they cover: for the whole venue, every court; for some
  courts, those alone, the rest staying shut. The next day keeps its usual hours. A [closure](#operating-hours-and-closed-days)
  still shuts the date (special hours are refused on a closed date: open it again first), and a court
  [out of service](#courts-out-of-service) stays out.
- **Every path answers by them**: the customer's grid and its starts, search, the quote, booking online, at the
  counter and through the API, a weekly series (each week by its own date's hours: a week on a shortened date is
  skipped *outside the opening hours*, as for any change of hours), moving a booking, classes (a term's date with
  special hours is checked as its first date is), class moves, waiting lists, blocks, the staff schedule (on a date
  where some courts have hours of their own the grid runs from the earliest opening to the latest close, and each
  court shows *Closed* outside its own hours) and the report's "could have been sold". A manager allowed to go past
  the hours (`staff.override`) may still, on record, as on any day.
- **Customers see them** on the venue's page, under the closed days: *Special hours: Thu, 25 Dec: 12:00 PM–10:00 PM
  (Christmas)*, with the court's name where they are for some courts, for the dates in the booking window.
- **Before saving, *Check what changes*** shows the day: each court whose hours change, before → after, the time
  newly open and newly closed, and everything already on the day outside the new hours, each with what it needs:
  a booking, lesson or class still to be played (*move or cancel it first*), blocked time or a court out of service
  (*nothing to do*: the time is shut anyway), a live waiting-list offer (*let go when saved*: the entry waits again).
  *Save* is offered once the check is for exactly what the form says.
- **Saving never cancels, moves or refunds anything.** While something to be played falls outside the new hours the
  save is refused with the same preview (`409`); staff move or cancel it on the usual screens, which refund and tell
  the customer as they always do, and save again. The check and the save are one serializable transaction, as for
  any narrowing of the hours ([ADR 0069](../architecture/decisions/0069-the-terms-a-booking-was-sold-on-govern-it-arrival-goes-to-staff-and-edits-meet-bookings-in-one-transaction.md)):
  a booking made at the same moment is either listed or refused. What has been played is left alone. The evening
  before may not run into the new opening, nor the new hours into the next day's opening.
- **Removing** special hours returns the date to its usual hours; it is refused the same way while something booked
  under them would fall outside the usual hours. Changing the usual hours later never changes a date with hours of
  its own, and bookings on such a date are not counted against the change.
- **Later hours edits** (the usual hours, hours from a date, a court's own hours from a date, a court's booking rules'
  hours, and saving or removing special hours) are checked, in the edit's own transaction, against every court's
  special dates from today on, booked or not: an edit that makes an evening run past the next morning's opening on a
  court, or makes such an overlap longer, is refused with the court named (B159; `guardHoursEdit` and
  `specialHoursOverlaps`). Saving a venue's details without its hours is not checked.
- **A court out of service keeps the hours opened on its last day.** Late hours (past midnight) an edit opens on the
  last day of an outage are taken by the outage in the same transaction, as they are when a court is taken out, so
  they are never sold (B160, as the owner decided on 15 December 2026, rather than refusing the hours change;
  `claimNewOutageGaps`). Nothing is cancelled: time opened only now holds nothing sold;
  should anything else already hold it, the edit is refused. Late hours an older outage was already missing stay on
  the outage repair worklist. Tested in `tests/date-hours.test.ts`.
- Managers only; the front desk sees the list. Each save and removal is in the activity log (`hours.date_set`,
  `hours.date_removed`) with the date, the courts or *the whole venue*, the hours and the reason. Tested in
  `tests/date-hours.test.ts` and `tests/components/date-hours.test.tsx`.

## Courts out of service

Two ways, for two lengths of time:

- **A few hours**: block them on the *Schedule*, with a reason. On a shared
  facility, only some of its places (below).
- **Days, or until further notice**: *Courts & rates → Out of service* — a
  court, a first day, a last day or "until further notice", and a reason,
  which customers see on the venue's page. Nobody can book it, search finds it
  closed, and the reports count it as out. If anything is booked in the
  stretch, it lists those bookings and classes and stops; staff move them, or
  choose to cancel them, which refunds each as a staff cancellation would
  (a counter payment owed back, [owed back after the venue cancels](payments-and-credit.md#owed-back-after-the-venue-cancels))
  and messages its customer. Classes on a court sharing the floor are listed too.
  **Taking the court out is one transaction**: the bookings and classes in the way are cancelled and refunded, live
  waiting-list offers on the court are let go, and the outage is written and the court claimed, **or none of it is**
  (nothing is offered to the waiting list meanwhile, and the customers are told, and online money refunded, once it
  has committed). A booking made while this runs makes the claim refuse and the whole thing goes round again for it
  (a few times, then it says so, with nothing changed); one made after is refused by the claim. What has **been played**
  today is history, never "in the way": a court taken out at 15:00 "from today" is not refused because of the 09:00
  booking, and its claim starts from the moment it was taken out (`court_outages.claimed_from`). One under way is
  cancelled. A booking whose **kit is still out** cannot be cancelled and the court cannot go out over it: the request
  is refused naming the booking, with **nothing changed** (no booking cancelled, no refund, no outage).
  *Back in service today* ends it early.
- **Every court of a sport at once**: tick *All 6 Badminton courts* beside the court
  (`POST /api/admin/outages` with `courtIds`, `createOutages` in `src/lib/outages.ts`). Each court is checked as one
  taken out alone is, and **all of them are one transaction**: every court goes out, or none does. What is booked
  in the way is listed for all of them together, each with its court, and cancelling it is asked once for the lot.
  A refusal names the court that stopped it (`court`), with nothing changed on any. Courts sharing a floor are not
  taken out together (taking one out already closes the other's time). A manager's, for the courts of their own
  venues, as one court is ([roles](../architecture/tenancy.md)).

An outage is one claim on the court for the whole stretch: every minute of
each business day it covers, late hours past midnight included, or with no
end for *until further notice* (`claimOutage` in `src/lib/outages.ts`).
Availability, search, booking, moving a booking, the waitlist, the schedule
and the reports read it with every other claim, so they close the court
without knowing outages exist, and the database refuses a booking into it.

An outage whose last night's late hours are not in its claim (one carried
over from before migration 0090, or one made before its venue came to stay
open past midnight) says so on *Out of service*; *Close those hours too*
claims what of them is free and lists any booking or class there, which it
leaves as it is (`repairLateHours`;
[legacy installs](../archive/migrations/legacy-installs.md#outages-from-before-migration-0090)).

### Rained off

Outdoor courts lose an afternoon at a time to the weather. *Schedule →
🌧️ Rained off?* takes the courts (outdoor ones ticked to start), the hours
and a reason, and first says what it would call off: each booking by code and
name, and how many classes. *Call them off* then cancels every booking and
class on those courts in those hours, refunds each as a staff cancellation
would (the venue's choice, so no late-cancel fee; a counter payment owed back,
[owed back after the venue cancels](payments-and-credit.md#owed-back-after-the-venue-cancels)), messages each customer and
keeps them on the desk's *needs attention* list until they have seen it, and
blocks the rest of those hours with the reason so nobody books them
meanwhile (`rainOut` in `src/lib/rain-outs.ts`). **The hours are blocked first**
(live waiting-list offers for them are let go), so from then on nothing in them is offered, claimed or booked; each
booking and class is then called off in a transaction that also blocks the time it frees, so the freed time is never
open in between and is offered to nobody; a booking that slipped in before the block is found by going round again. A
booking or class already under way is called off too; one that has finished is left alone, and the preview does not
count it. A booking whose **kit is still out** cannot be called off: it is **named for the desk** (`left` in the
response, and in the panel's message) rather than skipped silently. Bookings on a
linked court that hold the chosen court's hours are found as well. Front-desk
staff can do it; it is in the activity log.

Each customer's message gives the reason, on the line above what is owed
(*Reason: Rained off*). The panel fills in a built-in reason in the staff
member's language; left as it is, it is sent as a key (`reasonPreset`) and
each customer reads it in their own language, the language their booking was
made in. Anything staff type instead goes to everybody as typed. The blocks
carry what the panel showed, for the schedule. On WhatsApp the reason travels
in the same parameter as what is owed, so the approved template is unchanged
([WhatsApp templates](../integrations/whatsapp-templates.md)). The email, as
for any booking the venue calls off, ends with *Find another time*: the
venue's page on the same activity and date, or the next day where that date
has gone by ([messaging](../integrations/messaging.md)).

### Every week

A school's PE lessons on Tuesday mornings, cleaning on Monday evenings, the
club's own night: *Schedule → 🔁 Block every week* takes the courts, the days
of the week, the hours, how many weeks (up to 52, from the day on the
schedule) and what it is for, which customers see on the blocked hours
(`repeatBlock` in `src/lib/repeat-blocks.ts`). Each week is an ordinary block,
so availability, search and booking treat it like any other, and a single
week can still be released on the schedule. Hours already booked stay booked,
and are listed for the desk to move or let be. The same panel lists each run
with weeks still to come and *End it* frees the rest from today. The desk can
do it; it is in the activity log.

## Launch and tide windows for water hire

Hire of kayaks, paddle boards, boats, jet skis and surf gear is limited by a
**daily window** that is not the venue's opening hours: a launch window (the
ramp is open, the launch crew is there) and, on tidal water, the stretches of
the day the water is deep enough to go out and come back. *Courts & rates →
Launch and tide windows* (a manager's; the desk reads it) gives a resource, or
one activity on it, a rule that **narrows the bookable hours** to the windows
it leaves
([ADR 0037](../architecture/decisions/0037-launch-and-tide-windows.md);
`src/lib/launch-day.ts` works a day out, `src/lib/launch-windows.ts` keeps the
rules and the table, `src/lib/launch-worklist.ts` the bookings a change
leaves outside).

The screen is offered where it can apply: a venue with a resource for water hire (the activity catalogue's *water*
category: kayaks, canoes, paddle boards, boats; `offersWaterHire`, `src/lib/court-activities.ts`), or one where a rule
was set already. A badminton hall is not shown tide tables.

**This is not a safety system.** The window is only the hours the venue's own
data leave. Whether it is safe to go out stays the venue's decision, on the
day: the app does not know the weather, the swell or the crowd, and it says so
on the staff screen and, beside the window, on the venue's page.

### Where a window comes from

A rule has one of three sources, and may say more:

- **A launch window by weekday**: one window, or none, for each day of the week
  (Sunday first), in whole minutes of the day.
- **A tide table**: the venue's own list of high and low tides for a station it
  names, with a rule on it: usable where the tide is **at least *H* metres**, or
  **within *N* minutes of a high (or low) tide**.
- **Both**: the intersection of the two.

A rule may also say a **shortest window** (*M* minutes; a window shorter than
that is not offered at all) and **back before it closes** (minutes: a hire must
end that long before the window ends). A rule is for one activity on a resource
or for every activity it offers; one for an activity wins over the resource's.

**No tide service is asked and nothing is fetched.** Tide times are what the
venue typed or imported, and customers are told so where they see a window:
*not a forecast*. They never see the table, its station or its heights, only the
windows it leaves.

### The tide table

Entered by hand (*Add one entry*: a date, a 24-hour time, high or low, a height
in metres) or **imported as CSV**, pasted or from a file:

```
date,time,type,height_m
2026-11-06,05:42,high,3.1
2026-11-06,11:58,low,0.6
```

- Dates are `2026-11-06` or `06/11/2026` (day first). Times are 24-hour `HH:MM`
  on the venue's clock, or in UTC where the import says so (tables published in
  UTC). Type is `high` or `low` (`H`, `L`, `HW`, `LW` also read).
- The height column is `height` or `height_m` (metres), `height_cm` or
  `height_ft`; a figure may carry its own unit (`3.1m`, `10.2ft`, `310cm`), which
  must agree with its column's. Heights are kept to the centimetre, between
  -5 and 25 m. The separator may be a comma, semicolon or tab, and columns may be
  in any order.
- **Every row is checked and every fault is named by its line** (a date that is
  not one, a time, a type, a height, a figure in the wrong unit, a row too short,
  the same moment twice, a time the clocks skip or repeat on a day they change);
  a table with any fault **stores nothing**. *Check* reports what an import would
  do (new, changed, already there) without storing it. Up to 5,000 rows at a
  time.
- An entry at a moment the table already has **replaces** it, so a corrected
  table is imported over the old one; entries can also be removed one by one or
  by dates. Two entries of one kind in a row, or more than 15 hours between
  entries, are reported as warnings: the stretch between them is not used (below).

### How a window is worked out

For one date, from the court's opening hours and the table, deterministically,
to the minute:

1. The tide is read **between two entries by half-cosine interpolation**:
   *h = h₁ + (h₂ − h₁) · (1 − cos(π·f)) / 2*, *f* the fraction of the time between
   them. It is the entry's own height at an entry. A minute is read at the
   instant it is on the venue's clock (a day the clocks change is read as it
   happened).
2. **Where the table says nothing, the water is not known and the time is
   closed with the reason "no tide data"**: before its first entry, after its last,
   between two entries more than 15 hours apart, or between two of one kind (an
   entry is missing). A date a table does not cover is therefore closed, never
   open. This holds under either rule.
3. The *height* rule keeps the minutes at which the interpolated tide is at
   least *H* (a minute interval is usable where both its ends are); the
   *event* rule keeps those within *N* minutes of an entry of the chosen kind.
4. With a launch window too, only what is inside both. The result is cut to the
   court's opening hours that day, and **a window never crosses midnight**: it is
   within one date's 00:00 to 24:00, so the business day's minutes after midnight
   (late hours) are never in a window, and a tide that serves 23:00 to 01:00 is
   two windows, the evening's on its date and the early morning's on the next.
5. A window shorter than the shortest is dropped (reason: *window too short*).

The reason a stretch is closed is *outside the launch window*, *low water*, *no
tide data*, *window too short* or, for the last minutes of a window, *must be
back before it closes*.

### Where it bites

A booking must **start and end inside one window, and end by the return
buffer** (the last returns must be back that long before the window closes). On
every way a booking can be made or changed, refused with a code and text in the
customer's language: `LAUNCH_WINDOW` (it quotes the day's windows),
`LAUNCH_RETURN` (it says by when), `LAUNCH_CLOSED` (no window that day) and
`TIDE_NO_DATA`; `LAUNCH_WEEK` for a class term.

- **The booking form, the counter, the venue's API key, a waiting list (joining
  it; an offer taken is booked as any booking), an approval request's held slot**: the same check, through
  `policyBreaches` in `src/lib/booking-rules.ts`, the one the opening hours and
  the clocks changing are asked in. **A manager's override of a court's booking
  rules goes past none of it** (as none goes past a change of the clocks); the
  window has its own override, for an *advisory* window only, with a recorded
  reason ([below](#advisory-and-hard-windows)).
- **The quote** says it before a booking is made.
- **Availability and search**: the board's cells outside a window are shut and
  say why (a tooltip, *Outside the launch window*, *Low water*, *No tide data*…),
  not merely missing; they are not queued for. The court's row shows the day's
  window ("Launch 7:10 AM–10:40 AM, back by 10:10 AM"). Starts offered, and the
  longest hire from each, stay inside the window and its return buffer; search
  offers only those starts. A cell not wholly inside a window is shut.
- **Moving or rescheduling** a booking, including a game's proposed move and a
  series moved: the new time is held to its day's window.
- **A weekly series**: each week is checked against its own day's window. With
  *skip unavailable weeks* a week outside its window is skipped, with the reason
  (*no tide data*, *outside the launch window*, *back after the last return*);
  without it the whole series is refused and nothing is made.
- **Classes**: a class session, and every week of a term, must be inside its day's
  window (a term with a week outside it is refused, naming the date).
- **Open games** are bookings, so a game on the resource is held to it.
- **Adding games to a booking** (by the game) must still end inside the window.

How it composes: **the narrower always wins**. A window is cut to the opening
hours, so where the hours are narrower they decide (a booking outside them is
refused as outside the hours, and a manager's override of the hours does not
go past the window, which has its own, [below](#advisory-and-hard-windows)). A closed day, an outage, a rained-off stretch, a block and
another booking close their time as ever; the window closes more. The **return
buffer is on the booking's end**, the window's own; the court's **operational
time and separations** (setup and cleaning, [booking rules](#booking-rules-starts-lengths-buffers))
are the claim's and may run past the window's close (a hire that ends at the last
return is cleaned after it), so a window's buffer and a court's buffers add up on
nobody. Daylight saving works as for every booking: a booking touching a change
of the clocks is refused (`CLOCK_CHANGE`) whatever the window.

### Advisory and hard windows

A window is the venue's own judgement, so **every rule is *advisory* unless the
venue marks it *hard*** (*Launch and tide windows → How firmly it holds*; a rule
that existed before is advisory). The owner's decision of 5 November 2026
([ADR 0046](../architecture/decisions/0046-strength-of-a-requirement-advisory-windows-and-qualification-levels.md)): an authorised manager may override an
advisory window, with a mandatory reason and an audit record; nothing ordinary
overrides a hard closure, a legal restriction or a mandatory safety requirement.

| Restriction | Strength | A manager's window override |
| ----------- | -------- | --------------------------- |
| A launch or tide window (`LAUNCH_WINDOW`, `LAUNCH_RETURN`, `LAUNCH_CLOSED`, `TIDE_NO_DATA`, `LAUNCH_WEEK`), the rule advisory | advisory | Yes, with a reason |
| The same, the rule marked hard | hard | Never |
| A change of the clocks (`CLOCK_CHANGE`) | hard | Never |
| A closure, outage, block or rain-out | hard where the venue marked it a *safety closure*, otherwise venue-required | Never: the database holds that time |
| Required supervision (`SV1_NO_SUPERVISOR`), the roster's [qualification levels](venue-operations.md#qualification-levels) | venue-required; hard where legally required | Never at booking |
| The court's booking rules, eligibility, sign-offs, capacity | as before ([manager overrides](#manager-overrides)) | Not by this override |

- **Where it applies**: exactly the paths that refuse a window, for a manager at
  the counter: a booking (`POST /api/bookings`, a weekly series each week), a
  booking moved or rescheduled (and each week of a series moved), and a class
  term (each session). Send `overrideWindow: true` and a `windowReason`.
  Customers, front desk, the venue's API key, another venue's manager and the
  platform owner are never offered it and never accepted
  (`SAFE1_WINDOW_MANAGERS`, 403). There is no owner or platform emergency
  override.
- **What the counter says**: a manager refused for an advisory window is told an
  override is available and how long the reason must be; front desk is told to
  ask a manager; for a hard rule, that there is none and why. The customer's
  refusal is unchanged, and a booking made this way is an ordinary booking to
  them.
- **The reason** is at least as long as the venue's minimum (15 characters from
  the install, the venue may change it; 300 at most). Short, `SAFE1_WINDOW_REASON`;
  the venue having turned the override off, `SAFE1_WINDOW_OFF`; a hard window,
  `SAFE1_WINDOW_HARD`.
- **What is kept**, in the booking's own transaction and only for what was
  actually refused: who, when, why, which rule, which refusal and the day's
  window as it stood (`booking_window_overrides`), and an entry in the staff
  activity log (`booking.window_overridden`). A preview, a booking that fails
  and the loser of a race keep nothing. It is shown on the booking (*Went past the
  window (…) — Mina: why*) and on the manager's report under *Launch and tide
  windows* (`GET /api/admin/window-overrides`).
- **A cap and an alert**: more overrides in 7 days than the venue's limit (5
  from the install; the venue may change it or set 0 for none) puts a line on
  the manager's needs-attention panel.
- **Settings and defaults**: managers may override by default; a venue turns it
  off, changes the shortest reason or the weekly limit under *Launch and tide
  windows → Overrides of advisory windows* (a manager's, logged). A venue that has
  no window sees none of this.
- **A safety closure**: a closure, outage, block or rain-out may be marked one
  (`safety: true` on the closure, outage, block and rain-out routes; the
  rain-out's checkbox is for outdoor safety). It is kept, named in the log and
  lists, and nothing reaches it; every other block is as it was.
- **Not covered**: moving a booking to another resource at the same time
  (`moveBooking`) does not ask the target's window today, so there is nothing
  there to override (a known gap).

### When a window changes

A table corrected, a rule changed or removed: **nothing already booked is
cancelled or moved**. Every booking and class session to come that is not wholly
inside its day's window as it now stands is listed, soonest first, with why, the
customer's number and the day's windows: under the rule on *Launch and tide
windows*, and as a line on the desk's *Needs attention* panel (with the first
eight of each venue). Staff **move or cancel** each through the existing paths on
the day list, with the existing refunds and customer messages (a cancellation
from here is any staff cancellation), or **keep it as booked**, which holds until
the day's window changes again; it is then listed again. A booking that has
finished is left alone. The list is worked out each time from the rules and the
table, so it cannot be out of date.

### Customers see the window

The venue's page lists, for each resource with a rule, today's and tomorrow's
windows in the venue's time ("Tomorrow: Kayaks, launch 7:10 AM–10:40 AM, back by
10:10 AM"), or that there is none or that tide times are not yet entered, with
the line *not a forecast; whether it is safe to go out is the venue's call on the
day*. The booking board shows the window under each court's name. In English,
Malay, Chinese and Tamil.

*Courts & rates → Launch and tide windows* also has a **month preview**: each
date's windows as bookings will meet them, or why there is none.

Known limits: a tournament's or league's court time is not held to a window
(a lesson is, as it is a booking); a venue copied from another does not copy its
windows; the tide is read from the table at the whole minute, with no allowance
for a station's distance from the water.

## Taking some of a shared facility out of service

A court is blocked whole — blocking it *is* taking the unit out, because a
court is capacity 1. Equipment is where that breaks down: one kayak of six
with a cracked hull should not cost you the other five, and dropping `capacity`
to 5 would apply to every date rather than just the week it is being repaired.

A block (`blocks`, any minutes) therefore carries `places`. `NULL` is the
whole resource, which is the only thing a court can mean. A number takes that
many places out and leaves the rest bookable, so the time reads `1/5` rather
than closed: its claim holds those places, and the capacity check counts them
with the bookings, so availability, cross-venue search, "any court", booking,
moving a booking, the waitlist and the staff schedule all see the same
places left. A partial block only closes the time once it has taken the last
place, and only then does queuing become possible.

Staff cannot take out more places than are free, since that would strand a
booking; the refusal names how many remain. A block over time that is partly
booked covers the rest of it, and one made at the moment a booking lands is
worked out again around it. Re-blocking time revises it rather than
duplicating it. The occupancy grid and the reports count every place a block
takes out, whole or partial, off what could have been sold for its time
([reporting](reporting.md#reporting)).

## The same policies on every path

Customer, counter and API bookings are held to the same venue policies (the
owner's decision of 28 October 2026;
[ADR 0026](../architecture/decisions/0026-same-policies-on-every-path-with-manager-overrides.md)):
using the counter or an API key does not get round them. One check asks them
all, in one order (`policyCheck()` in `src/lib/limits.ts`): the booking form,
the counter (a staff session on the same routes: court time, several courts,
a lesson, a class place or a term), the venue's API key
(`POST /api/v1/bookings`), and a waiting list (joining it, the offer and its
claim, [below](#waitlists)).

| Policy | Online | At the counter | Through the API key |
| ------ | ------ | -------------- | ------------------- |
| The venue open to customers | Refused (`VENUE_NOT_OPEN`) | Its own staff may try a venue customers cannot reach yet | Refused |
| Who a venue is for (members only, private) | The account ([below](#who-a-venue-is-for-public-members-only-private)) | The number booked, on staff's word, or each person named where only they take places; a member's or resident's guest by their host ([below](#members-and-residents-guests-at-the-counter-and-through-the-api)) | As the counter |
| A member's or resident's guest allowance | The resident's own invitations (`GUEST_LIMIT`, [below](#residents-inviting-their-own-guests)) | Counted against the host's allowance; a manager may override | Counted against the host's allowance; refused |
| House rules: how far ahead | Refused (`LIMIT_AHEAD`, `LIMIT_AHEAD_MEMBERS`) | Refused; a member's number on staff's word has the members' window | Refused |
| House rules: bookings at once, a week, a day | Refused (`LIMIT_UPCOMING`, `LIMIT_WEEK`, `LIMIT_DAY`) | Refused; a manager may override | Refused |
| A weekly booking needs an account | Refused (`SERIES_NEEDS_ACCOUNT`); signed out, the form offers no weekly choice but a sign-in that comes back to it | Refused; a manager may book it as assisted | One booking at a time |
| The limit on online bookings without an account (`GUEST_SURGE_PER_HOUR` unpaid ones made online or through the API in the hour) | Held until paid where the venue takes payment online; refused where it does not | Paid as it is booked, or refused; a manager may override | Refused |
| A blocked number | Refused (`PHONE_BLOCKED`) | Refused, never overridden | Refused |
| No-show strikes | Held until paid online; refused where nothing is taken online | Paid as it is booked, or refused; a manager may override | Refused |
| Unpaid bookings coming up (3 here, 6 anywhere), counted by the number **and** by the signed-in account | Refused | Refused, never overridden, paid as it is booked or not (by the number) | Refused (by the number) |
| The venue's waiver | Ticked by the customer | Ticked by staff for the customer | Already on record, the customer's and each person's named |

The booking engine then asks the rest the same on every path: the court's
booking rules, sign-offs, a members' place each person's own, a women-only or
men-only class, capacity, availability and linked resources (the database).

**Said for each path.** Online a refusal is said as the customer is told. At
the counter it has a code of its own (`R9_DESK_…`, in the customer languages,
so the staff screens say it in theirs) saying what staff can do: take payment
now, take payment for (or cancel) one already booked, review the blocked
number, sell a membership or add the person to the list, or ask a manager to
override it where the venue allows. Through the API it keeps the code the form
gets, with words for a venue's system (`saidOn()`).

**The limit on online bookings without an account** (once called the guest
limit: "guest" there means booking without an account, never a member's
guest) is a brake on a venue's evening being filled from a script. It counts
unpaid bookings without an account made online or through the venue's API key
in the last hour (`guestSurge()`; each booking records the path it was made
on, `made_on`). The counter's own bookings, an ordinary walk-in customer or a
member's guest, are made by staff in front of the person and are not counted,
so a busy counter hour no longer trips it; it is still asked at the counter
when the venue is being flooded online (`tests/guest-counting.test.ts`).

**Paid as it is booked.** Where online a booking would be held until paid
(no-show strikes, the limit on online bookings without an account), the counter takes payment as it books:
the form offers *Take payment now* and how it was paid (`paidAtCounter`:
cash, QR, transfer, card), and the booking (or class place) is marked paid
then, on the record as any counter payment is (`payment.paid`). Never
silently: without it, the counter is refused. Only staff send it
(`R9_PAY_NOW_STAFF` otherwise). The API key takes no money, so it is refused
there. The counter form also offers it up front, for any booking: *Book &
paid* with one button per method, the one pressed sent as `paidAtCounter`,
beside *Book unpaid*, which sends none
([a walk-in at the counter](venue-operations.md#a-walk-in-at-the-counter)).
The refusal's own *Take payment now* starts with no method chosen, and books
only once staff choose one (`tests/components/counter-overrides.test.tsx`).

### Manager overrides

A venue may let its managers, and only its managers, go past some
operational restrictions for one booking at the counter (*Venues & staff →
Manager overrides*; `src/lib/policy-overrides.ts`, migrations 0208–0209).
Every one is off until a manager turns it on; turning one on or off is a
manager's (`POST /api/admin/policy-overrides`) and is in the activity log
(*Changed settings*).

| Policy | What it lets through |
| ------ | -------------------- |
| House rules | Bookings at once, a week, a day (`LIMIT_UPCOMING`, `LIMIT_WEEK`, `LIMIT_DAY`); not how far ahead |
| No-show strikes | `STRIKES_COUNTER`: booked unpaid, not held |
| Online bookings without an account | `GUEST_SURGE` |
| Assisted booking | A weekly booking for a customer without an account (`SERIES_NEEDS_ACCOUNT`); everybody on it still eligible |
| A member's or resident's guest allowance | `GC8_GUEST_ALLOWANCE`, `GC8_GUESTS_OFF`, `GC8_GUEST_DAYS`, for a guest registered at the counter ([below](#members-and-residents-guests-at-the-counter-and-through-the-api)); never the host's eligibility |

- Refused with one of these at the counter, the form says what can be done: a
  manager at a venue that permits it gets *Override for this booking* with a
  reason; front desk sees *Ask a manager*.
- The request names the policies (`overridePolicies`) and gives a reason
  (`overrideReason`, 5–300 characters). The server checks again: each is one
  of these five (`R9_OVERRIDE_NOT_OVERRIDABLE`, 400), the venue permits it
  (`R9_OVERRIDE_NOT_PERMITTED`, 403), the member of staff is a manager of
  that venue (`R9_OVERRIDE_MANAGERS`, 403, for front desk and for anybody
  without a staff session), and the reason is given (`R9_OVERRIDE_REASON`,
  400). Only the refusals a policy answers for are let through; anything else
  still refuses.
- **Recorded with each booking it let through**, in the booking's own
  transaction, only for what was actually refused
  (`booking_policy_overrides`: venue, booking, policy and refusal code,
  reason, the manager by id and by name, when), and in the activity log
  (*Overrode a venue policy for one booking*, `booking.policy_overridden`).
  The staff Bookings list shows it on the booking (*Overridden by …: … Why:
  …*). A booking that cannot be made (the time taken) keeps nothing. The
  bookings export does not carry overrides; the activity log does.
- **Front desk never overrides, and neither does an API key**: any override
  field, or `paidAtCounter`, sent with a key is refused
  (`R9_API_NO_OVERRIDE`, 400), never ignored, for a booking and a waiting-list
  entry alike.
- **Never overridable**, whatever the venue allows:
  - a blocked number: taking it off *Blocked numbers* is the workflow, a
    manager's, and asks why (kept in the activity log as `phone.unblocked`;
    blocking is `phone.blocked`);
  - the unpaid-bookings limit: take payment for one of them, or cancel one;
  - eligibility: a members-only or private venue, and a members' place (sell
    the membership, or add the person to the list); the court's-rules
    override above does not go past it either;
  - the venue being open, and the booking window;
  - the waiver, and sign-offs where a door opens without staff: a manager may
    book past a missing sign-off as before, but the door code waits for the
    person's own;
  - capacity, availability and linked resources (the database's), tenant
    isolation, and payment.

## Waitlists

The signed-in My Booking list shows the account's current waiting-list entries
and any live offers, refreshed every 30 seconds. A player may leave a waiting
entry after confirmation, or open the existing claim page for an offered entry.
The leave request uses the phone already returned with the authorised entry,
not a possibly different current profile number. Account retains a summary link
and its existing `#waitlist` fragment; the new destination is
`/my-booking#waitlist`. Guests still use their private offer or leave links.

A full class *or taken court time* can still be joined — as a queue. A court
entry keeps the start and length wanted, within the court's booking rules.
When that whole time frees up (a booking or enrolment cancelled, a held place
let go unpaid, a term's weeks cancelled one by one, someone ahead dropping out,
or an offer running out or taken up), it is **offered to whoever has waited
longest**, with a secret token and a hold for the venue's offer window (30
minutes unless the venue chose otherwise, [below](#how-long-an-offer-lasts)).
A live offer holds **only its own time**: waiters for different times on one
court and day are each offered theirs at once, an overlapping time is not free
while an offer holds it (so one time is never promised to two people), and
nobody is offered a second place on that court and day while they hold one. A
class offers **every free place at once** (several places free: several offers,
[ADR 0070](../architecture/decisions/0070-class-places-held-for-payment-and-several-offers-at-once.md)):
each waiting entry in turn that fits the places left is offered the places it
asked for (one for a person, two for a person and a child), each for its own
window, so three places freed with five people waiting make three offers and
never more places than are free. Places held by live offers, and by enrolments
(held for payment or not), are not free: the count is taken under the class's
row lock, the one enrolling in it and claiming a place take, so two places freed
at the same moment cannot promise four and a stranger enrolling directly is
refused while the offers stand. When an offer is taken up, lapses or another
place frees, the next entry that fits is offered the place.

### How long an offer lasts

Each venue sets how long a waiting-list offer lasts (*Waiting-list offers* beside
*Pay online to hold a booking*, `venues.waitlist_offer_minutes`, 5 to 120
minutes, **30** unless set; `GET/POST /api/admin/hold-policy`, `offerMinutes`).
It is **never longer than the time left to the start**: an offer made with 12
minutes to go lasts 12, and ends at the start at the latest, whether it is for
court time (the court hold ends with it) or a class place; with **fewer than 5
minutes left, or once it has started, nobody is offered the place** (the next
person whose own time is later is, for court time), so a place minutes from the
start is left to the desk instead of being held for somebody who cannot come.
The minutes an offer was given are kept on it (`waitlist.offer_minutes`), so a
change of the setting never moves an offer already made, and the offer message
and its page say that many minutes. When an offer runs out unclaimed the person
is **told once** that the place has passed to the next and that they are no
longer on the list for it (kind `waitlist_ended`, by email where they gave an
address, in their language: a person with only a phone number is not told, as
there is no WhatsApp template for it). Entries still *waiting* for a class or time
that has begun are closed quietly by the scheduler, so nobody is shown a list that
can no longer move. A place whose offer was let go while somebody was reading a list
or claiming something else is offered to the next by the scheduler's sweep (it looks
at offers that lapsed in the last hour), so a lapse never leaves the place idle.

Queuing is only offered where a cancellation could actually free the time. A
blocked, class-reserved or past time is not queueable, and the booking grid
only turns those cells into a waitlist button when they are genuinely just
taken.

**The offer's page** (`/waitlist/<token>`, from the link in the offer's
message) says what is offered before anything is claimed
(`GET /api/waitlist/claim`, `src/lib/waitlist-offer.ts`): the venue, the court
or class (and instructor), the day and time, who it is for, the price as it
would be booked now, until when the offer is theirs, and, where claiming it
holds the booking until it is paid online (the venue holds unpaid bookings,
or the number is past its strikes, or a guest books while the venue is
flooded with unpaid guest bookings: the same rule the claim applies), for how
many minutes. Claimed, the page shows the booking as the booking form's
confirmation does: its code, court or class, day and time, and, held, *Held
until 6:45 PM while you pay online* with the button to pay (by the booking's
own link, [below](#links-that-open-a-booking)); booked outright, payable at
the counter, or online where the venue takes it. It never says "payable at the
counter" for a booking that will be let go. It links back to the venue and to
My Booking (and, where the offer's details could not be read, on to finding a
court or class). A claim that does not go through says *Offer unavailable*, with
no *Claim my place*, only where the offer itself is gone: run out or not this
link's (`OFFER_EXPIRED`, `OFFER_INVALID`), or gone when asked again after the
claim's refusal (the place taken meanwhile, or the entry no longer able to have
it, which puts the entry back or passes the place on). Anything else (no answer,
too many tries, a rule the claim met) keeps the offer, with the reason under
*Claim my place* to try again (`tests/components/q8a-customer-flows.test.tsx`).
The offer's message itself is unchanged (its WhatsApp template is
fixed), so the page is where the hold is said.

A live offer **holds the place**: it is a claim on the court that lapses with
the offer, so the grid shows it taken and nobody can book it directly for
the offer's minutes, so the person offered it does not tap the
link to find it gone. Stale offers are expired whenever the waitlist is read or
written, and by the scheduler every few minutes (`passOnExpiredOffers()`),
which offers each freed place to the next person in the queue, so a place
nobody claims does not sit empty until somebody happens to look.

Joining the queue goes through the same checks as booking
([the same policies on every path](#the-same-policies-on-every-path)): a
refused number, a members-only venue, the house rules and the unpaid-bookings
limit all apply, so a queue is not a way round them. The place is claimed
later through the offer's link, so it is paid as a claim is: no-show strikes
and the limit on online bookings without an account refuse only where claimed court time could not be held
until paid online. A class's queue asks exactly what enrolling asks: the house
rules for the session's date, and strikes refused online (a class place is
not given the pay-to-hold way out a court is: known limitation B43). A venue that
holds for payment holds an enrolment made online as it holds a claim
([programmes](programmes.md#classes)).

When a place is offered and again when it is claimed, the entry is asked
what the booking the claim makes would be asked on the path the entry was
made: online, at the counter or through the API (`entryRefused()` in
`src/lib/store.ts`, through `mayBookOn()` in `src/lib/limits.ts`, the one
policy check every booking path asks), paid as the claim is. So a place freed
weeks after somebody joined goes only to somebody who could book it now:

- **A number the venue refuses now** (refused after it joined): the entry is
  passed over at the offer and leaves the queue, and the place goes to the
  next; an offer already out cannot be claimed (`PHONE_BLOCKED`), nothing is
  booked, the entry leaves and the place passes on. Lifting the refusal later
  does not bring the entry back. Nothing more is sent to the number: refusing
  it takes any offer message to it still waiting in the outbox back out
  (marked given up, *the venue refused this number after the offer was
  made*), and an offer whose message had not yet been written gets none. A
  message already sent stays sent; its link is then refused as above.
- **The venue not open to customers** (a draft, or unlisted): nobody is
  offered a place while it is so, and a live offer cannot be claimed
  (`VENUE_NOT_OPEN`); that entry goes back to waiting in its place, its hold
  let go. Nobody loses their place; a place freed while the venue was closed
  is offered when the next one frees, or bookable directly once it is open.
- **For an entry made online, the venue's access no longer admitting the
  account** (members only, a private list; as at the join, a parent queuing
  only their member children at a members-only venue need not be a member):
  the entry is passed over at the offer and keeps its place, as one whose
  sign-off lapsed does; at the claim it is refused (`MEMBERS_ONLY`,
  `PRIVATE_VENUE`), goes back to waiting and the place passes on. For an
  entry the counter or the API made, the person queued is asked instead, as
  their bookings are: the number, or each person named where only they take
  places (`R9_NOT_MEMBER`, `R9_NOT_LISTED`, `ENT_MEMBERS_PLACE`).
- **The house rules** (bookings coming up at once, a day, a week; how far
  ahead, the members' longer window among them), counted as they stand then,
  the claim's own booking among them, for court time and a class place alike,
  as booking and enrolling ask them; **the unpaid-bookings limit**; and
  **no-show strikes** and **the limit on online bookings without an account** where the venue takes nothing
  online, or for a class place (otherwise the claimed court time is held until
  paid, as any booking from a struck-out number is): passed over at the offer
  keeping its place, and at the claim refused with the booking's own reason
  (`LIMIT_UPCOMING`, `LIMIT_DAY`, `LIMIT_AHEAD_MEMBERS`, `PHONE_LIMIT_VENUE`,
  `STRIKES_COUNTER`…), back to waiting and the place passed on. Asked of an
  entry the counter or the API made as their bookings are asked them.
- **A members' place nobody on the entry is covered for on its date** (each
  person named, and the customer where they take a place; however the entry
  was made): a membership that has since been cancelled or ends before the
  session. The entry is passed over at the offer and keeps its place, to
  renew; at the claim it is refused with the reason (`MV6_ENDS_BEFORE`,
  `ENT_MEMBERS_PLACE`, `MV6_OWN_*`), goes back to waiting and the place
  passes on ([membership validity](pricing.md#membership-validity)).

The members' longer booking window is asked at the join and again at the
claim: a membership that ended or was cancelled since leaves the claim
refused (`LIMIT_AHEAD_MEMBERS`) and the entry waiting. **The venue's waiver is
asked at the claim**, where the booking is made, for the version in force
then and for each person taking a place, by the customer claiming through the
link whoever made the entry; not yet agreed, the claim is refused
(`WAIVER_NEEDED`) and the offer stands, its hold kept, while the claim page
shows the box to tick and claim again. It is not asked at the join, so a
waiver changed while somebody waits is agreed once, as it stands. The booking
the claim makes is then held until paid where the venue asks that, as any
booking is.

Claiming is deliberately a tap rather than automatic on page load, because
unlike check-in it creates a booking that costs money. Claiming enrols the
holder at the class price (or makes an ordinary booking for the court time,
through the same path as any booking, closures and limits included) and
closes their queue entry; the token is then spent. A venue that holds
bookings until they are paid holds a claimed one the same way, and the
confirmation goes out like any other booking's.

If the place is gone anyway (staff booked over it, or blocked the court), the
claim fails and the waiter is put **back at the front of the queue** rather
than losing their turn.

**For somebody else.** A signed-in adult can queue for people they manage
([booking for somebody else](#booking-for-somebody-else)), with or without
themself. The entry keeps who and how many (`waitlist.places`,
`waitlist_participants`, migration 0146), and waits for a place for each: an
entry for two children is offered two places, held together, never one. A
class place, like court time, goes to the longest waiter it fits; an entry
too big for what came free waits. Before an offer is made the entry is
checked again: every participant's record still there and the account still
acting for each (otherwise the entry leaves the queue and the place goes to
the next), and, where the activity needs one, each person's sign-off still in
force (otherwise it waits). Claiming books exactly those people, each checked
again as any booking is, at the price and payment terms that apply then; the
customer is never booked in a child's place. The same child, or the adult
taking part themself, cannot queue twice for the same thing; siblings on one
number can. The offer goes to the account holder, naming who it is for.

### Leaving, and turning an offer down

Whoever joins a waiting list online is given **a private link to leave it**
(`/waitlist/leave/:token`): on the screen that says they are on it, and in an
email saying so where they gave an address (kind `waitlist_joined`, by email
only, in their language, with the day and its weekday). Only the link's
SHA-256 is kept (`waitlist.leave_hash`, migration 0248), as a coach's link is;
an entry made before it has none and leaves as before. The page the link
opens says what the entry waits for (the court or class, the venue, the day
and time; nothing about who joined) and takes it off the list only when its
button is pressed, so a link opened by a mail scanner changes nothing. A
signed-in customer can still leave from *My waiting lists*, and the venue
can take off an entry it made.

The offer's own page has, beside *Claim my place*, **No thanks, offer it to
the next person**, asked once more before it is done. Anybody holding the
offer's link may turn it down, as anybody holding it may claim it.

Either way the entry leaves the list (`cancelled`), its hold on the court is
let go, and the place is **offered at once to the next person waiting**,
through the same offer path every other leaving uses (`leaveWaitlistByToken`
and `declineWaitlistOffer` in `src/lib/store.ts`), rather than held for
nobody until the offer would have run out; that person's offer is written to
the outbox there and then. The entry's row is locked while it is left, turned
down or claimed, so a decline racing a claim does exactly one of them. A link
used twice, for an entry whose place was taken up, or that has run its
course, changes nothing and says so (`WAITLIST_NOT_FOUND`,
`PLACE_ALREADY_CLAIMED`, `OFFER_EXPIRED`) (`tests/waitlist-leave.test.ts`, on
PGlite and Postgres).

### At the counter and through the API

Somebody who rings or walks up can be queued by the venue, not only online,
so the counter and the venue's own system offer what its page does
(`src/lib/waitlist-venue.ts`; `POST /api/admin/waitlist`, `POST
/api/v1/waitlist` with a write key; migration 0180). The front desk and
managers do it at a venue they work at: on the staff schedule a taken cell
opens *Add to the waiting list* for that court and time (the times can be
adjusted to the court's rules), and a full class's roster has the same
button (`src/components/admin/WaitlistJoin.tsx`).

- **On the venue's word**, as a counter booking: the name, number and email
  are what staff (or the venue's system) give; nobody signs in. People other
  than the caller are only participants the venue knows with a live guardian
  on that number, ticked as for a counter booking
  ([booking for somebody else](#booking-for-somebody-else)); a key also needs
  the guardian's agreement to the waiver already on record, as for a booking
  through the API.
- **The same rules as online**: a refused number, the venue not open, the
  house rules and the unpaid-bookings limit, and who may book a members-only
  or private venue (as the counter asks them: the number, or each person
  named where only they take places; each participant's own membership for a
  members' place), the court's
  booking rules, a women-only or men-only class said for by staff, the time
  genuinely taken, and nobody queued twice whoever queued them (an entry made
  at the counter and the same number online are the same person).
- **Checked and booked the way it was made**: sign-offs on the entry's number,
  as the counter checks them; at the offer and again at the claim, each
  participant still one the venue knows with a guardian on that number
  (otherwise the entry leaves the queue and the place goes to the next), and
  what the counter (or the API) would ask of the booking, as for any entry
  ([above](#waitlists)). The
  booking claimed from it is made as the counter (or the API) would make it,
  with the member of staff on record as having put each participant on it.
- **Told as usual, in the caller's language**: the offer goes to that number
  and email by the usual messages, in the language kept on the entry, and is
  claimed by its link; the customer sees the entry on their number, and can
  leave it. The counter form asks the caller's language among the customer
  languages the install offers (English, Bahasa Malaysia, Chinese, Tamil in
  Malaysia), starting from the one this member of staff reads the site in
  (the language switch) where the install offers it, else English; the
  day's queues show each entry's language. Through the API it is `locale`
  (English if not given).
- **Seen and taken off by staff**: the day's queues under the schedule, and a
  class's on its roster, say who made each entry (online, at the counter and
  by whom, through the API). Staff take off an entry the venue made; one the
  customer made online is theirs to leave. Taking off a live offer passes it
  to the next in line. Taking an entry off **sends the caller nothing**: the
  venue takes it off because they asked it to (the confirmation staff see
  says so), and an offer already sent stops working (its link says the offer
  is no longer valid). Each join and removal is in the staff activity log
  (`waitlist.added`, `waitlist.removed`).

## Moving a booking

A net breaks, a court floods, a league wants to be side by side — the booking
has to change court without changing anything else. Without this the only
option is cancel-and-rebook, which issues a new code the customer does not
have, drops the payment record, and un-checks-in anyone already inside.

`moveBooking(code, courtId)` re-points the booking and moves its claims in one
transaction, so a move either happens completely or not at all — a target
that is free for three of its four hours leaves the booking exactly where it
was. The target's own buffers apply; the database is still the real guard,
and a racing booking fails rather than double-selling.

A move is refused across venues, onto a court not offering the booked activity, onto the court it is already
on, onto blocked time or time a class owns, and for a booking that is
cancelled or already finished. A class enrolment cannot be moved on its own —
it belongs to the class.

**The price does not change.** A move is the venue's convenience, not the
customer's, so it never costs them more — and they do not gain from being put
on a cheaper court either. The code, payment status, pass or credit charge, and
any check-in all survive untouched, and the court they left is immediately
offered to anyone waiting on it.

Staff pick from a list of courts that are genuinely free for the whole booking
(`moveTargetsFor`), so the refusals above are mostly unreachable from the UI —
they exist because the API is reachable without it.

### Changing the date or time

`rescheduleBooking(code, { date, start, courtId?, override? }, by)` moves a
booking to another day or time — the same length, at the same venue, for the
same activity — keeping its code, its payment, its extras and any promo. It is
the step that otherwise means cancel, refund and book again, with the risk
the time goes while the customer rebooks.

- **A booking carrying an open game others have joined** changes its time through the game instead: the account page and My
  Booking say it carries the game and offer *Change the time with your game's players*, a link to the game's own move tool
  (`/games?game=<id>`), rather than a change of time that would be refused once a slot was picked (`RESCHEDULE_GAME`;
  [matchmaking](matchmaking.md)). With nobody in the game yet, *Change date or time* is as below.
- **Customers** change their own from `/my-booking` (*Change date or time*),
  opened by the booking's signed link or on the account it is on, up to the venue's cancellation cutoff and
  within the booking window, to a start and length the target court's
  booking rules allow: a 60-minute booking cannot be moved onto a court that
  sells 90 minutes at least. Inside the cutoff no time is offered: the
  panel says why and to call the venue.
  **Staff** use *Change time* on any booking in the Bookings tab, at any
  time before it has finished; a manager may also choose any minute, outside
  the rules ([staff booking outside the rules](#staff-booking-outside-the-rules)).
- A venue may set a maximum number of customer changes (0 = staff only) and a latest replacement date measured from the original session. Null means unlimited. These limits are shown with the booking terms and saved with new bookings; older bookings keep the terms they had. The first actual move stores the original date, including a staff move, and only a completed customer move consumes a change. Previews, declined game proposals and staff changes do not consume it. The shared rescheduling engine checks before offering ordinary reschedule times and under its booking lock, including game proposal holds and final moves. The manager-scoped GET/POST `/api/admin/reschedule-policy` accepts `venueId`, `maxCustomerChanges` (0–20 or null) and `maxPostponementDays` (0–365 or null). Both start unlimited. Managers edit the limits under Cancellations, refunds and no-shows; the recommended preset is two changes and 30 days, and must be explicitly saved. Authorised customers and game hosts see the remaining allowance and original-date horizon in the time picker, including when no further changes are available. The date picker uses the earlier of the booking-window end and the sold horizon. The optional `minNoticeHours` (0–168 or null; omitted on older writes leaves it unchanged) sets a separate customer rescheduling notice. The sold effective notice is the greater of the cancellation notice for the booked sport and this setting. Null inherits cancellation; a shorter reschedule setting cannot reopen the free-cancellation window. The effective notice is shown before sale and on the customer/game time picker, and enforced before listing, at confirmation under lock and when setting the game proposal expiry. Staff changes and their existing refund handling are unchanged; the cancellation cutoff itself is not changed.
- Optional promotional reschedule restriction (`keepPromoWindow`, default false, omitted API writes preserve the setting): for new bookings sold on this policy, a redeemed code's eligible session dates, weekdays and hours are checked when listing, previewing and committing a customer move. Fill My Empty Courts offers also reuse the approved court, off-peak and price checks. Staff may still make exceptions, and existing bookings retain their terms. No second redemption, first-customer or remaining-use check; no discount silently removed, and a withdrawn code's existing redemption stands. The manager's toggle and booking terms explain the restriction.
- The manager's rescheduling activity report counts completed customer moves in the last 30 days (since migration 0520), distinct changed bookings, moves less than 24 hours before the previous start, changes of date, and booking phone keys with at least three changes across at least two bookings. It excludes test bookings and does not expose identities, count failed attempts or proposals, infer released inventory, impose strikes, or classify anyone as an abuser. Shared numbers and legitimate schedule changes can produce the same signal. Events are recorded in the successful move transaction, have no copied personal identifiers, are included in the existing booking data exports and are pruned after 90 days; account erasure removes their events. The report is manager-only and venue-scoped.
- Optional fees (migration 0521): 0 means free; a positive fixed fee in minor currency units applies after the configured number of free customer changes (0 means from the first change), subject to the sold count and horizon. Positive-fee moves are counter-assisted only, using a manager's separate customer-requested paid change panel. Customer and game APIs refuse unattended fee-bearing moves; ordinary staff/venue moves remain free and do not count. The manager previews the booking price difference and fee, says how the fee was paid (no method is chosen to begin with, so nothing is put down as cash by default; `tests/components/counter-reschedule-fee.test.tsx`), confirms receipt of payment, and submits the expected original slot, count and fee. The actual customer move, separately receipted counter sale and unique fee-sale link are committed together; preview never records a sale, stale source or financial quotes refuse, and booking payment/refund totals do not include the separate fee. A test booking cannot create a fee sale. Active games with players must use the existing venue-assisted game flow (no automated fee collection for proposals). Online fee checkout, automatic refund of the separate fee, tax treatment review, and integration/race verification remain pending; a counter sale can be voided through the existing manager process, which requires staff to return the money. Do not enable the fee policy in production before verification and tax review.
- Destination fair-use checks (daily, weekly and upcoming bookings, the household and the booking account's actual member window) are shared by ordinary customer moves, manager-assisted customer moves, game-host previews/proposals and completed game moves. Options refuse the restricted day with the existing translated limit code. The move repeats the check inside its serializable booking transaction, excluding the original booking from the count. Staff-led corrections retain their previous treatment. Customer check-in and financial source state are rechecked under the booking lock. The picker freezes its selected date while awaiting preview or confirmation and prevents overlapping submissions; this is a UI safeguard, not a substitute for server-side idempotency.
- Only times free for the whole length are offered (`rescheduleOptions`), its
  own court first, then another court offering the same activity. The booking's own
  time counts as free, so it can slide by a few minutes. A customer's list opens near
  the time booked: times starting more than two hours before it are folded behind
  *Earlier times (n)*, one tap away, where some later ones are offered (none, and every
  time is shown); staff see every time (`src/components/ChangeTime.tsx`;
  `tests/components/weekly-week.test.tsx`).
- **The price follows the court time, and is shown before the change is
  confirmed.** Every choice of a new time first answers (`money`; a preview
  changes nothing) with what the booking costs now, what it costs at the new
  time, the difference and what becomes of it, and the customer or staff then
  confirm ([ADR 0067](../architecture/decisions/0067-a-paid-booking-moved-cheaper-gives-the-difference-back-and-a-move-never-silently-changes-a-discount.md)).
  - **Unpaid**, it is repriced at the new time's rate, up or down, by the same
    pricing as a new booking, never below what a deposit or friends' shares paid
    on it (the excess of a deposit is owed back, friends' shares refuse the move:
    [a deposit instead of the whole price](payments-and-credit.md#paying-online-to-hold-a-booking)).
    Its concessions and promo code stay as they were given, the same amounts,
    and are not asked about again, but a move never takes the time to nothing
    ([discounts together](pricing.md#discounts-together)). A last-minute price it
    was made with keeps where its terms still hold at the new time and goes with the
    old time otherwise, which the quote says ([last-minute prices](pricing.md#last-minute-prices)).
  - **Paid, moved to a cheaper time:** the difference goes back the way it was
    paid (owed back on the online payment, owed back at the counter, back to
    stored credit, or a credit note on an issued company invoice; nothing for a
    pass), never converted into credit the customer did not choose
    ([a paid booking moved to a cheaper time](payments-and-credit.md#a-paid-booking-moved-to-a-cheaper-time)).
    Staff can instead keep the difference (by default only past the time the
    customer could still have changed it themselves); it is refused, the booking
    staying put, where others' shares are in it.
  - **Paid, moved to a dearer time:** a customer cannot (that would be peak hours
    at an off-peak price); staff who do have chosen not to charge the difference,
    and are told what it was. A booking on an issued company invoice is not moved
    to a dearer time by staff either (`RESCHEDULE_INVOICED_DEARER`).
  The one exception is a coached lesson **staff** move: it keeps the price agreed, paid
  or not, whatever the new time costs, and its customer may cancel with everything
  back for a while ([a lesson moved by the venue](programmes.md#a-lesson-moved-by-the-venue)).
- A lesson moves with its coach, to a time the coach takes lessons and is
  free, or (staff) to another of the venue's coaches while nothing is paid
  ([moving a lesson](programmes.md#moving-a-lesson)).
- Refused for a class place (it moves with its class), a checked-in
  booking, or kit still out; and, for a customer, a
  booking friends have already paid shares of in a split (the venue can move
  it). A booking under an open game with players in it moves only through
  the game, as its host's proposal the players answer or a manager's change
  with a reason ([moving a game](matchmaking.md#moving-a-game-to-another-time));
  a called-off game does not stop its booking moving.
- The booking is re-read and locked as it moves: one moved by somebody else
  in the meantime is refused (`RESCHEDULE_CHANGED`) rather than moved from a
  time it no longer has.
- The customer is told. Changed by the venue, it is urgent news with an
  acknowledge link (`mysenam_booking_rescheduled` on WhatsApp, in the venue's
  *Needs attention* panel until they see it). Changed by the customer, it is an
  email with the new calendar invite. The time it left goes to whoever is
  waiting for it.

## Cancellation and no-shows

Each venue carries a `cancel_cutoff_hours` (default 2, max 72). Customer-facing
cancellation — by code, from an account, or for a whole series — is refused
inside that window with a message naming the cutoff, while staff may cancel
past it (`/api/admin/bookings/cancel`), until the booking has been played, so
the front desk can make exceptions. Staff are shown first what was paid and
how and the venue's terms, and choose how a paid booking is settled: back the
way it was paid, as stored credit, or keeping the venue's late share where
its terms keep one
([cancelling a booking paid at the counter](payments-and-credit.md#cancelling-a-booking-paid-at-the-counter)).

On *My Booking* and the account page, cancelling is asked in a dialog (*Cancel this booking?*, *Keep it*) that says what
happens, worked out by the figures the cancellation itself uses on the terms the booking was sold on (`POST /api/bookings/cancel`
or `POST /api/my/bookings/cancel` with `preview: true`, `previewCustomerCancel` and `previewAccountCancel` in
`src/lib/counter-refunds.ts`; nothing is written; `cancelDialogWords` in `src/lib/cancel-words.ts`): where the money goes by how
it was paid, naming what comes back, which a late cancellation makes less than what was paid (*RM20 goes back to your Arena
credit at once, with a credit note*; *the pass entry it used goes back on your pass*; *you paid at the counter: the venue gives
RM20 back to you there*; back online the way it was paid;
or *nothing has been paid on it*), what the venue keeps of a late one, that its time is released, and, where the booking carries
an [open game](matchmaking.md), that cancelling also calls it off and how many players in it or waiting are told
(`gameCalledOffBy` in `src/lib/games.ts`). A late cancellation that counts as a strike, and a court given back with all of it
kept, keep their own words (`tests/cancel-words.test.ts`, `tests/account-summary.test.ts`,
`tests/components/account-hub.test.tsx`, `tests/components/q8a-customer-flows.test.tsx`). Once cancelled, a paid booking's total no longer reads
*✓ paid*: it reads *paid, refunded*, *paid, refund owed*, *paid, kept by the venue* or *paid, booking cancelled*, as the app
knows it (`src/lib/cancel-words.ts`).

The preview refuses exactly what the cancellation would refuse, by the same check (`customerCancelCheck` in
`src/lib/store.ts`, which `customerCancel` itself asks): already cancelled, hired kit still out, arrived, past the cutoff
on terms that allow no late cancelling (`CANCEL_CUTOFF`, *Bookings can only be cancelled at least 48 hours before they
start. Please call the venue.*), or started (`CANCEL_STARTED`). Refused, *My Booking* says why beside where the cancel button
was, with the venue's number (`VenueContact`), and the account page says it on the booking's card; neither shows a dialog
that promises a refund the cancellation would then refuse (`tests/customer-cancel-counter-owed.test.ts`,
`tests/components/my-booking-actions.test.tsx`). A booking that has started or ended (opened from the history list, say)
offers no *Change date or time*, no taking somebody off and no cancel: one under way says it can no longer be changed or
cancelled here. So does one already checked in (at the desk or by the customer's own tap) before its start, since moving
it and cancelling it are both refused after arrival (`RESCHEDULE_CHECKED_IN`, `CANCEL_AFTER_ARRIVAL`); it says staff decide.

A customer cancelling a booking they paid at the counter gets a credit note, and the money is written down as **owed back at the
counter** (less the venue's late share, on the terms the booking was sold on) until a member of staff hands it over: the credit note is the record
of the cancellation, not the refund, and the customer is told the venue will return it, never that it has been returned
([owed back after a customer cancels](payments-and-credit.md#owed-back-after-a-customer-cancels)).

### The terms a booking was sold on govern it

The cancellation terms the customer was shown when they booked are the terms
that govern that booking ([ADR 0069](../architecture/decisions/0069-the-terms-a-booking-was-sold-on-govern-it-arrival-goes-to-staff-and-edits-meet-bookings-in-one-transaction.md)).
When a booking is made (every path that makes one: the customer online, staff,
the venue's API key, a class enrolment, a lesson, an approval, a waiting-list
place) the terms in force at that moment are written on it, in its own
transaction (`bookings.cancel_terms`, migration 0330):

- **What binds:** the free-cancellation cutoff in hours (the sport's own where
  the venue gave the sport rules), the share the venue keeps of a late
  cancellation (or none: no late cancelling online), and whether the court may
  be given back late. Customer cancelling, a series' weeks, taking a person off
  a booking, the deadline for changing its time, an account's closure, and the
  counter's *keep the late share* option all read these, never the venue's
  settings of the day.
- **What is kept as evidence:** the digest of what was shown (`version`, the one
  the terms endpoint gives a customer, so a dispute can match the two), when it
  was taken, the strike limit and window, how money paid online goes back and how
  long staff take, the hold and deposit terms.
- **A policy edit changes the next booking and nothing already sold.** A
  manager raising the cutoff from 2 hours to 48 does not make existing bookings
  uncancellable; changing *keep 50%* to *keep 100%* does not change what an existing
  customer loses; and, the other way, a venue that begins to allow late
  cancelling does not change a booking sold without it. A booking made while a
  policy is being edited takes the old terms or the new ones, in full, never a
  mix.
- **A weekly series** takes one snapshot for all its weeks: the terms the
  customer was shown when they booked the series.
- **A reschedule keeps the original terms** (customer-protective): moving a
  booking is not a new sale. A class move, a lesson's move and a coach's change
  keep them too.
- **Staff overrides stay explicit.** Staff may still cancel in full past the
  booking's cutoff, which waives the late share: it is their choice of *back*,
  and the activity log says it was past the cutoff the booking was sold on and
  whether the customer had checked in. The counter's preview says whose terms
  it shows (`terms`: `booked`, or `current` for a booking from before they
  were kept) and the digest (`termsVersion`).
- **Where the customer sees them:** `/my-booking` and the account's list show the
  cutoff and late share the booking was sold on.
- **Bookings made before the terms were kept** (migration 0330) have none and
  are read on the venue's current terms when cancelled, as they always were.
  Nothing is backfilled: what such a customer was shown is not recorded, and
  writing today's terms onto it would invent past terms
  ([known limitations](../roadmap/known-limitations.md)). The method of
  refund (card, credit or by hand) and the strike rules stay the venue's
  settings of the day: the amount owed is the same whichever way it goes back.
- The confirmation email and the receipt do not yet repeat the terms.
  (`tests/booking-terms-snapshot.test.ts`)

### Cancelling after the customer has arrived

A customer who has already arrived cannot cancel and be refunded while the court
is being used ([ADR 0069](../architecture/decisions/0069-the-terms-a-booking-was-sold-on-govern-it-arrival-goes-to-staff-and-edits-meet-bookings-in-one-transaction.md),
the owner's principle DEC-45). What decides it is what the customer was given:

| What happened | Customer cancelling online | Why |
| --- | --- | --- |
| Nothing | The booking's own terms | As before |
| The door code was shown on their phone, nothing else | The booking's own terms; **the refund is never taken for having looked** | Looking proves nobody is there. The code for a cancelled booking is no longer given |
| Their own check-in (the QR link), staff have not confirmed it | Refused (`CANCEL_AFTER_ARRIVAL`): ask the venue's staff | A self check-in is not verified attendance, but it is a deliberate arrival; staff decide |
| A desk's check-in, or a self check-in staff confirmed | Refused (`CANCEL_AFTER_ARRIVAL`): ask the venue's staff | Verified attendance |
| The venue cancels (a closure, a rain-out, an outage, staff's cancel) | Unaffected: staff's decision, the customer is refunded as the venue chose | Not the customer's doing |

Nothing is confiscated: a refusal sends the customer to a person, and staff may
cancel and refund on the record (a genuine inability, an emergency, a venue
fault; the log says the customer had checked in). It covers a single booking, a
week of a series (it *stays*, named *you have arrived for it*) and taking a person
off a booking; a check-in and a cancellation at the same moment end as one or the
other, never both. **The physical door is not revoked**: a venue's door code is
one code for everybody and stays known to someone who saw it (see *No turnstile
or per-person door credentials* in [known limitations](../roadmap/known-limitations.md)),
so a staffed pilot relies on the counter, not the code, for a customer who must
not come in. (`tests/cancel-after-access.test.ts`)

**Cancelling a weekly series** from an owned booking on My Booking or from
the existing Account card shows each upcoming week and what cancelling it
would do before anything is done: inside the free window, all of it back;
past it, where the venue allows late cancels, the venue's share kept and the
rest back (or a late cancel counted where nothing was paid); past it where the
venue does not, or with kit still out on hire, the week stays booked, with
what is still owed. The customer picks the weeks, and each goes on its own
terms, all in one transaction. A late week is cancelled only when the
customer accepted the late terms they were shown; if a week's terms changed
since (it crossed the cutoff), nothing is cancelled and they are asked to look
again (`SERIES_CHANGED`); a venue editing its policy after the series was booked
changes no week (each is on the terms the series was sold on, above). Asked without a
choice (an older client), only the weeks free to cancel go, and the weeks left
are returned by name (`tests/series-cancel.test.ts`).

**Staff cancel weeks of a series** from the day list (*Cancel weeks of the
series*; `POST /api/admin/bookings/cancel-series`): every week still to be
played is listed with its own terms as above, what was paid on it and how,
and whether it is a manager's to refund; staff tick the weeks and choose how
what was paid is settled, as for one booking. Each week goes on its own
terms: where it does not offer the outcome chosen (keeping the late share on
a week inside the free window, credit on a week not paid at the counter) it
goes back the way it was paid. Unlike a customer, staff may cancel weeks past
the cutoff. Each week is cancelled and settled once, in its own transaction;
a week that cannot go (kit still out, a counter payment from an earlier day
for the front desk) is named with why and the others still go. The customer
gets one message for the weeks cancelled; the activity log has each week and
the series (`booking.series_cancelled`) (`tests/counter-refunds.test.ts`).

### Moving a weekly series

Staff move the weeks of a series still to be played in one step (*Move the
series* on the day list; `POST /api/admin/bookings/move-series`,
`src/lib/series-moves.ts`): a weekday (each week moves within its own
Monday-to-Sunday week), a start, and a court (or its own court, else another
free one). Each week is first shown as it would go: where to, what it would
cost, and which cannot move and why (taken, the venue closed, outside the
court's rules, a lesson's coach not working). Staff tick the weeks to move.

It is the single staff move week by week (`staffMove`, `rescheduleBooking`),
not a second engine: what is free, linked courts and buffers, the court's
rules for the date each week falls on (dated hours and rates included), a
manager's override, a lesson's coach and an open game's players are decided
as for one booking, and so is the price: a paid week keeps what was paid
(the difference at today's rates shown, not charged), an unpaid one is priced
at its new time. Each week moves in its own transaction; a week taken in the
meantime stays where it is and is named, and the others still move. The
customer gets one message for the weeks moved (the venue's change they
acknowledge, every week in its calendar file), a lesson's coach one email,
and the activity log each week (`booking.rescheduled`) and the series
(`booking.series_moved`) (`tests/series-moves.test.ts`, on PGlite and
Postgres).

### Renewing a weekly booking

A weekly booking stops after its last week; it is never extended or charged
by itself. What happens as it ends was decided on 22 November 2026 (the owner
leaving it to the team; `src/lib/series-renewal.ts`):

- **The warning.** When a customer's weekly series has its last remaining week
  within 7 days by the venue's clock, the customer is emailed once for that
  series, through the outbox as other booking messages and in the language the
  booking was made in (else their account's): *Your weekly booking ends on …*,
  with a link that opens that last week on My Booking with its renewal unfolded
  (kind `customer_notice`, run by the scheduler, keyed by the series so a second
  run writes nothing). It goes to the booking's address, or else the account's;
  an account that said it is under 18 is not written to, and a series made at
  the counter with no address is for staff to raise (below). Not for a
  **cancelled** series: one with no week still booked, or **cut short** (a week
  after its last booked one was cancelled, by the customer or the venue), nor at
  a suspended venue, nor for a renewed one.
- **Renewing** (*Renew it* on My Booking, on any week of the series, and on the
  account page, on the week the series is listed by, its next; the email's link opens it on
  My Booking): books the
  next N weeks, the series' original length to start with (its first to its
  last week as made), at most the venue's weekly limit and 26
  (`MAX_SERIES_WEEKS`), on the same court, weekday, start and length (the same
  activity, players, the people it names and the lesson's coach, or the venue's
  choice of coach where it assigns them), continuing the same weekly pattern
  from the week after its last (or the first such week still to come). It is a
  new weekly booking made through the booking route, `POST /api/bookings` with
  `{renews, phone, weeks}`, which fills the rest in from the series and allows
  nothing else of the request to say where or when: availability under the
  lock, today's prices and rules, the venue's policies (a weekly booking needs
  the customer's own account, so a customer signed out is shown the way to sign
  in) and its payment rules (a pay-to-hold venue holds the weeks and asks for
  payment as for a new weekly booking). Weeks somebody else has taken are
  skipped and named, as *skip unavailable weeks* does for a new weekly booking
  (*Weeks booked: 3 of 8. Already taken, so skipped: 10 Dec, 17 Dec.*). The page
  shows about what the weeks cost at today's prices before renewing
  (`GET /api/bookings/renew`); the renewal is charged what the booking route
  charges then. Where that check cannot be made (too many lookups from the
  address, the server or the network failing) the page says so, *We couldn't
  check whether this weekly booking can be renewed*, with *Check again*,
  rather than showing nothing; a check by the booking's own link counts apart
  from lookups by code and number ([rate limiting](../architecture/security.md#rate-limiting)). The new bookings carry the series they renew
  (`bookings.renews_series`, migration 0366): a renewed series is not warned
  about, listed or offered again, and the renewal is a weekly booking of its
  own, with its own `SR-` code and its own warning as it ends.
- **When it is offered:** from 14 days before the last week (and only once the
  first new week is within the days ahead this customer may book at the venue,
  [house rules](#free-courts-and-house-rules)) until 28 days after it.
  Earlier it answers `RENEW_NOT_YET` with the day it can be; later,
  `RENEW_TOO_LATE`.
- **At the counter**, the day list shows *Weekly bookings ending this week or
  next* (the next 14 days; `GET /api/admin/bookings/series-ending`): each
  customer's name and number, the court and time, the last week, and whether
  they are emailed. *Renew* books the same way at the counter (`POST
  /api/bookings` with the series, the weeks and, where staff take payment then,
  how). Decided 22 November 2026 (the owner leaving it to the team): where the
  series was booked by a customer account, the front desk renews it as **that
  account's own weekly booking** (the new weeks carry the account), with no
  manager's assisted booking; the customer is emailed through the outbox, in
  their language, that the desk renewed it, with the weeks booked and any
  skipped (`tellRenewedAtDesk`). A series with no account behind it (made at the
  counter for a walk-in) keeps the counter's rule for a weekly booking without
  the customer's own account: refused to the front desk (`R9_DESK_SERIES`) and
  booked by a manager as an assisted booking, with a reason, where the venue
  allows it ([manager overrides](#manager-overrides)). Every renewal at the
  counter is in the activity log with who made it (`booking.series_renewed`).
  Paying now is the counter's choice, and taken where the venue's rules ask for
  it.

(`tests/series-renewal.test.ts`, `tests/components/series-renew.test.tsx`;
limits in [known limitations](../roadmap/known-limitations.md#renewing-a-weekly-booking).)

After a slot has passed, staff can flag it a no-show from the Bookings tab. The
flag is reversible, never applies to a cancelled booking, and the day list shows
a ⚠ badge counting that phone number's previous no-shows, in words (*2 no-shows*;
`tests/components/front-desk-day.test.tsx`). Where a booking
names the people taking part, staff can also say who of them came
([check-in](venue-operations.md#check-in-and-live-crowd-levels)); the booking is then a no-show
only when everybody it names was one.

### Late cancellations and strikes

A manager can soften or harden that, venue by venue, under *Cancellations,
refunds and no-shows* on the Venues tab (`lib/cancel-policy.ts`):

- **Cancelling late online.** Off by default: past the cutoff a customer has to
  call. Turned on, a customer can still cancel online until the slot starts, and
  the venue keeps a percentage of what was paid (0–100). The rest goes back the
  way it was paid: to stored credit, to a pass (whole entries, rounded down), or
  as an amount owed back on the online payment. A credit note covers the share
  given back. My Booking and the account page say what the venue keeps before
  the customer confirms, and how much it kept afterwards.
- **Giving the court back.** Where late cancelling is off, the venue may still
  let a customer give the court back online until it starts, nothing refunded
  (*Still let customers give the court back after the cutoff, with no refund*,
  `venues.late_give_back`, migration 0246; off by default, so past the cutoff
  a customer calls, as before). It goes through the same cancellation as any
  late one, the venue keeping all of it: recorded as a late cancellation
  keeping 100%, no credit note, the slot offered again and the waiting list
  told; one never paid for is a strike where the venue counts them. My
  Booking and the account page offer *Give the court back (no refund)* past
  the cutoff and say so before the customer confirms, and afterwards that the
  venue kept what was paid and nothing is refunded (never that a rest goes
  back; `tests/components/q8a-customer-flows.test.tsx`); the booking terms say
  it before booking. Where the venue (or the sport) keeps a share on a late
  cancellation, that share is what applies. The same terms go for a week of a
  series and for one person taken off a booking. Changing it is logged as any
  change to the policy.
- **Strikes.** A no-show, or a late cancellation of a booking nobody had paid
  for, is a strike against the phone number at that venue. A paid late
  cancellation is not: its fee was its cost. After the venue's limit (1–20) in
  its window (7–365 days, default 90), the number has to pay online to book.
  Its bookings are held unpaid as with *Paying online to hold a booking*, even
  where the venue does not ask that of everyone. Where the venue takes nothing
  online, it is told to book at the counter instead. At the counter it is
  paid as it is booked, or a manager overrides it where the venue allows; the
  venue's API key is refused
  ([the same policies on every path](#the-same-policies-on-every-path)).
  When staff mark a booking a no-show where the venue counts strikes, its customer is
  emailed once: which strike it is, what happens at the limit and the venue's number to
  ask if it is a mistake (an account's own address, or a guest's on the booking; not to an account that said it is
  under 18; [messaging](../integrations/messaging.md#no-show-marks-and-what-ends-soon)). Staff see numbers with a strike
  lately and every number at the limit under *Needs attention*
  ([people needing attention](venue-operations.md#people-needing-attention)).
  **Strikes follow the phone number** at the venue, whoever booked: a number
  recycled to somebody else brings the earlier owner's strikes, and a guest can type
  a number. That is the behaviour today (the owner's decision DEC-39 on it is open; a manager can forgive a
  number's strikes), tested in `tests/standing-notices.test.ts`.


### Taking one person off a booking

A guardian can withdraw one child without cancelling the others; a customer
can stop taking part themself while the people they booked for still go; a
group can give up a place nobody is named on
([ADR 0025](../architecture/decisions/0025-benefits-and-privileges-by-scope.md);
`lib/place-withdrawals.ts`). *Take somebody off* on `/my-booking` and on each
booking on the account page lists who is on it, what taking each off would
do to the money, or why it cannot be done; staff do it from the day's
bookings (✕ beside a name, *−1 place*), with a reason if they give one.

- **Where the activity allows it.** A booking rule, *One person taken off a
  booking* (`separatePlaces`, inherited like the others), is yes unless the
  venue sells the places together; then nobody can be taken off on their own
  (`ENT_WITHDRAW_SOLD_WHOLE`).
- **What it does depends on what was booked.**
  - A place on a shared session (a pool, a gym floor, kayaks): the place is
    released (the booking holds one fewer) and offered to whoever has waited
    longest for it.
  - A place priced by the place (each place on a facility not priced flat,
    each player on a court priced per player): that place's share of the
    court time as charged comes off ([pricing](pricing.md#what-a-benefit-applies-to)).
    Not yet paid, it comes off what is owed. Paid, it goes back the way it was
    paid on the venue's cancellation terms (a late withdrawal keeps the
    venue's share, as a late cancellation does), with a credit note of its own
    ([refunds for one person's place](payments-and-credit.md#refunds-for-one-persons-place)).
    The person's own concession or member's price goes with their place, and
    so does exactly their recorded share of a promo code
    ([discounts together](pricing.md#discounts-together)); a pass spent for
    their place gives back its entries, and benefits for the whole booking
    stay with it.
  - A court or room hired whole: the person is no longer named on it. The
    court stays booked and paid as it was, and nothing is refunded: there is
    nothing priced per person.
  - Places nobody is named on (a group of four becoming three): as a place
    above, one at a time.
- **Whoever paid what.** The place's price comes off the booker's own part
  first, then a deposit's:
  - *Held by a deposit paid online*: it comes off what the booking costs,
    off the balance still owed first; only what was paid beyond the new
    total goes back, to the deposit's payment, on the venue's cancellation
    terms, with a credit note on the deposit's receipt. A booking paid in
    full after its deposit settles the place from the part paid last (the
    rest, the way it was paid) and then from the deposit. A later
    cancellation gives back only the deposit left
    ([refunds for one person's place](payments-and-credit.md#refunds-for-one-persons-place)).
  - *Charged to a company or school account*: before the month's invoice is
    issued, the place's price comes off the booking's charge; after, the
    invoice stays as issued and the place's price (on the venue's
    cancellation terms) is a credit note on the account, taken off its next
    invoice ([company and school accounts](payments-and-credit.md#company-and-school-accounts)).
  - *Split with friends* ([splitting the cost](payments-and-credit.md#splitting-the-cost-with-friends)):
    while no friend has paid a share, the place comes off and each share is
    worked out again on the new price, as changing the number of ways is.
- **Refused, with the reason, and why.** These are deliberate, and the same
  for the customer and the counter:
  - the last person on a booking: that is cancelling it;
  - a lesson: booked as one product with the coach's fee, not by the head;
  - a class place: each is already its own enrolment, so cancelling it is
    the withdrawal;
  - an open game: its players leave the game, whose shares are the game's;
  - a booking other players paid shares of (a split share paid, or a game's):
    each share was worked out from the whole price and paid to the venue by
    somebody who holds no place of their own, so no one person's part can
    be told apart (`ENT_WITHDRAW_SHARED`); the booking can be cancelled, or
    the venue settles it by hand;
  - part of it paid online that is no deposit of the booker's (a share handed
    back, a disputed payment), for the same reason (`ENT_WITHDRAW_DEPOSIT`);
  - a payment page open, the booking's or a friend's share: the amount on
    it was fixed from the price when it was opened;
  - kit still out: as for cancelling, the hire is settled first;
  - somebody already marked at the door: their place was used and stays on
    the record;
  - past the venue's cutoff, as for cancelling;
  - a court or room hired whole is never refused, but nothing comes off: it
    was sold whole, not by the person.
- **Staff at the counter** may take somebody off until the booking has
  been played, in full, as a staff cancellation is; it is in the activity log
  (*Took one person off a booking*) with the reason.
- **The venue's API key** does what its counter does, through the same
  code (`GET`/`POST /api/v1/bookings/<code>/withdraw`;
  [external API](../integrations/external-api.md)): the counter's terms, the
  same refusals and the same money, the customer told, recorded and logged
  as the key (`API key <id>`), for its own venue's bookings only. A request
  may carry an `Idempotency-Key`, so one sent again takes nobody else off.
- **On record and told.** `place_withdrawals` keeps who it was, what their
  place cost, what went back and how, what was kept, the pass entries
  returned, who did it and why; the participant's history says so; the
  person's row leaves the booking, so the door, the roster and every check
  no longer count them. The customer is told by email, naming who is off and
  what happened to the money. Two withdrawals at once, or one racing the
  booking's cancellation, the last place or the account's invoice being
  issued, are settled under the booking's lock: the money goes back once,
  the place comes off the charge before the invoice or is a credit note
  after (never both), and never more places are held than there are.

Tests: `tests/place-withdrawals.test.ts` (each case, the money each way it
is paid, refusals, and races on Postgres),
`tests/place-withdrawals-money.test.ts` (a deposit under- and over-paid,
late, and paid in full after it; an account before and after its invoice; a
split; races with a second withdrawal, the cancellation and the invoice, on
Postgres), `tests/components/withdraw-people.test.tsx` (the customer's
screen) and `tests/api-withdrawals.test.ts` (the venue's API key: the
counter's options and money, refusals, another venue's key, the same
request sent again, at once on Postgres).

### Telling customers before they book

Every booking form, and the lesson form, has a **Before you book** box
(`lib/booking-terms.ts`, `components/BookingTermsNotice.tsx`). It says when
cancelling is free, what a late cancellation costs or that it means calling
the venue, and that a no-show counts against the number. Where the venue
counts strikes, it says what happens after the limit (pay online, or book at
the counter). Where bookings are held until paid, it says how many minutes
there are to pay.

- **Don't show again for this venue** puts it away, for the account where
  someone is signed in (`terms_dismissals`) and in the browser for a guest. It
  is filed under a digest of the rules, so when the venue changes them it
  shows again. *Booking rules at this venue* reopens it.
- **A signed-in customer's own strikes are always shown**, whether the box is
  put away or not: *You have 2 of 3 so far here*, or in red once they have
  reached the limit. A guest's are not, since a typed phone number is not
  proof of whose it is.
- **Staff see each number's strikes** on the day's bookings (*2/3 strikes*, red
  once at the limit). Clicking it **forgives** them: only no-shows and late
  cancellations on bookings after today count again (`strike_forgiveness`,
  managers only, in the activity log).
- Cancelling an unpaid booking late, where strikes are counted, asks first:
  *this counts as a late cancellation against your number*. Staff marking a
  no-show are reminded it counts against the customer too.
- The gift voucher form says it is good for 12 months, cannot be exchanged for
  cash, and is refunded only if the venue cancels it. The lesson form says the
  venue's cancellation rules cover the whole lesson, the coach's fee included.

### The booking form and its dialogs

Tapping a time that cannot be chosen says why, in the page rather than in a
tooltip a phone never shows: *Booked*, *Closed: Public holiday* (or *Closed
that day*), *Past: this time has gone*, *Outside opening hours*, reserved for a
class, outside a launch window, and the rest, on a line along the bottom of a
phone's screen (above the grid's legend on a wider one) with *OK*, until it is
dismissed or a free time is chosen. The cell stays a disabled button with the
same name for a screen reader and the keyboard; the tap reaches the cell around
it (`tests/components/booking-grid-access.test.tsx`).

Tapping a free time on a venue's grid opens the booking form
(`components/BookingBoard.tsx`). On a phone it is a sheet along the bottom of
the screen, never more than 60% of its height, scrolling inside, with room
left below the grid so every court and time can be scrolled clear of it and
picked instead, and a × that lets the time go; on a wider screen it sits under
the grid. It ends with the **Book** button, its label carrying the price it
will be, after everything still to choose: who takes part, the extras, the
waiver, credit, a promo code or pass, the venue's news and the *Before you
book* box. A refused booking is said inside the form, beside the button, read
out and given the focus, with the venue's number to call
([the venue's number](venue-operations.md#the-venues-number)); it is not
also put above the grid, behind the sheet. An answer that is not the app's (a
deploy's restart, an overloaded proxy) is said as such in the customer's
language and never as a parser error
([HTTP routes](../architecture/http-api.md#how-every-route-behaves)).

**Who it books as.** The form starts with what is known: a signed-in
customer's name, phone and email from their account, or else, for a guest,
this device's last guest booking (with *Not … ? Clear* to forget it). At the
counter the device is the venue's: the form offers no customer's details from
it and keeps none, forgets any an earlier booking left there, and asks the
browser not to fill in the staff member's own (`tests/components/booking-as.test.tsx`).
The phone field brings up a phone's number pad, and the name, phone and email
fields take the phone's own autofill for the customer. Signed
in with an account that gives a name and a phone, the three fields fold into
one line, *Booking as **Aisyah Rahman** · 0123456789 · aisyah@example.my*,
with *Change* (named *Change details* for a screen reader), which opens the
ordinary fields, filled in, with the focus on the name, to book under other
details (`components/BookingAs.tsx`). It is presentation only: the same name,
phone and email are sent either way, and the line shows what will be sent.
Signed out (a remembered guest too), an account without a name or a phone,
while the account is still being asked, and staff booking at the counter
(who type the customer's own) see the fields as before. The same line is on
the grid's waiting-list dialog, a lesson's form
([coaching](programmes.md#one-to-one-coaching)) and a class's enrolment
dialog; where a dialog had put the focus in the name field before the
account answered, it moves to *Change*
(`tests/components/booking-as.test.tsx`). The other forms that start with
what is known (a gift voucher, a private hire enquiry, a friend's share)
keep their fields.

A court booked signed in leads to its game: the confirmation, and My Booking
for one of the account's own courts still to come, offer *Find players or
invite your group* ([roll call](matchmaking.md#roll-call-for-a-groups-games)).

The booking's confirmation, the waiting list on the grid and enrolling in a
class are dialogs a keyboard and a screen reader know as such, through one
component (`components/Dialog.tsx`): named by their heading, the
confirmation described by its booking code, the focus moved into them when
they open (onto the first field of a form), kept inside by Tab and
Shift+Tab, closed by Escape, and given back to what opened them where that is
still on the page (`tests/components/booking-dialogs.test.tsx`, with the
phone layout checked in Chromium at 390 × 844 in English and Malay). Escape
also closes the booking form, giving the focus back to the time it was opened
from; when the confirmation closes, the focus goes to the time just booked,
or, where that time is no longer offered, to the page's heading
(`tests/components/booking-sheet-safety.test.tsx`).

**What the confirmation says about paying.** Under *Total*, a *Payment* line
says how it was paid: *Paid from your credit at Arena KL: RM35 left*, *Paid
with your pass Ten games: 4 entries left* (or the time left on a pass of
hours), *Paid online*, *Paid at the counter*; or, with something still owed,
*To pay at the counter* (*online below, or at the counter* where the venue
takes payment online), or *RM20 paid, RM40 still to pay* for a weekly booking
paid in part. A free booking, one held until it is paid, and one billed to an
organisation's account have no such line; *pay at the counter* is never shown
when nothing is owed. It is read from the booking itself and from what
`POST /api/bookings` answers (`paidWith`), and changes no payment.

**A weekly booking's total.** With *Repeat* the form shows what the weeks come
to (*4 weeks: about RM60 in all*), and *Total, 4 weeks* at its foot. Each week
is priced on its own date as the booking will charge it: the form asks the
server's quote for every week (`GET /api/quote?…&weeks=4`, the booking's own
pricing on each date), so a price changed from a later date, or a week priced
differently, is in the total; a later week whose rules do not take it is left
out, as it is not booked. It stays *about*: a week taken meanwhile is skipped,
and a code's use limits are checked when booked. With *Pay from my credit
balance* ticked, it says how much of that credit covers, week by week in order:
every week, *Your credit (RM50) pays for 2 of the 4 weeks, a whole week at a
time; about RM50 is still to pay for the rest*, or none of them. Credit pays
whole weeks in order, a week it cannot pay left and the next tried, as it
always has ([stored credit](payments-and-credit.md#stored-credit)); the form only
says so beforehand (`tests/components/booking-sheet-safety.test.tsx`,
`tests/series-quote.test.ts`).

**When the site cannot be reached.** If *Book* gets no answer (no connection,
or an answer that is not the app's), the form stays open with everything typed
and says, read out and given the focus: *Your booking is not confirmed yet:
the site could not be reached. What you typed is kept. Try again sends the same
booking: it is never made twice. Not sure whether it went through? Check My
Booking before trying again*, with a link to My Booking and **Try again**,
which sends the same booking under the same key
([a booking sent twice](#a-booking-sent-twice)). The grid that could not load
its times says so in a sentence, never *Nothing to book* and never the
browser's own *Failed to fetch*; the lesson form does the same.

### A booking sent twice

**Expired attempt keys (B154).** The form makes a versioned random key that carries the time it was made
(`v1-<ms>-<uuid>`, `src/lib/attempt-key.ts`). A versioned key the server has no record of cannot start a
booking when it is more than seven days old, or more than a day ahead of the server's clock
(`MAX_CLOCK_AHEAD_MS`: a phone whose clock runs hours fast still books). An answered or unresolved attempt
keeps its replay and recovery rules. When the retention run deletes an answered, settled or reconciled
attempt, it keeps only a SHA-256 digest of the key and when that marker ends, never the answer, caller,
fingerprint, dates, payments or booking links: two days for a versioned key (`ATTEMPT_MARKER_DAYS`, longer
than a key made by a fast clock can still be accepted), and 400 days for an older opaque key, or until a later
recorded booking-plan horizon (`src/lib/privacy.ts`). A retry of a retired key is answered
`ATTEMPT_KEY_EXPIRED`, which asks the customer to check My Booking before choosing a new time. An opaque key
pruned before migration 0410, or retried after its marker ends, cannot be told from a new one; requests
without a key are unchanged (`tests/booking-attempt-recovery.test.ts`).


Every choice made on the grid or a lesson form carries a key of its own
(`attemptKey`, a random identifier made in the browser, `lib/attempt-key.ts`),
made afresh when the court, time, length or day changes and kept across every
*Try again* of that choice. `POST /api/bookings` records the key and links to
it every booking made under it (`booking_attempts` and
`booking_attempt_bookings`, migrations 0391, 0393, 0394 and 0397,
`lib/booking-attempts.ts`, `lib/attempt-fence.ts`,
[ADR 0103](../architecture/decisions/0103-booking-attempts-linked-to-their-bookings.md)):

- The first request with a key claims it; of two sent at once, by one server
  or several, the database lets one claim it and the other waits for it. The
  claim carries a random token and a digest of the request's material choices.
- Before booking, the request writes what it means to book (one date for each
  booking: each week of a weekly booking, the date once for each court of
  several booked as one) and what it will do once they are made: how they are
  paid (credit, passes named by id, a company account), the booker's own
  agreement to the waiver, the language, and which steps are a person's
  (people named, a renewal, a member's guest at the counter, a manager's
  override, a ladder challenge, payment taken at the counter); no name,
  number, email or pass code. Each booking is then linked to the key in the
  transaction that makes it, and only while the key is still that request's:
  the booking and its link commit together or not at all. A weekly booking
  and several courts booked as one are each made in one transaction, so a
  request that stops while booking leaves all of it or none of it; weeks
  skipped because they were taken are not made, as the customer asked.
- Once the bookings' terms are settled (the coach, extras, discounts, the
  price the customer accepted, an account charged) the request marks them so;
  once every step after booking is done (credit or a pass, the hold) it marks
  itself finished, then keeps its answer.

The same key sent again by the same caller (the signed-in account, the member
of staff, or for a guest the phone number given) books nothing more and is
answered by what became of the first request:

| What became of it | Answer |
|---|---|
| **Completed**: answered, or finished with its answer lost | `201` with the bookings it made (every week and court), as they stand now, the first answer's code and payment, and `replayed: true`; where the answer was never kept, the answer is made again from the linked bookings (`rebuilt: true`), a week not made named in `skipped` |
| **Processing**: the first request showed it was at work in the last 20 seconds, or, once it has booked, the last two minutes; or the app is finishing it and could not this time | It waits for it, up to 20 seconds, then *This booking is still being made* (`ATTEMPT_BUSY`), nothing booked; where bookings already stand, they come with it, said as [below](#what-the-customer-is-told-of-a-stopped-request) |
| **Failed**: nothing stands under the key and its request has been quiet 20 seconds | The retry takes the key over and books; the first request, should it still be at work, books nothing more (it is answered `ATTEMPT_BUSY`) |
| **Stopped, finished by the app**: the request stopped (quiet two minutes, never finished) after booking, and the app could finish it ([below](#a-request-that-stopped-after-booking)) | As **completed**: `201` with the bookings as they stand now, `replayed: true`, `rebuilt: true`, `recovered: true`, a week not made named in `skipped` |
| **Partial**: the request stopped having made fewer bookings than it meant to, and was left to a person | `409` `ATTEMPT_PARTIAL`: how many of how many were made, their codes, the dates not booked, and that nothing more is booked from it; the bookings and the first one's link come with it. Never answered as done |
| **Unresolved**: the request stopped having made every booking, before its steps after booking were known to be done, and was left to a person | `409` `ATTEMPT_UNRESOLVED`: the bookings stand (their codes), the rest (payment, a pass, extras, a coach) could not be confirmed, do not book again; the bookings and the link come with it |

#### What the customer is told of a stopped request

A `409` for a request that made bookings and is partial, unresolved or still
being finished carries `stopped` (`describeStopped` in `lib/booking-attempts.ts`),
and the booking form and the lesson form show it in place of an error line, as
an alert that takes the focus (`components/StoppedBooking.tsx`, in English,
Malay, Chinese and Tamil):

- which bookings are the customer's, each by its date, time and court (a lane
  given on arrival is not named), with its code below, not codes alone;
- whether each stands (*Booked*, *Held for payment online until <time>*, or
  *Cancelled*) and is paid, and how: paid, from credit, with a pass, online, on
  a company account, nothing to pay, not paid (and, where the request asked to
  pay from credit or a pass, that the credit or pass was not used for it), or
  *Online payment not confirmed yet. Do not pay again*;
- the dates not booked, and that booking them is a new booking;
- what happens next: where it was left to a person, that the venue has been
  told and the customer need do nothing now; where it is still being finished,
  that nothing is needed and to look at My Booking again in a few minutes
  (never that the venue was told); where a booking is held for payment online,
  to pay it on My Booking by the time shown;
- *Do not book these again: they are already yours*, and *Open My Booking*
  with the first booking's link.

The answer is the caller's own attempt's only (another caller's key is refused
first) and names no other booking.

#### A request that stopped after booking

**The venue's review worklist (B150).** A manager sees the venue's flagged stopped requests under *Needs
attention*, 20 at a time, oldest first, from the branches where they are a manager (a branch where they are
desk staff adds none). Each shows its linked booking codes, dates, recorded payment states and why it was left
to a person, never the booker's contact or the request's key. The manager checks the records through the
ordinary booking, payment and refund screens and then marks that one request reviewed. Marking it closes the
review and records who did it (`booking.attempt_reconciled`); it changes no booking and moves no money. The
server checks again, in one transaction, that they manage the venue, that what they were shown has not changed
since (`revision`), and that the request is still unresolved, so two clicks mark it once
(`reconcileVenueAttempt`, `src/lib/booking-attempts.ts`; `tests/booking-attempt-recovery.test.ts`). A request
with no linked bookings, or with bookings at more than one venue, stays with the platform owner's alert.


A request that made its bookings and then stopped (the process killed, the
database gone mid-request) is found two minutes after it was last heard from,
by the scheduler each minute or at once by a retry of it (`recoverStoppedAttempt`,
B150). The app takes the attempt over (a new token, so of two servers, or a
server and the customer's retry, one does it and the other waits for it, and
the request itself, should it wake, books nothing more under the key), then
decides, step by step:

| Step after booking | Rule | Why |
|---|---|---|
| The coach, extras, discounts, the price check, a company account | **Left to a person** when the request stopped before marking the bookings' terms settled | Each either puts something on the booking or, refused, undoes the bookings; done again later it could undo a booking the customer has been told stands, or charge a price they did not accept |
| Paying from credit | **Completed**: each booking still standing and unpaid is paid from the account's credit, as asked; credit that does not cover it leaves it unpaid, as the request itself would have | One credit line per booking, written under the booking's lock only while it is unpaid: a booking paid already is never paid again |
| Paying with passes | **Completed** with the passes named (by id), the same rule; a pass gone since: nothing paid | Pass entries are written once per place under the booking's lock, and the database refuses a second |
| A company account | Nothing to do: charged before the terms were settled, never held | |
| Paying at the counter, people named, a renewal, a member's guest, a manager's override, a ladder challenge | **Left to a person** | Money in a person's hand, or a record that is a person's to make |
| An online payment started for a booking still unpaid | **Left to a person** | What the payment provider holds is not known here |
| The venue's hold, where it asks payment online to hold a booking | **Completed** from when each booking was made (`holdAsMade`), on what is still unpaid; one whose time has passed is **let go** as any unpaid hold is | The hold the booking would have had; a hold that is there is never moved |
| A number past its no-shows, or a guest in a surge, at a venue that does not hold | **Left to a person** where that would now ask payment online to hold it | It cannot be told again whether it did then |
| The booker's agreement to the waiver | **Completed** (once per number and waiver) | They ticked it to book |
| The language | **Completed** | |
| News consent | **Not recorded** | Consent is not assumed; it is asked again next time |
| From before these steps were recorded | **Left to a person** | |

**Never both.** Each step the request takes after booking (the coach,
extras, discounts, the account, each payment, the renewal, the waiver,
people named, the hold, a ladder challenge, the language, news consent) runs
in one transaction that first marks the attempt touched, by the clock, under
the request's own token, and again when the step is done (`attemptStep` in
`lib/attempt-fence.ts`). The app's takeover needs the attempt quiet two
minutes under that same token, so it waits for a step under way and then finds
it touched just now; and once the app has taken it over, the request's next
step finds the token changed and does nothing (`AttemptSuperseded`): the
request is answered `ATTEMPT_BUSY` and neither pays, holds, marks itself
finished, keeps an answer nor messages the customer over the app's. Each
booking made, the terms settled and the finish mark the attempt touched too, by
the clock rather than the transaction's start, so a long weekly booking shows
when it last made a week. Two minutes is kept as the threshold: it is only ever
measured between two steps of a request still at work (a slow payment start or
a long series makes each step slower, not the gap after it), and a request
quiet that long between two steps has stopped for every purpose the customer
can see; one that wakes after it is refused, not run twice.

Where the app's own run fails part-way and it is not yet left to a person, the
retry is answered as still being finished, with the bookings that stand, and
the app tries again ([above](#what-the-customer-is-told-of-a-stopped-request)).

What is completed is done in one transaction, with the attempt marked
finished and answered (`recovered: true`) and reconciled at its end: a run
that stops part-way is undone whole and tried again once it has been quiet
two minutes more, at most three times, then left to a person. Every step
checks what is already done, so the app finishing it twice, on two servers at
once, while the customer sends it again, or while the request itself wakes,
writes each payment, pass entry and hold once. The confirmation the booking
owes its customer is sent by the outbox's sweep as for any booking, once paid
where it is held ([a message a stopped request never wrote](../integrations/messaging.md#when-a-provider-is-down-and-what-keeps-a-message-from-being-lost)).

One left to a person is flagged with why and told to the platform owners
(*Booking requests stopped part-way*, on the owners' dashboard, by email and
the alert webhook, [monitoring](../operations/monitoring.md#being-told-when-something-breaks)),
naming the venue, each booking's code, how many are paid, and why it was left
to them, and to the managers of the venue whose bookings they are, each by
email in their staff language, with that venue's codes only (not its front desk, nor any other venue's
staff, and no customer's name or number in either). One the app finishes
raises no alert and sends nobody anything. Every one not yet
reconciled is listed, and the alert is raised again each day while any is;
the owner's *Dealt with* marks every one it named reconciled. Nothing is
booked, charged or spent again under its key; the bookings that stand are the
customer's, as made, for the venue to settle (payment, extras, a coach) with
the customer ([incident response](../operations/incident-response.md#a-booking-request-stopped-part-way)).
- The same key with other material choices (the day, time, court, weeks,
  people, extras, a code or concession, how it is paid) is refused
  (`ATTEMPT_KEY_REUSED`: *already sent with other choices; check My
  Booking*), never answered with the first request's bookings nor booked
  again; the form keeps the key, so another booking is a new choice of time.
  The booker's name and email, news consent, the waiver tick, the total shown
  and how the phone number is written are not material. A key whose request
  failed with nothing standing may be taken over with other choices, as a
  refused one may be used again.
- A key already used by somebody else is refused (`ATTEMPT_KEY_TAKEN`) and
  the form makes a new one.
- A refused booking (the time taken, a rule) gives its key back, so the same
  choice can be tried again once it is put right. A key with a booking linked
  to it is never given back, whatever went wrong after the booking.
- Where the answer cannot be stored after booking, the bookings' ids are
  stored alone; where not even they can be, the linked bookings are the
  answer (completed where the request marked itself finished, unresolved where
  it could not).

A request with no key books as before. The record holds a digest of who sent
it, a digest of what it asked for, the dates it meant to book, what it was to
do after booking, the bookings' ids and links, and the answer without the
bookings or their signed link (no name, number or email). Answered and
finished attempts are answered again for seven days from then, and deleted by
the daily retention run after that (B124, decided 11 December 2026); the same
request sent later is a new request, checked as any is: for a chosen court
the court is taken by its own first booking, but one for any court, or for
places on a shared session, can book again (B154). Those with nothing standing under them are
deleted after two days. One stopped part-way is never deleted before it is
reconciled (finished by the app, or marked dealt with by the owner), and then
kept seven days more and at least until the day after the last date it was
for, so its key never books again while that booking could still be made
([retention](../architecture/privacy.md#retention)). Tests:
`tests/booking-attempts.test.ts`, `tests/booking-attempt-recovery.test.ts`
(including a request paused between two steps for less and for more than two
minutes, and who is told),
`tests/components/booking-sheet-safety.test.tsx` (including the stopped
request's message).

### The grid without sight or a mouse

Each free cell of the grid is named by its row, its time and what it shows
(*Badminton Court 1, 8:00 AM: 15*; *Any court* for that row, or *Any lane*,
*Any table*: the word is the courts' own, [below](#on-the-venue-page)), in the
page's language, so a screen reader says which court and when, and speech
control can say what is written on it (WCAG 2.5.3); the time and price with
its currency are its description. A taken cell is named by what it shows,
*—*, or where the waiting list is offered by what it does: *Badminton Court 1,
10:00 AM: + taken, join the waiting list* (B99). A cell chosen from the
keyboard (Enter or Space) opens the form with the focus on it, so the next
Tab is the form's ×, then its fields and *Book*; a tap or a click leaves the
focus where it was. Every field shows a ring in the focus colour when it has
the keyboard's focus. On a phone the cells, the activity tabs, *Book* and the
form's × are 44 pixels tall; on a wider screen as before. Each day on the
date strip is named by what it shows (*Thu 26*), its full date its
description. (`tests/components/booking-grid-access.test.tsx`,
`tests/components/date-strip.test.tsx`; measured in a browser by
`scripts/mobile-audit.mjs`, [mobile audit](../audits/mobile-speed-and-accessibility-2026-11-25.md).)

The form asks the server who is signed in when it opens; for somebody signed
in it then asks their credit and passes together, and for a guest neither.

## Who a venue is for: public, members only, private

Each venue chooses under *Venues & staff → Who it is for* (`src/lib/access.ts`):

| Mode | Found in search and lists | Who can book | For example |
| ---- | ------------------------- | ------------ | ----------- |
| **Public** (default) | Yes | Anybody | A commercial badminton centre or futsal hall |
| **Members only** | Yes, unless the venue turns that off | Signed-in customers with an active membership here, or on the venue's list | A private club taking new members |
| **Private** | Never | Signed-in customers on the venue's list, and its staff | A condominium's courts, pool or gym |

- **The list** is phone numbers, with a name, a unit or membership number,
  and whether each is a resident, a member or a guest. Staff add people one at
  a time or paste a spreadsheet (`phone, name, unit` a line); a number already
  on the list is updated, not doubled. **Guests** need an end date and drop
  off after it (the daily housekeeping removes them). Up to 5,000 people.
- **Online, an entry counts only for an account linked to it, or one that
  has proved its number** ([a phone number is not identity](../architecture/privacy.md#a-phone-number-is-not-identity);
  `ENTRY_COUNTS_FOR` in `src/lib/access.ts`, the same rule as a membership's).
  A number merely typed on an account lets nobody in, whether or not this site
  checks numbers. Staff link an entry to an account in the editor — when
  adding the person, or with *Link account* on their row — by the account's
  email or the number on it (a number two accounts carry is refused: use the
  email); *Unlink* takes it away. Where this site checks numbers (*Checking a
  customer's phone number*), an account that has proved the number needs no
  link. **On a site without phone checks, staff must link each resident's
  account before relying on online access**: until then a resident is booked
  at the counter. The editor says so, and recommends phone checks
  ([recommended, not required](venue-operations.md#phone-checks-recommended-not-required)). The editor marks each entry linked (with the account's name
  and email), *number checked by their account*, or *not linked: counter
  only*, and counts those last. Every path asks the same rule: the venue page
  and its availability, booking, a class, a waiting list, an open game, a
  tournament or league there, and *Your private venues*. At the counter and
  through the venue's API key the person booked is asked instead: the number,
  on staff's word, on the list (or each person named where only they take
  places); staff are never asked to sign in as anyone. Erasing an account unlinks its entries;
  they stay on the list (`tests/access-accounts.test.ts`).
- **Members only**: the venue page says *Members only* with the venue's own
  note (how to join, who to ask), and search results carry the badge. Booking,
  enrolling in a class, joining its waitlist, an open game, a tournament or a
  league all need an account that is eligible. At the counter and through the
  venue's API key, the person booked must be eligible instead, never whoever
  is signed in: the number, on staff's word, holds a membership here or is on
  the list on every date booked, or, where only people named take places,
  each of them has their own (`R9_DESK_NOT_MEMBER` at the counter,
  `R9_NOT_MEMBER` through the API, `ENT_MEMBERS_PLACE` naming who). No
  override goes past it: sell the membership, or add them to the list. A
  place on a members' session needs the person's own membership on its date
  there too (below). Each rule is the scope it is about
  ([ADR 0025](../architecture/decisions/0025-benefits-and-privileges-by-scope.md)):
  - *Reserving a court or room whole* is the account's privilege: a member
    books one for their children, who need no membership of their own to
    play on it.
  - *A place on a shared session* (a pool's places, a gym floor, a class) is
    each person's own to hold, **on the session's date**, not today: the
    customer's own place needs their own membership (or a place on the
    venue's list) valid then, besides the account being eligible to book;
    each participant needs their own membership, or a family membership
    naming them, on every date booked (`ENT_MEMBERS_PLACE` names who lacks
    one; `MV6_ENDS_BEFORE` and `MV6_OWN_ENDS_BEFORE` say whose ends before the
    session, and when, with where to renew;
    [membership validity](pricing.md#membership-validity)). A parent's
    membership does not cover a child it does not name, and a parent who is
    not a member may book their member child's place. This one check is made
    on every path: online, the counter (by the number given), the venue's API
    key, a group of courts, a waiting list (joining it, the offer and its
    claim), a class, and moving the booking to another date; the booking form
    says it before booking. No override goes past it, a manager's going past
    the court's rules included (ADR 0026; `lib/entitlements.ts`,
    `membersOnlyRefusal`). It is asked again at check-in and before a door
    code ([before taking part](pricing.md#before-taking-part)), and a
    membership that stops early flags the bookings it no longer covers for
    staff ([when a membership stops](pricing.md#when-a-membership-stops)).
  - *A tournament entry or a league place* for a participant is theirs in the
    same way: their own membership or a family one naming them, whoever
    enters them, online or at the counter
    ([who enters and how](tournaments.md#who-enters-and-how)).
- **Private**: in no search, list, map, classes, games, tournaments or leagues
  page — not even on its own storefront's lists. Its page, availability and
  QR poster answer only its staff and the people on its list; somebody not
  signed in is asked to sign in, without being told whose venue it is, and
  anybody else gets *not found*. Residents find it under *Your private venues*
  on their account page, or from the QR poster on the noticeboard. This separate
  access list uses compact venue links; it is independent of favourites and
  reports a failed read with retry rather than silently hiding it.
- One rule decides what lists show (`LISTED_PUBLICLY` / `listRule` in
  `src/lib/listing.ts`) and one decides who may book (`accessRefusal`), so a
  new page or endpoint has one place to ask.

### Residents inviting their own guests

A members-only or private venue can let the **residents and members on its
list** add their own guests from their account page (*Your guests*), rather
than asking the management office each time. The venue sets two numbers in
the same editor: **guests each at a time** (0 to 10; 0, the default, turns it
off) and **for up to how many days** (1 to 14). Changing them is a manager's job
(`src/lib/guest-invites.ts`).

- A guest goes on the list as a *guest* with an end date (today plus the days
  chosen), and drops off after it like any other guest. The resident can take
  them off early.
- **A guest takes the host's unit.** Their bookings count towards that
  household's house rules, so inviting a friend does not double a unit's
  allowance. This applies even where the host has no unit label, because
  the household also follows who invited whom.
- **Removing a resident removes their guests.** Staff see *Guest of Hafiz* on
  the list. A number staff add themselves becomes staff's entry, not the
  resident's guest.
- A number already on the list stays as it is: a resident, a member, or
  another resident's guest whose visit is still running cannot be taken over.
  Re-inviting one's own guest extends the visit and uses no extra place. A
  guest whose visit has ended can be invited by anyone.
- Guests cannot invite guests, and nobody can invite their own number.
- The resident may give **the guest's email**, and the address is sent an
  **invitation**, not linked to anything: the resident learns nothing about
  it ([no account enumeration](../architecture/security.md#no-account-enumeration)).
  Whether or not an account has that address, the answer is the same
  (*Invitation submitted: if the recipient can receive invitations, they'll
  receive further instructions*), the entry goes on the list the same way,
  and the same email goes out through the outbox, in the resident's language.
  Only the resident's own address is refused (`GUEST_ACCOUNT_SELF`), and
  something that is not an address (`GUEST_EMAIL_INVALID`).
  - The email carries a **single-use link** to `/guest-invitation`, kept only
    as a keyed hash with a keyed hash of the address. It works until the
    guest's entry ends, and only for **an account signed in with that
    address**: somebody without one makes it (*Create an account*, by the
    link emailed to that address: [signing up](../architecture/authentication.md#signing-up))
    and comes back. Accepting links that one entry to the account, and nothing else —
    no other entry, venue, household or staff access.
  - Inviting the same guest again with an email **replaces** the link; the
    guest taken off, their entry running out, a lapsed guest taken over by
    another resident, or the resident leaving the list or no longer counting
    as one **voids** it. Every link that cannot be used gets the same answer
    (`GUEST_INVITATION_INVALID`); one opened by another account is left for
    the right one. Two acceptances at once link it once.
  - The resident sees each guest as *invitation sent* until it is accepted,
    then *linked* (accepting is the guest's own act, so it tells the resident
    nothing they were not meant to know); a guest already linked keeps that
    account until a new invitation is accepted.
  - **Withdrawing.** An invitation not yet accepted can be withdrawn
    (*Withdraw invitation*, after a confirm) by the resident who sent it, or
    by the venue's **manager** from the list (*Who it is for*), who gives a
    reason; front desk cannot, as with every other change to the list
    (`src/lib/roles.ts`). The guest stays on the list by their number, and the
    link is refused in the same words as one run out
    (`GUEST_INVITATION_INVALID`). It is withdrawn only while open, under its
    row lock as accepting takes it, so a withdrawal racing an acceptance is
    one or the other; withdrawing again gives the same answer. One already
    accepted is refused (`409 INVITATION_ACCEPTED_GUEST`: take the guest off
    the list, or unlink their account, instead), as is one run out or
    replaced (`409 INVITATION_NOT_PENDING`), changing nothing; anybody else's
    guest, or another venue's entry, is `404 INVITATION_NOT_FOUND`. If its
    email had not gone it never goes; if it had, the address it went to is
    sent a short notice, in the language the invitation was written in, that
    it was withdrawn (never by whom or why), the same whether or not an
    account holds it. The resident and staff then see *invitation withdrawn*;
    the invitation keeps who withdrew it and when, with a manager's reason,
    and a manager's withdrawal is in the activity log
    (`guest_invitation.withdrawn`) (`tests/invitation-withdrawals.test.ts`,
    `tests/components/invitation-withdrawals.test.tsx`).
- Without an email, the entry counts only for an account that has proved the
  guest's number — so on a site without phone checks the guest cannot book
  online until the resident invites them again with an email or staff link
  their account. The resident is shown the venue link to send them. A lapsed
  guest another resident takes over keeps no link
  (`tests/guest-invitations.test.ts`, `tests/components/guest-invitations.test.tsx`).
- Only a resident or member whose own entry counts for their account (linked,
  or their number proved) can invite guests.

### Members' and residents' guests at the counter and through the API

The owner's decision of 28 October 2026: *count actual guests, including
counter-registered guests, while distinguishing ordinary walk-in customers
from guests accompanying members.* So the counter tells the two apart:

- **A walk-in customer** books for themselves and is nobody's guest. At a
  public venue that is everybody; at a members-only or private venue they
  must be eligible themselves, as above (`R9_DESK_NOT_MEMBER`,
  `R9_DESK_NOT_LISTED`). Their booking does not count towards the limit on
  online bookings without an account ([above](#the-same-policies-on-every-path)).
- **A member's or resident's guest** comes with somebody on the venue's list.
  At a members-only or private venue the counter's booking form asks *Booking
  for: a walk-in customer / a member's or resident's guest*, and for a guest
  the host's phone number (`guestOf`); the venue's API key may send the same
  (`src/lib/guest-invites.ts`, `registerGuest`).
  - The host must be a resident or member on the list for every date booked,
    on staff's word as everything at the counter is (`GC8_HOST_NOT_FOUND`).
    A number on the list in its own right, or another resident's guest whose
    visit is running, is booked as themselves (`GC8_GUEST_LISTED`); nor can
    the host be their own guest (`GC8_GUEST_IS_HOST`). None of these is ever
    overridden. At a public venue there is no allowance and the person is a
    walk-in (`GC8_GUESTS_NOT_HERE`, 400). A guest is booked for their own place
    alone (`GC8_GUEST_ALONE`, 400, with people named), and only staff or the
    API key say so (`GC8_GUEST_OF_STAFF`, 403, online: residents invite from
    their account page instead).
  - **Counted exactly as a resident's own invitation.** The guest goes on the
    list as the host's guest until the last date booked, with the host's unit,
    so one allowance counts every guest whichever path registered them: the
    venue's *guests each at a time* (`GC8_GUEST_ALLOWANCE`; `GC8_GUESTS_OFF`
    where it is 0) and *for up to how many days*, counted from today
    (`GC8_GUEST_DAYS`). A guest the counter registered fills a place the
    resident could otherwise invite online (`GUEST_LIMIT`), and the other way
    round. Booking the host's own running guest again extends the visit and
    takes no extra place. The booking counts with the host's household under
    the house rules, even before the guest is on the list.
  - **Overridable like the other operational limits**: a manager may go past
    the allowance (the guests at once, and the visit's length) for one booking
    where the venue permits *A member's or resident's guest allowance*
    ([manager overrides](#manager-overrides)); front desk is told to ask a
    manager; the API key never overrides.
  - Registered under the host's entry's row lock, as a resident's online
    invitation now also takes it, so two registrations for one host at once
    cannot both take the last place. A booking that is then not made (the
    time taken, a coach not free, an account over its limit) takes the
    registration back. The booking keeps whose guest it is
    (`bookings.guest_of_entry`, migration 0229) and the path it was made on;
    staff see *Guest of …* on the list as for any resident's guest; the
    activity log has *Registered a member's or resident's guest at the
    counter* (`guest.registered`). Reports, occupancy and the bookings list
    count the booking as any other (`tests/guest-counting.test.ts`,
    `tests/components/guest-at-counter.test.tsx`).
  - Only a resident or member **on the venue's list** can be a host: a
    members-only venue's member who holds a membership but is not on its list
    cannot bring a guest this way (add them to the list as a member). Guests
    are not asked of class places or waiting lists: a guest is registered with
    a court booking (or by the resident online) and is then listed for those
    dates like anybody on the list.

## Free courts and house rules

**A court can be free.** Rates may be RM0 — a condominium's tennis court, a
club's member-only pool lane. A booking that comes to RM0 owes nothing: it
shows as *Free* to the customer and the desk, is never offered online
payment, and does not count towards the cap on unpaid bookings a number may
hold.

**House rules** (*Venues & staff → House rules*, `src/lib/house-rules.ts`) are a
venue's fair-use limits on booking, each blank for none, asked online, at the
counter and through the venue's API key alike
([the same policies on every path](#the-same-policies-on-every-path)):

| Rule | Example |
| ---- | ------- |
| Bookings coming up at once | 2 — a third waits until one is played or cancelled |
| Bookings a week (Monday to Sunday) | 3 |
| Bookings a day | 1 |
| Days ahead they may book | 7 or 60 (0 is today only; blank is the site's 14; up to 90) |
| Days ahead members may book | 21: more than everybody's, so members get first pick |

- **Counted per household.** Everybody the venue's list gives the same unit
  (*Who a venue is for*) shares one allowance: a family in B-07-2 gets two
  bookings a week between them, not two each. An account linked to an entry
  counts with that entry's unit, whatever number it books under. Anybody else is counted by the
  number on the booking **and** the account making it, so typing a different
  number does not buy another booking. These are the account's limits:
  bookings it makes for the people it books for count with its own.
- Only court bookings are counted. A class place asked for (enrolling, a
  term, its waiting list and the claim) is checked against them as one more
  booking on its date, as court time is.
- Checked when a customer books (every week of a weekly series), and when
  they move a booking to another day, each time counting the account that
  made the booking as booking online does. At the counter and through the
  API the number booked is counted, on the venue's word for the members'
  window; a manager may go past the limits on bookings at once, a week and a
  day for one booking where the venue allows it, never how far ahead
  ([manager overrides](#manager-overrides)).
- The venue page shows them (*House rules: up to 2 a week for each person or
  household; book up to 7 days ahead. Members book up to 21 days ahead.*), and
  its dates stop at the last day the venue takes bookings from whoever is
  looking.
- **Members first.** A member holds a live membership at the venue (or
  another branch of its business). Booking online, that is an account the
  membership is linked to, or whose verified number holds it — not a number
  typed on the booking ([a phone number is not identity](../architecture/privacy.md#a-phone-number-is-not-identity)).
  It is the account's privilege: a member books further ahead for their
  children too, and a child's own membership on the parent's number does not
  give the parent the members' window
  ([pricing](pricing.md#memberships-and-member-rates)).
  Inside the members' window everybody else is told how far ahead
  they may book, and that members may book further. At the counter and
  through the API it is the number's: a member's number has the members'
  window, anybody else's the public one. The members' window is the outer edge
  for moving a booking and for joining a waitlist, and is asked again when a
  waitlist's place is claimed.
- Cross-venue search lists a venue only on days inside its own window (the
  public one), and offers *Or another day* up to 90 days ahead besides the two
  weeks of buttons. Moving a booking can go as far as the window allows that
  customer.

## Booking again

Past bookings on `/account` have *Book again*, and the latest of them (one per
venue and activity, three at most) are offered near the top of *Coming up*: one tap opens the venue page
with the same court and hours picked on the **next day they are free** — the
same weekday first, since most regulars play the same night each week — else
another court of the same sport. The days looked at are those customers may
book; a booking on or past the last of them (one the venue made further ahead,
say) looks at the window's other days instead, so it still lands on the same
weekday and time rather than on today's empty grid. It is a link, not a booking: the customer
still sees the price and taps *Book*. `/my-booking` has the same button for a
booking looked up by code and phone. A past booking that carried a game the
customer hosted also has *Organise again*, the same link leading on to a new
game filled in from the old one
([organise again](matchmaking.md#organise-again)).

### Your usual

A signed-in customer who has played sees **Your usual** on Home after the
search and any upcoming-activity preview (`src/components/YourUsual.tsx`).
Play offers an optional marketplace preview on expansion. My Booking and
Account do not fetch or render routine recommendations. The old Account
`#your-usual` and `#your-usual-title` fragments lead to a quiet Home shortcut
within Saved venues. On the home page its space (its heading and
a card's height) is kept while it loads, so nothing below moves when it
arrives; there its places scroll sideways on a phone. It is worked out from the account's own
bookings of the last six months each time it is shown, never stored or
learned (`src/lib/usual.ts`, `GET /api/my/usual`): bookings not cancelled,
classes and lessons apart, at venues open to customers (on a storefront only
its own), grouped by venue and activity, the three played most (the latest
first on a tie). For each: the start and length booked most, and the weekdays
booked at least twice (*Usually Tue, Thu, around 8:00 PM · 1 h*; without such
days, *Usually around 8:00 PM*). Under it, up to three next free times near
the usual one over the next two weeks: on the usual days where it has them,
else any day; any of the venue's courts for the activity; the usual length;
on each day the start nearest the usual one within an hour either side, as
search finds them (the court's rules, buffers and notice). Each is one tap to
the venue's booking form with that court and time picked; the customer still
sees the price and taps *Book*. Where nothing is free near it, it says so,
and *Other times here* opens the venue's page on the activity. Signed out, or
with nothing played yet, nothing is shown; the home page asks for it only when
a session cookie is there. The answer is the account's alone, sent
`Cache-Control: private, no-store`. Tests: `tests/usual.test.ts`,
`tests/components/your-usual.test.tsx`.

Your usual is worked out and never saved; venues a customer chooses to keep
are their [favourite venues](discovery.md#favourite-venues), saved by hand
with the heart and listed separately from the routine shortcut on the account page.

## On the venue page

The booking grid comes straight after the venue's details and whatever changes
what can be booked (access notes, launch windows, entries, house rules, the
notice, closures, outages, approval offers), the grid alone at the `#book`
anchor; the [counter code](pricing.md#a-first-time-code-at-the-counter) for a first-time code and what
else the venue sells or shows (memberships, passes, coaches, gift vouchers,
rankings, photos) follow it (`tests/venue-page-order.test.ts`).

Under the venue's details, **What you can do here** lists only what the venue
has, each a jump to its part of the page: each activity with its price in its
own unit ([prices per activity](discovery.md#prices-per-activity); with
several, it opens the grid on that activity), *Walk in*, *Coaching*,
*Classes*, *Open games* and *Competitions*. **Play here**, after the classes,
shows the venue's open games (the game card of `/games`, with where a
signed-in viewer stands) and its public tournaments taking entries, box
leagues, team leagues and ladders (the cards of `/play`); it is drawn only
when there is one. *Share on WhatsApp* and *Copy link* share the venue's
public page with its name, area and activities, the way tournaments and
classes are shared; they are not offered on a private venue or a preview
(`src/components/VenueShare.tsx`, `tests/components/venue-share.test.tsx`).

The page keeps the choice in its address as it is made: `sport`, `date`,
`court` (or `any`), `start` and `minutes` (the start and length in minutes),
replaced in place, with nothing written until something is chosen
(`src/lib/booking-address.ts`). A refresh, Back, a shared link, signing in, or
being sent to add a phone number or say which games one plays in, reopens the
same choice; a private or members' venue's sign-in comes back to it too.

Opened with no day asked for after every court on today's grid has started, the
page shows the next day it takes bookings and says so (*Today's hours here are
over, so this shows tomorrow.*); *Today* stays one tap away. A day asked for in
the address (a link, a search) is shown as asked
(`tests/components/late-in-the-day.test.tsx`).

Signed out, the form offers *Sign in to use your credit or passes*, back to the
same choice. On a phone the total and *Book* stay at the foot of the booking
sheet, in reach without scrolling the form; on a wider screen they sit under
it. *Book* shows the total once the price is known, and just *Book* while it
is being worked out, never a price of nothing. The promo code and the pass
fold behind one link (*Have a promo code or a pass?*, or the one of them the
booking can take), since most bookings have neither; the form opens with them
showing for a signed-in account holding a pass that pays here, and stays open
once either is typed in (`tests/components/booking-dialogs.test.tsx`); the
link is one button that opens and closes them, saying which it will do
(`aria-expanded`). Under the grid, outside the part that scrolls sideways so a
phone shows it whole, its key shows each kind of cell as a small cell like the
grid's own (free, partly free, selected, booked or past), never a box to tick,
and says what a free cell's number is (*Free (the number is the price in RM
for 1h)*); where the waiting list is offered it adds *+ on a taken time: tap it
to join the waiting list*. The grid calls what it books by the courts' own
word, their activity's where they have none (*Lane* and *Any lane* at a pool,
*Table* at a snooker hall), and *What to book* where the courts on show differ
(`GET /api/availability` answers `nouns`). A failed read of the times says
so with *Try again*. Booked, the
confirmation links to the booking's own My Booking link (*View my booking*;
`POST /api/bookings` answers `link`) and says to keep that link: it, the link in
the confirmation message, or the account the booking is on opens it later, and
the code and phone number alone only find it ([S38](../roadmap/known-limitations.md#operations-and-security-s)),
in those words: *Your code and phone number look the booking up, but cannot
change or cancel it: only its link can.* Booked signed out on the customer's
own phone (never at the counter), it also suggests an account, *Keep your
bookings together*, linking to sign-up and back to My Booking
(`/login?mode=register&next=/my-booking`): sign-up fills in the name and number
this phone remembers ([signing up](../architecture/authentication.md#signing-up)) and My Booking
then offers to add the booking to the account by its link
([finding your booking](#finding-your-booking)).
The confirmation's email and text message say the same of the link (`msg.confirmedLink`,
`msg.seriesLink`); WhatsApp keeps the template Meta approved
([templates](../integrations/whatsapp-templates.md)). A weekly booking's calendar file
holds every session, each with its code. Joined to a waiting list, a signed-in
customer is shown the way straight to their lists on My Booking (`/my-booking#waitlist`).

## Finding your booking

For signed-in owners, the booking detail on My Booking also exposes the existing
private *Who owes you* ledger when supplied by the account's authorised booking
list, and weekly-series cancellation. A booking link alone does not expose these
account-only controls. Account's upcoming and past booking cards link directly
to the same detail; its original actions remain available during the transition.

**Signed in, nothing to type.** *My Booking* (`/my-booking`) starts with
the account's bookings (the same as [the account's](#bookings-on-the-account)), each
saying who it is for, what it is and how it is paid: those still to
come, soonest first, and past or cancelled ones below, folded, newest first.
The history shows its total count and the latest 20 initially, with *Show all*
and *Show fewer* when there are more. The full authorised list already came
with the server response; expanding it does not fetch it again. Returning
from a booking detail preserves the open/expanded history view. Each opens on the
same page, by its own code and the number it was booked with, with everything
the page offers, as a step of its own in the browser's history: the browser's
Back, or *All my bookings*, goes back to the list, and Forward opens the booking
again (only its code is kept in the history entry, never the phone). *Find a booking by
its code* stays, folded, for one the account does not hold (made at the counter
under another number, or under another address). Signed out, the page asks for
the code and phone and shows the venue contact and the ways to
[get the booking's link again](#getting-a-bookings-link-again): by email to the
address on the booking, from the venue's counter, or, signed in with a checked
number, *Add it to my account*. Its *Sign in* link comes back to the page as it
is, the booking open by its own link, as the header's does (`signInHref` in
`src/components/AuthNav.tsx`; the sign-in page goes on only to a page on this
site, `src/lib/safe-path.ts`). Signing in lists the bookings made
with the account, under the email address it confirmed, claimed by its checked
number, or made by the venue for its children through its own relationship to
them ([below](#bookings-on-the-account); a number that merely matches never ties a
booking to an account). The account's list comes with the page
([drawn on the server](#my-booking-drawn-on-the-server)), so the page asks
nothing of its own as it opens (`src/components/MyBookingsList.tsx`;
`tests/components/q8a-customer-flows.test.tsx`,
`tests/components/requests-on-load.test.tsx`).

**One booking, what to do first.** On a booking still to pay that can be paid online (held until paid above all), paying
(and splitting the cost) comes directly under its status and hold notice, before its details, the way in, help and the
rest. *Book again* is offered for what was played or cancelled, not for a booking still to come; *Change date or time* and
*Cancel* only before it starts ([cancellation](#cancellation-and-no-shows); `tests/components/my-booking-actions.test.tsx`).
A week of a weekly booking says which it is beside its date (*Week 2 of 8*: by its date among the series' weeks, a
cancelled week still counted; `seriesWeek` in `src/lib/my-booking-view.ts`), and its own *Change date or time* and
*Cancel* come before *Cancel whole series*, which is last. A cancelled booking that was never paid says *Nothing to pay:
cancelled* rather than its price to pay at the counter (`tests/components/weekly-week.test.tsx`,
`tests/my-booking-series-week.test.ts`).

**On a guest's own phone.** Signed out, *Booked on this phone* lists the
bookings still to come that this device made (a court, a class place) or opened
on My Booking, each by its own signed link, and the phone field starts with the
number this device last booked with (`src/lib/device-bookings.ts`). They are
kept only in this browser, at most ten, never at the venue's counter, and go
with the booking form's *Not … ? Clear*. Signed in on the same phone (a guest
who booked and then made an account), those the account does not hold are listed
with its bookings still to come as *On this phone, not on your account*, each
opening by its own link, in place of *No upcoming bookings*; each has *Add to my
account*, which puts it on the account by that link
([below](#getting-a-bookings-link-again); S71). A booking opened by its link
while signed in, and not on the account, offers the same
(`tests/components/device-bookings-signed-in.test.tsx`). A code is found however it is typed:
any case, with spaces or without the dash, and a single booking's `MS-` left
off (`7k2pqx`); a weekly booking's `SR-` is typed (`src/lib/booking-code.ts`;
`tests/booking-code.test.ts`).

### My Booking drawn on the server

*My Booking* is drawn on the server for each request (`src/app/my-booking/page.tsx`,
`src/lib/my-booking-view.ts`), so it arrives with what it shows rather than
asking for it once its JavaScript has run. What it shows of a booking is built
by one function (`myBookingView`), which the lookup (`GET /api/bookings`)
answers too, with the booking's link added. The booking itself is drawn only
where the request proves the page may show it, by a proof that already opens
it: the booking's own [link](#links-that-open-a-booking), still working; or
a signed-in account whose booking it is (made with the account, or under the
address it confirmed, as [its list](#bookings-on-the-account) holds it), with
the code alone (`/my-booking?code=MS-…`), or with its own link run out. A link
that is not the booking's own (forged, or another booking's with this code put
in it) opens nothing, even for the account whose booking the code is: a link
never shows more than the booking it was made for. A guardian of a child on somebody
else's booking is not its booker, and is shown none of it here ([a family's
sessions](#a-familys-sessions)), unless the venue booked the child through that
guardian's own relationship ([who may do what](#who-may-do-what-with-a-booking));
nor is an account that merely holds the same phone number. Anybody else, signed in or not, gets the lookup by code and
phone as before, the code from the address filled in, drawn the same for a
booking that exists as for one that does not: nothing of the booking (its
booker, number, venue, court or price) is in the page or in what it hands the
browser. A link that has run out says so (`Q8A_LINK_EXPIRED`), and one that
is not a working link to a booking is answered as the lookup by link answers
it, the page saying the link did not open a booking (nothing was typed) and
asking for the code and phone. With a booking shown, the lookup for another is
folded under *Find a booking by its code*. What it shows of a booking is what `GET /api/bookings` answers, but the
link: the page makes no link of its own, the address already carrying the one
it came by, which is kept on the device as a lookup keeps it. Signed in, the
account's bookings are drawn with it. The page is never cached
(`dynamic = "force-dynamic"`, `Cache-Control: private, no-store`) and sends
no referrer ([security](../architecture/security.md#response-headers))
(`tests/my-booking-server.test.tsx`).

### Sharing a booking on WhatsApp

Wherever a booking is confirmed (the booking form, back from paying, a
waiting-list place claimed, My Booking and the account's list), *Share* opens
WhatsApp with a message to the people coming, in the customer's language: the
court and venue, the date and time, the price, the booking's code and the
venue's address where it has one (`src/lib/booking-links.ts`
`whatsappShareUrl`; `tests/booking-links.test.ts`). It never carries the link
that manages the booking, the check-in pass or a door code: those stay the
customer's.

### Links that open a booking

Every message that sends a customer to their booking (the confirmation, a
change they made, the reminder), the payment return page, a waiting-list
claim and a class enrolment links to it directly:
`/my-booking?code=MS-…&t=…`, the booking's signed link
(`src/lib/booking-access.ts`;
[security](../architecture/security.md#links-that-open-a-booking)). My Booking
opens with it [drawn on the server](#my-booking-drawn-on-the-server), without
the code and phone being typed, and every action there works by that link
(pay, change the time, split the cost, cancel, can't come, extras, take
somebody off, move or give up a class place, make-ups, renew, book again):
the page sends it with each request in the `X-Booking-Link` header, or a
change's body. A code and phone alone find the booking and offer recovery, and
nothing more: every customer route that shows a booking whole or changes it
answers `BOOKING_MANAGEMENT_REQUIRED` (403) without the booking's own link or
the signed-in account it is on (`mayManageBooking`,
`src/lib/booking-management.ts`; `tests/booking-phone.test.ts`).
An opened signed link stays in the address for refresh and the Back button. A
code-and-phone lookup does not issue a signed link. The phone is never in the address,
nor in the address of any request the page makes: a read by code sends it in
a header, a change in its body
([security](../architecture/security.md#a-bookings-phone-never-in-an-address)).
The link runs out 30 days after the booking's day (`Q8A_LINK_EXPIRED`: type
the code and phone to [get it again](#getting-a-bookings-link-again)). A series' and a group's messages link to their
first booking.

### Bookings on the account

The account page (`/account`) is the customer's hub, in a personal overview and five focused views with a menu of them (a column beside the parts on a wide screen, links above them on a phone): *Coming up*, *Saved venues*, *Money*, *Family*, *Settings & data*. Each menu entry is a plain link to its part; only the selected part is visible, with a personal overview the default (contact summary, money and family headlines, and shortcuts to My Booking and Play; no activity dashboard detail mounted before Coming up is selected), and the part a link or the URL fragment names is marked in the menu, and an older link to something inside a part (`#favourites`, `#profile`) goes to that part (`src/app/account/AccountHub.tsx`, `src/app/account/sections.tsx`):

- **Coming up**: first [*Your agenda*](#your-agenda), everything with a time in one list; then the bookings, classes and
  lessons of everybody on the account, soonest first, each saying who it is for
  (*For Arjun*, the account's own saying nothing), what it is (*Junior swim · Pool 1*, *Lesson with Ravi · Court 2*, or the
  court) and how it is paid (*Paid with credit*, *Paid with a pass*, *Paid online*, *Paid at the counter*, *RM15 to pay at the
  counter*, held until paid online, free, or on a company or school account; `src/lib/booking-words.ts`), and whether it
  carries an open game. A weekly booking of court time is listed once, by its next week (with its renewal, where it is
  offered), and the weeks after it are folded under it (*3 more weeks of this weekly booking, to Thu 15 Jan*), each
  still its own card with its own actions once unfolded; unfolded already where a notice is for one of them. Then *Book again* for the latest of what they played (one per venue and activity, three at most),
  the family's session summaries, matches, entry code, and links to make-ups and waiting-list entries on My Booking. Past and cancelled
  bookings are folded below. When nothing is coming up, discovery actions point to courts, games and classes. The
  competitions themselves (entries, places, a league forming) are on
  [Play](matchmaking.md#play-the-hub), not here: under the matches a line says *Your competitions are on Play* and links
  to them (`hub.competitionsOnPlay`; decided 15 December 2026 after the staging walk found a competitor's account page
  silent about her entries: the account keeps matches and past competitions, as before, and points to Play rather than
  repeat it; `tests/components/account-hub.test.tsx`). A quiet link in Coming up leads to the personal plans area on Play, where the group plans and marketplace saved play requests are accessible.
- **Saved venues**: compact favourite rows, private and members-only venues the account may access, and a Home shortcut for *Your usual*. Existing fragment links still work.
- **Money**: a headline of credit by venue (*Arena credit RM35*), passes and memberships, or that there is none; then the
  credit, passes (each saying whose place it pays: *Pays Arjun's place only*, *Pays your own place only*, *Pays for a whole
  booking*), memberships (each saying what it gives, from the benefits it was sold with: *10% off courts · book 14 days ahead*,
  entry, classes included, or that none are recorded), freezes, receipts and refunds. Read again after a cancellation, so the
  credit given back shows at once.
- **Family**: one card per person the account manages, with their details, links and the contact for emergencies; *Edit* and
  *More for Arjun*, a sheet holding inviting another guardian, the link and claim codes, *Stop managing* and *Stop being their
  guardian*, each asked in a dialog. Adding a person and *Have a code?* are folded until asked for. Then guardian messaging,
  guests and attendance.
- **Settings & data**: the account's details and phone check, the password, approvals, news from venues, a copy of their data
  and closing the account. Sign out is here rather than the page header. In the marketplace outside a storefront, a quiet *List your venue* link is available here, rather than the signed-in header. If the browser also holds a valid separate staff session, the card instead links to the venue workspace (`/admin`), including on a single-business install. This is only a navigation shortcut: staff authentication, branch selection and authorisation remain unchanged; matching email addresses never grant staff access.

The top is drawn on the server from one summary (`GET /api/my/summary`, `src/lib/account-summary.ts`): the account, its
bookings, its agenda, and the money and family headlines, so nothing on the page waits for "who is signed in" or another request first.
Saved venues, Money, Family and Settings & data fetch their own detail when first selected or a link asks for them
(`/account#money`, `#favourites`, `#people`, `#attendance-12`), in space kept for them so what follows does not jump as they fill: kept
after the detail is drawn, while its parts ask for what they show, until it reaches the space or has stayed still for 1.5
seconds (B137); a link to a
place inside one lands on it once it is drawn (`tests/components/account-hub.test.tsx`,
`tests/components/requests-on-load.test.tsx`, `tests/account-summary.test.ts`).

The account page lists the account's own bookings and, once the account has
proved its email address (made by the emailed sign-up link, given a password
by a reset link, or signed in with Google with an address Google verified:
`users.email_confirmed_at`), the bookings made without an account under that
address (`ACCOUNT_BOOKING` in `src/lib/store.ts`; index in migration 0245). Upcoming bookings
(confirmed and not yet ended, in the venue's own time: `stillToCome`, so one
that ended earlier today is past, with no *Change* or *Cancel*;
`tests/components/late-in-the-day.test.tsx`) come first on the page, before credit, passes and memberships, **soonest first**,
the next one at the top; past and cancelled ones are listed below them, folded, newest first, as a
table on a wider screen and as stacked rows on a phone, so *Rate your visit* and *Book again* are
in reach without scrolling sideways (`tests/components/participant-named.test.tsx`)
(`src/lib/booking-order.ts`: the page sorts what `GET /api/my/bookings` returns, whose
own order, newest date first, other screens read as it is). What happens
to one (cancelled, moved) is said on its own card, and a class place's card names
the class beside its room (*Junior swim · Pool 1*; `classTitle`), as its day-before
reminder does. A claimed waiting-list offer
can be shared, added to a calendar and, where the venue's address is known,
found on a map.
That is where every message about them already went. An address only typed
in, never proved, shows nothing; a phone number alone never does. Two more
kinds made without an account are on it too (ADR 0109, migration 0475): one the
account [claimed](#getting-a-bookings-link-again) by its code with the number it
has checked (`claimed_by_user_id`), and one the venue made for the account's
children through its own live relationship to each of them (`via_guardian_id`;
[who may do what](#who-may-do-what-with-a-booking)). Nothing moves:
the booking keeps no account, so the venue's records, limits and any
participant on it are as they were; the account may cancel it, take somebody
off it, and do what My Booking does with it.

Each booking still to come shows a concise summary and a direct link to its
detail on My Booking. Payment, hold notices, check-in status and time-limited
venue-moved lesson notices remain visible where applicable. Other existing
management controls (including the check-in QR, sharing, private share ledger,
change and cancellation) remain available under a folded *Actions* disclosure
during the management-parity transition. Past rows also link to My Booking;
their original actions remain available. These controls use the
same components (`src/components/BookingPayment.tsx`, `ChangeTime`,
`SplitCost`): a booking held until paid online says *Held* and *Held until
6:45 PM while you pay online*, its price *pay online to keep it*, with the
button to pay (or the venue's deposit); one not held offers paying online
where the venue takes it, and splitting the cost; *Change date or time*. A class
place offers [can't come](programmes.md#cant-come-to-a-class) instead of a change of
time.

### Your agenda

At the top of *Coming up*, *Your agenda* lists in time order everything the account and the people it books for have
coming that has a time (`src/lib/agenda.ts`, `src/lib/agenda-reads.ts`, `src/app/account/Agenda.tsx`):

- the account's court bookings, class places and lessons still to come, and a family's sessions somebody else booked
  ([below](#a-familys-sessions)), a child's lesson as a lesson with its coach, whichever guardian booked it;
- open games it hosts or has a place in, at the time their players see (a game whose move waits for answers keeps its
  old time); a game on the account's own booking is that booking's item, saying *you host an open game on it*;
- competition matches with a day and a time: a drawn tournament's scheduled matches, a ladder's accepted challenges
  with a booking, a court the venue holds or an agreed time, and a team league's scheduled fixtures, for places the
  account holds, holds for somebody it acts for, or is the accepted partner on. The competition is named, not the other
  side; a match between two of the account's sides (two of its children) is one item for both of them. Which matches
  are the account's is one answer, `src/lib/my-sides.ts`, the one [*Your matches*](tournaments.md#your-matches) takes
  too, so both list the same matches.

Each item says what it is, when (*Today*, *Tomorrow* or the date in words, from and to, in the venue's time), where, and
for whom (*You*, *You and Arjun*, *For Arjun*), and links to its own page: the booking's card on this page,
a family session on My Booking when somebody else booked it, the game, or the match on its competition's page. Eight are shown, the rest behind *Show all*.

**Clashes are said, never acted on.** Where two items for the same person overlap, both are marked *Clash* with what
they clash with and when (and for whom, where only some of the people on them clash), and a line above the list says
nothing has been changed or cancelled. One ending at 7:00 PM and the next starting at 7:00 PM do not clash; two items on
the same booking (a court and the game or challenge played on it) are the same court time and never clash. Nothing is
refused, moved or cancelled because of a clash.

**Whose items come in.** A child's items come only to an account that acts for the child now (the person who manages
them, or a live guardian: [participants](../architecture/privacy.md#participants)); a guardianship revoked, paused or
waiting shows none. Children are named only to that account, as on their bookings. Nothing on the agenda makes anybody
findable, and nobody else's agenda carries another person's items.

The agenda comes with the page's one summary request and is read in a fixed number of queries, sixteen at most, however
many bookings, children, games or competitions there are. There is no calendar feed of the agenda: [the feed of
*Your matches*](tournaments.md#a-calendar-feed-of-your-matches) carries matches only, and a wider one is
[proposed](../roadmap/roadmap.md).

Tests: `tests/agenda.test.ts` (order, time zones, items under way and ended, merging, clashes: edge-touching, different
people, a child's part of a booking, the same booking, past midnight), `tests/agenda-reads.test.ts` (what is read for
each person, a child's items only to a live guardian, a co-guardian's lesson as a lesson, the query count, the same
matches as *Your matches*, the summary carries no code or phone) and
`tests/components/agenda.test.tsx` (the list, its words and links, clash marks, *Show all*, no request of its own,
Malay).

### A family's sessions

On the signed-in My Booking list, *Your family's sessions* lists what is coming up
for each child the account is a guardian of, **whoever booked it**: the account
itself, the child's other guardian, or the venue's counter (`src/lib/family-bookings.ts`,
`src/components/FamilySessions.tsx`, `GET /api/my/family`). Soonest first; for each,
the child, what it is (the class and its room, *Lesson with* the coach and the court,
or the court), the venue, when, and whether this account booked it. Account
keeps the authorised session summary and legacy fragment targets, each linking
to the corresponding My Booking session. New family-session agenda links go
directly to that My Booking fragment; the list scrolls to it after loading.
Guardian-only session actions are on My Booking, not the Account summary.

- **Live relationships only, checked at each read.** A guardianship that is revoked,
  paused for a manager's review, or archived by this guardian shows nothing, and an
  adult whose request to become a guardian still waits is nobody's guardian yet
  ([participants](../architecture/privacy.md#participants)). The relationship is read
  as it is now every time the list, the agenda or a reminder copy is made, never as it
  was when the session was booked: a guardian paused sees nothing from the next read,
  and sees the sessions again once a manager confirms them.
- **Only what the guardian may see.** Each session names only this guardian's own
  children on it, by the name the guardian knows them by: never another person on the
  booking, the booking's code, its price, its payment or who made it, nor anything of
  the other guardian's account (their name, email or number). The child's name is shown to
  their guardians only, never in public.
- **A lesson names its coach** by the name the venue shows them by (the owner's
  decision on B144), to every guardian who acts for the child now, whichever of them
  booked it; never the coach's email, link or anything else the venue keeps of them.
- **Acting on it.** A booking the account made is acted on from its own card above, and so
  is one the venue's counter made for the child through this guardian's own relationship
  ([who may do what](#who-may-do-what-with-a-booking)). On a class place somebody else
  booked, a guardian may say the child [can't come](programmes.md#cant-come-to-a-class);
  only whoever booked it may cancel it.
- **Each child's row** among the people the account manages links to the child's
  ratings (`/ratings?for=<id>`, that child's alone) and attendance (the account page's
  *Attendance*, that child's alone), each read through the guardian's live
  relationship, as the pages always did.
- **A copy of the reminder.** On each child's row a guardian may tick *Email me the
  day-before reminder for their sessions that someone else books* (off by default;
  `participant_guardians.reminder_copy`, migration 0357; `POST /api/my/family`). The
  copy goes with the booking's own reminder (`notifyReminders` in `src/lib/notify.ts`),
  by email only, to the address the guardian's account has proved, in their language,
  once (its key is the reminder's, with the guardian's), and not at all for a booking
  cancelled or moved before it goes. It names only what that guardian may see: their
  own children on it, the class or court, the venue and when; never the code or the
  booking's link (whoever holds code and number may change the booking), the price, who
  made it, or anybody else on it. Not sent to the guardian who made the booking (they
  have the booking's own), to an address the booking is already sent to, to a
  relationship that is no longer live, or to an address never proved. Email delivery is
  the [email integration](../integrations/messaging.md), not yet verified against the
  live provider.

Tests: `tests/family-bookings.test.ts` (who sees what, live relationships only, only
their own children named, the copy's recipients and its words, the class named in the
reminder and on the account, the order), `tests/agenda-reads.test.ts` (*B144*: a lesson
the other guardian booked, with its coach, on the agenda and from `GET /api/my/family`,
gone while the guardianship is paused or revoked and back once confirmed, with no private
field in the answer) and `tests/components/family-and-cant-come.test.tsx`
(the account page's order and class name, the family's sessions, each child's links and
the copy's tick box, one child's attendance and ratings).

### Getting a booking's link again

A booking's code and phone only find it (S38): *Booking found — verify access*, its code
and the venue's contact, never the booking. Whoever has lost its signed link gets it back
one of three ways, none of which needs an SMS or WhatsApp to be set up
(`src/lib/booking-recovery.ts`; [ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md)):

- **By email, to the address on the booking.** *Email me my booking link again* sends the
  booking's own link (lasting as its confirmation's does: to 30 days after its day, 14 days
  from now at least) to the address already on the booking, never to one typed in
  (`POST /api/bookings/recover`). The page says the same whatever was typed: whether the
  code and phone match, the booking has an email, or nothing more may be sent. One booking
  is sent at most one in 15 minutes and three a day; each address may ask six times an
  hour, within the lookup's limit ([security](../architecture/security.md#rate-limiting)).
- **At the counter.** *Customer's link* on a booking's row in the staff bookings list: the
  member of staff checks it is the person whose booking it is, says how in a few words
  (an identity number is refused), and shows the link as a QR code for the customer to
  scan (the link below it) or emails it to the address on the booking
  (`POST /api/admin/bookings/link`). Front desk and managers of the booking's venue only;
  the staff activity log keeps who, which booking, how and why (*Gave a customer their
  booking's link again, at the counter*).
- **By the account's checked number.** Signed in, *Add it to my account* puts a booking
  made without an account on the account where the phone number the account has checked
  (`src/lib/phone-check.ts`: a code sent to it, or a WhatsApp message from it) is the
  booking's, unchanged since (`POST /api/bookings/claim`), with the rest of its weekly
  series on that number. Never a booking naming a child, one made with an account or one
  under another account's proved address: each of those, and a code that does not exist,
  gets the same answer. Without a checked number it says to check it first; an install
  that cannot check numbers offers nobody this.
- **By the booking's own link** (S71). Signed in, *Add to my account* on a booking this
  device holds by its own signed link, or on one opened by that link, puts it on the
  account by the link (`POST /api/bookings/claim` with `{code, token}`: the link in the
  request's body only, never a header or the address, and never logged), with the rest of
  its weekly series on its number; no checked number is needed, since the link already lets
  its holder see and change the booking whole. The same exclusions and the same one
  answer as by a number, a link that is not the booking's own or has run out among them,
  in the lookup's limit (`src/lib/booking-recovery.ts` `claimByLink`;
  `tests/booking-claim-by-link.test.ts`).

Email delivery is the [email integration](../integrations/messaging.md), not yet verified
against the live provider. Tests: `tests/booking-recovery.test.ts`,
`tests/booking-phone.test.ts`.

### Who may do what with a booking

Decided by the owner (S38, D14, D19; [ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md))
and enforced by the routes, never by what a page hides: every customer route that shows a
booking whole or changes it asks `mayManageBooking` (`src/lib/booking-management.ts`: its
signed link, or the signed-in account it is on, `ACCOUNT_BOOKING` in `src/lib/store.ts`),
and every staff route asks the member of staff's venue.

| | See the session (child, place, time) | See the booking whole (code, price, payment, who is on it) | Door code | Change, cancel | Refund | Pay, split the cost |
| --- | --- | --- | --- | --- | --- | --- |
| **The booker**: the account it was made with, under its proved address or claimed by its checked number; or whoever holds its signed link | Yes | Yes | Yes | Yes | Back the way it was paid | Yes |
| **The guardian the venue booked the child through** (the child's live guardian on the booking's number, kept on the child's place; every child on it booked through their own) | Yes | Yes | Yes | Yes | Back the way it was paid, never to the guardian | Yes |
| **The child's other guardians** (live) | Yes, under *Your family's sessions*, naming their own children only | No | No | *Can't come* for a class place; no cancel | No | No |
| **The child** (a participant, with a login of their own or not) | No | No | No | No | No | No |
| **The code and phone alone**, or an adult on the same number | No: *Booking found — verify access*, its code and the venue's contact | No | No | No | No | Pay only (`POST /api/payments`) |
| **The venue's staff** (its front desk and managers; never another venue's) | Yes | Yes | Let in at the counter | Yes, on the record | As the booking's terms and the staff roles (`src/lib/roles.ts`) allow; back the way it was paid | Take payment at the counter |

A guardian's access goes at the next read when the relationship is revoked, paused for a
manager's review or archived, and comes back when a pause is lifted. A child's place
booked before migration 0475, or on a number two of the child's guardians share, keeps no
relationship: the guardian gets the link at the counter (B203). Tests:
`tests/booking-recovery.test.ts` (each row, action by action),
`tests/booking-access-migration.test.ts`, `tests/booking-phone.test.ts`,
`tests/family-bookings.test.ts`.

## Your booking link and QR poster

Venue staff see **their booking link** on the Bookings tab, with *Copy link*,
*Share on WhatsApp* and *Print QR poster*. The link is the venue's page on its
storefront domain if it has one. The poster (`/venue/<id>/poster`) prints the QR
code, the link and three steps in English and Malay, for the counter, the door
or the noticeboard. The QR code is also an image at `/api/venues/<id>/qr`. A
draft venue's link, code and poster are for its own staff only.

**A link for one activity.** *Link for* offers the whole venue or each
activity its courts offer: the link then opens the venue's page on that
activity (`?sport=`), for a post, a group or a poster about it, and the QR
code (`/api/venues/<id>/qr?sport=`) and poster (`/venue/<id>/poster?sport=`)
follow it. An activity the venue does not offer is ignored, leaving the whole
venue's link (`venueActivity` in `src/lib/venue-link.ts`). A tag, when one is
added, goes on the activity's link too, so the booking is counted as
[where it came from](reporting.md#where-bookings-came-from).

**A booking button for the venue's website.** *Booking button for your
website* makes a plain link styled as a sky-blue button, with the venue's own
words on it (*Book now* unless changed, up to 40 characters), a preview, the
code to paste and *Copy code* (`bookingButtonHtml` in
`src/lib/booking-button.ts`): no script, no tracking, nothing loaded from
MySenam until somebody taps it, and it opens the booking page in a new tab.
The steps under it say where to paste it (an HTML or embed-code block in
WordPress, Wix, Squarespace or Google Sites) or, where the website builder
has buttons of its own, to give one the link instead. The words are escaped,
so they cannot add code of their own.

**Not inside the venue's own page.** The booking page is not shown in a frame
on another website: every page refuses to be framed (`frame-ancestors 'none'`
and `X-Frame-Options: DENY`, [security](../architecture/security.md)), since
booking and paying are where a framed page could be used to trick a tap, a
browser blocks the sign-in cookie inside another site's frame, and payment
pages leave for the gateway, which refuses to be framed. The button is the
way in from a website; a framed booking page stays on the
[roadmap](../roadmap/roadmap.md) (`tests/booking-link.test.ts`,
`tests/components/venue-links.test.tsx`).

### Finding a replacement court

My Booking offers **Find a replacement court** for a cancelled court booking
whose start time is still ahead. The link searches current availability using
the activity, date, approximate time and duration, area and headcount. The
customer chooses and books a new slot through the normal flow. Opening this
search does not affect the cancellation, its refund or the original booking.
