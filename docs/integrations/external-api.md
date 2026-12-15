# Public API, webhooks and Reserve with Google

The key-authenticated API and signed webhooks for a venue's own systems, and the Reserve with Google feeds.
The same keys also connect an AI assistant through the [MCP server](mcp.md), which runs this API's code for
reading, booking and cancelling, and hides customers' personal data unless the venue turns it on.

## Public API and webhooks

For a venue's own systems: a screen at the desk, its own website, a door or
accounting system (`src/lib/api-keys.ts`, `src/lib/public-api.ts`,
`src/lib/webhooks.ts`, migration 0063). Managers set them up under *Venues &
staff → API and webhooks*, which warns that a key sees customers' names and
numbers and a write key can book and cancel.

**Keys.** Each key is for one venue, *availability only*, *occupancy only*, *read only*, *read and
write*, or *for a door or turnstile*, and is shown once when made; only its
SHA-256 is kept. Up to 10 per venue, each revoked at once and for good. The list
shows when each was last used. Calls are limited to 120 a minute per key. A key
*for a door or turnstile* (scope `entry`, its secret starting `ms_e_`) calls the
[entry endpoints](#for-devices) and nothing else, no other key calls them, and it
has a door's budget: 600 a minute per key
([ADR 0090](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md)).
A key for *occupancy only* (scope `occupancy`, its secret starting `ms_o_`) is a lights
controller's: it sees which courts are in use and when, and nobody
([lights and the change feed](#lights-occupancy-the-change-feed-and-test-keys)). A *read and write* key may be
made a **test key**, shown as one in the list: what it books is a test booking
([below](#lights-occupancy-the-change-feed-and-test-keys)).

**Described in OpenAPI 3.1** in [`openapi.yaml`](openapi.yaml): every `/api/v1` route,
its parameters, the scope it needs and its answer's shape, and the webhook event.
`tests/openapi.test.ts` checks that every route under `src/app/api/v1` and each of its
methods is in it, with the scope the route asks for, and nothing more.

**Rotating without stopping a device** (the team's decision of 22 November 2026,
migration 0368, [ADR 0064](../architecture/decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md#amendment-22-november-2026-the-teams-decision-migration-0368-devices-keep-working)).
*Rotate* gives a key a new secret, shown once, keeping its name, reach and id;
**the old key keeps working for 24 hours**, so a door or lights controller can be
changed over, and then stops by itself. The list says until when, by the old key's
first characters, beside **Stop the old one now**, which ends it at once (a leaked
key: rotate, then stop the old one; the route also takes `now: true` to do both in
one step). A webhook address's signing secret rotates the same way: for 24 hours
each message carries a second signature made with the old secret (below), until
stopped. Only one old key or secret is kept: rotating again within the day ends the
first. A key or address whose owner no longer manages the venue gets no overlap,
since its secret was theirs; a revoked key's old key stops with it. Each rotation and
each early stop is in the activity log (`integration.changed`).

**Whose a key or an address is** ([ADR 0064](../architecture/decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md),
migration 0312, `src/lib/credential-owners.ts`). Made by a manager, a key or a webhook
address is **that person's** unless *The venue's own* is ticked, which the screen
does by default (the team's decision of 22 November 2026; the manager unticks it to
make it their own; a request to the integrations route without `ownership` is still
the maker's). A person's works only
while its owner is the platform owner, a manager of the venue's business or a manager
(not front desk) of that branch, **read again on every request**: remove the person,
make them front desk, move them to another venue or take the venue out of their
business and it stops at that request (`401`, no secret anywhere), with the log saying
which stopped and why (`integration.changed`, and the account's removal says how many).
A **venue's** key or address does not depend on whoever made it: it keeps working
when they leave, is listed as the venue's with who made it, and a manager can *Take it
over*, *Make it the venue's* or **Rotate** it (a new key, or a new signing secret, shown
once, the old one kept for 24 hours as above), each on the record. A stopped one is never brought
back by handing it over, since its secret was the owner's: it is rotated. Keys and
addresses from before ownership was recorded are the venue's, so nothing in use
stopped when this was built; the removal of a person says how many the venue's keys and
addresses they made keep working, to rotate any that should not. A webhook queued
before its owner left is not sent after. While the venue (or its whole business) is
suspended, a key **reads but does not write**, through the API and the MCP server's
tools (`403` on a write); a person's key at a venue moved to another business stops.

**API** (`/api/v1`, header `Authorization: Bearer <key>`, JSON):

| Call | Scope | What |
| --- | --- | --- |
| `GET /venue` | read | The venue, its hours and courts with rates; a court taking entries with no set time also says so (`entry`: its walk-in `price`, `maxStayMinutes`, `selfCheckIn`; [entry](../features/venue-operations.md#entry-with-no-set-time)). Each court says which courts share its floor (`sharesFloorWith`: every court a booking of it takes too, and is taken by; `parts` and `partOf`: [courts that share a floor](../features/booking.md#courts-that-share-a-floor)) and whether it may be used with nobody on the counter (`unmanned`); the venue says when somebody is on the counter (`staffedFromMin`, `staffedToMin`, minutes of the business day as the venue stores them since migration 0365: both null always staffed, equal never, a start after the end across midnight) and whether it has any time outside that (`unstaffedHours`; [unstaffed hours](../features/venue-operations.md#resources-nobody-is-standing-next-to)). Read only: letting people in is the entry endpoints' (below), with a door's own key |
| `GET /availability?date=&sport=` | read | Each court's day: when a booking may start and for how long (`starts`, `policy`; a start lists the `lengths` that fit where not every one up to its longest does, as when joining a session on a facility turned over whole), and the day in columns with price, free, partly held or held (`slots`, `grid`) |
| `GET /bookings?from=&to=` | occupancy | Bookings in up to 31 days, cancelled ones too, a page at a time (see below): `limit`, `after`, `courtId`, `status`. An occupancy key gets each without anything personal (see [below](#lights-occupancy-the-change-feed-and-test-keys)) |
| `GET /bookings/<code>` | read | One booking |
| `POST /bookings` | write | `{ courtId, date, start, end, name, phone, email?, players?, participantIds?, customerTakesPart?, concessionId?, placeConcessions?, promoCode? }` (or `minutes` for `end`; or `hours`, the board's column starts, as before; on a court sold by the game, `games` for `end`, held for the venue's estimate of them and the `players`, `GAMES_NEEDED` for a time there, `GAMES_NOT_HERE` for games elsewhere: [by the game](../features/booking.md#by-the-game-and-a-lane-given-on-arrival)): books it unpaid; the booking answers `games`, and where its lane is given on arrival `laneOnArrival: true` with `laneProvisional` until it is checked in (the venue's own system sees the lane held, `courtId`; the customer is not told it); the customer gets the usual confirmation. `players` is how many places it takes on a resource with places (or how many play on a court priced per player), up to the most the venue lets one booking take (`PLAYERS_RANGE` past it). `participantIds`: for people other than the customer (see below). Discounts and the number's checks: see below |
| `POST /bookings/<code>/cancel` | write | Cancels as staff would; the customer is told |
| `GET /bookings/<code>/withdraw` | read | Who is on the booking and whether each can be taken off now, with what it would do (see below) |
| `POST /bookings/<code>/withdraw` | write | `{ placeId \| participantId \| customer: true \| unnamed: n, reason? }`: takes one person (or places nobody is named on) off, the others staying booked, as the counter does (see below) |
| `GET /waitlist?date=` | read | The venue's waiting lists that day: court time on its resources and its classes, each entry with who made it (`madeBy`); never an offer's token |
| `POST /waitlist` | write | `{ courtId, date, start, end }` or `{ classId }`, with `name, phone, email?, participantIds?, customerTakesPart?, confirmWho?, locale?`: queues somebody for taken time or a full class, as the counter does (see below) |
| `DELETE /waitlist` | write | `{ entryId }`: takes off an entry the venue made (at its counter or through its API); one its customer made online is theirs to leave (409) |
| `GET /occupancy?from=&to=` | occupancy | What else holds the courts in up to 31 of the venue's days (classes, blocks, outages, a competition's held time), never who, a page at a time: `limit`, `after`, `courtId` ([below](#lights-occupancy-the-change-feed-and-test-keys)) |
| `GET /changes?after=` | occupancy | The events the webhooks send, in order, after a cursor, kept 7 days (410 past that): `{ events, next, more }`, `limit` ([below](#lights-occupancy-the-change-feed-and-test-keys)) |
| `POST /entry/check` | entry | `{ credential, door?, record? }`: may this person come in now, at this door? `{ allow, reason, until?, name?, recorded? }` ([for devices](#for-devices)) |
| `POST /entry/exit` | entry | `{ credential, door? }`: they went out; their open entry closes. Always `{ allow: true, reason }` |

Times of day are minutes from the venue's midnight on the booking's date
(`1087` is 18:07; past `1440` is after midnight) or `"HH:MM"`. A booking must
keep to the court's booking rules (start times, lengths, notice), as on the
venue's page; the refusal says which rule. A booking reads `{ code, status,
paymentStatus, date, startMin, endMin, startsAt, endsAt, startHour, endHour,
courtId, courtName, sport, name, phone, email, totalPrice, paidByOthers,
depositPaid, coachId, noShow, arrivedAt, createdAt, players }`: `startsAt` and `endsAt` are the
moments themselves (ISO 8601, UTC); `startHour` and `endHour` are the same
times in hours, kept for clients written before minutes. A key only ever
sees its own venue: another venue's court or booking is *not found*.

Every booking also reads `holdUntil` and `test` (added 2026-11-22; additive).
`holdUntil` (ISO 8601, UTC) is set while the booking is **only held**: made online
at a venue that asks for payment to hold it and not yet paid. A held booking **may
lapse**: if it is still unpaid at that moment it is let go, and then reads, and is
sent by webhook, as `cancelled` (`booking.cancelled`); paid, it arrives as
`booking.paid` and `holdUntil` is null. Null means firm: paid, made at the counter or
through a key, or at a venue that takes bookings on trust
([paying online to hold](../features/payments-and-credit.md#paying-online-to-hold-a-booking)).
`test` is true for a test booking, made while the venue was not yet live: it holds
its court, but it is not the venue's trade
([test bookings](../product/marketplace.md#test-bookings-before-going-live)).
`sport` is what was booked: on a court offering several activities, the one this
booking is for (before 22 November 2026 the API gave the court's first activity
there, while webhooks gave the booked one; both now give the booked one).

**Bookings a page at a time** (added 2026-11-22; additive: a request without the
new parameters answers as before, the same `bookings` array, up to 1000). `GET
/bookings` answers `{ bookings, next }`, in date, start and booking order.
`limit` is 1 to 1000 (1000 when not given); where more bookings remain, `next` is
a string to send back as `after` for the page after, and on the last page it is
`null`, so a caller never misses a booking silently past the thousandth. The page
goes on after the booking `next` names, so a booking made or moved between two
pages makes the next page neither skip nor repeat one that stayed where it was.
`courtId` (one of the venue's; another venue's is *not found*) and `status`
(`confirmed` or `cancelled`) narrow it. A bad `limit`, `after` or `status` is
refused (400). A page is read in the same few queries however many it holds
(`bookingsPage` in `src/lib/public-api.ts`). The MCP server's `my_bookings` still
reads the first 1000 ([known limitations](../roadmap/known-limitations.md)).

**Booking for somebody else** (added 2026-10-26; additive, nothing existing
changed, so not versioned). `participantIds` books for people other than the
customer, a child most often, and `customerTakesPart: true` gives the
customer a place too ([booking for somebody else](../features/booking.md#booking-for-somebody-else)).
Each takes a place and is checked on their own sign-offs, certifications and
approvals, as the venue's own staff would check them. What a key can do is
bounded so that it never stands in for a guardian:

- Only participants the venue already knows (added at its counter, or with a
  booking, application, sign-off, induction, waiver, concession proof,
  membership or pass there or at another branch of its business; see
  [privacy](../architecture/privacy.md)); anybody else is *not found* (404). A key creates
  no participant and reaches no other venue's.
- `phone` must be a live guardian's of every participant named (their
  account's number, or the number staff recorded with the guardian's
  declaration): the booking is made with, and told to, somebody who acts for
  them. Otherwise `PBK_NOT_GUARDIAN` (409).
- Where the venue has a waiver, the guardian's agreement to it for each
  participant must already be on record: a key cannot give it
  (`WAIVER_NEEDED`, 409). A missing sign-off or approval is refused as for
  any booking (`SIGN_OFF_NEEDED`, `CERTIFICATION_NEEDED`); eligibility is the
  participant's own, never the customer's or anybody else's. So is a
  membership: at a members-only venue, a participant taking a place on a
  shared session needs their own membership, or a family membership naming
  them, valid on the session's date (`ENT_MEMBERS_PLACE`, 409, `vars.name`;
  `MV6_ENDS_BEFORE` with `vars.until` where theirs ends before it; the
  customer's own place likewise, `MV6_OWN_ENDS_BEFORE` or
  `MV6_OWN_NOT_MEMBER`, by the number given;
  [who a venue is for](../features/booking.md#who-a-venue-is-for-public-members-only-private)).
- The booking is recorded as made by the venue's system: in each
  participant's history as the key (`API key <id>`), and on each place.

**Discounts and the number** (added 2026-10-27; additive: a request
without the new fields books as before, at the same price). A booking
through the API takes the discounts the booking form and the counter take,
through the same function, so the same request gives the same price
([discounts together](../features/pricing.md#discounts-together)):

- `concessionId`: one of the venue's concessions for the whole booking (or
  the only place on it), on the venue's word as its counter takes it: the
  booking says what proof to bring, and staff look at it when the person
  arrives.
- `placeConcessions`: `[{ participantId, concessionId }]`, one person's own
  concession on their place (`participantId: null` for the customer's), on a
  booking priced by the place.
- `promoCode`: a code, as a customer would type it.
- `expectedTotal`: the price the system was quoted, in whole cents (`400` for anything else). Where the booking now costs another price (a rate edit, a code that ran out, a lapsed membership) it is refused with `409 PRICE_CHANGED` (`vars.amount`, `vars.cents`: the price now) and nothing is kept ([ADR 0054](../architecture/decisions/0054-money-paid-never-above-price-and-no-silent-price.md)).

They go on in the one order (concessions, then the code on what is left),
with the venue's rule on discounts together, the same rounding, each place's
share of a code recorded, and the code's limits counting every path's uses.
Each is best-effort: one refused leaves the booking standing at the price
before it, and the response says why beside `booking`: `concessionError`
(`{ error, code }`), `promoError` and `promoErrorCode` (`ONE_DISCOUNT`,
`STK_NOT_COMBINABLE`, `PROMO_NOT_LAST_MINUTE`, `PROMO_YOUR_LIMIT`…), and
`discount`, what the code took off. A code for a first booking only needs a
customer's signed-in account, so a key's booking is refused it
(`PROMO_FIRST_TIME_SIGN_IN`). A malformed field is refused whole (400).

The booking is held to the venue's policies as the booking form and the
counter are ([the same policies on every path](../features/booking.md#the-same-policies-on-every-path);
`policyCheck` in `src/lib/limits.ts`), each refusal 409 with nothing booked,
under the booking form's code: the venue open, who may book a members-only
or private venue (the number, on the venue's word, holding a membership or
on the list on every date booked, or each person named where only they take
places: `R9_NOT_MEMBER`, `R9_NOT_LISTED`, `ENT_MEMBERS_PLACE`), the house
rules (`LIMIT_UPCOMING`, `LIMIT_WEEK`, `LIMIT_DAY`, `LIMIT_AHEAD`), the guest
limit (`GUEST_SURGE`), a number the venue refuses (`PHONE_BLOCKED`), no-show
strikes (`STRIKES_COUNTER`), the unpaid-bookings limit (`PHONE_LIMIT_VENUE`,
`PHONE_LIMIT_ALL`), and the customer's own agreement to the venue's waiver
already on record (`WAIVER_NEEDED`), as each participant's is. A key takes no
money, so what online is held until paid and the counter takes payment for
(strikes, the guest limit) is refused; book it at the counter. A key never
overrides the venue's policies: `overridePolicies`, `overrideReason`,
`paidAtCounter` or `override` sent with a booking or a waiting-list entry is
refused (`R9_API_NO_OVERRIDE`, 400), never ignored.

`guestOf` (the host's phone number) books the person as a member's or
resident's guest at a members-only or private venue, as the counter does
([members' and residents' guests](../features/booking.md#members-and-residents-guests-at-the-counter-and-through-the-api)):
the host must be a resident or member on the venue's list for the date
(`GC8_HOST_NOT_FOUND`), and the guest goes on the list as theirs until that
date, counted against the host's guest allowance (`GC8_GUEST_ALLOWANCE`,
`GC8_GUESTS_OFF`, `GC8_GUEST_DAYS`, 409), which a key never goes past. A
number on the list in its own right is booked as itself (`GC8_GUEST_LISTED`);
a public venue has no allowance (`GC8_GUESTS_NOT_HERE`, 400). Bookings made
through a key count towards the limit on online bookings without an account
(`GUEST_SURGE`) as online ones do.

Every booking the API returns (`POST`, `GET /bookings`, `GET /bookings/<code>`)
now also carries `participants`: `[{ participantId, name, customer }]`, each
person taking a place where the booking names somebody other than its
customer (with `customer: true` for the customer taking a place alongside
them), and `[]` for a booking its customer takes alone. Webhooks carry the
same booking, made by the same function (`apiBookingsOf` in `src/lib/public-api.ts`).

**Waiting lists** (added 2026-10-27; additive). A write key queues somebody
who asked the venue's own system for taken court time or a full class, as
its counter does ([at the counter and through the API](../features/booking.md#at-the-counter-and-through-the-api)):
on the venue's word for the name and number, under the same rules as joining
online (a refused number, the house rules, the unpaid-bookings limit, the
court's booking rules, a members' place each participant's own, a women-only
or men-only class said for with `confirmWho: true`, nobody queued twice:
`ALREADY_WAITING`). `participantIds` are bounded as for a booking above:
known to the venue, a live guardian on `phone`, the waiver already agreed.
The entry reads `{ id, classId, courtId, date, start, end, label, name,
phone, status, places, customerTakesPart, participants, madeBy, locale, createdAt }`
with the place in the queue (`position`). When the place frees, the offer
goes to that number and email by the usual messages, in `locale` (English if
not given), and is claimed by its link; the key never sees the offer's
token. The entry is checked again at the offer and the claim as the API
checks a booking: the number's checks above (a number refused since leaves
the queue; the house rules, the unpaid-bookings limit or strikes make it
wait; see [waitlists](../features/booking.md#waitlists)); the booking
claimed from it is made as the API makes one. Each join and removal is in the staff activity log as the key
(`API key <id>`). Another venue's court, class or entry is *not found*.

**Taking one person off a booking** (added 2026-10-28; additive). A write
key does what the venue's counter does
([taking one person off a booking](../features/booking.md#taking-one-person-off-a-booking)),
through the same code: on the counter's terms (up to the end of the
booking, in full, never the customer's late-cancellation share), with the
same refusals (`ENT_WITHDRAW_LESSON`, `_CLASS`, `_GAME`, `_SHARED`,
`_DEPOSIT`, `_PAGE_OPEN`, `_SOLD_WHOLE`, `_ATTENDED`, `_LAST`, `_NOT_ON`,
`_NO_PLACES`, `KIT_STILL_OUT`, `CANCEL_PLAYED`; 409) and the same money: off
what is owed, or back the way it was paid (to credit, owed back on the
online payment and sent now, a credit note on a company or school account,
pass entries back). `GET` answers `options`, each person with `placeId`,
`participantId`, `name`, `who`, `allowed` or `refusal`, and `price`,
`refund`, `kept`, `owedLess`, `units`, `how`, `deposit`; `POST` answers
`booking` (as `GET /bookings/<code>`), `withdrawal` and `refunds`. The
customer (the guardian) is emailed who is off; the participant's history and
the staff activity log (`booking.place_withdrawn`) name the key
(`API key <id>`), and so does the withdrawal's record. Another venue's
booking is *not found*.

A `POST` may carry an `Idempotency-Key` header (1 to 255 printable
characters, a UUID for instance), the only call that takes one: sent again
with the same key (a timeout, a retry), it answers with the withdrawal it
made (`replayed: true`) and takes nobody else off, nor tells anybody again;
the same key on a different request (another booking, somebody else, another
number of places) is refused (422). Without a key, taking a named person off
twice is refused the second time (`ENT_WITHDRAW_NOT_ON`), but `unnamed`
places are taken off again by each request: send a key with those.

**Webhooks.** Up to 5 HTTPS addresses per venue. Each gets a signing secret,
shown once. `booking.created`, `booking.paid`, `booking.changed` (date, time
or court) and `booking.cancelled` are POSTed as `{ id, type, created, test, data: {
booking } }` (`test`, added 2026-11-23, is true for an event about a test booking; one
event has the same `id` at every address and in [the change feed](#lights-occupancy-the-change-feed-and-test-keys)),
and, to an address that asks for them, `booking.arrived`, `booking.no_show` and
`occupancy.*` ([below](#lights-occupancy-the-change-feed-and-test-keys)); the booking **exactly as the API gives it** (`GET /bookings/<code>`:
the exact moments `startsAt` and `endsAt`, `players`, `games`, `participants`,
`holdUntil`, `test`; before 22 November 2026 a webhook's booking lacked these, and
every field it had is still there), found by a sweep each scheduler tick that compares every
booking from yesterday to four months ahead with what was last sent
(`webhook_seen`), so a change is caught however it was made. Bookings already
there when an address is added are not sent.

- **Signature:** `MySenam-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of
  "<t>.<body>" with the secret>`. Check it, and that `t` is recent, before
  trusting a message; use `id` to recognise a repeat. For 24 hours after the
  secret is rotated (unless the old one is stopped) the header carries two:
  `t=<t>,v1=<with the new secret>,v1=<with the old one>`, as Stripe signs while a
  secret rolls. **Accept the message if any `v1` matches your secret**, so a
  receiver keeps working whichever secret it holds during the change; one that
  reads only the first `v1` must change to the new secret at the rotation.
- **Retries:** 1, 2, 4… minutes, at most six hours apart, eight tries. An
  address failing for a day is turned off and the venue's staff are emailed;
  *Turn back on* resumes it. *Send a test* sends a `ping`.
- **Given up on, not lost** ([ADR 0066](../architecture/decisions/0066-operations-hardening-grants-deliveries-leases-and-the-worklist.md)):
  a delivery that used its eight attempts stays in the delivery list, held 30 days
  like any delivery ([retention](../architecture/privacy.md)), with its last status,
  last error, when it was last tried and how many times, shown under its address in
  *Events that could not be delivered* (never the payload, which names the customer).
  A manager of the venue can *Send again* one delivery, or all of an address's (at
  most 50 a time): the **same payload, so the same event `id`**, signed afresh, attempts
  counted from nothing. A receiver can use the `id` to ignore a repeat. Pressing it
  twice, or two managers at once, sends it again once. It is refused while the
  address is turned off (turn it back on first). Each press is in the activity log.
  *Sent* means MySenam made the request and got a 2xx: it never means the receiver
  processed the event. Tested only against a stand-in receiver, never a real one.
  Events missed because the address was off, or for a booking more than two days old or
  further than 120 days ahead when first seen, are still not replayed ([known limitations](../roadmap/known-limitations.md)).
  *Turn back on* resumes it (not one stopped because its owner left: that is rotated).
  *Send a test* sends a `ping`.
- **Only the public internet:** the address must be HTTPS, and a host that
  resolves to a private, loopback, link-local or similar address is refused
  when sending, so a webhook cannot be pointed at the server's own network.
  The check is made by the lookup the connection itself uses, and the
  connection goes to an address that passed it (`pinnedLookup` in
  `src/lib/webhooks.ts`), so a name that answers differently a moment later
  (DNS rebinding) cannot get past it. Redirects are not followed.

## For devices

What a door or lights controller, a turnstile or a screen by the court can rely on.
A venue's own door, turnstile or gate may ask MySenam whether a person may enter now,
and tell it who came and went (the team's decision of 23 November 2026,
[ADR 0090](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md));
everything else is read through an **occupancy** key (a lights controller's: courts and
times, nobody) or a **read** key (the venue's own, so it outlives whoever set it up), and a
webhook address or [the change feed](#lights-occupancy-the-change-feed-and-test-keys).

### Letting people in: the entry endpoints

With a key made *For a door or turnstile* (scope `entry`, under *Venue details → API and webhooks*, the tab the owner and a
business's manager see as *Venues & staff* and *Branches & staff*), that key calls these two and nothing else: no venue, availability,
bookings or MCP tool, and no customer's name, number or email is in any answer. A
read or write key cannot call them (403).

`POST /api/v1/entry/check` with `{ credential, door?, record? }`:

- `credential`: what the device scanned. Either the customer's **personal entry
  code** (`mse_` and 32 characters, the QR on their account page and My Booking:
  [doors and turnstiles](../features/venue-operations.md#doors-and-turnstiles)), or a
  **booking's QR** (its check-in token, 32 hexadecimal characters, or the
  `…/checkin/<token>` address the QR encodes). A booking's six-character code is not
  taken: it is printed on receipts and far easier to guess.
- `door`: the id of the court or resource the device stands at (`GET /venue` as read
  by a read key, or the venue's staff). Given, the answer is for that resource only;
  another venue's resource is `wrong_door`. Left out, any of the venue's resources.
  A key may be made **for one door** (*Which door it is for*, migration
  `0460_entry_key_door.sql`): it then answers for that resource only, a request
  naming no door is that door's, and one naming any other is `wrong_door`, so a key
  copied off one reader lets nobody in anywhere else. A key made for any door answers
  venue-wide, as every entry key did before; give each reader its own key, bound to
  its door.
- `record: true`: an allowed person is let in on the record, as the self check-in
  lets them in: an entry with no set time admitted with the channel `device` (its
  membership's entry, its pass's entry spent), or a booking's arrival recorded as the
  customer's own (`check_ins.source = device`, verified only once staff confirm it).
  The desk and *Here now* see them. Without it the call only asks.

It answers `{ allow, reason, until?, name?, recorded? }`: `until` (ISO 8601, UTC) is
when the entry's longest stay or the booking ends; `name` is the first name and
initial as the public sees a name (`Nur A.`), only when allowed; `recorded`, with
`record`, whether this call let them in (false when they were in already). The
decision is the one the customer letting themself in already gets, through the same
functions, never a second set of rules:

- **On a resource taking entries with no set time:** the self check-in's
  ([letting yourself in](../features/venue-operations.md#entry-with-no-set-time)): their
  own membership that admits there, a pass or day pass of their own, or a travel
  visit; room under the resource's places; the venue's waiver agreed; the activity's
  sign-off; the venue open, the number not refused, who the venue is for; the
  resource letting customers check themselves in; and, at a time nobody is on the
  counter, their induction at the venue.
- **On a booking:** where the door code would be the way in (an unmanned resource, a
  booking the counter is not there for), exactly the door code's checks: everybody
  inducted, the sign-off, not staff-supervised, every place still covered by its
  membership on the date, paid, not flagged, and the check-in window (an hour before
  the start until the end). Where the counter is there, the QR link's: the window and
  the membership on the date. A resource that is not unmanned, at a time nobody is on
  the counter, is the desk's. With the personal entry code, the account's own
  booking whose window is open on that door.
- **Never by the door:** a cancelled booking, a number the venue refuses, a booking
  that names anybody but its customer, a child (no child pass in this version).

| `reason` | Allowed | Means |
| -------- | ------- | ----- |
| `membership`, `pass`, `day_pass`, `travel` | yes | What lets them in on an entry with no set time |
| `booking` | yes | Their booking, now |
| `already_in` | yes | They are in already (back through the door): nothing new recorded |
| `unknown_credential` | no | Not a code or QR MySenam knows: made new since, stopped by erasure, another venue's booking, or nothing at all |
| `wrong_door` | no | Not one of this venue's resources, or the booking is on another |
| `nothing_admits` | no | No membership, pass or booking that lets them in here now: none, ended, suspended, used up |
| `full` | no | The resource's places are taken |
| `waiver_needed` | no | The venue's waiver is not agreed: at the desk or online |
| `sign_off_needed` | no | The activity's sign-off or certification is not in force |
| `induction_needed` | no | Nobody is on the counter and they have not been shown round |
| `unpaid` | no | A booking past the counter's hours not paid: the door is the till |
| `too_early`, `over` | no | Outside the booking's check-in window |
| `cancelled`, `blocked`, `flagged`, `membership_lapsed`, `not_member` | no | The booking was cancelled; the number is refused; staff must look first; a place's membership ended; the venue is for members or a list |
| `suspended` | no | The venue (or its business) is suspended for security: nobody is let in by a door, whatever they hold ([ADR 0105](../architecture/decisions/0105-door-admission-reversal-and-suspension-kinds.md)). A hold for an unpaid invoice or an administrative suspension keeps letting in what people hold |
| `desk_only`, `venue_closed`, `refused` | no | Somebody at the desk lets them in (self check-in off, a child, staff-supervised, a resource not unmanned at an unstaffed time); the venue is not open; anything else |

`POST /api/v1/entry/exit` with `{ credential, door? }`: the person went out. Their
open entries at the venue (on that door, where given) close as left by the door, and a
booking's arrival is marked out, so occupancy is right without waiting for the longest
stay. A door that is not the venue's, or not the one a bound key is for, closes
nothing (`not_in`) rather than the person's entries everywhere; a booking's QR at
another court than the booking's closes nothing (`unknown_credential`). It answers
`{ allow: true, reason }` (`checked_out`, `not_in` or `unknown_credential`): **MySenam
never keeps anybody in**; an exit is the venue's hardware's to open, whatever it
answers or whether it answers, and the call only keeps the count right.

**Failure modes.** The device must **fail closed**: when MySenam cannot be reached, is
slow, or answers anything but `allow: true`, it keeps the door shut, or sends people to
the desk where somebody is on it. **No offline allow-list is offered**: it would put
members' identities and entitlements on a box in the venue, to be kept in step and
wiped, and it could not ask the induction, the waiver or the room. A device that must
work without the internet needs per-person lock credentials, which are
[on the roadmap](../roadmap/roadmap.md), blocked on a vendor. An exit is never kept shut.

**Recorded is not passed.** With `record: true` the person is let in on the record
(a pass's entry spent, a booking's arrival) *before* anybody goes through: a door that
then does not open, a person who turns back, or an answer lost on the way leaves an
entry nobody used. MySenam has no call for a door to say the person did or did not
pass. Staff see a door's entries in *Here now* marked *came in by the door*, and reverse
one the person could not use within 15 minutes from the desk's door events, which gives
back what it spent once ([reversing a door's admission](../features/venue-operations.md#reversing-a-doors-admission));
later, they *Check out* one that is not there. One scan per person: a second scan while in answers
`already_in` with `recorded: false`, never a second entry, and stopping one code from
letting two people in (tailgating, passback) is the hardware's.

**Fast.** The credential is found by **one indexed lookup** (an entry code by its
hash, a booking by its check-in token); the rules then ask their own queries, the same
number however many members, passes or bookings the venue has (about 26 for a member
at one door, counted by `tests/entry-devices.test.ts`). The answer is `Cache-Control:
no-store`. A key has 600 calls a minute (429 past it, with `Retry-After`).

**Logged.** Every answer, allowed or not, is kept with the key, the door, the account's
or booking's id, the reason and whether it recorded an entry (`entry_device_events`),
nothing personal besides; for 180 days, as door codes shown
([privacy](../architecture/privacy.md#doors-and-turnstiles)).

**Tried against no real door.** The endpoints are tested against MySenam's own
functions only; no turnstile, gate or door controller has called them
([feature status](../product/feature-status.md#integrations)). The wiring, the scanner,
tailgating and anti-passback are the venue's hardware and its integrator's.

### Reading what is booked

- **When each court is booked, to the minute.** `GET /bookings` (paged, by
  `courtId`) and every webhook give `startsAt` and `endsAt` as instants (UTC), and
  `status`; `booking.created`, `booking.changed`, `booking.cancelled` and
  `booking.paid` arrive within a scheduler tick or so of the change (found by a sweep,
  not pushed at the moment). Poll `GET /bookings` as well: a webhook can be late,
  retried, or missed while its address was off.
- **Whether a booking is firm.** `holdUntil` set means only held for payment and
  may lapse (then cancelled); `test` marks a test booking; `noShow` is staff's mark
  after the slot; `arrivedAt` says somebody checked in, by any channel.
- **Everything else on a court.** Classes, blocks, outages and a competition's held
  time, with their buffers: `GET /occupancy` and the `occupancy.*` events (below).
- **Which courts share a floor.** `GET /venue`: `sharesFloorWith`, `parts` and
  `partOf`, so the lights over a hall booked whole come on for the courts under it.
- **When the venue is staffed.** `GET /venue`: `staffedFromMin`, `staffedToMin`,
  `unstaffedHours`, and each court's `unmanned`.
- **Keys that do not stop under it.** The venue's own key keeps working when staff
  change; a rotation keeps the old key for 24 hours to change the device over.

What it **cannot** do:

- **Open anything, or give a door code.** MySenam answers; the device opens. The door
  code is still shown to the customer only after the induction, sign-off and payment
  checks ([unstaffed hours and door codes](../features/venue-operations.md#resources-nobody-is-standing-next-to)),
  and the lock stays the source of truth for it.
- **Switch anything.** MySenam sends no command to a device; a lights controller acts
  on what it reads, on its own rules (lights a few minutes before `startsAt`, off on
  `booking.no_show`, for instance). No real controller has been tried against it
  ([roadmap](../roadmap/roadmap.md), [known limitations](../roadmap/known-limitations.md#the-public-api-and-webhooks-for-devices)).
- **Tell of entries with no set time.** Somebody let in on a gym floor or a walk-in
  resource is not an event; only a booking's arrival is (`booking.arrived`).
- **Run without the internet.** Nothing is pushed to a device on the local network:
  a webhook goes only to a public HTTPS address, a device behind a router polls, and a
  door asks each time (above).

### Lights: occupancy, the change feed and test keys

The team's decisions of 23 November 2026, delegated by the owner (migration 0380;
[ADR 0090's amendment](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md#amendment-23-november-2026-lights-the-change-feed-and-test-keys)).
All of it is additive: no field, event or call was renamed or removed.

**Everything that occupies a court reaches a lights controller.** Besides bookings, a
court is held by classes, blocks, outages and a competition's held time (a tournament's,
a competition's, a team league's fixture or a ladder's hold), all as claims
(`src/lib/occupancy.ts`). Each is an **occupancy**: `{ ref, kind, status, courtId,
courtName, startsAt, endsAt, occupiedFrom, occupiedUntil, bufferBeforeMinutes,
bufferAfterMinutes, places, wholeCourt, spans }`. `kind` is `class`, `block`, `outage` or
`competition`; `ref` (`class-12`) is the same on every event about it; `endsAt` is null
for an outage with no last day; `occupiedFrom`/`occupiedUntil` add the operational time
(setting up, cleaning) held around it; `spans` lists each piece where it holds more than
one (an outage's later hours). **Never who**: no class title or instructor, no block's or
outage's reason (staff type names into them), nobody enrolled; enrolments are bookings,
with their own events. A waiting-list offer, a proposed move or an approval request's hold
is not an occupancy: what it becomes, a booking, is.

- `GET /occupancy?from=&to=` (the venue's days, at most 31; `courtId`, `limit` 1 to
  1000, `after` the `next` of the page before) answers `{ occupancy, next }`, ordered by
  each one's first moment in the window, as `GET /bookings` is paged.
- `occupancy.created`, `occupancy.changed` (court, time, buffers or places) and
  `occupancy.cancelled` (cancelled, removed or lapsed; sent as it last was, `status:
  "cancelled"`) as `{ id, type, created, test, data: { occupancy } }`, found by the same
  sweep as bookings, comparing the claims with what was last told (`occupancy_seen`). A
  block staff revise is written again, so it arrives as cancelled and created. One whose
  first claim is more than two days old when first seen is noted, not sent, as a booking
  is.

**Arrivals and no-shows.** `booking.arrived` when somebody checks in on a booking by any
channel (the desk, the QR link, a door), and `booking.no_show` when staff mark it, each with
the booking as the API gives it; the booking reads `arrivedAt` (ISO 8601, UTC; null until
then) beside `noShow`. A booking made and checked in between two sweeps arrives as
`booking.created` then `booking.arrived`. Arrivals made before this was built are not sent.

**Which addresses hear of them.** The five new events go to an address that asks for them:
*Also send arrivals, no-shows and court occupancy*, ticked by default for a new address
(the route's `deviceEvents: false` leaves it off) and **off for every address added
before**, so a receiver written for the four booking events is never sent one it does not
know; a manager ticks it under the address (`deviceEvents` with `id` and `on`, in the
activity log).

**The change feed, for a device that cannot receive webhooks.** `GET /changes?after=`
answers `{ events, next, more }`: the events the webhooks send, **the same `id`, `type`,
`created` and `test`**, in the order they were found, after the cursor (`limit` 1 to 1000,
100 when not given; `more` says another read gives more at once). Every event is in it,
the five new ones too, whether or not the venue has a webhook address (a venue with a
read, write or occupancy key is swept as one with an address is). Without `after` it
answers no events and the cursor of now: read `GET /bookings` and `GET /occupancy` for how
things stand, then follow the changes from there. Events are kept **7 days**; a cursor
given more than 7 days ago is refused `410` (`CURSOR_EXPIRED`, *start again from /bookings
and /occupancy*), since events after it may have gone; a cursor MySenam did not give is
`400`. The log holds nothing personal (`src/lib/api-changes.ts`, `api_changes`): a read or
write key is given each booking event's booking as the API gives it **when read** (so its
state may be later than the event's), an occupancy key what the log keeps. Events are
written one at a time under a lock, so a cursor never skips one committed late.

**An occupancy key sees nobody.** It calls `GET /venue`, `GET /availability`, `GET
/occupancy`, `GET /changes` and `GET /bookings`, where each booking is reduced to `{ ref,
status, paymentStatus, date, startMin, endMin, startsAt, endsAt, courtId, courtName, sport,
players, games?, holdUntil, test, arrivedAt, noShow }` (`ref` is `booking-<id>`): no name,
number, email, code, price or participant, in the feed's booking events too. A booking by
its code, the waiting lists and every write are 403; through the MCP server it reaches what
an availability key does.

**A test key, at a live venue.** A *read and write* key ticked *Test key* (only a write
key may be one) books **test bookings**, as bookings made before going live are
([test bookings](../product/marketplace.md#test-bookings-before-going-live)): marked `test`
as written, **never messaged** (no confirmation, reminder or venue alert: a message about a
test booking is written down as given up, with the reason, never sent), left out of the
reports, cash-up and e-invoices, and listed under test bookings for a manager to clear or
keep. Its webhook events and feed events carry `test: true`. It touches nothing real: it
cancels or takes somebody off only a test booking (`TEST_KEY_REAL_BOOKING`, 409) and
cannot change the waiting lists (`TEST_KEY_NO_WAITLIST`, 409), whose offers are messages
to real people. A payment taken on one at the counter makes it real, as for any test
booking at a live venue. The key list marks it *test key*, and its making is in the
activity log.


### Venue-side multi-brand lighting bridge

**Independent edge service.** `edge/` is a separate Node 22 package and deployment artifact in the same repository. It does not load Next.js or connect to Postgres. The legacy `scripts/iot-bridge.mjs` command remains a compatibility entry point. Home Assistant is optional. New v2 configurations (`edge/config.example.json`) choose Shelly Gen2+ RPC, generic MQTT 5, Modbus TCP, local HTTP/REST, BACnet/IP or Home Assistant per output; no web deployment or extra cloud VM is required. See [edge deployment and adapter contracts](../../edge/README.md). The native adapters are initial implementations, not hardware-certified.

The optional standalone Node 22 process in `edge/src/main.mjs` polls the
venue's existing read-only occupancy API over outbound HTTPS. A local Home
Assistant adapter maps physical lighting circuits to approved `light.*` and
`switch.*` entities; it reads state, sends explicit on/off (never toggle), and
reads state back, waiting a bounded moment for a device that reports late, never
sending the command again. A reported state is not proof of actual illumination.

**Setup (no inbound internet port):**

1. Run Home Assistant and the bridge on a dedicated venue-side host or isolated
   IoT network. Do not expose Home Assistant to the internet. Use a separate,
   non-admin Home Assistant account and long-lived token; its permissions may
   still cover other entities, so dedicate the instance to ordinary court
   lighting rather than sharing it with door, alarm or building-safety controls.
2. Create a venue-owned **occupancy** API key. Copy
   `deploy/iot-bridge.example.json` to a private configuration file. Set
   the actual venue id, HTTPS MySenam origin, local Home Assistant origin
   (HTTP only on loopback, otherwise HTTPS with trusted certificate), and
   map each physical lighting entity to the relevant MySenam court ids.
   Map every whole/part court that uses the same circuit (automatic off is
   refused for incomplete linked-floor mappings); do not use a
   booking-controlled output for walk-in facilities. Create a Home Assistant
   input_boolean override for each circuit. Turning it on pauses automation;
   the bridge never changes this override. Do not share a physical output with
   another controller. Do not put credentials in the JSON or Git.
3. Set environment variables `MYSENAM_IOT_KEY` and `MYSENAM_HA_TOKEN` via a
   protected service environment. Run
   `node scripts/iot-bridge.mjs /path/to/private-config.json --once` to inspect
   the dry-run logs, then run continuously without `--once` to observe a full
   booking cycle. Dry-run is the default. Add `--apply` only after the venue
   approves each mapped lighting circuit. Start with automatic off disabled;
   enable `autoOff: true` individually only after on-site verification.
   Run under a dedicated unprivileged account and restart on failure via the
   local service supervisor. Do not run multiple instances for one circuit.
4. The bridge reads adjacent business days, pages both booking and occupancy
   snapshots, checks the venue id and mapped courts, and uses UTC instants
   with configurable lead/tail minutes. Firm confirmed bookings (including
   unpaid bookings made on trust), active classes and competitions can
   request light. Holds, cancellations, test bookings, no-shows, ordinary
   blocks and outages do not request light. Overlapping sessions keep a
   shared circuit on. Missing/malformed/stale snapshots send no commands
   and clear the empty counter. Each write also checks snapshot age. Off requires two consecutive empty
   successful polls and explicit per-circuit opt-in. Unknown device state
   or override state means no command. Network failure leaves the current
   light state alone; nothing is switched off from a cached schedule, and
   nothing switched on unless a venue commissions the optional on-only
   offline schedule for approved lighting circuits
   ([offline behaviour](../../edge/README.md#loss-of-supervision-and-offline-behaviour),
   [ADR 0107](../architecture/decisions/0107-edge-offline-holds-and-an-on-only-schedule.md)). A
   cloud reply whose HTTP `Date` is more than two minutes from the gateway's
   clock is refused as a clock fault. A session seen in progress keeps its
   circuit from automatic off until its end as seen, even if it is then
   cancelled, marked a no-show or moved, and the gateway remembers it across
   a restart.
   There is no guarantee a cloud booking snapshot and local manual control
   cannot race; physical override, independent safety lighting, staff and
   on-site verification remain necessary.

**Compatibility, not certification:** which equipment Edge drives natively, which
only through Home Assistant or a BMS, and which not at all is listed once, in
[Edge's hardware compatibility](../../edge/README.md#hardware-compatibility).

No native vendor-cloud clients, device discovery in MySenam, lock/PIN
provisioning, entry relay actuation, direct HVAC equipment control, power metering, emergency lighting,
fire systems, gate/turnstile control or remote firmware updates are provided by
this bridge. Do not connect them to switch entities on this controller.
Commercial lighting circuits require qualified electrical installation and
appropriately rated contactors and manual controls. The separate entry API
remains the only MySenam authorization path for integrators; egress must
never depend on it. No live vendor hardware has been verified. The stand-in
tests in `tests/iot-bridge.test.ts` and the Edge package's own tests (run by
`tests/edge-package.test.ts`) cover the polling and adapter rules; real-hardware
commissioning remains outstanding.


### Local entry client (edge)

The edge package has one optional client of the entry endpoints for a venue's
access integrator: [the local entry client](../../edge/README.md#local-entry-client),
with its own entry key (bound to its door) and a fixed door. *Observe* asks without
recording and never grants (a supervised preview); *admit* records and returns a
two-second decision, never an unlock command. It operates no lock, keeps no
credentials and never follows a scanned address. What is needed before a real lock,
turnstile or access-control system is
[listed there](../../edge/README.md#before-a-real-lock-turnstile-or-access-control-system).

### Booking-driven HVAC demand

The edge can request cooling from an engineer-approved BACnet/IP BMS
demand point for shared booked-court zones, with independent acceptance
feedback, override, pre/post-cooling windows and conservative demand dwell.
No direct compressor, setpoint or ventilation control. Hardware protections
and local loss-of-supervision policies remain with the BMS. Automatic
withdrawal and HVAC apply mode are separately opt-in. See
[HVAC commissioning](../../edge/README.md#booking-driven-hvac-demand).

### Native BACnet/IP lighting demand

A bounded direct-unicast adapter reads device identity, binary inputs and
binary demand values. Only approved non-commandable Binary Value lighting
demand points are writable; priority-array and relinquish-default must be
absent, with independent manual override, physical feedback and BMS-owned
safety/loss-of-supervision controls. Traditional BACnet/IP requires isolation.
See [BACnet commissioning](../../edge/README.md#bacnetip-lighting-demand).
No general BMS writes, discovery, routing, BACnet/SC or certification.

### Configurable local HTTP/REST lighting APIs

The optional local REST adapter uses fixed private IPv4 endpoints, strict
JSON identity and state mappings, a separate override and explicit PUT/POST
lighting commands. Bearer credentials require trusted HTTPS; HTTP is
unauthenticated on an approved isolated network only. No arbitrary request
executor, vendor cloud integration or physical certification. See
[local REST commissioning](../../edge/README.md#local-httprest-lighting-apis)
for the exact supported mapping and constraints.

### Native industrial lighting via Modbus TCP

The edge service supports the narrow ordinary-lighting Modbus TCP adapter
([commissioning and address mapping](../../edge/README.md#modbus-tcp-including-a-tcp-to-rtu-gateway)).
It uses explicit unicast unit, coil, separate actual-state feedback and
override input addresses on a private isolated network. Native TCP-to-RTU
protocol gateways can reach serial equipment; raw serial and raw RTU-over-TCP
are not implemented. No arbitrary register writes or device discovery.
Traditional Modbus has no authentication/encryption, and commissioning
must validate the manufacturer's mappings and hardware independently.
Physical hardware and conformance tests remain outstanding.

### Guided local gateway setup

Use the [edge commissioning guide](../../edge/README.md#guided-local-setup).
The installer provides a dedicated occupancy key through the protected local
environment, confirms the trusted cloud origin and expected venue, maps
explicit known devices to the authenticated court list, and saves a new private
v2 config. The local read-only check validates the schedule and reads output
and override states, but never writes a relay or enables automation. Automatic
off is disabled in generated configurations. No subnet discovery, pairing token,
remote provisioning, device credentials stored in cloud, or certification.

### Gateway credentials

A manager adds a gateway under *Venues & staff → API and webhooks → Gateways*
([ADR 0106](../architecture/decisions/0106-gateway-scoped-credentials.md);
`src/lib/venue-gateways.ts`, `POST /api/admin/gateways`): a name (where it is) and only
what it needs, each its own key shown once:

| Capability | Key | Reaches |
|---|---|---|
| Read occupancy | `ms_o_…`, for the courts ticked | `GET /venue`, `/bookings`, `/occupancy`, `/changes`, each with those courts only (another court is `404`); not `/availability`, MCP or anything else |
| Report health | `ms_h_…` (scope `health`) | `POST /edge/heartbeat` only; reads nothing |
| Let people in | `ms_e_…`, bound to one door | `POST /entry/check` and `/entry/exit` for that door |

**The contract a gateway follows.** It calls out over HTTPS with
`Authorization: Bearer <key>`, one key per job: never one key for two jobs, and no
port is opened on the venue's network; MySenam sends no command, only answers. A key
answers `401` once revoked or its gateway decommissioned, and `403` when used for
something it is not for: either means stop and ask for a new key, never retry with
another. Keys are rotated one at a time (the old one works for 24 hours, or stops at
once when asked) with *Rotate* on the gateway; *Revoke* stops one key; *Decommission*
stops every key the gateway holds, at once, and removes its health. Each key is listed
by prefix, capability, courts or door and last use; every change is in the activity
log. A gateway's key is the venue's, never reassigned to a person, and does not count
against the venue's ten keys (20 gateways at most).

**Venue-wide keys made before** (an occupancy key, or an entry key for any door) keep
working and are marked *broad* on the key list, the gateways list and the health list,
with a note to replace them with a gateway's own keys (known limitation B193).

**MySenam Edge** uses a gateway's keys one per job: the occupancy key for its reads,
the health key for its heartbeat and the entry key in its separate door client, and
still accepts a single venue-wide occupancy key for reads and health
([Edge's keys](../../edge/README.md#mysenam-keys)).

### Edge gateway monitoring

A gateway made with *Report health* has its own health key, listed from the start as
waiting for its first report. A venue-wide occupancy key made before can still be
registered for monitoring under API and webhooks (listed as broad). A v2 edge configuration with `reportHealth: true` posts its latest cycle to `POST /api/v1/edge/heartbeat`, with the gateway's health key (`MYSENAM_HEALTH_KEY`, required when its configuration says `credentials: "gateway"`) or else its occupancy key, and reads occupancy with its occupancy key only ([Edge's keys](../../edge/README.md#mysenam-keys)). Only a gateway's health key or a registered venue-wide occupancy key is accepted (a gateway's occupancy key is not); the key determines the venue and gateway, not the body. Rotation/revocation follow the existing key rules. Suspended venues and personal or revoked keys cannot report. Unregistering deletes the latest report but does not revoke the key or stop local automation.

Body (maximum 8192 bytes): `{ version, mode, pollSeconds, snapshot, circuits }`. Version is numeric semver, mode `dry_run` or `apply`, pollSeconds 15–300, snapshot `ok` or `unavailable`, and 1–64 distinct opaque circuit IDs (lowercase letters, digits, underscore/hyphen, start with letter, up to 48 characters) with states `checked`, `override`, `fault` or `not_checked`. Unavailable snapshots report only not_checked. Extra fields are refused; no addresses, tokens, customer data or arbitrary diagnostics are collected. One latest report per registered key, server receipt time, at most one update every ten seconds (429 otherwise), deleted on unregister or key deletion. Returns only `{ ok: true }`, no instructions or configuration. A missed report does not affect local automation.

The manager sees waiting, reporting, degraded, no recent report (after max(120, three polling intervals plus 60) seconds), or disabled, and the last report's mode/version/circuit checks. Polling the dashboard every 30 seconds refreshes the view. These are self-reported checks, not proof of connectivity to every device, light output or physical safety. No commands, fleet updates, alert delivery, historical telemetry or new cloud service. Registration and removal use existing staff activity logging. Runtime and hardware checks outstanding.

## Reserve with Google (readiness only)

Google's Reserve with Google puts a *Book* button on a venue's Google listing,
for booking platforms accepted as Actions Center partners. Being listed needs
three things: partner approval, feeds uploaded on Google's schedule, and a
real-time *Booking Server* Google calls to check and make bookings.

What is here is the second, as a draft (`src/lib/google-feeds.ts`): the
merchant, service and availability feeds, shaped after the Actions Center
feed specification, for venues that ticked *Include this venue in the feeds*
(off by default) and are live and public. A service is one sport for an hour
at one venue for the length its booking rules offer first,
priced from its cheapest off-peak court; availability is how many of that
sport's courts may start such a booking at each allowed start, for 14 days. Platform
owners download them from the same panel. The field names should be checked
against Google's current specification during onboarding. **Not built:** the
Booking Server API, and uploading the feeds.
