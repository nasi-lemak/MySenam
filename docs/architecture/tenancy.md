# Tenancy, businesses and staff roles

Authoritative for the boundaries between platform, business, branch and venue, and for what each staff role may do.

## Platform, business, branch and venue

- **Platform**: one install of MySenam, with its own database. Its
  **platform owners** (`admins` with no venue and no business) see and manage
  every venue on it.
- **Business**: on a marketplace, the company that runs one or more venues.
  Its **business managers** (`admins.business_id`) manage every branch of it.
- **Venue** (also **branch**, when it belongs to a business): one place with
  courts. Its **branch staff** (`admins.venue_id`, `admin_branches`) are a
  manager or front desk there and see that venue only; one login may work at
  several branches of one business, with a role at each
  ([one login for several branches](#one-login-for-several-branches)).
- **Customer**: a person who books, with or without an account (`users`).
  Customer accounts belong to the platform, not to a venue.

Money and records belong to a venue (bookings, payments, receipts, its own
gateway account), or to a business where they are shared across its branches
(stored credit, passes and memberships under business scope); see
[whose credit it is](../features/payments-and-credit.md#whose-credit-it-is).

## Managers and front desk

**One tab, three names.** The dashboard's tab for a venue's settings, staff and
integrations is *Venues & staff* to the platform owner, *Branches & staff* to a
business's manager and *Venue details* to a branch's manager
(`src/app/admin/page.tsx`); the documents call it *Venues & staff* throughout,
which means whichever of the three the reader sees.

Branch staff are a **manager** or **front desk** (`src/lib/roles.ts`), chosen
when they are added under *Venues & staff* and changeable there by whoever
manages them ([who manages staff accounts](#who-manages-staff-accounts)).
Staff who were there before this existed are managers, so nobody lost
anything; new ones default to front desk.

| | Front desk | Manager |
| - | :-: | :-: |
| Bookings: make, mark paid (and how), check in, move, change, cancel, no-show, correct the customer's details | ✓ | ✓ |
| Giving back a counter payment taken on an earlier day, on cancelling ([cancelling a booking paid at the counter](../features/payments-and-credit.md#cancelling-a-booking-paid-at-the-counter)) | | ✓ |
| Kit hire, passes, memberships and credit sold at the counter, blocking an hour | ✓ | ✓ |
| Courts and prices, classes, leagues and tournaments set up or changed | | ✓ |
| Venue details, closures, outages, who it is for, house rules, pay to hold | | ✓ |
| Payment account, refunds, voiding passes, memberships and promo codes | | ✓ |
| Promo codes, notices, photos, WhatsApp, the marketplace invoice | | ✓ |
| Reports and the staff activity log | | ✓ |
| Overriding a venue policy for one booking at the counter, where the venue allows it, with a reason ([manager overrides](../features/booking.md#manager-overrides)); which policies may be overridden; unblocking a number, with a reason | | ✓ |

The table summarises; the rule itself is one list of addresses and methods,
`MANAGER_ONLY` in `src/lib/roles.ts`, applied in `requireAdmin` for every
admin route, so a new route cannot forget it. Anything not on that list is
open to front desk, which includes the desk tools added since the table was
written (rain-outs, weekly blocks, charging bookings to company accounts,
marking their invoices paid, customer notes, paper waivers, answering hire
enquiries). `tests/roles.test.ts` checks each line names a real route, that
front desk is refused there and a manager is not.

Because open is the default, `tests/admin-route-classes.test.ts` makes the choice
explicit: every `METHOD /api/admin/...` handler is listed in one table as `manager`
(on `MANAGER_ONLY`), `owner` (the platform owner's, checked inside), `desk` (open to the
desk on purpose) or `account` (signing in and one's own account), and the test fails for a
handler that is not in the table, for one in it that no longer exists, and for a class
that disagrees with `MANAGER_ONLY`. A new route cannot reach the desk by being forgotten. (Audit 9
found two the desk could reach that its siblings refuse, and moved them to `manager`: `PATCH /api/admin/outages`,
which closes the late hours of an outage as taking a court out does, and
`POST /api/admin/admins/:id/two-factor-reset`, which the handler already refused the desk.)

### Looking a customer up

The customer table belongs to the whole marketplace and anybody can sign up as a venue, so what staff may learn of an
account from an email or number is bounded (`src/lib/customer-lookup.ts`,
[ADR 0057](decisions/0057-staff-lookups-masked-secrets-and-an-audit-trail-for-owner-decisions.md)):

- **The counter's lookup** (`GET /api/admin/wallet?q=`) finds only a customer with a relationship with the member of staff's own venues:
  a booking (by account, or by the email or number the venue was given), credit, a pass, a membership, an access-list
  entry linked to the account, or a participant they are guardian of. Anybody else is "not found", whatever they hold elsewhere.
  The platform owner, and an install that is one business's own (not the marketplace), are not narrowed. Every lookup is throttled:
  30 an hour for one staff account, 120 for one address.
- **Linking a sale or a record to an account by the email a customer read out** (a pass, a membership, a sign-off, a guardian, a coach,
  an access-list entry) needs no relationship, since linking creates one. It is throttled the same way, is not offered from a venue that has
  not gone live (`LOOKUP_NOT_LIVE`, 403), and a guardian invitation started with an email and no name does not show the account's name.
- Lookups by number within one venue's own records (customer notes, participants, entries, strikes) are scoped to the venue and are not
  affected. The counter form's lookup as a number is typed (`GET /api/admin/customer-lookup`) is one of them: only that venue's own
  bookings on a number beginning with what is typed, never an account, and counted per staff account (240 an hour)
  ([a walk-in at the counter](../features/venue-operations.md#a-walk-in-at-the-counter)).

### What the front desk is shown

The dashboard shows the desk only what it may do (audit R8 X1-5), from the
same list. `/api/admin/auth/me` answers, with who is signed in, `may`: for
each control the dashboard asks about (`STAFF_ACTIONS` in `src/lib/roles.ts`,
each a request one of its screens makes), whether `MANAGER_ONLY` lets this
account make it; the dashboard keeps no list of its own
(`components/admin/StaffMay.tsx`). For front desk:

- What a manager changes is shown **read-only**, under one line saying *A
  manager changes this* (in the staff languages), with its buttons hidden:
  *Venue details* (the venue's details, hours, pin, facilities, photos,
  extras, WhatsApp, who it is for, house rules, overrides, waiver,
  cancellations, booking alerts, calendar feed, tax, time zone, notices,
  closed days, blocked numbers, reviews, the marketplace invoice), *Courts &
  rates* (prices and courts, linked courts, booking rules, peak hours and
  holidays, sport rules, headings, concessions, features, outages, adding
  courts and activities, online applications' settings, supervised
  attendance; the door code can be read, not changed), *Classes* (scheduling,
  changing, cancelling, coaches), *Credit & passes* (cancelling a pass,
  membership or voucher, giving days back, suspending, correcting who a
  membership covers, membership plans, the venue's passes, promo codes and
  how they combine, voiding a counter sale, opening, changing, invoicing and
  closing company accounts), *Tournaments* (setting up a tournament or a
  competition, a tournament's rules, letting a correction's knock-on stand or
  replaying it, choosing a final's last places, calling a match to its court,
  deciding what happens when nobody comes and the day's settings: `tournamentDay`),
  *Leagues* (setting one up;
  a forming season's start and the buttons to start, end or stop are not
  shown). Read-only fields are drawn as text, without the frame of a field
  that takes typing. *Courts & rates* and *Venue details* are not in the
  desk's navigation (its areas are Today, Customers & sales and Programmes,
  and the guide); opened by their address they are read-only as above
  ([the staff dashboard](../features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields)).
- What only opens or closes a section stays usable, so the desk reads what is
  behind it: *Facilities*, *Photos*, *Extras*, *WhatsApp*, *Who it is for*
  (its access list), *House rules*, *Manager overrides*, *Waiver* and
  *Notices* open for the desk as for a manager, read-only inside, as does
  every folded section (*Different hours on some days*, *More* in booking
  rules, *Changes and reviews* under tax).
- Controls that are only buttons are not shown at all: *Block number* and
  letting strikes off in the day list (the strike count still shows), whose an
  older induction is, *Ask to go live*, clearing or keeping
  [test bookings](../product/marketplace.md#test-bookings-before-going-live)
  (the list still shows), and in a tournament closing entries, making the
  draw, changing its details, saving it as a template, calling it or a
  competition off, and on the day the buttons to call a match, mark it started
  or take the call back, the choices when nobody comes, and the day's settings
  (the *Now and next* board itself is read by the desk); in a league of teams giving a forfeit
  and deciding a captain's or the desk's request for one (the desk may ask for one;
  `teamFixtureForfeit`, `teamForfeitDecide`), and in a climbing event reviewing a correction an
  official asked for (`correctionRequestDecide`). Three a route refuses the desk by what is asked rather
  than by address (moving a fixture, a correction once the knockout has moved
  on, disqualifying) follow the same answer as the draw (`tournamentRun`):
  the desk is not offered them, and a result the knockout has moved past
  leaves it with the refusal rather than the correction's review. Entries,
  check-in, payments, seeds, officials' links and results stay the desk's,
  as do a league's players, payments and results.
- What the desk may not even read is not asked for: retention holds on
  applications, a customer's data request, staff accounts.
- The set-up checklist is a manager's: ticking it off or hiding it is in
  `MANAGER_ONLY`, and it is not shown to the desk.

The server's refusals are unchanged and stand regardless.
`tests/components/desk-sees-what-it-may.test.tsx` renders the main tabs
(tournaments and leagues too, with a tournament taking entries, one under
way and a league's season running) and the dashboard as front desk and as a
manager, against the app's own routes and the demonstration data, and uses
every control on screen: nothing the desk can press asks for anything
`MANAGER_ONLY` refuses it or is refused at all, and the manager's run
reaches each manager's control.

### Who manages staff accounts

| | Platform owner | Business manager | Branch manager | Front desk |
| - | :-: | :-: | :-: | :-: |
| Platform owners | ✓ | | | |
| Business managers of their business | ✓ | ✓ | | |
| Managers at a branch | ✓ | ✓ (their business's branches) | | |
| Front desk at a branch | ✓ | ✓ (their business's branches) | ✓ (their own branch) | |
| Staff working at several branches, their branches and roles | ✓ | ✓ (their business's branches) | | |

Managing means inviting (or, where the install cannot send email, adding with
a password), correcting the name and address, changing the role, and
removing ([staff invitations](authentication.md#staff-invitations)). A branch
manager (a manager at one venue, `isBranchManager` in
`src/lib/staff-accounts.ts`) sees every account at their branch and manages
its front desk, and only as front desk: they never add a manager or make one
(a business manager or the owner does), so a branch manager cannot make a
fellow manager in two steps.
Nobody removes their own account or changes their own role; the last platform
owner and a business's last manager stay. **Removing** an account signs it
out everywhere at once (its sessions and sign-in tickets go with it), and
what it recorded (bookings, sales, credit, inductions) stays, without it
(migration 0251); the
activity log keeps the name. The API keys and webhook addresses the account owned
stop with it (and with being made front desk), each logged, while the venue's own
ones the person made keep working and are counted for the manager to review or
rotate ([ADR 0064](decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md),
[the public API](../integrations/external-api.md#public-api-and-webhooks)). Two-factor resets stay the owner's and a
business manager's ([two-factor authentication](authentication.md#two-factor-authentication-2fa)).
Every change is logged, and every refusal is in the staff languages.
`tests/staff-accounts.test.ts` covers who may do what across branches.

## Businesses with several branches

On a marketplace, every venue belongs to a business, and a business can have
any number of branches. Approving an application creates the business, with
that venue as its first branch and the applicant as its manager.

- **Managers** sign in once for every branch. The day list, schedule,
  reports, classes, credit, messages and invoices cover all their branches,
  with a branch picker wherever a screen is about one; *Reports* can also show
  every branch side by side with their total, which the platform owner can do for
  any one business and a branch's own staff never can
  ([all branches at once](../features/reporting.md#all-branches-at-once)). They add and remove
  their business's staff, and add branches under *Branches & staff → Add a
  branch*. A branch's own manager runs that branch's front desk
  ([who manages staff accounts](#who-manages-staff-accounts)).
- **Branch staff** see their own branch and nothing else, or, working at
  several, the one their session chose
  ([one login for several branches](#one-login-for-several-branches)).
- **New branches** start as drafts the manager sets up, and go live like the
  first one did — on the platform owner's approval, or on their own where the
  install sets `MYSENAM_AUTO_APPROVE_BRANCHES=on` and the branch's pin and
  address agree (see *Checking a venue is real*). A new branch may
  [start from another's set-up](#starting-a-branch-from-another), and one that
  never went live or sold anything may be
  [removed](../features/venue-operations.md#removing-a-branch-still-being-set-up).
- **Credit, passes and memberships** bought at any branch work at every
  branch of that business, and nowhere else. A member pays each branch's
  member rate wherever they play, and is not sold a second membership at
  another branch while the first runs. A customer sees one balance under the
  business's name, and the business, not a single branch, is shown as owing
  it.
- **Venues that joined one at a time**, before businesses existed, can be put
  together by the platform owner under *Venues & staff → Businesses*,
  choosing which of their staff become managers.

### One login for several branches

Somebody who works at more than one branch of the same business has one login,
with a role at each: front desk at one, a manager at another
([ADR 0092](decisions/0092-one-login-for-several-branches.md)). The branches an
account holds, each with its role, are rows of `admin_branches` (migration
0383); an account of one branch has one row, a business manager none (they
manage every branch), and `admins.venue_id` and `admins.role` stay as the home
branch and its role there, kept in step with its row. A branch of another
business is refused, by `src/lib/staff-accounts.ts` and by the database.

- **The role at the venue, never the account's.** `roleAt` in
  `src/lib/admin-auth.ts` is the one answer to what somebody may do at a venue;
  SQL that asks who works where (alerts, counts, who may hold an API key) reads
  the view `staff_venue_roles` over the same rows.
- **One branch at a time.** An account holding several is asked on the
  dashboard which branch it is working at, each shown with the role there, and
  the choice is kept for the session (`POST /api/admin/auth/branch`); *Switch
  branch* in the header asks again. Every request of the session is then read
  as an account of that branch alone with the role held there, so
  `MANAGER_ONLY` and `denyVenue` apply as for anybody else: front desk at A and
  a manager at B is refused a manager's actions at A and allowed them at B.
  Until a branch is chosen, every admin route but signing in, out and choosing
  answers `409 BRANCH_REQUIRED`. Pages outside the admin routes (the counter
  booking, `getActingStaff`) see the same session at the branch it chose; one
  that has not chosen, and an AI assistant's consent page, read the account as
  a whole, reaching its branches with the lowest of its roles.
- **Managed by a business manager or the platform owner** under *Branches &
  staff*: another branch given with a role, the role changed at one, a branch
  taken off (never the last; remove the account instead). A branch manager
  manages none of it, even at their own branch, and sees it listed.
- **Taken off at once.** The account's branches are read on every request:
  a branch taken off is out of reach at the next one, its sessions there choose
  again, and the person's own API keys and webhook addresses at that branch stop,
  each logged ([ADR 0064](decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md)).
- **What follows the role there:** a person's keys and webhook addresses work at
  a branch where they are a manager only; an assistant connected to a branch acts
  with the role there; the activity log records the role each entry was done
  with (`staff_actions.acting_role`), an assistant's entries too; approving a
  safety assessment or recording a sign-off is decided by the role at that
  venue; the shift calendar lists every branch's shifts; a new address waiting
  for the account is withdrawn when it is given more, and refused on accepting
  if whoever asked may no longer manage it; two-factor rules hold the account to its
  highest role ([two-factor authentication](authentication.md#two-factor-authentication-2fa)).

`tests/staff-branches.test.ts` sweeps every admin route for such an account
([security](security.md#one-login-for-several-branches)); what is left is in
[known limitations](../roadmap/known-limitations.md#one-login-for-several-branches).

**One invoice a month per business**, with a line for each branch and its
fee. Its managers pay it, online or otherwise. A venue that is not in a
business is still invoiced on its own, and invoices issued before a venue
joined a business stay as they were.

### Starting a branch from another

*Add a branch* offers **Start from** one of the business's branches the
manager sees (`copyFrom` on `POST /api/admin/branches`; `src/lib/branch-copy.ts`).
Its settings are copied in the transaction that adds the branch, so the new
one prices and offers what the other does and the manager changes only what
differs; the branch is a draft like any other, and the copy is in the
activity log (`venue.branch_added`). A business manager's (`MANAGER_ONLY`);
only a branch of their own business.

**Copied**, as the source stands: the venue's settings named in
`VENUE_SETTINGS` (opening and staffed hours, booking limits and how far
ahead, holding unpaid and deposits, weekly series, guests, peak hours,
cancellation, late shares, strikes and refunds, last-minute prices, the free
hour for regulars, discount stacking, choosing a coach, asking for reviews);
its hours from a later date (`venue_hours_changes`, in force and waiting);
each court not [retired](../features/venue-operations.md#retiring-a-court) with every setting but its door code and unstaffed opening, with
its activities at their rates, the courts it takes when booked, its rates and
own hours from a later date (`court_changes`) and its booking rules; the
venue's booking rules, sport rules, holidays still to come, the waiver in
use, what is asked before approving somebody online, competition templates,
and what is on sale and not retired: concessions, extras, membership plans
and passes (not a coach's lesson pack).

**Not copied**, and why: anything of a person or of money (bookings,
customers, staff and coaches, memberships, passes and credit sold, receipts,
accounts, notes, access and blocked lists, photos, reviews, messages);
accounts and secrets of the branch's own (payment gateway, e-invoicing, API
keys, webhooks, calendar links, door codes, WhatsApp); what belongs to its
own place (name, address, pin, time zone, facilities, emergency details,
closed days, notices); declarations its own manager makes (tax registration,
a deduction tax reviewed by an adviser, which policies managers may
override); who may book (members only or private) and promo codes; and
booking alerts, which start off. A court whose main activity is the source
venue's own (not its business's) cannot be offered by another branch: it is
left out, and named.

`tests/branch-copy.test.ts` checks that the copy prices and opens as its
source does, today and on a date its hours and rates from a later date apply
(member, peak, holiday and second-activity prices, starts, linked courts),
and that no table outside the copied ones holds anything for the new branch.

### The venue guide's scope

The guide ([venue guide](../features/venue-guide.md), ADR 0028) is read per
venue and keeps nothing between requests, so there is no copy of one venue's
configuration to serve to another. `readVenueProfile(venueId)` queries by that
venue's id alone and holds counts and settings, never a key, a tax identifier
or a person's details. Its routes ask the same two questions as any admin
route: `requireAdmin` (the setup routes are in `MANAGER_ONLY`, so the front
desk is refused them) and `denyVenue`, so a branch manager reads and writes
only their own branches and a business manager only their business's. The
guide's own table, `venue_guide`, is one row per venue, removed with it. The
role a guide is *for* is taken from the session, never from a parameter:
`as=` on the playbook may ask only for a role at or below the caller's. A
branch started from another's set-up is a venue of its own and gets no row
and no answers from its source. `tests/guide-profile.test.ts` holds these
(another venue's marker is never in a profile, plan or readiness; a branch
manager of one venue, a business manager and the desk are refused another's).

## A venue business's own copy

The same code runs as the shared MySenam marketplace and as one business's own
booking site under its own name. An own copy is a separate install with its
own database, so its customers, credit and money never sit beside anybody
else's; its owner signs in as the platform owner and sees every one of their
branches, and only theirs.

Each copy is its own Droplet, set up with the same kit
([`deploy/digitalocean`](../../deploy/digitalocean/README.md)) and with `SITE_NAME`
set in its `/etc/mysenam/env`. Every copy deploys from the same repository, and
`mysenam-deploy` on each puts the new version live; a deploy restarts the app
for a second or two, so do it outside opening hours.

## How the boundaries are enforced

Every admin route calls `requireAdmin` (`src/lib/admin-auth.ts`), which also
turns front-desk accounts away from the routes in `MANAGER_ONLY`
(`src/lib/roles.ts`); a route that names a venue then calls `denyVenue`, so
staff get a `403` for another venue's data even by calling the API directly.
A booking found by its code or its id calls `denyBookingVenue` instead:
another venue's code or id answers `404`, as an unknown one does, so neither
confirms a booking elsewhere (`tests/qr-check-in.test.ts`,
`tests/booking-id-other-venue.test.ts`).

That is checked by tests rather than by care. `tests/routes.test.ts` globs
every route under `/api/admin` and `/api/my`, calls each exported method with
no cookie, and fails on anything that does not answer `401`, so an endpoint
added without `requireAdmin` fails CI; `tests/admin-handlers-check-session.test.ts`
reads every handler's code and fails one that does not reach `requireAdmin`
or `requireOwner` (itself, through its file, or through a listed library
guard), with the sign-in routes listed with why. On top of that sweep, the venue
boundary and owner-only routes are checked with real sessions (own venue
`200`, another venue `403`, a venue's staff on a platform-wide route `403`),
`tests/roles.test.ts` checks every `MANAGER_ONLY` line against a real route,
and `tests/branches.test.ts` covers business managers across branches.
`tests/staff-branches.test.ts` sweeps every route for a login working at
several branches ([one login for several branches](#one-login-for-several-branches)).

`tests/tenant-sweep.test.ts` checks the comparison itself, on every route. A
second venue is filled with a booking, class, promo, pass, membership, extra,
notice, tournament, league, company account, online payment and staff, every
name carrying a marker. Every method of every admin route is then called by
a manager of the first venue with every identifier it might read (path,
query and body) set to the other venue's, and must neither answer with the
marker nor change any of the other venue's rows. The routes that refuse such
a request for its shape before looking at the caller (account invoices,
blocks, reschedule, kit hire, no-show, refunds, counter payment, credit) are
then asked again in the right shape and must answer `403` or `404` with
nothing changed. The same sweep runs between two customers over every
route under `/api/my`. Removing a venue check from a route makes it fail
(tried on reports, court editing and a customer's cancellation).
