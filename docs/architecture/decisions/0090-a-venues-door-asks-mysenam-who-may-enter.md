# ADR 0090: A venue's own door asks MySenam who may enter, by the rules the customer already meets

- **Status:** current. The owner delegated the decision to the team, which decided on 2026-11-23 that **a venue's own door,
  turnstile or gate may ask MySenam whether a person may enter now, and tell it who came and went.** Migration
  `0372_entry_devices.sql`. How a device calls it is in [for devices](../../integrations/external-api.md#for-devices); what a
  venue and a customer see is in [doors and turnstiles](../../features/venue-operations.md#doors-and-turnstiles).
  Amended the same day for lights, a change feed, arrivals and test keys ([below](#amendment-23-november-2026-lights-the-change-feed-and-test-keys)).
- **Context:** until now no call said whether a person may be let in, and nobody was checked in or out through the API
  ([known limitations](../../roadmap/known-limitations.md#the-public-api-and-webhooks-for-devices)). A door controller that
  read bookings and opened for each would skip the induction, sign-off, waiver and payment checks the door code and the self
  check-in make; a 24-hour gym had to hand its door code out some other way; and the longest stay was the only thing that
  ever took somebody out of the count. Turnstiles were deferred as a hardware decision for each venue
  ([roadmap](../../roadmap/roadmap.md)). Venues buy the hardware; what they need from MySenam is the answer.

## Decision

- **The device asks; MySenam answers; the device opens.** MySenam sends no command and opens nothing. A venue's own device
  calls `POST /api/v1/entry/check` with what it scanned and, if it wants the person let in on the record, `record: true`;
  `POST /api/v1/entry/exit` when they leave. The lock or turnstile stays the venue's and its integrator's.
- **A key that can do nothing else.** A key made *For a door or turnstile* (scope `entry`) calls the two entry endpoints and
  nothing else: no venue, availability or bookings, no MCP tool. No other key, read or write, calls them. It is the venue's
  own by default, rotates with a day's overlap as any key does, and has its own budget (600 a minute per key, against 120
  for the other keys), since a busy gym's doors at opening ask often.
- **One set of rules.** The answer is exactly the one the customer letting themself in already gets, through the same
  functions, never a second copy: on a resource taking entries with no set time, the self check-in's (`entryDecision` and
  `admitEntry` in `src/lib/entries.ts`, the channel `device`): a membership, pass, day pass or travel visit of their own,
  room, the waiver, the activity's sign-off, the venue open, the number not refused, who the venue is for, and the resource
  letting customers check themselves in; on a booking, the door code's checks where the door code would be the way in
  (`unstaffedDoorRefusal`: unmanned, induction, sign-off, supervised, membership on the date, paid, the window) and the QR
  link's where the counter is (`ownArrivalRefusal`: the window, membership on the date). Somebody already in is let through
  again; a cancelled booking and a refused number never.
- **The induction, when nobody is on the counter.** A customer letting themself in on a resource taking entries, by the
  check-in page or a door, at a time the venue is not staffed, must have been inducted at that venue, as the door code has
  always asked (`NBK_INDUCTION`). It is in the one shared function, so the page and the door agree; the desk is somebody
  standing there and is not asked. This settles the question the persona review of 22 November 2026 left for the owner.
- **What a person shows.** Their **personal entry code**: one random token per account, kept as a hash with a sealed copy so
  the account can show it again (as the calendar feed's address is), shown on the account page and My Booking as a QR code
  only where a venue's door takes it (a membership or pass at a venue with a door key, or a booking there today); *Make a
  new code* stops the old one at once; erasure deletes it. Or a **booking's QR**, the check-in token the confirmation already
  shows. A booking's six-character code is not a credential: it is printed on receipts and far easier to guess.
- **Children at the desk.** No child pass in this version: the code is the account holder's own, never offered to the login
  of somebody an adult acts for, and a booking that names anybody but its customer is the desk's. A child's name is never in
  an answer.
- **Nothing personal to the device.** An answer is allowed or not, a reason code, until when, and, when allowed, the
  first name and initial as the public sees a name. Never a number, an email, a full name or what a refusal was about beyond
  its code. Every answer is logged with the key, the door, the account's or booking's id and the reason, and nothing else,
  and kept as long as door codes shown are (180 days).
- **Fail closed, online only.** There is no offline allow-list: it would put members' identities and entitlements on a box
  in the venue, to be kept in step and wiped. A device that cannot reach MySenam refuses, or sends people to the desk; an
  exit is always let out. The answer is one indexed lookup to find the credential, then the rules' own queries, the same
  however many members the venue has (about 26 for a member at one door, counted by a test).

## Consequences

- A 24-hour gym can let its members in by a turnstile with the induction, waiver and membership checks MySenam already
  makes, and see them in *Here now*; occupancy drops when they leave by the exit, not only at the longest stay.
- A door's arrival on a booking is the customer's own (`check_ins.source = device`): counted for the headcount, verified
  attendance only once staff confirm it, and a reason the customer cannot cancel online while the court is in use
  ([ADR 0058](0058-safety-and-access-after-a-booking-is-made.md), [ADR 0069](0069-the-terms-a-booking-was-sold-on-govern-it-arrival-goes-to-staff-and-edits-meet-bookings-in-one-transaction.md)).
- The venue's hardware, its wiring, tailgating and anti-passback are the venue's and its integrator's; no real door or
  turnstile has been tried against the API ([feature status](../../product/feature-status.md#integrations)).
- Self check-in on an entry resource now asks the induction when nobody is on the counter; a venue that left its counter
  hours unset (always staffed) sees no change.
- Per-person credentials pushed into a smart lock (TTLock, Igloohome) stay a separate, blocked
  [roadmap](../../roadmap/roadmap.md) row: they work offline, which this deliberately does not.

## Amendment (23 November 2026): lights, the change feed and test keys

The owner delegated five further decisions about devices to the team, which took them on 2026-11-23 (migration
`0380_devices_occupancy_changes_and_test_keys.sql`; how a device uses them is in
[lights, the change feed and test keys](../../integrations/external-api.md#lights-occupancy-the-change-feed-and-test-keys)).

- **Context:** a lights controller saw only bookings, so a class, a block, an outage or a tournament's court time left the
  lights off; it could not tell an arrival or a no-show; a device behind a router, which cannot receive a webhook, had to poll
  `GET /bookings` and diff it; an integrator trying a live venue's API made real bookings that messaged real numbers; and the
  API had no machine-readable description.
- **Everything that occupies a court reaches a lights controller.** Classes, blocks, outages and a competition's held time are
  read from the claims, the one record of what holds a court, as **occupancies**: court, instants, buffers and kind, never who
  (no title, instructor, reason or enrolment). `occupancy.created`, `.changed` and `.cancelled` are found by the bookings'
  sweep, comparing the claims with what was last told (`occupancy_seen`); `GET /api/v1/occupancy` gives a window, paged like
  bookings. Bookings keep their own events.
- **A change feed, kept a week.** `GET /api/v1/changes?after=<cursor>` gives the events the webhooks send, with the same ids,
  in order: written one at a time under a lock to `api_changes`, which holds nothing personal and is kept 7 days; an older
  cursor is 410 with where to start again. It is for the `read` scope and a new **`occupancy` scope**, which sees no personal
  data at all: a booking is reduced to its court, times and states, and a booking by its code, the waiting lists and writes
  are refused.
- **Arrivals and no-shows** are events (`booking.arrived`, `booking.no_show`) and fields (`arrivedAt`, beside `noShow`).
- **New events only to addresses that ask.** The five new event types go to an address with *Also send arrivals, no-shows and
  court occupancy* ticked: by default for a new one, never for one added before, so a receiver written for the four booking
  events is not sent an event it does not know and turned off for failing. Every event now carries `test` and one `id` across
  addresses; nothing was renamed or removed.
- **A test key for a live venue.** A read and write key may be a test key: what it books is a test booking, as one made
  before going live is (flagged, never messaged, out of the figures, listed for clearing), and its events carry `test: true`.
  It touches no real booking and not the waiting lists. To make "never messaged" hold however a message is written, the outbox
  writes any message about a test booking as given up with its reason, never sent; this also covers test bookings left from
  setting up at a venue that has since gone live, which the set-up checklist already promised nobody would be messaged about.
- **An OpenAPI 3.1 description** (`docs/integrations/openapi.yaml`) of every `/api/v1` route, held to the routes by a test.

### Consequences

- A lights controller can be driven from MySenam alone, by webhook or by polling the feed, with a key that never sees a
  customer. No real controller has tried it ([feature status](../../product/feature-status.md#integrations)).
- Webhook addresses added before the amendment must be ticked by a manager to receive the new events.
- The feed gives a read key the booking as it is when read, not as it was at the event; the webhook gives it as it was.
- An integrator can try a live venue's API without messaging or charging anybody, and the venue clears what they made.

## Amendment (14 December 2026): optional venue-side lighting bridge

The cloud still sends no hardware commands. A separate, opt-in local process uses the occupancy key to poll and translates fresh snapshots into Home Assistant ordinary lighting commands with manual override and dry-run default. The adapter does not accept door, alarm or other safety-critical entities; a switch entity must still be physically verified. No new server route or credential storage is introduced. See [setup and limits](../../integrations/external-api.md#venue-side-multi-brand-lighting-bridge). Physical integration is not yet verified.

## Amendment (14 December 2026): independent edge runtime

The edge service is separately packaged within the same repository. Native Shelly Gen2+ RPC and MQTT 5 lighting adapters implement the same read/set interface as optional Home Assistant. No separate cloud runtime or database connection is introduced. Hardware access is only local; MQTT is broker-local with exact ACL topics and fresh non-retained state. Remote fleet administration and access control actuation remain out of scope. See [edge commissioning](../../../edge/README.md).

## Amendment (14 December 2026): latest-cycle monitoring

The gateway may opt into reporting bounded latest-cycle health using a separately registered venue-owned occupancy key. Managers can read or remove monitoring registration; no remote command or configuration channel is added. Key revocation and venue suspension deny reports, and timestamps are server receipt time. See [monitoring](../../integrations/external-api.md#edge-gateway-monitoring).

## Amendment (14 December 2026): narrow industrial lighting adapter

Native Modbus TCP is an optional local adapter for ordinary lighting only. A mapped coil, independent physical-state feedback input and maintained override input are required; no general PLC writes, broadcast, direct serial, door or safety logic. Standard Modbus is unauthenticated and must be isolated; an installer acknowledgement cannot prove network isolation or hardware identity. See [commissioning](../../../edge/README.md#modbus-tcp-including-a-tcp-to-rtu-gateway).

## Amendment (14 December 2026): bounded local REST lighting contract

The optional configurable REST driver maps explicitly approved local ordinary lighting APIs only, with a fixed private origin, identity and override reads, exact typed state values and a separate explicit PUT/POST command. Bearer credentials require trusted HTTPS; unauthenticated HTTP requires an approved isolated network. No cloud command channel, remote provisioning or arbitrary request execution is introduced. See [local REST commissioning](../../../edge/README.md#local-httprest-lighting-apis).

## Amendment (14 December 2026): narrow BACnet/IP demand integration

A BMS engineer may expose a dedicated non-commandable Binary Value for ordinary lighting demand, independent physical feedback and maintained override Binary Inputs. The edge verifies device instance, status flags, and absence of priority-array and relinquish-default; it does not write Binary Outputs or take a command priority. The BMS retains responsibility for local controls, independent safety, and loss-of-supervision policy; a demand may persist on loss of the gateway. Classic BACnet/IP is unauthenticated and requires isolation. See [commissioning](../../../edge/README.md#bacnetip-lighting-demand). No general BMS or safety-control channel.

## Amendment (14–15 December 2026): one local entry client, keys bound to a door

- **One client, in the edge package.** The edge package's `edge/src/access.mjs` is the only local client of the entry endpoints
  (the separate preview package drafted beside it was folded into it, so there is one decision path, one key and one set
  of answer checks). *Observe* asks with `record: false` and never grants; *admit* asks with `record: true` and returns a
  decision for at most two seconds. It operates no lock, keeps no credential or decision, never retries, and never follows
  a scanned address: only the configured origin's entry endpoints are called. A request in admit mode that may have
  reached MySenam without a usable answer is `outcome_unknown`, refused, for staff to reconcile. See
  [the local entry client](../../../edge/README.md#local-entry-client).
- **A key bound to a door** (migration `0460_entry_key_door.sql`): an entry key may be made for one court or resource;
  it then answers for that door only, a request naming no door is that door's and one naming another is `wrong_door`, in
  and out. A key made for any door answers venue-wide as before. This puts on the server what the local configuration
  alone could not: a key copied off one reader lets nobody in through another.
- **An exit names its door honestly.** An exit at a door that is not the venue's (or not the bound key's) closes nothing,
  rather than the person's entries everywhere; a booking's QR closes its arrival only at the booking's own court. The person
  is let out regardless: egress is the venue's hardware's and never waits on MySenam.
- **Recorded is not passed.** An admission is recorded before the person goes through; there is no call to say they did
  not. Staff check out an unused entry in *Here now*; since [ADR 0105](0105-door-admission-reversal-and-suspension-kinds.md)
  they reverse one within 15 minutes, giving back what it spent once (B178, fixed). Smart locks, PINs, turnstiles and commercial access-control systems still need what
  [the edge guide lists](../../../edge/README.md#before-a-real-lock-turnstile-or-access-control-system); the tests check
  authorisation decisions, not that any door is safe.

## Amendment (14 December 2026): booking-driven cooling demand

HVAC is a separate explicit opt-in per BMS-approved BACnet demand point, with independent accepted-demand feedback, local override, shared booked-court mapping and conservative observed-demand dwell. The local BMS owns equipment protection, safety and loss-of-supervision policy; no direct compressor, setpoint or ventilation commands. Lighting apply alone does not enable HVAC. See [commissioning](../../../edge/README.md#booking-driven-hvac-demand).
