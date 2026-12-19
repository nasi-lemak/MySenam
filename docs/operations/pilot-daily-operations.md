# Pilot daily operations: the checklist and the incident procedures

For the **named operator** of the restricted pilot: one to three staffed venues in Malaysia, counter payments first,
email as the only customer message channel ([pilot readiness](pilot-readiness-2026-11-07.md)). Pilot readiness makes this
person a condition: **without them the pilot does not start.** This document is what they do each day and week and what
they do when something goes wrong. It uses only screens and lists that exist today, by the names the screens carry, and it
points to the documents that hold the detail rather than repeating them
([incident response](incident-response.md), [monitoring](monitoring.md), [backups](backups.md),
[payments and credit](../features/payments-and-credit.md)).

**Status: written from the repository's documents and screen text; NOT rehearsed with a real operator, NOT checked on a
live install.** Names in blanks (`____`) are the owner's to fill; no response time, threshold or amount is invented here.
The first real run should correct this document.

## Before the pilot starts: what the operator needs

1. **A platform owner account** (or a manager's for one venue), with two-factor authentication enrolled and **recovery codes
   stored somewhere safe** ([two-factor authentication](../architecture/authentication.md#two-factor-authentication-2fa)). Several screens
   below are owner-only; where a screen is for the owner, this document says so. A venue manager sees their venue only; the
   front desk sees less (it hands back only counter payments taken today).
2. **Access to each venue's Billplz dashboard**, if online payment is ever switched on, because every Billplz refund is made
   there by hand. The Billplz account belongs to the venue, so how the operator gets access is not decided (see the
   questions at the end).
3. **The escalation table** at the end filled in, and one **incident lead** named
   ([who does what](incident-response.md#who-does-what)).
4. **An uptime monitor and an alert channel set up** ([external monitoring for the pilot](monitoring.md#external-monitoring-for-the-pilot)):
   as the baseline stands none is configured, so the app cannot tell the operator it is down.
5. **The cancellations from before the owed-back list reviewed**, venue by venue, by a manager, under *Owed back at the
   counter* → *Before … cancellations to review* (ADR 0078). Each is recorded once from evidence; none is assumed paid or
   owed.
6. **Two pilot rules while the owner decides** ([known limitations](../roadmap/known-limitations.md)):
   - **Do not use *Mark unpaid* for a payment from an earlier day.** It removes the sale from the day it was paid, after
     that day may have been counted. Money really going back is a cancellation or a refund, which writes its credit note
     and payout. *Mark unpaid* is only for undoing a mistaken tick on the same day, before the till is counted.
   - **A lesson paid at the counter given to a cheaper coach:** choose *keep* (the venue absorbs the difference), or hand
     the difference over at that moment. Never promise it for later: the app writes no owed row for it, so nothing would
     remind anyone, and the till would read wrong on both days.

## The screens, by their names

| Screen | Where | Who |
| ------ | ----- | --- |
| **Needs attention** | *Bookings* tab | Venue staff; the owner sees every venue |
| **Owed back at the counter** (and **Handed back at the counter on {date}**) | *Bookings* tab, above the day list | Venue staff |
| **Refunds owed**, **Refunds on their way**, **Payments to check**, **Disputed payments**, **Refund workload** | *Venues & staff*, under **Online payment** | Venue staff (the front desk's view is smaller) |
| **Messages to customers** (*Sent*, *Waiting*, *Retrying*, *Given up*, *Try again*; **Platform emails** for the owner) | *Venues & staff* | Venue staff; platform emails the owner |
| **Backups** (state, each snapshot *Whole* or not, the last off-site copy, *Back up now*) | *Venues & staff* | Owner only |
| **System health** (the **Scheduler** line: healthy, stale, no heartbeat yet, starting or off, with the time since; outstanding alerts, *Dealt with*; the **Email** section: configuration, *Queued*, *Accepted by provider*, *Failed*, *Abandoned*, *Delivery verified (separately confirmed)*, recent failure reasons, warnings) | Top of the admin dashboard | Owner only; the Scheduler line and the Email section are always there (the Email section amber while it warns), the red box only while something is wrong |
| **Errors** | Top of the admin dashboard | Owner only |
| **Booking integrity check** | Foot of the admin dashboard, under every tab | Managers (their venues) and the owner (all); not the front desk |
| **Cash-up** (counts, variance, *Print the cash-up*) | *Credit & passes* tab | Front desk its own shift; manager anybody's |
| Period report, including **Held for customers, in ringgit**, unspent pass hours and lapsing memberships; **Staff activity** | *Reports* tab | Managers and the owner |
| **Reviews** | *Venues & staff* | Venue staff |
| **Platform overview** (every venue: status, bookings made in 7 and 30 days, staff last seen, open support cases, the two 14-day flags; sortable) | Foot of the admin dashboard, under every tab | Owner only ([platform overview](#platform-overview)) |
| **Venue sales pages** (the last 30 days' totals of pages viewed, calls to action clicked, fit results shown, forms opened with a choice and applications made; by day too) | Foot of the admin dashboard, under every tab | Owner only, on a marketplace ([counting the sales page](../features/venue-guide.md#counting-the-sales-page)) |
| **Support cases** (*Open*, *Waiting for them*, *Closed*; reply, internal note, close, reopen) | Foot of the admin dashboard, under every tab | Owner only ([support cases](#support-cases)) |
| **Contact MySenam** (the site's name on another install) | Foot of the admin dashboard, under every tab | Venue staff, front desk included |

Only what needs acting on now sits above the dashboard's tabs: **System health**, **Errors** and the set-up checklist. What is
looked at from time to time (two-step sign-in, assistants, **Platform overview**, **Support cases**, **Contact MySenam**, the
**Booking integrity check**, players' and messages' reports, no-show marks, youth groups) is at the foot, under whichever tab is
open, so the day's work in a tab is not pushed down the page (`data-testid="dashboard-oversight"` in `src/app/admin/page.tsx`).

The email numbers are the **Email** section under **System health** (owner only; what each word means is in
[monitoring](monitoring.md#email-on-system-health)). *Accepted by provider* is the provider taking the message, **not** proof it
reached an inbox; only *Delivery verified (separately confirmed)* says a person checked an inbox. The scheduler is a line under **System health**: **Scheduler: healthy**
with the time since it last ran; **STALE** (more than 5 minutes); **NO HEARTBEAT YET** (never reported in); **starting** (the app
restarted under 2 minutes ago; the only grace); or **switched off on this server**. **Only healthy is good.** The line is seen only
while somebody has the dashboard open: an offline app cannot report itself, so it is not proof that the app is healthy
([monitoring](monitoring.md#external-monitoring-for-the-pilot)).

## Every day

Do this at the start of the day and again at the end (the one-page sheet below). Do it for **each pilot venue**.

1. **New bookings and failed reservations.** *Bookings* tab: today's and tomorrow's day list. Look for bookings still
   unpaid (filter the day list to unpaid) and held bookings. There is **no separate list called "failed reservations"**:
   a payment that arrived after a hold lapsed, was short, or could not be matched is on **Payments to check** (next item);
   an unpaid hold that lapses is let go on its own.
2. **Payments requiring review.** *Venues & staff → Online payment → Payments to check*, and the red line **Payments to
   check** in **Needs attention**. Each is money that came in and was not applied as the customer paid for it. Open each,
   check it against the venue's gateway dashboard, and press **Mark checked** with a note. Anything with "owed back" is
   also under **Refunds owed**. The owner is also emailed once per such payment (subject *A payment at {venue} needs
   checking*: the venue and the payment's bill id, no customer detail; after five standing at one venue, one line a day), and
   it is cleared when you press **Mark checked**. The list is the record. With online payment off (the plan until Billplz's sandbox check passes) this list should
   be empty; if it is not, that is an incident ([A customer pays but gets no booking](#a-customer-pays-but-gets-no-booking)).
3. **Refunds owed.** *Online payment → Refunds owed*: each shows how many days it has been owed and the date promised to the
   customer; **Overdue** is in red, and **Needs attention** repeats it as **Refunds overdue**. Refund each in the
   gateway's dashboard (Billplz has no refund API), then mark it done with the reference. Also look at **Refunds on their
   way** (a refund that failed at the gateway is owed again). A refund marked done is not made again, so do not mark it
   before the money has gone ([refunds made by hand](../features/payments-and-credit.md#refunds-made-by-hand)).
4. **Counter refunds not yet confirmed.** *Bookings → Owed back at the counter*: every counter payment still owed back,
   whatever day it was for. It lists the customer, booking code, amount, how it was paid, why, whether the customer was
   told, and the credit note's number. **A credit note is not the refund**: nothing is paid until a named staff member
   presses **Handed back** (or **Give as credit**). The front desk can settle a payment taken today; an older one is a
   manager's. **Needs attention** shows a red line **Owed back at the counter** (amber if none is old yet): per venue how many
   wait, the sum, the oldest in days and how many are past 2 days; the venue's managers are emailed one message a day, after
   09:00 venue time, while anything is owed. **Neither settles anything**: a row leaves the list only when a named staff
   member presses **Handed back** or **Give as credit**. The platform owners are emailed **one summary a day for every
   venue**, after 09:00 Malaysian time (subject *Daily refund summary {day}*): per venue what waits, the sum, the oldest, how
   many are past 2 days, what was newly owed and settled in the last 24 hours, and, under *For the platform to follow up*, the
   overdue ones, the payments to check and any venue whose managers nobody could email. It carries no customer detail and
   settles nothing; no summary that day means nothing was waiting and no payment was to be checked
   ([ADR 0079](../architecture/decisions/0079-the-platform-owners-daily-refund-summary-and-email-on-system-health.md)).
   Where the customer has no email, ring them: the panel says so.
5. **Failed customer notifications.** **Needs attention**: each customer the venue cancelled or moved who has not yet seen it,
   with the way they were reached. Red lines (*No email or WhatsApp: call them*, *Message failed: call them*) need a call;
   mark them **I have told them** once you have. Then *Venues & staff → Messages to customers*: the counts of *Retrying* and
   *Given up*; **Try again** on a message that can still be sent. A given-up message is not repeated by itself.
6. **Closures needing follow-up.** **Needs attention → Closed this week** for each closure and who has not seen the news. A
   closed day, an outage, a rain-out or a class called off also leaves counter payments on **Owed back at the counter**
   and online payments on **Refunds owed**. A booking whose kit is still out is **not** cancelled: it is named in the answer
   and in **Staff activity**, for the desk to settle once the kit is back.
7. **Safety and attention worklists.** Everything else in **Needs attention** is a worklist; open and clear each block
   that appears. The ones that exist: **bookings that need your decision** (a refused number, or a sign-off, certification
   or induction taken back: nothing is cancelled for you, and the desk gets no door code or QR check-in for a refused number);
   **People: marks, endings and strikes** (answers to no-show marks, passes and memberships ending within 14 days, numbers
   with a strike, coaches with no email); **private hire enquiries nobody has answered**; class move requests waiting for a
   manager; sessions with too few qualified people rostered; **overdue company accounts**; **competitions and messages that
   need you**. A block with nothing in it does not appear.
8. **Scheduler heartbeat.** **System health → Scheduler** (owner): anything but **healthy** (STALE, NO HEARTBEAT YET, or
   *starting* for more than a couple of minutes) means there may be **no backups, no messages and no released holds**: treat
   it as [the app is unavailable](#the-application-is-unavailable) and call the technical contact. The line also names the last
   scheduler failure still outstanding. If the external uptime monitor is configured, it reports this as well
   (`/api/health` answers an error when the scheduler has not ticked for ten minutes).
9. **Backup status.** *Venues & staff → Backups* (owner): the state at the top
   ([backup health](backups.md#backup-health)): **Backups: active** is the good state. Anything else, or a red line (the
   newest snapshot over two days old, a failed or paused off-site copy), is [a backup fails](#a-backup-fails).
10. **Support cases.** **Support cases** (owner): every *Open* case answered, or noted with what is being done; a case whose
    person wrote back to the support mailbox reopened. *Waiting for them* is the person's turn; close a case once it is done
    ([support cases](#support-cases)).
11. **Unresolved operator alerts.** **System health** lists each outstanding alert with its count and latest detail; the
    same alert went by email to every platform owner, once, and again after six hours if it persists. Deal with each (the
    incident procedures below, or [incident response](incident-response.md)), and press **Dealt with** only after it is dealt
    with. An alert that comes back is told again. Also glance at **Errors** (a new kind of error is an alert of its own).

## Every week

1. **Cash-up variances.** *Credit & passes → Cash-up*: for each day of the week, the counted amount beside the expected
   amount and the **variance** (short or over) with who counted. A day with no count is a gap. Recounts are separate
   records; nothing is edited. Variance limits are not defined in the repository: **limit before escalating: ____**.
2. **Stored-value liabilities.** *Reports → Held for customers, in ringgit*: credit, gift vouchers not yet used, deposits
   and shares held, hire deposits held, refunds owed. It is **provisional** and for the venue's adviser. Compare with the pilot
   rule that stored-value exposure stays small ([operating conditions](pilot-readiness-2026-11-07.md#restricted-pilot-operating-conditions)).
   **Agreed ceiling for each pilot venue: RM ____.**
3. **Pass and membership obligations.** *Reports*: unspent pass hours and the count of lapsing memberships; **Needs attention
   → People** for those ending within 14 days. A venue's suspension does not pause validity, so a customer may ask.
4. **Duplicate and disputed payments.** *Online payment → Disputed payments* (a chargeback: answer in the gateway's own
   dashboard before the date shown); **Payments to check**; and the **Booking integrity check**'s list of money refunded in
   the gateway's own dashboard that MySenam did not owe (kept 30 days): nothing changes by itself, so ask the venue what it
   was for ([refunds made in the gateway's dashboard](../features/payments-and-credit.md#refunds-made-in-the-gateways-dashboard)).
   A payment reported twice is credited once by design; a customer actually charged twice is refunded by the venue from its gateway.
5. **Unresolved refunds.** Anything on **Refunds owed** or **Owed back at the counter** older than the date promised, and the
   month's **Refund workload** (how many refunds by hand, how many late). **Oldest acceptable age: ____ days.**
6. **Backup verification.** *Backups*: every recent snapshot marked **Whole**, the last off-site copy present, encrypted and
   signed, the age against the target. The **restore drill** (restoring a set on an isolated machine) is not a weekly
   task in the repository; **how often the owner wants it: ____**
   ([a restore drill](backups.md#a-restore-drill); a drill on a test machine does not prove production can be recovered).
7. **Support incidents.** Read the incident record: every open incident, what is owed to whom, and any defect to add to
   [known limitations](../roadmap/known-limitations.md) with its test.
8. **Venue feedback.** Ask each venue manager what went wrong this week (counter, cash, customers, the app); read **Reviews**
   and the week's **Support cases** from venues' staff (*Contact MySenam*). Write the rest down: a problem a venue reports
   arrives as a case, but there is no screen that collects general feedback.
9. **Performance.** *Reports* and *Occupancy* tabs for the week; **Errors** (counts and new kinds); press **Booking integrity
   check** (the scheduler runs it daily; this asks again now). No performance threshold is set in the repository:
   **what we watch and its limit: ____**.
10. **Email reputation.** Bounces and complaints are **not read back by the app**: look at the SES reputation dashboard
    weekly ([SES checklist](email-ses-checklist.md), item 10).
11. **Venues in use.** **Platform overview** (owner): sort by *Flags*. A venue **live with no bookings in 14 days**, or with
    **no staff sign-in in 14 days**, gets a call to its manager this week; a draft that has stood for weeks, a question
    about whether it is still coming ([platform overview](#platform-overview)).

## Support cases

*Decided by the team on 23 November 2026, the owner having delegated it.* Where somebody with a problem goes, and what the
operator does with it ([`src/lib/support.ts`](../../src/lib/support.ts)):

1. **Customers go to the venue first.** On **My Booking** and on the booking confirmation, *Need help with this booking?*
   gives the venue's number (and its WhatsApp chat where the venue said the number takes WhatsApp) and its cancellation
   terms: most questions about a booking (a change, a refund, the court, a class) are the venue's to answer.
2. **Report a problem** (`/support`, linked from that box with the booking's code, and from every page's footer): what it is
   about (*a booking*, *a payment*, *my account*, *the app isn't working*, *something else*), an optional booking code, a
   message and an email to reply to; no attachments. Signed in or not. It makes a support case and emails the person *We
   got your message* with the case number (`S-` and a number), never repeating what they wrote. A code a booking has links
   the case to it and to its venue. Limited per address and per email address given, with the hidden field that catches
   scripts ([security](../architecture/security.md#rate-limiting)).
3. **Contact MySenam** (the install's own name on another install), for a venue's staff in the dashboard, front desk
   included: the same case, marked as from that venue and that member of staff; replies go to the staff account's address.
   Somebody at several venues says which one: it starts on the dashboard's venue, the one the other screens are on, and a
   venue chosen there is theirs too ([one venue for every screen](../features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields)).
4. **The queue, for the platform owner only.** **Support cases** lists cases by status: *Open* (the operator's turn, oldest
   first), *Waiting for them* (answered), *Closed*. Each shows what it is about, who sent it (a customer signed in or not, or
   a named member of staff at a venue), where replies go, when it arrived, the message, the booking it names with a link to
   that booking on its venue's day list, and every reply and internal note. **Email the reply** sends it through the outbox
   in the language the case was made in and marks the case *Waiting for them* (or **Email the reply and close**); an
   **internal note** is never sent; **Close**, **Reopen** and **Mark waiting** email nobody. Who did each is in the activity
   log, never what was written.
5. **Answers come to a mailbox, not the app.** The case emails answer to the address in `MYSENAM_SUPPORT_EMAIL`
   ([configuration](../development/configuration.md)). With it set they say *reply to this email*; without it they
   ask the person to use the form again with their case number, since an answer would go to the sending address. Somebody
   reads that mailbox and **reopens the case** a person wrote back on. **hello@mysenam.com is not set up**: the owner's action
   ([known limitations](../roadmap/known-limitations.md#support-cases-and-the-platform-overview)).
6. **Kept two years after closing, then deleted** with its replies and notes; reopening one starts the period again. An
   account's erasure clears its cases (the message, the address, the booking code, replies and notes) and keeps that they
   existed; its data export carries them ([privacy](../architecture/privacy.md#support-cases)).

How quickly a case is acknowledged is the proposed target in [the table below](#proposed-starting-targets-proposals-not-guarantees-owner-to-confirm);
nothing in the app measures it.

## Platform overview

*Decided by the team on 23 November 2026.* **Platform overview** (owner only; [`src/lib/platform-overview.ts`](../../src/lib/platform-overview.ts))
lists every venue on one screen, in counts only, no customer named:

| Column | What it counts |
| ------ | -------------- |
| Status | *Draft* until it first went live, *Suspended* while taken off (by the owner, for an unpaid invoice, or with its business), else *Live* |
| Bookings, 7 days / 30 days | Bookings **made** in that time, whatever became of them since; test bookings made while it was a draft and the demo's left out |
| Of them, through MySenam search | Of the 30 days' bookings, those that came through MySenam's own search and listings ([where bookings came from](../features/reporting.md#where-bookings-came-from)): what the marketplace brings each venue. Bookings made before channels were kept are not among them |
| Staff last seen | The latest time any of its staff (its branch staff, or a manager of its business) signed in or used the dashboard. The app writes this at most once a day, so it is a day's precision; *Never* for nobody |
| Open cases | [Support cases](#support-cases) not closed that concern it: from its staff, or naming one of its bookings |
| Flags | **Live, no bookings in 14 days** (live for at least 14 days and none made in the last 14, so a new venue's first fortnight is not flagged); **No staff sign-in in 14 days** (or ever) |

Every column sorts, each way (counts the most first), and *Flagged only* hides the rest; it opens sorted by flags.

## Incident procedures

Each is in order. The general sequence (write the time down, contain, keep evidence, recover, check it is over, tell,
follow up) and the severity levels are in [incident response](incident-response.md#every-incident-in-order); read it once.
**Keep the evidence before changing anything**: [what to keep](incident-response.md#keeping-the-evidence). Never put a key or
password in the record. Response times are the owner's: the table at the end has the fields.

### The application is unavailable

*Detected by:* the external uptime monitor (when configured), a venue, a customer, or **System health** reporting that the
scheduler has stalled.
1. Write down the time and who reported it. Open the incident record.
2. Ring the technical contact (escalation table). They restart the app and check the disk, memory and database connection
   ([the app is down](incident-response.md#the-app-is-down)).
3. If it lasts more than about 15 minutes in opening hours, ring each venue manager. **Counter bookings can still be written
   down on paper and entered afterwards.** The database refuses two bookings of the same court time, so a slot taken online
   meanwhile is refused when entered: ring that customer.
4. When back: check it is over ([checking it is over](incident-response.md#checking-it-is-over)): the health address answers, the
   scheduler is ticking, the **Booking integrity check** shows nothing.
*Evidence:* the time, the monitor's report, what the venues saw. *Escalate:* technical contact; incident lead if over an hour or
if data may be lost.

### Email delivery fails

*Detected by:* an alert on **System health** (messages not going out, email failing, email waiting too long); the amber
**Email** section under it (its warnings, *Failed* and *Abandoned* counts and recent failure reasons); **Messages to
customers** showing *Retrying* or *Given up*; customers saying nothing arrived; a sign-up or password-reset request refused
as "temporarily unavailable" (on a production marketplace, that is deliberate while email cannot deliver).
1. Read the **Email** section's recent failure reasons (the kind of message and the provider's words, without the address),
   then check the email provider's status page and the SES console (technical contact).
2. Ring every customer who must not miss news: **Needs attention** red lines.
3. Do not mark the alert **Dealt with** yet. Messages wait and are retried (the wait grows to two hours); one that keeps
   failing is given up after 7 days by default and the venue's managers and the owners are told.
4. When the provider is back, the queue sends what waited. For what was given up, use **Send again** in **Messages to
   customers** for the chosen window. A sign-up or password-reset email is **not** sent again by hand (its link is not kept):
   the customer asks again, and there is a per-address allowance and a 60-second wait between links
   ([security mail](../integrations/messaging.md#security-mail)). **No tool sends a link by hand.**
5. Check it is over: the alert has not come back; a test message to the operator's own address arrives.
*Evidence:* the alert text and counts, the provider's status. *Escalate:* technical contact; the owner (if SES access or
sending limits are the cause). [When a provider is down](../integrations/messaging.md#when-a-provider-is-down-and-what-keeps-a-message-from-being-lost).

### A customer pays but gets no booking

1. Get the booking code (if any), phone number, the time, the amount and how they paid.
2. **Paid at the counter:** *Bookings* day list: find the booking; if it is unpaid, mark it paid with the method; if it
   was cancelled, ask the venue manager what happened; nothing is refunded automatically.
3. **Paid online** (only once online payment is on): *Payments to check*. A payment after a hold lapsed, a short payment, a
   payment for another bill or without its amounts is **held and owed back in full**, and the booking is **not** confirmed or
   revived. The customer is told by email if their address was proved, and on the payment's return page.
   Check the venue's gateway dashboard for the true amount, then either refund by hand (**Refunds owed**) or help the
   customer book again on a new page. Press **Mark checked** with a note.
4. If the money is in the gateway, MySenam shows nothing and no list explains it: that is a defect; run **Booking integrity
   check**, keep both records, and ring the technical contact.
*Evidence:* the gateway's own record, the MySenam payment row, the booking code. *Escalate:* technical contact (defect);
the venue manager (to tell the customer). [Duplicate payments, or refunds that fail](incident-response.md#duplicate-payments-or-refunds-that-fail).

### A customer cancels but is not refunded

1. Find the booking and how it was paid.
2. **Paid at the counter:** *Owed back at the counter*. If it is not there: was it paid by credit or a pass (credit and
   entries go back on their own), or was it a cancellation from before the owed-back list existed? Those are under
   *Owed back at the counter* → *Before … cancellations to review* (managers only): with the evidence in front of them, the
   manager records whether the money went back earlier, goes back now, or part of each, once
   ([payments and credit](../features/payments-and-credit.md), ADR 0078). Too little evidence: leave it listed and ask the
   venue manager. Where it is listed as owed, a named staff member hands the money back and presses **Handed back**.
3. **Paid online:** *Refunds owed* (is it owed, overdue, requested, processing, failed or completed?), then the gateway
   dashboard. A **late** cancellation under the terms the booking was sold on keeps the venue's share by design; the
   customer can read those terms on *My booking*. Do not override without the venue manager.
4. Tell the customer the date and the amount.
*Evidence:* the booking, the credit note number, the payout or refund record, the gateway record. *Escalate:* venue manager
(late share, exceptions); incident lead if money moved that should not have.

### Two customers claim the same slot

The database refuses two bookings of the same court time ([booking concurrency](../architecture/booking-concurrency.md)), so
two confirmed bookings of one slot should not exist.
1. Ask each for the booking code and look both up. Whichever is a confirmed booking of that court and time holds it.
2. The other is usually a booking for a different time or court, a counter slot written on paper and never entered, or a
   customer who was never booked. Find out which.
3. Settle it with the venue manager: move the other booking (offer the next slot) or cancel it with a refund through staff
   cancellation. Press **Booking integrity check**: if it reports a booking that holds no court time or the wrong one,
   that is [a booking disagreement](incident-response.md#bookings-that-disagree-or-a-double-booking): ring the technical
   contact, and the owner may suspend the venue's bookings until it is understood.
*Evidence:* both booking codes, the day list, **Staff activity** for the booking, the integrity check's text. *Escalate:*
technical contact if the integrity check reports anything.

### A venue closes unexpectedly

The pilot's closure policy is [the hardening record, section 5](../audits/hardening-2026-11-07.md#5-restricted-pilot-operating-policy-for-a-venue-that-cannot-yet-leave-a5--h8):
no venue is removed or closed by an automatic or unmonitored path; **suspension is the owner's act and does not settle any
liability**; and **a suspension is never described to a customer as having settled what they are owed.** A venue closing for
good now goes through its [close-down](../product/marketplace.md#closing-a-venue-for-good) (step 4).
1. Write down the time. Ring the venue manager and learn: closed today only, for some days, or for good?
2. **Today only or some days:** a manager closes the affected days (*Venues → Closures*, [closed days](../features/booking.md#operating-hours-and-closed-days)):
   it asks for a yes with the counts, writes the closure first, then cancels each booking, refunds what was paid and tells each
   customer; counter payments become **Owed back at the counter** and online payments **Refunds owed**. What was already played is left alone.
   **Part of a day only** (a late opening, an early close): [special hours for that date](../features/booking.md#special-hours-for-one-date)
   instead; they cancel nothing, so the bookings they list are cancelled (and refunded, and told) from *Bookings* first.
3. Clear the follow-up lists the same day: **Needs attention** (who has not seen it), **Owed back at the counter**,
   **Refunds owed**, any booking with kit still out.
4. **For good:** the owner starts its close-down under *Venues & staff → Close-down* with the closing date and a reason
   ([closing a venue for good](../product/marketplace.md#closing-a-venue-for-good)): new sales stop at once, its customers are
   emailed once, and the screen lists what it owes by type. Settle each line from it after the date (bookings after the date can
   be cancelled and refunded at once), refund credit in money and record each, then mark it closed. Export the venue's data
   before marking it closed. **Unreachable, not yet known to be for good:** **suspend** the venue under *Venues & staff* with a
   reason. A suspension emails each customer with something there once, hides the venue, stops new sales of passes,
   memberships, credit and vouchers, and leaves bookings standing; it does not pause pass or membership validity.
5. Ring anyone the emails cannot reach. Do not say anywhere that a suspension settles what customers are owed.
*Evidence:* the closure record, **Staff activity**, the liabilities figure, the export. *Escalate:* the owner (suspension),
the lawyer if customers' stored value is stranded ([legal packet](legal-review-packet-2026-11-08.md), item L6).

### Internet or the payment provider fails

1. **The venue's internet is down:** the venue writes counter bookings and payments on paper and enters them afterwards (as
   for [the application is unavailable](#the-application-is-unavailable)).
2. **The payment provider (Billplz) is down or its page will not open:** tell venues to take payment at the counter meanwhile.
   Unpaid online holds lapse as usual; a payment that arrives after its hold lapsed is owed back, never revived
   ([a provider is down](incident-response.md#a-provider-is-down-gateway-email-whatsapp-sms-google)).
3. If you cannot reach the gateway's dashboard, **do not mark a refund done**. Leave it on **Refunds owed** and keep the list.
4. When it is back, clear **Payments to check** and **Refunds owed**; check the failing-messages alert has not come back.
*Evidence:* the provider's status page, the times, the payments in between. *Escalate:* the provider's support (blank in the
table); technical contact if the callback address is the problem.

### A backup fails

1. *Venues & staff → Backups* (owner): read the state and the red line. Note which of *failed*, *paused* (the off-site copy
   is not allowed or not declared) or *behind the target* it is, and the storage's own message.
2. Press **Back up now** and confirm the snapshot appears and is marked **Whole**.
3. Ring the technical contact: the cause is a disk, a credential or a bucket
   ([backups fail](incident-response.md#backups-fail-or-an-off-site-restore-goes-wrong)). **A set whose signature does not
   verify is never restored.**
4. Severity: high if no good backup is less than a day old; critical if none can be restored at all.
*Evidence:* the alert text, the Backups panel, the storage's message. *Escalate:* technical contact; incident lead if no good
backup can be restored. **Until the off-site copy has been proved on a real bucket, a restore drill has been run on an isolated
machine, and the transfer approved, the pilot must not hold real customer data** ([pilot readiness](pilot-readiness-2026-11-07.md)).

### A suspected privacy breach

Follow [a suspected breach of personal data](incident-response.md#a-suspected-breach-of-personal-data); it is not repeated
here. The first minutes, in short: write the time down; **stop the leak without destroying evidence**; ring the **incident lead**;
**call the lawyer before anyone notifies a regulator or a customer, unless a deadline would be missed**; keep the record
somewhere other than the server. The notification rules in that document are partly from summaries and **not confirmed by a
lawyer**: do not quote them to anyone as settled. Never send personal data to a provider's support in a message.

### Staff lose access

1. **Forgot the password:** *Forgot your password?* on the staff sign-in sends a link (one use, 30 minutes) by email, which
   needs email to work; asking is limited to three links an hour per account
   ([forgotten passwords](../architecture/authentication.md#forgotten-passwords)). If email cannot deliver, no link goes: see
   the questions at the end.
2. **Lost the phone, still has recovery codes:** sign in with a **recovery code** (ten were shown once; each works once);
   then turn two-factor on again with new codes.
3. **Lost the phone and the recovery codes:** somebody with authority resets the account from *Venues & staff*: a platform
   owner for anyone; a business manager for their own business's staff; **only another owner for an owner**. The person
   resetting must have two-factor on themselves, enter their own current code, and write down how they knew it was really
   that person. The reset clears two-factor, signs the account out everywhere, and is emailed to the account and to every
   platform owner. Nobody resets their own.
4. **The last owner, with nobody above them:** the technical contact resets on the server with
   `npm run reset-two-factor -- <email> --reason "…"`, which is recorded and emailed the same way.
5. **Suspected misuse of the account:** treat as [somebody else in an account](incident-response.md#somebody-else-in-an-account)
   (new password, which ends every session; remove the account if needed; check **Staff activity**).
*Evidence:* the reset record and **Staff activity**. *Escalate:* the owner; the incident lead if misuse is suspected.

## One page: start of day and end of day

Date: ____ Venue: ____ Operator: ____ (one sheet per venue per day; tick and write the time)

| Start of day | Done | Time | Notes |
| ------------ | ---- | ---- | ----- |
| Signed in; two-factor works | [ ] | | |
| **System health**: any alert? scheduler line? **Email** section amber? | [ ] | | |
| **Backups**: state *active*; newest snapshot age | [ ] | | |
| **Needs attention**: open every block; red lines called | [ ] | | |
| **Support cases**: *Open* ____; oldest ____ | [ ] | | |
| **Payments to check**: count ____ | [ ] | | |
| **Refunds owed**: count ____, overdue ____ | [ ] | | |
| **Owed back at the counter**: count ____ | [ ] | | |
| **Messages to customers**: *Retrying* ____, *Given up* ____ | [ ] | | |
| Day list for today and tomorrow: unpaid or held ____ | [ ] | | |
| Venue manager rung: anything unusual | [ ] | | |

| End of day | Done | Time | Notes |
| ---------- | ---- | ---- | ----- |
| **Cash-up** counted by ____ and checked by ____; variance ____ | [ ] | | |
| **Handed back at the counter** today matches the till | [ ] | | |
| **Owed back at the counter**: any settled today; any left | [ ] | | |
| **Refunds owed** marked done only after the money went | [ ] | | |
| **Payments to check** all marked checked or escalated | [ ] | | |
| **Needs attention** cleared or handed over | [ ] | | |
| **System health** alerts dealt with or escalated | [ ] | | |
| Incident record updated | [ ] | | |
| Handover note for tomorrow written | [ ] | | |

## Escalation table

Names, telephone numbers and times are the owner's to fill in. No response time is promised in this document; the severity
levels are in [incident response](incident-response.md#how-bad-it-is).

| Role | Name | Phone | Email | Available (hours) | Response time we commit to |
| ---- | ---- | ----- | ----- | ----------------- | -------------------------- |
| Named daily operator | | | | | |
| Backup operator (covers the first) | | | | | |
| Incident lead | | | | | |
| Platform owner(s) | | | | | |
| Technical contact (server, app, database) | | | | | |
| Venue manager: venue 1 | | | | | |
| Venue manager: venue 2 | | | | | |
| Venue manager: venue 3 | | | | | |
| Malaysian lawyer (any suspected breach) | | | | | |
| Tax adviser (venue's) | | | | | |
| Payment provider support (Billplz) | | | | | |
| Email provider support (Amazon SES) | | | | | |
| Backup provider support (Backblaze) | | | | | |
| Hosting provider support | | | | | |

| Situation | First contact | Then |
| --------- | ------------- | ---- |
| Application unavailable | Technical contact | Incident lead; venue managers if over about 15 minutes in opening hours |
| Email delivery fails | Technical contact | Owner; email provider |
| Paid, no booking | Venue manager | Technical contact (a defect) |
| Cancelled, not refunded | Venue manager | Incident lead if money moved wrongly |
| Same slot claimed twice | Venue manager | Technical contact if the integrity check reports anything |
| Venue closes unexpectedly | Venue manager | Owner (suspension); lawyer if stored value is stranded |
| Internet or payment provider fails | Venue manager | Provider support; technical contact |
| Backup fails | Technical contact | Incident lead if no good backup can be restored |
| Suspected privacy breach | Incident lead | Lawyer first; then as the lawyer advises |
| Staff lose access | Owner | Technical contact for the last owner |

## Proposed starting targets (proposals, not guarantees; owner to confirm)

*Added 8 November 2026. Nothing in the repository sets a response time except the severity levels of
[incident response](incident-response.md#how-bad-it-is), and nothing in the app measures any of the targets below. These are
**proposals** sized for one named operator with a back-up, a small number of venues and opening-hours cover. They are not
promises to customers or to venues, and none is in force until the owner writes **yes** in the last column. Where a target
differs from an existing rule the table says so, and the existing rule stands until the owner decides. A *working day* here is a
day on which the operator is on duty (days and hours: ____).*

| Situation | The clock starts when | Proposed target | Existing rule it sits beside | Owner confirmed? |
| --------- | --------------------- | --------------- | ---------------------------- | ---------------- |
| Payment-mismatch review (*Payments to check*) | The row first appears, or the operator first sees it | Looked at the same working day. Checked against the venue's gateway dashboard and either marked checked with a note, or escalated, within 2 working days. A payer with *no usable contact* rung within 1 working day | [Every day, item 2](#every-day). With online payment off the list should be empty; a row is then an incident | |
| Refund acknowledgment (a customer asks where their refund is) | The customer's message, call or visit | Answered within 1 working day, with the amount and the date it is owed (from the booking and *Refunds owed*). A customer with no email, rung | The customer is told the date at cancellation, automatically; the panel says when to ring | |
| Manual refund settlement | The refund is first seen owed | A counter refund handed back, or given as credit, within 2 working days or at the customer's next visit if sooner. A refund made by hand in Billplz's dashboard within the venue's own period (7 days unless the venue changed it, 1 to 30), and the proposal is no later than 5 working days. Never marked done before the money has gone | The venue's period is a promise to the customer, not a limit on what is owed ([refunds made by hand](../features/payments-and-credit.md#refunds-made-by-hand)); whether it fits consumer law is not settled here | |
| Critical incident response | The incident is first seen or reported | Acknowledged within 30 minutes in opening hours and within 2 hours outside them; the incident record opened at once; the owners told within the hour | Critical means "at once, day or night; owners told within the hour" in [incident response](incident-response.md#how-bad-it-is): the owner decides whether night-time cover is real for a small operator | |
| Failed backup response | The alert, or a red line on *Backups* | Acknowledged at the next check, the same working day; *Back up now* pressed; the cause found or escalated within 1 working day | High is "same working day"; **critical** if no good backup can be restored ([a backup fails](#a-backup-fails)) | |
| Failed email response | The alert, a *Retrying* or *Given up* count rising, or a customer who cannot get a link | Acknowledged within 4 working hours; customers who must not miss news rung the same day; the cause (provider, credential, quota, sandbox) identified the same working day | Medium is "within two working days"; this is tighter because sign-up and password-reset are refused while email cannot deliver ([email delivery fails](#email-delivery-fails)) | |
| Venue-closure escalation | The venue manager says it is closed, or the operator finds it | The venue manager rung at once; the owner told the same day; the closure written first and the follow-up lists cleared the same working day; the lawyer contacted within 2 working days if customers' stored value is stranded | [A venue closes unexpectedly](#a-venue-closes-unexpectedly) and the escalation table | |
| Customer-support acknowledgement | A customer's message, call or email reaches anyone | Acknowledged within 1 working day, even if the answer takes longer | Decided (23 November 2026): customers go to the venue first, and reach the operator by *Report a problem*, which makes a support case and emails them that it arrived ([support cases](#support-cases)); the reply mailbox is not set up yet ([known limitations](../roadmap/known-limitations.md#support-cases-and-the-platform-overview)) | |

## Daily handover record

*One page, written by the operator at the end of the day and read by whoever starts the next. A form to copy; nothing is filled
in. Write no customer's name, telephone number, email address, key or password on it: a booking code or a payment reference is
enough.*

**Date:** ____  **Venue(s):** ____  **Operator:** ____  **Back-up operator:** ____  **Started:** ____  **Finished:** ____

| Item checked | Checked | Count or value | Oldest age / note |
| ------------ | ------- | -------------- | ----------------- |
| **System health**: alerts outstanding; scheduler line | [ ] | | |
| **Backups**: state; newest snapshot age; last off-site copy | [ ] | | |
| **Needs attention**: every block opened | [ ] | | |
| **Payments to check** | [ ] | count ____ | |
| **Refunds owed**; overdue | [ ] | ____ / ____ | |
| **Owed back at the counter** | [ ] | count ____ | |
| **Messages to customers**: *Retrying*, *Given up* | [ ] | ____ / ____ | |
| Unpaid or held bookings, today and tomorrow | [ ] | ____ | |
| **Cash-up**: counted, expected, variance, counted by | [ ] | ____ / ____ / ____ | |
| **Handed back at the counter** matches the till | [ ] | | |
| SES reputation: bounce rate, complaint rate | [ ] | ____ / ____ | |
| Closures and anything unusual from the venue managers | [ ] | | |

| # | Unresolved issue (no customer names or numbers) | Venue | Booking code or payment reference | Owner (who) | Next action | By when | Told |
| - | ------------------------------------------------ | ----- | --------------------------------- | ----------- | ----------- | ------- | ---- |
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |

Money moved today that needs a second look (what, how much, who handed it over, the reference): ____

Incidents opened or closed today, and the times: ____

**Signed:** operator ____ (date, time) · venue manager ____ · handed over to ____ · received by ____ (date, time)

## The daily reconciliation operator

The pilot starts only when this person is named ([pilot readiness](pilot-readiness-2026-11-07.md)). Name: ____. Back-up: ____.
Reports to: ____. This is a description of the role from the checklists above; it adds no duty the checklists do not already
name, and it is not an employment document.

**Responsibilities.**

1. Does the start-of-day and end-of-day sheets for each pilot venue, and the weekly list, and fills in the handover record.
2. Opens every list that does not tell them it needs opening: *Payments to check*, *Refunds owed*, *Owed back at the counter*,
   *Needs attention*, *Messages to customers*, *Backups*, *System health*.
3. Compares what the screens say with the outside records: the venue's gateway dashboard for online money, the till and the
   cash-up for counter money, the SES console for email.
4. Chases the people who must act: the venue manager (a late share, an exception, a hand-back at the counter), the technical
   contact, the owner, the lawyer, in the order of the escalation table.
5. Rings the customers the screens say to ring.
6. Keeps the incident record and the handover record, and keeps evidence before changing anything.

**Must not.**

- **Never settle, close or clear a financial obligation on the screen's word alone.** *Mark refunded* and *Handed back* are pressed
  only by a named person after the money has actually gone, with its reference. *Mark checked* is pressed only after the payment
  has been compared with the gateway's own record, with a note, and it moves no money. *Dealt with* is pressed only when the
  cause has been dealt with.
- Never mark a refund done "to clear the list", never press a button on a row they have not read, and never settle a row on
  another day's evidence.
- Never create, edit, delete or re-date a receipt, a credit note or a ledger entry, or adjust a customer's credit or a pass, to
  make a figure agree. A variance is recorded as a variance.
- Never override a venue's cancellation terms or its late share; the venue manager decides.
- Never tell a customer that a credit note, a suspension, or the closing of a list means they have been paid or released from
  what they are owed.
- Never decide a legal, tax or privacy question, and never tell a customer or a regulator that a breach has or has not happened:
  the incident lead and the lawyer do ([a suspected privacy breach](#a-suspected-privacy-breach)).
- Never change `MAIL_DELIVERY_VERIFIED`, `OFFSITE_TRANSFER_APPROVED`, a key, a payment account or a venue's online-payment
  setting; those are the owner's. Never put a key, a password or a customer's data in a chat, a ticket or the handover record.
- Never restore a backup over the live database, or take the app out of service, without the technical contact and the incident
  lead.

**What the operator needs.** The access in [before the pilot starts](#before-the-pilot-starts-what-the-operator-needs) and the
escalation table filled in. The proposed targets above are the operator's yardstick only once the owner has confirmed them.

## Questions for the owner

Things this document could not source:

1. **Who gets access to each venue's Billplz dashboard** so the operator can make a refund by hand? The account is the venue's.
2. **A forgotten staff password while email cannot deliver:** no documented path was found (the server's two-factor reset
   clears the second step, not the password; `ADMIN_PASSWORD` replaces only a published default password at a restart).
3. **A named incident lead, a backup operator and the technical contact:** none is named in the repository.
4. **Limits for the weekly checks:** the cash variance, the agreed stored-value ceiling per venue, the oldest acceptable age
   of an owed refund, how often to drill a restore, and what performance to watch.
5. **Where the counter-owed list should be seen without opening it:** it is not in **Needs attention** and sends no email, so
   it is only seen if somebody opens it.
6. **The scheduler heartbeat and email health numbers have no screen:** only a red line when the scheduler stalls. Is a
   readable page wanted for the operator?
