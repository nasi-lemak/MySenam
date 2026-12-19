# Security and abuse prevention

Authoritative for rate limits, phone-number limits and other abuse controls. Sign-in is in [authentication](authentication.md); tenant boundaries in [tenancy](tenancy.md).

## Response headers

Every response carries (`src/lib/security-headers.ts`; the policy from `src/middleware.ts`, the rest from `next.config.ts`):

| Header | Value and why |
| ------ | ------------- |
| `Content-Security-Policy` | Scripts only those carrying this response's nonce, and what they load (`'strict-dynamic'`); styles and requests from this site only; images from here, the map's tile origins (named from `src/lib/map-config.ts`, [ADR 0114](decisions/0114-map-tiles-from-one-configuration-with-an-origin-only-referrer.md)) and any HTTPS address (photo buckets); no plugins; forms post only here; `frame-ancestors 'none'` so no other site can frame a booking or payment screen |
| `X-Frame-Options` | `DENY`, for browsers that do not read `frame-ancestors` |
| `Strict-Transport-Security` | A year, not preloaded, and not for sub-domains (a storefront may be a venue's own domain, whose other sites are not ours to bind); ignored over plain HTTP |
| `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` | `nosniff`; `strict-origin-when-cross-origin` (the map's tile images name their own, `strict-origin`, so they carry the origin whatever page came before: [the map](../product/marketplace.md#the-map)); only geolocation, for *near me*, and the camera on the staff dashboard (`/admin`) alone, for [scanning customers in](../features/venue-operations.md#scanning-a-customers-qr-code) |
| On pages drawn for one person (`PRIVATE_PAGE_SOURCES`): *My Booking* (`/my-booking`), a group plan (`/plan/:id`), the account's plans (`/my-plans`) and *Make it happen* (`/make-it-happen`) | `Cache-Control: private, no-store` and `Referrer-Policy: no-referrer` in place of the referrer policy above (`privatePageHeaders`), and a `no-referrer` meta tag. My Booking is [drawn on the server](../features/booking.md#my-booking-drawn-on-the-server) for whoever proves the booking is theirs, and its address may carry the booking's link; a plan's address is [its link](../features/group-planning.md); the other two show the signed-in account's own plans and saved searches. So no browser or shared cache keeps them and their address is sent on to no site, this one included (`tests/my-booking-server.test.tsx`, `tests/launch-security.test.ts`) |
| On a group plan (`/plan/<link>`), a split's page (`/split/<link>`), a booking's check-in QR page (`/checkin/<token>`), *My plans* (`/my-plans`) and *Make It Happen* (`/make-it-happen`) | The same `privatePageHeaders` (`PRIVATE_PAGE_SOURCES`; `tests/my-booking-server.test.tsx`): the first three's address is a link's secret ([date polls](privacy.md#date-polls)), so it is sent on to no site, this one's proxy logs included, and the other two show an account's own plans and requests; the plan's own API redirects (`/api/plans/<link>/calendar`, `game`, `host`, `payment`, `payment-share`) answer `private, no-store`, `no-referrer` and `noindex` |

The middleware makes a fresh nonce for every request and names it in the
policy, on the request (so Next.js puts it on its own scripts) and on the
response. Every page already renders on request, as the root layout reads the
language cookie, so this costs nothing in caching. A script injected into a
page has no nonce, and the browser will not run it; `'unsafe-inline'` and
`https:` remain only for browsers too old for nonces, which newer ones ignore
when a nonce is present. Inline styles are still allowed. The production build
is checked in a browser: each page names a different nonce, its scripts carry
it, and booking a court works with nothing blocked (`tests/e2e/launch.e2e.ts`,
`tests/launch-security.test.ts`).

## Requests from another site

`src/middleware.ts` refuses, with `403`, a request to `/api/` that changes
something (not `GET`, `HEAD` or `OPTIONS`), carries a sign-in cookie
(`ms_session` or `ms_admin`) and comes from another site: an `Origin` whose
host is not the request's `Host`, `X-Forwarded-Host` or `MYSENAM_URL`, or
`Sec-Fetch-Site: cross-site` (`src/lib/same-origin.ts`). Requests without our
cookies (gateway callbacks, WhatsApp's webhook) and the key-authorised public
API under `/api/v1/` are not checked. A proxy that rewrites `Host` must pass
the original in `X-Forwarded-Host`, or `MYSENAM_URL` must name the site.

The [MCP server](../integrations/mcp.md#who-is-calling) (`/api/mcp`) is
authorised by a venue's API key alone, and its signed-in address
(`/api/mcp/staff`) by an OAuth access token alone, never by a cookie; both
refuse any request whose `Origin` is not the site's (`MYSENAM_URL`'s host, or
a storefront's own name; not the request's `Host`, which a rebound name sets
to itself), cookie or not.

## AI assistants signed in as staff

Signing an AI assistant's connector in as a member of staff
([MCP server](../integrations/mcp.md#signing-in-from-an-ai-assistant),
[ADR 0030](decisions/0030-oauth-sign-in-for-ai-assistants.md)) is held to
these:

- **Consent is a same-site JSON request.** The decision on `/oauth/authorize`
  is `POST /api/oauth/authorize` with a JSON body, refused (`403`) from
  another site by the middleware and by the route's own check, and as a form
  or plain text; the page cannot be framed (`frame-ancestors 'none'` in
  the [response headers](#response-headers)).
- **No open redirect.** The browser is sent back only to a redirect URI the
  client registered, matched exactly; an unknown client or address is shown
  on the page, never followed. Registered addresses are `https`, or `http` on
  the same computer.
- **PKCE `S256` always**; codes for five minutes and once; a code or refresh
  token used twice ends the connection.
- **Tokens are bearer secrets kept as SHA-256**, for one address (`resource`),
  an hour for access; refresh tokens rotate.
- **Never more than the person.** The person's staff record is read on every
  call; a lower role, a venue lost or the account removed ends the
  connection; what a tool may do is the dashboard's own permission
  (`staffMay`, `MANAGER_ONLY`) and the dashboard's own routes run the
  changes. Front desk cannot allow changing settings at all.
- **A client's name is its own claim**, shown as not verified on the consent
  page and in the list of connections, cleaned of control and text-direction
  characters.
- Registration is 30 an hour per address, token requests 600 in ten minutes,
  calls 120 a minute per connection ([rate limiting](#rate-limiting)).

## Where sign-in sends you next

A page that goes on somewhere it was handed (`?next=` on sign-in, Google
sign-in, the phone and about pages, the header's *Sign in*, which hands on the
page it was pressed on, the password reset, whose request and emailed link
carry it (`password_reset_requests.next`, migration 0351, kept as long as the
request), and the page a sign-up link opens, which its request and emailed
link carry (`registration_requests.next_path`, migration 0616) and, failing
that, the browser's own storage)
goes only to a page on this site, by one check, checked again at each step,
`safePath` (`src/lib/safe-path.ts`; `safeNext` in `src/lib/oauth.ts` is the
same validation). Customer sign-in, Google sign-in, sign-up and password reset default to the home page (`/`) when no valid destination is supplied; profile and phone flows keep their own fallback. A direct visit to the protected account page asks sign-in to return there. The validator refuses anything not starting with
one `/`; a backslash anywhere (`/\elsewhere` is `//elsewhere` to a browser);
control characters anywhere (the URL parser drops a tab or a newline, so
`/<TAB>/elsewhere` is `//elsewhere`); the same percent-encoded, however many
times (`/%5C…`, `/%09/…`, `/%2F/…`, `/%252F/…`); anything over 500 characters;
and, last, anything that resolved against this site lands on another. The
bypasses found in audit R8 X2-1 are in `tests/q8a-booking-flows.test.ts`.

The sign-in page's `?error=` is one of a fixed set of codes (`cancelled`,
`unverified`, `expired`, `noemail`, `unavailable`, `google`), each said in the
page's own words in the reader's language; anything else shows the general
failure, never the text in the address, so a link cannot put a made-up
instruction under the site's sign-in form. Google sign-in comes back with one
of those codes, never its message.

## Links that open a booking

The link in a booking's messages (confirmation, change, reminder), on the
payment return page, a waiting-list claim and a class enrolment opens that
booking on My Booking without the code and phone being typed:
`/my-booking?code=<code>&t=<token>` (`src/lib/booking-access.ts`). The token is
the expiry and a keyed hash of the code and the expiry under the install's key
(`keyedHash`, as receipts' links), so it cannot be made from a booking code,
names one booking only, and runs out 30 days after the booking's day (never
sooner than 14 days after it was made); the phone number is never in it. Whoever
holds it can open the full booking and authorise its individual cancellation.
`POST /api/payments` also takes it in place of the phone. A guest lookup with
the booking code and phone shows only the code and venue contact. It can ask
for the booking's own link again by email, sent only to the address already on
the booking, never to one in the request; the answer is the same `{ok: true}`
whether or not the code and phone match, the booking has an email, or its
allowance (one in 15 minutes and three a day per booking, counted in the
outbox) is spent, and each address is held to the lookup's limit and six an
hour of its own ([rate limiting](#rate-limiting)). It goes where the booking's
messages already go, so it gives nobody more than the inbox did. The venue's
counter can give the link again, as a QR code on the staff screen or by email to
that address, to somebody its staff have checked, with who, how and why in the
staff activity log; and a signed-in account whose checked number is the
booking's can claim a booking made without an account, never one naming a
child ([ADR 0109](decisions/0109-booking-recovery-and-guardian-access.md),
`src/lib/booking-recovery.ts`; [getting a booking's link
again](../features/booking.md#getting-a-bookings-link-again)).
My Booking, which it opens, sends no referrer at all and is never cached
([response headers](#response-headers)); other pages keep it out of other
sites' logs by the referrer policy (`strict-origin-when-cross-origin`), and
the error log keeps no query, nor a path segment that is a link's secret (a
group plan's, a split's, a check-in's, a coach's, a calendar feed's: sixteen or more letters,
digits, `-` or `_` that are not just lower-case words and hyphens, kept as `[token]`;
`src/lib/error-log.ts`, `tests/error-log.test.ts`). The page puts the booking in what it draws only
for its own link or the account whose booking it is, and adds no link of its
own; Next.js writes the page's address into the page it sends, as for any
address, so the link the address carries is there and nowhere else.

## A booking's phone never in an address

A booking made without an account is reached with its code and the phone it was
made with. No request a customer's page makes carries that phone in its address
(B152, decided 11 December 2026): the address is what a browser's history, a
referrer and anything that logs requests in front of the app (a proxy's access
log) keep. One small helper does it for every page and route
(`src/lib/booking-phone.ts`):

- **Reads** by code (`GET /api/bookings`, `/api/bookings/extras`, `/makeups`,
  `/withdraw`, `/absence`, `/move-place`, `/reschedule`, `/again` and `/renew`)
  send the phone in the `X-Booking-Phone` header, encoded as an address
  component so whatever was typed can be sent (`withBookingPhone`). They stay
  `GET`s: the same routes, answers and limits, and their `POST`s already mean
  acting on the booking. **Changes** send it in the JSON body, as they always
  have.
- The routes read the phone from that header only (`bookingPhone`), never from
  the address: a request that puts `phone=` there is answered as one that sent
  no number (`400`, *code and phone are required*; booking again, which an
  account may ask without one, finds nothing). So no page, old or new, can
  leak it there and still work.
- The [lookup limit](#rate-limiting) is 20 in 10 minutes per client address,
  shared across these routes. The code and phone are a lookup hint, never
  permission (S38): seeing the booking whole, cancelling it or a series' weeks,
  every other change by code and its door code need its signed link (in
  `X-Booking-Link`, or `token` in a change's body) or the signed-in account it
  is on (`mayManageBooking`, `mayManageSeries` in
  `src/lib/booking-management.ts`; which accounts a booking is on, and so who
  may do what, is [one table](../features/booking.md#who-may-do-what-with-a-booking)),
  and otherwise answer `BOOKING_MANAGEMENT_REQUIRED`. My Booking, opened by the link, holds it and
  sends it with each request its panels make (`holdBookingLink`).
- What they answer with a booking is `Cache-Control: private, no-store`, since
  a cache keyed by address alone would not see the phone that proved it.
- Nothing logs the header: the error log keeps a request's path without its
  query and none of its headers (`src/instrumentation.ts`,
  `src/lib/error-log.ts`), and the deploy kit's proxy keeps no access log.

The staff dashboard does the same (B153, as the owner decided on 15 December 2026): the counter's customer lookup, participants by a guardian's number, a
customer's note history, the personal data export and entry with no set time send the number in that header, and
taking a booker off a company account sends it in the `DELETE` body; the routes read it from there only. The export is
fetched and saved from the answer, never followed as a link, so the browser's history keeps no number. Staff scope,
the lookup limit and the activity log are as before. A proxy put in front of the app must not log request headers.

Checked in `tests/booking-phone.test.ts` (every read: a phone in the address
not read; the header found, answered privately, a wrong number not found; the
link and the account still accepted; the limit shared; an error filed without
the header; no page's request address in `src`, a customer's or staff's,
carrying `phone=`), with each page's request in its component test.

## Private links and who decides approvals

A private link (a coach's schedule, `/coach/<token>`; a tournament official's)
grants only what its page shows, never a venue-management power. Both are 24
random bytes, kept only as a SHA-256 hash, shown once when made, and lapse
(a coach's a year after it is made, an official's on the tournament's last day or an earlier one the organiser gives);
the venue withdraws or replaces either at once, and what is done at a coach's
link is in the activity log under the coach's name
([coaching](../features/programmes.md#one-to-one-coaching)). Deciding an
application to be approved for an activity, where identity matters, needs an
account: the venue's staff signed in to the dashboard, or a coach signed in to
their own account that a manager linked to the coach record. Each decision is
checked against the database (the coach active, at that venue, named for that
activity, linked to the account deciding; a safety-assessed activity granted
only by a manager, a named coach or delegated front desk) and recorded with
the person ([ADR 0020](decisions/0020-approval-to-booking-payment-and-authority.md)).
Door codes follow eligibility, not the booking's author
([door codes](../features/venue-operations.md#resources-nobody-is-standing-next-to)).

A venue's staff calendar feed (`/api/calendar/<token>.ics`) is the same kind
of key to its customers' names and numbers, shared by its staff: 24 random
bytes, found by their SHA-256 hash, lapsing a year after the address is made,
replaced or withdrawn by a manager, each change in the activity log. So that
staff can copy it again to subscribe another calendar, the copy they are shown
is sealed with the install's secret as payment keys are (`src/lib/secrets.ts`),
which a database copy or backup does not carry
([staff calendars](../integrations/messaging.md#bookings-in-staffs-own-calendar)).
A customer account's calendar feed of its own matches (`/api/match-calendar/<token>.ics`) is kept the same way, one
address per account, which the account copies again or stops itself; it shows what *Your matches* shows that
account, a child's name included for the guardian, so whoever holds a guardian's address sees it (the page says so)
([a calendar feed of your matches](../features/tournaments.md#a-calendar-feed-of-your-matches)).

## No account enumeration

A customer who types somebody else's email address must not learn from the
answer whether an account holds it, whose it is or what it has done (the
owner's decision of 27 October 2026). Rate limits slow such probing; they do
not stop it, so the answer itself must say nothing:

- **A resident's guest invited by email** (`src/lib/guest-invites.ts`): the
  address is never looked up. The reply, its status and its keys are the
  same whether or not an account holds it; the entry goes on the list the same
  way; the same email is queued through the outbox either way, in the
  resident's language, held like a password reset's (no venue's, its text not
  kept once sent, never readdressed). The address gets a single-use link
  (24 random bytes, kept as a keyed hash, with a keyed hash of the address),
  which links that one guest entry to the account that accepts it signed in
  with that address, and lapses with the entry. Every link that cannot be
  used gets one answer, `404 GUEST_INVITATION_INVALID`. The resident sees
  *invitation sent* until the guest accepts; accepting is the guest's own act
  ([residents inviting their own guests](../features/booking.md#residents-inviting-their-own-guests);
  `tests/guest-invitations.test.ts`).
- **A forgotten password** answers the same whether or not the address has an
  account, and the reply waits on the same work either way: the request is
  queued and worked through afterwards
  ([forgotten passwords](authentication.md#forgotten-passwords)).
- **Signing in** with an address no account has, or one whose account has no
  password, hashes the password given all the same, so it takes about as long
  as a wrong password (`verifyPassword` in `src/lib/auth.ts`, for customers
  and staff).
- **Signing up** takes the address only and answers `202` *check your email*
  whether it is new, has an account, has a link out or has had its fill of
  emails, with the same body and headers and after the same awaited work
  (the request queued, as a reset's); an address with an account is told so
  by email, with how to sign in and no link that changes anything, and only
  the link emailed to an address can make an account for it
  ([signing up](authentication.md#signing-up);
  `tests/registration.test.ts`).
- **Inviting a player to an open game or a group by email**
  (`src/lib/player-invitations.ts`): the address is never looked up. The
  reply, its status and its keys are the same whether or not an account holds
  it and whether or not whoever does may be invited; the same statements run;
  the invitation counts against the inviter's daily limit either way; and the
  same email is queued through the outbox, in the inviter's language, held
  like a password reset's. Its single-use link (24 random bytes, kept as a
  keyed hash, with a keyed hash of the address) is bound to that one game or
  group and to the account signed in with that address, and runs out (48
  hours or the game's start; 7 days for a group). The host or organiser sees
  *invited by email* until it is accepted, never a name, an account or
  whether they opted in; a group's organiser also sees the address they
  typed, and only the account that sent it does (B298): it is kept sealed
  (`seal`, the key outside the database), never used to look anybody up or
  to accept (the hash is), and cleared once accepted or replaced, the row
  going two days after it runs out (`tests/player-invitations.test.ts`). Who may accept is decided on acceptance: the rules on
  who may be invited ([ADR 0016](decisions/0016-matchmaking-on-open-games.md)),
  or a declared adult at their own confirmed address
  ([ADR 0119](decisions/0119-accepting-an-invitation-sent-to-your-own-address-is-agreement.md)).
  Only the account the link was sent to is told what it can do (say its age,
  confirm its address, or, under 18, be invited through a group); another
  address's link, a block and every link that cannot be used get the one
  answer, `404 PLAYER_INVITATION_INVALID`
  ([invitations](../features/matchmaking.md#invitations-links-and-private-games);
  `tests/player-invitations.test.ts`). Inviting somebody the inviter already
  knows here, picked from their lists, names an account they have seen and is
  unchanged.
- **Inviting a tournament pair's partner by email** (`src/lib/entry-partners.ts`):
  the same way: never looked up, the same reply and the same email queued
  whoever holds the address, only keyed hashes kept, a single-use link for 14
  days bound to that entry and to the account signed in with that address, and
  every link that cannot be used (not an adult, a block, the entry withdrawn)
  answered `404 PTN_INVITE_INVALID`. The holder sees *invitation sent*, then
  *accepted*, never a name
  ([a partner with their own account](../features/tournaments.md#a-partner-with-their-own-account);
  `tests/entry-partners.test.ts`). A box league's or a ladder's pair's partner
  (`src/lib/place-partners.ts`) is invited through the same invitation, page
  and refusals; only the guardian of a child's league place is told who
  accepted, since they must know which adult partners their child
  (`tests/place-partners.test.ts`).
- **Withdrawing an emailed invitation** (a guest's, a game's or a group's)
  takes no address: it names the invitation, and answers and works the same
  whether or not an account holds the address it went to. The address is
  told only if the invitation's email had gone, by a notice found through
  the outbox, never by looking an account up
  (`tellInvitationWithdrawn` in `src/lib/player-invitations.ts`;
  `tests/invitation-withdrawals.test.ts`).

The timing of signing in, of asking for a reset and of asking to sign up is
measured in `tests/no-enumeration-timing.test.ts`, with bounds generous
enough for a busy machine: they show the unknown address is not
systematically faster (for signing up, nor slower), not that the two take
exactly the same time.

Guardians invite another guardian with a code they pass on, not an address.
Staff tools that find an account by email (linking a list entry, selling a
pass or membership to an account, a sign-off, a coach's login, a guardian
proposed by account email) say when none has it: they are used by a venue's
own staff for the person in front of them, not by customers. Where the rule
does not yet hold for customers is in
[known limitations](../roadmap/known-limitations.md).

## What a request may send

- **Bodies.** A handler reads a JSON body only when it is an object: `null`,
  a list, a number, a string or text that is not JSON is refused with `400`,
  never read into a `500` (`jsonObject` and `readJsonObject` in
  `src/lib/api.ts`; `tests/bad-bodies.test.ts` calls every route handler with
  each).
- **Names and emails** a booking, a class place, a waiting list or a new
  account keeps are bounded for every path that keeps them, the booking form,
  the counter, the venue's API and sign-up, and in the store beneath them
  (`src/lib/contact-fields.ts`): a name is trimmed and at most 100 characters
  (`NAME_TOO_LONG`), an email at most 254. They travel on to receipts, staff
  lists, exports, calendar feeds and message templates, whose providers cap
  each value (`tests/contact-lengths.test.ts`).
- **Other free text** reachable without an account is cut to a bound where it
  is kept: an enquiry's name, email and message, a support case's message (at most 2000 characters) and email, a gift voucher's names, email
  and message, an application to list a venue, the e-invoice details a
  customer gives, a browser error report, a review, a coach's note on their
  days off. A score is read only in the form a result takes.

## API keys and webhook addresses follow the people who made them

A key or webhook address is a **person's** (it stops when that person is removed,
made front desk, or no longer manages the venue, checked on every request) or the
**venue's** (it does not), and managers see which, and who made it
([ADR 0064](decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md),
[the public API](../integrations/external-api.md#public-api-and-webhooks)). A key of a
suspended venue or business reads and does not write.

A key made *For a door or turnstile* (scope `entry`) calls the entry endpoints and
nothing else, and no other key calls them: a door's key that leaks lets nobody read a
booking or a customer, and a desk screen's key that leaks lets nobody in
([ADR 0090](decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md)). Its answers
carry no number, email or full name. A person's entry code is a random 192-bit token
found by its hash; a booking's short code is never taken at a door, being printed on
receipts and far easier to guess, only its 128-bit check-in token. No offline list of
codes is given to any device.

## One login for several branches

A staff login may work at several branches of one business with a role at each
([tenancy](tenancy.md#one-login-for-several-branches),
[ADR 0092](decisions/0092-one-login-for-several-branches.md)). What changed, for
security: what a request may reach and do was read from one venue and one role
per account; it is now read from the branch the session chose and the role held
there. That happens in one place, `getAdminByToken` (`atBranch`), before
`requireAdmin`, so the existing checks (`MANAGER_ONLY`, `denyVenue`, each
route's own) see an account of one branch and are unchanged; `roleAt` and the
view `staff_venue_roles` are the only answers to "the role at a venue", used by
credential owners, the AI assistants' grants, alerts and counts. A session that
has not chosen is refused every admin route but its own (`409 BRANCH_REQUIRED`),
and read as a whole the account has the lowest of its roles. The branches are
read on every request, so a branch taken off is out of reach at the next one. A
branch of another business is refused by a database trigger as well as the
library. Two-factor rules apply by the account's highest role. A new address for
such an account can be sent again only by whoever manages the account (a business
manager), not a branch manager of its home branch, so it cannot be redirected; a new
address still waiting is withdrawn when the account is given another branch or a
role, and accepting one asks again whether whoever asked for it may still manage the
account as it now is, refusing otherwise. Who may approve a safety assessment or
record a sign-off reads the role at the requirement's venue from the database
(`staffGrants` in `src/lib/approvals.ts`), never the home role. Pages outside the
admin routes (`getActingStaff`) see the same narrowed session; one that has not chosen
a branch acts with the lowest of its roles. `staff_venue_roles` counts a branch
account's row only for its home or a branch of the same business (migration 0384),
as `toAdmins` does: a venue cannot move from one business to another today
(`groupIntoBusiness` leaves a venue already in a business where it is) and the
trigger refuses such rows, but the view decides access, so it does not rely on
either staying true.

How it was checked (`tests/staff-branches.test.ts`, run on PGlite): for an account
that is front desk at A and a manager at B, every admin route and method is called
before a branch is chosen (each `409 BRANCH_REQUIRED`), working at A (every
`MANAGER_ONLY` route `403 MANAGER_ONLY`, no other route refused for role or
venue), and working at B (none refused for role or venue); every route is called
with a branch of another business's identifiers, and must neither show its marker
nor change its rows; after B is taken off, the same session's next requests are
swept the same way against B. The same role sweep runs the other way round, for an
account that is a manager at its home A and front desk at B: refused at B, not at A.
An independent review of the first version found the approvals check reading the
home role and an address change surviving a wider grant; both are fixed with tests
in the same file. Credential owners, the activity log's role,
two-factor and who may manage such an account have tests of their own there.

## Rate limiting

Password endpoints and anything addressable by a short code are rate limited
per client IP (`src/lib/rate-limit.ts`), returning `429` with `Retry-After`:

| Endpoint | Budget |
| -------- | ------ |
| Admin & customer sign-in | 10 per 10 min, per pair of IP and email; and 20 wrong passwords per 30 min for one account from any address (a right password is never counted; somebody failing on purpose can hold an account at this for the window) |
| Forgot / reset / change password | Same budget as signing in; asking for a link (`/api/auth/forgot`, `/api/admin/auth/forgot`) is also 30 per hour per client address, whichever accounts it names (`MYSENAM_RESETS_PER_ADDRESS_PER_HOUR`); and an account is made at most 3 links an hour, one a minute, none while the last is waiting to be sent ([forgotten passwords](authentication.md#forgotten-passwords)) |
| Registration (asking for the emailed link) | 5 per hour per client address (`MYSENAM_SIGNUPS_PER_ADDRESS_PER_HOUR`); and at most 3 emails an hour and 5 a day to one address, with the same answer past them ([signing up](authentication.md#signing-up)) |
| Checking or using a sign-up link | Same budget as signing in |
| Booking lookup / cancel by code | 20 per 10 min; My Booking's renewal check (`GET /api/bookings/renew`) counts in it, except one carrying the booking's own signed link in `X-Booking-Link` that checks for its code, which counts in a bucket of its own of 20 per 10 min, since the link cannot be guessed (`tests/renew-check-limit.test.ts`); a check without the link, or with one that does not check, counts in the lookup's |
| The booker's split read, who has paid each share (`/api/bookings/split/shares`) | 60 per 10 min (every unpaid booking on the account page asks as it opens); a wrong code or number is answered as a booking not split |
| Booking creation (`POST /api/bookings`) | 20 per hour per client address; the venue's own staff booking at their venue (a valid staff session past two-factor that reaches the venue booked) are counted instead per staff account, 300 an hour, and all of the venue's staff together 1,000 an hour, never by the address they share (`src/lib/booking-limit.ts`; `tests/staff-booking-limits.test.ts`). A forged or expired staff cookie, another venue's staff and customers get the per-address limit, which staff bookings do not use up. The owner confirmed the two staff numbers on 11 December 2026; they stay until actual usage shows a problem |
| Other actions that take or hold a place, each in a bucket of its own of booking creation's 20 per hour per client address (a scope of `booking`), so a league night on one venue's Wi-Fi does not stop its players booking: joining an open game, opening one or a weekly series, moving one, a waiting list, a class enrolment, a make-up, moving a place, freezing a membership, joining a league or a ladder, entering a tournament, a ladder challenge and reporting, confirming or disputing a league result (`tests/rate-limit-scopes.test.ts`) | 20 per hour per client address for each |
| Reporting a problem to the platform's operator (`/api/support`; [support cases](../operations/pilot-daily-operations.md#support-cases)) | 5 per hour per client address; and 3 per hour for one email address given, from any address, since each case emails that address. A venue's staff (*Contact MySenam*, `/api/admin/support/contact`) are held to the same 3 an hour for their account's address. A form that fills the hidden `website` field is answered as if it went and nothing is kept. *We got your message* never repeats the message, and is held to the day's limit of 8 messages to one address, so the form cannot be used to send a stranger words of one's own |
| A venue's door or turnstile on the entry endpoints | 600 per minute per key (the other keys: 120), so a busy gym's doors at opening are not turned away; each answer is still one credential looked up by its hash |
| The MCP server without a key | 60 per minute ([MCP server](../integrations/mcp.md)); with a key, the public API's 120 per minute per key; signed in from an assistant, 120 per minute per connection |
| Registering an AI assistant's connector (`/api/oauth/register`) | 30 per hour (a provider registers for all its users from few addresses) |
| Exchanging or revoking an assistant's tokens (`/api/oauth/token`, `/api/oauth/revoke`) | 600 per 10 min (every connection of a provider refreshes from few addresses; the tokens cannot be guessed) |
| A [group plan](../features/group-planning.md) (`/api/plans`, `/api/plans/<link>/…`) | Making one, and each kind of change by its organiser (closing, a court, the booking, a restart, the pay link, the voting mode) or a follower's following, 10 per hour per account each (`planCreate`); votes 30 per 10 min per address (`planVote`), and on a verified plan per account too; the pay link's redirect counts with the split reads above. The plan's own link is 144 random bits, so its other reads (the calendar, the game) are not limited |
| Saving a [Make It Happen](../features/matchmaking.md#make-it-happen) request, letting it count in venues' demand or letting players propose a session with it (`/api/my/play-intents`), and proposing or accepting a [session between two players](../features/matchmaking.md#sessions-proposed-between-two-players) (`/api/my/session-proposals`) | 10 per hour per account (`playIntent`); proposals are also held to 5 a day and 3 waiting at once per account (`PROPOSALS_PER_DAY`, `OPEN_PROPOSALS`) |
| A manager's [Fill My Empty Courts](../features/pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour) (`/api/admin/court-fill`) | Reading a day's empty hours 30 per 10 min, approving a code 10 per hour and changing the venue's limits 20 per hour, per staff account (`courtFillRead`, `courtFillApprove`, `courtFillSettings`); the demand band 40 readings a day per venue, whoever reads it, past which it is withheld and the hours still answered (`courtFillDemand`, [the privacy review](privacy.md#venues-demand-the-privacy-review)) |
| An Edge gateway's health report (`/api/v1/edge/heartbeat`) | One accepted every 10 seconds per gateway (`429` with `Retry-After` sooner), within the key's 120 per minute ([Edge gateway monitoring](../integrations/external-api.md#edge-gateway-monitoring)) |
| Asking for a booking's link again (`/api/bookings/recover`), claiming one by the account's checked number or the booking's own link (`/api/bookings/claim`), checking a class's promo code (`/api/classes/promo`), and a customer asking for a counter code for a first-time offer (`POST /api/me/counter-promo`) | The booking lookup's 20 per 10 min (the link again: also six an hour per address, and one email per booking per 15 minutes and three a day, past which nothing is sent and the answer is the same); the claim counts in the lookup's; the last two count in booking creation's 20 per hour per address, the counter code also 30 an hour per account (`counterPromoIssue`); cancelling one is never counted |
| Staff looking a customer's six-digit counter code up (`POST /api/admin/counter-promo`, [ADR 0110](decisions/0110-a-six-digit-counter-code-finds-a-permission-kept-on-the-server.md)) | 120 an hour per staff account, right or wrong (`counterPromoLookup`); wrong codes only: 5 per 15 min per staff account (`counterPromoFailures`) and 20 per 15 min for the venue's staff together (`counterPromoVenueFailures`), after which lookups are refused for the rest of the window (`PROMO_COUNTER_LOCKED`), whatever code is sent. Each lookup counts as a wrong one until it is answered, so lookups sent at once get no more (S63). Every wrong code gets the same answer |

**Turning something off is never refused by a limit.** Stopping a plan's emails, taking a plan's pay link off,
removing a saved Make It Happen request or withdrawing it from venues' demand or from proposals, and declining,
withdrawing, blocking or reporting from a proposed session is not counted; only turning each on
is, so a person can always withdraw what they agreed to (`tests/group-plans.test.ts`, `tests/play-intents.test.ts`,
`tests/session-proposals.test.ts`).

**Many customers behind one network** (a venue's own Wi-Fi, a mobile carrier's shared
address) count together against every per-address number above (a venue's staff making
bookings do not: they are counted per staff account): ten people asking for reset
links from one lounge are well inside 30 an hour, but a sixth sign-up request in an hour from
one address is turned away with `429`, and the pages that use a link or a password share the
sign-in budget of 10 in 10 minutes. The two numbers a venue is likely to meet, sign-up
requests and reset requests per address, can be raised by the operator
(`MYSENAM_SIGNUPS_PER_ADDRESS_PER_HOUR`, `MYSENAM_RESETS_PER_ADDRESS_PER_HOUR`, read when the server
starts); the sign-in budget is not a setting, since it also guards passwords.

Second-factor codes are limited apart, in the database and not in memory, so
parallel requests and several instances count against one number: 5 tries per
sign-in ticket, 10 in 15 minutes for one account from one address, 50 in an hour
for one account from anywhere, each counted before the code is looked at and each
ending by itself ([two-factor authentication](authentication.md#two-factor-authentication-2fa)).
On a production marketplace staff two-factor authentication is compulsory for owners and
managers and cannot be switched off by a setting.

Counters live in process memory by default, which is right for one instance.
Behind several, set `MYSENAM_RATE_LIMITS=shared` and they live in Postgres
instead (`rate_limits`). That is one atomic upsert per limited request, so
every instance counts against the same window; passed windows are cleared with
the daily retention run. Client identity comes from `x-forwarded-for`, which is
only trustworthy behind a proxy that sets it.

## Limits that follow the phone number

A phone on mobile data gets a new IP address whenever it likes, so the limits
that matter most follow the number instead (`src/lib/limits.ts`). Numbers are
compared as digits, so `+60 12-345 6789` and `0123456789` are the same.

| Limit | Value |
| ----- | ----- |
| Unpaid bookings coming up, one number, one venue | 3 |
| Unpaid bookings coming up, one number, every venue | 6 |
| The same slot every week | needs a signed-in account |
| Messages to one number or email address | 8 a day; any more are kept, marked not sent |

Paying for a booking, playing it or cancelling it frees its place, and a weekly
series counts once. The counter and the venue's API key are held to the same
limits; no override goes past the unpaid-bookings limit
([the same policies on every path](../features/booking.md#the-same-policies-on-every-path)).

**Blocked numbers.** A venue can stop a number booking or queueing with it,
online, at its counter and through its API key: *Block number* on any
booking, or under *Venue details → Blocked numbers*. No override books a
blocked number; unblocking it is a manager's, says why, and is in the
activity log with who did it.

**Order and names.** Venues are listed in an order shuffled once a day, not
alphabetically, so an "AAA" name gains nothing. When a venue operator renames
their venue, every platform owner gets an email.

**Forms.** The venue application and sign-up forms have a field no person
sees; a submission that fills it in is dropped.

**One venue cannot crowd out the rest.** Search shows each venue once per
start time, with its cheapest court, and counts its other free courts rather
than listing them, so adding courts gains a venue no ground. The classes page
shows two weeks ahead and at most six of one venue's sessions a day (a venue's
own page shows all of them). A venue's own staff can add up to 50 courts and
keep up to 300 class sessions in the diary; the platform owner can add more,
and is emailed each time a venue passes another 10 courts or 50 sessions.

## Supporting documents

A customer applying to be approved for an activity may send the document the
venue names, a certificate, as a PDF or a photo or scan
([registering online for approval](../features/activities.md#registering-online-for-approval);
`src/lib/approval-documents.ts`; [ADR 0021](decisions/0021-approval-retention-and-pdf-documents.md);
scanning in `src/lib/document-scanning.ts`, [ADR 0024](decisions/0024-documents-scanned-before-release-retention-by-purpose.md)).
Such a document may hold sensitive personal information, so:

| Control | What it does |
| ------- | ------------ |
| Asking only for what is needed | The venue names the document and says why; never an identity document (a label or reason naming one is refused) |
| Size and number | Up to three per application, 10 MB each, refused before the upload is read whole where its size is declared, and never read past the limit (about 30 MB) where it is not |
| Type by content | What a file is comes from its first bytes (`%PDF-`, or a JPEG, PNG or WebP signature), never its name or declared type; a name or type that disagrees is refused, so a renamed program, or HTML or SVG called `.pdf`, is refused |
| Images | Redrawn as WebP, as venue photos are: nothing of the upload survives but its pixels |
| PDFs | Never rendered or run on the server. Refused if encrypted; if its dictionaries, or its object streams (decompressed, within 40 MB), name JavaScript, an action on opening other than a page to open at, additional actions, Launch, GoToR, GoToE, SubmitForm, ImportData, media, attached files, rich media or XFA, however the name is escaped; if it has more than 20 pages or none; or if it cannot be checked (no end marker, an object stream with another filter or a predictor). Otherwise kept as sent |
| Storage | In the database (`approval_documents`), never in the public photo store or any public URL; deleted by the retention rules ([privacy](privacy.md#applications-to-be-approved-for-an-activity)); no temporary files (uploads are read, checked and scanned in memory, and streamed to the scanner from memory) |
| Malware scan | Every stored document waits in quarantine (`pending`) until the server's own call to the scanner (clamd, [below](#malware-scanning)) passes it (`clean`); until then nobody can open it, and an application whose activity asks for a document cannot be approved or have its in-person step recorded unless at least one of its documents is released and none is still waiting. Found something: `rejected`, its bytes wiped at once. No answer after seven tries over about 20 hours: `failed`, never released (kept and waiting when no scanner answered; see [below](#malware-scanning)) |
| Who may open one | The applicant; the venue's staff; a coach the venue authorised for that activity there, signed in to the MySenam account the venue linked to them, and only once released. Another venue's staff, another customer, another coach or nobody signed in gets nothing, in every state: the same `404` as a document that does not exist, so numbers cannot be probed; one of the people entitled gets `409 SCAN_NOT_RELEASED` for a document not released |
| Handing it out | Through the app only: `Content-Disposition: attachment` for a PDF (a redrawn image inline), `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and a content security policy of its own (`default-src 'none'; sandbox`, set by the middleware for these paths instead of the pages' policy) |
| Record | Every opening: who (customer, staff member or coach), which document, when (`approval_document_access`), kept 730 days and given to the customer with their data |

The structural checks keep out the PDF features attacks use, not every flaw a
PDF reader might have; the malware scan supplements them and replaces none.
Neither makes a file harmless: a clean scan means no signature the scanner
has matched. Reviewers open a PDF in their own reader, outside the app's
origin; no preview is made, and nothing is rendered on the server.

### Malware scanning

Chosen and compared in [ADR 0024](decisions/0024-documents-scanned-before-release-retention-by-purpose.md);
run as in [deployment](../operations/deployment.md#the-malware-scanner).

- **The engine** is ClamAV's daemon, clamd, reached over TCP (`MYSENAM_CLAMD`,
  e.g. `127.0.0.1:3310`) with its `INSTREAM` protocol: the bytes are streamed
  from memory in chunks, nothing is written to disk on the app's side, and no
  paid or remote service sees a document. The scanner sits behind one small
  interface (`src/lib/document-scanner.ts`), so another engine can replace it.
- **What is scanned** is what would be handed out: the PDF as sent, or the
  redrawn image.
- **Lifecycle.** Received → size and count limits → format checked from its
  bytes → stored in quarantine → scanned once the application or answer has
  committed (the customer waits at most 20 seconds for it; a scan still
  running then records its result by itself) → result recorded (status, engine and signature version, the
  signature's name if found, the SHA-256 of the bytes scanned) → released or
  not. A scan claims the document for two minutes, so concurrent or repeated
  scans scan it once; a result is recorded only while the document is still
  pending, so a late or repeated result changes nothing.
- **When the scanner is away, slow or unsure** (`unavailable`, `timeout`,
  `inconclusive`), the try is recorded and the scheduler tries again after 1,
  5, 30, 120, 360 and 720 minutes; after the seventh try the document is
  `failed`, for one of two reasons (`scan_failure`, migration 0159):
  - **`scanner_unavailable`**: the last try found no scanner (none
    configured, no connection, or a timeout or unreadable answer from a
    scanner that then did not answer at all). The document is kept, never
    released, never removed for that, and put back in quarantine by the
    scheduler within a minute of a scanner answering again, then scanned.
    Reviewers and the applicant see it as *waiting for the malware scanner*.
  - **`unscannable`**: a working scanner could not scan it (over clamd's size
    limit, which fails at once, or no usable answer for this document), or its
    bytes no longer match the hash taken when they were checked. Terminal:
    it goes after the quarantine period.

  Never clean by default.
- **Fail closed, no opt-out.** Supporting documents are safety and guardian
  application documents: none is released without a scan that passed. There
  is no setting to take or release documents unscanned (the former
  `MYSENAM_DOCUMENT_SCAN=off` was withdrawn on 27 October 2026 and is
  ignored, with a start-up warning). Exempting a lower-risk class of document
  would be a separate, documented platform-level policy, never a venue
  setting; there is none today.
- **Without a scanner** documents are still taken, into quarantine
  (`pending`), so nothing a customer sent is lost: they wait there, never
  openable, and an application that needs one cannot be approved until a
  scanner is configured and passes it. Applications without documents, and
  in-person steps on them, carry on as before.
- **Scanning again.** Besides the automatic return to quarantine above, the
  platform owner may have a `failed` document scanned again from the
  *Supporting documents* panel (`POST /api/admin/document-policy`, `retry`),
  with a reason; a venue's staff cannot (the document is theirs to review,
  the scanner is the platform's; they ask the applicant for a new file). It
  is allowed only while the bytes are there and their SHA-256 matches the one
  recorded when they were checked, at most three times per document;
  otherwise a new upload is needed, and a document whose bytes are gone or
  changed becomes `unscannable`. A retry puts the same bytes back in
  quarantine for a new round of tries: it never changes them and never
  releases the document; asking again while it waits does nothing more. Every
  request, refused or not, is recorded with the document (who, when, why, and
  once the scan settles its outcome) and in the staff activity log; the
  history goes with the document.
- **Only the server releases a document.** No route takes a scan status; the
  database refuses `clean` without a recorded scan of exactly the stored bytes,
  refuses any change to a settled status but a failed document's return to
  quarantine with its bytes intact (migration 0159), refuses any change to a
  stored document's bytes but the wipe of a rejected one, and any change to
  its recorded hash.
- **Afterwards.** What is left of a rejected or `unscannable` document goes
  after the install's quarantine period (7 days by default), unless a hold
  keeps its application ([privacy](privacy.md#applications-to-be-approved-for-an-activity)).
  The application's history keeps that a document was refused, could not be
  checked, or was put back to be scanned again. Each document removed is
  recorded with the rule that removed it (retention, quarantine or erasure),
  never "no scanner".
- **Health.** The platform owner's *Supporting documents* panel shows whether
  the scanner answers, its engine and signature date and age, documents
  waiting for a scan, waiting for a scanner, refused or unscannable, and
  where documents stored before scanning existed stand; every hour the
  scheduler tells the owners (alert `document-scanner`) when the scanner does
  not answer, none is configured while documents wait, its signatures are
  over 48 hours old or of unknown age, a document has waited over an hour,
  documents wait for a scanner, or one was unscannable
  ([monitoring](../operations/monitoring.md)). `/api/health` stays as thin as
  before: a scanner that is down does not take the site down.
- **Logs** name a document by its number and the signature found, never its
  contents, file name or applicant.
