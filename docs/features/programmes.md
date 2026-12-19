# Classes and coaching

Authoritative for instructor-led classes and terms, one-to-one coaching, and
the women-only and men-only rule that classes, open games, tournaments and
leagues share. Tournaments and box leagues are in
[tournaments and leagues](tournaments.md); open games and matchmaking in
[open games and matchmaking](matchmaking.md).
Status: [feature status](../product/feature-status.md#classes-and-coaching).

## Classes

A class is an instructor-led session held on a shared facility. While it runs
the resource is **reserved** (a claim on the court for the session's exact
minutes): that time disappears from general booking and
from cross-venue search, and a walk-in attempt is told to enrol instead. A class
cannot be laid over existing bookings, or over another class.

An enrolment is deliberately just a booking with a `class_id`, so it inherits
everything bookings already do — a code, a QR check-in, payment tracking,
cancellation and no-shows — instead of growing a parallel system. The only
override is price: an enrolment is charged the class's per-person rate rather
than the court's hourly one, or nothing where the person's membership includes
the class ([classes included in a membership](pricing.md#classes-included-in-a-membership)).

**Paying online to hold a place.** At a venue that asks for payment online to
hold what is booked ([paying online to hold a booking](payments-and-credit.md#paying-online-to-hold-a-booking)),
an enrolment made online and still to pay is **held**: for the venue's minutes
(`hold_minutes`), never past the start of the class, and let go if it is not paid,
its place offered to the class's waiting list, exactly as a place claimed from
the waiting list is held ([ADR 0070](../architecture/decisions/0070-class-places-held-for-payment-and-several-offers-at-once.md)).
A held place counts against the class's places while it is held, so it cannot be
sold twice; paid, it stands and the confirmation goes out; the customer is told the
time it is held until, and nobody is told the place is theirs before then. It holds
every kind of enrolment alike: one session, a whole term (each session's place, paid
in one bill, each let go on its own class's terms), and a family's or group's
places (one enrolment per person, held and let go together). What is **not** held:
enrolments made at the counter (paid as they are made, or on the venue's word to
pay later), ones paid at once from credit or a pass, free ones, and venues that do
not ask for it. A payment that lands after the place was let go is owed back
(*Refunds owed*), never reviving it ([DEC-14](../audits/business-decisions-2026-11-06.md)
is not changed).

Classes can repeat weekly for a term (up to 12 weeks) under a shared `CL-`
series code, on the first date's weekday or on **several weekdays** chosen (a
Monday and Wednesday class: each chosen weekday in each of those weeks, the first
date's always among them; `classDates` in `src/lib/class-schedule.ts`). Every
date is made and checked as a weekly series's are: the opening hours and closures
on the first date of each weekday, the start not yet passed, launch and tide
windows, the coach, supervision and every date's clash with bookings, blocks or
another class, which refuses the whole series and makes none of it
(`tests/class-weekdays.test.ts`, `tests/components/classes-terms.test.tsx`).
**Repeat for next term**: the Classes tab lists each
series running or ended in the last eight weeks, and repeating one fills in the
form to schedule a class with the term after it: the same class, instructor,
place, price, places, the last session's times and [what it says about
itself](#what-a-class-says-about-itself), on the same weekdays and for
as many weeks (sessions over weekdays, a cancelled week counted), from the first
of its weekdays in the week after it ends (weeks start on Monday; `nextTerm` in
`src/lib/class-schedule.ts`, `termsToRepeat` in `src/lib/class-terms-to-repeat.ts`). Nothing is scheduled until
the manager checks the form and schedules it, and then as any series is, with
[current students first](#current-students-first-for-the-next-term) for the days the manager sets.
Cancelling a class releases every enrolment and returns the hours
to general booking. The class is locked and its roster read in the same transaction as the cancellation, so an
enrolment or a waiting-list claim at the same moment either lands first (and is cancelled, refunded and told with the
rest) or is refused `CLASS_CANCELLED`: no confirmed enrolment is ever left in a cancelled class. A class that **has
ended** cannot be called off by hand, by a closed day, a rain-out or a court taken out of service (it was held, and the
money was for a session that ran; its register stays open); one under way can.
**Calling a class off closes its waiting list** in the same transaction: every entry still waiting or holding an
offer is ended (it leaves the customer's *My waiting lists* and the staff list; an offer's link stops working and
its unsent message is given up) and each person is told once, by email where they gave an address, in their
language (kind `waitlist_ended`, keyed by the entry, so a retry tells nobody twice). A person joining at the same
moment either lands first (and is closed and told with the rest) or is refused `CLASS_CANCELLED`. The class's
instructor, where it is one of the venue's coaches with an address, is told once that it is off and out of their
schedule (`coach_lesson`, once per class), by every route that calls a class off (staff, a closed day, a rain-out,
a court out of service). **Changing the coach** of a class (`changeClass`) tells the coach who stops and the coach
who starts, once each per change, in their own language; a name, price or places change, or a coach left as it was,
tells no coach.
Staff see a roster per class with each attendee's check-in
state.

**On the staff screen.** The schedule form offers the shared places a class can
run in (a capacity above 1) and names any court it leaves out, with what to do:
give it a capacity above 1 under *Courts & rates* (a court with a number of
places is not offered: [roadmap](../roadmap/roadmap.md)). What scheduling did,
or why it was refused, is said beside *Schedule*; *Repeat for next term* says it
filled the form on the form itself. Dates are in words throughout (the list, the
terms, the coach conflicts, the roster). On a phone each class is a card with its
places, waiting and buttons in sight. Each scheduled class has *Copy link* and
*Share on WhatsApp* for its page (`/classes?class=:id`, which opens it to enrol
wherever it is in the diary, even beyond the next 14 days the list shows).

**Enrolling somebody else.** A signed-in adult enrols themself, people they
manage, or both; staff at the counter enrol a child the venue knows with a
guardian on the number given ([booking for somebody else](booking.md#booking-for-somebody-else);
`enrolPeople` in `src/lib/store.ts`). Each person gets a place and an
enrolment of their own, at the class price, named on the roster, checked in,
cancelled and refunded as themself; the adult takes a place only when ticked.
Each session has an [attendance register](#attendance-registers) of its own.
All or none: a class with one place left takes neither of two children
(`CLASS_FULL`), and the class row is locked while its places are counted so
two guardians cannot take its last place for different children. Somebody
already enrolled is refused by who they are: the adult by their own number
taking part themself, a child by their id, so siblings sharing a parent's
number are enrolled separately. A women-only or men-only class asks the adult
to confirm it on behalf of the people they enrol. The confirmation goes to
the adult and names each child; their [waiver](venue-operations.md#waivers)
is agreed for each. A full class's waiting list keeps the same people
([waitlists](booking.md#waitlists)).

**One child withdrawn, the others staying.** Each person's enrolment is a
booking of its own, so a guardian withdraws one child by cancelling that
child's enrolment, on the venue's cancellation terms; the sibling's stays,
and the freed place is offered to the class's waiting list. Taking somebody
off an enrolment as if it were a booking of several is refused with that
reason (`ENT_WITHDRAW_CLASS`; [taking one person off a booking](booking.md#taking-one-person-off-a-booking)).

**A class at a members-only venue** is a members' session: each child
enrolled needs their own membership, or a family membership naming them, on
the class's date, not today (`ENT_MEMBERS_PLACE`; `MV6_ENDS_BEFORE` where
theirs ends before it, with where to renew), and so does joining its waiting
list for them ([membership validity](pricing.md#membership-validity)); a parent who is not a member may enrol their member child
([who a venue is for](booking.md#who-a-venue-is-for-public-members-only-private)).


### Finding a class

The public page *Classes and coaching* (`/classes`) lists the next fourteen
days' classes across the venues customers may reach, by day, at most six of
one venue's a day
([ADR 0082](../architecture/decisions/0082-the-classes-page-offers-only-choices-that-lead-to-a-class.md)).
The choices on it are only those that lead to a class, each with how many:
the activities that have classes, the next fourteen days (each with how many,
on the shared date strip of [ADR 0083](../architecture/decisions/0083-one-date-strip-with-each-days-count.md)), the areas (when there
is more than one), and *near me* or near a place typed, which shows how far each
class is and puts each day's nearest first, then by time
([near somewhere](discovery.md#near-somewhere)). Each choice's counts take the others into account. With nothing for
the choices made, the page says so and offers every class instead, and a court
for the activity chosen. On MySenam's own site the navigation always offers
*Classes*, and with no class at all coming up the page also says that venues and
coaches list their classes here and offers *List your classes*
(`/list-your-venue`); on a venue's storefront, or an install of one business, the
navigation offers it only while a class is coming up in those fourteen days or
one of its venues shows coaching ([below](#finding-coaching)), and
the page itself stays reachable
([ADR 0095](../architecture/decisions/0095-classes-always-offered-on-mysenams-own-site.md)).
Each day is headed in words (*Today · Fri, 11 Dec*, *Tomorrow · …*, then the
day), and each class's card says what it is by the activity's own name
(*Gym · with Ravi · Arena (Cheras)*), its time, its own configured fee in
its own unit, a place for one person at that session (*RM30 a person*, or
*Free*), never a court's rate
([prices on a card](discovery.md#prices-on-a-card)), and the places left
(`tests/components/classes-coaching.test.tsx`).
On a phone each class's card puts its time beside the class and its price,
places left and *Enrol* at its foot, the button at the right; on a wider
screen they are one row (`tests/components/dates-and-cards.test.tsx`).
Where classes say them ([what a class says about
itself](#what-a-class-says-about-itself)), the page also offers a **level** (only
levels some class says; a class for all levels counts for each, and one that says
no level is not found by a level) and **Suits age** (shown while a class has ages:
a class within its ages, or one with none), each counted with the other choices.
The page opens on an activity and a day given in its address (`?sport=`,
`?date=` within the fourteen days, `?level=`, `?age=`), which is how search links
to it; `?class=` opens one class's enrolment, however far ahead it is (the link in
the [next term's email](#current-students-first-for-the-next-term)). A venue's own
page lists its next classes (up to six in fourteen days) with what each says about
itself, each linking to it. Enrolling
several people (a parent and children) takes a place each at the class's price,
and the form says so before the button (*3 places × RM20.00 = RM60.00*), the
button showing the whole (`tests/components/booking-as.test.tsx`). Enrolled,
the confirmation says the class, its date, time and venue, and offers a
calendar entry (a file, or Google Calendar) and the booking's own My Booking
link; for a whole term, those cover the session chosen. *Share on WhatsApp*
sends a friend the class, its date, time and venue and the classes page on
that day (`/classes?sport=…&date=…`), never whom the place is for nor the
booking's code (`tests/components/booking-dialogs.test.tsx`).

### What a class says about itself

The team's decisions of 23 November 2026, the owner having delegated them. A manager
says, in the class editor (*Classes → Change*, for that session or ticked for the
rest of its weekly series) and when scheduling a class
(`src/components/admin/ClassDetailsFields.tsx`; `readClassDetails` in
`src/lib/class-entry.ts`):

- a **level**: one of the app's playing levels (beginner, intermediate, advanced,
  competitive) or *All levels*;
- an **age range**: from and to, in whole years from 0 to 99, either or both
  (empty is any age);
- a short **description**: plain text up to 500 characters, with no phone number
  or email address (the rule a [game's note](matchmaking.md#a-games-note) keeps,
  `contactDetail`);
- **equipment**: provided, bring your own, or some provided, with an optional note
  up to 120 characters (no contact details either).

Each is optional; a class that says none shows none. They are shown as small labels
and the description on the class card of the [classes page](#finding-a-class), in
full (with the equipment note) in its enrolment dialog, and on the venue's own page
under its next classes (`src/components/ClassFacts.tsx`). *Repeat for next term*
carries them. Changing them tells nobody (like a price change), and nobody already
enrolled is checked again against new ages. Each change is in the activity log with
the class's other changes (`class.changed`).

**Ages are enforced on enrolment, by the age declared** (`ageVerdict` in
`src/lib/class-entry.ts`), as tournaments do, with the same helper (`ageOn`): whole
years on **each session's date**, never verified.

- A person an adult manages (a child) is enrolled only by the date of birth the adult
  declares for them on the form, within the range on the session's date
  (`CLASS_AGE_NEEDED`, `CLASS_AGE_OUTSIDE`).
- An adult taking their own place is checked by their declared date of birth where
  they give one (`CLASS_AGE_YOU_OUTSIDE`); otherwise they tick that they are within
  the ages on its date (`CLASS_AGE_CONFIRM`), recorded as their word.
- A term is checked session by session: a session whose date puts somebody outside
  the range is skipped and named, as a full one is.
- Joining the waiting list asks the same, and a claimed offer uses what was declared
  then (the session's date is the same). **At the counter** (decided 23 November 2026,
  the owner having delegated it), staff queue somebody for a class with ages by
  entering what the customer declares: their own age on the class's day, or a
  guardian's declared date of birth for a child; it is recorded as declared (`age` or
  `birth_date`), never verified. Only staff may enter an age that way. The venue's API
  key carries no declared ages, so it cannot queue anybody for a class with ages
  (`CLASS_AGE_API`).
- **Staff at the counter** may enrol somebody outside the range with a reason (3 to
  300 characters): the refusal tells staff, and only staff, that they may
  (`ageOverridable`), and the enrolment is logged (`class.age_override`) with the
  reason, as other counter overrides are. A customer sending a reason is refused
  (`CLASS_AGE_STAFF_ONLY`).
- What is kept, per place (`class_age_checks`, migration 0378): the age worked out
  and how (a declared date of birth, an age declared at the counter, the adult's word,
  or staff's override with its reason and who), never the date of birth itself, and never as verified
  ([privacy](../architecture/privacy.md#participants)). Staff see it on the roster.
- A make-up place (a place in a class the person is in already) is not asked again.

### Current students first for the next term

When a manager schedules from *Repeat for next term*, they may set a **priority
window**: 7 days by default, 0 to 14 (0 is none). Its last day is the venue's today
plus the days less one (7 days from a Monday run to the Sunday); until the end of that
day only people enrolled in the series repeated may take places in the new series:
the same participant, or the customer by the account or the phone number the booking
records (`priorityRefusal` in `src/lib/class-entry.ts`). Everybody else is refused
`CLASS_PRIORITY`, saying until when and when it opens; that holds on every path
(online, the counter, a term, a family, joining the waiting list). **A manager** at the
counter may enrol somebody during the window with a reason of 3 to 300 characters
(decided 23 November 2026, the owner having delegated it): the refusal tells a manager,
and only a manager, that they may (`priorityOverridable`), and each such enrolment is
in the activity log with the reason (`class.priority_override`). The front desk may not
(`CLASS_PRIORITY_MANAGERS`), so the window keeps its meaning, nor may a customer. Places are **not
held or charged**: it is first claim only. After the window the series is open to
everyone, and its waiting list works as any other. The class card says *Current
students first until …* while it lasts.

Each such student is told **once**, by email where the booking has an address, one
email per address however many places they had, in the language they booked in:
*Your place in {class} next term: book by {date}*, with a link to the new series' first
session on the classes page (`notifyNextTermPriority`; kind `class_next_term`, keyed by
that session and the address so a retry tells nobody twice;
[messaging](../integrations/messaging.md)). Nobody hears from a venue that has never
been live. The window is set when scheduling and is not changed afterwards
([known limitations](../roadmap/known-limitations.md#what-a-class-says-about-itself-its-ages-and-the-next-term)).

### Terms

A class scheduled weekly can be joined for every session left at once, from
the classes page: *Every week to the end: 8 sessions, RM216*
(`enrolInTerm` in `src/lib/store.ts`). Each session is its own enrolment, as
if joined one by one, sharing a series code so they are confirmed in one
message and paid in one bill. A session that is full, or that the customer
is already in, is skipped and named. Enrolling several people, each session takes all of
them or is skipped and named: never some of a family in one week. When
scheduling a weekly class, the
venue can take a share off each session (up to 50%) for joining the whole
term. A class in the diary can be joined however far ahead it is: the
booking window is for courts, while the venue's house rules on how far ahead
people may book still apply.

### Changing a class

A manager changes a class that has not started from *Classes → Change*
(`PATCH /api/admin/classes/:id`; `changeClass` in `src/lib/class-changes.ts`):
its name, instructor, places and price, for that session or, ticked, for it
and every later session of its weekly series that has not started. Its time
and court are not changed here ([moving a class](#moving-a-class) does that).
Its instructor is a name typed, or one of the venue's coaches
([a class's instructor as one of the venue's coaches](#a-classs-instructor-as-one-of-the-venues-coaches)).

- **More places**, up to what the room holds: the first person on the class's
  waiting list is offered a place at once, through the waiting list's own
  offer (`offerClassPlace`), as when somebody cancels. The waiting list offers
  every free place, to as many entries as the places fit
  ([several places free](booking.md#waitlists), [ADR 0070](../architecture/decisions/0070-class-places-held-for-payment-and-several-offers-at-once.md)),
  so a rise of several places offers them all at once; a place no entry is
  waiting for is open to enrol. No place is offered once the class has
  started or with fewer than 5 minutes to go, and an offer ends at the start at the
  latest ([how long an offer lasts](booking.md#how-long-an-offer-lasts)).
- **Fewer places**: never below the people enrolled and the places held by
  live waiting-list offers, counted under the class's row lock, the lock
  every enrolment takes, so a cut and an enrolment at the same moment never
  overfill it. For a series, one session that cannot go that low refuses the
  change for all of them, naming its date.
- **Price**: for enrolments made from then on. Each enrolment keeps the price
  it was made at (its own `total_price`), paid or not, so nobody already
  enrolled is repriced and no receipt changes.
- **A new name or instructor** is told to the people it changes something
  for: everybody enrolled in a session changed, and everybody holding a live
  waiting-list offer of a place in one (`notifyClassChanged` in
  `src/lib/notify.ts`). One email per person per change, however many
  sessions of the series they are in (*3 weekly sessions, the first …*), in
  the language they enrolled or joined the list in, saying what it was and
  what it is; an offer's email carries the offer's own link. By email only,
  where they gave an address (kind `class_changed` in the venue's list of
  messages): it needs no WhatsApp template, and the class still runs when and
  where it did. A change of price or places tells nobody: the price is for
  enrolments made from then on, and the places change nothing anybody signed
  up for. Nobody hears from a venue that has never been live.
- Each change is in the [activity log](reporting.md#staff-activity-log)
  (`class.changed`) with what it was and what it is; front desk is refused
  (`MANAGER_ONLY`), as for scheduling and cancelling classes.

Scheduling a class (`class.scheduled`) and cancelling one (`class.cancelled`,
with a `booking.cancelled` under each enrolment's code) are in the activity
log too.

### Moving a class

A manager, or front desk at its own venue ([below](#front-desk-moves-and-approval)),
moves a class that has not begun to another date, time or court from
*Classes → Move* (`POST /api/admin/classes/:id/move`; `moveClasses` and
`previewClassMove` in `src/lib/class-moves.ts`; migration 0281). Moving is not
cancelling and enrolling again: everyone keeps their place, their code, what they
paid and the price they were charged. Scheduling, changing and cancelling a class
stay a manager's (`MANAGER_ONLY`).

- **What moves.** *This session only*; *this session and the later ones of its
  weekly series*; or *the whole term* (every session of the series not yet begun).
  The chosen session goes to the new date and start (its length is kept) and, where
  given, the new court, which must be a shared facility of the same venue that offers
  the class's activity and holds the class's places. Every other session shifts by the
  same days and minutes, so a series with exceptions (one week already at another time)
  keeps them relative to the rest; a court given is every moved session's. A session
  already begun, one cancelled, and one already where the move would put it are left
  alone and named in the preview (`skipped`). The chosen session must not have begun
  (`CLASS_STARTED`).
- **All or none, the new time held first.** In one transaction under the classes' row
  locks (the lock every enrolment takes, so an enrolment and a move at the same moment,
  or two staff moving one class, cannot leave a session half moved): the sessions are
  read again and refused as changed (`CLSA_MOVE_CHANGED`) if anything moved, was cancelled
  or begun meanwhile; the old claims are let go (all of them first, so a series moved by a
  week lands on its own old times) and each new time is claimed in date order, courts
  before coaches, as a booking is moved (`reclaimBooking`); then the class and each
  confirmed enrolment's court, date, minutes and moments are updated. A time that is taken
  rolls everything back: the old times stay, and nothing is ever released without the new
  time held. The database decides (the exclusion constraints and the capacity trigger on
  `claims`, and `coach_claims`); the preview and the early refusal read the same rules to
  say what is in the way.
- **What is checked for each session**: attendance taken (`CLSA_MOVE_ATTENDANCE`: a session
  somebody has been checked in to is under way whatever its start says; the move asks for a
  verified check-in only (the desk's, or a customer's own QR check-in that staff confirmed:
  [self check-in is not verified attendance](venue-operations.md#self-check-in-is-not-verified-attendance),
  ADR 0058), so a tap on a link from anywhere no longer stops a class being moved; it does not ask for a mark in the
  [attendance register](#attendance-registers), which a lesson's move does ask for), the court (`CLSA_MOVE_COURT`; another venue's court
  is not said to exist), the venue's hours, closed days and the past (`CLSA_MOVE_HOURS`,
  `VENUE_CLOSED`, `SLOT_PAST`), what holds the court then, with its buffers (`CLSA_MOVE_CLASS`,
  `CLSA_MOVE_BOOKED`: a class, a booking, a block, a rained-off or out-of-service time), the
  instructor where it is one of the venue's coaches (their hours and days off, and any lesson or
  class of theirs: [below](#a-classs-instructor-as-one-of-the-venues-coaches)), and on a
  members-only venue that everyone holding a place is still a member on the new date
  (`membersOnlyRefusal`, ADR 0026: no override goes past it). A refusal names each session in the
  way (`conflicts`). The **roster check** for a staffed session (a range officer, instructor or
  lifeguard on the new time) is `classRosterRefusal` in `src/lib/class-moves.ts`, which asks the
  roster ([who supervises a session](venue-operations.md#who-supervises-a-session)) as scheduling a class does, in the plan and
  again under the lock; the supervisor of each moved session is recorded afresh.
- **The preview** (`preview: true`) changes nothing: each session from and to, who is enrolled
  and waiting, who holds a pass entry or a membership's benefit, what is in the way, and the
  message each person will be told, in their language and on which channels.
- **Everyone is told once.** Each person holding a place in a moved session gets the venue's
  usual *booking changed* message (`booking_rescheduled`, the WhatsApp template `msg.rescheduled`,
  so nothing there changes; email, and WhatsApp where the venue sends urgent news) in their own
  language, however many sessions of theirs moved (*3 weekly sessions, the first …*, with where it
  was), with a calendar file carrying every session at its new time under the booking's code, the
  notice they acknowledge, and a notice on the dashboard's list (*Needs attention*) for the desk to
  ring, which an address-less person also has. Somebody on the waiting list is told by email, with
  the offer's own link where one is live; they keep their place. A coach teaching it is told once, in
  their language. A venue that has never been live tells nobody. Each message is written once
  (dedupe key `classmove:<move>:<person>`).
- **A customer who cannot make the new time may cancel for everything back.** The message carries a
  private link (`/class-move/<token>`, one for a person's places in that move), open until the
  install's window after the move (`class_move_rules.refund_window_days`, install data, 7 days, no
  screen) or the session's original start if that is sooner, per place. Opening the page cancels
  nothing; the customer taps and confirms (`POST /api/class-moves/cancel`, rate limited like the
  *Seen it* link). It is the venue's own cancellation of an enrolment, the path of a class the venue
  calls off (`venueCancel`, cause `class`): everything paid goes back as it was paid, a pass entry
  once (`refundBookingToPass`), credit as credit, what was paid online through the gateway as the venue
  cancels (`refundCancelled` with `byVenue`, never credit the customer did not choose), a counter payment
  owed back for staff to settle ([owed back after the venue cancels](payments-and-credit.md#owed-back-after-the-venue-cancels)),
  the place offered to the waiting list, a customer's confirmation of the cancellation; once (a
  second tap finds it cancelled). After the window the link says so and the usual terms apply from
  the booking. Nothing is refunded unless the customer cancels.
- **Logged.** `class.moved` with the first session from and to, how many moved and how many were told;
  the cancellation at the link is a `booking.cancelled` under the booking's code by *Customer, at the
  class-move link*.
- **Seen at once.** The public classes page, search, the venue's calendar feed and a coach's schedule read
  the class's row and claim, so they show the move as soon as it is made.
- **Not here**: moving one booking, a lesson or a weekly series of bookings
  ([moving a weekly series](booking.md#moving-a-weekly-series)); the attendance register; coach pay.

### Can't come to a class

A customer, or a child's guardian, says somebody cannot come to a class
session from the place's card on the account page or on My Booking (*Can't
come*; `src/lib/absence-notices.ts`, `src/components/CantCome.tsx`,
`GET/POST /api/my/bookings/absence` and, by code and number,
`/api/bookings/absence`; migration 0357). A class enrolment is one person's
place, so it is that person.

- **Before the venue's free-cancellation cutoff**, for whoever booked it (the
  account that made it, or by its code and number), can't come *is*
  cancelling: the same cancel the card always had (`customerCancel` in
  `src/lib/store.ts`), on the terms the booking was sold on, with its refund
  exactly as before, the place offered to the waiting list. A notice is
  refused then (`ABS_CANCEL_INSTEAD`), so nobody gives up a refund they are
  owed by tapping the wrong button.
- **After the cutoff, until the session starts**, it is an **absence notice**:
  the person is marked *excused* in the [register](#attendance-registers), as
  the customer's word (`marked_by_kind` `customer`, never verified), shown to
  staff and the instructor as *Excused (told by the customer)* and on the
  customer's *Attendance* as *Excused (told in advance)*. The place is kept and
  **nothing is refunded**: no money, pass entry, membership benefit or credit
  moves, no strike is counted and the place is not offered to the waiting list.
  A late cancellation where the venue's terms allow one (a share kept, or giving
  the place back) stays the card's own *Cancel* button, unchanged; past the cutoff
  with neither, whoever booked a paid place may [give it up for that
  session](#giving-up-one-sessions-place) for somebody else, a separate act with
  nothing refunded, or call the venue, as before.
- **A guardian who did not book it** (a live relationship to the child on the
  place: not revoked, not paused, not archived) cannot cancel somebody else's
  booking, so for them can't come is always the notice, at any time before the
  session starts, for their own children's places only (`booker: false`). Who
  told the venue (the customer or a guardian, by name) is shown to staff, never to
  the instructor.
- **The venue's marks come first.** A notice is refused on a place the desk or
  the instructor has already marked (`ABS_MARKED`) and on a register a manager
  locked (`ATTENDANCE_CLOSED`); staff may change a notice as any other mark (*came
  after all*: present), the change kept. The customer may take their notice back
  (*Coming after all?*) until the session starts, while nobody at the venue has
  marked over it (`ABS_NOT_GIVEN` otherwise). An erased account's notice keeps the
  mark and no longer names who gave it.
- **A make-up**, where the class offers them: see [make-ups](#make-ups). Once its
  make-up is used, the notice is not taken back (`ABS_MAKEUP_USED`).
- **Moving the place instead**, before the cutoff, where the class lets customers:
  see [moving your own place](#moving-your-own-place-to-another-session).
- **Giving the place up for somebody else**, after the cutoff: see
  [giving up one session's place](#giving-up-one-sessions-place).

Five things a customer may do with a class place, each its own: **cancelling the
enrolment** (the card's *Cancel*, on the terms sold: before the cutoff with the
refund; a term's weeks one by one or together), **telling the venue of an
absence** (*Can't come*: the place kept), **giving up one session's place** (the
place freed for the waiting list, nothing refunded, the enrolment's other
sessions kept), **using a make-up** (a free place in another session, earned by a
notice) and **moving the place** to another session before the cutoff.

Tests: `tests/absence-notices.test.ts` (the cancel before the cutoff and its
refusal of a notice, the notice after it moving no money, the register's and the
instructor's views, a co-guardian's notice for their own child only, a revoked
guardian and a stranger refused, the venue's marks first, taking it back, after
the start, erasure, both routes) and `tests/components/family-and-cant-come.test.tsx`
(the card's words and confirmation, the page's own cancel before the cutoff, the
co-guardian's wording, the register's label).

### Make-ups

The owner's decision of 21 November 2026, as swim and gym class systems offer
them: a class may give somebody who told the venue in advance that they cannot
come one free place in another session of the same class (`src/lib/class-makeups.ts`,
migrations 0358 and 0359, `src/components/MakeupChooser.tsx`, `src/components/MyMakeups.tsx`).

- **Offered by the class, off by default.** A manager ticks *Offer a make-up for
  an absence told in advance* in a weekly class's *Edit* dialog, with the days
  after a missed session it may be used in (30 suggested, 1 to 365;
  `classes.makeup_days`, `POST /api/admin/classes/:id/makeups`, logged as
  `class.makeups`). It is kept on every session of the class's series, as the
  class's other settings are; a one-off session has no other session to make up
  in (`MAKEUP_NO_SERIES`). Front desk cannot change it (`MANAGER_ONLY`).
- **Earned** by an [absence notice](#cant-come-to-a-class) given after the venue's
  free-cancellation cutoff and before the session starts, on a session of a class
  that offers make-ups: one make-up for that place (`class_makeups`: the session,
  the booking's place, the participant or account, the notice), until the missed
  session's date plus the class's days. Once per notice: telling again changes
  nothing. A co-guardian's notice before the cutoff (when whoever booked it could
  still cancel) earns none. Turning make-ups off later leaves those earned as they
  are.
- **Withdrawn while unused** when the notice is taken back (*Coming after all?*), or
  when the venue marks over it with present, late or absent (a mark of excused by
  staff keeps it). Given again after being taken back, the notice earns a new one.
  Once used, the notice cannot be taken back (`ABS_MAKEUP_USED`), and a later mark
  over it leaves the make-up place as it is. An unused make-up also lapses when the
  missed place itself is cancelled afterwards (a late cancel the venue's terms
  allow, the venue calling the session off and refunding it, or the customer
  [giving it up](#giving-up-one-sessions-place) for somebody else), so nobody has
  two places for one missed session; taking a place given up back brings it back.
- **Used** before it expires by whoever may act for the place: the booking's own
  customer (the account that made it, or by its code and number on My Booking), or
  a live guardian of the child on it (a co-guardian books it as themself). *Make-up
  available until* a date shows on the can't-come card (also once the missed
  session is over) and under *Make-ups* on the signed-in My Booking list (Account
  retains a shortcut to `/my-booking#makeups`), with *Choose a
  session*: the same class's other sessions still to start, on or before the last
  day, with a place free (counting the waiting list's live offers) and that the
  person is not in already. One tap, asked first, takes **one place** there
  (`POST /api/my/makeups`, `POST /api/bookings/makeups`). It is an ordinary
  enrolment through the same class lock and capacity (`enrolPeople`), with the
  venue's other rules asked as for an enrolment online (open to customers, a
  members-only venue's access, its house rules, a refused number, strikes, a
  members' class's membership, its waiver already agreed), and the make-up locked
  and marked used in the same transaction, so two uses at once give one place
  (`MAKEUP_USED` for the other).
- **Given back when its place is cancelled** by the venue (the session called off,
  a closure, a rain-out, staff cancelling it from the dashboard) or by the customer
  before the venue's free-cancellation cutoff, in the cancellation's own transaction
  under the make-up's lock (`restoreMakeupTx`, the team's decision of 21 November
  2026): unused again with its original last day, or 7 days from the cancellation
  where that has passed. It is given back once per cancellation, and can then be
  used once more. A customer's cancellation after the cutoff loses it, as a late
  cancellation loses a paid place. Staff cancelling a make-up place count as the
  venue, whatever the reason they were given.
- **No money moves.** The make-up place is a booking at a price of nothing:
  no payment, refund, pass entry, credit or membership benefit, no receipt (a free
  booking has none), and the missed session's booking stays as it was, paid or
  not. Being a confirmed enrolment at no price, it counts as a booked place and
  adds nothing to takings. The missed session's place is still kept, and nothing
  is offered to its waiting list. The usual class enrolment email confirms it
  (delivery is the email integration's, not live-verified).
- **Expired** past its last day: it shows as expired and is refused
  (`MAKEUP_EXPIRED`); nothing runs to expire it, every check compares dates.
  A session after the last day is refused (`MAKEUP_OUT_OF_WINDOW`), as is the
  missed session or another class (`MAKEUP_OTHER_CLASS`).
- **Staff see** a make-up place marked *Make-up for the session of* its date in
  the class's roster and in the register, and on the missed session's register
  *Make-up earned, until* its last day, or *Make-up used on* the date it was
  used. The instructor's register shows the same, naming nobody new.
- Everything rests on the customer's word, as the notice does. Ratings and
  attendance figures are unchanged. No acceptance (UAT) scenario covers make-ups
  yet. What is still not done is in
  [known limitations](../roadmap/known-limitations.md#cant-come-to-a-class-session).

Tests: `tests/class-makeups.test.ts` (the setting off by default and a manager's,
earning one after the cutoff only and once, taking the notice back before and after
use, staff marking over, the missed session called off, a make-up place
cancelled by the venue, by staff or by the customer before the cutoff (given back,
with 7 more days once expired, once) and after it (lost), using it in a session with room of the same class within
the days and nothing else, no money moved, two uses at once, expiry, a guardian
using a child's and a stranger refused, both routes) and
`tests/components/class-makeups.test.tsx` (the card's *available until* and
*Choose a session*, asked first, after the session and by code and number, an
expired one, the account's list, the register's labels).

### Moving your own place to another session

The team's decision of 22 November 2026 (the owner left the money terms to it), approved with
*Can't come* on 21 November 2026: a class may let the booking's customer move one place to another
session of the same class instead of cancelling it (`src/lib/class-place-moves.ts`, migration 0364,
`src/components/PlaceMover.tsx`, `src/components/admin/ClassPlaceMoveSetting.tsx`).

- **Offered by the class, off by default.** A manager ticks *Customers may move their own place* in
  a weekly class's *Edit* dialog (`classes.customer_moves`, `POST /api/admin/classes/:id/place-moves`,
  logged as `class.place_moves`), kept on every session of its series; a one-off session has no other
  session to move to (`PMV_NO_SERIES`). Front desk cannot change it (`MANAGER_ONLY`).
- **Before the venue's free-cancellation cutoff only.** On the can't-come card, beside the cancel,
  *Move to another session* lists the same class's other sessions still to start **at the same price
  per place** with a place free (counting the waiting list's live offers, as an enrolment does), that
  the person is not in already, on a day the venue is open. One tap, asked first, moves the place
  (`GET/POST /api/my/bookings/move-place`, and by code and number `/api/bookings/move-place`). A
  session at another price is not offered (`PMV_PRICE`); after the cutoff it is refused
  (`PMV_CUTOFF`) and the card is the [notice](#cant-come-to-a-class) as before, with a
  [make-up](#make-ups) where the class offers them. The venue's house rules for the new date and, at a
  members-only venue, a membership on it are asked as for an enrolment online.
- **Who.** The booking's own customer (the account that made it, or by its code and number on My
  Booking), or a live guardian of the child on the place (not revoked, paused or archived), who did
  not book it; anybody else is told there is no such booking.
- **No money moves.** The enrolment keeps its booking, code, price, payment and cancellation terms;
  only its session changes (its class, court, date and times, as a class move changes an enrolment).
  Cancelling it later is on its own terms at its new time. So a place whose money is tied to its own
  session is not moved this way, and the card says why: one paid with a pass entry, spent for that
  session (`PMV_PASS`); one of a term's enrolment, sold as one at the term's share off (`PMV_TERM`);
  one still held for payment (`PMV_HELD`); a make-up place, already a free place in another session (`PMV_MAKEUP`); one
  whose session the venue moved and offered everything back for (`PMV_VENUE_MOVED`); and one already
  marked in the register or checked in (`ABS_MARKED`). The venue moves or cancels those as before.
  A place a membership [included](pricing.md#classes-included-in-a-membership), at nothing, moves only to a
  session the same membership includes on its date (live, not suspended, still covering the person), with a
  place of that month's allowance left, the place itself not counted (`PMV_BENEFIT` otherwise, and such a
  session is not listed); it keeps its benefit and its price of nothing.
- **Once per place** (`class_place_moves`, one row per booking): a second move is refused (`PMV_ONCE`).
  Staff move and cancel as before.
- **Under both classes' row locks**, taken in the order of their ids so two moves crossing between the
  same sessions cannot deadlock, then the booking's; every check is made again under them, so two moves
  of one place make one, and two places moved into one last place take it once (`CLASS_FULL` for the
  other). The place it left is offered to that session's waiting list as a cancellation's is.
- **Told** as a customer's own change of a booking: the booking's email, "changed, as you asked", with
  the new calendar invite, and the venue's change alert where it asked to hear of changes
  (`notifyRescheduled`; delivery is the email integration's, not live-verified). Staff see *Moved here by
  the customer from* the old date on the class's roster.
- What is still not done is in
  [known limitations](../roadmap/known-limitations.md#cant-come-to-a-class-session). No acceptance (UAT)
  scenario covers it yet.

Tests: `tests/class-place-moves.test.ts` (the setting off by default and a manager's, a one-off
refused, the move with the places counted and no money moved, once per place, a full session and one
held by a waiting-list offer, another price, another class, a pass entry's and a term's place, after the
cutoff, a co-guardian moving a child's place and a stranger refused, a child already in the session, the
freed place offered to the waiting list, erasure, two moves at once, two places into one last place,
both routes with the customer's email and the venue's alert) and
`tests/components/class-place-moves.test.tsx` (the card's offer beside the cancel, the sessions, asked
first, the reason a place is not moved, by code and number in Malay, nothing where the class does not
offer it, the co-guardian's card, the manager's setting); a place a membership included, moved with and
without its month's allowance, in `tests/class-allowances.test.ts`.

### Giving up one session's place

The owner's brief of 12 December 2026 (item 23): *Can't come* after the cutoff keeps the place, and that
meaning stays; giving the place up so that somebody else can have it is a separate, explicit act, on the
terms the place was sold on (`src/lib/class-place-releases.ts`, migration 0404,
`src/components/PlaceRelease.tsx` on the can't-come card).

- **When.** After the venue's free-cancellation cutoff, until the session starts, where the booking's own
  terms allow no cancelling online (the venue's default). Before the cutoff whoever booked it cancels with
  the venue's refund (`ABS_CANCEL_INSTEAD`, and the card offers nothing more); where the terms let a late
  cancellation keep a share or give the place back, the card's *Cancel* does that, saying what comes back
  (`RELEASE_CANCEL_LATE`).
- **Who.** Only whoever booked it: the account that made it, or by its code and number on My Booking. A
  guardian who did not book it gives the [notice](#cant-come-to-a-class) but cannot surrender a place
  somebody else booked (`RELEASE_NOT_BOOKER`, said on their card). A child's place is given up only by the
  account that booked it while it is still the child's live guardian (`RELEASE_NOT_GUARDIAN`), and by code
  and number not at all (`RELEASE_SIGN_IN`: sign in, so it can be checked).
- **Which places.** One person's place, paid in full (money, credit or a pass entry). Refused, with the
  reason on the card, and kept: a place not paid in full, held for payment or charged to an account
  (`RELEASE_UNPAID`: the venue settles what is owed); a place at no price, a make-up, one a membership
  includes or a free class (`RELEASE_FREE`: a late cancellation of a place nobody paid for would count as a
  strike); several people on one booking (`RELEASE_SEVERAL`); a place marked in the register by the desk or
  the instructor, or checked in (`ABS_MARKED`); kit still out (`KIT_STILL_OUT`); one whose session the venue
  moved and offered everything back for (`PMV_VENUE_MOVED`).
- **Said first.** *Give up this session's place* asks in the page's own dialog, with what it does on this
  place's terms: **nothing is refunded**, the amount paid staying with the venue, or the pass entry used for
  it staying used, even if the venue later calls the session off; for a term, only this session, the rest of
  the term staying booked; a make-up earned by a notice for it and not used is lost with the place; the
  class's waiting list first, otherwise anyone may book it; and until when it can be taken back.
- **What it does.** The enrolment for that session is cancelled as a late cancellation the venue kept all
  of (`late_cancelled`, kept 100%: what a give-back already records), with a `class_place_releases` row
  saying it was given up and by which account. No money, credit, pass entry or benefit moves: takings read
  it as kept, a membership's monthly place stays used, a paid place counts no strike. The enrolment's other
  sessions (a term's weeks) are untouched. Staff see *A customer gave up a class place for one session, nothing refunded* in
  the activity log; nobody is emailed (the card says so on the spot).
- **The waiting list, under the class's lock.** The class's row and then the booking's are locked, every
  check made again, the place given up and the class's waiting list offered it through its own offer
  (`offerClassPlace`, which takes the same lock), in one transaction: an enrolment at the same moment
  either came first or finds the place offered (`CLASS_FULL`). With nobody waiting, the place is open to
  enrol.
- **Taken back** (*Changed your mind? Take the place back*, on the card, on My Booking and on the account
  page, where a class place given up for a session still to come stays listed) until the session starts,
  only while nobody on the waiting list has been offered it since (`RELEASE_OFFERED`, even once that offer
  lapsed), the place is still free (`RELEASE_TAKEN`: somebody booked it) and the person has not enrolled
  again (`ALREADY_ENROLLED`), under the same locks: the enrolment is confirmed again as it was, its price,
  payment, pass entry and make-up with it. Given up again later, the same rules apply. Once the venue calls
  the session off, there is nothing to take back.
- **Erasure and retention.** The row names no one; an erased account's is kept without the account. It is
  deleted with the session's register (730 days).
- No acceptance (UAT) scenario covers it yet. What is still not done is in
  [known limitations](../roadmap/known-limitations.md#cant-come-to-a-class-session).

Tests: `tests/class-place-releases.test.ts` (one place freed and offered to the first waiting, the second
still waiting, nothing refunded and the term's other weeks kept; a pass entry kept used and a later call-off
refunding only places still booked; a make-up lapsing and coming back when taken back; taking back before an
offer, once, and refused after an offer, after the offer lapsed, once booked, once enrolled again and after
the start; whoever booked it, not a co-guardian, a revoked guardian, a stranger or by code for a child; before
the cutoff, terms allowing a late cancel, unpaid, free and marked places refused; a release and an enrolment
at once, a take-back and an enrolment at once, two taps at once; erasure; both routes) and
`tests/components/class-place-releases.test.tsx` (the separate button, the dialog's lines for each kind of
place, giving up and taking back by account and by code, the reasons, nothing before the cutoff, the account
page keeping a place given up on view, the words in English, Malay, Chinese and Tamil).

### Front-desk moves and approval

Front desk moves a class at the venue it works at, through the same route, preview and checks as a manager
(`moveOrRequest` in `src/lib/class-move-requests.ts`; migration 0287; [ADR 0045](../architecture/decisions/0045-front-desk-class-moves-with-approval.md)).
Nothing about *what may happen* is relaxed (the hours, closed days, what holds the court, the instructor, a members-only venue, the
roster, attendance taken, the refund window, the notices); this is who may ask. A class of another venue is not the desk's to move
(`denyVenue`).

- **The switch.** *Front desk may move classes at this venue* (`venues.desk_may_move_classes`, **on by default**; *Classes → Front desk and
  class moves (advanced)*, a manager's, collapsed until opened, in the activity log as `settings.changed`). Off, the desk is turned away
  from the route and its preview exactly as from any manager's route (403 `MANAGER_ONLY`) and the classes screen does not offer *Move*.
  A manager's move is never asked about.
- **What needs a manager's approval.** A desk's move that meets any of these is not made but asked for. Each is the venue's number, with
  the default below; every test is *more than*, so 0 means any, and each is advanced and needs no set-up.

  | Kind | Reason | Default |
  | ---- | ------ | ------- |
  | Financial | the new time or court prices differently (court time at the venue's rates, peak included; the class's own price per place never changes, nobody enrolled is repriced) | on (`class_move_price_check`) |
  | Financial | a term or series of more than one session with paid enrolments | always |
  | Financial | more people who paid, or hold a pass entry or a membership's benefit, than a number | not asked (`class_move_paid_people`, empty) |
  | Exceptional | a session moved more days than a number | 14 (`class_move_max_days`) |
  | Exceptional | more sessions than a number moved at once | 4 (`class_move_max_series`) |
  | Exceptional | a session that starts, or would start, within a number of hours | 24 (`class_move_within_hours`) |
  | Exceptional | people waiting for a place of it | always |
  | Exceptional | a session that was moved before | always |

  A same-price, same-length move with notices, even with people who paid, is not consequential: every move opens the refund window and
  nobody is refunded unless they cancel. A move across a closed day or outside the venue's hours is refused for everyone, as before: there
  is no override for a class move, so nothing to approve (the owner's decision of 5 November 2026: no manager override of availability or operating
  constraints; `tests/class-move-hours.test.ts`). **An exceptional opening is made in the venue's own scheduling and the class is then moved
  normally**: a closed day is reopened (*Closed days and special hours*), the venue's or a court's hours are set for that date only ([special hours for one date](booking.md#special-hours-for-one-date)),
  or changed *from a date* ([hours from a date](booking.md#hours-from-a-date)), and the move still meets every other rule (what holds the court, capacity,
  the instructor, the roster, notices, the audit log). The preview a desk sees says whether its move needs approval and why
  (`approval` in the preview's answer), and the button reads *Send for approval*.
- **A request.** Not applied: it is stored (`class_move_requests`: who, the class and where, the note the desk added, why it needs approval,
  the preview as the desk saw it with counts and no person's name, and a fingerprint of what it was computed from) and answers 202. **Nobody
  enrolled or waiting is told, nothing is claimed or released and no refund window opens until a move is made.** One request waits per class
  (`CLS3_REQ_OPEN`). Every manager of the venue is emailed in their own staff language; it is in *Needs attention* and at the top of the
  classes screen.
- **Approving and declining** (`POST /api/admin/class-move-requests/:id`, a manager's; another venue's request is not found; the desk cannot).
  *Approve and move* makes the move through `moveClasses`: everything is read again, before the locks and again under the classes' row
  locks, and if the class, who is enrolled or who is waiting changed since the desk asked it is refused as changed (`CLS3_REQ_CHANGED`) and
  the request is closed; otherwise the move is made and the request marked approved in the same transaction, so two managers approving at
  once make one move (the other: `CLS3_REQ_DECIDED`) and an enrolment at that moment is either in the moved class or refused the approval.
  A move something now stands in the way of is refused with its usual refusal and the request waits for another try or a decline.
  *Decline* needs a reason (`CLS3_REASON`) and changes nothing. The desk is emailed the outcome and sees it in *Needs attention* for three days.
- **Withdrawing.** While it waits, the member of staff who asked (*Withdraw request* on their request, in *Needs attention* and on the
  classes screen), or a manager of the venue, may withdraw it (`POST /api/admin/class-move-requests/:id/withdraw`,
  `withdrawMoveRequest`). It closes with the reason `withdrawn`, who withdrew it shown (*Withdrawn by …: nothing moved*); nothing moves and
  nobody is told: nobody enrolled or waiting (they never were), and no member of staff is emailed (it leaves the managers' *Needs
  attention* and shows as withdrawn on the classes screen; the desk did it, or sees it in its own list). The request, its reasons and note, and its log stay. Another front desk at the venue may
  not (403 `CLS3_REQ_NOT_YOURS`); another venue's request is not found. Only a waiting request: one approved, declined, expired or closed
  is refused (409 `CLS3_REQ_DECIDED`). The withdrawal is one update on the request still being open; an approval holds the request's row
  locked in the transaction that moves the class, so an approval and a withdrawal at the same moment end with exactly one of them done
  (the other is told the request is decided), and a manager who presses *Approve* on a withdrawn one is told the same. The desk may then
  ask again.
- **Closing by itself.** After the venue's days (7, `class_move_request_days`; never past the class's start), or at once, with the reason
  (`started`, `cancelled`, `changed`), when the class has begun, been cancelled or moved another way. Run on every read and decision.
- **Telling people.** When a move is actually made, as above: one message per person, in their language, written by the venue and never
  naming a member of staff.
- **Audit.** `class.move_requested` (by the desk, with why it needed approval), `class.move_approved` and `class.move_declined` (by the
  manager, with the reason), `class.move_withdrawn` (by whoever withdrew it, saying whether the requester or a manager),
  `class.move_request_closed` (by *System*), and the applied move as `class.moved` with *requested by …,
  approved by …; needed approval: …*. The request row keeps the snapshot; the log's detail is cut at 500 characters.
- **Limits.** A request cannot be changed, only withdrawn and asked again; `staffMay("desk").classMove` is true whatever the
  venue's switch says (the screen reads the venue's setting and the route enforces it); the thresholds are per venue, with the install's
  defaults as the column defaults, not one install-wide row.

### A class's instructor as one of the venue's coaches

A class's instructor is a name typed (every class made before this, and any a venue wants), or
one of the venue's coaches (`classes.coach_id`, `src/lib/class-coaches.ts`; migration 0281). Nothing
was migrated: a class with a name only stays one, and where its typed name is an active coach's
(case ignored, one coach of that name) the classes screen offers *Link to coach …*, one click,
for the session or its series.

- **Choosing.** *Taught by* when scheduling a class (`coachId` on `POST /api/admin/classes`) and in
  *Change* (`coachId` on `PATCH /api/admin/classes/:id`, `null` or a typed name for a name only again;
  the typed name behind a coach is the coach's own). Customers read the coach's own name as the
  instructor (`ClassSession.instructor`, so the classes page, waiting-list offers and every message
  say it, and a renamed coach is renamed there), and nothing else of them: a coach's contact details
  are never on a class.
- **Checked as a lesson's coach is.** An active coach of this venue who coaches the class's activity
  (`CLSA_COACH_SPORT`, which says to add the activity to the coach under *Coaches* or choose another), working through each session (their hours that weekday, not on days off:
  `COACH_NOT_WORKING`; the hours a coach takes lessons are the hours they teach) and in no other
  commitment: the coach is claimed for the session's exact minutes in `coach_claims` (a claim now belongs to
  a booking or to a class), under the constraint that already keeps a coach in one lesson at a time, so a
  class over a lesson (`CLSA_COACH_LESSON`), a lesson over a class (`COACH_TAKEN`) and a class over another
  class (`CLSA_COACH_CLASS`) are refused to the minute, whatever the rooms, and two asked for at the same
  moment cannot both have the coach. A series is held all or none. Changing the instructor, the same
  *Change* as for a name, checks and holds every session it changes; moving a class checks and holds the
  coach for the new times. A called-off class lets the coach go.
- **On the coach's schedule.** The coach's private page and calendar feed (`/coach/<token>`,
  `/api/coach-calendar/<token>.ics`) list the classes they teach with how many places are taken, never who
  is in them; on the page, each class has the *Roll call* of its [register](#attendance-registers), which
  shows the names on it (no booker's numbers; a child's [emergency contact](#an-emergency-contact-for-a-child)
  on the day) and is marked from the session's day, as for a lesson. The venue's
  staff calendar feed names the coach as the instructor.
- **Never silently dropped.** A coach retired, on days off over a session, working other hours now, or (should it
  ever happen) not held for it, leaves the class as it is; the dashboard's *Needs attention* list and the
  classes screen say which sessions and why (`classCoachConflicts`), until staff change the instructor or
  the coach's hours. A coach is never deleted by the app (it retires them) and the reference has no cascade, so
  a coach teaching a class cannot lose it.
- **Out of scope**: what a coach is paid for a class (coach payouts are for lessons only).

Tests: `tests/class-moves.test.ts` (also on Postgres), `tests/class-move-refunds.test.ts`,
`tests/class-coaches.test.ts` (also on Postgres), `tests/components/class-move-panel.test.tsx`.

## One-to-one coaching

A venue lists its coaches under *Classes → Coaches* (`lib/coaching.ts`): a name,
a line about them, the sports they coach, their fee for an hour, the days
and hours they take lessons, and, if it wishes, what they prefer to teach
([what a coach teaches](#what-a-coach-teaches)). The venue page shows them under *🎓 Coaching*.
*Book a lesson* (`/venue/:id/coach/:coachId`) offers the times that day when
the coach is working, not already taken, and a court of the sport is free. The
customer picks a length, gives their name and number (signed in, booked as
the account, *Change* to give others: [who it books as](booking.md#the-booking-form-and-its-dialogs)),
and pays the way any booking is paid. A venue can instead assign the coach itself
([who chooses the coach](#who-chooses-the-coach)).

- **A lesson is a booking.** It goes through `POST /api/bookings` with
  `coachId`, on any free court of the sport, so the house rules, blocked
  numbers, strikes, holds, credit, receipts, cancelling, refunds and reports
  all apply. The coach's fee is added to its price (`bookings.coach_fee`) and
  is its own line on the receipt, *Coaching with Ana Lim*. A promo code comes
  off the court, not the coach's fee. The sales journal files it under
  *Coaching*. The form shows the price before *Book*: *Price: RM95 (RM80 for
  the coach and RM15 for the court)*, the court priced as the lesson's court
  would be (`GET /api/quote`), *each week* on a weekly lesson; where the
  venue assigns the coach, the court's price and the range of the coaches'
  fees. The confirmation gives the day as a written date and names who the
  lesson is for (*For Arjun*). Its key against being booked twice, and what
  it says when the site cannot be reached, are the court's
  ([a booking sent twice](booking.md#a-booking-sent-twice);
  `tests/components/coach-booking-price.test.tsx`).
- **Paid from credit** as a court is: a signed-in customer holding credit at
  the venue sees *Pay from my credit balance* on the lesson form, which sends
  `payFromWallet` through the same path (`payBookingFromWallet`): the court
  and the coach's fee are taken from credit and the lesson is paid; with too
  little credit it is booked and stays unpaid, and the confirmation says so.
  Cancelled in time, it goes back to credit as any booking paid that way
  (`tests/lesson-credit.test.ts`, `tests/components/coach-booking-credit.test.tsx`).
- **A coach is in one place at a time.** Each lesson claims the coach for
  its exact minutes (`coach_claims`, under a database constraint that
  refuses two overlapping claims for one coach). A second lesson overlapping
  it, on any court, is refused (*Ana Lim has just been booked*), and the
  court it had picked is let go as if never booked. Cancelling a lesson
  releases the coach. The fee is the coach's hourly fee for the minutes
  booked; lesson starts and lengths follow the court's
  [booking rules](booking.md#booking-rules-starts-lengths-buffers).
- **Weekly lessons**, for a signed-in customer, as with a weekly court:
  *Repeat* on the lesson form books the same time for up to 8 weeks
  (`MAX_RECUR_WEEKS`), and a week the coach or every court is already taken
  is skipped and listed (`skipConflicts`). A lesson can be moved to another
  time, by the customer or staff ([moving a lesson](#moving-a-lesson)),
  and staff can move it to another court at the same time.
- **For somebody else.** A lesson can be booked for people the adult manages
  (or by staff for a child the venue knows), as any booking
  ([booking for somebody else](booking.md#booking-for-somebody-else)): the
  child is the student, checked on their own sign-offs; the adult books, pays
  and is told. The coach's lessons, link and payouts name the student taking
  part (the booking's participants), with the adult's number to reach them.
- Staff see *🎓 Lesson with Ana Lim* on the booking, and the staff calendar
  feed names the coach. *Stop* retires a coach; lessons already booked stand,
  and the coach's private link, its record and their calendar feed answer as a
  link no longer in use until the coach is edited again (`coachForToken`), so
  somebody who has left keeps no students' names or numbers.

### Finding coaching

Below the classes, *Classes and coaching* (`/classes`) lists the coaches
venues show on their own pages, across the venues customers may reach
(the public listing rule, a storefront's own venues only), and nothing a
venue page does not show: the coach's name, the activities they coach, the
venue and its area (and how far, near somewhere), their fee for an hour,
labelled as the coach's (*Coach's fee: RM80 an hour*), with the court or
space said apart from it at its lowest configured rate for the activity, as a
starting price (*+ court or space: from RM15 a court-hour*, B148; the lesson's
form quotes both before booking), the line about them and what the venue says
they prefer to teach ([below](#what-a-coach-teaches)), never a coach's
own link, contact details or lessons. Each card's *Book a lesson* opens the
venue's lesson form for that coach; where the venue assigns the coach
([who chooses the coach](#who-chooses-the-coach)), *Book a Badminton lesson*
opens it for the activity instead. A link at the top of the page says how
many coaches match and jumps to them. With no class to come but coaches to
show, the classes' empty state says so for coaching (*No classes coming up,
but the coaches below give lessons.*, with *See the coaches*); with neither,
it says no classes are coming.

The page's choices apply to both lists: the activity (each chip counts the
classes and the coaches together), the area or a place and distance, and a
day, which keeps the coaches who take lessons on that weekday and are not on
time off that day. A class's level and age are not a coach's, and leave the
coaches as they are.

The coaches have choices of their own, from what their venue says they teach
([what a coach teaches](#what-a-coach-teaches); the owner's decision on B142
of 11 December 2026): *Teaches in* a language, a *Level*, *Ages*
(*Children (up to 12)*, *Teens (13–17)*, *Adults (18+)*) and a *Kind of
lesson* (*One-to-one*, *Two or three together*, *Groups*). Each is offered
above the coaches only where some coach has it, each value with how many
coaches it has with the other choices applied; one chosen stays on offer, at
nought if need be, to be let go of, and *Clear these choices* lets go of all
of them at once, the page's own choices kept. They go to the coaches only,
never to the classes. **Unknown stays unknown**: a coach is found by a choice
only where it was said of them, and the page says so (*Not every coach has
said what they teach: those who have not are left out when you choose one of
these.*). A coach with no language said is found by no language; no level
said, by no level; no age said, by no age group; no kind of lesson said, by
none, never read as teaching everybody. **One activity at a time**: a level,
ages and a kind of lesson are matched in the activity chosen, else in any the
coach coaches, and those chosen together must all be said of the same
activity, never put together from two: a coach of beginners in badminton and
of advanced players in tennis is found by *Advanced* with tennis or with no
activity, never with badminton, and is no coach of advanced groups where
their groups are in badminton. The counts follow the same rule. Ages match a
group they overlap: *8–14* is a child and a teen, *16+* a teen and an adult,
*up to 10* a child. Where no coach is left, the list says *No coach has said
this yet.* with *Show all coaches*. They are preferences to find coaches by,
never a condition of booking ([below](#what-a-coach-teaches)). The address may
give them as `coachLang`, `coachLevel`, `coachAges` and `coachFormat`, read
once as the page opens, as its other choices are.

Coaches are listed by venue then name (near a place, nearest first, then by
venue), the coach's id last, 60 at a time, *Show more coaches* adding the next
60 under them (`GET /api/coaches`, with `total` and `next`, the next page asked
as `from=`; `findCoaches` in `src/lib/coach-finder.ts`; no ranking). Every
choice is applied in the database before the page is cut: active coaches, at
the venues customers may reach, coaching an activity the install knows, within
the distance as the card shows it, taking lessons on the day, then the activity
and the area, then the language, level, ages and kind of lesson said of them
(B142). The total and each chip's count (activity, area, language, level, age
group and kind of lesson) are counted there, over every coach that matches, in one read, so no coach is
left out or miscounted however many come before them. One answer is five reads (the page, the counts, what the page's
coaches teach, and the courts of the page's venues for the court's starting
price), however many coaches there are. Tests:
`tests/coach-finder.test.ts` (*B147*: 1,200 coaches, every page, the 1,100th by
its activity, exact counts, the reads, and by language, level, ages and kind
of lesson past the 500th and the 1,000th, the 1,100th's table tennis never
read as its volleyball; *B142*: each choice, unknown never matched, one
activity's level, ages and kind of lesson never put together with another's,
with the other choices, the counts; *B148*: the court's starting price),
`tests/components/classes-coaching.test.tsx` (*B142*, *B148*).

### What a coach teaches

On a coach's form under *Classes → Coaches*, the venue's staff may say what the
coach prefers to teach (*What they prefer to teach (optional)*; migration 0396,
`src/lib/coach-teaching.ts`, `src/lib/coach-teaching-shared.ts`; the owner's
decision on B142). For each activity the coach coaches:

- **Levels**: beginner, intermediate, advanced, competitive (the app's playing
  levels). There is no *all levels*.
- **Ages**: the youngest and the oldest, in whole years (0 to 99), either or both.
- **Lessons**: one-to-one, two or three together, groups.
- **Specialities**: a short line in the venue's words (120 characters).
- **Qualifications**, as the venue declares them (200 characters, free text,
  entered by the venue's staff, perhaps from what the coach told them; nothing
  is entered at the coach's own link): recorded and shown as *declared by the
  venue*, never checked, never called verified, and sorted into no kind or
  grade (the owner's decision on B142: no verification and no taxonomy of
  qualifications). They are not the roster's
  [qualifications](venue-operations.md#qualification-levels), which have a last
  day and decide who may supervise a session; neither reads the other.
- **Nothing private.** Specialities and qualifications are shown to
  customers, so a save is refused (*Leave contact details, links and
  certificate or identity numbers out of specialities and qualifications:
  customers see them.*) where either holds an email address, a link, or a
  run of nine or more digits (a phone number, a certificate's or an identity
  number). No certificate or document is uploaded or shown, and a coach's
  email, phone and own link are never on the card.

And for the coach, the **languages** they teach in (migration 0401): any on
the app's list (`TEACHING_LANGUAGES` in `src/lib/coach-teaching-shared.ts`,
ISO 639 codes: the app's own English, Malay, Chinese and Tamil first, then
Cantonese, Hokkien, Hakka, Iban, Indonesian, Javanese, Thai, Vietnamese,
Filipino, Burmese, Khmer, Lao, Hindi, Telugu, Malayalam, Punjabi, Bengali,
Urdu, Nepali, Sinhala, Arabic, Japanese, Korean, French, German, Spanish,
Portuguese, Italian, Russian and Dutch), each named in the reader's language
by the browser's or server's own language names (*Cantonese*, *Kantonis*,
*粤语*), never typed in. The staff's form offers the install's languages to
tap and *Another language…* for the rest; anything not on the list is dropped.
The database holds only codes (two or three lower-case letters), so a
language is added to the list without a migration. They are the coach's, in
any activity.

- **Optional, and unknown stays unknown.** No coach has to have any of it. An
  activity with nothing said keeps nothing, and a coach with nothing said shows
  nothing: never *all levels*, *all ages* or any other word that would read
  silence as suiting everybody. Saved blank, it is cleared. A coach saved
  without it (as the demo's are) keeps what was said; an activity the coach
  stops coaching loses its own.
- **Preferences, not eligibility.** These are shown, never enforced: no lesson
  is refused, priced or moved by them, nothing asks the learner's age or level
  against them, and where the venue assigns the coach
  ([who chooses the coach](#who-chooses-the-coach)) the coach is picked as
  before, by who is free and has the fewest lessons that day. Conditions a
  lesson can be refused by stay the booking's own (house rules, sign-offs,
  the activity's requirements). A restriction on a coach's lessons (juniors
  only, say) cannot be set: none is built.
- **On the card**, on *Classes and coaching*, on the venue's page and on the
  coach's own page for booking a lesson, under the line about the coach, only
  where something is said (`CoachTeachingFacts`):
  *Tennis: Beginner, Intermediate · ages 8–12 · one-to-one, groups ·
  Specialities: footwork*, then *Qualifications, as declared by the venue (not
  verified): …* (nothing at all where none were declared), *Teaches in
  English, Malay, Cantonese*, and *What the venue says they prefer to teach:
  anyone may still book a lesson.*, in English, Malay, Chinese and Tamil. `GET /api/coaches` carries it as `teaching` on such a coach only.
- **Found by it, as said.** Customers may find coaches by the language, the
  level, the ages and the kind of lesson said here ([finding
  coaching](#finding-coaching)), those of an activity all said of one
  activity; a coach with nothing said for one is never found by it.
  Specialities and qualifications are shown, never a choice. The staff's form
  says so.

Tests: `tests/coach-teaching.test.ts` (saving, unknown values dropped, ages
checked, nothing said shows nothing, a lesson booked whatever was said, the
venue's assigning unchanged; the languages beyond the app's four, stored codes
kept and names refused by the database, each named in the reader's language;
nothing entered at the coach's link; contact details, links and long numbers
refused), `tests/coach-finder.test.ts` (*B142*: found by what was said, never
by what was not, one activity at a time), `tests/components/classes-coaching.test.tsx`
(*B142*: qualifications as declared by the venue, none where none were; the
choices, the kind of lesson, a language beyond the four, clearing them),
`tests/components/coaches-choice.test.tsx` (*B142*).

### Moving a lesson

A lesson moves the way any booking changes its date or time
([changing the date or time](booking.md#changing-the-date-or-time),
`rescheduleBooking` in `src/lib/store.ts`), with its coach:

- **Its coach goes with it.** Only times the coach takes lessons through
  (their week's hours, not on time off) and is in no other lesson are
  offered (`rescheduleOptions`, `coachFreeSpans` in `src/lib/coaching.ts`),
  as well as times a court of the sport is free; its own time counts as
  free. The coach's time is claimed again with the court's, in the same
  transaction, under the constraint that keeps a coach in one lesson at a
  time: a lesson or a move that took that time first, at the same moment,
  refuses this one (*Ana Lim has just been booked*, `COACH_TAKEN`), and the
  lesson stays where it was. The coach's hours are never passed, not even
  with a manager's override of the court's rules (`COACH_NOT_WORKING`).
- **The customer** moves their own from `/my-booking` up to the venue's
  cancellation cutoff, as any booking; the panel says the lesson keeps its
  coach. They cannot choose another coach (`RESCHEDULE_COACH`).
- **Staff** use *Change time*: front desk or a manager, keeping the coach.
  Giving the lesson to another coach is a manager's change of its own
  ([giving a lesson to another coach](#giving-a-lesson-to-another-coach)).
- **The price.** A lesson its customer moves follows the court time as any
  booking: unpaid, repriced at the new time; paid, kept, the customer unable to
  move somewhere dearer. A lesson **staff** move keeps the price agreed whatever
  the new time costs ([a lesson moved by the venue](#a-lesson-moved-by-the-venue)).
  The coach's fee stays as booked with the same coach.
- **The coach is told** by email, where they have one, once they had heard
  of the lesson (`notifyLessonMoved` in `src/lib/coach-schedule.ts`): the
  old time and the new; given to another coach, the new one hears of a
  lesson booked with them and the old one that it is no longer theirs, each
  in their own language. Weeks of a lesson series moved together
  ([moving a weekly series](booking.md#moving-a-weekly-series)) are one
  email for the weeks moved (`notifyLessonSeriesMoved`), not one a week.
  Before the coach had heard of it, the scheduler's *new lesson* email tells
  whoever has it, at its time then. Their schedule link and calendar feed
  always show it where it is now.

Tests: `tests/lesson-moves.test.ts` (with the coach, refusals, another coach,
paid, the coach told, and a move racing a new lesson for the coach's time),
`tests/coaching.test.ts`, `tests/components/lesson-coach.test.tsx`.

### A lesson moved by the venue

When staff move a coached lesson to another day or time (owner's decision, 5
November 2026; `src/lib/lesson-venue-moves.ts`, migration 0282,
[ADR 0042](../architecture/decisions/0042-attendance-registers-and-lessons-moved-by-the-venue.md)),
it is the booking's own *Change time* ([moving a lesson](#moving-a-lesson),
front desk or a manager, one lesson or a weekly series), not a second flow.
What a venue's move of a lesson adds:

- **What is checked.** The coach's hours and time off, and every other lesson
  of theirs, at the new time (the constraint that keeps a coach in one place at
  a time; `COACH_NOT_WORKING`, `COACH_TAKEN`), and the court and its claims as
  for any move (`RESCHEDULE_TAKEN`, closed days, blocked time, a class's time).
  A class the coach teaches is a commitment of theirs once the class's
  instructor is one of the venue's coaches; until then a class's instructor is
  a name and there is nothing of theirs to clash with.
- **Not once it has begun.** A lesson already started (`LESSON_STARTED`), one
  somebody was marked present or late at (`LESSON_ATTENDED`), one checked in, or
  one already over is not moved: the lesson is the same product at the time
  it was given.
- **The price stays as agreed.** The new time may price differently (a peak
  hour); the customer is not charged more and not given back less without a
  choice. Staff see the difference before they confirm (*the lesson keeps the
  price agreed; the new time costs RM 20 more, which is not charged*), the move
  returns it (`unchargedDifference`) and the record keeps it
  (`lesson_moves.price_difference`). Only another coach's fee changes the price
  ([giving a lesson to another coach](#giving-a-lesson-to-another-coach)).
  Changing the price is a manager's own act, the existing logged
  [price adjustment](pricing.md#a-managers-price-adjustment), never a side effect
  of moving. A lesson its customer moves themselves keeps today's rule above.
- **The customer is told** by the notice of a booking the venue changed
  (email, and WhatsApp where the venue has it on, in their language; the one
  they acknowledge): the new time, that the price stays, and that they may
  cancel for everything back until a stated time, with their booking's own link.
  The sentence rides in the notice's existing wording (`clsb.msg.refundOffer`),
  so no new WhatsApp template is needed. A weekly series moved together is one
  notice. The coach is told as for any move, and their link and calendar feed
  show the lesson where it is now. The change is in the activity log
  (`booking.rescheduled`) with before and after and who moved it.
- **Cancelling with everything back, the customer's own act.** Until the
  window closes the booking page and the account show *The venue moved this
  lesson* with *Cancel for everything back* (`POST /api/bookings/cancel-moved`,
  `POST /api/my/bookings/cancel-moved`). Nothing is cancelled or refunded for
  anybody who does not press it. It goes through the venue's cancellation path
  (`venueCancel`, cause `lesson_moved`), the one a closed day or a called-off
  class uses: no late share, no strike; money paid online goes back through the
  venue's gateway where it can and is otherwise owed for staff
  ([refunds owed](payments-and-credit.md#owed-back-after-the-venue-cancels)),
  stored credit and lesson-pack entries are restored, a counter payment is
  written down as owed back for the desk to hand over, each with its credit
  note. Two taps at once refund once. The window is the venue's days after the
  move (**Classes → Lessons and registers**, default 7, 0 offers none;
  `venues.lesson_move_refund_days`) or the lesson's old time if sooner, never
  past the new start; a lesson moved again has the window of its latest move.
  Afterwards the booking's ordinary terms apply.
- **Reminders are re-armed.** A reminder queued for the old time is given up and
  one already sent no longer blocks the reminder for the new time; the usual
  day-before reminder follows from the lesson's new time.

Tests: `tests/lesson-venue-moves.test.ts` (coach, court and other-lesson
clashes, started and attended lessons, the price policy and the manager's
adjustment, the notices in the customer's language, the coach's link and
calendar feed, reminders, the window, credit and counter refunds, two taps at
once, a series).

### Giving a lesson to another coach

A manager can give a booked lesson to another active coach of the venue who
coaches its sport, at the same time or with a new one (owner's decision, 27
October 2026; `lib/lesson-coaches.ts`). Customers never change the coach of
a lesson they booked (`RESCHEDULE_COACH`), and the front desk moves a lesson
only with its own coach (`COACH_CHANGE_MANAGER`; no delegation to the desk
fits this, so it is not offered).

- **How.** Under *Change time*, *Coach* above the times: the new coach's
  hours, time off and other lessons decide the times offered, and the change
  goes through the same path as any move (`POST
  /api/admin/bookings/reschedule` with `coachId`), so the court and the new
  coach are claimed in one transaction under the constraint that keeps a
  coach in one lesson at a time: a lesson booked with that coach for the same
  time at the same moment refuses one of the two (`COACH_TAKEN`), and the
  loser is left as it was. A retired coach, or one who does not coach the
  sport, is refused (`COACH_NOT_FOUND`); a coach not taking lessons then,
  `COACH_NOT_WORKING`.
- **The fee.** The new coach's hourly fee for the lesson's minutes replaces
  the old one on the booking (`bookings.coach_fee`, what the coach is owed in
  [what coaches are owed](#a-coachs-own-schedule-no-account-needed)). Before
  anything is changed, the screen shows both fees and the difference
  (`GET /api/admin/bookings/lesson-coach`), and the preview of the move says
  the same.
- **Not yet paid**, the price changes by the difference, up or down.
- **Paid**, the manager chooses (`coachMoney`; refused without,
  `RESCHEDULE_COACH_PAID`):
  - *Keep it as paid*: the price stays; the venue absorbs a dearer coach's
    difference, or keeps a cheaper coach's, and the amount is recorded
    (`lesson_coach_changes.absorbed`).
  - *Adjust it*: a dearer coach's difference becomes an amount owed on the
    booking, paid once, on a receipt of its own filed under *Coaching*:
    at the counter (*RM 20 owed for Ben Tan's fee*, by cash, QR, transfer
    or card, `POST /api/admin/bookings/lesson-coach`), or online where the
    venue takes payment online ([paying the difference online](#paying-a-dearer-coachs-difference-online)); a cheaper coach's goes back the way
    the lesson was paid, through the existing refund paths: to the stored
    credit it came from, owed back on the online payment and sent through the
    venue's refund path, or given back by hand at the counter; each with a
    credit note of its own ([refunds for a cheaper coach](payments-and-credit.md#refunds-for-a-cheaper-coach)).
  The money is settled in the change's own transaction, under the booking's
  row lock: two managers at once settle it once, and a lesson paid meanwhile
  is refused (`RESCHEDULE_CHANGED`) rather than settled on the wrong terms.
  A difference still owed from an earlier change ends with the next one,
  whose terms count from the fee the customer has paid for (`earlierOwed`,
  shown before it is made): a lesson given back to its first coach owes
  nothing and gets nothing back, one given on to a cheaper coach gets back
  only what it paid beyond that coach's fee, and the earlier difference is
  recorded as no longer owed (`owed_cleared_why = 'superseded'`).
- **Refused for money that is not simply the customer's**: a lesson paid with
  a lesson pack (`LESSON_COACH_PASS`: the pack pays only its coach's lessons;
  cancel it, which returns the pack's entry, and book again with the other
  coach paid another way), and one with a deposit or shares others paid
  (`LESSON_COACH_PART_PAID`: cancel and book again). Paying differences
  online leaves these as they are (owner's decision of 28 October 2026: kept
  unless safe and fully tested): a pack's entries, a deposit's own payment
  and receipt, and shares others paid each have their own refund and
  credit-note paths, which a coach's difference would have to be split
  across.
- **Receipts are not rewritten.** A paid lesson's receipt keeps the coach and
  fee it was sold with; an adjustment is its own receipt or credit note. A
  later cancellation gives back only what is left of what was paid (what went
  back for a cheaper coach is left out), credits a difference taken for a
  dearer coach as it credits the lesson (given back the way it was taken: by
  hand, or owed back on its online payment and sent through the venue's
  refund path), and a difference not yet taken is no longer owed.
- **On the record.** The activity log (`lesson.coach_changed`) names who did
  it, from and to which coach, the fees and the money effect; the change
  itself is kept in `lesson_coach_changes` (migration 0188).
- **Who is told.** The customer, by one email in the language they booked in,
  through the outbox: the new coach, the time, and what happened to the
  money; given a new time or court as well, also the venue's usual change of
  time, which they acknowledge. The coaches as for any move: the new one hears of a lesson booked
  with them, the old one that it is no longer theirs.

The court-time part of a paid lesson moved to a dearer time stays as for any
booking moved by staff: kept as paid, the difference not charged.

Tests: `tests/lesson-coach-changes.test.ts` (unpaid, paid kept, paid adjusted
dearer with the difference taken and credited on cancelling, cheaper back to
credit, online and by hand, the refusals, the desk refused, notifications and
their recipients, a change racing a new lesson for the new coach, two
managers at once), on PGlite and Postgres; the screens in
`tests/components/lesson-coach.test.tsx` and
`tests/components/bookings-tab-coach.test.tsx`.

#### Paying a dearer coach's difference online

Where the venue takes payment online, the customer can pay the difference a
change left owed on the venue's own payment page, as well as at the counter
(owner's decision of 28 October 2026; `lib/lesson-coaches.ts`,
`lib/payments.ts` `startCoachDifferencePayment`, migration 0214):

- **Where it is offered.** The coach-change email carries a link to a page
  for that change (`/coach-difference/<token>`, the change's id and a keyed
  hash of it, so it needs no sign-in and names nothing else), and the
  customer's booking page shows the amount owed with *Pay RM 20 online*
  (`GET /api/bookings` `coachDifferences`); both say it can be paid at the
  counter instead. A venue that takes no payment online says the counter
  only (`LESSON_COACH_PAY_OFFLINE`). Both open a page through
  `POST /api/payments/coach-difference` for exactly the amount owed on that
  change.
- **One page at a time.** Each page is an attempt numbered on the change
  (`online_payments.coach_change_id`, `coach_attempt`, unique together),
  opened under the booking's row lock and counted open for 30 minutes
  (`lesson_coach_changes.owed_page_until`): Stripe is asked to close its page
  then; Billplz cannot close one at a set time. A second click while it is
  open goes back to the same page (`LESSON_COACH_PAGE_OPENING` while it is
  being opened).
- **The counter waits for an open page.** Staff see *paying online, page
  open until 10:30* beside the lesson; taking it at the counter then is
  refused (`LESSON_COACH_PAGE_OPEN`) unless they choose *Close their page and
  take it*, which records the page closed (the activity log says so).
- **Paid once.** The gateway's word (callback or return page, in either
  order, any number of times) settles the page once, under the booking's
  lock: if the difference is still owed it is paid (`owed_paid_via =
  'online'`, `owed_payment_id`), on a receipt of its own (`lesson-coach:<id>`,
  *Online (Stripe)*), the lesson's receipt untouched, and the customer is
  emailed the receipt. A payment on a Billplz page after its 30 minutes still
  pays it while it is owed.
- **Failed or expired**, the difference stays owed and nothing is reverted:
  the coach and fee stay the new ones, the counter can take it, and another
  page can be opened.
- **Too late or twice.** Money on a page after the difference was paid (at
  the counter, the page closed to do so, or on another page), after the
  lesson was cancelled, or after it went to another coach again, is owed back
  on that payment, with no receipt and not counted as takings, and refunded
  once through the venue's refund path (Stripe in one click or by the
  scheduler where the venue refunds automatically; Billplz in its dashboard,
  then marked refunded): the M12 pattern
  ([refunds owed](payments-and-credit.md#refunds-for-a-cheaper-coach)).
- **Cancelled after paying online**, the difference's receipt is credited
  with the lesson's (a credit note of its own) and its payment is owed back
  and sent through the venue's refund path with the lesson's.
- **A chargeback lost** on a difference paid online credits its receipt and
  makes it owed again, as a lost chargeback makes a booking unpaid; paid
  again, it has a receipt of its own (`lesson-coach:<id>:2`).
- **The day's figures.** Owed, it counts in the day's expected and
  outstanding figures; paid either way, in collected
  (`GET /api/admin/bookings`).

Tests: `tests/coach-difference-online.test.ts` (Stripe: offered by the email
and the booking page, one page reused, the counter refused while it is open,
paid by callback and return page once, its own receipt, the lesson's
untouched, the figures; an expired Stripe page; a failed Billplz page and
another paid; late money after the counter, with the page closed and after
its time, refunded once by Stripe and marked once for Billplz; a late Billplz
page still paying what is owed; the coach given back and given on to a
cheaper one while owed; cancelled before paying and after, refunded once
with a credit note; a chargeback lost and the difference paid again; a venue
without online payment; a deposit still refused;
two clicks at once, the counter and the gateway at once, callback and return
page at once), on PGlite and Postgres, against stand-ins for Stripe's and
Billplz's APIs only; the screens in `tests/components/coach-difference.test.tsx`.
Not checked against the real gateways: the payments integration is
`INTEGRATION_VERIFICATION_REQUIRED`.

### Who chooses the coach

A venue setting under *Classes → Coaches* (`venues.lesson_coach_choice`,
migration 0189; `GET`/`POST /api/admin/coaches`, managers):

- **The customer chooses** (the default, as before): the venue page lists the
  coaches, and the customer books a named one.
- **The venue assigns**: the venue page lists the coaches for who they are,
  and offers *Book a tennis lesson* for each sport they coach
  (`/venue/:id/lesson?sport=`). The times shown are those when any coach of
  the sport is free (`GET /api/coaching/slots?venueId&sport&date`, every
  coach's own lesson starts together, with the range of their fees). Booking
  (`POST /api/bookings` with `assignCoach: true`) puts on the lesson a coach
  who coaches the sport and takes lessons through its time, the one with the
  fewest lessons that day first, then the lowest id; each is tried under
  their own lock, so two lessons booked for the same time at once get
  different coaches, or, with one coach free, one of them is refused
  (`LESSON_NO_COACH`) and nothing is left booked. The coach given is shown on
  the confirmation. Each week of a weekly lesson keeps the first week's coach
  where they are free. A customer cannot book a coach by name there
  (`LESSON_VENUE_ASSIGNS`; the coach's own page leads to the lesson page);
  staff at the counter still can. A lesson paid with a lesson pack goes only
  to the pack's coach.

Tests: `tests/lesson-venue-assigns.test.ts`, `tests/components/coach-booking-assign.test.tsx`,
`tests/components/coaches-choice.test.tsx`.

### Lesson packs

A pass sold for one coach (*Credit & passes → Multi-visit passes → For:
Lessons with Ana Lim*, `passes.coach_id`, migration 0061). It spends as any
[pass](pricing.md#multi-visit-passes) does (an entry an hour unless set
otherwise, or court time to the minute) on lessons with that coach, court and
coach fee together, and it pays nothing else. A court pass no longer pays a lesson, since the coach's fee
would go unpaid; the customer is told to use a lesson pack or pay another way.
The pack's receipt is filed under *Coaching* in the sales journal. A pack for
one person (*One use covers: One person's place*, held for a child the
holder acts for) pays only that person's lessons
([what a benefit applies to](pricing.md#what-a-benefit-applies-to)). A
lesson is booked as one, the coach's fee included, so nobody is taken off a
lesson on their own: it is cancelled whole.

### A coach's own schedule (no account needed)

On each coach under *Coaches* (`lib/coach-schedule.ts`):

- **Email for lesson alerts.** The coach is emailed when a lesson is booked
  with them and when one is cancelled, once each (`notifyCoaches`, every
  scheduler tick, dedupe keys `coach-new:<id>` and `coach-cancel:<id>`), in
  the coach's own language (`coachLocale`), the lesson's hours as it writes
  them. These emails, and the one for a moved lesson, name the participant, day,
  time and court, never the booking's code (`tests/coach-email-no-code.test.ts`). Every lesson still to come that the coach has not been told of is
  covered, however long ago it was booked: a coach whose address was set later,
  or whose lessons were reassigned, hears of all of them
  ([ADR 0072](../architecture/decisions/0072-a-hosts-no-show-mark-is-told-answered-and-reviewed-and-counts-at-its-venue.md)),
  and these emails are not held to the day's limit per recipient (the address is one
  a manager gave; a limit wrote a backlog off for good). A coach with lessons to come
  and **no address** is on the dashboard's *Needs attention* list (how many lessons, from
  when, whether they have a schedule link): nothing is sent to them until an address is set.
  Lessons already past, demonstration bookings and a lesson cancelled before the coach
  heard of it are never told.
- **Language.** Any language the install offers customers, Tamil included,
  chosen by the coach at their link (*Your language*) or by staff beside
  their email; none chosen is the install's first staff language. Their
  page, its calendar and their emails are in it
  ([a language of their own](../product/regions-and-tax.md#a-language-of-their-own-for-staff-and-coaches)).
- **Schedule link.** *Make a schedule link* gives the coach a private page,
  `/coach/<token>`, with their lessons for the next 30 days: each student's
  name, marked *under 18, declared* where the birth year a guardian declared
  for them says so (never verified); who booked it where somebody else did,
  by first name and the relationship they declared (*Booked by Priya,
  parent*; the name alone where none is recorded, as when staff booked it);
  the booker's number, labelled as theirs; and whether it is paid. Never a
  booking's code: with the booker's number, a code is the customer's own way
  into the booking. The page links a calendar feed of the same for their
  phone, `/api/coach-calendar/<feed>.ics`, its words and times in the coach's
  own language, else the one the page linked it in (`?lang=`). **The feed has
  its own secret**, derived one way from the page's (an HMAC keyed by it) and
  kept as a hash (`coaches.feed_hash`, migration 0392): it reads the calendar
  and opens nothing else, the page's secret does not open it, and a new or
  withdrawn link makes a new feed or none. A link made before 0392 had the
  page's secret as its feed: that address stopped working, and the page sets
  and shows the new one the next time it is opened, to subscribe to again
  (`tests/coach-feed-secret.test.ts`). The page is in the coach's language, else the browser's. It says
  it is private and not to be shared. The link is shown to staff once, when
  made, to copy and send: only its hash is kept (`coaches.link_hash`), so the
  dashboard afterwards says only until when it works. It lapses a year after
  it is made (`LINK_DAYS`); *New link* replaces it, and *Withdraw link*
  stops it at once. Neither is listed for search engines. The link
  decides no [approval application](activities.md#registering-online-for-approval):
  a coach the venue names to review those does so signed in to their own
  MySenam account, which a manager links to the coach record.

### Which children a coach sees

A coach sees the children they supervise and no others (ADR 0023, amended
27 October 2026): the participants taking part in their own lessons
(`bookings.coach_id`), on their schedule page, its calendar feed, their
lesson emails and their own lessons file, with the booker's number to reach
them (on the page and feed, labelled with who booked and their declared
relationship); and the children whose applications they are the named reviewer for,
at the venue that named them, while their coach record is active
(`/api/my/reviews`, [approval reviewers](activities.md#registering-online-for-approval)),
with the documents of those applications only (`/api/my/reviews/document`,
each opening recorded under the coach's name). Not every child at the
venue, not another coach's students, nothing at another venue, no
guardian's other records, and no document beyond what the review route
already allows. A class the coach teaches reaches their page and calendar as
its name, court, time and how many places are taken ([a class's instructor as one
of the venue's coaches](#a-classs-instructor-as-one-of-the-venues-coaches)), but no
class roster does. The product holds no medical details of anybody; a child's one
[emergency contact](#an-emergency-contact-for-a-child), where a guardian gave one, is on the
register of the coach's own session on its day, and nowhere else. None is
collected for coaches. Tests:
`tests/coach-scope.test.ts` (own lesson's child named, others not; the
calendar feed, emails and the one-coach file; reviews and documents at the
coach's venue only, not to another coach, not once inactive).

### What coaches are owed

*Reports* shows *Coaches: lessons and fees* for the period: per coach, lessons
that went ahead (**that have ended**, on the venue's own clock) and their hours, the coach's fees on
those paid and on those not yet paid, and no-shows apart (whether a coach is paid for those is the
venue's call). Lessons in the period **still to come** are counted apart, as *Still to come*
(`scheduled…` in `coachPayouts`): booked, not delivered, and not yet owed; the lessons file says
*Scheduled* for them. The instructor's register of who was absent still feeds nothing here, by design. *Every lesson (CSV)* has one row per lesson for the venue's
books (`/api/admin/coach-payouts`, managers only); *Their lessons (CSV)*
beside each coach (`coachId`) holds that coach's own lessons only, the file
to hand to the coach, naming no other coach's students.
Lessons cancelled late are listed apart, with the coach's fee times the share
the venue kept, for the venue to decide whether the coach is paid for them.
The report says what is owed; paying the coach happens outside MySenam.
A coach reads their own row and lessons of it at their own link
([below](#a-coachs-own-past-and-what-they-are-owed)).


### A coach's own week and time off

At their private schedule link (`/coach/<token>`), a coach can also set the
hours they take lessons each week (several stretches a day, to the minute;
a row stays where it is while it is edited, a new one is added at the bottom
with no day chosen until the coach chooses one, and the week is put in order
once saved: `tests/components/coach-hours.test.tsx`) and add time off, a day or a stretch of days up to a year ahead
(`setCoachHours`, `addTimeOff` in `src/lib/coaching.ts`). Nobody can book a
lesson with them in time off; lessons already booked then stand, and the
coach is told how many, to ask the venue to move them. Staff see the time
off beside the coach. The link is the coach's key: the venue replaces or
withdraws it as before, and a withdrawn or lapsed link changes nothing. Each
change made at the link is written to the venue's activity log under the
coach's name (no staff account), so staff can see who changed the hours.

### A coach's own past and what they are owed

Decided 23 November 2026, under the owner's delegation to the team. Below
their schedule (today and the 30 days after), the coach's private page
(`/coach/<token>`; `src/lib/coach-record.ts`; the same as JSON at
`GET /api/coach/:token/record?month=YYYY-MM`) shows:

- **Past 60 days**: their own lessons and the classes they are the instructor
  of in the 60 days before today, newest first: the date, the time, the class's
  name or *Lesson*, the court, and how the
  [register](#attendance-registers) stands: how many were marked and how many
  of them came (present or late), or that it was not taken. Counts only: no
  names and no numbers.
- **What you are owed** for a month they choose (this month on the venue's
  clock unless they pick another): their own row of the manager's
  [coach report](#what-coaches-are-owed), by the same calculation
  (`coachPayouts`, `coachPayoutLines` in `src/lib/coach-schedule.ts`), never a
  second one: lessons that went ahead and their hours, the fees on them (paid
  for and not paid for yet), lessons still to come, no-shows and late
  cancellations for the venue to decide; then each of their lessons in the
  month with its date, time, court, fee, whether it is paid and how it
  stands (never its booking code). Lessons only, as the report: a class's pay is not
  in it. No student's number or name is shown there.

Everything is keyed by the coach the link was made for: another coach's link
sees nothing of theirs, and a withdrawn or lapsed link is not found
(`tests/coach-record.test.ts`, which also checks the figures equal the
manager's report for that coach).

### A message to everyone booked on a session

**Decided by the team on 23 November 2026, the owner having delegated it.** The
venue's staff, and the session's own coach, can send a short message about one
class session or lesson to everyone booked on it (`src/lib/session-messages.ts`,
migration 0379):

- **Who sends.** A manager or the front desk of that venue, from the class's
  roster (*Message everyone booked*) or from a lesson's row in the bookings list;
  and the session's own coach at their private link
  ([above](#a-coachs-own-schedule-no-account-needed)), on a lesson of theirs or a
  class they are the instructor of, from a week before it (and in their past list,
  on a session until a day after it ended). Never another coach (answered as not
  found), another venue's staff, or the platform's owners (`SMSG_STAFF_ONLY`).
- **What.** Plain text up to 500 characters, sent as written; no attachments
  (`SMSG_TEXT_ONLY`). Each recipient gets it inside a fixed wrapper in their own
  language: *A message from {venue} about {class} on {date}: …*, the venue's
  number for replies, and why they get it (their place, or the place booked for
  a named child) and that it is not marketing.
- **To whom.** Everyone with a confirmed place on that session (not a
  demonstration booking): each booking's email, and, for a child's place, each
  other guardian of the child who asked for copies of the child's session
  reminders, at the address their account proved — the way the app already
  tells guardians ([a family's sessions](booking.md#a-familys-sessions)). One
  email per address, however many places it holds; never anybody not booked on
  that session. A booking with no email (and no such guardian) is **not
  reached**: counted, and listed to staff with its name and number to phone.
- **A service message, not marketing.** It is about a session the person booked,
  so no marketing consent is asked ([news from venues](../integrations/messaging.md#news-from-venues-marketing-email)
  is not involved). That is why it is held to the session: only from the
  session's own roster or the coach's page, **from 7 days before the session
  starts until a day after it ends** (on the venue's clock; `SMSG_EARLY`,
  `SMSG_CLOSED`), **at most 3 messages per session**, whoever sends them, counted
  under the session's row lock (`SMSG_LIMIT`), and not about a session called off
  (`SMSG_CANCELLED`) or with nobody booked (`SMSG_NOBODY`).
- **How.** By email only, through the outbox (kind `session_message`), written in
  the same transaction as the message's record, retried like any other and held
  to the day's limit per recipient. **No WhatsApp** in this version: free text
  cannot go in a WhatsApp business message without a template Meta has approved
  ([known limitations](../roadmap/known-limitations.md#a-message-to-everyone-booked-on-a-session)).
- **What is shown.** The roster (and the coach's page) lists every message sent
  about the session: who sent it, when, the text and how many addresses it went
  to and did not reach; before sending, how many it will reach and how many are
  left of the three. Staff also see who was not reached, with their numbers. **The
  coach never sees a recipient's address, number or name** there: counts only.
- **Recorded.** Each send is in the [activity log](reporting.md#staff-activity-log)
  (`session.messaged`), naming the session and the counts (a coach's under their
  name, *at their own link*), never the text or a person. The stored messages are
  deleted 90 days after they were sent, with the outbox's own copies
  ([privacy](../architecture/privacy.md#messages-to-everyone-booked-on-a-session)).

Tests: `tests/session-messages.test.ts` (staff of the venue and the session's
coach send, another coach and another venue's staff cannot, the platform's owners
read but do not send; the window and the limit of three, at once too; a child's
guardians; a booking without an email counted and listed for staff, the coach
seeing counts only; the outbox's rows in each recipient's language; the activity
log; plain text and no attachments; retention),
`tests/components/session-messages.test.tsx` (the box on the roster, on a lesson's
row and on the coach's page).

## Attendance registers

Every class session and every coached lesson has a register
(`src/lib/attendance.ts`, migration 0282, ADR 0042). A **session** is a class's
session (`classes.id`) or a lesson (`bookings.id` with a coach); both
identifiers survive a move, so **a register stays with its session when it is
moved** (a lesson staff move keeps its booking; a class's own time changes in
place under the same id, and a session whose attendance has been taken is for the
class mover to refuse, asking `attendanceTaken`).

- **Who is expected.** Each place on each confirmed enrolment or lesson booking:
  the customer's own, and each person they booked for (a child by their
  participant record: full name, shown to staff and to the session's own
  instructor only, never public), plus **walk-ins** the instructor or the desk
  add by name (up to 50 a session, a mistake taken off again). A place cancelled
  after somebody was marked at it stays on the list.
- **The marks.** *Present*, *absent*, *late* or *excused*, with a note up to 200
  characters, who marked it and when. It is the instructor's record: **declared,
  never verified**; the one mark a customer makes is *excused*, by telling the
  venue online that somebody [can't come](#cant-come-to-a-class). Marks are not ratings, results, levels or eligibility, and
  nothing else reads them.
- **Who marks, and when.** The instructor at their private link (a *Roll call*
  button on each of their lessons and each class they are the instructor of:
  only sessions of theirs, names and no booker's number, a child's
  [emergency contact](#an-emergency-contact-for-a-child) on the day,
  `GET/POST /api/coach/:token/register` with `kind` `lesson` or `class`); the desk or a manager from
  the dashboard (a *Register* button on a class's roster and on a lesson in the
  Bookings tab: a tap list that works on a phone and by keyboard). A register
  opens **on the day of the session**; before that day only a manager marks. It
  stays editable for the venue's number of days after the session (default 14,
  `venues.attendance_lock_days`, set under **Classes → Lessons and registers**)
  or until a manager **locks** it; after that, only a manager corrects it, and
  must give a **reason**. Every change after a first mark is kept with what it
  was (`attendance_changes`) and shown to managers; each write is in the
  activity log (`attendance.marked`, `attendance.corrected`, `attendance.locked`,
  `attendance.unlocked`, `attendance.exported`), naming the session, never a
  person. A cancelled session's register is closed.
- **No money moves because of a mark.** A mark never charges, refunds, uses or
  restores a pass or an entitlement, and never runs the late-cancel or no-show
  policy. Managers are *shown* what a venue might do about it (absences, how many
  in a row, the entries left on the person's pass) and use the existing tools by
  hand. A venue that wanted *absent = a pass entry used* would need a rule of its
  own: it is a roadmap item, not built.
- **Reports, for managers** (`GET /api/admin/attendance/report`, under the
  roster's *Attendance report*): per class, term or period, per session the
  counts, per person present, late, absent and excused, the **present rate**
  ((present + late) of (present + late + absent): excused sessions are left out),
  **missed in a row** (trailing absences in session order; an excused session
  neither counts nor breaks the run, present or late ends it) and the entries left
  on their session passes. Someone is the same person across sessions by their
  participant record or account, a walk-in by the name typed, a guest by the name
  and number as booked. The **spreadsheet** (`&format=csv`, staff only, logged)
  has one row per mark: *Date, Start, Kind, Session, Person, Role, Mark, Note,
  Marked by, Marked at, Corrected*, children in full; a name starting with a
  formula character is made harmless.
- **Customers and guardians.** *Attendance* on the account page lists the
  customer's own marks and a guardian's for each person they manage (never the
  note, never anybody else's, never public), one child's alone from the
  *Attendance* link on their row of the people the account manages; an absence the
  customer or a guardian told of online ([can't come](#cant-come-to-a-class)) is
  the one mark not made by the venue, and says so; the personal-data export includes
  them with their notes (`attendance`); erasing an account **anonymises its
  marks**, and erasing a participant theirs: the mark is kept as a count (that one
  came, one did not), naming nobody and with its note removed.
- **Retention.** Marks, locks and corrections go **730 days** after the session
  (`RETENTION.attendanceDays`, one line of the retention schedule in
  [personal data](../architecture/privacy.md#retention)).
- **Classes taught by a coach.** A class whose instructor is one of the venue's
  coaches (`classes.coach_id`, migration 0281) is marked by that coach at their
  link as a lesson is, from the *Roll call* on the class's line of their page
  (`classCoachId` in `src/lib/attendance.ts` reads the column);
  a class whose instructor is a name only is marked by the desk and managers.
- **Open games** hosted by the venue's staff have no register: not built.

Tests: `tests/attendance.test.ts` (the list and the four marks, walk-ins, the
day's rule, the days after, locks and reasoned corrections, the coach's own
sessions and link, the dashboard's routes and their roles, a moved session, the
report and spreadsheet, the customer's and guardian's views, the export, erasure
and retention, and the proof that no payment, credit, pass, receipt, strike or
message changes on any mark).

### An emergency contact for a child

**Decided by the team on 23 November 2026, the owner having left it to them:**
**no medical or health information is collected.** It is sensitive personal
data under Malaysia's PDPA, and a venue's staff are not the right people to
hold it. Instead a guardian may give **one emergency contact** for somebody
they manage (`src/lib/emergency-contacts.ts`, migration 0373): a second person
to call, since the guardian's own number already reaches the venue through the
booking.

- **What.** A name (up to 60 characters), a phone number as the guardian would
  dial it (digits, spaces, dashes, brackets and a leading `+`; enough digits to
  be a number here, at most 15), and how they are related, in the guardian's
  words ("Aunt", "Father"; up to 30 characters). Optional. There is **no
  free-text field**, and anything else sent (a note, a condition, an allergy)
  is refused, never stored (`EMC_EXTRA_FIELD`).
- **Who gives it.** A guardian who manages the person now (not revoked, not
  paused for a review), from *Emergency contact* on the person's row of
  *People you manage* on their account page (`/api/my/people/emergency-contact`).
  One per person: any of their guardians may change or remove it; **removing it
  deletes it**. Never the venue's staff, a coach or the person's own login. The
  person's history records that it was given, changed or removed, never what it
  says.
- **The child's row says plainly:** *"Tell the coach directly about any medical
  needs; MySenam does not keep medical details."*
- **Who sees it.** The venue's staff (desk and managers) and the session's own
  coach, **only on the register** of a class session or coached lesson the
  person is booked into (a place not cancelled), from the start of the
  session's day until the session ends, on the venue's clock: the same day the
  coach's and the desk's register opens ([attendance registers](#attendance-registers)).
  Before that day, after the session has ended, to another coach, and on a
  cancelled session or place it is not there. Never in lists, rosters, the
  attendance report or spreadsheet, exports for the venue, public pages, the
  venue's API, messages or the calendar feed. Showing it is not logged.
- **How long.** Until a guardian changes or removes it; deleted with the
  person's record (erasure, and the retention of a participant nobody manages)
  and when the account that last gave it is erased. It is in the guardians'
  data export with the rest of the person's record (`emergencyContact`;
  [privacy](../architecture/privacy.md#participants)).

The guardian's word, never checked: nobody calls the number to see that it
works, and the person named is not told by MySenam (see
[known limitations](../roadmap/known-limitations.md#an-emergency-contact-for-a-child)).
Tests: `tests/emergency-contacts.test.ts` (set, changed and removed by a
guardian of that child only; the number, name and relationship checked and a
medical note refused; the register on the day to the desk, a manager and the
session's coach, at the coach's link, not before, not after the session, not to
another coach, not on a cancelled place, not in the report or spreadsheet; the
export; deletion with the child's record and the giver's erasure),
`tests/components/emergency-contact.test.tsx` (the guardian's form, its plain
words in four languages, changing and removing; the register's line for staff
and a coach).

## Women-only and men-only

Open games, leagues and classes can be for anyone (the default), women only
or men only; tournaments have badminton's categories — open, women's, men's,
and mixed doubles. Women-only matters most: ladies' nights, muslimah
sessions, and women who would not otherwise join strangers. Men-only exists
too, for contact sports and those who keep apart, so the rule reads the same
both ways.

- **What a player says.** *Woman*, *man* or *prefer not to say*, asked the
  first time it matters — never at sign-up — on *Women's and men's games*,
  and then straight back to what asked. It can be changed on the account
  page, is in the data export, and goes with the account. Nobody else sees it:
  a game shows only its own rule. *Prefer not to say* joins everything open
  to anyone.
- **Open games.** The host chooses *Who can join*. A women-only game must be
  opened by a woman (and a men-only game by a man), so the label cannot be
  used to draw people in. Joining checks the player. *Games* has *Women only*
  and *Men only* chips, and each such game carries a badge.
- **Tournaments.** A women's or men's event takes entrants of that gender; in
  doubles the partner is the same. Mixed doubles is doubles only, and the
  entrant says whether their partner is a woman or a man — it must be one of
  each.
- **Leagues** take the same choice as games; in a league of pairs the
  partner is the same, as declared by whoever joins.
- **Somebody without an account of their own** — a participant a guardian
  enters, or a player staff enter at the counter — has their gender
  declared at entry, where the event or league asks it
  ([who enters and how](tournaments.md#who-enters-and-how)).
- **Classes.** A signed-in customer is checked by their account. A guest
  enrolling without one ticks "I am a woman: this class is for women only" —
  the same self-declaration an account makes. The waiting list asks the same.
- **It is self-declared**, like a player's level: nothing here can prove it.
  A host can remove a player, and venue staff see who enrolled, and that is
  the backstop.


### Saved instructors

Signed-in marketplace players can save named instructors directly from Classes and coaching, then return to them in a compact saved-instructor section independent of the discovery filters. The account keeps up to 50 explicit bookmarks, synced by account rather than browser. A bookmark is not permission or proof of available lesson times: the same public coach directory rules are checked when saving or reading; coaches at private, closed or unlisted venues, retired coaches, and venues that assign coaches instead of allowing named choice are not bookable through this section. Unavailable bookmarks show no coach details and may be removed. Deleted coaches and deleted accounts cascade their bookmarks; customer data export includes the saved coach IDs and timestamps. No public follower counts, messaging, contact information or instructor preference inference are introduced. Actual availability and booking eligibility are still checked by the existing lesson flow. Storefronts and guests do not use these endpoints.
