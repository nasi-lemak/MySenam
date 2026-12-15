# Finding venues

Authoritative for how customers find courts: the front page, search, favourite venues, courts near me, facilities and photos, reviews, notices, search engines and installing as an app.
Status: [feature status](../product/feature-status.md#marketplace-and-discovery).

## The front page

One search with up to four ways in
([ADR 0096](../architecture/decisions/0096-the-front-page-offers-four-ways-in-from-real-inventory.md);
`src/app/HomeSearch.tsx`, `src/lib/home-modes.ts`), then, for somebody signed
in who has played, [Your usual](booking.md#your-usual), and for somebody who
saved one, a few of their [favourite venues](#favourite-venues):

| Way in | Offered | Asks | *Find* opens |
|---|---|---|---|
| *Book a venue* (*Reserve courts & facilities*) | always | activity (or all), where, day, time of day; *More options*: how long | `/search?sport=…&date=…&from=…&to=…&minutes=…` |
| *Join a class* (*Learn, train & improve*) | on MySenam's own site always; on a storefront while one of its venues has a class in the next 14 days | activity (or all), where, day (or any), level | `/classes?sport=…&date=…&level=…` |
| *Find a game* (*Meet people & play together*) | on MySenam's own site always; on a storefront while one of its games is open | activity (or all), where, day (or any), level | `/games?sport=…&date=…&level=…` |
| *Drop in* (*Walk in & get active*) | while a venue in view lets people walk in (a resource with places and its entry on) | activity (or all), where, day | `/search?sport=…&date=…&way=walkIn` |

Each search page is the one that already searches it, so the results, their
rules and their links are those pages' own. A way with nothing behind it is
left out, never shown as *coming soon*; with one way there is no choice to
make. The ways are a radio group: the arrow keys move between them and the
chosen one is the only tab stop. Changing the way changes the fields in
place and keeps the place, the day and a chosen activity where the new way
has them. A guest starts on **All activities** in every way, never on an
activity picked for them. A signed-in customer starts on the activity they
play most here (the first of [their usual places](booking.md#your-usual)),
shown chosen in the field, in each way that offers it; it is not written into
the address, and *All activities* is one choice away (written `sport=all`).
*Book a venue* or *Drop in* with all activities opens court search, which asks
for one ([search defaults](#search-defaults-and-empty-results)). *Drop in*
says the venue decides on the day whether there is room: a day pass is bought
on the venue's page, not here.

**The activity chosen scopes the whole page**, not the search alone: the
venue list with its area counts and its cards' prices, the games, the classes,
the places to drop in and the activities to explore follow it, and a line says
so (*Showing Badminton. Show all activities*). Changing it has the server draw
the page again for it, keeping where the page was.

*Where* is a place typed (looked up on the map when *Find* is pressed; a
place not found says so and goes nowhere) or *Near me*, the phone's
location (where the phone will not say, the panel says so and a place can
be typed instead). Either is handed over as `near`, `km` (10) and `where`;
the phone's own position is written to two decimal places (about a
kilometre), so an address passed on does not say exactly where its sender
stood, and a place typed keeps the point it was found at.
The choices are written into the front page's own address as they change
(`for`, `sport`, `date`, `time`, `level`, `minutes`, beside the venue list's
`area`, `near`, `km` and `has`), without a new history entry, so Back from a
search, a refresh or a shared link finds them; an activity left at its default
is not written, and a length in the address opens *More options* on it. The
venue list's own links (an area, a must-have, the next page) carry the same
choices, so choosing one keeps them (`src/components/home/HomeLink.tsx`). This
browser remembers the last way and a place (`localStorage`), used when the
address names neither the way nor the activity; it does not remember an
activity, which would scope the page unseen. It also keeps the last few
searches made from the panel, to run again
([recent searches](#recent-searches)). The classes and games pages read `sport`, `date`, `level` and
`near`, `km`, `where` from their own address on arriving
(`src/lib/list-start.ts`), so a search handed over, or a link, opens with
them chosen.

Below the search, only what is really there, each part drawn only when it
has something (`src/components/home/HomeDiscovery.tsx`). Near a place the
visitor chose (in the address, typed or their phone's: never one guessed for
them), the games, the classes and the places to drop in are those within its
distance, **nearest first**, each saying how far it is, as the venue list is;
choosing *Near me* or a place on the venue list keeps the way in, the activity
and the day chosen, and *See all* opens `/games` or `/classes` near the same
place ([near somewhere](#near-somewhere)):

- **Explore sports**: up to eight activities here, most popular first, each
  with its ways (*Book*, *Classes*, *Games*, *Drop in*) as links.
- **Games you can join**: the four soonest open games not yet started, each
  the game card `/games` uses ([finding open games](matchmaking.md#finding-open-games)),
  leading to the game's summary; for somebody signed in, a game they host,
  are in, asked to join, are invited to or wait for says so in place of
  *Join*.
- **Classes coming up**: the four soonest classes in the next fortnight not
  yet started, with the coach, venue, level, places left and the class's own
  fee for a place (*RM30 a person*, or *Free*), never a court's rate
  ([prices on a card](#prices-on-a-card)).
- **Drop in**: up to four places that let people walk in, today (else
  tomorrow), with their hours and the price at the desk (or *members only*),
  never how full, and none whose hours today are already over; each opens the
  venue's page at its entry
  (`dropInOffer` in `src/lib/store.ts`, kept ten minutes). With an activity
  chosen they are up to four of that activity's own places, looked for as
  such, not the places of all activities narrowed to it
  (`tests/drop-in-offer.test.ts`).
- **Your favourite venues** (signed in, with one saved): up to three of
  their [favourite venues](#favourite-venues) that offer the activity chosen,
  the latest saved first, as the venue list draws them, with *All your
  favourites* to the account page when there are more.
- **Venues**: the venue list, each card with its activities priced
  [per activity](#prices-per-activity), each at its starting price
  ([prices on a card](#prices-on-a-card)) (up to three, the rest named; an
  activity run there only as classes is named *Classes*, with no price, and a
  venue running only classes is listed too) and
  its resources counted in their own nouns (*3 courts · 1 lane*); with an
  activity chosen, only that activity, its count and price, and the card
  opens the venue on it. Under it, [the next free time](#the-next-free-time-on-a-card);
  for somebody signed in, the heart that saves it as a favourite. Then *How
  MySenam works* in three steps and, on MySenam's own site, *List your venue*.

The front page has no dark version ([roadmap](../roadmap/roadmap.md)). Its
headline is balanced over its lines (`text-wrap: balance`), so a Chinese one
does not leave one character alone; in Tamil the ways in stack one to a row
on a phone narrower than about 420 pixels.

### Prices per activity

A venue's prices are said per activity, in the activity's own unit, never as
one lowest price across activities (a pool's entry is not a court's hourly
rate): *Badminton · from RM12 a court-hour*, *Swimming · from RM4 a person
an hour*, *Gym · from RM8 a player an hour* (`src/lib/activity-prices.ts`,
`tests/activity-prices.test.ts`). The unit comes from the resources
themselves, never from the activity's name: a resource priced per player is
*a player an hour*; one with places priced per place is *a person an hour*,
or a whole *boat-hour* where the activity hires out kit; one held whole, or
with places at one rate for the whole booking, is *a court-hour* in its own
noun. Rooms run only as classes have no hourly price. A venue's *Facilities*
and its *What you can do here* say *from* where some time costs more (peak, or
resources at different rates); the front page's venue cards always say it, as
a starting price ([below](#prices-on-a-card)).

### Prices on a card

Which price a card says depends on what was asked (B141,
[known limitations](../roadmap/known-limitations.md); the owner's decision of
11 December 2026: *From* pricing on general venue discovery cards, while a
search for a date and a time says the prices actually available); the pricing rules
themselves are the same everywhere ([pricing](pricing.md)), and checkout is
always charged the server's quote for the booking made
([`GET /api/quote`](../architecture/http-api.md)).

- **No date or time asked** (the front page's venue cards): each activity's
  lowest configured rate among the resources that take it, in its own unit,
  always said as a starting price, *From RM12 a court-hour*, *From RM4 a
  person an hour* (*Dari RM12 …*, *… RM12 起*, *… RM12 முதல்*), even where
  every time costs the same, since the time, length and the venue's pricing
  rules decide what a booking costs (`startingPriceText`); *Free* only where
  no rate is anything.
- **A date and a time asked** (court search's cards, [results by
  venue](#results-by-venue)): the lowest price among the times actually free
  for what was asked, each the server's price for that slot, its length and
  the people counted, worked out as the quote works it out (peak and off-peak,
  fixed prices, billing steps, last-minute prices): *Badminton · from RM15 a
  court for 1 h* (`lowestFree`, `slotPriceText`). A resource taken then is
  never its price, however cheap: with the RM10 court booked at 9, the card
  says the next free court's RM15. Its unit is the activity's: *a court* (in
  its own noun), *a player*, *a person*, *for 3 people*, *a game*. *From* is
  said where another free time or resource costs more, or is counted in
  another unit. It is the price for anybody: a member's own rate, where
  lower, is in the quote when booking.
- **A class** says its own configured fee, a place for one person at that
  session (*RM30 a person*), on `/classes` and on the front page; a whole
  term's price is offered when enrolling ([terms](programmes.md#terms)).
  Never a court's rate.
- **A coach** says the coach's fee, labelled as theirs (*Coach's fee: RM80 an
  hour*), and the court or space apart from it, at the venue's lowest
  configured rate for the activity (the one chosen, else the coach's first),
  always as a starting price as a venue card says it (*+ court or space: from
  RM15 a court-hour*, `startingPriceText`; B148). Where the venue books no
  court or space for that activity, the card says the court is on top at its
  own price, shown before booking. The lesson's form quotes both before it is
  booked ([finding coaching](programmes.md#finding-coaching)).

Tests: `tests/activity-prices.test.ts` (*B141*), `tests/search-groups.test.ts`
(*B141*: only free resources, priced for the slot, equal to the quote for it),
`tests/components/search-by-venue.test.tsx` (*B141*),
`tests/components/home-venues.test.tsx` (*B141*: *From* in all four languages),
`tests/components/classes-coaching.test.tsx`.

### The next free time on a card

Each card of the front page's venue list, and of the favourites (on the front
page and the account page), says the next time it can be booked, as the
venue's own calendar has it: *Next available today 6:30 PM*, *tomorrow 7:00
AM*, or the weekday within the week (*Saturday 9:00 AM*); never *now*, and
never a promise: nothing is held, and the booking form checks the time again
as it checks every booking. A tap opens the venue's booking form with that
resource, day, time and length picked, keeping the card's own link (its
activity, the place searched near, where it was found). Where nothing is free
in the venue's today and the six days after it, the card says *View
availability*, to the venue's page, never that there is none
(`src/lib/next-free.ts`, `src/components/home/NextFreeLine.tsx`,
`GET /api/venues/next-free`).

- **Which time**: the earliest start [court search](#search-defaults-and-empty-results)
  offers for the activity the page is about, else the first activity the card
  prices (then named: *Badminton · Next available …*); an activity sold only as
  classes has none. Its length is the one asked in the front page's *More
  options*, else an hour; the resource is the cheapest free then. So the
  venue's hours that day and each resource's own, closures, each resource's
  rules (lengths, how far ahead and how much notice, launch windows,
  supervision), buffers, bookings, blocks and holds, and places left are the
  search's own, as are the starts it offers (an hour's booking on the hour):
  nothing is worked out twice.
- **Not offered**: a time that needs a sign-off or a certification (not
  everybody may book it) is passed over; a venue open to members only, or
  private, has none (its times are its members' or residents', and the card
  says *View availability*); a draft, a venue off the marketplace or closing
  has none.
- **Bounded**: the cards of a page ask together, in one request (24 cards at
  most); the server searches once for each activity and day over every venue
  still without a time, so a page whose venues all have a time today costs one
  search, the same as three cards, and never more than 14 searches whatever is
  asked (`NEXT_FREE_MAX_SEARCHES`). The line keeps its height while it asks,
  so nothing below it moves. Measured on the test database (PGlite): a page of
  twelve venues, as three (`tests/next-free.test.ts`).

### Search defaults and empty results

Court search (*Find a time to book*) starts on the activity in its address,
else a signed-in customer's usual one where it can be booked here, else the
only activity there is; with several and none of these, it asks *Choose an
activity* and searches nothing, rather than picking one, as the front page
does ([the front page](#the-front-page)).

Every choice on the search page is kept in its
address as it is made (`sport, date, from, to, minutes`, then `near`, `km` and
`where` or `area`, then `has` and `sort`, then `people` and `way`;
`src/app/search/search-address.ts`),
so Back from a venue, a refresh or a shared link keeps the search; a value it
does not understand is ignored. A search still answering once somebody has
gone on to another page writes nothing into that page's address
(`tests/components/search-empty.test.tsx`). With nothing free, the search
says its real cause where it knows it (`why` from
[`/api/search`](../architecture/http-api.md)): more people than any booking
of the activity here takes, said only where every one of its resources has
places (a court held whole takes any number; *No swimming here takes 6
people in one booking: the most is 4*), or no venue in the area, or within the distance, offering
it at all (asked with no must-haves, which would narrow it;
`tests/search-why.test.ts`). Otherwise it says nothing is free in that window —
over the whole of today it says nothing is left to book today, rather than
asking for a wider time — and offers one tap
on: *Next day* (within how far ahead venues take bookings), *Any time* (when
the window is narrower than the day), *Wider area* (5, 10, 25, 50 km) or
*Anywhere* (when an area is chosen), and *Find a game*; a failed search has
*Try again*. An activity offered only as classes links to the classes page
opened on it (`/classes?sport=…`). The venue list stays below for browsing: choosing
an area or a *Must have* filter there changes the list and keeps the page
where it was, rather than jumping back to the top.

The menu is four items — *Book* (court search, whatever is booked: a court,
a lane, a floor), *Classes* (classes and coaching, while a class is coming up
or a venue shows coaching on its page:
[finding a class](programmes.md#finding-a-class) and
[finding coaching](programmes.md#finding-coaching)), *Play* (open games,
tournaments, leagues and ladders, and people to play with, at
[`/play`](matchmaking.md#play-the-hub)) and *My Booking* — and a
venue's page puts its booking grid straight after the venue's details and what
changes what can be booked ([on the venue page](booking.md#on-the-venue-page)).
On a phone the header is one row, the name, signing in and the menu, the four
items being in the menu and on a [bottom bar](../development/design-system.md#the-bottom-bar-on-a-phone)
at the foot of the screen; at a large text size the header wraps to two rather
than pushing signing in and the menu off the screen (`tests/components/site-nav.test.tsx`). The footer names
the activities offered here (*For Badminton, Futsal, Swimming, Gym, Yoga and more.*),
and a venue's printed QR poster says *Book online* with the venue's
activities in English and Malay, never *your court* alone.

The search page's date strip greys a day with nothing left rather than
fading it: its text keeps at least 4.5:1 contrast, and nothing on the strip
takes opacity (`tests/components/date-strip.test.tsx`).

The search page works the same way: the time of day is one tap — *Any time*,
*Morning*, *Afternoon*, *Evening* — and *Custom…* opens the from and until
hours for anyone who wants an exact window. The activities to pick from are
the ones somebody here has a court for, grouped by kind (racket sports, team
sports, the pool, the water, fitness, studios, specialist), each kind's label
beside its activities rather than on a row of its own, and, with more than
eight to pick from, folded to the chosen one's group with *All activities (n)*
to show the rest (`tests/components/late-in-the-day.test.tsx`); a box finds one by any of its names
or the words people use for it here (*takraw*, *ping pong*, *bulu tangkis*),
and `?q=` does the same in the address
([activities](activities.md#search-and-discovery)). How long is 30, 45, 60,
75, 90, 120, 150 or 180 minutes, or whole hours up to twelve, and picking an
activity asks for its usual length (padel's 90 minutes). A result is a start each court's
[booking rules](booking.md#booking-rules-starts-lengths-buffers) allow, for a
length they allow, free for all of it, buffers included. A resource whose
rules ask for a staff sign-off or a recorded certification first
([sign-offs](activities.md#sign-offs)) says so on the result
(*needs the venue's sign-off*), as on the venue's grid; for a signed-in
account that says who is taking part, it says each one's status instead
([who is taking part](#who-is-taking-part)).

**Kinds of kit under one heading** ([activities](activities.md#pricing-a-booking-with-places))
show in search under it: a result at a venue with *Kayaks* over *Single
kayak* and *Double kayak* says *Kayaks: pick a kind* and lists every kind
under it that takes the length asked for, each as itself: its own price for
that time (each, for one place), its own places left, *not free then* where
it is full or cannot start then, and what its rules ask for first. Nothing
adds the kinds up: two single kayaks and three doubles are never *5 kayaks*.
A heading shows only when one of its kinds is free at that time; under a
venue's card the kinds are those of its first time listed (the soonest, or
the cheapest when sorted so). A free kind goes straight to booking
it on the venue's page; *See all Kayaks here* opens the venue's page at
that date and time with the heading marked and every kind under it, each
with its own availability and price. The venue's page reads `heading=` from
the address for this, beside `court`, `start` and `minutes`. It costs the
search no queries: the kinds are worked out from the courts, claims and
prices it has already read (`searchAvailability` in `src/lib/store.ts`,
`tests/search-groups.test.ts`). On a phone, *Area* and the
must-haves (showers, parking and so on) fold under *More filters*, which says
how many are on; *Near me* stays in view. *Or another day* writes the day
chosen beside its field ([dates](../product/regions-and-tax.md)). On a venue's
page, *Facilities* gives each activity with how many it has in their own
noun and its price [in its own unit](#prices-per-activity) on the first line
at the right (*Gym · 1 floor*, *RM8 a player an hour*), its details wrapping
beside it (`tests/components/dates-and-cards.test.tsx`).

**Returning guests.** After a booking, class or waiting-list place made without
an account, the name, phone and email are kept in that browser only
(`localStorage`), so the next booking on that device is filled in. *Not
Aisyah? Clear* forgets them. Nothing is sent anywhere for this, nothing is
kept on the server beyond the booking itself, and a browser that refuses
storage (private windows, blocked site data) just asks again.

### Results by venue

Court search answers with one card per venue
([product redesign audit](../audits/product-redesign-2026-12-10.md), DSC-15), never one row per venue and time: the
venue's name (and *Members only* where it is), its area and, near
somewhere, how far; the lowest price among its free times for what was
asked, in the activity's own unit and for the length asked, never a taken
resource's ([prices on a card](#prices-on-a-card): *Badminton · from RM15 a
court for 1 h*); what its
rules ask first; its highlights; and, under *Free for 1 h:*, every start
free for the length asked as a chip, in time order, each with its own price
(for the people counted, per game or per player where so sold) and going
straight to booking it on the venue's grid. A chip is a link of at least 44
pixels, read as *Book 9:00 AM · RM12*. A line above the cards counts the
venues (*3 venues with a time free: badminton on Fri, 11 Dec*). The order is the sort's:
**soonest** puts the venue with the soonest free time first, **nearest** the
closest, **cheapest** the one with the cheapest booking
([courts near me](#courts-near-me)). The activity chosen, the filters and the
empty search's causes ([above](#search-defaults-and-empty-results)) are as
before; `/api/search` reads up to 200 free starts for every sort, so each
card lists its venue's times (`src/app/search/SearchClient.tsx`,
`tests/components/search-by-venue.test.tsx`). A map beside the results is
not built: map tiles need a contracted provider, the owner's decision D-10
([roadmap](../roadmap/roadmap.md)).

Search carries a wish to host a game: arriving with `host=1` (*Book a court
to host* on `/games`, with no venue booked for that sport before) it keeps it
in its address and on every time it offers, so the booking's confirmation
leads on to hosting ([hosting](matchmaking.md#hosting-where-it-starts-and-what-it-costs)).

### Walk in or a time, and how many

The search asks what the resources found are like, never which activity it
is ([ADR 0086](../architecture/decisions/0086-search-follows-how-an-activity-is-sold.md)).

**Walking in.** Where a venue found lets people in with no set time on the
day searched ([entry with no set time](venue-operations.md#entry-with-no-set-time)),
the form offers *Walk in* or *Book a time*. It opens on *Walk in* for an
activity the catalogue marks as usually sold that way (climbing, bouldering,
a gym), and on *Book a time* for any other; the choice is the customer's,
kept in the address as `way=walkIn` or `way=times`, and asked afresh when
the activity changes. Walking in asks no time of day and no length. Each
venue shows once, whatever number of its resources let people in: its hours
that day (the earliest opening and latest closing of them), the lowest
walk-in price at the desk (*Free entry* at nothing), or *Entry with a
membership or pass* where none is sold; on the venue's own today, while it is
open, how full it is now as a level (*Quiet*, *Filling up*, *Busy*, *Full*,
the roomiest of them), never who is there; and *How to get in*, to the
venue's *No booking needed* section with what lets somebody in. Search sells
nothing here: the membership, pass, day pass or desk does. A venue that
lets nobody walk in, or whose hours that day are over, is not listed
(`tests/drop-in-offer.test.ts`), and with none found there is no choice:
the times, as ever. Nearest first near somewhere, else by name
(`searchShape` in `src/lib/store.ts`).

**A day pass beside walking in** (the owner's brief of 12 December 2026,
item 38). Where the venue sells a [day pass](pricing.md#day-passes) online
that admits on one of those resources (a product marked *Day pass* and *Also
sold online*, not retired, for that activity or any, at a venue taking
payment online and not private), its card also names the cheapest: *Day
pass: Climb day, RM25*, how it is used (*bought online, then in and out all
day on the day you first use it, within 30 days of buying it*; *on the day
you buy it* for a one-day pass), how it differs from walking in where a
walk-in is sold (*A walk-in is one entry, paid at the desk*), and *Buy a day
pass*, to the passes on the venue's page, whose purchase sells it
([buying a pass online](pricing.md#buying-a-pass-online)). Search prices and
sells nothing itself (`dayPassOffers` in `src/lib/store.ts`;
`tests/drop-in-offer.test.ts`, `tests/components/search-shape.test.tsx`).

**How many.** Where one booking of the activity counts people (places on a
resource with them, players on a court priced per player), the form asks
*People*, one tap down or up from 1 to 12, as many as one booking names. On a
resource with places, a time is found only where that many places are left
and one booking may take that many; the price shown is for all of them, said
*for 3*. A court held whole is found as before, priced for the players where
it is priced per player. *Book* opens the venue's form at that count
(`places=` in its address), never past what one booking there may take. A
signed-in account that chose who is taking part ([below](#who-is-taking-part))
is counted by that choice, and the form does not ask. The count is kept in
the address as `people`. Tests: `tests/search-shape.test.ts`,
`tests/components/search-shape.test.tsx`,
`tests/components/booking-form-places.test.tsx`.

### Who is taking part

Until a signed-in account says who is taking part, the badge on a resource
that needs approval is the same for everybody: the requirement
(*needs the venue's sign-off*, *needs a recorded certification*), never a
suggestion that anybody's eligibility was looked at. Signed in, the search
page offers *Who is taking part?*: *Myself* and each person the account
manages ([ADR 0023](../architecture/decisions/0023-participants-apart-from-accounts.md)),
any one of them or several. Nobody chosen, the account holder is not assumed
to be the one taking part: the badge stays the requirement and the page asks
them to choose. With somebody chosen, each badge names each one's status for
that activity there: *approved*; *approval required* (*certification
required*); *application pending*; *more information required*; *in-person
assessment due*; or *approval expired* (*certification expired*). One taken
back reads *approval required*. Several are each named (*Aisha: approved;
Ben: approval required*), and the badge is green only when every one of them
is approved, so a booking for several is never shown as possible when one of
them is not. The venue's grid labels its resources the same way, from the
same choice. The choice is kept for that browser tab only
(`sessionStorage`), never on the server or in the address, and forgotten
once the account is signed out (`src/components/WhoTakesPart.tsx`).

Statuses are worked out from what is already recorded, never stored
(`src/lib/eligibility.ts`). First, a sign-off or certification in force on
the day searched, by the rule booking uses for whose one counts
(`signOffWho` in `src/lib/sign-offs.ts`, shared by both): the account
holder's own, or a participant's own, online only for an account that acts
for them now; in the scope booking uses: the branch that gave it, or every
branch of its business where it was given for all of them; for that
activity (or anything there); of the kind the resource asks for (a sign-off
does not meet a certification). Otherwise an application still open at that
venue for that activity: for the account holder, one they made; for a
participant, the participant's own, whichever of their guardians made it.
The status follows the participant, not who applied: guardian A applies and
the venue approves, and guardian B, who acts for the same child, sees
*approved*; A's application still waiting reads *application pending* for B
too. Otherwise *expired* where one ran out before the day, and *required*.
Nothing from one venue counts at another, nothing for one activity counts
for another, and a participant the account does not act for now (another
family's; after a guardian's relationship was revoked or while it is paused
for review; or an adult whose request to become a guardian still waits)
gets no line at all. Who applied, who assessed, who holds the sign-off, who
may see the status and who may open the documents stay apart: the answer is
a status per person per resource only, never an application's details,
answers, declarations or documents, which stay the applicant's, the venue's
staff's and its named reviewers' ([sign-offs](activities.md#sign-offs)).

It is a guide. Booking, the door code and every other path check again at
the time, so a badge that said *approved* before the sign-off ran out or was
taken back books nothing.

What it costs: one query for the page, for the people chosen over the venues
on it whose resources ask for anything; none when nothing on the page asks or
nobody is chosen, and anonymous search reads nothing more than before.
Sign-offs are found by account, participant or proved number, each through an
index (migration 0150 added the number's), never by reading the table. A
personalised answer is sent `Cache-Control: private, no-store` with
`Vary: Cookie`, so no shared cache keeps it or gives it to anybody else; a
search without `taking` is the public one, as before
([HTTP API](../architecture/http-api.md)). Tests:
`tests/search-eligibility.test.ts` (every status, guardians and several
children, recognition by venue and business, a stale badge refused at
booking, cache isolation, query count and index use, on PGlite and
Postgres), `tests/guardian-eligibility.test.ts` (the other guardian sees
pending, more information, approved, expired and taken back on the first
one's application, on the grid and in search, privately, one query; never
the application or its documents; nothing for an adult whose request
waits, a stranger or an ended guardian) and
`tests/components/who-takes-part.test.tsx` (the choice and the badges, the
grid's label, each language).

## Favourite venues

A signed-in customer saves a venue with the heart: on the venue's page
(*Save* / *Saved*; a guest is offered *Save* as a link to sign in and come
back), on each card of the front page's venue list and of court search, and
on the favourites themselves (`src/components/home/FavouriteButton.tsx`). The
heart is a toggle button named *Save {venue} as a favourite*, pressed when
saved; what happened is announced (*… is in your favourites*), and a change
the server refuses is undone on the page and said so. Every heart for the same
venue on a page follows it. Nothing is ever saved for them: a venue they book
often is [Your usual](booking.md#your-usual), worked out, not a favourite.

They are listed, the latest saved first, on the account page (*Favourite
venues*, `/account#favourites`, with how to add one while there are none) and
up to three on the front page, each as the front page's venue card: name,
area, activities with their starting prices, picture, the heart filled and
[the next free time](#the-next-free-time-on-a-card) a tap from the booking
form (`src/components/FavouriteVenues.tsx`). Taking one off on the account
page leaves its card until the page is drawn again, so a slip is one tap to
undo.

- **Who sees which**: only venues the account may see now, decided each time
  the list is read by the rules every list follows: live, not off the
  marketplace, not closing or closed, and a private venue only while the
  account is on its list ([who a venue is for](booking.md#who-a-venue-is-for-public-members-only-private)).
  A venue that drops out of sight drops out of the list and its row is kept,
  so it is back if the venue is; one that cannot be seen cannot be saved. A
  members-only venue can be (anybody can find and open it). On a storefront,
  only its venues.
- **Kept**: one row per account and venue (`favourite_venues`, migration
  0402), so saving twice is once and taking off twice is once; up to 100 an
  account. No counts, followers, sharing or suggestions are made from them;
  staff see nothing of them. They are in the account's *Download my data* and
  go with the account ([privacy](../architecture/privacy.md#favourite-venues)).
- **Routes**: `GET /api/my/favourites` (`?detail=1` for the cards),
  `PUT` and `DELETE /api/my/favourites/{venueId}`
  ([HTTP API](../architecture/http-api.md)).

Tests: `tests/favourites.test.ts`, `tests/components/favourite-venues.test.tsx`.

## Courts near me

On the home page and the search page, *Near me* uses the phone's location,
or a place typed (Bangsar, KLCC, a postcode) is looked up on the map. Where the
phone will not say, the front page's search offers a place to type right
there, under the refusal (`tests/components/home-search.test.tsx`). The
venue list is then nearest first, with how far each is; search finds free
courts within 5, 10, 25 or 50 km, nearest first at each time. The address can
be shared: `/?near=3.146,101.67&km=10`, and `/api/venues` and `/api/search`
take the same `near` and `km`.

Search results can be sorted three ways (`sort=` on `/api/search`):

- **Soonest**, the default: the venue with the soonest free time first.
- **Nearest**, offered only once there is a place: the closest venue first —
  for "the closest place with anything tonight".
- **Cheapest**: the venue with the cheapest booking first.

Whichever way it is sorted, each venue is one card with its free times
under it ([results by venue](#results-by-venue)), and each time is its
cheapest free court.
Following a result or a card from a search near somewhere carries the place
along, so the venue's page says "6 km from Bangsar" (or "from you") beside
*Directions*. Distances are as the crow flies, not by road.

It uses each venue's pin. Venues that signed up place one; staff move it, or
add one to a venue that never had one, under *Venues & staff* (*Move the
pin*). A venue with no pin is not found by distance. A live venue moving its
pin more than 1 km is reported to the platform owner. Distances are worked out
in SQL, inside a box drawn around the circle first, so a search near KL never
looks at a venue in Johor.

### Near somewhere

A place is used only when the visitor chose it: typed, or *Near me* with the
phone's permission, and always in the address. Nothing is inferred from an
account, an earlier visit or the network, and a place chosen is never
replaced by another. With one, each list is drawn by it through the search
it already has (`readNear` in `src/lib/store.ts`, a box then the distance in
SQL, no paid map service):

| Where | Near a place |
|---|---|
| The front page's venue list | within the distance, nearest first |
| The front page's games, classes and places to drop in | within the distance, nearest first, then the soonest (`findGames` with `nearestFirst`, `listClasses` and `dropInOffer` with `near`) |
| `/games` and `/api/games` | within the distance, each day's games nearest first, then by time ([finding open games](matchmaking.md#finding-open-games)) |
| `/classes` and `/api/classes` | within the distance, each day's classes nearest first, then by time |
| Court search | within the distance, soonest first by default, *Nearest* one choice away (above) |

Days stay in order on the game and class lists, so *nearest* never puts a
game next month above one tonight; court search keeps *Soonest* as its
default for the same reason. Tested in `tests/nearby-discovery.test.ts`.

## Recent searches

The front page's search panel keeps the last five searches made from it in
**this browser only** (`localStorage`, `src/lib/recent-searches.ts`), shown
under the panel as *Recent searches* for running again with one tap. Each is
what was asked, never when for: the way in, the activity, the time of day,
the length, the level and the place, so running one again searches from
today. A place typed keeps its name and the point it was found at; the
phone's own position is never kept, only that it was *near you*, and the
phone is asked again when the search runs. The same search is kept once, the
newest first. Each has a × that forgets it at once (the focus moves to the
next one), and *Clear all* forgets every one; a line under them says they
stay on this device. A search for a way in or an activity no longer offered
here is not shown. Nothing is sent to the server or kept in the account, so
another device, or a private window, shows none
(`tests/components/recent-searches.test.tsx`).

## Facilities: what players compare

What a venue has besides its courts, and what each court is like, so players
can compare venues and search by it.

- **Worked out, never typed:** per activity, how many it has (courts, lanes,
  a floor) and its price [in its own unit](#prices-per-activity), and the opening hours — from the courts themselves, so they cannot
  go out of date.
- **Ticked by the venue, from a fixed list** under *Venue details →
  Facilities*: showers, changing rooms, lockers, toilets, free or paid
  parking, near LRT/MRT, surau, drinking water, café, pro shop, racket
  stringing, equipment rental, coaching, wheelchair access, first aid, Wi-Fi,
  spectator seating. A fixed list rather than free text, so two venues can be
  put side by side and searched; anything else belongs in a photo caption.
- **Per court**, under *Courts & rates*: indoor or outdoor, air-conditioned,
  floodlit, and for court sports the surface (wooden floor, court mat, hard
  court, clay, artificial turf, interlocking tiles, concrete). Saved as soon
  as it is changed.
- **Players see** a *Facilities* panel on the venue's page (per sport: courts,
  indoor/outdoor, air-con, surface, from-price; then the facilities), and up
  to four highlights on each card: air-con or indoor, floodlights, then
  showers, parking, surau and LRT/MRT, in that order.
- **Players filter** by *Must have* chips on the home page and in search:
  air-con, indoor, showers, parking (free or paid), surau, near LRT/MRT,
  equipment for hire (`?has=aircon,showers,equipment_rental`; the venue's
  *equipment rental* facility, added by the team on 22 November 2026 and
  searched like the other facilities; `tests/facilities.test.ts`,
  `tests/components/search-shape.test.tsx`). In search the court chips are the ones that mean
  something for the chosen activity (outdoor and floodlit for football, none
  for kayaks); amenity chips are always offered. Court features apply to the same court as the
  sport asked for: air-con badminton finds venues with an air-conditioned
  badminton court, not any air-conditioned room. In search, only courts with
  the feature are offered.
- What a venue ticks is its own claim. Photos are what back it up.

## Venue photos

A cover and up to five more, under *Venue details → Photos*. All optional:
nothing waits on them, going live included, and the setup checklist and the
guide's setup plan only suggest them.

- **Only real pictures.** JPEG, PNG or WebP, up to 15 MB and 50 megapixels,
  checked by what the file is rather than its name, and by the decoder as
  well as the first bytes. SVG — a program as much as a picture — GIF and
  everything else are refused. Thirty uploads an hour per address.
- **Drawn afresh, never kept as sent.** Each is turned the way the camera
  held it and re-encoded as WebP (quality 78) at 400, 800 and 1600 pixels
  wide, never enlarged. Only the pixels survive: no GPS position, no camera
  details, nothing a crafted file could carry. The original is not stored.
  WebP rather than AVIF, which is a fifth smaller but takes seconds of
  processor per photo on a small server.
- **Never in the way.** Every picture is lazy-loaded, sized by the browser
  from the three widths, and sits in a box of fixed shape filled with its own
  main colour until it arrives, so nothing jumps and the booking grid never
  waits for one. Search results get a small thumbnail; cards get the cover,
  and a venue without one gets its sports' icons in the same space, so no card
  looks lesser for having none. Photos play no part in the order venues are
  listed.
- **Where they are kept.** In their own bucket when `PHOTOS_S3_*` is set — not
  the backup bucket, which must stay private and whose key may only upload —
  served straight from `PHOTOS_PUBLIC_URL` when it is set (an R2 public
  bucket, or a domain in front of it), otherwise through `/photos/...` on this
  server. With no bucket, in `photos/` in the data folder. Either way they are
  not in the database, so backups do not grow with them. Every file name is
  new, so browsers and caches keep them for a year.
- **Looked at.** Going live asks the platform owner to confirm any photos show
  this venue. Photos added since are listed for the owner under *New photos*
  for 14 days, with *Remove*. A draft deleted for going stale takes its photo
  files with it.

## Reviews

Stars and a few words about a venue, from somebody who played there
(`src/lib/reviews.ts`, `venue_reviews`, migration 0058).

- **Only after playing.** A review is written from a booking that went ahead
  (not cancelled, not a no-show, and paid for or checked in: the desk's check-in, or a
  customer's own that staff confirmed, never a tap on a link alone), from when it
  ends until 60 days after,
  through a link signed for that booking (`/review/<code>?t=…`, no phone
  number in it). My Booking and the account page show *Rate your visit* on
  past bookings. Nobody can review a venue they have not booked.
- **Asked once.** A couple of hours after a customer's first visit to a venue
  (up to three days after), one email asks how it was, if the booking has an
  email address. It says it is the only time, and it is: never again for
  that venue, answered or not. Email only, never WhatsApp. A venue can turn
  it off under *Venues & staff → Reviews*. The email goes only for a booking
  the link will accept: the invitation and the link ask the same question
  (`reviewable`, one function: paid, or free, or attendance verified), so
  nobody is sent a link that refuses them. A booking the link would refuse
  (left unpaid, never checked in, or a customer's own check-in staff have not
  confirmed) gets no email and **does not use up the one invitation**: a later
  booking that counts is asked about, and so is this one once the desk marks
  it paid or confirms the arrival, while it is still within the three days
  ([ADR 0062](../architecture/decisions/0062-passes-memberships-and-concessions-decided-once-and-on-the-session-date.md);
  `tests/reviews.test.ts`).
- **One per number per venue.** Writing again replaces the earlier review,
  so a regular counts once, with what they think now.
- **The rules are said before posting:** what is shown (first name and
  initial, stars, the month played), no phone numbers, links or abuse, the
  venue can reply, and a review that breaks the rules can be removed. Links
  and phone numbers are refused outright.
- **Shown** on the venue's page, newest first, with the venue's replies and a
  line saying every review comes from a booking that went ahead. The average
  shows by the venue's name, and as `aggregateRating` in its structured
  data, only from three reviews up.
- **The venue** replies publicly (managers), and can report a review to the
  platform, saying which rule it breaks; it stays up until decided. The
  panel says negative reviews are not removed for being negative.
- **The platform's owners** see the reported ones, and hide a review (the
  venue is emailed why) or show it again. Hidden reviews do not count in the
  average.
- **Personal data:** reviews are in the customer's data export and in a
  venue's export for a phone number, and closing an account deletes the
  reviews written from it.

## Notices, and keeping the front page fair

The marketplace does not sell placement. No venue can pay, or post its way,
to the top of the front page or of search: venues are listed in a fair order
that changes by the day, or by distance when the customer asks for nearby.

- **A venue's own notices.** Under *Venue details → Put up a notice*, its staff
  put up a line for some days — an event, a promotion, a change of hours —
  with an optional link to a page on this site (their tournament, league or
  classes). It shows on the venue's own page, and on the home page of its
  storefront domain (up to three, for a business with branches). It never
  shows on the marketplace's front page or in search.
- **The site-wide notice.** Only the platform owner can set the one notice on
  the marketplace's front page (*Venues & staff → Site-wide notice*). It is
  for what concerns every player — a government programme, a large
  collaboration — never one venue's promotion.
- **Text only, links only inward.** 160 characters, up to 60 days at a time,
  and a link must be a path on this site, so a notice cannot send a customer
  to a page that pretends to be the venue. Staff can take theirs down; the
  platform owner can take down any.

## Search engines and installing as an app

**Search engines** are given what a visitor could find from the home page and
nothing else (`src/lib/seo.ts`):

- `/sitemap.xml` lists the public pages and every venue that is live and
  public, or members-only but kept in search. On a storefront it lists that
  storefront's venues under its own address. Its public pages include Play
  and the public lists `/games`, `/tournaments` and `/leagues`; never
  `/ladders` ([ladders](tournaments.md#club-ladders): the sitemap lists no ladder),
  `/team-leagues`, or a group's, a team's or a game's own page.
- `/robots.txt` keeps crawlers out of `/admin`, the API, accounts, My Booking,
  receipts, acknowledgement and waitlist links, and sign-in pages, and points
  at the sitemap.
- Each venue page has its own title and description ("Arena — Badminton and
  Futsal in Petaling Jaya"), a canonical address, an Open Graph image from its
  first photo for shared links, and a schema.org `SportsActivityLocation`
  (address, map pin, opening hours, sports). A private venue, a members-only
  one kept out of search, a draft or a suspended one asks not to be indexed.
- The marketplace's pages for venues (`/for-venues` and its type pages) have
  their own preview pictures and structured data
  ([sharing and search](venue-guide.md#sharing-and-search)).

**Installing as an app**: `/manifest.webmanifest` lets a phone, or the front
desk's tablet, add the site to its home screen and open it full screen in the
brand's sky blue. The icon is drawn at `/app-icon/192` and `/app-icon/512` from the
first letter of `SITE_NAME`, in ink on sky blue, so an install under its own name gets its own
initial with no image files to make.


## Signed-in player journey

On the marketplace, the front page is the starting point for a player's next activity, not their account settings. Its existing search, usual bookings and favourites remain; signed-in players have contextual shortcuts to My Booking, Play and My activities, and the venue recruitment panel stays out of their home page (the footer remains available). Play uses a personal heading and the existing personal dashboard, with an explicit newcomer state only when that dashboard was successfully loaded and has no items, invitations, competition places or previous hosted game. A shared opponent link still takes precedence.

Classes, court search and Play offer contextual alternatives. The handoff to the game list, class list or court search passes only supported discovery choices (sport, day and selected place where available); area is not passed to the game list. The destination validates its own available sports and date range. Booking codes, payment and access tokens, identities, eligibility and host intent are never carried by the handoff. A host-specific court search has no alternate-mode links. No new matching system or data store is introduced. My Booking leads with actual reservations, then entry pass, usual booking, discovery and a secondary account link. Direct booking links and guest lookup remain unchanged.

The contextual shortcuts are marketplace-only; signed-in state comes from the server where already known or the existing shared session request. Guest or failed session checks do not reveal them. This is a first pass: unified upcoming class and game summaries, saved discovery preferences across visits, and authenticated persona/browser verification remain separate work.

The marketplace Home page now previews the first three real agenda items (including classes, lessons, games, family sessions and timed competition activities) after search and before the usual-booking recommendations. Classes previews the first three upcoming classes/lessons across the account and its authorised family, independent of discovery filters. Both reuse the account agenda's order, labels, destination links and clash flags; the full agenda remains under My activities. The private learning preview endpoint requires a current account and marketplace context, ignores caller-supplied identities, sends no-store responses, and returns only display fields. It refreshes after the enrolment dialog closes. Nothing is shown when there are no items or the preview is unavailable; no scheduling or payment policy changes. The preview read uses confirmed bookings from yesterday onward and the existing agenda reads, not the account's balance/refund/history summary. Query cost and layout stability require authenticated staging verification.


### Discovery guidance

On the signed-in marketplace Classes page, established recent play (the same history used by Play, with its minimum two activities) suggests up to three sports that have positive class counts under the current date, area/distance, level and age filters. The player chooses a shortcut; the list never silently filters itself. Newcomers and players without relevant history see the ordinary discovery list. The private history endpoint returns only sport keys, not booking history, and requires a session and marketplace scope. These suggestions do not establish participant eligibility or recommend particular coaches.

Court search now distinguishes ordinary unavailability from the search's known no-venue and party-size causes: no futile date/time changes for the latter two. Where appropriate, changing discovery mode carries sport, date and selected location (area where supported); no host-specific alternative, no implied availability or group eligibility, and no automatic relaxation. The search and class list ignore out-of-order requests; a search error is not an empty result. Handoff coordinates follow the game list sharing precision (three decimal places for named locations, two for unnamed ones), which can slightly change the search radius boundary. Actual alternative-slot availability checks and persistent saved preferences remain separate work.


### Saved discovery shortcut

A signed-in marketplace customer can explicitly save one sport and optional broad area on Search, Classes or Play, then reuse it from Home or another discovery page. The shortcut is stored in this browser under the current account ID, not synced to the account. It never stores coordinates, dates, times, participants, tokens or booking references. A near-point search saves the sport only, and the prospective shortcut shows its all-areas scope before saving. The saved shortcut never overrides a URL or automatic defaults: applying it is an explicit action, keeping other current filters on the same page (a change of sport uses the existing search behaviour). Games does not offer an area-specific shortcut because its current page does not support area filters. Replace and remove are explicit. A failed local storage write is reported, not treated as saved. Clearing this browser's site data removes it. Account deletion does not clear device storage automatically. Full account-synchronised preferences and instructor favourites are separate features and will need the normal account data and access lifecycle.


### Checked alternative court times

After an ordinary empty marketplace court search, a player can explicitly request alternative times. The validated search request is reused, including sport, duration, area or radius, amenities, court filters, number of places and selected participants. The same availability engine checks earlier/later start windows on the selected day and the original window on up to the next two days, within the booking horizon. At most four sequential probes, 100 reachable courts, 20 results per probe and three displayed alternatives; each comes from a distinct checked window. This is not an exhaustive search and does not expand geography, reduce group size or change booking rules. The special request is private/no-store, rejects invalid participant-session context and is not offered for host, walk-in, storefront, known missing-venue or capacity failures. Results use the same prices and eligibility wording, with links to the existing venue slot flow; no holds are created and booking revalidates all conditions. Filter changes discard the old preview. Errors, workload refusal and no matches in checked windows are distinct states. The limits and latency should be verified in authenticated staging and production-scale tests.

### Arrival from a booking

An authorised booking detail (account, signed link or phone lookup) receives a minimal arrival projection of its venue: address, valid saved pin and the reported parking/transit/accessibility amenities. Upcoming or ongoing confirmed bookings which are not unpaid holds, released or no-shows show a Plan your arrival panel. End time uses the booking instant (or the venue's business-day clock, including overnight times). Directions reuse the existing external Google Maps URL helper; only the venue destination is sent on an explicit click, with no referrer, booking code, proof, participant, origin or device location. Missing pins fall back to the venue address; no address or pin means no direction link. Reported amenities are not live parking availability, prices or specific lots. Unreported parking is labelled unknown. The entry shortcut jumps to existing QR/door/counter instructions without changing entitlement, attendance or payment checks. No map API, new storage or migration. The same shared lookup view serves SSR and the booking API. Browser verification remains required.

### Detailed public arrival guidance

An optional manager-authored arrival record adds one independent parking pin and one entrance pin, parking location, reported charges and instructions, floor, landmarks/walking directions and accessibility notes. Pins are entered as verified coordinates; no map provider content is imported and no availability or pricing is inferred. A separate scoped venue-details PATCH replaces or clears the record, validates allowed fields, lengths, paired coordinates and country bounds, and logs changes without touching hours, setup or access rules. The public venue page and authorised active booking view reuse the same display. External map links have no referrer and carry only the selected pin. This information is public: never enter access codes or personal data. Four locales; venue-written text appears as entered. Existing venues require no backfill. Multiple parking options, map picker, confirmation-message and upcoming-activity integration remain follow-up work. Browser, API-permission, migration and regression checks are still required.


### Proactive pre-arrival on Home and Play (UX-017)

Signed-in marketplace players get one next-session card from the authorised account agenda, independently of discovery filters. Home keeps its search in place, then promotes the next session without repeating it in the compact agenda; Play places it before Your Play, except shared opponent links. Within 24 hours the card is emphasised, and in-progress sessions stay until their end. The client updates the phase each minute and requests a fresh server render at the end. Up to three agenda entries are considered. Existing venue-authored parking, entrance and accessibility guidance is reused, with external directions only to a resolved destination; ladder challenges and unresolved moves do not assume a location. Only the account’s own bookings receive My Booking and eligible entry-section links, never a new access credential; other activities use their existing authorised detail pages. No tracking, routing API, live parking data, background notifications or new storage. Guests and storefronts do not get the card. Verify cancellations, moves, family permissions, time zones, expiry, and mobile/translated UI before deployment.


### Contextual post-session follow-up (UX-018)

On signed-in marketplace Home and Play, one recent eligible account booking may be shown below upcoming activities for 72 hours after its end. The bounded read uses account booking ownership, excludes cancelled/no-show/released/unpaid-held/demo/test bookings, and reuses the existing reviewable gate (payment/free booking or verified attendance); this is not a claim that the booker personally attended. Ordinary directly owned court bookings at public live venues can use Book Again, hosted games use the host-only Organise Again flow, and class/lesson bookings lead to same-sport learning discovery. Other bookings get same-sport court discovery. Optional review action uses the existing signed link only when no review exists for that number at that venue; review and booking endpoints still enforce eligibility. The card is dismissible for the mounted page and expires locally; no push/email, new tracking, credential changes, or automatic booking/invitation. Other people’s bookings, joined games without own bookings and standalone competition results are outside this first pass. Verify authorisation, confirmed-email ownership, venue closure, lane privacy, overnight dates, no-shows, already-reviewed visits and shared opponent links before deployment.


### Sporting continuity (UX-019)

The existing Your Usual feature is reused on marketplace Home and Play. Court options are filtered against the account’s authorised upcoming agenda (including family commitments), comparing venue-local time as instants before selecting the closest available option. The read fails closed if the agenda cannot be loaded. History excludes known no-shows, released/unpaid holds, test/demo bookings and named participants. For a venue/sport with at least two past reservations, show at most one public open game with a free place on a familiar day within an hour of the usual start, if it fits the agenda and existing game eligibility and block checks. Search is bounded (20 games, at most three eligibility checks per routine, up to three routines); no guarantee of exhaustive results, eligibility at join or travel time. Learning discovery carries sport and area but does not promise a particular class slot. Existing Organise Again and previous-player invitation flows remain the way to reconnect, not a parallel matching engine. No new storage or automatic booking, invitations or notifications. Private/no-store API; storefront retains scoped court options without marketplace game suggestions. Verify browser layout, database compatibility, participant history, time zones and blocked/private/game move cases before merge.


### Personal sporting preferences (UX-020)

Marketplace customers can set or reset account-scoped sporting preferences under Settings & data. Choose up to ten sports, days, a preferred start (15-minute increments), duration, a maximum whole-court quote in the installation currency, favourite-venues-only and desired activity types. Empty fields retain existing routine inference. The first offered selected sport precedes history on Home, Play and Games, but an explicit URL choice still wins. Court suggestions use actual availability and the agenda, and respect the maximum quote; game suggestions use the selected days/start and explicit duration, existing eligibility and blocks. Favourite-only filters historical routine venues using the existing visible favourites, rather than creating a new favourites system. Learning and competitive shortcuts are discovery links, not availability or eligibility promises; no automatic filter on ordinary discovery or competition matching. Disabling personalised suggestions hides routine and learning suggestions and post-session follow-ups, and suppresses history-based default sports; booking/arrival, manually saved shortcuts, favourites and explicit filters remain. The preference record is included in account export and cascades on account deletion. No marketing opt-in or new tracking. Check migration numbering against unmerged work and test account isolation, opt-out, explicit URLs, missing offerings, locale, quote boundaries and storefront behaviour.


### Starter opportunities (UX-021)

On marketplace Home and Play the existing private Your Usual request can additionally show a starter preview when there is no concrete historical court/game match. No booking history is necessary: explicit sports (up to two) take precedence, or visible saved venues supply sports if none were selected. If neither is present, prompt to set preferences. A bounded public-venue sample prefers saved favourites (at most six venues per sport); favourite-only is strict, and no location is inferred. Court options use the actual availability engine, preferred weekdays, ±60-minute start window if set, selected length or an explicitly labelled 60-minute default, whole-court quote cap, and the account agenda. No per-place, game-priced or provisional-lane court options. Open games use existing capacity, eligibility, pending-move and blocking checks. Class previews are scheduled, not full, unrestricted age/gender, not in student priority windows, and agenda-compatible. Class enrolment rules still apply. At most one court, game and class; bounded to three court date probes per sport within 14 days, 24 game/class rows per sport and three game eligibility checks. Favourite-only never widens; no near-me claim, no automatic join/hold, no new storage. No match means none found in this bounded preview, not an exhaustive search; ordinary discovery and settings links remain available. Failed agenda or read is unavailable, not a claim of no availability. Validate SQL/migration, account isolation, quote boundaries, date/time zones, favourites, age/priority/blocks and responsive presentation before deployment.


### Player journey consolidation (UX-022)

Home keeps its search first and the upcoming-session card immediately below it, with optional preferences collapsed, account links later, and past-session suggestions subordinate to upcoming activity. Play keeps shared opponent links, arrival and outstanding tasks ahead of mode discovery; exact already-promoted non-actionable rows are hidden, never payment/deadline/move or named family tasks. The exact hosted-game rebooking duplicate is removed when a recent follow-up exists. Optional routine/starter previews on Play load on first expansion only; Home remains proactive. Classes keeps its upcoming learning first but moves filters before secondary discovery and saved coaches below class results; Search and Classes suppress exact duplicate cross-mode links already present in recovery. Marketplace My Booking is for bookings, entry and lookup, not a duplicate routine feed; storefront behaviour is retained. Existing session identity requests remain shared by the signed-in helper. Routine reads now apply live listing, access and blocked-number checks; named participant bookings are excluded from history. No migration or new recommendation engine.

Release gate for stacked PRs #57–72 (not executed in this review):

- P0: apply all migrations on fresh and upgraded PostgreSQL and PGlite; check migration conflicts and SQL compatibility. Typecheck, lint, run full regression suites. Verify account/session isolation, store/marketplace boundaries, signed-link access, check-in and lane privacy, blocked games and account export/deletion.
- P0: browser journeys from sign-in and deep links: newcomer, regular player, guardian, host, competitor, learner, guest and storefront; cancel/move/no-show, unpaid hold, expired and already-reviewed cases. Explicit URL/filter choices must win over inferred preferences; opt-out must hide only suggestions, never bookings or arrival.
- P1: 320/375/768/desktop layouts in all four locales; keyboard navigation, focus, loading/error/empty states, anchored links and back navigation. Check that an exact duplicate is removed only when its replacement is present. Confirm the Play disclosure makes no routine request until expanded and only one per mounted visit. Test search recovery retains party size and filters.
- P1: measure query counts and p50/p95 response times with seeded many-venue data, especially agenda + availability on Home and Play. Compare before/after; do not treat bounded scans or deferred browser fetches as measured speed improvements. Review the routine fallback (up to 15 dates per usual venue), public list sampling and class eligibility at enrolment.
- P2: review recommendation ranking, opt-out behaviour across navigation and preference reset; verify translations with native readers. No deployment until release gate passes.

### Shared arrival map (UX-023, draft)

Reuse the existing Leaflet pin map, with numbered venue, parking and entrance pins and Google Maps, Apple Maps and Waze handoffs to the exact selected point. Public venue pages keep a map; eligible My Booking and Home/Play arrivals load the map only on request. Managers may tap/drag a parking or entrance marker, clear it, or type coordinates; the existing manager-only PATCH, country checks and arrival record remain authoritative. Tile requests should expose only the site origin, not booking paths or proof; verify this in a real browser. No new package, paid service or migration. Do not treat this as a geocoder/Places migration. The separate earlier PR #25 has up to six points and confirmation-return guidance; reconcile its `arrival` column with `arrival_details` before merging both stacks, preserving existing notes and destinations and avoiding two editors. Public OSM tile service capacity and terms require deployment review; no live parking, routes or ETA are claimed. Run typecheck, lint, targeted map and arrival tests, migration/tenant verification and four-language mobile/browser tests before release.


### Canonical multi-destination arrival guidance (UX-024)
The existing `arrival_details` record is the canonical storage, with optional general note, structured guidance and up to six ordered parking, entrance or drop-off points. Each point supports venue-authored names, instructions and optional paired coordinates. The single manager editor projects older parking/entrance names and pins into this list and writes only the canonical representation on save. Older records continue to render; no new schema migration is required in this stack. The existing venue-only PATCH and country validation apply to every pin; duplicate exact points are rejected. Public venue, My Booking, Home, Play and verified successful court payment returns use shared guidance/map components. No access entitlement is implied.

Independent PR #25 used an `arrival` column (0415) and its own editor/renderer. Its note/points payload is accepted by the canonical parser, but do **not** merge its arrival column, editor or arrival-only API/store changes independently. Port its non-arrival search/replacement features separately and retain this stack's payment-return integration. If 0415 has been deployed elsewhere, reconcile data explicitly before removing that column: validate both records, preserve general fields, flag conflicting or over-six-point merges for manual review. No silent overwrite or destructive migration. The independent branch has not been merged by this PR.
