# Personal data and retention

Authoritative for data export, erasure and the retention schedule.

Malaysia's PDPA gives a person the right to see what is held about them and to
have it removed, and expects data to be kept no longer than its purpose needs.
Three obligations, three functions in `src/lib/privacy.ts`: **export**, **erasure**,
**retention**.

## A phone number is not identity

This is the constraint everything else follows from. A phone number typed
into a booking form or a registration form proves nothing: anybody can type
any number. An account *can* prove its number with a code
([checking a customer's phone number](authentication.md#checking-a-customers-phone-number)),
which is recorded as `users.verified_phone`, but bookings, passes and
memberships made at a counter or as a guest carry only a typed number. Keying
"your data" on the phone number would therefore mean:

- **registering with a stranger's number dumps their booking history**, and
- **closing that account cancels the stranger's upcoming courts.**

So export and erasure follow `user_id` and nothing else, and the account
page lists passes and memberships by account, not by matching the account's
phone number against the one a pass was sold to (a pass code is bearer
money). Where a proved number is what grants something — charging a company
account, for example — the code compares `verified_phone`, never the typed
one. `tests/impersonation.test.ts` holds this rule.

That leaves a real question the counter has to answer: a pass sold across a
desk has no account on it. Staff can add one at the point of sale — there is an
"account email (optional)" field on both forms — and email is the right key
because an account is identified by it, exactly one account can hold it, and
the person is standing there to say it. A pass with no account on it simply
does not appear on anybody's page, and the page says so rather than implying
nothing was sold.

Memberships follow the same rule online. A membership is still sold against a
phone number, and at the counter (or through the venue's API key) staff take
the number on their word, since they see or know the person. Online, its rate,
its longer booking window and entry to a members-only venue or tournament go
only to the account it is linked to (`memberships.user_id`, set when it is
bought online or when staff sell it to an account), or to the account whose
own number it is, proved with a code. A guest, or an account that only typed
the number in, books at the public price. Until October 2026 typing the number
was enough, a trade made so members need never sign in; the owner decided a
typed number is not identity, and the old rule's test now pins the new one
(`tests/impersonation.test.ts`, `tests/member-identity.test.ts`). The same goes
for an account's waiting-list places: those it joined, or on its proved
number, not every place queued on a number it typed.

A members-only or private venue's own list follows the same rule. Online, an
entry on it counts only for the account staff linked it to (by the account's
email or the number on it, checked against the name and email shown), the
account that accepted the invitation a resident emailed for their guest's
entry (signed in with that address), or an account that has proved the entry's number
([who a venue is for](../features/booking.md#who-a-venue-is-for-public-members-only-private);
`venue_access_list.user_id`). A number typed on an account opens no private
venue, whether or not the install checks numbers, so on an install without
phone checks staff link each resident before relying on online access. The
link is the account's: its data export lists the entries linked to it, and
erasing it unlinks them, leaving the venue's list as it was
(`tests/access-accounts.test.ts`).

## Asking a venue in person

The account page's *Download my data* (`/api/my/data`) covers what is filed
against the account: bookings, credit, passes and memberships sold to it
(with the participant each is for and the dependants a family one covers,
each [suspension](../features/pricing.md#suspending-a-membership) of it with
its dates and reasons, and memberships bought online as chosen and what
became of each), places on
venues' lists linked to it, games (the title of each they host, and any no-show mark made about them: its reason, status, scope, the player's own answer and the review's note; [open games](../features/matchmaking.md#no-show-marks)), the playing profile, people blocked, reports made and community
groups, its bookings listed as looking for an opponent and its requests to play ([below](#finding-an-opponent)), teams, leagues, tournaments and ladders (an entry or place it made for a child it no longer acts for is kept as its own act only: which event, the venue, when it entered or joined, when it paid and agreed, never the child's name, declared date of birth, status, box, finish, rank or challenges; nothing is deleted to keep them out), receipts and credit notes, the e-invoices made
for its receipts with the buyer details given ([below](#e-invoice-records)), each authorisation it gave for a child's full name on public pages
([below](#minors-names-on-public-pages)), waiting-list places,
gift vouchers used, applications to be approved for an activity (answers,
declarations, history, the documents still held with who opened them, and
what is kept of those already deleted), and the messages still
kept about its bookings or sent to its address. Its file says what it leaves out: anything filed against a phone
number at a counter.

For that, the venue's manager has *Venues & staff → A customer's data*
(`/api/admin/data-request?venueId&phone`). After checking who is asking, the
manager downloads everything that venue holds against the number, however it
was typed: bookings with arrivals, no-shows and late cancellations, waiting
lists, passes, memberships, inductions, activity sign-offs, applications for
an activity (answers and history; documents counted, not copied), the venue's
own list, blocks, receipts, gift vouchers bought and WhatsApp messages. It reaches that venue
only. It is for managers only (front desk is refused), and each download goes
in the activity log with the last four digits of the number.

## Customers brought across

A venue moving onto MySenam may bring the customers it already has across from
its own records: WhatsApp, a paper book, a spreadsheet or another app
([bringing your customers across](../features/venue-guide.md#bringing-your-customers-across),
`src/lib/customer-import.ts`, migration 0369). What it brings, and where it comes
from:

| Data | Source | Held as | Kept |
| ---- | ------ | ------- | ---- |
| A customer's name, phone number, and email where given | The venue's own records, pasted by its manager | `venue_customers`, one per number per venue | until an account on that number (or the one it proved) is erased, or 730 days after it was brought across, whichever is first (`importedCustomerDays`); by then a customer who books is known from their bookings |
| A note on the number | The venue's records | The venue's [note on a customer](../features/venue-operations.md#notes-on-a-customer), with its history | as any note |
| A membership, a pass, a weekly booking | The venue's records | As sold or booked at the counter, against the number | as each is kept now |
| An opening credit balance | The venue's records | A line on the credit ledger of the account found by the email given | as any credit (the money is kept) |
| Who brought them across, and when | MySenam | `customer_imports` (the manager's account and name, the kind, the counts), named by each row made; one line in the activity log | the import record with the venue; the log two years |

**The venue is the controller** of what it brings across: it decided to collect it,
from its own customers, before MySenam held it, and it decides to bring it here;
MySenam holds it for the venue, as it holds the venue's bookings
([where personal data is kept](#where-personal-data-is-kept), with the same open
question for a lawyer). Bringing a customer across makes **no account**, records
**no marketing consent** and **sends nothing** to anybody; the customer is told
nothing until they next book or are booked as usual. Nothing is collected that the
venue did not already hold, and no ages, guardians, children or identity documents
are brought across. The number is the venue's own key for its record; as everywhere
([above](#a-phone-number-is-not-identity)) it is not identity: credit goes to an
account found by its email, never by the number. What a venue brought across is in
its *A customer's data* download for that number, and in the data an account
downloads for its own number; it is erased with that account, as a venue's note on
the number is.

## Erasure keeps the books

A booking is also the venue's accounting record, so "forget me" cannot mean
"make the takings disappear". The account's own bookings are the ones it
made and those it lists as its holder's (`ACCOUNT_OWN_BOOKING` in
`src/lib/store.ts`): a guest's booking under its confirmed email, one it
claimed by its checked number, never one that only shares a phone number. Its
data download lists them, and closing it makes them the account's first, so
each step below takes them; a child's go with the child. Closing an account:

- cancels its upcoming bookings, releasing the courts, each on the
  customer's own terms, as if they had cancelled it themselves, through the
  one cancellation money path (`cancelForErasure` in `src/lib/store.ts`):
  free up to the venue's cutoff, everything going back as it was paid
  (what was paid online owed back, and sent back to the card where the
  venue's gateway can, never into credit the account no longer has; shares
  friends or players paid owed back; a company account credited); after the
  cutoff, the venue keeps its late-cancellation fee, or, where it allows no
  late cancelling, what was paid, the court being freed rather than left
  empty. The receipt is credited for what goes back, the credit note naming
  nobody like the rest, and each freed place goes to whoever has waited
  longest. A booking already under way stands, as an hour played;
- replaces the name, phone and email on every booking it owns with `(removed)`,
  **keeping the hour and the price**;
- strips the holder from spent passes and lapsed memberships, and clears the
  reasons given for suspending its memberships (their dates stay);
- takes its name, phone and account off its receipts and credit notes, and
  off those of its bookings that carry no account (a deposit paid online, a
  credit note on a company account the booking was charged to, which keeps
  the company's name), and every name inside their lines: whom the court
  time was for, whose place a price was, who was taken off, whom a
  membership covers ([below](#receipts-and-credit-notes));
- takes it off every waiting list it joined, passing a place it was waiting
  for or had been offered to the next person, and deletes those entries;
- takes it out of open games still to come, passing a freed place on, and
  deletes with the account its playing profile, blocks either way, reports
  about it, community memberships and the groups it organised; reports it
  made stay with the reporter's name removed;
- withdraws its requests to play another team's booking still to come (a
  match ended, its booker told, a half paid owed back by the venue) and ends its
  listings, then deletes both with the account (`forgetOpponentsOfUser`;
  [below](#finding-an-opponent));
- **online payments** it made (for its bookings, its top-ups, its membership or pass, its place in an open game or a tournament): the
  payer's name and number typed when paying become `(removed)` and nothing; the payment (amount, refunds, gateway bill, who it was
  for in the books) stays. A payment that is not provably theirs is never touched on the strength of a number
  ([below](#online-payments-messages-and-webhook-deliveries));
- **messages** to its account's email, to the number its account proved, or about its bookings: the address or number, subject, text
  and parameters become `(removed)`; what remains is that a message of that kind went, and when (a venue's count of messages sent
  needs it). One still waiting to go is given up, so nothing is sent to an erased person;
- **webhook deliveries** about its bookings: one not yet sent to the venue's own systems is dropped, and one that was keeps only its
  id, type and time; a cancellation or move **notice** for its bookings keeps only that it was made;
- deletes the account and its sessions;
- deletes its applications to be approved for an activity, with their
  answers, documents and any slot they held, keeping only the bare facts of
  each, linked to nobody ([below](#applications-to-be-approved-for-an-activity));
  a sign-off already given stays, as the venue's record, no longer linked to
  anybody's account;
- ends its relationships to the participants it managed
  ([below](#participants)): a participant another guardian still acts for, or
  whose own login is linked, stays with everything that is theirs; one left
  with nobody (and no application resting on them) is deleted, first taking
  back any sign-off or induction still in force for them, so nothing left
  behind counts for anybody; their places on bookings, sign-offs, inductions
  and waivers signed on their behalf stay as the venue's records, linked to
  nobody;
- clears what it reported to the platform's operator ([support cases](#support-cases)): each case it made signed in or
  from its address keeps only that it existed, its topic, venue and dates;
- also removes, by the account's numbers, staff notes and their history, places on company
  accounts' booker lists, concession proofs, private hire enquiries and
  marketing consent; and keeps signed waivers, as the venue's record of
  consent ([venue operations](../features/venue-operations.md#waivers));
- keeps the e-invoices made for its receipts, with the buyer details the
  customer gave for their own, for the statutory period: a legal obligation
  of the venue, not part of the profile ([below](#e-invoice-records)).

### Online payments, messages and webhook deliveries

These were the records an erasure used to leave the person in (audit 9, G6). `src/lib/erasure-traces.ts` holds the one
rule for each, run in the erasure's own transaction before the bookings stop being linked to the account, and the data export
uses the same predicates, so what is erased and what is exported are the same set:

- **`online_payments`**: `payer_name`, `payer_phone`. Provably the account's: linked to its bookings
  (`online_payment_bookings`), or its top-up, membership, pass, open-game place or tournament entry. A payment made by a guest who
  merely typed the same number is not matched: a number is not proof. After `bookingIdentityDays` (730) the retention run
  anonymises the payer on every payment, account or not. **Nothing financial is deleted**: amounts, refunds, the gateway's bill and
  the booking link stay, as the books and the gateway's own records need them.
- **`messages`**: matched by booking, by the account's email, or by the number the account proved. Scrubbed, not deleted: the
  venue's WhatsApp usage and its message counts read the rows' kind, status and date.
- **`webhook_deliveries`**: matched by the booking code in the payload (the payload names the booking by it).
- **`urgent_notices`**: matched by booking.

What an erasure cannot reach: a message a venue's staff were sent about an erased customer that names them but is not tied to one of
their bookings (kept until the 90 days above), and a copy of anything a venue's own system already received from a webhook, which is
the venue's. The export (`exportCustomerData`) now lists the account's online payments with the payer's name and number as held,
and the webhook deliveries still held about its bookings; a venue's export by number (`exportPhoneData`) lists payments with that
number as the payer's.

`tests/erasure-scan.test.ts` scans every text column of every table for an erased account's email, number and name, and fails for
any table that still holds them; it also holds `HOLDS_PEOPLE`, the list of every table with a column that looks like a person's
details (an email, number, payer, recipient, holder's or contact's name, payload) with how erasure or retention treats it, and fails
when a new table with such a column is not named there.

It refuses while the customer is owed something — stored credit, a live pass, a
running membership — because `wallet_entries` cascades from `users`, so erasing
the account would destroy the only record of whose money the venue is holding.
For the same reason it refuses, with nothing changed, when cancelling its
upcoming bookings would put credit back into it (a booking paid from stored
credit): the customer cancels those first, then spends the credit or asks the
venue to refund it. Entries go back to the pass that paid: one of the
account's own still running already refuses the erasure, and any other stays
with whoever holds it. Tested in `tests/erasure-money.test.ts`.
**Except at a venue closed for good** ([closing a venue for good](../product/marketplace.md#closing-a-venue-for-good),
[ADR 0093](decisions/0093-a-venues-close-down.md)): once the platform owner has marked it closed, after settling or marking settled
what it owed, its credit (where every venue sharing that credit is closed too), passes and memberships can no longer be used and
no longer hold the erasure. The record of what was settled, and how, is the close-down's and the activity log's, kept as the
venue's records are. Credit still spendable at another open branch of the business still holds it. Tested in
`tests/venue-close-down.test.ts`.
It also waits while a hold keeps one of the account's applications for a legal,
safety or dispute reason ([below](#holds)), and says so.

### A split payer's name to the booker

A friend paying a share of somebody's booking through the booker's split
link types a name and a number (and, if they like, an email) for the venue's
payment page; they are kept on the payment (`online_payments.payer_name`,
`payer_phone`) as any payer's are. **The booker sees the name, and only the
name**, beside the share it paid, on their own booking, fetched with the
booking's code and number
([who has paid](../features/payments-and-credit.md#splitting-the-cost-with-friends)).
The friend's page says so before they pay. The number and email are never
shown to the booker; the friends' page names nobody who paid; staff see
payers as they see any online payment. Erasure and retention change the name
to `(removed)` as above, and the booker then sees the share as paid, by
nobody named. Decided by the team, 22 November 2026: the friend gives the
name to pay the booker's own booking, at the booker's invitation, and the
booker needs it to know whom to settle up with.

### Support cases

A customer's *Report a problem* and a venue's staff member's *Contact MySenam* each make a support case
(`support_cases`, `support_case_entries`, migration 0375; [support cases](../operations/pilot-daily-operations.md#support-cases)):
what it is about, an optional booking code (and the booking that has it), the message, the email to reply to, the
language, the account when signed in, or the venue and the staff member's name. The operator's replies and internal
notes are kept on it. **Only the platform owner reads cases**; nobody else, a venue's staff included, is shown one. The
emails it sends (*We got your message*, each reply) are ordinary outbox messages, kept and erased as messages are; *We got
your message* never repeats what was written, so the form cannot carry somebody's words to a stranger's inbox.

- **Kept two years after closing**, then deleted with its replies and notes (`supportCaseDays`, decided by the team on
  23 November 2026). A case still open or waiting is never deleted; reopening one starts the period again.
- **Erasure** of an account clears every case it made signed in or from its address (not a venue staff member's case
  sent with the same address): the message becomes `(removed)`, the address, the booking code and the link to the booking
  go, every reply and note is deleted, and the case is closed. That a case existed, its topic, its venue and its dates
  stay until it is deleted. Re-applied after a restore, as the rest of an erasure is.
- **Export**: an account's data export carries the same cases (`supportCases`), with what it wrote, the replies and the
  internal notes, as notes venues keep on a customer are carried.
- A staff member's case is the venue's dealing with the platform: it keeps the name the staff member had then, and is
  deleted on the same period after closing.

### Messages to everyone booked on a session

A venue's staff, or the session's own coach, may send a short message to everyone booked on one class session or lesson
([programmes](../features/programmes.md#a-message-to-everyone-booked-on-a-session); `session_messages`, migration 0379;
decided by the team on 23 November 2026, the owner having delegated it).

- **Purpose.** To tell the people booked something about that session (a change of kit, where to meet, a delay). It is
  a service message about a booking, not marketing, so it rests on the booking and asks no marketing consent; for that
  reason it goes only to people with a place on that session (and a child's guardians who asked for copies of the
  child's reminders), only from a week before the session until a day after it, and at most three times a session.
- **What is kept.** The text as written, who sent it (the staff account or coach and the name they had then), when, how
  many addresses it went to, and the ids of the bookings it could not reach. No address, number or name of a recipient
  is copied into it. The emails themselves are ordinary outbox messages, kept and erased as [messages](#online-payments-messages-and-webhook-deliveries) are.
- **Who sees it.** The venue's staff, on the roster, with the names and numbers of those not reached so they can phone
  them; the session's coach, at their link, the messages and the counts only, never an address or a number.
- **Retention.** Deleted **90 days after it was sent** (`sessionMessageDays`), as the outbox's copies are. The text is
  what staff or a coach typed: if it names somebody, an erasure does not find it there, and it goes with the 90 days.

## Retention

| What | Kept | Then |
| ---- | ---- | ---- |
| Door codes shown | 180 days | deleted |
| What a venue's door or turnstile was answered: the key, the door, allowed or not and why, the account's or booking's id ([below](#doors-and-turnstiles)) | 180 days | deleted |
| Arrivals at the desk | 365 days | deleted |
| Entries with no set time: who came in, where, on what and when ([entry](../features/venue-operations.md#entry-with-no-set-time)) | 365 days | deleted (a pass's ledger line, a counter sale and its receipt kept) |
| Phone check codes and links | 1 day | deleted |
| A customer's counter code for a first-time offer: the venue, the account, the offer, the number's key, the keyed hash of the six digits, the booking it was used on, and who at the venue looked it up ([a first-time code at the counter](../features/pricing.md#a-first-time-code-at-the-counter)) | 1 day after it was made, used or not | deleted (the booking and the code's use stay) |
| Sign-up requests, and the addresses sign-up emails went to (with each link's keyed hash) | until worked through (a request), 1 day (what was sent) | deleted ([signing up](authentication.md#signing-up)) |
| Settled waiting-list entries | 90 days | deleted |
| A saved Make It Happen request ([above](#make-it-happen-requests)) | until its latest start, or removed sooner | deleted |
| A group plan, with its ballots (a key derived from a browser's cookie, or on a verified plan the voting account), fresh-poll totals, payment-link consent, followers, the change notices emailed to them, and its link to a booking ([below](#date-polls)) | until the end of the day after its last date (D9) | deleted, with everything hanging off it, at the scheduler's next retention pass |
| A conversation between players, with its messages and read marks | 90 days after its game, team, group or fixture ended (`MESSAGE_RETENTION_DAYS`) | deleted ([below](#messages-between-players)) |
| A report of a message between players in an ordinary (adults') conversation, with the copy of the conversation frozen with it | 365 days after it was dealt with (`MESSAGE_REPORT_RETENTION_DAYS`); open ones until dealt with | deleted |
| A report in a **youth thread**, its case actions, and the safeguarding event store | **no period**: kept unless the install sets `SAFEGUARDING_EVIDENCE_RETENTION_DAYS` (closed cases only); the owner is prompted to decide about what is kept long ([below](#youth-messaging-evidence)) | not deleted by default |
| WhatsApp and email messages, once sent or given up on | 90 days | deleted |
| A message to everyone booked on a session: its text, who sent it, how many it reached and the bookings it did not ([above](#messages-to-everyone-booked-on-a-session)) | 90 days after it was sent | deleted |
| The record that a customer was owed a message (`notices_owed`: a booking and a kind, nothing personal), once it was told | 60 days | deleted |
| Webhook deliveries to a venue's own systems, delivered or given up on (eight attempts used, or waiting on an address turned off), so also the list of failed deliveries staff see ([webhooks](../integrations/external-api.md#public-api-and-webhooks)) | 30 days from the event | deleted; sending one again does not extend it, and one sent again is back among those still to go until it is delivered or used its attempts again |
| The payer's name and number on an online payment (`online_payments`) | 730 days | anonymised, the payment (amount, refunds, gateway bill) kept ([erasure](#online-payments-messages-and-webhook-deliveries)) |
| Names and numbers on bookings | 730 days | anonymised, money kept |
| Court time held for a booking, class or block (ids, a court, minutes; no name, number or address) | with what it belongs to; where the install sets a horizon, moved to an archive once it is over ([archiving past claims](database.md#archiving-past-claims)) | deleted with what it belongs to; there is nothing in it to anonymise |
| Names and numbers on receipts and credit notes, with every name inside their lines | 730 days after issue | anonymised; what was sold, the amounts and the tax kept ([below](#receipts-and-credit-notes)) |
| E-invoice records: each document sent to LHDN as it was sent, the buyer details given for it, LHDN's reasons; a draft never sent | the install's statutory period from issue: 7 years by default, **provisional pending legal verification**; 5 to 20 years, under 7 only with a recorded review ([below](#e-invoice-records)) | a sent one cleared to a tombstone (number, kind, dates, total, the receipts it covered, LHDN's identifiers and its last state kept); a draft deleted |
| Withdrawn out-of-hours access | 365 days | deleted |
| Withdrawn activity sign-offs | 365 days | deleted |
| Names of who took each place on a booking | 730 days | removed, the booking kept |
| A booker's own list of who owes them a share of a booking: the friends' names and amounts they typed ([below](#who-owes-you-a-bookers-own-list)) | 730 days after the booking's date, or until the booker deletes it | deleted |
| A member's own reason for asking to freeze their membership ([a member asks to freeze](../features/pricing.md#a-member-asks-to-freeze-their-membership)) | 90 days after the request was decided or withdrawn | removed; the dates and how it ended kept with the membership |
| Attendance at classes and lessons (`attendance_marks`, `attendance_sessions`, `attendance_changes`, migration 0282): who came, a walk-in's name, the instructor's note, who marked it and any correction with its reason, and a register's lock ([attendance registers](../features/programmes.md#attendance-registers)) | 730 days after the session | deleted, with its corrections |
| A lesson the venue moved: where it was and is, what the new time cost against the price agreed, the member of staff who moved it and the customer's window to cancel (`lesson_moves`, migration 0282) | 730 days after the move | deleted |
| What a member who left a team or was taken off it declared for events (a date of birth, woman or man) | 365 days after leaving | cleared; their place (the team, the dates, for a child who enrolled them and when that guardian agreed) is kept while the account or the child's record exists, as the link their history and past competitions need (B118, [teams](#teams)); interim, pending legal review |
| A team's invitations (keyed hashes of the link and the address) | 2 days after they run out | deleted |
| The address an invitation by email to a game or a group was sent to, sealed, shown only to the account that sent it (`player_invitations.address_sealed`, migration 0617; B301) | until the invitation is accepted or replaced; otherwise 2 days after it runs out | cleared on acceptance or replacement; deleted with the invitation |
| An account's calendar feed address of its matches (the token's hash, a sealed copy, made and lapsing; [above](#a-calendar-feed-of-an-accounts-matches)) | until the account stops or replaces it, or is erased; it answers nothing a year after it was made | deleted |
| An account's personal entry code for venues' doors (the token's hash, a sealed copy, when it was made; [below](#doors-and-turnstiles)) | until the account makes a new one, or is erased | deleted |
| A participant nobody acts for any more (every account's relationship ended or archived, no linked login), or one a venue added that nobody has used, once no application, sign-off or induction in force, place on an active team (one there waits, marked *needs a guardian*, for the captain's or staff's review: [teams](#teams)), or booking in the last 365 days or to come, rests on them | 365 days after the last relationship ended, or after the venue added them | deleted |
| Documents sent with an application to be approved for an activity | the review window (30 days) after a refusal, withdrawal, lapse or the approval ending; at most 90 days after the decision (the install's periods: [below](#applications-to-be-approved-for-an-activity)) | deleted; what was seen stays on the sign-off it wrote |
| What is left of a document the malware scan refused (the fact; its bytes were wiped at once) or a working scanner could not scan (its quarantined bytes) | 7 days after the scan settled (the install's quarantine period) | deleted; the application's history says a document was refused or could not be checked |
| Which supporting document was removed, when, and under which rule (retention, quarantine or erasure): numbers and states only | 730 days | deleted |
| The erasure ledger: an erased account's (or a participant erased with it) number and the moment it was created, and changes of the install's retention periods; in the database, beside the backups and off-site | 400 days (off-site: the bucket's lifecycle rule, as backups) | deleted ([backups](../operations/backups.md#after-a-restore)) |
| An approved application's answers, declarations and history detail, its approval still standing | 365 days after the decision | removed; the approval and the bare facts stay |
| Applications to be approved for an activity, once closed (refused, withdrawn, lapsed, or the approval ended) | 365 days after closing | deleted; the bare facts kept |
| The bare facts of a deleted application, and who opened its documents | 730 days | deleted |
| Venue applications never confirmed by email | 7 days | deleted |
| Private hire enquiries | 365 days | deleted |
| Support cases to the platform's operator, with replies and internal notes ([above](#support-cases)) | 730 days after closing | deleted |
| A customer a venue brought across from its old records: name, number, email ([above](#customers-brought-across)) | 730 days after it was brought across | deleted; what it became (bookings, memberships, passes, credit) kept as each is |
| Draft venues never live, nobody signed in | 90 days | deleted with everything they set up, found from the database's foreign keys (`src/lib/drafts.ts`), unless they hold a customer's pass, membership, credit or payment, **or a record of money taken at the counter in a test booking** (a receipt or credit note, a refund owed or paid back, a counter sale, a booking marked paid, a hire deposit: a receipt is never deleted, [ADR 0064](decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md)); one that cannot be deleted is left, and the owners are told |
| A booking's key against being sent twice (`booking_attempts`: a digest of who sent it, a digest of what it asked for, the dates it meant to book, what it was to do after booking (how it is paid, passes by id, the waiver, the language, the steps that are a person's), the bookings' ids, the answer without the bookings or their signed link, a random token of the request holding it, how many bookings it made, and whether and how it was reconciled; `booking_attempt_bookings`: each booking's id linked to it, with the date it was made for; [a booking sent twice](../features/booking.md#a-booking-sent-twice)) | answered or finished: 7 days from then (B124); nothing standing under it: 2 days; one whose request stopped part-way (bookings made, never finished): until it is reconciled (finished by the app, or marked dealt with by the owner), then 7 days more and at least until the day after the last date it was for | deleted, with its links; the bookings stay |
| The sales pages' daily totals (`venue_sales_counts`: a day, an event, a subject, a count; nothing personal, [below](#counting-the-sales-pages)) | 400 days | deleted |
| Expired sessions | — | deleted |

Door logs go first and shortest: they tie a named person to a time and a
building, which is the most sensitive thing here and the least useful once an
incident window has passed.

The scheduler applies the policy once a day; where it is turned off, it
applies itself the first time anyone opens the dashboard each day. A failure never stops a
dashboard from opening (`/api/admin/auth/me` catches it, logs it and tells the owners, and does not try again for an hour from
that process), and the scheduler raises an owner alert for a run that fails. Inside the run each stale draft is deleted in a
savepoint of its own, so one that cannot be removed (a new table pointing at it that the foreign-key walk cannot clear) is skipped and
reported (`retention:stale-draft-not-deleted`), never rolling back the other rules. An owner can see what is due, when it last ran, and
run it early, under *Venues & staff → Keeping nothing too long*.

### Receipts and credit notes

A receipt or credit note is the venue's record of a sale, written once
(`receipts`; [payments](../features/payments-and-credit.md)): its number,
what was sold, the amounts and the tax stay for the books. Who it was made
out to (name, phone, account) and the people its lines name go
(`src/lib/receipt-names.ts`):

- **When**: 730 days after it was issued (the retention rule, which also
  catches a receipt anonymised before its lines' names were cleared,
  whatever its date); when the account it belongs to, or whose booking it is
  about, is erased; and, for one person, when a participant is erased: their
  name comes off every receipt and credit note about them (the bookings
  they had a place on or were taken off, memberships naming them as holder
  or as covered, now or when sold, their tournament entries and league
  places), and a receipt made out to them (a child's own entry) stops
  naming them; others those receipts name stay named.
- **What is named, and how it is cleared.** Lines written since migration
  0207 keep the people apart from their words: whom the court time is for
  (`slot.for`), whose place a price was (`place.name`), and whom anything
  else is for (`who`: a child taken off a booking, a deposit's part given
  back for them, a family membership's dependants), the words holding
  `{who}` where the names go. The receipt page, the receipts lists, the
  sales journal and an e-invoice all say a line from those fields, so
  clearing them clears the name everywhere; a cleared name reads
  `(removed)`. A deposit's part credited for a place is keyed by the
  withdrawal, not by the person's name.
- **Written before that**, a line may say a name in its words: a place
  taken off (*Alya, taken off BK-…*), a deposit's part (*Part of R-…, BK-…,
  Alya*, its key naming her too), a membership's *for Alya, Bilal*, a
  person's own price (*Member price, Alya*). Each of these is taken out
  where it stands, and every name known for the receipt (in its lines, its
  customer, its booking's people and withdrawals, or the participant's own
  record) is replaced wherever it stands as a word. A name of one letter is
  cleared only where those shapes place it. Replacing a word that happens to
  be the same as a name (a coach called Ana, a child called Ana) is the
  mistake chosen over leaving a name behind; the amounts never change.
- **After a restore** the same happens again: an account's or a
  participant's erasure applied again from the erasure ledger clears the
  restored copy's receipts the same way, and the retention run that follows
  catches the rest ([backups](../operations/backups.md#after-a-restore)).
- **Not reached**: an e-invoice already sent to LHDN keeps what it said
  there, and its copy in `e_invoices` is not changed or deleted before the
  statutory period ends ([below](#e-invoice-records))
  ([MyInvois](../integrations/myinvois.md#states-and-what-never-changes));
  e-invoice lines name nobody in any case
  ([names in what is sent](../integrations/myinvois.md#names-in-what-is-sent)).
  The details a customer gave for their own e-invoice (name, TIN, ID
  number, email, phone, address) stay with it in `e_invoices`, sent or not,
  for the statutory period ([below](#e-invoice-records)): neither this
  rule nor an erasure clears them. A reason staff typed for a credit
  top-up loses only the names known for the receipt; coaches' names on lesson receipts stay (they are
  the venue's staff); messages and the staff activity log follow their own
  retention.

### E-invoice records

The owner's decision of 28 October 2026: "Retain legally required e-invoice
records for the applicable statutory period, generally seven years where
relevant, with legal verification pending. Keep optional customer-profile
data separate."

- **What is kept, and why.** Each e-invoice sent to LHDN as it was sent (its
  stored payload), LHDN's submission ID, UUID and long ID, the buyer details
  a customer gave for their own (name, TIN, ID number, email, phone,
  address), and LHDN's reasons as given (`e_invoices`;
  [MyInvois](../integrations/myinvois.md)). The receipts and credit notes
  they cover are never deleted (their names go at 730 days as
  [above](#receipts-and-credit-notes); the amounts, tax and numbers stay).
  The basis is the venue's legal obligation to keep its tax records, not
  the customer's account: the buyer details are not copied into the
  account's profile (nothing reads the account to fill them, or writes them
  back), closing the account removes the profile and its optional data
  (phone, saved details, marketing consent) as [above](#erasure-keeps-the-books),
  and the e-invoice and its buyer details stay. The account's data export
  lists its e-invoices with the buyer details given and the credit notes
  against them (`einvoices`), and says why they are kept.
- **How long.** One install setting (`einvoice_retention`, migration 0225;
  `src/lib/einvoice-retention.ts`), in years from each document's issue (when
  it was sent; a draft, from when it was recorded): **7 by default,
  provisional**, the owner's reading of Malaysia's record-keeping period
  (generally seven years), not verified by a lawyer. Whether the period runs
  from the issue or from the end of the year of assessment, and whether it
  is longer for a venue under audit or dispute, is for the venue's adviser:
  until then the screen and this page say it is provisional. The platform
  owner sets it under *Venues & staff → Keeping nothing too long*: longer
  (up to 20 years) at any time; shorter than the floor of 7 (down to 5) only
  with a recorded review given with the change, with the same provenance as
  a review of the application periods (who reviewed, their role or
  qualification as they state it, their firm, the day, where the written
  advice is kept, its basis). A review is the owner's record of what a
  reviewer advised, never a verification by MySenam; one may also be
  recorded for the period as it stands, and any change lapses it. Every
  change, review and lapse is in `retention_policy_events` (never pruned)
  and the staff activity log. The erasure ledger does not carry this
  setting: after a restore, the restored copy's period applies.
- **Then.** The daily retention run (`pruneEInvoices` in
  `src/lib/myinvois.ts`) clears a document sent past the period to a
  **tombstone**: its payload, the buyer's details and LHDN's reasons go;
  its number, kind, month, dates, total, the receipt numbers it covered,
  LHDN's submission ID, UUID and long ID, what it corrects or replaces and
  its last state stay, so the books still show what went to LHDN and LHDN's
  own copy can be found by its UUID. A draft that never reached LHDN is
  deleted; one whose outcome at LHDN is unknown (it may hold it:
  [sending once](../integrations/myinvois.md#sending-once)) is not, whatever
  its age, until staff settle it, and while it waits it keeps what the
  attempt sent (`attempt_payload`, with the buyer's details as sent), cleared
  when it is settled or, if LHDN holds it, kept as its payload like any
  other. The history of a document's attempts (`e_invoice_attempts`,
  append-only, no personal data beyond the staff member's name as it was)
  is kept as long as its document, and goes only with a draft that is
  deleted. This is the one change the database lets anything make to a sent
  document (trigger `e_invoices_sent_frozen`, migration 0226): only inside
  the retention run's transaction, which says so, only once the period the
  database holds has passed since issue, only those three emptied, once;
  a tombstone is never filled in again or deleted. Shown by
  `tests/einvoice-retention.test.ts` (PGlite and Postgres).

### Applications to be approved for an activity

An application to be approved for an activity
([registering online for approval](../features/activities.md#registering-online-for-approval))
is kept by purpose (`src/lib/approval-retention.ts`;
[ADR 0021](decisions/0021-approval-retention-and-pdf-documents.md),
[ADR 0024](decisions/0024-documents-scanned-before-release-retention-by-purpose.md)).
**The periods below (90 days for documents after the decision, a 30-day
review window, 365 days for a closed application's record) are product-policy
defaults the owner provisionally accepted, not legal requirements: they remain
subject to professional legal review under Malaysia's and Singapore's PDPA,
and nothing here says they satisfy either.** The code treats them as the most
an activity may set, not as settled law.

**The install's own periods.** The platform owner may set the install's
periods (`src/lib/retention-policy.ts`, `retention_policy`, migration 0143)
under *Venues & staff → Supporting documents*, within bounds wide enough that
no country's answer is assumed: documents 7–365 days after the decision, the
review window 1 day up to the documents' period, a closed application 30–2190
days, what is left of a refused or unscannable document 1–30 days (7 by
default). **Provisional until reviewed, and a review must say what it is.**
A review is recorded by the platform owner (`retention_policy_reviews`,
migration 0162), separately for Malaysia and for Singapore, with:

- the reviewer's name, and their role or qualification as they state it;
- their firm or organisation;
- which periods it covers (documents after the decision, the review window,
  closed applications, refused or unscannable documents);
- the day of the review, which cannot be before the periods were last set or
  in the future;
- a reference to the written advice, which is kept outside MySenam;
- what it was based on.

A name and a day alone are refused. Every period a review in force does not
cover stays **provisional**, for each jurisdiction; the install's own country
(`MYSENAM_COUNTRY`) decides whether the dashboard, the activity settings and
the privacy notice call the periods provisional, and the notice names, for
that country, each review as *recorded by the platform owner, not verified by
MySenam* and what is still provisional. Nothing in the app or these documents
calls the periods legally approved: a recorded review is the owner's record
of what a reviewer advised, and the app does not judge whether a period meets
any law. Changing any period lapses every review in force (kept, marked
lapsed). A review recorded before migration 0162 with only a name, a day and a
basis was lapsed by it, with an entry saying so. Every change, review and
lapse, with who recorded it, is kept and never pruned
(`retention_policy_events`, `retention_policy_reviews`), as the deposit-tax
review is ([venue operations](../features/venue-operations.md)).

| Part | Its purpose | Kept |
| ---- | ----------- | ---- |
| The approval: the sign-off or certification it wrote (who, venue and activity, sign-off or certification with its number and issuer, its last day, who gave it) | Whether the person may do the activity today: the booking rules check it | While it is valid; once taken back, under the sign-offs' own rule above. Never removed because its application is |
| Supporting documents | Deciding, and answering a review, appeal or dispute about the decision | Refused, withdrawn or lapsed: until the review window (30 days) has passed. Approved: at most 90 days after the decision, or the review window after the approval ended (lapsed, taken back or replaced), whichever is first |
| Answers, declarations, a minor's guardian's name, the slot asked for, and the reasons written in its history | The record of how it was decided | 365 days after the application closed (decided other than approved, or its approval ended), then deleted. On an approval still standing, 365 days after the decision, then removed from it: the approval, its dates and the bare facts of its history stay, so the customer still sees it and is reminded to renew |
| The bare facts: that it existed, where, for what, how it ended, when, and who decided | Evidence the venue decided, and when, without what anybody wrote or sent | 730 days, as the staff activity log; linked to the account only while the account exists |
| Who opened which document, and when | Accountability for access to personal documents | 730 days |

**Shorter, never longer.** A venue's manager may set, per activity, a review
window and a time for documents after the decision of 1 day up to the
install's period for documents, and a time for a closed application of 30
days up to the install's; the code refuses anything longer, and the retention
run never applies more than the install's period whatever is stored (the
database keeps outer bounds of 365 and 2190 days). Documents also go as soon
as the application's answers do. The privacy notice states the install's
periods.

**Documents refused or not checked.** A supporting document waits in
quarantine until the malware scan passes it
([security](security.md#malware-scanning)). One the scan refused has its
bytes wiped at once; one a working scanner could not scan keeps its bytes in
quarantine, never opened. What is left of either goes after the install's
quarantine period (7 days by default) from the scan's result, under the same
holds as the rest of the application.

**Documents waiting for a scanner, and those from before scanning.** A
document that could not be scanned only because no scanner was configured or
answering, a document stored before malware scanning existed (before
migration 0142), and one taken unscanned under the withdrawn opt-out are
kept in quarantine, unopened, until a scanner passes them: none is ever
treated as clean, and none is removed because the scanning infrastructure
was missing. Their own retention still applies: they go when the
application's documents would (the review window, the documents' period, the
application minimised or deleted) or with an erasure. Each removal is
recorded with its rule, so a removal for retention is never mistaken for one
for want of a scanner. Migration 0159 marks these documents
(`legacy_reason`), and the owner's panel shows where they stand.

**Asking only for what is needed.** A venue that asks for a document must say
which document and why, and the applicant sees both; it may never ask for an
identity document. A venue whose setting has no reason cannot take documents
until it gives one.

#### Holds

Where an actual legal claim or obligation, safety incident, dispute or
incident under investigation needs an application kept past its time, a
**hold** keeps all of it (documents, answers, history) from every rule above:

- **Who:** the platform owner, for up to a year at a time; or a manager of the
  venue (a branch manager or the business's manager), for up to 90 days at a
  time and 180 days in all for one application, after which only the platform
  owner can keep it longer. Front desk and coaches cannot place one.
- **What is recorded:** the basis (legal, safety, dispute or incident), what
  it concerns, who placed it and in what role, when, and the review date;
  release records who and why. Each placement and release goes in the staff
  activity log.
- **How it ends:** on its review date, unless renewed by a new hold recorded
  the same way, or when released. The next daily run then applies the
  ordinary periods, so anything already past them goes at once.
- **Erasure** waits while a hold is in force: the account page says an
  application is kept under a hold and to ask the venue.
- **Every state of a document:** a hold keeps documents waiting for their
  scan, refused by it or not checkable as it keeps released ones: the
  quarantine period does not run while a hold on the application is in force.

Holds are managed under *Courts & rates → Keeping an application past its
time* (`/api/admin/approvals/holds`).

#### What deletion reaches

The daily run deletes, per the table: documents; the application's record,
history and holds; answers and declarations on an approval still standing;
the bare facts and the record of who opened documents after their own
period; and any document left without an application holding its details.
Documents live only in the database: there are no files or storage objects
to orphan, and uploads are checked in memory, so no temporary file is ever
written.

**Backups are not reached by deleting a row.** A row deleted or erased today
is still in the database snapshots and off-site copies taken before today
(encrypted off-site where encryption is set up), until those age out with
their normal cycle: the newest 14 nightly snapshots are kept on the server
([backups](../operations/backups.md#backups)) and off-site copies are deleted
by the bucket's lifecycle rule about 15 days after upload, and cannot be
removed earlier while their Object Lock lasts
([keys and Object Lock](../operations/backups.md#keys-and-object-lock)).

**A restore does not bring them back for good.** Every erasure is recorded in
an erasure ledger (an account's number and the moment it was created, the
same for a participant erased with it, nothing else; and each change of the
install's retention periods), in the database, in a file beside the backup
sets that a restore does not overwrite, and off-site in signed segments
copied within a minute and with every backup set, so it survives losing the
server. After a restore the app, before it serves anything, erases again
every account and participant in the ledger that came back with the same
creation moment, puts back the newest retention periods, and runs the
retention policy again, so what had aged out since the backup goes again. A
restore that cannot show the ledger complete (after losing the server, or
with a gap, a refused segment or a newer entry named elsewhere) is not served
until the operator acknowledges it
([backups](../operations/backups.md#after-a-restore)).

The off-site ledger holds account and participant numbers with creation
moments: pseudonymous personal data. It goes only where the backups may go,
under the same data-location and transfer checks
([below](#backups-held-abroad)), encrypted for a bucket abroad.

What it cannot do: an erasure made in the moments before the server was lost,
before its entry left it, is in no surviving copy; the restore says how far
the ledger verifiably reached, and the operator makes it again from the
request's own record. And an account the restored copy shows holding credit,
a live pass or a membership, or under a hold, is not erased again by itself:
the owners are told, to settle it and erase it by hand. The privacy notice
says that deleted data can stay in backups until they expire, is erased again
after a restore, and that its record is kept off the server too.

**`/privacy` is not legal advice.** It describes what the software actually
does, which is the hard part, in each of the site's languages (Bahasa Malaysia,
English, Chinese and Tamil, none checked by a translator or a lawyer). PDPA
also expects a named person to write to: with `OPERATOR_NAME` and
`OPERATOR_EMAIL` set (and `OPERATOR_ADDRESS`, if there is one), the notice
names them under *Who to write to*; without them it says there is nobody yet.
Have a lawyer read it before taking a real customer's booking.

## Participants

A participant is the person who takes part in a booking, a class, an
induction or an assessment, where that is somebody other than the account
holder: a child a parent books for, a person staff book for at the counter
([ADR 0023](decisions/0023-participants-apart-from-accounts.md);
`src/lib/participants.ts`). An account holder taking part as themself has no
participant record: their account and its own records are them.

| What is held | Why | How long |
| ------------ | --- | -------- |
| A first name or what the family calls them; a birth year, only if given because an activity needs an age; where it came from (an account online, or a venue's counter, which venue and which member of staff) (`participants`) | To book, apply, induct, sign off and agree to waivers for somebody without a login of their own, and to keep their eligibility theirs | While anybody acts for them or their own login is linked; then 365 days, once nothing rests on them ([retention](#retention)) |
| Each guardian's relationship: the account, or (added at a venue's counter) a name and a number to reach them; the relationship and the authority as declared, when, how it was established (online, at the counter to named staff, or reviewed by staff), which member of staff and venue recorded one made at the counter, and when and why it ended (`participant_guardians`) | To know who may act for them, and to keep that history when it is corrected or revoked | With the participant; an account's relationships go with the account |
| Codes one guardian gave another, or the participant's own login, to accept, or a venue's staff gave an adult asking to become a guardian: their hash, purpose, who gave (an account, or staff by name) and who used them (`participant_invites`) | So both sides agree to a second guardian or to a login taking them over | With the participant |
| Requests to become a guardian (`guardian_requests`, migration 0152): who started it (a guardian, or staff by name and venue), the adult as staff named them and optionally their account, which account accepted with its declared relationship and when, who agreed or the manager's exception (a category, a reason, a date to look at it again, whether the other guardians were told), who refused or closed it | So another guardian is made only with verified consent, and who did what can be shown | With the participant; a request goes with the account that accepted it |
| On a relationship: a pause while a manager reviews it, and a flag for review (reported as a mistake by another guardian, made by an exception or on an agreement a manager recorded in person, or made by the earlier counter shortcut) with who reviewed it, when and the outcome (`participant_guardians`) | To correct a mistaken or disputed guardian, and to show how | With the relationship |
| For a guardian a venue recorded by name and number: one-time codes staff sent to that number (the keyed hash only, the number it went to, what for, who sent and entered it, tries, when, in which language; `guardian_contact_codes`, migration 0171, its language 0198); that a code came back from the number, and which number; the language of that code, which their notices are then written in (`contact_locale`, 0198); once they took the relationship over with their own account, when, how and whose code (`participant_guardians`); how an existing guardian's agreement to a request was given and the staff member who recorded it (`guardian_requests`, 0172); tasks to tell them of a change, and who did (`guardian_notice_tasks`, 0173) | So such a guardian agrees, withdraws, is told and later signs in only by a proved step, never on a name and number alone ([guardians without an account](../features/venue-operations.md#guardians-without-an-account)) | A code's row 30 days (pruned when the next code is sent; what it did stays in the participant's history); the rest with the relationship and the participant |
| Who did what to the record, on whose behalf, at which venue (`participant_events`) | Accountability | With the participant |
| The participant on bookings (`booking_participants`), applications, sign-offs, inductions and waiver signatures | To keep their eligibility theirs alone, and the venue's records straight | As each of those records is kept (above); a booking's places stop naming anybody when the booking does |
| The participants a waiting-list entry is for (`waitlist_participants`, migration 0146), and who of a booking's people arrived or did not (`place_attendance`, 0147) | To offer a place to the people it was asked for, never somebody else; to say who came | With the entry (its queue's retention); an arrival with the booking's check-in, a no-show as long as the booking's own no-show flag; an erased participant's entry stops naming them and is offered to nobody |
| Who put a waiting-list entry on the list: online, the venue's staff at the counter (the member of staff, by id and name as it was) or its API key (`waitlist.made_by*`, migration 0180) | So staff see which entries the venue made on its word and may take them off, and the entry is checked and booked the way it was made | With the entry (its queue's retention); the staff name as the activity log keeps it |
| A participant's own pass or membership, and the participants a family membership names (`passes.holder_participant_id`, `memberships.holder_participant_id`, `membership_participants`, migrations 0155–0156), who it named when and whom its next term names (`membership_cover_changes`, with a manager's reason for a correction; `membership_next_covers`; migrations 0192–0193); a concession's proof seen for them (`participant_concession_proofs`: the fact, who saw it and until when, never a card or a number off it); the benefits redeemed for their place (`place_benefits`) | So a child's pass, concession or membership is theirs and nobody else's ([ADR 0025](decisions/0025-benefits-and-privileges-by-scope.md)) | The pass or membership as the venue's sales records are kept; a proof until the date staff chose, and with the participant; an erased participant's pass or membership covers nobody, and their changes stay, naming nobody |
| A guardian's choice of a copy of the day-before reminder of a child's sessions somebody else booked (`participant_guardians.reminder_copy`, migration 0357; off by default) | To send that guardian the copy they asked for, and only what they may see ([a family's sessions](../features/booking.md#a-familys-sessions)) | With the relationship |
| One emergency contact a guardian gave for a person they manage (`participant_emergency_contacts`, migration 0373; [an emergency contact for a child](../features/programmes.md#an-emergency-contact-for-a-child)): a second person's name, phone number as typed and relationship in the guardian's words, which account last gave it and when. **No medical or health details**, and no free-text field (the team's decision of 23 November 2026: sensitive personal data under the PDPA, which a venue's staff should not hold) | So the venue's staff and the session's coach can reach somebody besides the guardian during a session the person is booked into: shown only on that session's register, from the start of its day until it ends; never in lists, reports, exports for the venue or the API | Until a guardian changes or removes it (removing deletes it); deleted with the participant's record and when the account that last gave it is erased. In the guardians' data export (`emergencyContact`) |
| Who was taken off a booking, its price and what went back (`place_withdrawals`, 0157) | The venue's record of what the booking became and the money it moved | With the booking; the name goes with the booking's names, and with the participant's record |
| Who came to a class session or a coached lesson, as the instructor or the desk marked it: present, absent, late or excused, a short note, a walk-in's name, who marked it and when (or, for an absence told online, that the customer or a guardian told the venue, which account and its name: `marked_by_kind` `customer`, `marked_by_user_id`, migration 0357; [can't come](../features/programmes.md#cant-come-to-a-class)), each later change and the reason a manager gave for correcting a closed register (`attendance_marks`, `attendance_changes`, `attendance_sessions`, migration 0282). Declared by whoever marked it, never verified; never public; read by nothing but the register, its report and spreadsheet (managers), the instructor of that session and the person's own account page | To keep a class's or lesson's roll, and to show a manager who has stopped coming | 730 days after the session. Part of the account's data export (`attendance`); erasing an account, or a participant's record, anonymises their marks (no account, participant, booking, name or note: kept as a count that someone came or did not) |
| A make-up an absence told in advance earned (`class_makeups`, migration 0358; [make-ups](../features/programmes.md#make-ups)): the missed session and the booking's place it was earned on (the participant or the account), until when, whether it was withdrawn, the make-up place it was used for and which account used it, and how often and when it was given back after that place was cancelled. No names; the customer's word, never verified | To give the one free place the venue's class offers, once, and show staff which place is a make-up | 730 days after its last day, as the register's marks. Part of the account's data export (`makeups`); erasing an account removes it from the make-up (the place and its booking stay, anonymised as bookings are) |
| A class place its customer, or a child's guardian, moved to another session of the same class (`class_place_moves`, migration 0364; [moving your own place](../features/programmes.md#moving-your-own-place-to-another-session)): the booking, the session it left and the one it went to, which account moved it and whether it booked the place or is a guardian. No names | So a place is moved this way once, and staff see which places a customer moved | 730 days after the session it went to, as the register's marks; erasing an account removes it from the move (the place and its booking stay, anonymised as bookings are) |
| A class place its customer gave up for one session (`class_place_releases`, migration 0404; [giving up one session's place](../features/programmes.md#giving-up-one-sessions-place)): the booking, its session and date, which account gave it up, when, and when it was taken back. No names, no money | So a place given up can be taken back only while nobody has been offered it since | 730 days after its session, as the register's marks; erasing an account removes it from the row (the booking stays, anonymised as bookings are) |
| How a place in a class with ages met them, as declared (`class_age_checks`, migration 0378; [what a class says about itself](../features/programmes.md#what-a-class-says-about-itself)): the class and session date, the enrolment or waiting-list entry, the participant on the place (none for the customer's own), the age in whole years on the session's date worked out from the date of birth declared, or that the adult gave their word instead, or that staff enrolled outside the ages with their reason and who. **The date of birth typed is not kept**; never verified | To enrol only within a class's ages as the entrant declares them, and show staff how each place met them | 730 days after the session, as the register's marks; with its enrolment or waiting-list entry when that is deleted. Part of the account's data export (`classAges`); on erasure it stays with the anonymised place, naming nobody |
| A request to freeze a membership (`membership_freeze_requests`, migration 0371; [a member asks to freeze](../features/pricing.md#a-member-asks-to-freeze-their-membership)): the membership (a child's own, where a guardian asked), which account asked and whether as its holder or a guardian, the dates, the member's own reason where they gave one, how it ended (approved with the suspension it applied, declined with the manager's reason and name, or withdrawn) and when | So the venue can decide it, the member can see and withdraw it, and staff can see why a suspension was made; the reason only for the decision, never copied into the suspension | The member's reason: cleared 90 days after the request was decided or withdrawn, and when the account that asked is erased (an open one is withdrawn then); the rest with the membership, as its suspensions are. In the account's data export (`membershipFreezeRequests`) |

No email, phone, photo, school or identity number of the participant is
held: the account-side code refuses those fields, and a venue records only a
guardian's name and number, to reach them; a guardian may add one emergency
contact (another adult's name, number and relationship), and nothing medical is
held of anybody. Ages, relationships and authority
are the declaring adult's word, recorded as declared and never as verified;
no identity documents are collected. Contact details are never identity:
two children may share a parent's number and email, unrelated customers may
share a number, and nothing is merged, matched or moved on them.

Who sees a participant: their guardians whose relationship stands (each
of them, on their account page, the child's upcoming sessions whoever booked
them, naming none of the booking's other people:
[a family's sessions](../features/booking.md#a-familys-sessions)), their
own linked login, and the venues they have dealings with (the venue that
added them, or one where they have a booking, application, sign-off,
induction or waiver, a concession proof staff saw there, or a membership or
pass sold there that they hold or that names them, with the other branches
of its business, as sign-offs are shared; `KNOWN_TO` in
`src/lib/participants.ts`, `tests/participants-known-links.test.ts`). Their
emergency contact reaches only the register of a session they are booked
into, on its day, to that venue's staff and the session's coach. Never other customers, opponents, other parents, coaches or
venues, and never discovery: a participant has no user record, so player
search, suggestions, profiles and invitations cannot reach them, and a
booking that names one is never opened as an open game. A participant later
linked to their own login is, through that account, as discoverable as that
account chooses to be (matchmaking stays opt-in and for declared adults,
[ADR 0016](decisions/0016-matchmaking-on-open-games.md)).

Whether somebody may book an activity that needs approval is shown in
search only to the signed-in account that chose them as taking part, and
only for itself and participants it acts for now: a status per person
(for a participant, from their own sign-offs and applications, whichever
guardian made them), never an application's details, declarations or
documents, which stay the applicant's, the venue's staff's and its named
reviewers'; sent marked private so no shared cache keeps it. The choice stays in that browser tab; nothing about it
is stored ([who is taking part](../features/discovery.md#who-is-taking-part)).

An account's export holds the participants it manages (`managedPeople`: what
is held, its relationship, and their sign-offs, inductions, places on
bookings, waivers, concession proofs, their own passes and memberships and
those naming them as covered, places they were taken off, benefits
redeemed for their places, and the emergency contact a guardian gave,
`emergencyContact`), the relationships it ended
(`guardianshipsEnded`, the relationship alone), those paused for a
manager's review (`guardianshipsPaused`, the relationship alone: a paused
guardian sees nothing of the participant meanwhile), and, where it is a
participant's own login, that participant's record (`asParticipant`). A
request it accepted to become a guardian, still waiting, appears only as
that a request is pending (`guardianRequestsPending`), nothing about the
participant; the requests it started, accepted once decided, agreed to or
refused (`guardianRequests`) give its part, the outcome and when, the
participant's name only while it acts for them, and never the other adult.
Of its own bookings: the places taken off them (`placeWithdrawals`) and the
benefits redeemed per place (`placeBenefits`); its passes and memberships
say whose each is (`holder_kind`, the participant it was sold for) and whom a
family membership covers, and every change to whom the account's memberships
cover (`membershipCoverChanges`), naming only people the holder is already
shown ([pricing](../features/pricing.md#changing-whom-a-family-membership-covers)).

**Concession proofs** (`participant_concession_proofs` for a participant,
`concession_proofs` for the account's own number) are exported as structured
records only: the concession and its type, the venue, the day seen, until
when it counts, whether it is still current, and who saw it as a staff role
(front desk, a manager, the platform owner), never by name. No card, number
off it or file is held for them, so none is exported; supporting documents
of applications stay as [applications](#applications-to-be-approved-for-an-activity)
export them. A participant two guardians act for is exported whole, proofs
included, to each guardian whose relationship stands, whoever presented the
proof, by the same rule as the rest of their record: the record is the
participant's, and each standing guardian acts for them. A paused, ended or
refused guardian, and a pending one, gets none of it.

A venue's export by phone number lists inductions recorded on that number,
marking those that are a participant's.

### People an adult manages

A parent, legal guardian or other person with authority manages a
participant (usually a child) from their own account
([applying for somebody you manage](../features/activities.md#applying-for-somebody-you-manage);
[ADR 0022](decisions/0022-children-managed-from-an-adults-account.md)). They
add them online, declaring the relationship and their authority; another
adult becomes a guardian too only by invitation: a code a guardian gave
(their agreement), or one a venue's staff gave at the adult's request,
accepted signed in to the adult's own account with their own declaration;
a request staff started becomes a relationship only once an existing
guardian agrees online or a manager records a narrow exception, and grants
nothing before that ([another guardian by invitation](../features/venue-operations.md#another-guardian-by-invitation)).
The other guardians with an account are told by email that a guardian was
added or ended, and when, never who or anything private
([guardian notices](../integrations/messaging.md#guardian-notices)), and
may report it as a mistake for a manager to review; an exception may
require that they are not told. A guardian a venue recorded by name and
number is told only at a number proved to reach them, without the child's
name, or in person by the venue's staff, and agrees, withdraws, reports or
later takes the relationship over with an account only by a proved step
([guardians without an account](../features/venue-operations.md#guardians-without-an-account)). A coach sees a child only in their own
lessons and the applications they review ([which children a coach sees](../features/programmes.md#which-children-a-coach-sees)).
A code also hands the participant over to their own login. Ending a relationship (the guardian's own choice, or staff revoking
it with a reason) stops that adult acting for them, withdraws their
applications for them still waiting, and deletes nothing. An application
made for a participant follows the
[application periods](#applications-to-be-approved-for-an-activity), its
minimised form dropping the authority declaration; the participant is never
deleted while one rests on them.

### Minors' names on public pages

The owner's decision (4 November 2026): a child's name is abbreviated by default, consistently, wherever the public can see it, and
published in full only on a guardian's authorisation. One rule decides it, `src/lib/public-names.ts` (`publicName`):

- **A declared minor** is shown by first name and the initial of the first word after it that is not a particle ("Aina L."). The
  particles skipped are `bin`, `binti`, `binte`, `bte`, `bt`, `b`, `ibni`, `anak`, `a/l`, `a/p`, `s/o`, `d/o`, `al`, `ap`, `el`, `van`,
  `der`, `den`, `de` and `von`, in any case and with or without dots (`NAME_PARTICLES` in `src/lib/short-name.ts`): "Aina Binti Lim" is
  "Aina L.", "Muthu a/l Kumar" is "Muthu K.", "Siti Nur bt Ahmad" is "Siti N.". The first word is always kept. **Where the rule cannot
  shorten a name it fails closed**: a name of one word (typed with no space, as Chinese characters often are, or joined: "李明轩",
  "ArjunKrishnan", "Arjun-Krishnan", "Arjun_Krishnan") or of a first word and particles only ("Aina binti") is shown as its first
  character and a full stop ("李.", "A."), never whole. The limit that remains: the app cannot know the order a name is written in, so
  it keeps the order as typed ("Tan Wei Ming" is "Tan W.", "Wei Ming Tan" is "Wei M."), and a particle not in the list shows its own
  initial. How a child's name should appear when the rule cannot be relied on (an initial, a nickname or entrant number, or by age) is
  an open owner decision; the first-character form is the interim, and it only ever shows less than before. Each of a pair is shown by the same rule, and a pair with a declared minor in it is shown short **whole**: a partner is often
  family, and an adult's surname beside a child's short name could give it away. A team is shown by its team name and its members
  never. An adult is shown as entered. A tournament set to short names (*Names on the public live page*) shows everybody short on
  its public page and live page, whatever a guardian has allowed; there an adult's one-word name keeps its word (`shortAdultName`),
  as it does on the door display and for an opponent's captain, while a declared minor's still fails closed.
- **Declared, never verified.** A minor is one with a guardian's agreement recorded at entry, a participant a guardian manages
  ([ADR 0022](decisions/0022-children-managed-from-an-adults-account.md)), a tournament pair's partner a guardian accepted for with
  their own account ([a partner with their own account](../features/tournaments.md#a-partner-with-their-own-account); the pair is then
  shown short whole, and the guardian's authorisation of the entrant's full name does not lift it), or a date of birth under 18 on the event's first day (today,
  for a list of people with no event). An event with no age range that a child entered by themselves, with no guardian recorded, cannot
  be told from an adult: the app does not guess ages and asks for no identity document.
- **Public functions take the public audience; staff functions do not call the rule.** The organiser's tabs, check-in, the official's
  page, the guardian's own pages and emails to a guardian about their own child keep the full name. On a junior ladder the venue's staff see
  the names as entered (two juniors can share a first name and initial, and staff must tell them apart), and a guardian's own place card
  shows their child's name as entered with every other player short; the public and other families see the rule's first name and initial
  (`ladderDetail` with `forStaff`, `myPlaces`).

Where the rule is applied (each with its test in `tests/public-names.test.ts` unless named):

| Surface | What it shows |
| --- | --- |
| A tournament's public page and `GET /api/tournaments/:id`, in every format (knockout, groups, round robin, double elimination, Swiss, performance and counted events) | Every entry on the public record by the rule (`namedForThePublic`): entrants who are in, and those out after the draw (their matches stay on the record); never one withdrawn before the draw or one waiting for a place, and nobody's paid status or fee (`tournamentForThePublic`). The guardian's own `managed` entries in full |
| The live page and `GET /api/tournaments/:id/live` | The same (`liveBoard`; `tests/tournament-day.test.ts`) |
| Notices to the other family (a draw's first match, a Swiss round, *your match is next*) | The opponent by the rule |
| A box league's public page and `GET /api/leagues/:id`; box-mates' contact list, season-start notice and match decision emails | Players by the rule, and no place's paid status; staff and the guardian's own place in full |
| A ladder's public page and `GET /api/ladders/:id` (ranks and confirmed results only: no challenge in any state is public, [club ladders](../features/tournaments.md#club-ladders)); a player's own challenges and notices | A junior ladder's players by the rule, an adult ladder's as given (staff and the child's own guardian see the child's name as entered, [names of minors](../features/tournaments.md#names-of-minors-on-public-pages)); a season's final order is stored short and never with an authorised full name |
| A league of teams (`/team-leagues`) | Team names only: no roster or lineup is public, a child is named only to staff, their own side's captain and their own guardian (`tests/team-leagues.test.ts`) |
| Rankings (`/venue/:id/rankings`, `GET /api/venues/:id/rankings`, the `venue_rankings` tool) | No child by any route, whatever the guardian chose: only adults who opted in, and published teams |
| `/api/v1` and the assistants' public tools | No competition data at all (a test fails if a public tool or `/api/v1` route is added that names an entrant) |
| Page titles, Open Graph and Twitter text, structured data, sitemap, share links, posters and QR codes | None of these names an entrant: a test fails if a competition page adds metadata or a share link without going through the rule |

An authorised exception is the one thing that can show a child's full name:

- **Who:** an account that manages the participant now (a live, unpaused, unarchived guardianship). Never the participant's own login,
  never staff or a manager (no staff route gives it), never a venue ticking a box on a guardian's behalf, never implied by entering.
- **Scope, per child:** *this event* (a tournament; a league's or a ladder's current season) or *all the child's competitive entries at one
  venue*, for **12 months**. It ends by itself with the event (the last day) or the season, after its twelve months, or when the guardian
  stops managing the child; and it applies to nothing else.
- **Recorded as declared:** who, when, the scope, and the wording the guardian saw in the language they saw it
  (`public_name_consents`, migration 0274; `src/lib/public-name-consents.ts`). The box must be ticked and the button pressed: the
  server refuses without `confirm: true`.
- **Withdrawn at once** by any guardian who manages the child, from the same page. The public pages read the table live on every request
  and cache nothing across requests (they are rendered per request), so a withdrawal is in force on the next one.
- **Logged** in the child's history (`public_name.authorised`, `public_name.withdrawn`) and in the venue's staff activity log
  (`participant.public_name_authorised`, `participant.public_name_withdrawn`); in the guardian's data export (`publicNameAuthorisations`, with
  the wording and whether it is in force); erased with the guardian's account (the child is shown short again at once), and with the child.
- **Where it is** on the guardian's own page for each child (*Names on public pages* under [people an adult manages](#people-an-adult-manages)),
  in English, Malay, Chinese and Tamil, with a plain explanation of what becomes public and that it can be withdrawn. The page writes
  out the exact form the public sees now (*On public pages now: "李."*, by the same `shortName`, from the name as it stands), the full
  name where an authorisation is in force, and, once an event or venue is picked, the full name it would show there.
- **Not possible:** a minor with only a guardian's name recorded at entry and no participant (a teenager entering with their own account)
  has no managing account to give it: they are always shown short.

This code does not decide whether publishing a child's name is lawful, with or without a guardian's agreement, in any country: the wording of
the authorisation and of the privacy notice's paragraph on it awaits the owner's lawyer's review
([open questions](#open-questions-for-professional-review-retention-and-documents)).

### A tournament pair's partner with their own account

`entry_partners` (migration 0355) holds an invitation to be a pair's partner and, once accepted, the account that
accepted (the partner's own, or a guardian's for a child, with the child as the participant), and when. The address it
was sent to is kept only as a keyed hash, with a keyed hash of the link; the holder is never told who accepted. Erasing
the partner's account deletes their rows and the invitations they sent that were never accepted; erasing a child's
record deletes theirs; invitations never accepted are deleted two days after they run out or are withdrawn; the
partner's export lists the entries they were the partner on (`tournamentPartners`)
([the feature](../features/tournaments.md#a-partner-with-their-own-account)). The same rows hold a box league's or a
ladder's partner, and, from migration 0389, the ids of the place's matches that had a result when the partnership was
accepted and when it ended (no result, name or contact): what a former partner played, kept as theirs until their account
is erased ([a former partner's history](../features/tournaments.md#a-former-partners-history)).

### A calendar feed of an account's matches

`match_calendar_feeds` (migration 0362) holds, for an account that asked for one, its
[calendar feed of *Your matches*](../features/tournaments.md#a-calendar-feed-of-your-matches): the SHA-256 hash of
the address's token, a copy of the token sealed with the install's secret (so the account can copy it again; a
database copy or backup cannot open it), when it was made and when it lapses (a year later). Nothing else: the feed
itself is worked out from the account's matches whenever it is asked for, and shows what *Your matches* shows the
account, a child's name included for the guardian, to whoever holds the address. It is kept while the account keeps
it: stopping it deletes the row, a new address replaces it, a lapsed one stays (answering nothing) until replaced or
stopped; erasing the account deletes it. The account's export says whether it has one, since and until when
(`matchCalendarFeed`), never the address.

The same table (migration 0363) holds a box league's or a ladder's pair's partner: each row is for one tournament entry,
one league player's place or one ladder player's place. There it is always a declared adult accepting for themselves.
A guardian's league place for a child may have an adult partner, who is shown the child only as the public sees them
(the place's public name), never the child's full name, date of birth, contact or guardian's details, in the page, their
matches and their emails; the guardian sees the partner's account name, and the acceptance is on the child's record
(`participant_events`, `league.partner`). The partner gets no box-mate's or opponent's number. The place leaving ends the
partner's row; erasure and retention are as above; the partner's export lists the leagues and ladders they were the
partner in (`placePartners`), without the place's name
([the feature](../features/tournaments.md#a-partner-with-their-own-account-in-leagues-and-ladders)).

### Doors and turnstiles

A venue's own door, turnstile or gate may ask MySenam whether a person may enter now
([ADR 0090](decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md),
[doors and turnstiles](../features/venue-operations.md#doors-and-turnstiles)).

- **The entry code** (`entry_codes`, migration 0372) is for one purpose: to let a
  venue's door ask about this account. It holds the SHA-256 hash of the code, a copy
  sealed with the install's secret (so the account can show it again; a database copy
  or backup cannot open it) and when it was made: nothing else. It names nobody to
  whoever holds it; a door that reads it learns only MySenam's answer. It is kept
  until the account makes a new one (the old stops at once) or is erased, when it is
  deleted. The account's export says it has one and since when (`entryCode`), never
  the code. It is offered only where a venue's door takes it, and never to the login of
  somebody an adult acts for: a child is let in at the desk.
- **What a door is told** is allowed or not, a reason code, until when and, when
  allowed, the first name and initial as the public sees a name. Never a number, an
  email, a full name, or what a refusal was about beyond its code. A door's key reads
  nothing else: no bookings, no customers.
- **Device events** (`entry_device_events`): every answer, with the key, the door, the
  account's or booking's id, the reason, and whether it let somebody in on the record.
  No name, number or credential. A door log ties a person to a time and a building, so
  it is kept as door codes shown are, 180 days, then deleted; erasing the account
  removes its id from them. The account's export lists them (`doorEvents`). Somebody let
  in on the record is an entry or a check-in, kept as those are (above).
- **A reversed admission** (`entry_reversals`, migration 0461) holds the entry it
  reverses, the member of staff by name, the reason, an optional note of up to 200
  characters and what was given back: nothing about the customer, whom the entry
  names. It goes with its entry (kept as entries are, then deleted with it). Staff are
  asked not to put personal details in the note.
- **The desk's door events** show the venue's own staff the device events and
  reversals with the person as first name and initial and a booking by its code:
  never a number, an email, a full name or a credential.
- **Nothing on the device.** No list of members or codes is given to a device to work
  offline: the door asks each time, and fails closed when it cannot.
- **A booking's QR** (its check-in token) is a door credential too, and is passed round
  a group by screenshot. Whoever opens its check-in page is told the first name, the
  time, the court and the booking's code: never the number, email, price or payment.
  The edge's local entry client parses a scanned address and never visits it.

### Teams

A [team](../features/tournaments.md#teams) is a name, a sport, a captain and its
members; it holds no court and no money (`teams`, `team_members`,
`team_invitations`; migration 0269).

- **What is held about a member:** that they are on the team (an account, or a
  participant with the guardian's account that acts for them and when that
  guardian agreed), their role and dates, and, only if they gave them, a date of
  birth and woman or man, declared so an event's age range and category can be
  checked: their word, never verified, shown to nobody (the roster shows only
  whether it was given). No identity document and no contact detail but the
  account's. A child's name (the family's name for them) is shown to the captain
  and their own guardians only, else *a junior player*; the public sees at most
  a published team's name and sport.
- **A child's place is the child's**
  ([ADR 0102](decisions/0102-a-childs-team-place-is-the-childs.md)). Their own
  guardians are every account that acts for them **now** (`ACTS_FOR`), whoever
  enrolled them: each sees the child's team and is emailed about it. One whose
  guardianship is revoked or paused sees none of the child's team (the team, its
  fixtures, ratings and messages, the child's name in a league) and is not
  emailed about it, from that moment, even the guardian who enrolled them
  (`TEAM_MEMBER_FOR`, `src/lib/participants.ts`); who enrolled them and when
  they agreed stay as history (`acting_user_id`, `agreed_at`, the child's
  `participant_events`). A child nobody acts for stays on the team marked *needs
  a guardian* to the captain and staff, nothing more, and is neither deleted nor
  picked for anything new until reviewed. Staff are shown the case in the
  *People* block of *Needs attention* ([venue operations](../features/venue-operations.md#people-needing-attention)):
  the team, its venue and since when, never the child's name or id; the owner
  for every team, a manager for teams at their venues, never the desk.
- **A captain sees the minimum**: the child's name as the roster shows it to the
  captain, whether a date of birth or woman or man was declared (never what),
  and the flag above; no participant's id, date of birth, gender or guardian's
  name or contact details. The member's id is kept, as the captain's actions
  (take off, pick, ask to captain) name it. Refusals naming a member, and the
  roster of a tournament entry in *Your entries*, name a child only to the team's
  current captain and the child's guardians: a former captain sees *a junior
  player* (`namesAsSeenBy`, `entryRosterAsSeenBy`). A **safeguarding step outranks the
  captaincy**: a captain whose guardianship of that child is paused for review,
  or was ended by staff, sees the child as *a junior player* everywhere a captain
  would see the name (`restrictedFrom`).
- **Invitations** keep only keyed hashes (of the link and of the address); an
  address is never looked up, so the answer is the same whoever holds it
  ([no account enumeration](security.md#no-account-enumeration)).
- **Events** a team enters keep the roster as it was, by name, in
  `tournament_entry_members`, `team_league_roster`, `team_fixture_lineups` and a ladder of
  teams' `ladder_challenge_lineups`, with for a young player that they were declared under 18 and when their
  guardian agreed; these are the event's record and follow the event's retention.
- **Export:** an account's places on teams, and the places of the children it
  acts for now, are in *Download my data* (`teams`), a participant's in their
  record; nothing about other people on the team. A **former guardian** (one no
  longer acting for a child they enrolled) gets their own acts only: when they
  put a child on a team, the team's name recorded with that act, when they
  agreed, and when they took a child off; never the child's name, date of birth
  or gender, what happened since or the team as it is now. Nothing is deleted
  to keep it out.
- **Erasure:** an account's erasure takes it off every team and off event rosters
  not yet played; a captain's team is left with no captain and its adult members,
  by account and declared adult, are asked in turn to take it on, becoming captain
  only by accepting; if nobody does, it is archived and withdrawn from its events
  ([ADR 0102](decisions/0102-a-childs-team-place-is-the-childs.md), point 9); and its name, and the name of an erased participant, on rosters
  and lineups kept for events becomes `(removed)` (`forgetTeamsOfUser`,
  `forgetTeamsOfParticipant`). A child the account enrolled stays on the team:
  unchanged if another guardian acts for them; marked *needs a guardian*, and kept
  rather than erased with the account, if nobody does and the team is active
  (`eraseGuardian`); erased with the account if nobody does and they are on
  no active team.
- **Retention:** a year after a member left or was taken off, what they declared
  is cleared and their place kept (the link their history of the team and past
  competitions read, B118); an invitation goes 2 days after it ran out
  (`teamHousekeeping`, the scheduler).
- **Interim, pending legal and child-safeguarding review:** who sees a child's
  team place, what a former guardian's export holds, keeping a child with nobody
  acting for them, and keeping a former member's place without a fixed end are
  the owner's interim decision of 11 December 2026, approved the same day as the
  operating rule (owner decisions 5 and 6), and still not settled law: the
  review remains required ([roadmap](../roadmap/roadmap.md)).
- **Nothing leaves the country:** no team data goes anywhere but the install's own
  database and backups ([backups held abroad](#backups-held-abroad)).

### Finding an opponent

A booker looking for an opposing team, and the captains who ask
([finding an opponent](../features/matchmaking.md#finding-an-opponent);
`opponent_listings`, `opponent_requests`, migration 0374).

- **What is held:** the booking it is on, the team name each captain typed, a
  level, an optional note (refused if it carries a phone number or an email),
  who pays, each request's status and when. No roster of players, no ages but
  the playing profile's own declaration, no contact detail.
- **Who sees what:** only declared adults, signed in, see a listing, and never
  across a block either way; nobody declared under 18, or who has not said, nor
  anybody signed out (a shared link asks them to sign in). Before a match a
  listing shows the team's name, never the booker's name, number or booking. The
  booker sees each asking team's name. After acceptance, and only then, the two
  captains see each other's team name and first name and initial (`shortName`),
  and talk in the app ([messages](#messages-between-players)); a phone number or
  email is never shown. A captain's account number is given to the other side
  only to block or report them through the players' own tools.
- **Export:** an account's listings (booking, date, team name, level, note, who
  pays, status) and requests (date, venue, team name, status) are in
  *Download my data* (`matchmaking.opponents`); nothing about the other side.
- **Erasure:** above; the rows go with the account.
- **Retention:** a listing and its requests stay with the booking they belong to
  and go with it, or with either account.
- **Nothing leaves the country:** no listing or request goes anywhere but the
  install's own database and backups ([backups held abroad](#backups-held-abroad)).

### Make It Happen requests

A player's saved request to play
([Make It Happen](../features/matchmaking.md#make-it-happen); `play_intents`,
migrations 0424 and 0426).

- **What is held:** the account, an activity, an area from the list, a date,
  an earliest and latest start, a length, how many are coming, the most each
  will pay if given, when it ends, and whether it counts in venues' demand. No
  point, address, contact, free text or other person.
- **Who sees what:** only the account. A venue's manager sees a coarse band of
  how many distinct accounts let a request count for its area, one activity
  and one date (nothing under ten), never which, nor their times or budgets
  ([Fill My Empty Courts](../features/pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour));
  how and why is the [review below](#venues-demand-the-privacy-review).
  Counting is a separate yes per request, for declared adults with a confirmed
  email; it is not consent to marketing.
- **Export:** in *Download my data* (`playIntents`).
- **Erasure and retention:** deleted at its latest start (the outbox tick and
  each save), by its owner at any time, and with the account. Removing a
  request or withdrawing it from venues' demand is never refused by a rate
  limit; only saving and agreeing are counted
  ([rate limiting](security.md#rate-limiting); `tests/play-intents.test.ts`).
- **Sessions proposed between two players** (`session_proposals`, and the
  request's separate yes `proposals_opted_at`; migration 0485;
  [the rules](../features/matchmaking.md#sessions-proposed-between-two-players)):
  - *What is held:* the two accounts and their requests, the activity, area,
    date, the hours both are free, the suggested venue, court, start, length,
    price and half share, the published reasons, the state, who ended it, the
    game once arranged, and when it expires. No message or free text.
  - *Who sees what:* only the two players, and only each other's first name
    and initial and level; the area or a distance band, never a point. Only
    declared adults with a confirmed email who said yes on that request are
    shown or proposed, never a blocked person either way. The reason *both
    free* tells the other player the hours the two requests overlap (S55 in
    [known limitations](../roadmap/known-limitations.md#make-it-happen-and-fill-my-empty-courts)).
    No venue sees a proposal; it sees the booking and the game as usual.
  - *Export:* in *Download my data* (`sessionProposals`, and the yes in
    `playIntents`).
  - *Erasure and retention:* ended when either player withdraws, declines,
    blocks, removes the request or turns its yes off, and when it expires;
    deleted 30 days after its date (the outbox tick) and with either account.
    Withdrawing, declining, blocking and reporting are never refused by a rate
    limit (`tests/session-proposals.test.ts`).

#### Venues' demand: the privacy review

Reviewed on 15 December 2026 for the owner's direction D6
([ADR 0113](decisions/0113-fill-my-empty-courts-by-unused-court-hours.md));
the code is `venueDemandBand` in `src/lib/court-fill-demand.ts`, the tests are
in `tests/court-fill.test.ts` (*the privacy of demand*). Withholding small
numbers alone is not anonymity, so the band is built to give as little as it
can and still say something to a venue. It is not a formal guarantee
(nothing here is differential privacy), and what remains is S45 and S58 in
[known limitations](../roadmap/known-limitations.md#make-it-happen-and-fill-my-empty-courts).

- **What goes in:** for each request that counts, only its account, area,
  activity and date, and when it was let count. Its times, length, party size
  and budget are held for the player and never read for demand. Only declared
  adults with a confirmed email can let one count.
- **What comes out:** one band for one fixed bucket (the venue's own area, one
  activity, one date in the next seven days), to the venue's managers on the
  marketplace, on screen only: 10–24, 25–49 or 50+ distinct accounts, nothing
  under ten. No count, name, id, time, budget or contact. Two requests by one
  account count once.
- **Small cohorts and individuals:** nothing under ten, and the bands are wide
  and fixed, so a reading says "between 10 and 24", never which ten or more,
  and never that a known person is among them.
- **Overlapping filters and differencing between them:** the buckets never
  overlap or nest. The area is the venue's own, never a parameter; the activity
  is exactly one (no "every activity"); the date is exactly one (no range, no
  hour). There is no larger bucket to subtract a smaller one from, so two
  readings cannot be differenced to a finer number. A business's branches in
  one area read the same bucket.
- **Repeated queries and differencing over time:** agreements enter once a
  day, all together: a request counts from the start of the venue's day after
  it was let count (re-agreeing too, never back-dated), so reading the band
  before and after one person agrees shows nothing on the day, and the next
  day's band holds everybody who agreed that day. A venue reads at most 40
  bands a day whoever reads them (`courtFillDemand`, [rate limiting](security.md#rate-limiting)),
  so a bucket cannot be watched hour by hour across a week; past that the band
  is withheld and the hours still shown.
- **Withdrawal:** turning it off, removing the request, the request ending at
  its latest start, or erasing the account takes it out of the very next
  reading, and is never refused by a rate limit. A withdrawal that takes a
  bucket across a band's edge can therefore be seen when it happens by
  somebody watching, within the venue's 40 readings a day; withdrawal leaving
  at once is the owner's rule, and outranks hiding it.
- **Marketing:** letting a request count is not consent to hear from any venue.
  A code reaches customers only through the venue's own marketing email, which
  goes only to those who agreed to hear from that venue and confirmed it
  ([news from venues](../integrations/messaging.md#news-from-venues-marketing-email)); demand is not a list, and nobody in it can
  be written to.
- **Retention:** no reading of the band, and no count, is stored. When a
  request was let count is held on the request and goes with it (at its latest
  start, by its owner, with the account). The rate limit's counter holds the
  venue's id only. The activity log records offers, never demand.
- **Leaving the country:** nothing; it is read from the install's own database.

### Ratings

A [rating](../features/tournaments.md#ratings-and-rankings) is built from a
ledger of results at events a venue marked as rated (`rated_results`,
`rated_result_subjects`, `rating_subjects`, `rating_exclusions`,
`rating_resets`; migration 0270; the venue's choices in `venue_rating_settings` and `rating_policy_log`, migration 0275).

- **What is held:** for each decided match, who was on each side (an account, a
  participant a guardian manages, or a team), the name as the event showed it, the
  outcome and the rating before and after, and the pool's current rating, record and
  provisional state. Nothing about a person that the event did not already record.
  Ratings come from results, never from a declared age or a document.
- **Who sees it:** the person, and a child's guardian; a team's members. Anybody
  else only what the person chose, as declared adults only: a number shown to hosts and
  players matched with them (`rating_shared`), or a place on a venue's public
  ranking under the name they gave (`rank_publicly`, `rank_name`). A team is
  listed once its captain publishes it. **A child's rating is never ranked,
  never public and never used to suggest anybody to anybody**; on a child's
  opponents' history the child is *a junior player*, with no rating shown. An
  opponent's rating is shown to a player only if the opponent chose to show it.
  Staff see ratings of their own venue only, a child as *(junior player)*.
- **Not a way to find a stranger:** a rating makes nobody discoverable, invitable
  or listed. The public API (`GET /api/venues/:id/rankings`) and the pages answer from
  the same opt-in rules; nothing writes a rating but the ledger's replay.
- **A venue publishes its rankings; nobody is published for it.** Public rankings are
  off until the venue's manager turns them on, answer 404 while off, are not in the
  sitemap and are not indexed. The separate section for players not ranked yet (also
  the manager's choice) names the same people the ranking may name and nobody else:
  never a child, never somebody who did not opt in. `rating_policy_log` keeps who changed
  the policy or marked an event rated, as the staff member's name, with the install's
  activity log; a manager's ledger download (logged) shows names as the event showed
  them and a child as *(junior player)*.
- **Export:** *Download my data* lists the ratings (venue, sport, format, rating,
  record) and each result that moved them (`ratings`), a child's in the
  guardian's export of the child's record; the declared-level and opt-in choices
  are in the playing profile as before.
- **Erasure:** an account's ratings go, and its place in every ledger row becomes
  `(removed)`, standing at the rating it had then, so the people it played keep the
  ratings those results gave them and every pool it was in is replayed
  (`forgetRatingsOfUser`, `forgetRatingsOfParticipant`). A restart of its rating is
  deleted with it.
- **Retention:** the ledger is the competition results' own: kept as long as they
  are. A voided row (a corrected result) is kept with it as the record of what was
  counted.
- **Nothing leaves the country:** ratings are computed and kept in the install's own
  database and backups ([backups held abroad](#backups-held-abroad)).

### Messages between players

[Messages between players](../features/player-messages.md) (`player_message_settings`,
`player_message_threads`, `player_messages`, `player_message_reads`,
`player_message_mutes`, `player_message_notices`, `player_message_reports`,
`player_message_report_lines`, `player_message_suspensions`; migration 0280; [ADR
0039](decisions/0039-messages-between-players.md)). What somebody says to a person they
play with, and to whom, is personal data of **both** sides.

- **What is held:** the person's setting (on or off, whether they are emailed, the day
  they read the first screen), the contexts they muted, and for each conversation its
  context (a kind and a number: an open game, a team, a community group, a fixture), the
  messages (text, the time, and how the sender showed in the context: a first name, or a
  child's *short name* beside *guardian of*, never a child's full name), who has read as far
  as which message, the notification emails sent (when, to whom: never a text), the reports
  made (reason, the reporter's note, a frozen copy of the thread's last 20 messages as the
  reporter saw them) and the suspensions placed on a person, with their reasons. **No message is
  ever in a log, the staff activity log, an error report or the outbox.**
- **Who sees it:** the people in the conversation, each only what is not from somebody
  who blocked them or whom they blocked. **No member of staff reads an ordinary message**
  (the exception, for a supervised youth group's thread, is below)
  (there is no route to one). A report brings its frozen copy to the staff of the
  context's venue, or to the platform owner where the context has no venue. Nothing is in
  the venue's API, the MCP tools, the public pages, or any export a venue can download.
- **Why it is held (the product's reasoning, not a legal conclusion):** to let people
  who already share a game, a team or a match arrange it, with the consent of both (each
  turned messaging on, as a declared adult), and to be able to look into a report of abuse.
  Whether that is a lawful basis in each country an install serves, and for how long
  messages may be kept, is a question for professional review and is **not settled in code**;
  the periods below are the product owner's provisional choice. A message's contents are
  never used for marketing, ranking or matching.
- **Export:** *Download my data* lists the setting, the muted contexts, each conversation
  they can read with the messages they were shown (their own, and the others' as they
  showed in the context; what a blocker blocked is not in it), the notices sent, the reports
  they made, how many reports there are about them (counted, not shown), and the suspensions
  with their reasons (`playerMessages`). **A report in a supervised youth group's thread is not
  counted among those about a person, open or closed, and its frozen copy is never in anybody's own
  export** (the reported person's included): nothing in a person's data may say a report names them
  ([ADR 0049](decisions/0049-guardians-in-conflict-and-a-reported-adult-is-not-told.md)). A pause on
  their place in a youth thread is exported as a pause, with no source.
- **Erasure:** closing an account turns what the person **wrote** into *message removed*
  in every conversation (the text and the label are cleared), and in the frozen copies kept
  with reports; the words of reports they made are cleared; their setting, mutes, read marks,
  notices and suspensions go with the account. **The other side's messages stay for them.**
  A report about the erased person stays as a record, without who they were
  (`forgetMessagesOfUser`). **The frozen copy of a report in a youth thread is held while the report
  is open or the restriction it placed is in force, or while a controlled legal hold covers it:**
  erasure leaves that evidence as it is until the hold ends (ADR 0049 and
  [0052](decisions/0052-youth-messaging-interim-safeguards-pending-legal-review.md); the legal-hold
  records of [applications](#holds) are for applications and are not used here; messaging's own are
  `youth_evidence_holds`, [below](#youth-messaging-evidence)). Erasure itself is never refused
  or delayed by it, so an erasure request is not a way to learn that a report exists.
- **Retention:** a conversation is deleted with its messages **90 days after its game,
  team, group or fixture ended** (`MESSAGE_RETENTION_DAYS`; 7 to 730); it is read-only for
  14 days after the end and then closed, not readable, but kept to the period for a report
  already made and for the person's own export. A report in an ordinary (adults') conversation and its frozen copy are kept until
  it has been dealt with and then **365 days** (`MESSAGE_REPORT_RETENTION_DAYS`; 30 to
  1095); an open report stays until somebody deals with it. **A report in a youth thread is not
  on this timer** ([below](#youth-messaging-evidence)). Both are in the retention list
  under *Venues & staff → Keeping nothing too long*. A conversation whose context was deleted
  (a game that was removed) counts as ended when the job first sees it.
- **Children:** a child has no conversation of their own outside a supervised youth group (below). Where a child is in a team or an event,
  the seat is the guardian's account and the child is shown by their short name only
  ([the one rule](#minors-names-on-public-pages)); a child's short name stays in the label of
  a guardian's messages until the conversation is deleted by retention.
- **A person who says they are under 18 (or has not said)** has no messaging of their own. The
  one exception is a **supervised youth group's** conversation ([ADR
  0044](decisions/0044-supervised-group-messaging-for-minors-and-a-digest.md); `youth_groups`,
  `youth_group_adults`, `youth_message_optins`, `youth_message_consents`,
  `youth_guardian_settings`, `youth_thread_mutes`, `youth_message_events`; migration 0286), with
  the child's own opt-in and a live guardian's consent, both revocable at once. Here a thread
  **is** readable by people other than its members, by design and told to them: its
  **supervisors** (declared adults the organiser named, with a declared role), a child's
  **guardian** (read-only, each read recorded), and, for a group that asked a venue which accepted
  (or the platform's owner, for one with none), **that venue's managers**, **each reading in the
  staff activity log and the group's own record**. Adults' ordinary threads stay unreadable to
  staff. The child's name in these views is the short name. **Retention** is shorter: **60 days
  after the group ended** (`YOUTH_MESSAGE_RETENTION_DAYS`), the **words of a message a supervisor
  removed 30 days after** (`YOUTH_REMOVED_RETENTION_DAYS`). **Export:** the child's and the
  guardian's *Download my data* hold the opt-ins, consents, roles and pauses, and a guardian's
  holds their children's group messages (never a guardian's whose recorded level is *no say*).
  **Guardians who disagree** (ADR 0049; `youth_message_objections`, `youth_consent_locks`,
  `participant_guardians.messaging_authority*`, migration 0291): what each guardian may do about
  the child's messaging is the venue's recorded word (`decides`, `objects_only`, `none`; a note of at
  most 200 characters, no document or identity number), seen by managers and the owner only; who
  objected is in the group's record and for safeguarding administrators, never shown to the child,
  the supervisors, the group, other staff or the other guardians. **A report about an adult in a
  youth thread** is a case for safeguarding personnel only (`youth_report_actions`, kept apart from
  the staff activity log, **kept with the report: no period is invented for it**
  ([below](#youth-messaging-evidence))); the reported person is never told by the system, by any
  channel. **Erasure** is as for adults (what the child wrote
  becomes *message removed*). Declared ages, guardianship, consent and roles are recorded as
  declared, never verified. Whether this is lawful in a given country, the staff-read exception
  and the periods are professional questions, **not settled in code**.
- **Notification emails** are a digest by default (`MESSAGE_DIGEST_HOURS`, 6): the count and
  where, never the text, never WhatsApp; urgent safeguarding notices (a report in a youth
  thread, a thread closed, somebody paused) go at once, as their own kind, and carry no text.
- **Nothing leaves the country:** conversations are kept in the install's own database and
  backups ([backups held abroad](#backups-held-abroad)); no message is sent to any provider (the
  notification email says where, never what).

#### Youth messaging evidence

*An interim, conservative measure prepared for review by qualified Malaysian legal and child-safeguarding
professionals; none of it settles a legal question or claims compliance. [ADR
0052](decisions/0052-youth-messaging-interim-safeguards-pending-legal-review.md); the questions are in
[the legal-review checklist](../operations/legal-review-youth-messaging.md).* **Youth messaging itself is off
in production unless `YOUTH_MESSAGING_LAUNCH_APPROVED=yes`**; what is stored while it is off is kept, and shown
to nobody but safeguarding administrators for an open case.

What youth messaging keeps is four classes, kept apart in the code (the retention job, `lib/youth-evidence.ts`)
and here:

| Class | What | Period | Deleted automatically? |
| ----- | ---- | ------ | ---------------------- |
| (a) **Ordinary message retention** | A youth group's conversation, and the words of a message a supervisor removed | `YOUTH_MESSAGE_RETENTION_DAYS` (60) after the group ended, `YOUTH_REMOVED_RETENTION_DAYS` (30): **operational defaults pending legal approval** | Yes, **but never while a case is active in the group** (below) |
| (b) **Safeguarding evidence** | The frozen copy of a report in a youth thread, the case's actions (reads, restrictions, decisions, escalations, requests for a review), authority reviews, requests for a review of a restriction | **None invented.** | **No.** Only if the install itself sets `SAFEGUARDING_EVIDENCE_RETENTION_DAYS` (which needs legal approval before it is set), and then **only closed cases** with no restriction in force and no hold |
| (c) **Audit records** | The safeguarding event store (`youth_message_events`), the activity entries about youth messaging (`messages.youth_*`) | **None invented.** | **No**, by any setting. The database refuses an edit of an audit record; an erased account only loses the link to it |
| (d) **Records under a legal hold** | Whatever a hold covers (below) | While the hold stands | **No** |

- **An ordinary-retention timer never deletes active-case evidence.** While a report is open, a restriction
  is in force, an authority review or a request for a review is open, or a legal hold stands, the retention
  job skips the group's conversation **and** what a supervisor removed from it; the case copy is not on the
  timer at all. Only after the case closes does ordinary retention resume for the live conversation; the
  evidence copy stays in class (b). The adults' conversation reports keep their 365 days
  (`MESSAGE_REPORT_RETENTION_DAYS`), unchanged.
- **No period for (b) and (c); a prompt to decide instead.** Unset, the evidence is kept, and the platform's
  owners are asked, by a safeguarding email (once a month while something is due) and a needs-attention line,
  to look at the closed cases and holds kept longer than `SAFEGUARDING_REVIEW_MONTHS` (12, operational) **for a
  decision to keep or to release, not for deletion**; a recorded decision to keep (owner only, with a reason)
  starts the interval again. This avoids keeping without any justification or review, and invents no
  retention period.
- **Legal holds, controlled.** Only the platform's owner sets, reviews and releases one
  (`youth_evidence_holds`), on a **case** or on a **child and group** (every youth report of that group, and
  its conversation: conservative), with a reason, an external reference in words (digit runs are refused: no
  case, identity or document number is kept) and an optional review date. A hold blocks deletion and
  anonymisation of the covered **evidence copy** and **conversation** by retention and by erasure; **an
  erasure of the person's account is never refused** (what they wrote in the live conversation is still
  theirs to erase, and the held evidence copy remains, its access restricted to safeguarding personnel). A
  hold is audited in the case's own record and the group's, and in the activity log **without a venue**, so a
  venue's staff cannot read it. *Legal preservation requirements are pending legal review.*
- **Access:** only safeguarding personnel (the venue's managers for an accepted group, the platform's owners
  otherwise; never staff who are the same person as the reported adult, a guardian of the child or a
  supervisor of the group), **each reading recorded**, and the actions are **append-only**.
- **Protected against accidental deletion:** the retention job and the erasure code refuse covered evidence
  (`ACTIVE_CASE_GROUPS`, `LEGAL_HELD_REPORTS` in `lib/youth-evidence-sql.ts`), and the activity-log prune
  leaves `messages.youth_*` entries alone; each is tested (`tests/youth-restrictions-evidence.test.ts`).

### Live accounting push

A venue's manager may connect the venue's own Xero organisation and have its sales and
refunds sent there as they happen ([Xero](../integrations/xero.md),
[ADR 0041](decisions/0041-live-accounting-push-to-xero.md); `accounting_connections`,
`accounting_queue`, `accounting_mappings`, `accounting_chart`, `accounting_oauth_states`,
migration 0284). **This sends personal data out of the country by an approved path, never by
default**, as off-site backups abroad do.

- **A declared and approved path, twice over.** The install must set
  `ACCOUNTING_PUSH_APPROVED=yes` before any venue is offered the connection and before
  anything is sent; the app never sets it and does not judge whether the transfer is lawful
  (a legal question is never settled in code). Then each venue's manager must read what is sent
  and where Xero keeps it, and tick that the venue agrees: who, when and under which wording
  (`NOTICE_VERSION`) is kept with the connection, as the venue's own declaration, never as a
  verified fact. The install owner's own step is the one in
  [Xero](../integrations/xero.md#the-install-switch-and-the-xero-app); the open legal points
  (Xero's data-hosting region for the organisation, its terms as the transfer contract, roles) are for a
  lawyer, as backups abroad's are ([open points](#backups-held-abroad)).
- **What is sent, and only that:** the account holder's name and email as Xero's contact, the
  amount, the tax inside it, the date, a line saying the kind of sale, our document number and
  how it was paid. **Never** a phone number, a child's name (a child's sale is booked under the
  account that paid for it; accounts are adults', and a receipt's own customer name is not used),
  whom a place was for, or any other detail. A customer with no account is one `Walk-in
  customers` contact with no email.
- **What MySenam keeps:** the queue keeps amounts, the document's number and kind and Xero's
  identifiers, no name, email or phone: the contact is read from the account at the moment of
  sending and never stored, so an erasure of an account leaves nothing of it in the queue (the
  documents already in Xero are Xero's, in the venue's own books; Xero's own retention and the
  venue's duty to keep its books apply there, and the venue removes a contact in Xero itself).
  A refusal Xero gave is kept with names, addresses and tokens taken out.
- **Tokens:** both are sealed with the key that locks the payment gateways' keys, never in plain
  text, a log, an answer or the activity log; a backup carries them without what opens them.
  Disconnecting revokes the grant at Xero and empties both columns.
- **Who:** managers of the venue only (front desk and other venues' managers are refused, and
  every connect, mapping change, send, retry and disconnect is in the activity log). The
  connection of a branch is never copied to a copy of a venue.
- **Retention:** the queue's rows are the books' own record of what was sent and are kept with
  the venue; the oauth states last fifteen minutes.

### Where a booking came from

Each booking keeps the channel it came through and, from the venue's own link, the venue's
campaign tag ([where bookings came from](../features/reporting.md#where-bookings-came-from);
`bookings.came_from`, `bookings.campaign_tag`, migration 0386). **Nothing personal and no
tracking:**

- A link says where it is from (`?via=`, and the venue's `?c=`), and the booking keeps that
  word, checked against a fixed list or a fixed shape. No cookie is set, no tracking pixel or
  third-party script is loaded, nothing is read about the person or their device, and nothing
  is sent anywhere.
- A tag is the venue's own label for where it put a link (*poster-june*), at most 40 letters,
  digits, dashes and underscores (an email address cannot be one). The dashboard asks for the
  place the link goes, never a person; the app cannot tell a number typed as a tag from any
  other, so that rests with the venue.
- Reports show counts and money by channel and tag, never who booked; the bookings export has
  the two columns beside the customer details it already carries, for the venue's managers.
- **Retention and erasure:** the two columns are the booking's own and go with it, kept as
  its other fields are; neither names anybody, so erasure leaves them as they are.

### Counting the sales pages

The venue sales pages count visits and clicks as daily totals, with no cookie and nothing that identifies a visitor
([counting the sales page](../features/venue-guide.md#counting-the-sales-page),
[ADR 0100](decisions/0100-the-sales-pages-count-daily-totals-without-identifiers.md)):

- `venue_sales_counts` holds a day, an event and a subject from a fixed list, and a count. No visitor, address,
  device, account, referrer or time of day is written, so nothing in it is personal data and nothing joins one count to
  another.
- No cookie is read or set, no third party is involved, and a browser that sends `Sec-GPC: 1` or `DNT: 1` is not
  counted. The address is held in the process's memory for the rate limit's ten minutes and never written down.
- Only the platform owner sees the totals. **Retention and erasure:** 400 days, then deleted by the daily run; there is
  nobody in them to export or erase.

### Favourite venues

A signed-in customer's [favourite venues](../features/discovery.md#favourite-venues)
(`favourite_venues`, migration 0402; `src/lib/favourites.ts`):

- **What is held:** the account, the venue and when it was saved; nothing
  else. Only the customer saves one, by hand: nothing is added from what they
  book.
- **Who sees what:** the account alone, signed in. No venue's staff, no other
  customer and no count or list of who saved a venue is shown anywhere. A
  saved venue the account may no longer see (a private one it is off the
  list of, one off the marketplace or closed) is not shown back to it.
- **Export:** every one saved, with the venue's name and when, in *Download my
  data* (`favouriteVenues`).
- **Erasure and retention:** kept until the customer takes it off; the rows go
  with the account (and with the venue).
- **Nothing leaves the country:** they are in the install's own database and
  backups alone ([backups held abroad](#backups-held-abroad)). The public
  privacy notice (`/privacy`) does not list them, as it lists none of an
  account's own preferences (levels, playing profile).

### Who owes you: a booker's own list

A booker's private list of friends who owe them a share of a booking they paid in full
([who owes you](../features/payments-and-credit.md#who-owes-you-your-own-list); `share_lists`
and `share_list_entries`, migration 0407; `src/lib/share-lists.ts`):

- **What is held:** the account, the booking, the amount the list shares out, and each friend
  as the booker typed them: a name or nickname (numbers and email addresses refused), an
  amount, and when the booker marked it received. A friend is never an account, and nothing
  about them is looked up or matched.
- **Who sees what:** the signed-in account that made it, alone. No venue's staff, no export
  of the venue's, no friend on it and no other customer sees it; nothing is sent to anybody.
- **Export:** every list with its booking's code, venue and date, and each friend's name,
  amount and when marked received, in *Download my data* (`whoOwesYou`).
- **Erasure and retention:** deleted by the booker, with the account, or 730 days after the
  booking's date (`bookingIdentityDays`), whichever comes first. The friends' names are the
  booker's own note about their own booking, not the venue's record.
- **Nothing leaves the country:** in the install's own database and backups alone
  ([backups held abroad](#backups-held-abroad)). The public privacy notice (`/privacy`)
  lists it, as friends named on it are people other than the account holder.

### The Play sport cookie

The sport somebody last chose by hand on Play or Games is remembered in a **first-party preference cookie**, so the
next visit can start there ([the sport Play and Games open on](../features/matchmaking.md#the-sport-play-and-games-open-on);
`src/lib/play-sport-cookie.ts`):

- `ms_play_sport` holds one word: a sport's id (`badminton`) or `all`. Nothing else is written to it, and a value of
  any other shape is ignored when read. It is set in the browser when a sport is chosen by hand (a chip on Play, a sport on `/games`),
  by one function (`playSportCookie`), for the whole site, `SameSite=Lax` (and `Secure` on HTTPS), for **183 days**
  from the last choice; it is read by the server only to choose where the page starts,
  after the address and the person's own recent play, and never narrows what is offered.
- It names nobody and is not linked to an account: it is a preference, like the language cookie (`ms_lang`). No third
  party reads it and nothing is sent anywhere. Clearing it, or choosing *All sports*, undoes it.
- The person's recent play, the step before it, is read afresh from their own games, entries and bookings each time;
  nothing about it is stored. **Retention and erasure:** the cookie is in the browser alone, so there is nothing on
  the server to export or erase; it lapses after 183 days unused. The public privacy notice (`/privacy`) names no cookie
  yet, this one, the sign-in session's or the language's (B120 in
  [known limitations](../roadmap/known-limitations.md#booking-and-availability-b)).

### Recent searches in the browser

The front page's [recent searches](../features/discovery.md#recent-searches) are kept in the browser's own storage
(`localStorage`, key `mysenam.recent`, `src/lib/recent-searches.ts`), never sent to the server, never in the account:
at most five, each the way in, activity, time of day, length, level and a place typed with the point it was found at.
No day is kept, and the phone's own position never is (only that it was *near you*). There is nothing on the server
to export or erase; *Clear all*, or clearing the site's data, removes them. On a shared device the next person sees
them until cleared (B172 in
[known limitations](../roadmap/known-limitations.md#booking-and-availability-b)).

## Where personal data is kept

Four places are distinct, and none implies another: the **operating
company** (`OPERATOR_*`, who runs the install), the **venue's country**
(`MYSENAM_COUNTRY`: one install per country), the **customer's country**
(a Singaporean booking a court in Johor is still on the Malaysian install),
and the **hosting location** (where the database server, the photo bucket
and the off-site backups are). The app does not decide the hosting location;
the operator does, and the privacy notice and venue agreements must say it.

**Who is responsible for what is not settled, and needs a lawyer's view.** A
reasonable starting position, from the regulators' guidance, is that for a
venue's bookings the venue decides why the data is held and MySenam processes
it for the venue (Malaysia: controller and processor; Singapore: organisation
and data intermediary), while for customers' own accounts — one sign-in
across venues, the platform's own messages — the operator is responsible in
its own right. A backup provider is the operator's processor either way.
Neither Malaysia's PDPA nor Singapore's requires data to stay in the country;
both allow transfers abroad on conditions.

### Backups held abroad

Backblaze B2, the preferred off-site provider
([ADR 0015](decisions/0015-backblaze-b2-preferred-signed-backup-sets.md)),
has no region in Asia. Every copy, from either install, goes to the US
(recommended), Canada or the Netherlands. **Neither country forbids that.**
Both allow a transfer abroad when a lawful basis is in place, and neither makes
consent the general rule. This section is the operator's working analysis
from the regulators' guidance, **not legal advice and not legal approval**.
The open points at the end are for a lawyer.

**Decided by the owner (24 October 2026): off-site backups may be held
abroad,** in Backblaze B2 (US West recommended,
[launch providers](../integrations/launch-providers.md#off-site-backups)).
That decision chooses the destination; it does not by itself make a transfer
lawful. `OFFSITE_TRANSFER_APPROVED` is still set only once the steps below
are done and recorded and a lawyer has answered the open points at the end.

The app's part is narrow:

- it refuses to send until the destination is declared, and checks the
  declaration against the endpoint;
- it refuses a destination abroad until `OFFSITE_TRANSFER_APPROVED` names it
  and encryption is on
  ([backups](../operations/backups.md#where-the-data-may-go)).

Setting that variable is the operator's statement that the steps below are
done and recorded.

**Encryption is a safeguard, not the basis.** Copies are encrypted on the
server with a key Backblaze never holds, so Backblaze stores ciphertext.
That reduces the risk a transfer impact assessment weighs, and supports the
security obligation. Neither regulator says encrypted data stops being
personal data, or that its storage abroad stops being a transfer. Treat it as
a transfer.

**Singapore (PDPA s26; PDP Regulations 2021, regs 9–12):** before
transferring, take appropriate steps to ensure the recipient is bound by
legally enforceable obligations giving protection at least comparable to the
PDPA. The lawful mechanism to use is a contract, which must:

- give comparable protection;
- name the countries the data may go to;
- for a data intermediary such as a storage provider, cover protection,
  retention and breach notice to the operator (PDPC Key Concepts guidelines,
  chapter 19).

The PDPC encourages the ASEAN Model Contractual Clauses. The guide on cloud
services adds two points:

- the organisation stays responsible wherever the provider is;
- certified data centres (ISO 27001) with a SOC 2 report can count as
  appropriate steps where the provider chooses locations. Here the operator
  chooses the region.

Backblaze holds no Global or APEC CBPR or PRP certification that could be
found, so the certification route is not available. Consent (reg 10(2)) is an
alternative, but the PDPC prefers the others, and it cannot be made a
condition of service; it is not the route here.

**Malaysia (PDPA s129, as amended by Act A1727; Cross Border Personal Data
Transfer Guideline, April 2025):**

- **The two routes.** The Minister's whitelist is gone. A transfer is
  allowed where the destination has a law substantially similar to the PDPA,
  or ensures an adequate level of protection, as assessed in a transfer
  impact assessment (TIA, valid up to three years), or under an exception in
  s129(3).
- **The route here is s129(3)(f).** That exception asks for "all reasonable
  precautions and all due diligence", shown by contract clauses (the ASEAN
  Model Contractual Clauses or the EU Standard Contractual Clauses are
  named), backed by a TIA of the US.
- **Records.** For each transfer, keep the recipient, the country, the kinds
  of data, the purpose and the evidence (TIA, contract, certifications).
- **Source.** The official guideline text could not be reached when this
  was written; these points come from law-firm summaries of it, and should
  be checked against the text.

**What the operator does and records, for both countries:**

1. **Due diligence on Backblaze**, filed:
   - its [DPA](https://www.backblaze.com/company/dpa.html), incorporated in
     its Terms, and the EU SCCs Module 2 inside it;
   - its sub-processor list (US data centres also hold every account's
     account data);
   - its law-enforcement policy (valid US process only, customer notified
     unless barred);
   - its SOC 2 Type 2 report (the data centres, not Backblaze, hold ISO 27001);
   - breach notice "without undue delay".
2. **A contract that binds Backblaze** to comparable protection and names
   the country. Whether the click-through DPA, written for GDPR customers,
   does that for Malaysian and Singaporean data, or an addendum with the
   ASEAN clauses is needed, is the first question for the lawyer.
3. **A TIA of the US** (Malaysia; also a sound record for Singapore). It
   covers:
   - US data-subject rights and US government access;
   - the safeguards in place: encryption with the operator's key, Object Lock,
     least-privilege keys, signed sets;
   - the residual risk;
   - a review date, at most three years on.
4. **The privacy notice and venue agreements** name the country of
   off-site backups, how long they are kept (about 15 days), and that they
   are encrypted.
5. **A transfer register entry**: what goes (database and photos archive),
   to whom (Backblaze, the region), why (disaster recovery), the mechanism and
   the evidence, and when it is next reviewed.
6. **A breach plan** that meets Malaysia's and Singapore's notification
   deadlines, covering a breach at the provider.

**Who is responsible.** Venues are the controllers (organisations) for their
bookings, with MySenam processing for them. The operator is responsible in its
own right for customers' accounts (above). The off-site transfer is the
operator's decision and its processor contract, made on venues' behalf:

- venue agreements should say backups are held abroad, and under what
  safeguards;
- venues need not each contract with Backblaze;
- venues stay answerable to their customers and should be told where their
  data goes.

A bucket in the install's own country (Amazon S3 in Malaysia or Singapore)
avoids the transfer question for that country's data, but not the processor
agreement, security or retention duties. Backups age out with the bucket's
lifecycle rule (about 15 days), so data erased or anonymised here is gone from
them within that window; the privacy notice should say so.

**For a lawyer to confirm before `OFFSITE_TRANSFER_APPROVED` is set:**

1. Whether Backblaze's GDPR-oriented DPA, accepted by click-through, is a
   legally enforceable contract meeting Singapore's reg 11 (which needs named
   countries) and Malaysia's s129(3)(f), or whether an ASEAN-clause addendum
   is needed.
2. Whether encryption with the key held only by the operator changes either
   analysis.
3. For Malaysia: whether the s129(2) route or s129(3)(f) is the right one,
   whether a TIA is required or advisable, and how US government access is
   weighed, checked against the official guideline text.
4. The commencement date of Act A1727 and the guideline's paragraph numbers.
5. Whether account data Backblaze keeps in the US (the operator's contact and
   billing details) is a separate transfer.
6. Whether a provider SOC 2 report without its own ISO 27001 is enough for
   the PDPC's appropriate steps.
7. Backblaze's actual CBPR/PRP status, in the official directories.
8. Each party's role for venue data and account data, and what that means for
   registration, a data protection officer and breach notices; the exact
   Malaysian breach-notice deadlines and thresholds.

### AI assistants

A venue can let an AI assistant use its API key through the
[MCP server](../integrations/mcp.md). Customers' names, phone numbers and
emails are **not** given to the assistant unless a manager of the venue turns
that on (`venues.ai_personal_data`, migration 0262, off by default), after a
warning that the assistant's provider may process them outside the country
under its own terms and that the choice, and telling customers, is the
venue's responsibility. The app records the choice (who and when, on the
setting and in the staff activity log) and does not treat it as lawful: that
is for the venue and its adviser. Off, bookings reach the assistant as times,
court, status, price, payment status and a code; the public tools see only
what the public pages show. The public API (`/api/v1`) is not affected.

A member of staff can also [sign an assistant in as themselves](../integrations/mcp.md#signing-in-from-an-ai-assistant).
The same setting governs what customers' data it sees, whatever the person
could see on the dashboard. A connection keeps who allowed it (the staff
account, the venue, the role and the scopes) and the name the assistant gave
itself; it goes with the staff account when that is removed. Its tokens are
kept only as hashes, and cleared once expired (when new ones are issued).

### Open questions for professional review: retention and documents

None of these is settled by the code; each is recorded here for a lawyer in
each country an install serves (and, for the documents, the venue's adviser):

1. Whether 90 days for supporting documents after the decision, the 30-day
   review window and 365 days for a closed application's record are
   proportionate under Malaysia's PDPA retention principle (s10) and
   Singapore's PDPA retention obligation (s25), for each kind of activity;
   and whether any venue's own obligations (insurance, a sport's governing
   body, safety law) require a longer period for some records.
2. Whether keeping the bare facts of a deleted application and the record
   of who opened its documents for 730 days is justified.
3. Whether erasure that leaves copies in backups until they expire (about 15
   days off-site, two weeks on the server), with a re-erasure after any
   restore, meets each country's expectations for withdrawal of consent and
   erasure, and what the privacy notice must say about it.
4. Whether a certificate (a qualification card, a medical or fitness
   declaration a venue may ask for) is sensitive personal data in either
   country, and what that means for consent and safeguards.
5. Whether recording a minor's guardian's name and declaration, as declared
   and never verified, is enough consent for each country, and for which
   ages.
6. Whether a guardian's authorisation of a child's full name on public pages
   ([above](#minors-names-on-public-pages)), recorded as declared, with the
   wording shown in four languages and valid for one event or for twelve months
   at one venue, is valid consent in each country, whether twelve months is
   proportionate, and what the privacy notice and the authorisation's wording
   must say. The wording is the code's draft, not a lawyer's.
6. Whether the legal, safety, dispute and incident bases for a hold, and who
   may place one for how long, match each country's rules on retaining data
   for legal claims.
7. Whether keeping an unscannable document's bytes in quarantine for the
   quarantine period, never opened, is justified, or whether it should go at
   once.
8. Whether keeping the erasure ledger (an erased account's or participant's
   number and creation moment) for 400 days, and a copy of it off-site, in
   the bucket's country, so that a restore cannot bring an erased person back,
   is proportionate; and whether a restore that may have lost the last
   erasures before a server was lost, made again by hand from the request's
   own record, is enough.
9. What a review of the retention periods must contain for each country to
   rely on it (the app records the reviewer's name, role or qualification as
   stated, firm, jurisdiction, the periods covered, the day and a reference
   to the written advice), and who should keep that advice.

How much data an install accumulates, and why bookings stay in plain Postgres
rather than TimescaleDB, is in
[ADR 0004](decisions/0004-plain-postgres-not-timescaledb.md).

### Date polls

The staged recruitment hold source, not exposed through a live writer, keeps the plan-owner relationship, venue, court, interval and expiry privately. Its owner export omits the share token. Deleting the plan (including on retention or account erasure) cascades to the hold and its live or archived claims. The staff schedule never shows the host identity or plan token for these claims. Before activation, review cooldown retention, consent and the approval/withdrawal audit trail. The gated recruitment decision outbox uses only a verified organiser account email and a signed-in My Plans link (never a plan token, venue or slot, booking code, or participant information); existing email rules apply. A request-local notice marker and request-ID/state dedupe key prevent repeat copies; the request deletion trigger removes all associated notice copies, including on plan expiry or account/venue/court erasure. Existing account address changes and latest-state checks block stale sends. A global admission pause creates no new account or contact data and does not suppress valid existing private status notices; no new recruitment candidate is exposed. Friends, followers and managers do not receive these emails.

The staged recruitment approval source (private routes gated off)
stores the host's request, exact slot, venue, approval decision/times and
manager identifier privately. Owner export omits both the share token and
staff identifier. Plan deletion cascades to requests and grants; the
single last-grant watermark on the host's account survives that deletion
so it cannot bypass the 24-hour cooldown. Account erasure deletes the
watermark. The staged lifecycle scheduler deletes expired (24-hour)
watermarks in bounded batches, including empty pending-only fences after their last live request; account erasure remains immediate. An
owner export includes terminal times and reason codes but no staff
identifier. Released or erased grants queue only the affected court/day
for ordinary waitlist processing, with no plan, request or account ID.
The queue is removed after processing if no future waiter remains.
A staged converted request privately points to its one ordinary booking
for retries; the pointer is nulled if the booking is erased, and erased
with the request on plan deletion. The booking's own payment resale
deadline survives plan deletion, but contains no plan identifier. Owner
export's release reason records conversion, not the booking's private
identifier. The booking itself follows ordinary booking retention and
erasure. The gated manager queue deliberately shows only slot, venue, court, numeric
request ID, state and deadlines; it omits names, contacts, account and plan
IDs, booking codes and participants. Staff decision activity uses the
numeric request reference, not the share token. The separate owner-session
read/checkout can show a quote and current terms plus its own converted
booking code, but the public plan view is unchanged. The ordinary account
and address rate-limit mechanisms also apply to request admission.
Approval/withdrawal retention review and database verification remain
required before activation.

What a [group plan](../features/group-planning.md) holds and shows. Anyone
with the plan's link (an unguessable 144-bit token) sees its activity, broad
area, hours, headcount, dates and vote totals and, once the organiser shows a
booking, the venue's public name and address, the court, the time and whether
it is booked: never the organiser's or anybody's name or contact, the booking
code, price or payment status, or a game's identifier. Plan pages and their
redirects are private, no-store, no-referrer and not indexed.

- **Voters** on a casual plan (the default) give no account or contact
  details. A random first-party, HTTP-only cookie identifies the browser for
  about 99 days (longer than any plan lasts); the plan stores only a key
  derived from it and the plan, so ballots cannot be linked across plans. On a
  plan the organiser made verified, a ballot is the signed-in account's: it
  holds the account and the date chosen, nothing else about the person; nobody
  but the server knows whose it is; it is in that account's export (without
  the link) and deleted when the account is closed. A fresh poll deletes the
  previous round's ballots and keeps only its totals.
- **Pre-booking interest** on a chosen date is an optional separate
  account response (confirmed email on opt-in). The organiser sees only the
  number of responding accounts, excluding their own; another visitor sees
  only their own response, not the count or identities. The row stores the
  account, plan, recovery revision and response time. It is in the
  account's export without the plan token, deleted on withdrawal, booking
  publication, recovery, account deletion or plan retention. No contact,
  marketing, payment or participation consent is inferred.
- **How long** (owner decision D9): a plan lasts until the end of the day
  after its last date, in the install's time zone (a fresh poll extends it to
  the day after its new last date). At that moment it stops opening and no
  notice about it is sent; the scheduler's retention step, which runs on every
  pass (`pruneGroupPlans`), then deletes the plan with its ballots, poll
  history, payment-link consent, followers and its link to the booking, and
  the change notices its followers were emailed (found by their exact outbox
  keys; otherwise kept the outbox's 90 days). Deleting the organiser's account
  deletes their plans. The link to a booking never extends how long the
  booking is kept, and the booking is kept by its own rules.
- **Calendar files** carry the venue, court, address and time and an event id
  hashed from the plan: not the plan's link or the booking code, so neither
  reaches a calendar provider.
- **Following by email** keeps the follower's account and the plan's last
  state seen; the emails carry no plan link, venue or person and are kept as
  any outbox message is.
- **Pay your share** sends people with the link to the booking's split page
  only after the organiser turns it on, having been shown at that moment who
  can open it and what it shows (their first name; the venue, court, date and
  time; one share's amount; how many are paid) and what it never shows
  (owner decision D8, [group planning](../features/group-planning.md#what-the-link-shows-and-what-it-never-does)).
- **The account's export** has the plans it organises, the plans it follows
  and its own verified ballots, without link tokens or anybody else's ballot;
  closing the account deletes the plans it organises, its follows and its
  ballots (`tests/group-plans.test.ts`).
- **Stopping** the emails, or taking the pay link off the plan, is never
  refused by a rate limit; only turning them on is counted
  ([rate limiting](security.md#rate-limiting)).
