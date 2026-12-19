# Running a venue day to day

Authoritative for the desk's tools: check-in and crowd levels, unstaffed hours and door codes, equipment hire, notes on customers, waivers, private hire enquiries and booking alerts; and for retiring a court and removing a branch still being set up.
Status: [feature status](../product/feature-status.md#venue-operations).

## Check-in and live crowd levels

Places booked and people present are different numbers, so arrivals are tracked
separately. Staff check a customer in from the Bookings tab (the Attendance
column), and optionally out again.

**Checking out.** A booking checked in shows *in 10:02* as its status, which
is not a button, with *check out* beside it. *Check out* asks first, naming
the customer and the booking, and only on *Check out* in that dialog is the
time they left recorded (`POST /api/admin/check-in` with `out: true`); a
check-out is once (`checkOut` in `src/lib/store.ts` refuses a second). After
it the row says *left 11:00*, also not a button, with nothing to press.
Neither a check-in nor a check-out is undone from the day list
(`tests/components/front-desk-day.test.tsx`).

`GET /api/venues/:id/live` — public, no session — answers *how busy is it right
now*: someone counts as present once they have checked in, have not checked
out, and their booking has not ended, and so does everybody in on an
[entry with no set time](#entry-with-no-set-time) until they check out or
their longest stay passes. Most people leave without telling the
desk, so the booking's end time is the backstop that keeps the number honest.
The venue page renders this as a **Here right now** panel that refreshes every
30 seconds.

**In & paid in one step.** On a booking with something still to take at the
counter (unpaid, not held for payment online, not on a company account),
*check in* offers *in & paid:* cash, QR, transfer or card, and *in, pay
later*. Pressing a method is the method: none is ever assumed. It is one
request (`POST /api/admin/check-in` with `paidVia`): checked in first, then
marked paid that way exactly as *unpaid → method* marks it
(`src/lib/counter-pay.ts`: `setPaymentStatus`, `payment.paid` in the
activity log with "on check-in", the paid message). A check-in refused
(too early, a membership to decide) takes no payment; one checked in whose
payment is then refused says so beside the booking and stays unpaid. The
request carries the amount the row showed as due (`expectedCounterCents`),
so a share paid after the list was read refuses the payment
(`COUNTER_AMOUNT_CHANGED`) rather than taking the old amount; the check-in
stands. A lane
given on arrival is chosen first, as for any check-in, and the method goes
with it. A booking already paid, free or on an account is checked straight
in. Tests: `tests/booking-extensions.test.ts` (the route),
`tests/components/front-desk-day.test.tsx`.

**The amount the desk was shown.** *Unpaid → method* on the day's list, and
taking payment on the [scanner](#scanning-a-customers-qr-code), send
the amount shown as due (the price less what was paid towards it already, a
deposit or players' shares: `expectedCounterCents`). Where a deposit or a player's share was paid
online since the list was drawn, the tick is refused with what is due now
(`COUNTER_AMOUNT_CHANGED`), so the till never takes the old amount; a
counter payment also ends any hold on the booking
(`tests/account-and-part-paid-guards.test.ts`).

Check-in and no-show are mutually exclusive and self-correcting: a customer who
the desk checked in cannot be flagged a no-show, and checking someone in at the
desk clears a no-show it had already recorded when they turn up late. A
booking is a no-show only once it has started: the server refuses one before
(`setNoShow`), so the day list offers *No-show?* only from the booking's start,
and its question names where strikes are counted as the account's menu shows
it (*Venue details → Cancellations, refunds and no-shows* for a branch's staff;
staging walk of 15 December 2026, B229; `tests/components/bookings-tab.test.tsx`). **A
customer's own check-in is not that**: see [self check-in is not verified
attendance](#self-check-in-is-not-verified-attendance).

**Person by person.** Where a booking names the people taking part (two
children booked by a parent; [booking for somebody else](booking.md#booking-for-somebody-else)),
the Attendance column also lists each of them, and staff mark who arrived,
who did not, or clear it (`POST /api/admin/check-in` with `placeId` and
`mark`; `markPlace` in `src/lib/store.ts`; `place_attendance`, migration
0147). Pressing a person marks them arrived, or clears what was recorded; an
arrival checks the booking in, within the same window. *no-show?* beside
somebody not yet marked is offered only once the booking has started (as the
booking's own *No-show?* is, and as the server holds to), and never for
somebody seen to arrive: clear the arrival first.
The booking is a no-show (a strike against its customer's number) only when
everybody it names was one and nobody checked it in. Who recorded each is
kept and logged. A class roster is already one person per enrolment. An
arrival goes with the booking's check-in when check-ins are pruned
([privacy](../architecture/privacy.md)).

**A membership asked again on the day.** On a members-only session, checking
a booking in (or marking one person arrived) asks whether each person's
membership still covers the session's date
([before taking part](pricing.md#before-taking-part)). Where one was
cancelled, voided, has ended or is [suspended](pricing.md#suspending-a-membership)
on that day since it was booked, nobody is checked in
silently: staff see a warning in the booking's own row naming each person and why
(`MV6_DESK_WARNING`, with `warnings`), and decide there: *Admit and check in*
with the reason typed in the row (`admit: true`, with a note; a method chosen
with *in & paid* goes with it) checks them in and keeps the decision with the
booking (`membership_admissions`) and in the activity log
(`checkin.membership_admitted`); *Don't admit* leaves the booking as it was, for
staff to cancel on the venue's terms or keep. Nothing of it is asked in a
browser dialog.

## Booking at the counter

Staff book on the venue's own booking page while signed in to the dashboard
(the counter): the customer is whoever stands in front of them, by name and
number, and sign-offs are checked as the venue's staff see them
([sign-offs](activities.md#sign-offs)). One court booked by time for the
person at the desk is booked without leaving the dashboard, on the day list's
own booking sheet, by the same request ([a walk-in from the day list](#a-walk-in-from-the-day-list)):
*New booking* on the Bookings tab (or the key *n*), and *Book a walk-in* on
[Today](#today), open it. Its *Full booking form* opens the venue's page in
the same tab on the day being shown (`&desk=1`), at the court, time and length picked,
and the booking made there comes back to the day list ([a walk-in at the counter](#a-walk-in-at-the-counter)).
On *Court schedule*, a click on a free cell asks
first: *Book this* opens the same booking sheet on the schedule at that court,
day and time ([from the court schedule](#from-the-court-schedule)),
and *Block* takes it off sale as a click did before. A click on a blocked
cell asks too: it says why the cell is blocked (the reason staff gave, or
that none was) and offers *Release*, which puts it back on sale; nothing is
released until *Release* is pressed (`tests/components/schedule-block-refusal.test.tsx`). A click on a
past cell blocks nothing: it says the time has passed and nobody can book it,
and offers *Block anyway* for recording that the court was out of use then
(a block counts as unavailable capacity in [utilisation](reporting.md)); nothing
is blocked until that is pressed. A click on a cell a booking holds offers *Open in day
list* (the Bookings tab on that day, the booking picked out and scrolled to:
`?tab=bookings&date=&found=`) or *Add a caller to its waiting list*; a shared
resource's cell, which several bookings hold, is queued for as before.
For a child or anybody else taking
part other than that person ([booking for somebody else](booking.md#booking-for-somebody-else)):

- Staff type the guardian's number and choose *for somebody on this number*:
  the participants the venue knows whose guardian is on that number are
  offered as candidates (`GET /api/admin/participants`), each ticked takes a
  place, and *the number holder takes part too* adds theirs. The number finds
  candidates; it never decides who anybody is.
- Somebody new is added there with the guardian's name, number, declared
  relationship and the declaration of authority made to the member of staff
  (`POST /api/admin/participants`), recorded as declared, never verified.
  A number with no guardian of that participant on it is refused
  (`PBK_NOT_GUARDIAN`): typing a number never makes anybody a guardian.
  An adult bringing a child the venue already knows, but not on record as
  their guardian, is invited to become a guardian of that same participant
  ([below](#another-guardian-by-invitation)), never made one on the spot and
  never a second record.
- The booking is the guardian's (told and paying as any customer); the child
  stays the participant, and their own eligibility is what the booking and
  the door check. The member of staff is recorded on each place
  (`booking_participants.added_by_admin_id`), in the participant's history
  and in the activity log (`booking.for_participant`). Classes enrolled at
  the counter the same way are logged as `class.enrol_participant`.
- **Corrections.** Under *Venues → Participants: guardians and own logins*, a
  manager finds the people the venue knows by a guardian's number (or what
  waits for review), ends, pauses or keeps a guardian's relationship, decides
  requests to become a guardian, or links a participant's own login by its
  email, each with a reason kept in the participant's history and the
  activity log (`PATCH /api/admin/participants/[id]`; front desk cannot).
  Front desk sees the same panel by a guardian's number, without those
  corrections, for what it may do: invite another adult, and act for a
  guardian recorded by name and number ([below](#guardians-without-an-account)).
- **A members-only or private venue's list.** At the counter staff book
  anybody on their word, list or not. Online the list counts only for an
  account linked to the entry or one that has proved its number, so a
  resident standing at the desk is the moment to link theirs: *Venues & staff
  → Who it is for*, *Link account* on their row, by the email they sign in
  with (or the number on their account), checked against the name and email
  shown; *Unlink* undoes it, and both are in the activity log. On a site
  without phone checks this is the only way residents book online
  ([who a venue is for](booking.md#who-a-venue-is-for-public-members-only-private)).

### Blocking time on the court schedule

A block (a free cell's *Block*, or *Block an exact time…*) goes around what is
booked or scheduled, never over it. Where bookings, classes or a court out of
service hold all of the time asked, nothing is blocked and the schedule says so,
naming them: the bookings by their codes (*Not blocked: MS-… booked at that
time*), a class by its name and time, a court out of service with the reason
staff gave; the exact-time form stays as it was typed. Move or cancel what is
in the way first. Where part of the time is free, that part is blocked and the
schedule names the bookings, classes and outages it went around. Other holds
(a waiting-list offer, a move or an approval being decided, a competition's
time) are gone around without being named. The activity log has `block.added`
only when something was blocked, and `block.removed` only when something was
released (`POST`/`DELETE /api/admin/blocks`, [HTTP routes](../architecture/http-api.md)).
Each cell is named for a screen reader by court, time and state (*Court 2,
3:00 PM, free*: OPS-13). Where the cell draws something a person can say, a
shared court's count or a booking's code, the name starts with it and the court,
time and state follow (*0/25 — Court 1, 3:00 PM, 0 of 25 places taken*), so a
voice-control user saying what they see reaches the cell (WCAG 2.5.3; the
owner's decision D18, B188); a sign (·, ½, ⛔, —) is not said, the state says it
in words. Tests: `tests/block-over-booking.test.ts`,
`tests/components/schedule-block-refusal.test.tsx`,
`tests/components/schedule-cell-names.test.tsx`.

### A walk-in at the counter

A walk-in is booked, paid and checked in on one screen. At the counter
(staff signed in on the venue's own booking page) the form differs from a
customer's in these ways (`src/components/CounterDesk.tsx`):

- **The number first, and the venue's own customer on it.** The phone field
  comes before the name. From six digits typed, after a pause, the form looks
  up the people **this venue** knows on a number beginning with them
  (`GET /api/admin/customer-lookup?venueId=&phone=`, `src/lib/counter-lookup.ts`):
  a booking at this venue under that number, or a customer the venue
  [brought across](venue-guide.md#bringing-your-customers-across) from its old
  records, never the marketplace's customer
  table ([ADR 0057](../architecture/decisions/0057-staff-lookups-masked-secrets-and-an-audit-trail-for-owner-decisions.md)),
  test and erased bookings left out, at most five, latest booked first (those
  brought across and not booked here since after them). Each
  shows the name, number and day last booked (or *brought across*), the venue's [note](#notes-on-a-customer)
  on the number, its strikes here and whether it has agreed to the venue's
  [waiver](#waivers): what the day list already shows staff. *Use* fills the
  name, number and email from their latest booking here. Nothing is filled in
  without that tap, so one customer's details are never put on the next one's
  booking. Only a venue the member of staff works at; every lookup counts
  against the staff account (`counterLookup`, 240 an hour; refused `429`
  past it, and the form says to type the name).
- **Book & paid, or Book unpaid.** *Book & paid:* has one button per way the
  counter takes money (cash, QR / e-wallet, bank transfer, card terminal):
  the button pressed is the method (`paidAtCounter`), so none is ever
  assumed, and the booking is marked paid as it is made, on the record as any
  counter payment ([paid as it is booked](booking.md#the-same-policies-on-every-path)).
  The form's own button is *Book unpaid*, which sends no method even after a
  method was chosen for an earlier try. A booking on a company account, or
  one that costs nothing, offers no payment.
- **Check them in now.** Booking for today, one week, *Check them in now*
  checks the booking in as soon as it is made, by the desk's own check-in
  (`POST /api/admin/check-in`, refused as any is: too early, a membership to
  decide).
- **Back to the day list.** Opened from the dashboard (`desk=1`), the page goes
  back to the Bookings tab on the booking's day with the new booking picked
  out and scrolled to (`/admin?tab=bookings&date=&found=`). Where a check-in
  asked for did not go, it stays on the confirmation instead, saying why,
  with *Open in the day list*. Opened any other way, the confirmation offers
  *Open in the day list*.

The refusal panel's *Take payment now* (a number with strikes) still starts
on cash: see [known limitations](../roadmap/known-limitations.md#the-front-desk).
Tests: `tests/components/counter-walk-in.test.tsx`,
`tests/counter-lookup.test.ts` (the scope, the prefixes, the throttle).

### A walk-in from the day list

The front desk books a walk-in, or a caller, without leaving the dashboard
(`src/components/admin/WalkInSheet.tsx`). *New booking* above the day list (or
*n*) opens the booking sheet under the day's toolbar, *Book a walk-in* on
[Today](#today) opens it under *Today*, and a free cell's *Book this* on *Court
schedule* opens it above the schedule ([below](#from-the-court-schedule)); either way it scrolls into view at its
top and takes the keyboard's focus as it opens, at 1,024 × 768 and on a phone,
and *Escape* or *Close* closes it with the focus back on the button that opened
it, as a booking's own panels do ([the day list](#the-day-list)).

- **What it books.** One court, booked by time, on the day the list shows
  (written out in words in its heading); staff of several venues choose the
  venue in it, which opens on the dashboard's venue and, chosen, is every
  screen's. It lists the courts with a free time that day, as the venue's
  page reads them for its staff (`GET /api/availability`), and each court's
  free starts as buttons to press, the soonest pressed first; a length from
  those the court's rules allow from that start; how many, where the court is
  priced or filled by the place. The price is the server's
  (`GET /api/quote`), shown before booking.
- **Who it is for.** The number first, with the venue's own customer on it
  offered to fill in with one tap, exactly as at the counter
  ([above](#a-walk-in-at-the-counter)); the name; an email if they give one.
  The venue's waiver is ticked where it asks for one.
- **Paid, unpaid, checked in.** *Book & paid:* has one button per counter
  method (the method pressed, never assumed), and *Book unpaid* sends none;
  a booking that costs nothing offers no payment. Enter (or a phone
  keyboard's *Go*) in a field books nothing: a booking, paid or unpaid, is
  only ever a button pressed. Booking for today, *Check
  them in now* checks the booking in as it is made by the desk's own check-in.
- **The same request as the counter.** It sends the counter form's own
  `POST /api/bookings` for that choice (with an attempt key per choice of
  court, day, start and length, kept for *Try again*:
  [a booking sent twice](booking.md#a-booking-sent-twice)), so who may book,
  the price (the total shown is sent as `expectedTotal`; a changed price is
  said and booked at on the next press), the venue's policies and paying as it
  is booked are the counter's, unchanged. A refusal is said as the sheet's
  error with what was typed kept; no answer at all says it is not known
  whether it was booked and *Try again* sends the same attempt.
- **Afterwards.** The sheet closes; what was booked (code, court, time, paid
  by what or unpaid, checked in or why not) is shown above the list and said
  to a screen reader; the day is read again with the new booking picked out
  and scrolled to (`&found=`).
- **The full form for the rest.** A weekly booking, children or others taking
  part, several courts, extras, a promo code, a pass, a concession, a member's
  or resident's guest, a manager's booking outside the rules or past a policy,
  and lanes sold by the game or given on arrival are booked on the venue's
  page: the sheet's *Full booking form* opens it at the court, time, length and
  number of places picked (`court=&date=&start=&minutes=&places=&sport=&desk=1`),
  and it comes back to the day list as above. The name, number and email typed
  on the sheet go with it, never in its address: the link leaves them in this
  browser tab's session storage for that venue (`handOverDetails`,
  `src/components/CounterDesk.tsx`), and the counter form opened from the
  dashboard fills its empty fields with them and removes them as it reads them
  (`takeHandedDetails`; for another venue, or more than ten minutes later,
  nothing is filled and nothing is left). A venue's own customer offered by
  the lookup is carried only if staff tapped *Use*; nothing is assumed paid.

#### From the court schedule

A free cell's *Book this* on *Court schedule* opens the sheet on the schedule,
for that venue and day (the schedule's), with the cell's court (and so its
activity) and start chosen; the rest is the sheet as above: the lengths that
start allows, the number and the venue's customer on it, the server's price,
*Book & paid* by the method pressed or *Book unpaid*, *Check them in now* for
today. A time taken since the schedule was read is said, and the next free time
on that court is chosen; a court the sheet does not book (lanes sold by the
game or given on arrival, or nothing free there) is said, with *Full booking
form* at that court and time. Booked, the sheet closes; the schedule stays on
the same venue and day, with its fields (a block's reason, places out) as they
were, is read again, says what was booked (to a screen reader too), and picks
out the new booking's cell (ringed, brought into view only as far as needed)
with the focus on it. Closed without booking (*Escape*, *Close*), the focus
goes back to the cell it was opened from.

Tests: `tests/components/walk-in-sheet.test.tsx` (the same request as the
counter form, compared field by field; in view and focused; a refusal; a lost
answer; the day list after it), `tests/components/schedule-book-from-cell.test.tsx`
(the schedule's prefill, lengths and quote; booked and staying on the venue and
day, said and picked out; a time taken since; a court the sheet does not book;
the full form's address and the details handed over and taken once),
`tests/components/bookings-tab-day.test.tsx`,
`tests/components/front-desk-day.test.tsx` (*n*).

### Another guardian by invitation

A child the venue knows (their mother registered them, say) is brought by an
adult who is not on record as their guardian (their father). Staff never make
him a guardian from a name and a number: a phone number proves control of a
number, not authority over a child. Another guardian is a request
(`src/lib/guardian-requests.ts`; [ADR 0023](../architecture/decisions/0023-participants-apart-from-accounts.md)),
on the existing participant, never a second record of the same child:

1. **Started.** In the counter's *for somebody on this number*, staff choose
   *An adult not on record asks to become a guardian of a child we know?*,
   type the number of a guardian on record and choose the child among the
   participants the venue knows on that number (no browsing, no match on
   names). Or a manager, under *Participants: guardians and own logins*,
   chooses *Invite another adult as a guardian*. Staff give the adult's
   name, and optionally the email of their MySenam account, so that only
   that account may accept (`POST /api/admin/participants/[id]/guardians`;
   front desk or a manager, for a participant their venue knows; another
   venue's staff get *not found*). A guardian of the child can start one
   too, from their own people page (*Share with another guardian*).
2. **Invited.** The request comes with a single-use code (hashed, a week,
   `participant_invites`), shown to staff once, for the adult to accept
   signed in to their own MySenam account (making one if need be), with
   their own declared relationship and authority. The relationship is bound
   to that authenticated account, never to a typed number.
3. **Agreed.** A guardian's own code needs nothing more: giving it was their
   agreement. A request staff started waits (*pending*) until an existing
   guardian with an account agrees on their people page
   (`POST /api/my/people/requests`), or an existing guardian the venue
   recorded by name and number agrees through its staff, by a code sent to
   their number ([below](#guardians-without-an-account)), or a manager
   records an exception (below). An existing guardian may refuse, with a
   reason; the request is then closed and its code dead. The guardians who
   could agree are emailed that there is a request to answer, and those
   recorded by name and number are told as [below](#guardians-without-an-account)
   ([messaging](../integrations/messaging.md#guardian-notices)).
4. **Active.** Only then is the relationship made (`participant_guardians`,
   provenance `online`: the adult's own declaration, signed in), and the
   adult books, applies and sees the child as any guardian does. Their
   number then books for the child at the counter.
5. **Told.** The participant's other guardians with an account are emailed
   that a guardian was added and when, with a link to report a mistake
   ([messaging](../integrations/messaging.md#guardian-notices)).
6. **Corrected.** A guardian who reports it as a mistake (*Report a
   mistake* beside the change on their people page,
   `POST /api/my/people/report`) flags it for a manager, who keeps it,
   pauses it, or revokes it, each with a reason (below).

**A request grants nothing.** Until it is active the adult cannot book for
the child (online `GUARD_NOT_FOUND`, at the counter `PBK_NOT_GUARDIAN`),
apply for them, see their approval status or record, or give out codes; the
child is not among the people they manage; their people page and their data
export say only that a request is pending.

**The exception, narrowly.** A manager (or the platform owner), never front
desk, may complete a request without an existing guardian's agreement:
under *Participants*, *Record an exception* on the request, with a category
(a custody dispute; an existing guardian who cannot agree, because they
cannot be reached, have no MySenam account and no number a code reaches;
another safeguarding reason), a
reason in words, and a date within a year to look at it again
(`PATCH /api/admin/participants/[id]`, `exception`). It may also say the
other guardians are not to be told, only where safeguarding requires it.
It is recorded as an exception, never as proof of legal guardianship: the
relationship it makes is flagged for review, and an activity that asks for
a guardian's authority to be reviewed (`guardianCheck`,
[sign-offs](activities.md#sign-offs)) still asks. Recorded before the adult
accepts, it takes effect when they do. A manager may also close a request
still open, with a reason (`closeRequest`).

**Review.** *Show what needs review* lists the participants the venue knows
with a relationship flagged (reported as a mistake, made by an exception, or
made by the earlier counter shortcut, below) or paused
(`GET /api/admin/participants?review=1`, managers only). A manager pauses a
relationship (`suspendGuardian`: it acts for nobody, online or at the
counter, until kept or revoked; nothing it made is undone), keeps it
(`confirmGuardian`: the flag closed, a pause lifted) or revokes it
(`revokeGuardian`), each with a reason, in the participant's history and the
activity log. A participant no venue knows (a family's own record) is
reviewed by the platform owner.

**On record.** Who started the request (staff by name and venue, or the
guardian), which account accepted and its declaration, who agreed or who
made the exception and why, who refused or closed it, who paused, kept or
revoked: on the request (`guardian_requests`), the relationship, the
participant's history (`guardian.requested`, `guardian.request_accepted`,
`guardian.request_agreed`, `guardian.exception`, `guardian.added`,
`guardian.notified`, `guardian.reported`, `guardian.suspended`,
`guardian.confirmed`) and, for staff, the activity log
(`participant.guardian_requested`, `participant.guardian_exception`,
`participant.guardian_request_closed`, `participant.guardian_suspended`,
`participant.guardian_confirmed`, `participant.guardian_revoked`).

**Earlier relationships.** Until 27 October 2026 the counter could make an
adult a guardian at once, by name and number (front desk) or by account (a
manager), on a declaration typed by staff. That shortcut is gone. Migration
0152 keeps every relationship it made (nobody loses one they hold) but flags
each for a manager's review (`review_reason = 'counter-shortcut'`). The
branch had not been launched, so none is expected in production; the flag
covers any test or pilot install.

Tests: `tests/counter-guardians.test.ts` (a request started by front desk;
pending grants nothing, online, at the counter, in status, in the export;
the existing guardians asked, then told; agreement; refusal; a code bound
to one account; the exception a manager's only, before or after
acceptance, with the notice suppressed; delivery failing and the queue
down undo nothing; a reported mistake paused, kept and revoked; another
venue; no second participant; guardians sharing one number; races on
Postgres; the migration's flag), `tests/components/counter-guardian-picker.test.tsx`
and `tests/components/guardian-requests.test.tsx` (the screens).

### Guardians without an account

A walk-in family's child is often recorded with one parent by name and
number only (`createAtVenue`, above). That parent has no account, so they
can neither agree online, nor be emailed, nor sign in. A name and a number
grant nothing on their own: a number proves at most that whoever holds the
phone can read a message sent to it. So everything such a guardian does goes
through the venue's staff (front desk or a manager, for a participant their
venue knows; another venue's staff get *not found*), and is proved
(`src/lib/contact-guardians.ts`; `POST /api/admin/participants/[id]/contact-guardians`;
on screen under *Venues → Participants*, found by a guardian's number, front
desk included):

- **A code to the number recorded for them.** Staff send a one-time code
  (six digits, ten minutes, five tries) through the install's own
  phone-check delivery (SMS, or WhatsApp's authentication template), under
  the same limits as a customer's own codes (five a day to one number, the
  site's daily ceiling) and three an hour for one guardian. The message
  carries the code and the venue's name, never the child's name or anything
  about them, in the customer language staff choose for it on the screen
  (one the install offers, starting from the language the member of staff
  reads the site in, as the waiting-list counter form does; sent without
  one, through the API, it is in the install's first). The guardian reads it back, present or on the phone, and staff
  enter it. It is then, as asked: their **agreement** to a request for
  another adult to become a guardian (recorded on the request as
  `staff_assisted_phone_code`, with the member of staff who entered it and
  when; the relationship is made now if the adult has accepted, or when they
  do, provided that guardian still acts for the child then); their own
  **withdrawal** (their relationship ended for good, by them, history
  kept; the other guardians told); or a **check** that the number reaches
  them. Whichever, the number is then known to reach them
  (`contact_verified_at`). A code wrong, run out, used, or replaced by a
  newer one is refused, and nothing is done.
- **No phone messaging on this install.** No code can be sent; a manager
  (never front desk) may record that guardian's agreement given in person,
  with a reason (`staff_in_person`). It is recorded as such, never as proof
  of authority, and the relationship it makes is flagged for review
  (`in-person-agreement`) like an exception's. Where a code can be sent it
  is refused: the code is the way.
- **Registering later.** The guardian makes an account and proves on it the
  number the venue recorded (the ordinary phone check). That alone shows
  them nothing and grants nothing. With it, a single-use code (a week)
  staff give them in person (*Code to take it over with an account*), or
  one another guardian with an account gives from their people page (*Code
  for a guardian a venue recorded*), entered under *Have a code?* with their
  declaration of authority again, binds the account to the existing
  relationship: the same row (`claimed_at`, how, whose code), the name and
  number staff recorded kept as how it began; no new participant and no new
  relationship. The other guardians are told. A code from a guardian who
  has since stopped acting, or for a relationship since ended or paused, is
  void. Where the site cannot check phone numbers (no SMS or WhatsApp),
  nobody can prove the number, so neither code is offered or made
  (`GW5_NO_PHONE_CHECKS`) and the panel says why: staff invite the
  guardian's account as another guardian instead.
- **Told of changes.** When a guardian is added or ends, a request waits for
  agreement, or a guardian takes theirs over with an account, a guardian
  recorded by name and number is sent a WhatsApp notice only at a number a
  code has come back from, in the language of that code (kept when it comes
  back, `contact_locale`, migration 0198): the venue's name, what changed,
  and the venue's page to find its number, to ask at the counter or call;
  never the child's name or anything else about them
  ([guardian notices](../integrations/messaging.md#guardian-notices); its
  template is prepared but not yet submitted to Meta).
  Otherwise nothing is sent, and the venue that recorded them gets a task
  under *Needs attention* (front desk too): tell them, then *I have told
  them*, recorded with who.
- **Disputes.** Such a guardian may report another guardian's relationship
  as a mistake through staff, with their note; it is flagged for a manager
  exactly as a report from a guardian with an account. A manager pauses,
  keeps or revokes it.
- **Authority, on every path.** A guardian paused for a review, or whose
  relationship ended, acts for nobody: not online, not in a group booking,
  not at the counter or through the venue's API key on their number, and a
  waiting-list entry they made for the child is offered to nobody and
  dropped ([booking for somebody else](booking.md#booking-for-somebody-else)).
  A paused guardian agrees to nothing.

**A manager's reminders.** *Needs attention* tells a venue's managers each
day how many participants the venue knows have a relationship waiting for a
review (flagged, paused, or made by an exception whose date to look at it
again has come) and how many such dates have come; *Show what needs review*
lists them, and *Keep* records the review (it clears the date). The platform
owner sees the same across every venue, and *Everything waiting for review,
at every venue* lists the participants no venue knows as well (a family's
own records), acted on as the owner.

On record: each code sent (who, for what, never the code), each agreement,
withdrawal, check, claim, report and task closed, in the participant's
history (`guardian.code_sent`, `guardian.request_agreed`, `guardian.ended`,
`guardian.contact_verified`, `guardian.claimed`, `guardian.reported`,
`guardian.notified_contact`, `guardian.contact_told`,
`guardian.consent_lapsed`) and, for staff, the activity log
(`participant.guardian_code_sent`, `participant.guardian_agreed_by_code`,
`participant.guardian_agreed_in_person`, `participant.guardian_withdrawn`,
`participant.guardian_number_checked`, `participant.guardian_claim_code`,
`participant.guardian_reported`, `participant.guardian_told`).

Tests: `tests/guardian-contact.test.ts` (agreement by a code, the text
carrying nothing about the child; codes wrong, run out, replaced and over
the hourly limit; agreement before acceptance, and lapsing when that
guardian withdraws; the in-person agreement a manager's only and only
without phone messaging; a paused guardian; another venue; claiming with a
proved number and a staff code, or another guardian's code, neither alone;
notices and tasks; a report through staff; authority lost online, in a
group booking, at the counter, through the API key and on a waiting-list
offer; reminders; the platform owner's review; races on Postgres) and
`tests/components/contact-guardians.test.tsx` (the screens).

### Phone checks: recommended, not required

Checking a customer's phone number by a one-time code
([authentication](../architecture/authentication.md)) is what lets a number
count by itself: a resident or member on a members-only or private venue's
list books online from their own account
([who a venue is for](booking.md#who-a-venue-is-for-public-members-only-private)),
a resident's guest proves their number, and a guardian recorded by name and
number takes the relationship over with an account (above). An install
without them (no WhatsApp or SMS provider set up) still works, through
staff: they link each resident's or member's account to their entry, a guest
counts once invited with their account email or linked, anyone not linked is
booked at the counter on staff's word, a code still goes to a guardian's
recorded number where SMS or WhatsApp can send one, and otherwise a manager
records an agreement given in person, flagged for review. Nothing is
bypassed: a typed number still lets nobody in.

Where a venue relies on numbers, its staff are told so plainly
(`src/components/admin/PhoneCheckAdvice.tsx`, staff phrases `lo6.pc.*`):

- *Venues & staff → Who it is for*, once *Members only* or *Private* is
  chosen: without phone checks, what they would enable, what happens without
  them, and the recommendation to ask whoever runs the site to switch them
  on (WhatsApp or an SMS provider set up); with them, one line saying they
  are on. A public venue is told nothing.
- *Venues → Participants*, after a look-up, where phone checks are off: that
  a guardian recorded by name and number cannot take the relationship over
  with an account (invite their account instead), what staff do without
  codes, and the same recommendation.

This is advice, not a setting: nothing is switched on, no paid provider is
chosen, and the rules above (an entry counts only for a linked account or a
proved number; a claim needs a proved number and a code) are unchanged.
Tests: `tests/components/phone-check-advice.test.tsx` (the notice by access
mode and phone-check setting, in the staff language).

### The day list

The Bookings tab lists the day's bookings in time order (at the same time,
by venue and court), as a table from 1,100 px wide and as cards below that
(a 1,024 px laptop gets the cards, so nothing is cut off), with the day's
expected, collected and outstanding money on any other day than today (today
has [Today](#today) above it instead). Filters narrow it to bookings still unpaid, those not yet checked in,
one court, or (for staff of several venues) one venue, saying how many of
the day's are shown. The filters are kept in the address (`&unpaid=1`,
`&notin=1`, `&court=`), so changing tab and coming back, a reload or Back
finds them as they were; a court kept from another day or venue with no
booking on this list filters nothing. A booking picked out (a search, a
schedule cell's *Open in day list*, a line of *Today*) that a kept filter
would hide takes those filters off, once, so it is never picked out of
sight. The venue is the dashboard's one venue
([below](#the-staff-dashboard-its-place-keeping-up-its-fields)): a venue
chosen here is every screen's, and one chosen on any screen is this list's.
*All venues* is the list's own (`&venues=all`), kept across tabs until a
venue is chosen anywhere; where nobody has chosen one, the list shows every
venue. The venue column appears only when more than one venue
is shown. On the table each booking's actions (move, change time, correct
details, cancel, cancel or move the weeks of its series, open the
customer's credit and passes, block the number) are in one
*Actions* menu, so nothing is cut off at laptop width; the cards keep them
as buttons. *Open in Credit & passes* (the tab by its name on the account's
tab bar) opens that tab at the booking's venue with the customer's number
already looked up for their credit and found in the passes list, so it is
not typed again. The number is handed over in memory and never put in the
address, where the browser's history, a link copied from it or a log in
front of the app would keep it; Back returns to the day list as it was
(`openCreditFor`, `components/admin/place.tsx`;
`tests/components/day-list-kept.test.tsx`). *Print day sheet* prints the list alone, as a table without its
actions or the dashboard around it. Money handed back at the counter that
day for cancelled bookings is listed above it for the till
([cancelling a booking paid at the counter](payments-and-credit.md#cancelling-a-booking-paid-at-the-counter)),
and above that every counter payment still owed back on a booking the venue
cancelled, each with a button to hand it back or give it as credit
([owed back after the venue cancels](payments-and-credit.md#owed-back-after-the-venue-cancels)).
A weekly series is moved as a whole with *Move the series*
([moving a weekly series](booking.md#moving-a-weekly-series)).

- **Finding a booking.** The search box takes a code, an email, part of a
  name, or a phone number however typed, or five digits or more of one
  (`searchBookings`: `+60 12…` is read as `012…`), over this venue's bookings
  from 90 days back to 90 ahead: today's first, then the days to come
  soonest first, then those gone by. Choosing a result opens its day with it
  picked out; Enter again on a search that found one booking opens it.
- **Keys.** */* puts the cursor in the search box and *n* starts a new
  booking, never while typing in a field or with a modifier key held.
- **The booking the address names** (`&found=CODE`, from a search, a
  schedule cell or the counter form) is picked out and scrolled to once the
  day's list has it, on the card or the row.
- **Beside the booking.** A refusal met by a booking's own control (check in,
  paid, move, extend, a paper waiver, an account…) is said in that booking's
  card and under its row, not above the list; anything else (the day not
  loading, a panel above the list) is said above it. A refusal stays when the
  list reads itself again (every minute, back on the tab, another panel's
  change): it goes when staff act again or dismiss it (✕), and a day that
  could not be read goes once it is read. The venue's note is written, and a lapsed member admitted
  or not, in the row too ([above](#check-in-and-live-crowd-levels)), never in
  a browser prompt.
- **A panel opened from a booking is in view.** *Move*, *Change time*,
  *Correct details*, *Cancel booking*, handing kit over or taking it back, and
  the series' panels scroll into view at
  their top and take the keyboard's focus as they open, at 1,024 × 768 and on
  a phone alike; *Escape* closes them and focus goes back to the button that
  opened them (`components/admin/FocusPanel.tsx`).
- **Recording… while it is recorded.** *Paid*, *Check in*, *No-show* and a
  participant's check-in show *Recording…*, disabled, until the answer is
  back and the list read again, so a second press does nothing twice.
- **Controls are 32 px high** (the filters' tick boxes 20 px in a 32 px row);
  the actions column's heading is there for a screen reader only; the day
  is written out in words beside the date field; *Scan to check in* is the
  primary button.

Tests: `tests/components/bookings-tab-day.test.tsx`,
`tests/components/today-overview.test.tsx` (panels in view, *Recording…*),
`tests/components/bookings-tab.test.tsx` (the 1,100 px breakpoint),
`tests/components/front-desk-day.test.tsx`,
`tests/components/owed-series-move.test.tsx`, the order in
`tests/series-moves.test.ts`, and the search in `tests/counter-lookup.test.ts`.

### Today

The dashboard opens on the day list for every role, and on today's date the
list starts with *Today* (`components/admin/TodayOverview.tsx`), in three
parts:

- **Needs a decision:** one line for each queue with something waiting in it,
  and none for a queue that is empty, each a button to the rows it counts that
  brings them into view and focuses them: approvals waiting, approvals' and
  memberships' flags, players' requests to move a game, safety flags,
  competitions needing the organiser, private hire enquiries, company accounts
  overdue, counter money owed back and money owed back after the venue
  cancelled, further down the same screen; and, for a manager, players'
  answers to no-show marks (the panel under the day's work, unfolded), and
  payments to check and refunds overdue, which open Venue details on their
  venue at *Online payments* (one line a venue, named where several have some).
  For the platform owner, venues waiting to go live (`applicationsWaiting` in
  the attention data, counted for the owner only), which opens the venue
  applications on Venue details.
  A queue only a manager works (`noShowMarks`, `onlinePayments` in
  `STAFF_ACTIONS`, `lib/roles.ts`) has no line for front desk. A line that
  opens another tab asks first where a form holds unsaved edits.
- **Needs action now:** bookings starting within two hours and still unpaid,
  players not checked in a quarter of an hour after their start (classes
  aside) and hired kit overdue back, each booking a link that picks it out in
  the list (an unpaid one with what is still due, the price less what was
  paid towards it already, as its chip in the list says). Five of each show,
  then *and n more*, a button: for the unpaid it ticks the list's *unpaid*
  filter, for those not checked in its *not checked in* filter (the other
  filters taken off, every court and venue), and brings the filters into
  view with the focus on them; for kit it goes to *Kit still out*.
- **The day in numbers:** bookings, expected, collected and outstanding.

*Book a walk-in* in its heading opens the staff booking sheet under it
([a walk-in from the day list](#a-walk-in-from-the-day-list)); *Cash-up*
beside it opens Customers & sales at the day's cash-up, for either role. With nothing to
decide or do it says so. The counts come from the panels
below as they read themselves (the attention panel, the approvals queue and
flags, the owed refunds), so *Today* makes no request of its own beyond the
day list's. Another day shows the day's counts as before, with *Back to
today*. While the day list's script arrives, and while the day is read, its
place is kept by an empty *Today* of the same parts (its heading, the places
of *Cash-up* and *Book a walk-in* and the four figures), so the list below does not move when
it comes (`TodayPlaceholder`; layout shift not yet measured again, B137).

A live venue's set-up checklist is one line above the list on this tab only
(its title, the steps left and *Show*), open on request; a draft venue keeps
it whole on every tab. Its steps, and which are needed and done, are the venue
guide's setup plan's own ([one list of setup steps](venue-guide.md#the-checklist-and-the-journey)):
where money is taken online it keeps *Review your cancellation and refund terms*
among the steps left until a manager records the review in the guide. Its
optional step *What the counter sells* is done once
the venue sells a pass or membership; the Customers & sales screen says,
when there is nothing to sell, that a manager adds it (or, to a manager,
where). Its optional step *Fill in the public holidays* is done once
holidays to come are on the venue's list; it fills them in for the state the
venue's address names, where it names one ([public holidays](pricing.md#public-holidays)).
*Your booking link* is on Venue details, not above the day list, but in the
first 30 days after a venue goes live *Today* shows *You're live* with the
same card (copy the link, *Share on WhatsApp*, the QR poster) until *Got it*
puts it away; that is kept in the browser only, so another browser shows it
again (`components/admin/YouAreLive.tsx`).

Tests: `tests/components/today-overview.test.tsx`,
`tests/components/today-queues.test.tsx` (queues on other tabs, the desk, the cash-up),
`tests/components/setup-checklist.test.tsx`,
`tests/setup-plan-agreement.test.ts`, `tests/applications-on-today.test.ts`,
`tests/components/you-are-live.test.tsx`.

### More time on a booking

*Extend* on a booking by time offers **+30 min** and **+60 min** while the
court is free after it, checked in or not (`GET`/`POST
/api/admin/bookings/extend`, `extendBooking` in `src/lib/store.ts`). Each
answers first with the new end, the price added and whether the booking is
paid, nothing kept; staff then say how it is settled. Front desk and
managers alike; customers cannot extend a booking themselves.

Before anything is added, the panel shows what it does to the money
(`breakdown`): the total before, what is paid so far and how (a deposit
online, shares paid by other players, the counter method, or the account),
the time added with its lights, the new total, and what is still to pay, to
take now, or goes on the account's next invoice. Nothing is taken unless
staff press a method; nothing is taken automatically.

- **Held as any booking is.** The booking is held on from where it ends under
  the claims, in one transaction with the new price: the next booking, a
  block, a class, a buffer kept free and the venue's setup and cleaning time
  refuse it (`EXTEND_TAKEN`) as the database refuses any booking. The court's
  rules for the new length, its hours, the clocks changing and a launch or
  tide window refuse it as they refuse a booking (`MAX_HOURS`,
  `HOURS_OUTSIDE_OPENING`…); nobody overrides them here, the front desk and
  managers alike. Somebody qualified must be on shift for the longer session
  where the activity asks for it. A paid booking passes every one of these
  checks too.
- **Priced by the booking's own quote**: the whole new span less the span it
  had, by the court's pricing on its day as it is now (peak hours, a member's
  rate for its number, per player), without the discounts already on the
  booking, as *Add a game* prices a game. *As it is now* means the rates,
  the court's own peak hours and its lights fee in force on the booking's
  date as set when the time is added, a change scheduled from a date
  included ([prices from a date](pricing.md#prices-from-a-date)): the booking
  keeps the price it was sold at, and only the time added takes the newer
  rules. An overnight booking goes by its own date (the day it starts). The
  lights in the time added are added to the booking's lights, or shown as a
  line of their own on a paid extension's receipt.
- **Nothing paid towards it yet**: the price is added to what is still to
  pay (*Add to what is owed*), or *paid now:* marks the booking paid by the
  method pressed, as *unpaid → method* does.
- **Part-paid** (a deposit paid online, or shares paid by friends or an
  opponent; the owner's brief of 12 December 2026): what was paid stays as it
  is, on its own receipts, and the time added goes on what is still to pay:
  the booking's price rises by it and its shares paid do not change, so only
  the booker's remainder grows (a friend's or opponent's share is a fixed
  amount). Nothing is taken: *Add to what is owed* leaves it to pay as before,
  or *take the rest now (RM…) by:* marks the booking paid by the method
  pressed, the rest (time added included) taken as any counter payment is
  and in the cash-up then. Its receipt shows the whole time, its lights and
  the deposit and shares as lines of their own. A booking held for a payment
  online, or with a payment page open, is still refused (`EXTEND_SETTLED`).
- **On a company or school account**, not yet invoiced: the time added goes
  on the booking's price, so on the account's next invoice with the booking,
  invoiced once the existing way ([accounts](payments-and-credit.md#company-and-school-accounts)).
  Nothing is taken at the counter (`EXTEND_ACCOUNT_COUNTER` with a method).
  Refused, saying why: once the booking is on an invoice (an issued invoice
  never changes; `EXTEND_ACCOUNT_INVOICED`, and the button is not shown),
  the account closed (`EXTEND_ACCOUNT_CLOSED`), past its credit limit with
  the time added (`EXTEND_ACCOUNT_LIMIT`), or with an invoice overdue past the
  venue's block (`EXTEND_ACCOUNT_OVERDUE`; there is no override here, so a
  manager books the extra time as a booking of its own with a reason). A
  booking on an account marked paid at the counter before it was invoiced is
  extended as a paid booking.
- **Paid in full** (at the counter, online, with credit or a pass; decided
  22 November 2026): the booking's own price and receipt stay as they were
  sold (its receipt keeps the time it was sold for), and the time added is a
  sale of its own. Staff take the difference by the counter method they
  press (*take the difference by:* cash, QR, transfer or card; none is
  preselected, and the time is added only once one is pressed:
  `EXTEND_PAID_METHOD` without one). It is recorded with who took it
  (`booking_extensions`, migration 0360; `src/lib/booking-extensions.ts`) and
  sold on a receipt of its own (`booking-extension:<id>`, by that method and
  the member of staff), as a dearer coach's difference is
  ([payments](payments-and-credit.md#refunds-for-a-cheaper-coach)). Lights
  in the time added are a line of their own on that receipt (*Lights from
  7:00 PM*, kept with the extension: migration 0403) and count in the period
  report's lights ([lights](pricing.md#lights)). Time added at no extra price
  is added with nothing to take and no receipt.
- **In the figures as the money it is**: the day list shows *+30 min: RM15
  by QR* beside the booking, and the day's expected and collected figures
  count it (`GET /api/admin/bookings`); the receipt is in the sales journal
  under the booking's heading (*Court hire*), so in the cash-up by its own
  method, the accounting export and the push to Xero, and in the period
  report's collected figure by that method
  ([reporting](reporting.md)).
- **Cancelled later**, it goes back with the booking by the rules of the
  booking's own counter payment ([cancelling a booking paid at the counter](payments-and-credit.md#cancelling-a-booking-paid-at-the-counter)):
  its receipt credited by the same share (all of it, or what is left after
  the venue's late share), on a credit note of its own. Staff cancelling at
  the desk see it in what goes back and hand it back by the method it was
  taken (a payout naming it, in that day's cash-up), or as stored credit
  where they chose so; a customer's own cancellation or the venue's (a closed
  day, an outage, a rain-out, the API) writes it on the list of counter money
  owed back, a row of its own by its method, settled there as the booking's
  own row is.
- **Refused**: held for payment online or with a payment page open
  (`EXTEND_SETTLED`), and an account booking as above. A class, a lesson (its coach's time) and a booking whose open game has
  players are not extended here (`EXTEND_NOT_HERE`); a booking by the game
  takes *Add a game* ([booking](booking.md#by-the-game-and-a-lane-given-on-arrival)).
- **Two at once**: the time and its price are added under the booking's row
  lock and checked against what was read, so two extensions pressed together
  add their time and price consistently, or the second is refused
  (`RESCHEDULE_CHANGED` or `EXTEND_TAKEN`); never the time once and the price
  twice.
- In the activity log as `booking.extended` (minutes, the new end, the price
  added and its lights; for a paid booking the method and the receipt; for a
  part-paid one the totals before and after, what was paid and what is still
  to pay; for an account one the account and the totals).

Tests: `tests/booking-extensions.test.ts`, `tests/paid-booking-extensions.test.ts`,
`tests/part-paid-account-extensions.test.ts`, `tests/components/front-desk-day.test.tsx`.

### Correcting a booking's details

Staff (front desk too) put right a booking's name, phone number or email
with *Correct details* (`PATCH /api/admin/bookings`,
`src/lib/booking-corrections.ts`): a name spelt wrong, a mistyped number
that confirmations, reminders and offers would otherwise go to. On a weekly
series or a group booking they may correct every week or court of it that
still carries the details being corrected; a week since put in somebody
else's details keeps them. Bookings are chosen by the series or group, never
because another booking's details match.

- **A new number is asked what booking on it at the counter would be**
  ([the same policies on every path](booking.md#the-same-policies-on-every-path),
  `policyCheck` on the counter's path, for the dates still to come): who may
  book a members-only or private venue, the house rules, the guest limit, a
  blocked number, no-show strikes and the unpaid-bookings limit, a booking
  already paid counting as paid at the counter. A refusal is said as the
  counter says it (`R9_DESK_…`), and a manager may override what the venue
  lets its managers override, with a reason, recorded with the booking as
  any override is ([manager overrides](booking.md#manager-overrides)). A
  name or email alone asks nothing.
- **A correction, not a change of customer.** The account it was made from,
  its payments and the receipts and credit notes already issued stay as they
  are; what is drawn from the booking afresh (its receipt, reminders, the
  door) uses the corrected details.
- **Erasure and the log.** A booking whose customer asked to be forgotten is
  not given details back. The activity log keeps who corrected what
  (`booking.details_corrected`): the name before and after, as it already
  names customers; a number only by its last four digits; an email by its
  first letter and domain.

Tests: `tests/booking-corrections.test.ts`.

### Self-service check-in

Every booking carries a random 128-bit `check_in_token`, separate from the short
booking code (codes are printed on receipts and are far easier to guess). The
booking confirmation, `/account` and the `/my-booking` lookup each show a QR
code encoding `/checkin/<token>`; scanning it checks that booking in and shows
a confirmation, so arrivals do not depend on a staff member pressing a button.

Check-in — by QR or at the desk — is only open from
`CHECK_IN_OPENS_MINUTES_BEFORE` (60) minutes before the slot until it ends.
Without that window an early scan would count toward the live headcount for the
rest of the day.

Scanning the code never admits somebody to a members-only session whose
membership no longer covers its date: it is refused with the reason, and they
check in at the desk, where staff decide (above;
`MV6_CHECKIN_ENDED`, `MV6_CHECKIN_CANCELLED`, `MV6_CHECKIN_NONE`). Nor does it
for a number the venue has refused (`FX9_DOOR_BLOCKED`, "see the venue"). Nor does
the desk: a number the venue refuses is checked in by nobody, so the desk's check-in,
a lane given on arrival (the booking is not moved), marking a person arrived and handing
kit over are refused too (`SEC_CHECKIN_BLOCKED`, "a manager can lift the refusal, with a
reason"), and there is no override ([ADR 0064](../architecture/decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md),
owner decision DEC-40; the booking is left for a manager to decide,
[below](#bookings-that-need-a-decision)).

### Self check-in is not verified attendance

One `check_ins` row used to serve the headcount, the strikes and "attendance
taken", so a tap on a link on a phone cleared a no-show the desk had recorded,
froze a class move and made a lesson count as held for the coach's pay
([ADR 0058](../architecture/decisions/0058-safety-and-access-after-a-booking-is-made.md)).
The row now says who recorded the arrival (`check_ins.source`): `desk` (the
default, and every row from before: verified), `self` (the QR link), `door`
(a door code revealed) or `device` (the venue's own door or turnstile let them in,
[below](#doors-and-turnstiles)). A `self`, `door` or `device` arrival counts for **the headcount**
and is **visible to staff** (the Attendance chip reads *Self check-in 10:05 ·
Confirm*; the class roster *self check-in · confirm*), and is **verified
attendance only once staff confirm it**, by one tap: the same *Check in* call
at the desk (a booking already checked in by the customer is confirmed, not
refused), kit handed over, or somebody marked arrived in the register. Who
confirmed and when is kept (`confirmed_by_name`, `confirmed_at`) and logged
(`checkin.confirmed`). Until confirmed it:

- **does not clear a no-show** the desk recorded (and staff may still mark a
  no-show after a remote tap; once they confirmed the arrival they cannot, and
  confirming clears the mark);
- **does not freeze a class move** (`CLSA_MOVE_ATTENDANCE` counts verified
  attendance only: [moving a class](programmes.md#moving-a-class));
- **does not count as having played** for a [review](discovery.md#reviews) of an
  unpaid, priced booking; and, because the no-show flag is still the one "did
  not come" signal, the coach's payout, review requests and loyalty read as
  they did.

It does matter to **cancelling** ([ADR 0069](../architecture/decisions/0069-the-terms-a-booking-was-sold-on-govern-it-arrival-goes-to-staff-and-edits-meet-bookings-in-one-transaction.md),
the owner's principle DEC-45): a customer who has checked themselves in, or
whom the desk has checked in, cannot cancel and be refunded online while the
court is in use (`CANCEL_AFTER_ARRIVAL`; ask the staff), whereas a door code
only shown on their phone is not a reason to refuse or to take a refund. Staff
cancel from the counter, on the record, whatever was given
([cancelling after the customer has arrived](booking.md#cancelling-after-the-customer-has-arrived)).

### Scanning a customer's QR code

*Scan to check in*, beside the search on the Bookings tab, opens the
phone's or tablet's camera on the desk's own check-in
([ADR 0097](../architecture/decisions/0097-passes-chosen-staff-scan-check-in-posters.md);
`src/components/admin/QrCheckIn.tsx`). Staff point it at the QR code on a
customer's booking (the same code the customer could scan themselves,
[above](#self-service-check-in)); the booking is checked in as soon as it is
read, and the camera stays on for the next customer. Where the browser has no
camera, or it is not allowed, the booking code is typed instead; that is the
same check-in. The camera works on a secure page only (HTTPS) and is allowed
on the staff dashboard alone ([security](../architecture/security.md#response-headers)).
The code is read by the browser's own detector where it has one, else by
jsQR, loaded only once the camera starts (`src/lib/qr-detect.ts`, which the
counter form's *Scan QR code* for a counter code uses too).

It is one request, `POST /api/admin/check-in` with the code's `token` (or a
typed `code`) and `via` (`scan` or `code`), and the same rules as *check in*
on a booking's row: this member of staff's venue only, the
[window](#self-service-check-in), a cancelled booking or a refused number
refused with the reason, a membership that no longer covers the session to
decide on (*Admit and check in*, with the reason kept), and a customer's own
check-in confirmed. Nothing has to be paid to check in, as at the desk: what
is still to pay is shown (the price less what was paid towards it already,
`sharesPaid` in the answer), and taken there by the method staff press, with
the amount shown sent as *unpaid → method* sends it, so one paid towards since
is refused with what is due now ([the amount the desk was shown](#check-in-and-live-crowd-levels)). What staff see after each customer:

- **Checked in**, in the lime accent, with whose booking, where and when;
- **Already checked in**, in blue, with when, how and by whom; nothing
  changes, however many times it is scanned;
- **Not checked in**, in red, with why (too early, cancelled, another
  venue's booking, a code that is not a booking's, the venue's
  [poster](#the-self-check-in-poster) in place of the customer's code, or a
  customer's [counter code](pricing.md#a-first-time-code-at-the-counter) for a
  first-time offer, which goes on the booking form instead).

The same code is read again only once it has been out of view for four
seconds (until then it is the same customer still holding up their phone),
and nothing is read while one is being checked, so the next customer can step up at once. Two scans at once check in
once (the second is *Already checked in*). Every desk check-in keeps who made
it (`check_ins.checked_in_by_admin_id`, `checked_in_by_name`, migration 0388);
the scanner also keeps how (`verified_via`) and logs `checkin.verified`.
Tested: `tests/qr-check-in.test.ts` (the route: token and typed code, another
venue's staff and nobody signed in refused, the window, a cancelled booking,
two scans at once, a self check-in confirmed, the record and the log) and
`tests/components/qr-check-in.test.tsx` (no camera, a typed code, payment,
in already, refusals, the membership warning, every staff language).

## Entry with no set time

A climbing wall, a bouldering room or a gym floor can let people in as they
come, with no booked time, while it has room (`src/lib/entries.ts`, migration
0266). It is a booking rule like the rest
([booking rules](booking.md#booking-rules-starts-lengths-buffers)), set at any
level (the venue, an activity there, one resource), and acts only on a
resource with places that is not run as classes only. It is **off on every
resource** until the venue turns it on: the catalogue marks climbing,
bouldering and a gym as usually sold this way (`entrySuited`), and the
booking-rules editor and the setup journey offer it for them, but nothing is
switched on for a venue by itself. Once on, search finds the venue for the
day alone, with no time to choose
([walk in or a time](discovery.md#walk-in-or-a-time-and-how-many)).

The settings, under *Courts* → booking rules → *Entry with no set time*:

| Setting | Means |
| ------- | ----- |
| Entry without booking | On: the resource admits people with no set time. Off (the default): by booking only |
| Walk-in price at the desk | What one entry costs at the counter. Blank: no walk-in is sold, only members and pass holders come in |
| Longest stay | Minutes an entry counts for (30 to 1440; 240 unless set). After it the entry stops counting by itself |
| Customers check themselves in | Somebody whose membership, pass or day pass admits them may let themself in by the resource's check-in page; otherwise only the desk admits |

**Booked sessions keep their places.** Bookings, classes, blocks and outages
on the resource are made and claimed as ever, and the database still refuses
an overbooking of them ([ADR 0010](../architecture/decisions/0010-interval-booking.md)).
An entry is not a claim: it is a row per person (`entries`), open from
admission until checked out or until its longest stay passes. Somebody is let
in only while the open entries and the places held now by claims overlapping
this moment are fewer than the resource's places, so an entry never takes a
place a booking holds. That is decided under the resource's lock (the
advisory lock claims on it take, then its row), so two admissions at once
never both take the last place (`tests/entries.test.ts`, also on Postgres). A
booking made for now is not refused for people already in on entry: the
venue's sessions keep their places, and the floor can briefly hold more than
its places until somebody leaves.

**What lets somebody in.**

- A **membership** whose plan admits with no booking (*Credit* → membership
  plans → *Members come in without a booking*; anywhere in the business, or,
  through the plan's `admitsEntrySport`, only where a resource offers one
  activity). It covers whom the membership covers on the day: the holder by
  their number, a participant on their own or a family membership naming
  them; never suspended, ended or cancelled
  ([what a benefit applies to](pricing.md#what-a-benefit-applies-to)).
- A **pass**: each admission spends one entry, by the pass's scope. One
  person's pass admits only its person; a pass for a booking or for each
  place admits anybody its holder's number brings, one entry each; a pass for
  a resource hired whole, a lesson pack or a time pass admits nobody.
- A **day pass**: one entry for one person that, once used, admits them again
  all that day (the venue's date of its first use) and on no other
  ([day passes](pricing.md#day-passes)).
- A **travel visit**, for a member of another venue on a trip, where both
  venues take part ([travel visits](#travel-visits)).
- At the desk only, a **walk-in** at the resource's price: sold as a counter
  sale with its receipt ([selling at the counter](pricing.md#selling-at-the-counter)),
  how it was paid asked as any counter sale asks (none chosen to begin with:
  *Admit* says to choose one first; `tests/components/travel-visits-desk.test.tsx`).
  A price of nothing admits for free, with no sale.

**What every admission asks**, as a booking asks it of that person: the venue
open; the number not on the venue's refused list; who the venue is for
(members only, or its private list); the venue's waiver, agreed for
themself or, for a child, by the guardian (at the desk *Agreed to the
waiver on paper just now* records it, as a booking's agreement is); the
activity's sign-off or certification (a belay check on a climbing wall); and
a participant only as themself, under a live guardian's number
([booking for somebody else](booking.md#booking-for-somebody-else)). Ages and
guardians' agreement are as declared, never verified. The same person is not
let in twice at once on one resource.

**At the desk.** The Bookings tab shows *Entry without booking* at a venue
with a resource taking entries: each resource's places taken (on entry, and
held by bookings now), a search by phone number that lists what lets that
person in (and each participant the venue knows on the number, each with
their own), *Admit*, and everybody in now with *Check out*. Admitting and
checking out are logged (`entry.admitted`, `entry.checked_out`).

**Letting yourself in.** Where the resource allows it, its page
`/checkin/entry/<court>` (linked from the venue's page; staff print it as a
[poster](#the-self-check-in-poster)) lets a signed-in customer check themself in on their
own membership (on their proved number), pass or day pass. Nothing is paid
there, and only the account holder is let in that way: a child is let in at
the desk. Where the venue has a waiver they have not agreed to as it stands,
the page asks with the same box the booking form uses, the waiver a tap away
(`WaiverTick`), and every way in waits for it, saying why; with nothing on the
account that lets them in, it links to the venue's passes
(`tests/components/entry-check-in.test.tsx`). Where the resource does not allow it, the page says to go to the
desk (`NBK_SELF_OFF`). At a time nobody is on the counter (the venue's
[staffed times](#resources-nobody-is-standing-next-to)), the customer must also
have been [inducted](#inductions) at the venue, as the door code asks
(`NBK_INDUCTION`; the team's decision of 23 November 2026,
[ADR 0090](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md)):
nobody is there to show a stranger round. The desk is somebody standing there and is
not asked. A venue's own door or turnstile lets them in by exactly these rules
([doors and turnstiles](#doors-and-turnstiles)).

**Out of staffed hours, only with an induction** (decided 23 November 2026,
under the owner's delegation to the team). While nobody is behind the
counter by the venue's staffed times, judged at the minute of the check-in as
the door code judges a booking ([how a time is judged
staffed](#resources-nobody-is-standing-next-to); a minute after midnight
counts as staffed where a window running past midnight still covers it),
somebody letting themself in must hold their own current
[induction](#inductions) at the venue, the same check the door code makes
for the customer's own place (`customerInducted`). Without one they are
refused, with nothing spent: *Nobody is on the counter now. Before letting
yourself in at these hours you need a one-off run-through at the desk: drop in
while the counter is open* (`NBK_INDUCTION`), by the self check-in page or a
venue's door alike ([doors](../integrations/external-api.md)). This
asks the venue's staffed times, whether or not the resource is marked
unmanned. Staffed hours are unchanged, and so is admission at the desk,
where staff are present whatever the venue's hours say. MySenam still gives
no door code for entry with no set time; a venue's own door may ask MySenam
instead, on the customer's personal entry code ([ADR 0090](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md)).

**Customers see**, on the venue's page, *No booking needed* for each such
resource: the walk-in price (or that entry is with a membership or pass), the
plans that admit and the passes and day passes the venue sells for it, and
how full it is now as a level (quiet, filling up, busy, full), never who is
there. The live crowd level above and the occupancy grid
([reporting](reporting.md)) count entries.

**Leaving.** Most people leave without telling the desk, so the longest stay is
the backstop: an entry past it no longer counts, whether or not anybody
closes it. The scheduler later closes such entries as having ended then
(`closeEndedEntries`); nothing depends on it running.

**Money.** A walk-in is a counter sale, receipted, in the day's takings, the
cash-up, the sales journal and MyInvois consolidation as counter sales are.
Day passes and passes are sold, refunded and accounted as passes are. An
entry on a membership or a pass moves no money.

**Through the API, only by a door.** `GET /api/v1/venue` and the MCP server's
`my_venue` say which courts take entries (read only). A venue's own door or
turnstile, with a key of its own, lets people in and out by the self check-in's
rules ([doors and turnstiles](#doors-and-turnstiles)); no other key or MCP tool
admits anybody.

Entries are kept as long as arrivals at the desk
([privacy](../architecture/privacy.md)), included in a venue's export of a
customer's data, and an erased account's entries lose its name and number.

Tested: `tests/entries.test.ts` (off by default and unchanged where off;
membership, pass, day pass and walk-in; capacity with a booking holding
places now; concurrent admissions for the last places, also on Postgres; the
longest stay; check-out; waiver, sign-off, refused number, members only,
guardian; a child as themself; self check-in only where allowed and only on
the account's own; out of staffed hours only with the person's own induction,
the desk unchanged; a day pass bought online and then used; the venue page's
level without names; live occupancy and the grid; the activity log; the
venue API; the guide) and `tests/entry-devices.test.ts` (the induction when
nobody is on the counter, asked by the page and a door alike, not by the desk).

### The self check-in poster

A resource that lets customers check themselves in has a poster to print and
put up beside it (`/checkin/entry/<court>/poster`, linked as *Print the self
check-in poster* under *Entry without booking*;
[ADR 0097](../architecture/decisions/0097-passes-chosen-staff-scan-check-in-posters.md)).
It carries the QR code of the resource's check-in page on the venue's
storefront domain, the address to type where a camera will not read it, the
three steps (scan, sign in, choose a membership or pass), *No booking needed*,
and that checking in there records the customer's own arrival. It is in
English with one more of the site's languages under it (Malay unless another
is chosen, or English alone), on A4 or A5, in the storefront's blue with the
lime accent.

It carries nothing of anybody's: no customer, booking, token or staff
credential, the same code for everybody. So it proves nobody was there: a
check-in made from it is the customer's own (`entries.channel` `self`), shown
to the desk as *self*, and never taken for one the desk saw, as with any
[self check-in](#self-check-in-is-not-verified-attendance). Where the booking
rules do not let customers check themselves in on the resource, the poster
has no code and says to check in at the desk (`NBK_SELF_OFF`); a resource
that takes no entries has no poster. Tested: `tests/checkin-poster.test.tsx`.

### Travel visits

Independent venues can let one another's members in while they are away
from home, a few days a month, with no money between them
(`src/lib/travel-visits.ts`, migration 0352,
[ADR 0087](../architecture/decisions/0087-travel-visits-between-venues.md)).
It is **off for every venue**. A manager turns it on under the Bookings tab's
*Entry without booking* → *Travel visits* with one number: how many days a
month each visitor may come in (1 to 8; 4 offered). Turned on, the venue lets
in members of the other venues that have it on, and its own members may visit
them. A venue needs its place set on the map to take part, and a private
venue cannot take part at all: as host or as home, it counts for nothing while
it is private, whatever number it had. Turning it off takes effect at once and
owes nobody anything.

**Who comes in.** Somebody themself, never a child or other participant, on
their own membership at another venue taking part, of another business (a
business's own branches already honour it): active, not suspended, on a plan
that lets them in with no booking, for this resource's activity, as the term
was sold. Online, only on the account's proved number. The host must be at
least 50 km from every branch of the home business whose place is set:
it is for a trip, not a second gym an easy drive away.

**How many.** A day with a travel visit at a host's business is one visit,
however often, and at however many of its branches, they come in that day.
A business gives each visitor one allowance: the days are counted across all
its branches in the calendar month, and the admitting branch's own number caps
them (a branch allowing 2 refuses a visitor who has spent 2 days at its
sister branch; one allowing 3 lets them in a third day). The count is taken
under a lock on the business and the number, so two admissions at once, at one
branch or two, never both take the last. Past it, they are refused
(`NBK_TRAVEL_USED`) and a walk-in is still sold as ever. One of the host's own
memberships, passes or day passes comes first: the desk and the check-in page
offer a travel visit only where none of the host's own memberships lets them
in.

**Nothing is sold.** No receipt, sale or e-invoice is written; the visitor
pays their home venue as ever and the host is paid nothing. Every check of an
ordinary admission stays: open, refused numbers, the host's waiver (agreed
once, as anybody's), sign-offs and room. Who the venue is for gives way only
on a members-only host, which lets the visitor in as a visiting member: they
are a member of a venue in the arrangement, which the travel visit itself
checks. Anybody else there, a walk-in included, still needs the host's own
membership or a place on its list.

**What each side sees.** The host's desk shows the visitor as any entry, with
the home venue's name and the days used this month; the admission is logged
(`entry.admitted`, "a travel visit, member at …"). The *Travel visits* card
shows this month's visits there and, for the home venue, how many visits its
own members made elsewhere, never where or who. The venue's page says it takes
travel visits and how many days a month. Self check-in on the resource's
check-in page offers it where the resource allows self check-in. Turning it on
or off is a manager's (front desk sees how it stands) and is logged
(`settings.changed`).

Tested: `tests/travel-visits.test.ts` (off by default; the number and the
place; both sides needed; admitted at the desk with nothing sold; a day once;
the month's cap and the next month; near home, 30 km away, and near another
branch; another branch of one's own business; a plan that does not admit and
a child; either side stopping; self check-in on a proved number only; the
venue page; the settings by role, logged, with this month's counts; the desk's
log; a members-only host admitting a visitor at the desk and by themself while
still refusing a stranger; a private venue refused, and one turned private
counting for nothing either way; one allowance across a host's branches, each
capping by its own number) and `tests/components/travel-visits-desk.test.tsx`
(the desk's offer and refusal, the card for a manager, for front desk and for
a private venue).

## Resources nobody is standing next to

Unstaffed gyms are a proven model — Anytime Fitness, Snap, Jetts, chocoZAP —
and what makes them work is not an absence of staff but a specific stack:
staffed hours daily, an induction in person before out-of-hours access, a
credential tied to one identity, cameras, a duress button, and equipment chosen
for use with nobody watching. MySenam models the parts of that stack that are
software.

**Two dials, not one.** A **venue** says when somebody is behind the counter,
to the minute (`staffed_from_min`/`staffed_to_min`, minutes of the business
day, migration 0365; *Venues → Somebody on the counter*: always, never, or from
one time to another). A **resource** says whether it may be used outside that
window (`unmanned`). The same gym floor is staffed at 10 AM and unstaffed at
midnight, which is how these places really run, and a centre can leave its
courts unattended overnight while the kayak counter keeps someone on it.

**How a time is judged staffed.** Both ends empty is always staffed; equal ends
is never. Otherwise a window such as 07:30–22:15 is staffed from its first
minute up to, not including, its last: 07:29 and 22:15 are unstaffed, 07:30 and
22:14 staffed. Minutes are those of the booking's business day, past midnight
too (01:30 after a late evening is 1530), and an end past midnight is written
that way: 08:00–01:30 is staffed until 1:30 AM. A window whose end is before its
start, such as 22:00–06:00, runs across midnight and is unstaffed only from its
end to its start. In the editor, an end at or before the start is the next
morning while that is before 4 AM, and a window across midnight otherwise.
**A booking is judged over every minute of its span**, half-open: staffed if
every minute is, unstaffed if none is, and partly unstaffed if any minute is
outside the staffed times, even one. A booking ending exactly when the desk
shuts (21:15–22:15 above) is staffed throughout; one running a minute past it is
partly unstaffed. Venues set in whole hours before migration 0365 were carried
over times 60, which judges every booking exactly as the hour-by-hour check did
(`tests/staffed-minutes.test.ts`, `tests/staffed-minutes-migration.test.ts`); the
old whole-hour columns are gone (migration 0387).

Two combinations are refused outright, whatever a venue asks for:

- **Any activity the catalogue marks as supervised** (`supervised`, see
  [activities](activities.md#the-catalogue)): swimming, water polo and
  everything on the water. Drowning is silent and fast, which is why the
  24-hour chains sell gym floors and not lap pools. A court offering several
  activities is refused if any of them is supervised.
- **Anything hired out against a deposit.** There is nobody to hold the money
  and nobody to look at the hull when it comes back.

**MySenam does not open the door.** It relays a code that staff have programmed
into the lock, and the lock stays the source of truth. Generating or rotating a
code here would be worse than useless: the lock would not know about it, and
the court would be unopenable by the one person entitled to be inside. Staff
type in what they set; MySenam stamps when it changed and nags after
`ACCESS_CODE_STALE_DAYS`. On *Courts & rates* each court's row has a *Door code*
button, with whether the resource is *staffed* or *unmanned* beside it; the
button opens the door's panel, brought into view with the code field ready,
where the code is typed and the resource left unmanned or staffed.

Who gets the code, and when:

| Condition | Why |
| --------- | --- |
| The resource is unmanned and has a code | Otherwise there is nothing to give, and the customer is told someone will let them in |
| Some of the booking is **unstaffed**, judged over every minute of it, past midnight too ([above](#resources-nobody-is-standing-next-to)) | During staffed hours the counter does this, and a code handed out then is a code in circulation for no reason. A booking staffed for only part of its time (it starts before the counter shuts and runs on after) gets the code, so nobody is shut in or out at the end, unless the venue says somebody stays on the desk until such bookings end (`partly_unstaffed`: `code`, the default, or `counter`) |
| Everybody taking part has been **inducted** at that venue, each on their own ([inductions](#inductions)) | Nobody is there to show a stranger where the emergency button is, so it has to have happened already, in person. An induction is not an activity [sign-off](activities.md#sign-offs), which clears somebody to book one activity at any hour |
| Where the booked activity's rules ask for a [sign-off](activities.md#sign-offs) or certification, or the venue takes [approval applications](activities.md#registering-online-for-approval) for it, one is in force that day for everybody taking part: the customer's own (for the number booked), and each participant's own | Nobody is there to check. The rules are the activity booked, on a resource that offers several. Eligibility is never bypassed, whoever made the booking: one made past the rules by a manager, at the counter, through the venue's API key, as a coach's lesson, a session booked for an approval's in-person step, or one whose application is pending, refused, lapsed or revoked gets no code (`approval-needed`) ([ADR 0020](../architecture/decisions/0020-approval-to-booking-payment-and-authority.md); `tests/approval-workflow.test.ts`, "door codes never bypass eligibility") |
| The booking is not **staff-supervised** | A manager can arrange staff-supervised attendance for somebody not signed off, where the venue's safety procedures allow (*Courts & rates → Staff-supervised attendance*, saying who supervises under which procedure; recorded in the activity log). Staff meet them and let them in (`supervised`); it is never a door code and signs nobody off for later |
| On a members-only session, **everybody taking a place is still a member on its date**: their own membership, or a family one naming them (the customer's own place: theirs, or the venue's list) | A membership cancelled, voided on a chargeback, ended or suspended on the day since the booking was made is for staff to decide at the desk, never the door (`membership`, `MV6_DOOR_*`, `MS7_DOOR_SUSPENDED`; [before taking part](pricing.md#before-taking-part)). A court reserved whole is the booker's privilege, checked when it was booked, and is not asked again |
| The number is not **refused by the venue** since it booked | A number the venue refuses gets no code, whatever else holds (`blocked`, `FX9_DOOR_BLOCKED`, "see the venue"); the booking is left for a manager ([below](#bookings-that-need-a-decision)) |
| No sign-off, certification or induction was **taken back** since it was booked and left undecided | Staff look first (`flagged`, `FX9_DOOR_FLAGGED`); recording it again settles the flag. A staffed venue's flagged booking is not blocked |
| The booking is not cancelled | — |
| **The booking is paid** | Nobody is on site to take payment, so the door is the till. An unpaid booking still holds its slot; the code appears the moment staff or a payment marks it paid |
| Inside the check-in window | The same hour before the slot that check-in already uses |
| Before the slot ends | — |

**Asked at booking, not first at the door.** Where the door code is the way in
for a booking (an unmanned resource with a code, at a time the counter is not
staffed), the customer is asked at **booking** for the same sign-off or
certification the door asks for: the activity's booking rules, and an activity
the venue takes approval applications for (`SIGN_OFF_NEEDED`,
`CERTIFICATION_NEEDED`, before any payment); a manager can still book past it on
record, and the door still waits. A **staffed** time is unchanged. Moving a
booking is asked the same at its new time: one moved from the counter's hours
into hours the door is the way in is refused for a missing sign-off or
certification (nothing moves), and a move to a date past a certification's last
day is refused, as a booking for that day would be; a booking made for an
approval's in-person step is the assessment itself and is not asked
(`tests/cross-domain-safety.test.ts`). An
**induction** is taken in person, so it is told rather than refused: the
confirmation and the booking's page say the time is unstaffed and a run-through
at the desk comes first (`inductionNeeded`), and the door's own check stays the
second line.

Each refusal carries its own `reason`, so the customer is told what to do about
it rather than getting a flat no. The booking's own page says beforehand which
it will be: the door code, the code because the desk shuts during the booking,
or the counter for all of it (`tests/access.test.ts`, "a booking across the
staffed boundary").

**Inductions** are recorded by a named operator, never self-declared, and
belong to the person shown round, each on their own ([below](#inductions)).

Four consequences worth stating plainly:

- **Every reveal is written down**, one row per look, with the booking, name and
  phone behind it. When a court is found in a state on Tuesday night, "who had
  the code" is the whole investigation — so the log is append-only and the
  venue's staff can read it from the Courts tab.
- **Opening the door is the arrival, for the headcount.** The reveal checks the
  customer in as `door`, so *Here right now* stays honest with nobody at a
  desk to press a button; it is the customer's own arrival, not verified
  attendance until staff confirm it ([above](#self-check-in-is-not-verified-attendance)).
- **The entry screen carries the emergency details.** The venue's out-of-hours
  number and whatever it wants people to know — where the AED is, the nearest
  clinic — plus how many people are checked in right now, so somebody letting
  themselves into an empty building at 2 AM knows they are on their own. It is
  the one screen you know they are looking at while standing inside.
- **The code never travels with the court.** `Court` is served by the public
  `/api/venues` and availability routes, so it carries `unmanned` but never the
  code itself; the code is only ever read through an admin route or handed to
  one authenticated customer, with `Cache-Control: no-store`. Asking for it is
  a `POST` for the same reason — it writes a log line, and has no business in a
  browser history or a proxy log.

The customer-facing reveal is rate limited to 10 per 10 minutes per IP, tighter
than an ordinary booking lookup, because a booking code plus a phone number is
now a door.

### Inductions

Inductions are the part that turns unstaffed hours from reckless into
insurable, so they are recorded by a named operator and can never be
self-declared: `POST /api/admin/inductions` takes the admin from the session,
not the body (*Courts & rates → Cleared for unstaffed hours*). An induction
belongs to the person shown round
([ADR 0023](../architecture/decisions/0023-participants-apart-from-accounts.md)):

- **The number holder's own**: the person whose number it is, matched on a
  normalised phone number so `+60 12-345 6789` and `012-345 6789` are the
  same person. One per number per venue.
- **A participant's**: a child (or anybody else) on a guardian's number.
  Staff type the guardian's number, choose *for somebody on this number*, and
  pick the participant among those the venue knows whose guardian is on it,
  or add somebody new with the guardian's declaration made to them
  (`/api/admin/participants`). The number is kept to reach the guardian, never
  as the participant's identity: it counts for that participant alone, never
  for the number holder or a sibling, and the number holder's never for
  them. One per participant per venue.

Either is revived rather than duplicated if access is withdrawn and later
restored. Withdrawing access shuts the door on the next request, and flags the
person's upcoming bookings on a resource with a door code, for staff to decide
([bookings that need a decision](#bookings-that-need-a-decision)). The door
asks for the induction of everybody taking part in the booking: the
customer's own where they take a place (or where the booking names nobody
else), and each participant's own. A participant linked to their own login
counts that account's own induction too, and the account theirs. Letting
yourself in on a resource with [no set time](#entry-with-no-set-time) asks
the customer's own induction in the same way outside staffed hours.

**Older inductions on a family's number.** Until migration 0140 an induction
could only be filed against a number, so a child shown round on a parent's
number was filed as the parent's. Those stay the number holder's: nothing is
moved on matching contact details. Where the number is that of an account
managing a participant and the name filed is not the account holder's, the
row is flagged *Check whose this is*. A manager decides (*Whose is this?*,
`PATCH /api/admin/inductions/[id]`): gives it to the participant it was for,
chosen among those the venue knows whose guardian is on that number, keeping
the name it was filed under; or confirms it is the number holder's own. A
reason is required either way, and who decided, when and why is kept on the
induction, in the participant's history and in the activity log. Front desk
cannot do it.

### Bookings that need a decision

Two of the venue's own decisions can leave a booking somebody already made in
doubt. Neither cancels it for them: the booking is listed in **Needs
attention** (`safetyFlags` in `GET /api/admin/attention`), with who, when and
why, for staff to decide ([ADR 0058](../architecture/decisions/0058-safety-and-access-after-a-booking-is-made.md);
`booking_safety_flags`, migration 0303).

- **A number the venue refuses** (*Venues & staff → Blocked numbers*). From that
  moment its booking gets no door code and no QR check-in. Refusing it tells
  the manager how many upcoming confirmed bookings the number has there (a
  class or lesson enrolment is a booking too) and lists each: **Cancel with
  refund** (the ordinary staff cancellation: what was paid goes back as it was
  paid, the customer is told, and the booking leaves the list), or **Leave
  it**, with a note kept in the activity log (a manager's, not the front
  desk's). Nothing is cancelled or refunded by the system. Taking the number off
  the refused list settles what was listed for it. Nobody checks such a customer in
  while the number is refused, the desk included.
- **A sign-off, certification or induction taken back** (*Sign-offs*,
  *Courts & rates → Cleared for unstaffed hours*): the person's upcoming
  confirmed bookings it affected are listed with what was taken back, who took
  it back, when and the reason, unless another sign-off or induction still
  covers them. The customer is emailed **once** (the list says *not told: tell
  them* where the booking has no email address). At an unstaffed hour the door
  code waits for the decision; a staffed venue's flagged booking is not blocked
  at all (the desk is there). Giving the sign-off or induction again settles the
  flag by itself. A sign-off an approval wrote keeps the approval's own flagging
  ([approvals](activities.md#registering-online-for-approval)). A certification
  that runs out is asked about when a booking is made for a day it has run out
  by; no warning is sent afterwards. No waiver is ever taken back (a new version
  is agreed afresh), so none is flagged.

A customer who revealed the door code or checked in can still cancel on the
venue's late terms; that is a known limitation, not a rule.

## Doors and turnstiles

A venue's own door, turnstile or gate may ask MySenam whether a person may enter
now, and tell it who came and went (the team's decision of 23 November 2026,
[ADR 0090](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md);
`src/lib/entry-devices.ts`, `src/lib/entry-codes.ts`, migration 0372). MySenam
answers; the device opens. The calls, the answers and what the device must do when
MySenam cannot be reached are in [for devices](../integrations/external-api.md#for-devices).

**Setting it up.** A manager makes a key *For a door or turnstile* under *Venues &
staff → API and webhooks*. It is the venue's own by default and can call the entry
endpoints and nothing else: it reads no booking and no customer's details. *Which
door it is for* binds it to one court or resource, so a key copied off one reader
lets nobody in through another; *Any door at this venue* answers venue-wide. The key
list says which. The venue's integrator programs the device with it and with the id
of the resource it stands at, or runs the edge package's
[local entry client](../../edge/README.md#local-entry-client). The hardware, its
wiring, tailgating and anti-passback are the venue's, and so is every exit: people
are let out by the venue's own hardware whether or not MySenam answers.

**What a customer shows.** *Your entry code* on the account page and on My Booking
(signed in): a QR code of a random code that is the account's alone, offered where it
can be used: a membership or pass at a venue with a door key (in its business), or a
booking there today. It is shown on asking, never put in an address; *Make a new code*
replaces it and the old one stops at once. A booking's own QR (on the confirmation and
the booking's page) also opens the door for that booking. A child is let in at the
desk: no code is offered to the login of somebody an adult acts for, and a booking
that names anybody but its customer is the desk's (no child pass in this version).

**Who is let in: the rules the customer already meets.** Never a second set: the door
asks the same functions the customer letting themself in asks.

- On a resource taking [entries with no set time](#entry-with-no-set-time): the self
  check-in's rules (their own membership, pass, day pass or travel visit, room, the
  waiver, the activity's sign-off, the venue open, the number not refused, who the
  venue is for, the resource letting customers check themselves in), and the
  induction at a time nobody is on the counter. Let in on the record, the entry's
  channel is `device`: the desk's *Entry without booking* lists them as *came in by
  the door*, and their pass's entry is spent as at the desk.
- On a booking: where the door code would be the way in, the door code's checks
  ([who gets the code](#resources-nobody-is-standing-next-to): induction, sign-off,
  not supervised, membership on the date, paid, the window); where the counter is
  staffed, the QR link's (the window, membership on the date). A resource that is not
  unmanned is the desk's at a time nobody is on the counter. The arrival is the
  customer's own (`device`): *Came in by the turnstile* on the day list, counted for
  the headcount, verified once staff confirm it ([above](#self-check-in-is-not-verified-attendance)).
- Somebody already in is let through again; nobody is ever kept in: the exit closes
  their entry, so *Here now* and the occupancy are right without waiting for the
  longest stay, which stays the backstop for anybody leaving another way.

**Recorded is not passed through.** A door asking with `record` lets the person in on
the record (and spends a pass's entry) before they go through. Where the door then
does not open, or its answer was lost (the edge client says `outcome_unknown`), the
entry stays in *Here now* as *came in by the door* until staff reverse it
([below](#reversing-a-doors-admission)) or check it out. A second scan while in is
`already_in`, never a second entry. MySenam never learns whether anybody went through:
no door reports a passage, so a lost answer is no proof that nobody entered, and a
reversal is no proof that they left.

**Suspended venues.** What a suspension does at the door depends on its kind
([ADR 0105](../architecture/decisions/0105-door-admission-reversal-and-suspension-kinds.md);
`venueSuspension` in `src/lib/suspensions.ts`). A hold for an unpaid invoice
(*commercial*) and the platform owner's *administrative* suspension keep letting in
what customers already hold (a booking, membership, pass, day pass or travel visit),
at the door, the self check-in and the desk, and sell nothing new: the desk's walk-in
entry is refused (`NBK_SUSPENDED_NO_SALE`), as are counter sales and keys that write.
A *security* suspension (the owner's choice under *Venues*, for compromised keys or a
gateway, or another reason the doors must stop) lets nobody in by a door (reason
`suspended`), the self check-in or the desk (`VENUE_SECURITY_SUSPENDED`), whatever they
hold; exits still close entries, and the venue's own hardware always lets people out.
Lifting it puts the doors back. The desk's door events and the go-live banner say
which kind holds and what the doors do meanwhile.

### Reversing a door's admission

The person scanned, the door said yes, and they could not go through: the door did not
open, they turned back, the answer was lost or somebody scanned by mistake. A member of
the venue's staff (desk or manager) reverses it from the row in
[recent door events](#recent-door-events) (`src/lib/entry-reversals.ts`,
`POST /api/admin/door-events`, migration 0461; [ADR 0105](../architecture/decisions/0105-door-admission-reversal-and-suspension-kinds.md)):

- **Within 15 minutes** of the admission (`REVERSAL_WINDOW_MINUTES`); after that it is
  checked out like any entry.
- **A door's admission only** (channel `device`): a desk or self check-in entry is
  checked out instead, and a booking's arrival at a door spent nothing, so has nothing
  to reverse.
- **A reason from the list** (*The door or turnstile did not open*, *They turned back*,
  *The door's answer was lost*, *Scanned by mistake*, *Something else*, which needs a
  note of up to 200 characters).
- **Exactly what it spent comes back, once:** a pass's entry (a ledger line `+1` with
  this entry's id), a day pass's day where this admission used it, or a travel visit's
  day where no other travel entry that day still counts it; a membership spent nothing.
  The entry is closed as `reversed`, so it leaves *Here now*, the occupancy count, the
  day's entries and the month's travel visits.
- **Refused** where a door saw the person afterwards (out through an exit: they were
  inside; or let through again), or they were let in again anywhere at the venue since.
- **Once:** under the entry's row lock and a unique reversal per entry; a second
  request, or two staff at once, gets the first reversal back (`already`) and nothing
  is given back twice. Logged as `entry.reversed` (who, when, why, what came back).

A reversal records staff's word that the person did not pass; MySenam cannot check it,
and emergency egress is the venue's hardware, untouched by any of this.

### Recent door events

Under *Bookings*, beside *Entry without booking*, at a venue with a door key or door
events: the venue's own desk and managers see what its doors were answered, newest
first, 50 at a time with *Show older* (`src/lib/door-events.ts`,
`GET /api/admin/door-events`, `src/components/admin/DoorEvents.tsx`). Each row has the
time in the venue's time zone, a status pill in words (*Let in*, *Let in, reversed*,
*Refused*, *Went out*, *Admission reversed*), the person as first name and initial or
a booking by its code, the door, and the reason in words (a refusal's, or a
reversal's with who did it, what came back and the note). A recorded admission says
the door does not tell MySenam whether they went through; one only asked says nothing
was recorded. Filters: kind, door, a day and a time of day. It refreshes every 20
seconds while no reversal is being written, and fits a tablet.

Never shown: a credential, PIN or token (none is kept), a phone number, an email or a
full name. Kept as the door log is (180 days) and reversals as their entry (365 days)
([privacy](../architecture/privacy.md#doors-and-turnstiles)).

**Not shown, because MySenam has no record of it:** a confirmed passage, an outcome the
door never received (*outcome unknown* is the gateway's own), a gateway that could not
reach MySenam, and a lock's or turnstile's own feedback (known limitation B191).

**What the door is told** is allowed or not, a reason, until when and, when allowed,
the first name and initial: never a number, an email or a full name. Every answer is
logged without personal data beyond the account's or booking's id, and kept as door
codes shown are ([privacy](../architecture/privacy.md#doors-and-turnstiles)).

**Not tried with a real door.** Tested against MySenam's own functions only
([known limitations](../roadmap/known-limitations.md#the-public-api-and-webhooks-for-devices));
what is needed before a real lock, turnstile or access-control system is in
[the edge guide](../../edge/README.md#before-a-real-lock-turnstile-or-access-control-system).

Tested: `tests/entry-devices.test.ts` (the key reaches nothing else and no other key
calls it, an occupancy key included; 600 a minute; a key bound to one door answering
for it only, in and out; a member in by the code with a short name only and logged; on
the record as `device`, through again, out by the exit, an exit at a door that is not
the venue's closing nothing; no membership, an ended one, a
suspended one; the waiver; another venue's door; the induction when nobody is on the
counter, for the door and the self check-in alike; a code made new and erasure; the
same queries however many members; a booking while staffed and while not: unmanned,
induction, paid, the window; a booking's QR exit at another court closing nothing; the
booking's QR telling whoever scans the check-in page nothing but the first name, time and
code; the account's code finding its booking; another venue's
booking and a short code refused; the account's route), `tests/components/entry-pass.test.tsx`
and `tests/components/integrations-panel.test.tsx`. Reversals and door events:
`tests/entry-reversals.test.ts` (a pass's entry, a day pass's day, a travel visit and a
membership; twice and two at once; the window; refused after an exit, a second pass or a
desk entry; reasons and notes; another venue's staff; the view's kinds, filters, pages,
names and redaction) and `tests/components/door-events.test.tsx`. Suspension kinds:
`tests/suspension-kinds.test.ts`.

## People needing attention

The dashboard's *Needs attention* list has a block, *People: marks, endings and strikes*
(`src/lib/people-attention.ts`, `GET /api/admin/attention`, [ADR 0072](../architecture/decisions/0072-a-hosts-no-show-mark-is-told-answered-and-reviewed-and-counts-at-its-venue.md)),
for the staff member's own venues (the owner's, all):

- **No-show marks in open games** (managers and the owner): players' answers waiting for a decision and how long the oldest
  has waited, older marks that count everywhere and have not been reviewed (the owner's), and hosts whose marks are often
  reversed; decided in *No-show marks in open games* ([open games](matchmaking.md#no-show-marks)).
- **What ends soon**: passes with entries left, memberships that will not renew themselves and gift vouchers that end within 14
  days, soonest first, saying whether MySenam writes to the holder (an account's address) or staff must; and passes down
  to their last 2 entries. Memberships that renew themselves, or have a later term, are not listed.
  Customers with an account are emailed once ([messaging](../integrations/messaging.md#no-show-marks-and-what-ends-soon)).
- **Strikes** (where the venue counts them): numbers with a strike in the last 7 days and every number at the venue's limit
  (who must pay online to book, or book at the counter). Strikes follow the **phone number** at the venue, whoever booked: a number
  recycled to somebody else brings the earlier owner's strikes (the owner's decision on this, DEC-39, is open; a manager can forgive them).
- **Coaches with lessons coming and no email address** ([programmes](programmes.md#a-coachs-own-schedule-no-account-needed)):
  nothing can be sent to them; the line says how many lessons and from when, and whether they have a schedule link.
- **A child on a team with nobody acting for them** (managers and the owner; [teams](tournaments.md#teams),
  [ADR 0102](../architecture/decisions/0102-a-childs-team-place-is-the-childs.md)): one line per child on an active team whose
  last guardian was revoked, paused or erased, naming the team, its venue and since when, never the child. A manager sees a team
  labelled with one of their venues or entered in a live tournament, team league or ladder there. The line goes when a guardian is
  recorded or the child's place ends (the captain takes them off); nothing is deleted. Interim, pending legal and
  child-safeguarding review.
- **An open game asking for more players than its booking** (every staff member of the venue; B151,
  [how many a game looks for](matchmaking.md#how-many-a-game-looks-for)): one line per game still to come on a court priced per
  player whose places, opened before the rule, are more than its booking's players: the booking's code, the venue, the court,
  when, how many are in the game and the players booked, so the desk knows who may arrive. Nobody is taken out and nothing is
  charged; the host is shown it on their game and can set its places to the booking's, and the line goes then.

Not built: a second reminder close to the end, a voucher email, a campaign. Tests: `tests/standing-notices.test.ts`,
`tests/coach-untold-and-payouts.test.ts`, `tests/team-no-guardian-attention.test.ts`, `tests/places-per-booking.test.ts` (*B151*),
`tests/components/game-details-ui.test.tsx` (the over-cap block).

## Who supervises a session

A range, a pool, open water and a climbing wall are never left to run unstaffed
(`supervised` in [the catalogue](activities.md#the-catalogue); the two dials
above). That says the venue is staffed, not that somebody with the right
qualification is on, nor who. A venue can say which activity needs whom, roster
its people, and sell the hours only where they are covered
([ADR 0036](../architecture/decisions/0036-who-supervises-a-session.md);
*Courts & rates → Who supervises sessions*). A venue that marks nothing is as it
was.

**Roles** are the venue's own data. Every venue starts with *range officer*,
*lifeguard* and *instructor*; it can add its own (*pool attendant*) and turn a
role off (not while a rule still asks for it). A role may name the
qualification a holder is asked to have: the starters suggest one (*Range
officer certificate*, and so on), which the venue may change or clear, and each
has a **level** ([below](#qualification-levels)). Whether a person without it
counts depends on that level.

**Qualifications** are what the venue saw, not a sign-off (a
[sign-off](activities.md#sign-offs) is a customer's clearance to book): the
name, a reference (never a document) and the last day it holds, for a member of
staff or a coach. Where the venue requires the qualification, a shift counts
only to the end of that last day; one that outlasts it is flagged on the roster
("ends on …, before some shifts to come"), never silently valid. Where it is
only recommended, the flag is a reminder and the shift counts.

### Qualification levels

Each role's qualification is **recommended**, **required by the venue** or
**legally required**
([ADR 0046](../architecture/decisions/0046-strength-of-a-requirement-advisory-windows-and-qualification-levels.md),
which supersedes round 10's rule that nobody counted until the qualification
was recorded). The starters are editable templates: the **instructor** is
*recommended*; the **range officer** and the **lifeguard**, safety roles, are
*required by the venue* until the venue says otherwise. A role a venue makes
itself, with a qualification, is *required* unless it says otherwise. Existing
roles keep what they did (required), except an instructor starter whose suggested
qualification the venue had not changed, which is now recommended. A venue
lowers, raises, renames or clears any of them under *Who supervises sessions →
Roles*, with a **Check the effect** first: how many rostered shifts are held by
somebody without it recorded, and which sessions to come would lose cover or
gain it. Nothing is changed by the check.

| Level | Strength | A person without it recorded | A manager |
| ----- | -------- | ---------------------------- | --------- |
| Recommended | advisory | Counts as supervising; can be rostered, named on a session and cover. The roster, the list of sessions covered this way and the supervisor line on the booking say *recommended qualification not recorded* (or *has ended*) | Nothing to decide |
| Required by the venue | venue-required | Counts only recorded and unexpired, as round 10's rule did; a booking needing them is refused (`SV1_NO_SUPERVISOR`) | May let one existing session stand without cover, with a reason; naming a cover needs the qualification |
| Legally required | hard | As required | **Never** lets a session stand without it (refused; a decision made before it was legal stops covering); may cover with somebody who holds it, move or cancel |

*Legally required* is the **venue's declaration**: the venue gives the
reference or wording it relies on (a regulation, a licence condition), which is
kept as given. The app does not judge whether the law requires it, and the
wording of the notices is provisional and awaits legal review. Changing a level
is a manager's, in the activity log (`roster.role`). Defaults: the starters'
levels above; no onboarding step, as the roster stays an advanced setting.

**The roster** is a weekly pattern (a person, a role, a weekday, from and to;
a shift may run past midnight, 22:00 to 06:00) with dated exceptions: an extra
shift on one date, or leave (from a time, or the whole day). The people are the
venue's own staff accounts and its coaches. Times are the venue's wall clock,
turned into instants with the zone's offset on the day, as bookings are. A
manager edits it as a weekly grid; front desk sees all of it and changes none
of it. A coach is one person with one schedule: while teaching a lesson they
are not available to supervise another session, and while named to supervise one
at a time they cannot be taken for a lesson then (the lesson is refused with
the coach's usual "taken" answer). Supervising is not teaching: one officer may
be named on several lanes at once, so *n* is people on shift, not sessions each
may watch (a venue that wants an officer per lane asks for as many as lanes).

**The rule.** A venue marks an activity, a resource, or a resource's activity as
needing *n* people (1 to 20) in a role: *the range needs one range officer*,
*the pool two lifeguards*. A session is bookable only where, at every moment of
it, at least *n* qualified people are on shift in that role. Every rule that
matches applies (several roles are all needed). It is asked in the one booking
path, in the booking's own transaction, by everything that makes or moves a
session: a customer online, the counter, the venue's API key, a waiting-list
claim, an approval's booking, a lesson, each week of a series, each session of a
class term, a booking moved to another time or court (a series move previews
which weeks are refused and why), and games added to a booking. An open game is
its booking's. A refusal is `SV1_NO_SUPERVISOR` ("That time cannot be booked: it
needs 1 Range officer on duty for all of it"); a weekly series refused names the
week and why, or skips and names it where the customer asked to skip
unavailable weeks. The board shows such hours as unavailable ("No supervisor
rostered") and offers no start across them or the waiting list for them; search,
any-court booking, move targets, reschedule options and an approval's slot hold
read the same. **A manager's override of a court's booking rules goes past none
of it:** to sell an hour nobody is rostered for, roster somebody (an extra shift).

**How it composes with staffed hours and unstaffed use.** Staffed hours say
*when the venue is staffed*; a resource's `unmanned` says whether it may be used
outside them; the roster says *by whom and with what qualification*. The roster
adds a condition and takes none away: the stricter wins, never the looser. A
rostered person does not make hours bookable that opening hours, a closure, a
sign-off or the court's booking rules refuse; being staffed does not make hours
bookable that no qualified person is rostered for; and an activity the catalogue
marks supervised is still refused unmanned.

**When somebody is away after bookings exist** (a shift taken off, leave, a
qualification taken back, a role changed, a rule added): **nothing is cancelled
and nobody is emailed.** The change says which sessions it left without a
supervisor, and *Sessions without their supervisors* lists every session to come
(120 days) that has too few qualified people on shift and no decision: on the
Courts tab, on the needs-attention panel, and for the desk to read. It is worked
out from the roster each time it is read, so a booking made under a shift is
listed the moment the shift is gone, and leaves the list when somebody is
rostered again. A manager **covers** a session (names another person: on the
venue's list, holding the role's qualification through the whole session, not
teaching then, and holding the qualification unless it is only recommended; they
need not be rostered), **lets it stand** with a reason
(required, kept, in the log; never where the qualification is legally required),
or moves or cancels it the usual way; either
decision can be taken back. A booking made under a shift stays valid until a
manager decides.

**Who supervises is a record.** A session made or moved names the people on
shift who cover it (the fewest that do, staff before coaches), kept as made
whatever the roster does afterwards; a session moved or re-checked keeps the old
names as history and names again. Staff see it on the booking, the day's list
and the schedule's entries ("Supervisor: Range officer: Ann"), and a cover or a
decision to let it stand as such, with the reason. A customer sees the role
("Supervised by Range officer") on their booking, never the person or their
contact details.

**Records and calendars.** Every change is in the staff log (`roster.*`). A
member of staff makes a private link to their own shifts as a calendar (*My
shifts in my calendar*; shown once, a year, only the one person's), and a
coach's own rostered shifts are on their own coach calendar link. Neither carries
anyone else's shifts or any customer's name or number.

**Not built.** Court time that is not a booking (a tournament's, a block, an
outage) is not asked: such a venue rosters for the activity its bookings ask. A
venue's own role is English in a customer's refusal (the starters are
translated). The pattern has no end date: a change applies from now, with what
it left on the worklist. No messages go to staff or customers about the roster.
How the roster composes with a class's instructor as one of the venue's coaches
is in [ADR 0036](../architecture/decisions/0036-who-supervises-a-session.md).
Tests: `tests/rosters.test.ts` (the maths: patterns, exceptions, midnight,
a change of clocks, qualification's last day; every booking path; the worklist;
coaches), `tests/rosters-routes.test.ts` (who may change it, the log, calendars),
`tests/rosters-concurrency.test.ts` (a shift removed as people book, on PGlite
and on Postgres).

## Equipment hire and deposits

Most resources stay where they are: you cannot walk off with a badminton court.
A kayak is different. It goes out on the water, it can come back damaged, and
the venue holds something against that — usually cash or a card imprint at the
desk, handed straight back when the hull is.

A court carries a `deposit`. `0`, the default and the only sensible value for
anything fixed, means the resource is not handed over at all and no hire
appears anywhere in the flow. Above zero turns on the counter workflow.

**A deposit for each item hired.** On a resource hired by the item, a fleet
with places priced per place (kayaks, boards, bikes), the deposit is for each
item: a booking of two kayaks at RM50 each is expected to leave RM100
(`hireDeposit` in `src/lib/types.ts`). A resource hired whole, one booking at a
time or one price for the booking however many places it takes, keeps one
deposit a booking. The customer reads it so (*RM50 deposit each* on the grid;
*RM50 deposit for each one hired (RM100 for 2)* in the form and on the
confirmation), and the desk is offered that figure,
with what it is made of, when it hands the kit over. It is still one deposit
and one hire record per booking, however many items:


- **Handing over** records the deposit held against that booking and checks the
  customer in, since those are one action at the desk. On a booking for
  somebody else (a child's kayak), the customer (the guardian) holds the
  deposit and is told about it, and the hire record names who has the kit
  (`participantName`, from the booking). The check-in window
  applies unchanged, so kit cannot leave an hour before the slot it belongs to.
  Staff may override the amount, including waiving it — the record is worth
  keeping either way, because the kayak is out — up to the most a resource's
  deposit may be (RM500) for each item hired. **How the deposit is held** (cash,
  QR, transfer or card) is said then, for any deposit above nothing, and kept with the
  record and who took it (`deposit_via`, migration 0308): it says which till the
  money is in, and what is kept or given back later follows it.
- **The cash-up** lists the deposits taken, given back and kept by method, and what is
  still held for customers, apart from takings
  ([cash-up](payments-and-credit.md#cash-up)); the reports' liability for hire deposits
  is that same figure (`src/lib/hire-deposits.ts`).
- **Taking it back** records the condition (fine, damaged, not returned),
  anything kept back out of the hold, and a note. Nothing can be kept back that
  was not held, and anything short of a clean return needs a note: the customer
  is about to be told why they are not getting all of their money, and
  "damaged" on its own is not a reason that stands up a week later.
- **While kit is out** the booking cannot be cancelled or moved, by staff or by
  the customer, and the venue cannot switch the deposit off on that resource.
  All three would quietly destroy the only record of what is out and what is
  being held against it.
- **Kit still out.** The day's bookings show, above the list, everything handed
  over and not yet back at the staff member's venues, **from any day**, the
  longest overdue first (`listOpenHires`, with the day in
  `GET /api/admin/bookings` as `kitOut`): who has it, what and how many, the
  booking's code, the deposit held and when it is **due back** (the booking's
  end on the venue's clock). Past that it is marked **Overdue**, there and on
  the booking's own kit chip. *Take back* opens the same return as the
  booking's row, whatever day the booking was. Nobody is reminded by the app:
  the desk calls the customer
  ([known limitations](../roadmap/known-limitations.md)).

The deposit is deliberately *not* a wallet movement. Stored credit is money the
venue owes the customer against future bookings; a deposit is a hold at the
counter that mostly ends up handed back untouched. Modelling it as credit would
put both in the same balance and make a refund look like a top-up. `hire_records`
therefore tracks the state of the hold — taken, returned, how much was kept and
why — and leaves the ledger alone.

### Money kept from a deposit

**What is kept is a sale, one per reason.** Staff do not decide tax at the
desk. On return they say *why* money is kept, as one or more lines, each a
reason and an amount (`src/lib/deposit-deductions.ts`):

| Reason | What kind of money it is | Heading in the books |
| ------ | ------------------------ | -------------------- |
| Damage to the equipment | Compensation | Hire: damage and loss |
| Lost or not returned | Replacement | Hire: damage and loss |
| Kept past the time booked | More hire (a service) | Hire: extra charges |
| Cleaning | A service | Hire: extra charges |
| Administration fee | A fee | Hire: extra charges |
| Penalty under the hire terms | A penalty | Hire: penalties |
| Other (said in the note) | Other | Hire deposits kept |

Each line is rung up, in the same change as the return, as a counter sale
linked to the hire, with a receipt: in the day's takings, the reports, the
sales journal under its heading, and the exports. The sale is under the
method the deposit was held by: a deposit taken before the method was recorded needs it
said for anything kept, and nothing is ever put down as cash by default. A reason is used at most once per return; the
lines must be positive and together no more than the deposit held. The
deposit, the amounts kept and the amount handed back always add up, and two
returns of the same kit at once keep it once (the second is refused). An
older client that sends one amount kept gets the reason from the condition:
damaged is damage, not returned is loss, anything else is other.

**Whether a reason carries the venue's tax** comes from the venue's tax
settings, not from the person at the desk. It starts from a provisional default
in the install's country ([regions and tax](../product/regions-and-tax.md)):
in Malaysia and Singapore a charge for something the venue supplies (more
hire, cleaning, a fee) carries the venue's SST or GST if it is registered;
compensation, replacement, a penalty and *other* do not. A manager can set any
reason to taxed or not taxed under *Tax*, or back to the usual. Whether money
kept is consideration for a supply, and so taxable, is a question of fact
under each country's rules, and MySenam does not decide it. A receipt for compensation,
replacement or a penalty says what it is for, so it is not read as a sale of
a service.

**Provisional until reviewed.** The country defaults have not been reviewed
by a tax adviser and are not tax advice. Until the venue records a review,
the *Tax* settings say *Provisional*, the return form says each reason's
treatment is a provisional default, and every amount kept is marked so.
A manager records the review with the adviser's name and firm, once the
adviser has checked (and the venue has changed) each reason's treatment;
the treatment is then *reviewed* until any reason changes, which lapses the
review. Every change and review, with who made it, is kept in a record that
is never pruned (`deduction_tax_changes`). Each amount kept carries the
footing it was taxed on (provisional default, the venue's unreviewed choice,
or reviewed), shown in the sales journal and its export
([reporting](reporting.md)). Professional review is also needed of whether a
penalty clause is enforceable and how the headings map to the venue's own
chart of accounts. Recording the review is in the
[launch checklist](../operations/deployment.md#launch-integration-checklist).

Customers see the deposit before they commit: on the grid row, on the booking
panel and on the confirmation, phrased as what it is rather than as a charge,
and on a resource hired by the item as a deposit for each one, with what it
comes to for the number chosen.

## Notes on a customer

Staff remember things about regulars: prefers Court 3, pays by transfer, bring
the ramp out, the coach's son. 📝 beside a customer on the day's bookings
opens a field in that booking's row to write a note against their phone number, one per number per venue (however
the number is typed), and it shows on every booking of theirs from then on
(`src/lib/customer-notes.ts`). Anyone at the desk can write, change or clear
it; each change is in the activity log, and the note says who last wrote it.

**A note keeps its history** (`customer_note_history`, migration 0314,
[ADR 0064](../architecture/decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md)):
each write, change and erase is a row appended in the same transaction, with the text
before and after, who and when; a save that changes nothing adds none. 🕘 beside a
note shows it, newest first, to the venue's own staff only, who may read the note
(`GET /api/admin/customer-notes?history=1`). Rows are never edited (a trigger refuses
it). Notes that existed when this was built start with one *baseline* row, the note as
it stood and who last wrote it: what was changed before is not known and is not made
up. The history is the customer's data as the note is: it goes out with their data and
is erased with their account.

A note is personal data, so staff are told as they write it to keep it
factual: it goes out with what the venue holds against the number and with
the customer's own data when they ask for it, and it is erased with their
account, by the number on the account and the one they proved.

## Waivers

A climbing wall, a gym floor, kayaks on a lake, or any court that wants one:
*Venues & staff → Waiver* holds the venue's words (`src/lib/waivers.ts`). With
a waiver in force, the booking form, the lesson form and the class enrolment
form show *I have read and agree to the venue's waiver*, with the waiver a click
away at `/venue/{id}/waiver`, and a booking, lesson or enrolment is refused
until it is ticked: a lesson is taken on the venue's court, so it asks as a
court does ([ADR 0085](../architecture/decisions/0085-a-waiver-is-asked-once-and-of-lessons-too.md)).
What is kept is the agreement: which version, by which number (however it is
typed), in whose name, on which booking, and when. A number is asked once,
until the venue changes the words: new words are a new version that everybody
agrees to afresh, and the editor says how many have agreed to the one in
force. The box is not shown to somebody who has agreed already: the venue
tells a signed-in account with a proved number that it, and each person it
manages who takes part, has agreed to the words in force, and tells nobody else,
since whether a number has agreed is not something to tell a stranger. Signed
out, or with a number not yet proved, the box is shown each time. Self check-in
shows its box only to somebody who has still to agree.

The day's bookings flag anybody who has not agreed (a walk-in booked at the
desk, say) with *No waiver yet: signed on paper?*, which records a paper
signature in the name of the member of staff. Managers write the waiver; the
desk records paper ones, which go in the activity log.

An adult booking or applying for somebody they manage agrees on that
person's behalf: the signature records the adult as signer and the person as
participant, and counts for that person only, apart from the adult's own
([applying for somebody you manage](activities.md#applying-for-somebody-you-manage)).
A booking naming several participants is flagged until each has one. Once a
participant is linked to their own login, that account's own agreement counts
for them too.

A signature is the venue's record of consent, so like the money on a booking
it is kept when a customer erases their account; it goes out with what the
venue holds against the number and with the customer's own data.

## Private hire enquiries

A tournament, a company sports day, a birthday party, a school's sports day:
not a slot on the grid but a conversation, where the date may move, it may
want every court, and the price is the venue's to quote. Every venue page ends
with *Private hire and events*: name, phone, an email if they like, what it is
for, the date if they know it, roughly how many people, and what they have in
mind (`src/lib/enquiries.ts`). Name, phone and email start as the signed-in
account's, or this device's last guest booking's, once the form is opened.

It lands on the *Bookings* tab under *Private hire enquiries*, open ones first,
with buttons to call, WhatsApp or email the person, and to mark it replied,
booked or declined (and by whom). Where the venue gave an address for new
bookings, it is emailed there too. Staff then book the courts themselves,
blocking them or booking them in the customer's name.

**An enquiry nobody has answered is on the staff *Needs attention* list**
(`enquiriesAttention` in `src/lib/enquiries.ts`; hardening round E17, [ADR 0066](../architecture/decisions/0066-operations-hardening-grants-deliveries-leases-and-the-worklist.md)),
oldest first, whether or not the venue set an alert email or a WhatsApp number: the email is a courtesy and the list is the record
that somebody must answer. Each line says who asked, what for and how long ago; after **two days** (`ENQUIRY_NUDGE_DAYS`) it adds a
gentle line that the customer is waiting, and that a short reply, even only to say staff will come back to them, is kind. Nothing
is sent to the customer or to staff by it. It shows the first 20 and says how many more there are, to the venue's own staff
(front desk too) and to the platform owners for every venue; it carries the name and kind only, never the message or the number. An
enquiry leaves it when staff mark it replied, booked or declined, and returns if put back to *new*. No acknowledgement is sent to the
enquirer (not built: a decision for the owner, [known limitations](../roadmap/known-limitations.md)).

The email button fills in a subject in the customer's language where the
platform knows it: the language of an account with the enquiry's email
address, else the language the venue page was in when they asked
(`hire_enquiries.locale`, migration 0122), as long as the site still offers
it; otherwise the staff member's own. Enquiries made before the language was
kept have none, so their subject is in the staff member's language. Only the
subject is filled in: what staff write is their own.

A number can send three a day to one venue, the form has a field only scripts
fill in, and the route is rate-limited. An enquiry goes out with what the venue
holds against the number and with the customer's own data, is erased with
their account, and is deleted after a year.

## Booking alerts

Under *Venue details → New-booking alerts* a manager gives the desk's email
address, a WhatsApp number, both or neither (`/api/admin/booking-alerts`;
`src/lib/notify.ts`). Each booking a customer makes online then goes there
too; bookings staff make are not announced back to the desk. How the
messages are sent, retried and counted is in
[messaging](../integrations/messaging.md#new-booking-alerts-to-the-venue).

The venue may also hear when a customer, online, **cancels** a booking, or
**changes** one: its date, time or court (themself, or by moving an open game
they host), or takes somebody off it. Each is ticked separately and both are
off until ticked (migration 0237). Only bookings starting soon enough to
matter are announced: within a day of the change unless the venue widens it
to two days, a week, or any time ahead; for a change, the old start or the
new one within that time is enough. The message says what happened
(*cancelled*, *changed (it was Fri 7 Nov, 8:00–9:00 PM)*, *changed (somebody
taken off it)*), who, their number, where, when and the code; a weekly series
cancelled at once is one message for its first week in the window, with how
many. It goes to the same address and number as new-booking alerts, through
the outbox, in the language chosen for those alerts (else the install's first
staff language); on WhatsApp it counts against
the venue's messages and needs the `mysenam_venue_booking_change` template
approved ([templates](../integrations/whatsapp-templates.md)), which is
prepared and not yet submitted to Meta. What staff do at the desk is never
announced back to the desk. The setting is a manager's and is in the activity
log. A member's request to freeze their membership is announced by email at
the same address where the venue hears of changes
([a member asks to freeze](pricing.md#a-member-asks-to-freeze-their-membership)).

## Previewing what customers receive

Under *Venue details*, beside the venue's WhatsApp settings, *Preview the
messages customers receive* shows the booking confirmation, the reminder
before a booking and a customer's own cancellation as a customer of this venue
would receive them: each email's subject and body, and the WhatsApp text (the
approved template filled in as it is sent), in any of the install's languages
(`/api/admin/message-preview`, `messagePreviews` in `src/lib/notify.ts`). They
are written by the **same functions as the real messages**, for a sample
booking that is plainly not a real one: the name *Sample* (in the language
shown), the code `SAMPLE`, the venue's first court a week from today at 8 PM
at its peak rate, and *a private link* where the booking's own link would be.
Beside each WhatsApp text it says whether this venue sends that message on
WhatsApp as it is set up now. The preview **sends nothing and writes nothing
to the outbox**; while the venue is a draft it says that no customer is sent
any of them, which stays so
([drafts message nobody](../product/marketplace.md)). A preview shows the
words, not that a message arrives: email and WhatsApp stay
`INTEGRATION_VERIFICATION_REQUIRED` until checked against the real services
([known limitations](../roadmap/known-limitations.md#a-managers-week-message-previews-and-class-terms);
`tests/message-previews.test.ts`, `tests/components/message-preview-panel.test.tsx`).

## The venue's number

Wherever a customer may be told to call the venue (a change inside the
cutoff, a refund to be made by hand, a refused number, a booking refused for
any reason), the venue's number is there with it, as a link to dial
(`components/VenueContact.tsx`, `lib/venue-contact.ts`): on My Booking under
the booking's details and under any refusal, on each of an account's
upcoming bookings, and in the booking form under a refusal. Where the venue
says its number takes WhatsApp (*Customers may WhatsApp this number* under
*Venue details*; `venues.phone_whatsapp`, migration 0249, off until a manager
ticks it, in the activity log as a change to the venue's details), a *Chat on
WhatsApp* link opens a chat with that number, the booking's code written in
(`tests/venue-contact.test.ts`).

## The staff dashboard: its place, keeping up, its fields

- **Five areas.** The tabs are grouped under five headings
  (`DASHBOARD_AREAS`, `src/lib/guide/shell.ts`): *Today* (Bookings,
  Schedule, Occupancy), *Customers & sales* (Credit and passes),
  *Programmes* (Classes, Tournaments, Leagues), *Money & reports* (Reports)
  and *Setup* (Courts & rates, Venue details, Guide). Every tab keeps its id
  and its `?tab=` address. Every role lands on the day list
  ([Today](#today)). Front desk is shown every area but *Money &
  reports*: Courts & rates and Venue details hold its own work beside a
  manager's settings (door codes, inductions, the sign-offs it is
  delegated, guardians and participants, residents' guests, messages),
  and what there is a manager's it reads, without changing it.
- **Each screen is loaded when it is shown.** A tab's code is fetched the
  first time it is opened (*Opening…* meanwhile), so the day list does not
  carry the reports or the settings; the approvals queue and its flags share
  one read of the waiting list.
- **Settings a venue does not usually need are folded.** On Courts & rates,
  supervision rosters, inductions and sign-offs stay in place where the
  venue's activities call for them (the activity catalogue's facts, as
  [the guide](venue-guide.md) reads them) and otherwise go, with the
  approvals, under *More settings (n)* at the foot; on Venue details the
  API keys, webhooks, Reserve with Google, MCP and e-invoicing fold the same
  way, where the integrations were.
  A section inside that holds something (a roster, a rule, a key, an
  e-invoice set-up) opens the fold by itself and is counted *in use*, so
  nothing set up is out of sight (`components/admin/MoreSettings.tsx`).
  A venue's page folds its sales tax, time zone and calendar feed under
  *Advanced* at the end of its alerts and notices, closed unless one is set
  (registered for tax or an adviser's review recorded, a zone chosen, a feed
  turned on), when it opens by itself (`components/admin/AdvancedSettings.tsx`).
  Settings built but not in use are not shown to venue staff at all: the game
  payment window and withdrawal cutoff ([matchmaking](matchmaking.md#hosting-and-joining)),
  and recruitment holds until they are ready or the venue has requests to see
  through ([group planning](group-planning.md#recruitment-hold-preferences-not-active));
  what a venue saved before is kept (`tests/components/branches-settings-shown.test.tsx`).
- **Court rates on a phone.** Below 640 px each court on Courts & rates is a
  card, every field with its column's name over it and Save (with the rates
  for every court of its sport) at its foot; wider, a table, scrolled sideways
  where it is wider than the screen (`tests/components/courts-table-phone.test.tsx`).
  Every time field keeps room for the whole time, AM or PM and its picker
  included (`CLOCK_ROOM` in `components/ClockField.tsx`).
- **What front desk may only read reads as text.** A manager's settings
  shown to the desk are still disabled fields, without their white frames,
  under *A manager changes this.*
- **The competition open is in the address** as well: a tournament or
  league as `&id=`, a ladder as `&ladder=`, opened again by a reload or a
  link and taken out by going back to the list or changing tab.
- **Its place is in its address.** The tab is `?tab=` (Bookings, Schedule,
  Reports…), on the day list and the schedule the day (`&date=`), and the
  venue (`&venue=`), so a reload, the Back button or a link
  somebody was sent lands where they were. Each tab is a step in the
  browser's history; changing the day or venue is not. A tab this account
  does not have (a front desk's link to Reports) opens on Bookings; a venue
  it does not run is ignored. The current tab is marked for screen readers
  (`aria-current`) as well as by colour (`components/admin/place.tsx`).
- **One venue for every screen.** A business's manager with several branches
  works on one at a time: every tab and panel that works on one venue
  (schedule, occupancy, reports, courts, classes, tournaments, leagues, credit
  and passes and the panels under them, the panels under Venue details, the
  guide) opens on the venue in the address and writes its choice back, so the
  branch chosen on one screen is the one the next opens on, and the set-up
  checklist's, the guide's and the go-live banner's links land on the branch
  they are about (`useDashboardVenue`). A panel with its own venue list (the
  cash-up, a voucher or pass sale) keeps it, showing and changing this same
  venue: two panels of a tab never show two branches, and changing the branch
  on the cash-up clears what was typed for the last one. The counter sale,
  the walk-in sheet, the entry desk, the day list and *Contact MySenam* are
  on it too: the counter sale empties its cart and the entry desk forgets
  who it found when the branch changes, so nothing of one branch is sold or
  admitted at another. The court schedule's walk-in sheet is given only the
  schedule's venue, the one its cell is at; the day list alone may show
  *All venues* ([the day list](#the-day-list)).
- **Unsaved edits are asked about.** Every staff editor that holds typed text
  says so while it holds edits not yet saved: a venue's details, a court's
  rates, a cash-up count, and the venue's rules, waiver, cancellation terms,
  booking alerts, tax, access, add-ons, peak and dated hours and prices, launch
  windows, payment settings, notices, a class's, a tournament's or a league's
  details, a new staff account, a closed day being typed and the like
  (`useUnsaved`, or `useDraft` for a form measured against what it last read or
  saved, so a value typed and then put back counts as nothing changed).
  *Unsaved changes* shows by a venue's or a court's *Save*. Changing tab or
  venue, a line of [Today](#today) that opens another tab, and the browser's
  Back or Forward between the dashboard's own addresses ask first, in the
  site's own dialog (*Leave without saving?*, *Stay here*): on Back the address
  is put back to the screen still shown while it asks, *Leave without saving*
  then goes back, and a second Back while the dialog is open does not ask
  again, so nobody is held on the page. Closing or reloading the page, or
  leaving for another page, asks in the browser's own words. Nothing unsaved,
  nothing asked (`components/admin/unsaved.tsx`). Not yet registered: the
  walk-in sheet, a court's links and its inductions form on Courts & rates,
  and choosing a message's recipients. Inside the booking rules and the dated
  changes, switching the level, the court or the kind of change, or opening a
  change waiting, asks the same question first (B271).
- **Venue details has a jump list.** At the top of the tab, *On this page*
  names each part of a venue's page (details and hours, listing and location,
  facilities, photos and extras, messages to customers, who may book, rules
  and cancellation, alerts, tax and notices), a group for each branch where a
  business's manager runs several, the venues by name for the owner, and then
  closed days, online payments and staff accounts. A part is one tap away: it
  comes to the top of the screen at once, the focus on its heading, with the
  address unchanged; each part has *Back to sections*, outside the settings a
  manager changes, so front desk has it too. The guide's and the checklist's
  places (`venue-hours-…`, `venue-counter-…` and the rest) are inside their
  parts as before (`components/admin/VenuesTab.tsx`).
- **A save says what it did where it was made.** On Venue details and Courts
  & rates, saving a venue's details, its map pin, a closed day or a court's
  row says so beside that button; what has no place of its own goes in the
  banner at the top of the tab. When that changes out of sight, the same
  message floats at the foot of the screen instead (a notice for six seconds,
  an error until it is closed) and the page stays where it is
  (`components/admin/Outcome.tsx`).
- **Closed days read as dates.** A closed day is written as staff screens
  write a date (*Tue, 8 Jan 2030*) with *Re-open* beside it.
- **A refusal only a manager may override says what to do next.** It says
  to ask a manager, and where a manager does it, by the tab's name (*on
  Bookings*, *under Tournaments*, *under Classes*) or, for the panels at the
  foot of a manager's dashboard, the panel's (*No-show marks in open games*,
  *Supervised youth groups*), in English, Malay and Chinese, and in Tamil
  where the refusal is said in it (`tests/manager-refusals-next-step.test.ts`).
  What is refused is unchanged. A refusal that already gives another way
  (*Take payment now*, *Ask the venue for a forfeit instead*) keeps it; the
  plain *Ask a manager.* of a manager's settings names no tab, since it is
  sent for many of them.
- **A tab named is a way to it.** The first run's steps for a real venue, and
  the notice of an account with no venues yet, name each tab as the account's
  own tab bar does (*Branches & staff* to a business's manager), as a button
  that opens it.
- **The set-up checklist at the top of the dashboard has a longer form.** Its
  steps are the *Guide → Set up* plan's, needed and done by the same rule
  (`setupSteps`); the journey adds the questions, the rest of the plan and *Try it*
  ([the setup journey](venue-guide.md#the-setup-journey)).
- **A small "?" beside some controls explains them.** On the screens for booking
  rules, shared and linked courts, peak and dated prices, discounts, passes and
  memberships, guardians, cancellation terms, the cancel panel, a lesson's coach,
  unattended hours, test bookings and a refusal at the counter, it opens what the
  guide says of that subject for this venue and the reader's role, read only
  when opened ([contextual help](venue-guide.md#contextual-help-and-discovery)).
- **The day list and the schedule keep up by themselves.** While on screen
  they read the day again every minute, and at once on coming back to a tab
  hidden for a while; not while hidden. Only their data is read: what is
  being typed stays, and so does a refusal on screen, until staff act or
  dismiss it. *Updated 6:31 PM* says when, on the venue's clock. An
  answer for a day left since is dropped.
- **A list that could not be read says so**, with *Try again*, rather than
  its *None yet* (tournaments, leagues); any answer that is not the app's is
  said as such in the staff language, never as a parser error
  ([HTTP routes](../architecture/http-api.md#how-every-route-behaves)).
- **Every field has a name** a screen reader says and a person can still read
  once they have typed: a visible label (the class form) or, where a row has
  no room for one, an `aria-label`; a placeholder is never the name.
  `tests/form-labels.test.ts` reads every staff component and fails on a
  field without one (`tests/components/staff-place.test.tsx` for the rest).
- **Dates and counts read as words.** The day list, schedule, reports range,
  occupancy week, cash-up and counter days write their date out beside the
  field in the staff language; the takings chart names its months; one
  player is *1 player*; a figure risen from almost nothing (more than ten
  times) says *new* rather than a percentage.

Tests: `tests/dashboard-areas.test.ts`, `tests/dashboard-split.test.ts`,
`tests/components/dashboard-usability.test.tsx` (one venue, unsaved edits,
a save's result, closed days, the door's button),
`tests/components/unsaved-edits.test.tsx` (the editors registered, Back),
`tests/components/venue-sections.test.tsx` (the jump list),
`tests/components/day-list-kept.test.tsx` (the day list's filters and venue,
a booking's credit and passes), `tests/manager-refusals-next-step.test.ts`,
`tests/components/more-settings.test.tsx`,
`tests/components/tournaments-tab.test.tsx` (the address, read-only
settings), `tests/components/reports-weeks.test.tsx` (*new*, month names)
and `tests/components/desk-sees-what-it-may.test.tsx`.

## Retiring a court

A court is never deleted: what it sold names it for as long as that is kept. A manager **retires** it instead, under *Courts &
rates → Retire a court*, at the foot of the tab since it is rare ([ADR 0118](../architecture/decisions/0118-a-court-is-retired-not-deleted-and-only-a-branch-that-sold-nothing-is-removed.md),
`src/lib/court-retirement.ts`, migration 0614, `POST /api/admin/court-retirement`).

- **Confirmed in the site's own dialog**, naming the court. Managers only (`MANAGER_ONLY`); the front desk sees the section
  read-only. Logged (`court.retired`, `court.brought_back`).
- **Off sale from that moment.** It leaves the booking page and its grid, search and the venue's count of courts, the any-court
  choice, the staff schedule from the day it was retired (days before it still show what it held), and every court picker on the
  dashboard. Every path that books refuses it with *{court} is no longer booked here* (`COURT_RETIRED`, in the four customer
  languages): online, at the counter, by the venue's API, a weekly series, a quote, a move onto it, a class or a class moved onto it.
  The database refuses any new hold of its time for a customer as well, so a booking that read the court just before it was retired
  is refused when it writes.
- **Out of the figures from that day.** Reports and the occupancy grid count none of its hours as sellable from the venue's date
  it was retired on, and keep the days before; live occupancy and the go-live checklist leave it out
  (`tests/court-retirement.test.ts`, *offers nothing in the reports and the occupancy grid*).
- **Refused while anything depends on it.** A booking not yet over (a test booking too), a class session to come, time held for
  somebody (a waiting-list offer, an application's slot, players being found for a game, a proposed new time), a tournament or
  team-league match on it, an event still to run that lists it among its courts, a block an event put on it, or a link with another
  court. The refusal lists each with its code or name and its date, up to 50; **nothing is cancelled or moved for it**: the manager
  moves or cancels each through the day list, the class, the event or *Linked courts*, which tell the customers as they always do. A
  block the venue put on it for itself (maintenance) does not keep it.
- **Nothing is deleted.** Its past bookings, their receipts and credit notes, payments, reports, the sales journal and the activity
  log keep its name; it is read by its id wherever something it sold is shown.
- **Retired** lists the venue's retired courts for all staff, each with the day it was retired, and *Bring back* for a manager, which
  puts it on sale again as it was, within the courts a venue may have itself.

Tests: `tests/court-retirement.test.ts` (a booking still to come refuses it and stays as it was; off sale on every path and in the
grid; the database refuses a claim written after; past bookings, receipts and reports keep its name; bringing it back restores sale;
the desk is turned away).

## Removing a branch still being set up

A branch that has **never gone live and never sold anything** is only its business's set-up, and may be removed outright: *Venues &
staff → Add a branch*, *Remove* beside a branch *being set up*, confirmed in the site's own dialog naming it
([ADR 0118](../architecture/decisions/0118-a-court-is-retired-not-deleted-and-only-a-branch-that-sold-nothing-is-removed.md),
`src/lib/branch-removal.ts`, `DELETE /api/admin/branches`).

- **Who.** The business's manager, or the platform owner (*Remove* beside a branch still being set up in the list of businesses); not a branch's own manager, nor the front desk.
  Logged under the business (`venue.branch_removed`), since the branch's own log goes with it.
- **Which.** Never live (not published, no approved application, no close-down started), not the business's only branch (a business
  that never goes live is cleared away by the [stale-draft purge](../product/marketplace.md#running-the-marketplace)), and holding nothing sold or
  anybody's: no booking (but a cancelled test booking with no money taken and no customer's account, the set-up checklist's
  trying-out), payment, receipt, pass, membership, entry or customers' details, nor a staff account based there, nor a promo
  code of its own that has been used or is offered at another branch (removing the code would take that use's record or
  the other branch's offer with it).
- **What goes with it:** its courts, rates and rules, classes, events, photos, its draft application and its own activity log; the
  database's foreign keys say what else, as for the stale-draft purge.
- **Anything else is refused**, naming what it holds with counts. A branch that has gone live closes for good through a
  [close-down](../product/marketplace.md#closing-a-venue-for-good), which settles what its customers hold.

Tests: `tests/branch-removal.test.ts` (one started from another's set-up is removed, its source untouched, and logged; a paid
booking, a pass sold, a standing booking or a customer's details refuse it; a live branch is pointed to the close-down; the only
branch is kept; the desk, a branch manager and another business's manager are turned away; every foreign key into venues and courts
is classified).

