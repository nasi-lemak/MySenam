# Messages to customers and venues

Authoritative for email, WhatsApp and SMS messages: what is sent when, delivery tracking, urgent news, venue alerts, staff calendars, marketing email and what WhatsApp costs. Template wording for Meta approval is in [WhatsApp templates](whatsapp-templates.md).

## Messages to customers

Confirmations, cancellations, class enrolments and waitlist offers are written
to an outbox the moment the thing happens, then sent separately and retried
with backoff — a mail server being down delays a confirmation; it never loses
the court. Staff see every message, and why one failed, under *Venues*.

The booking code is on the customer's screen the moment the booking is made,
with *Add to Google Calendar* and a calendar file beside it, so nothing waits
on a message arriving. Messages are the copy they keep:

- **Email first** (`SMTP_URL` + `MAIL_FROM` for any SMTP account — Gmail, Zoho,
  Brevo — or the `SES_*` settings + `MAIL_FROM` for Amazon SES over HTTPS;
  [email transports](#email-transports)). Anyone who gives an address gets their confirmation by
  email, with the booking attached as a calendar invite (each week of a
  series, and a reminder an hour before), so it is in their diary in a tap.
  It costs next to nothing. The booking form asks for the address as *Email
  (to get your booking link back if lost, and for your calendar)*: the link
  is emailed again only to the address on the booking
  ([getting a booking's link again](../features/booking.md#getting-a-bookings-link-again)).
  The confirmation says its link opens the booking itself, and that without
  it the booking is found on *My Booking* by its code and phone number
  (`msg.confirmedLink`); on WhatsApp the approved template keeps its own
  wording ([templates](whatsapp-templates.md#mysenam_booking_confirmed)).
- **WhatsApp for what must not be missed** (`WHATSAPP_TOKEN` +
  `WHATSAPP_PHONE_NUMBER_ID`). Each venue chooses under *Venue details →
  WhatsApp messages*:
  - **Urgent only** (the default): the venue's own cancellations and moves,
    and waitlist offers, go to the customer's phone as well — included, the
    platform pays.
  - **Everything**: confirmations too, and day-before reminders if ticked;
    urgent news is still included, the rest comes from prepaid credit
    (below).
  - **Off**: email only; anyone who cannot be reached shows under *Needs
    attention* for a call.
- **SMS is not offered**: it costs more than WhatsApp and Malaysian sender
  rules make it the harder of the two to run.
- A customer who gave no email, at a venue without WhatsApp, gets no message:
  they have the code on screen, the calendar buttons, and *My Booking*.
- Messages wait in the queue until a channel is configured, and the
  dashboard says so.

**What is sent, and when.** Each message is written the moment the thing
happens and sent at once, then retried while the provider fails, with a wait
that grows to two hours, until it is too old to matter ([when a provider is
down](#when-a-provider-is-down-and-what-keeps-a-message-from-being-lost)).

| When | Message | Channels |
|---|---|---|
| A booking, a weekly series or a class place is made | Confirmation, with a calendar invite | email; WhatsApp on *everything* |
| The customer cancels | Cancelled | email; WhatsApp on *everything* |
| Money paid online for a booking comes back, cannot be sent back, is later than the venue said, or is the venue's to send by a date | **Refund** notice (kind `refund_notice`): made (amount, date), problem, late, or owed by a date; once per change, in the language the booking was made in ([refund notices](#refund-notices)) | email only; urgent (not held to the daily limit) |
| A venue they hold a booking, pass, membership or credit at is suspended or held for an invoice | **Venue suspension** notice (kind `venue_suspension_notice`): what stands, what waits, whom to ask; once per suspension ([a venue taken off the marketplace](#a-venue-taken-off-the-marketplace)) | email only; urgent (not held to the daily limit) |
| A venue they hold a booking, pass, membership or credit at starts closing for good | **Venue closing** notice (kind `venue_closing_notice`): the closing date and what happens to each thing they hold there; once per close-down ([a venue closing for good](#a-venue-closing-for-good)) | email only; urgent (not held to the daily limit) |
| A close-down they were told of is called off | **Staying open** notice (kind `venue_staying_open_notice`): the venue stays open and what they hold carries on; once ([a venue closing for good](#a-venue-closing-for-good)) | email only; urgent (not held to the daily limit) |
| A host marks a player who did not come to an open game; the mark is taken back, let stand or made to count at every venue | **No-show mark** notice (kind `no_show_notice`): who, the game, the reason, where it counts, how to answer; once per change ([no-show marks](#no-show-marks-and-what-ends-soon)) | email only; not held to the daily limit |
| A customer's weekly booking has its last week within 7 days | **Your weekly booking ends** (kind `customer_notice`), with a link that opens it on My Booking to renew; once per series ([renewing a weekly booking](../features/booking.md#renewing-a-weekly-booking)) | email only |
| The front desk renews a weekly series a customer account booked | **Your weekly booking has been renewed** (kind `customer_notice`): the weeks booked and any skipped, with the link to the first; once per renewal | email only |
| A pass or membership of an account ends within 14 days; staff mark a no-show where the venue counts strikes | **Ending soon** / **missed booking** notice (kind `customer_notice`), once per item ([no-show marks and what ends soon](#no-show-marks-and-what-ends-soon)) | email only |
| A membership that renews by itself renews within 14 days, its renewal is not paid two days after it ended, or Stripe stops its renewal after failed payments | **Renews on** / **renewal not paid** / **no longer renews by itself** notice (kind `customer_notice`): the date, the amount and what the next term gives where the plan changed; once each, one more before a renewal if the plan changes again ([where a renewal stands](../features/pricing.md#where-a-renewal-stands)) | email only |
| The venue cancels — at the desk, by closing the day, by taking the court out of service, by a rain-out, or by calling off the class | **Cancelled by the venue**, with a *seen it* link (urgent); the email also says *Find another time*, a link to the venue's page on the same activity and date (the next day where that date has gone by), by the page's own `sport` and `date` parameters, in the customer's language (`findAnotherTimeUrl` in `src/lib/notify.ts`; `tests/rain-outs.test.ts`). The WhatsApp message keeps its approved template and has no such link | email; WhatsApp unless *off* |
| The venue moves a booking to another court | **Moved**, with the new court and a *seen it* link (urgent) | email; WhatsApp unless *off* |
| A waitlist place frees up | Offer, with a link to claim it (urgent: it expires); the page it opens can also turn the offer down | email; WhatsApp unless *off* |
| Somebody joins a waiting list online, giving an email address | **On the waiting list** (kind `waitlist_joined`), with the private link to leave it ([leaving](../features/booking.md#leaving-and-turning-an-offer-down)) | email only |
| A class's name or instructor is changed, to those enrolled and those holding an offer of a place, giving an email address | **A change to the class** (kind `class_changed`), once per person per change, saying what it was and what it is; an offer's carries its link ([changing a class](../features/programmes.md#changing-a-class)) | email only |
| Staff (from the roster) or the session's own coach (from their link) write to everyone booked on one class session or lesson, from 7 days before it until a day after, at most 3 a session ([a message to everyone booked](#a-message-to-everyone-booked-on-a-session)) | **A message from {venue} about {class} on {date}** (kind `session_message`): the sender's text as written, inside a fixed wrapper in each recipient's language with the venue's number for replies; to each booking's email and a child's guardians who asked for copies of reminders; held to the daily limit | email only, never WhatsApp |
| A class's next term is scheduled from *Repeat for next term* with current students first, to those enrolled in the term repeated, giving an email address | **Your place next term** (kind `class_next_term`), once per address per new series, in the language they booked in: the class, when it starts, the last day to book and a link to it ([current students first](../features/programmes.md#current-students-first-for-the-next-term)) | email only |
| The day before, for a booking made more than a day ahead | Reminder, **for that booking at that time**: a booking moved to another time is reminded of the new one, and one cancelled or moved while its reminder waited is not sent the old | email; WhatsApp only on *everything* with *Day-before reminders on WhatsApp too* ticked |
| The same, to a child's other guardian who asked | A copy of that reminder, naming only their own children on it, the class or court, the venue and when, never the code or the booking's link ([a family's sessions](../features/booking.md#a-familys-sessions)) | email only, to the guardian's proved address |
| A booking is paid later — online, or marked paid at the counter | Receipt | email only |
| Tournaments, leagues and open games: entering, coming off a waiting list, a tournament's new name before its draw, the draw, a season starting, a call-off, a game's changes, the day before a game a player joined | The programme's own message (kind `programme`) | email only |
| On a tournament's day: a side's match is the next on its court (within the hour, or late), and when a manager or official calls it to its court | **Next** and **Called** (kind `tournament_day`, template `mysenam_tournament_day`, prepared and not yet submitted to Meta in [WhatsApp templates](whatsapp-templates.md#mysenam_tournament_day)), once per fixture, side and call, to the account that holds the entry and in its language, never to somebody who left ([tournament day](../features/tournaments.md#tournament-day)) | email; WhatsApp only on *everything*, to a number the account proved |
| A player has new messages from somebody they play with ([messages between players](../features/player-messages.md#telling-people-a-digest-never-the-message)) | **You have N new messages in {place}** (kind `player_message`), with a link into the signed-in app; **never the message or its sender**; a digest: one per conversation per period (6 hours, `MESSAGE_DIGEST_HOURS`), sent by the scheduler once the period is over and only for what is still unread, or at once for somebody who chose that; at most 5 a day; none to the writer, to somebody who muted the context or turned the emails off, or to somebody a block keeps the message from; for a minor, the guardian's choice governs; held to the daily limit per recipient like any programme email | email only, never WhatsApp |
| An urgent safety or moderation event in a supervised youth group, or one about a person's own messaging: a report in its thread, a conversation closed, a child muted or a message removed, messaging paused for somebody, a guardian's consent changed ([supervised youth groups](../features/player-messages.md#supervised-youth-groups)) | The notice, at once (kind `safeguarding_notice`), to the supervisors, the guardians involved and the person; the venue's managers or the platform's owners get a staff alert; **never the message text**; never digested; **not held to the daily limit per recipient** | email only, never WhatsApp |

What a **team league** decides (a result confirmed, a forfeit requested or decided, a lineup named; kind `team_decision`, email only, to a captain, a
lineup player or a child's guardian) is **not held to the daily limit per recipient**, for the reason a staff alert is not: it is the venue's decision about
a team's match, and one written off on a busy day is a team that never learns it. Every other programme email is held to it.

Programme emails are queued in the outbox, inside the change's own
transaction where it has one (a withdrawal, a result, a season starting), so
one whose email fails is retried like any other. Each is written in the
language the player's account last used the site in (`users.locale`, kept
when a signed-in request carries a different language; migration 0112), or
the install's first language before it has one or if it no longer offers
it. What staff typed (a venue's reason for moving a game) and the names of
rounds ("Semi-final 2") stay as written.

### Email transports

Email leaves by one of two transports, chosen by configuration alone
(`emailConfig` in `src/lib/transports.ts`, the one place that says whether
email is set up and how). Both send the same message: the same sender,
subject and text, the booking as a calendar invite, and a venue's news with
the one-click unsubscribe headers.

| | SMTP | Amazon SES over HTTPS |
| - | ---- | --------------------- |
| Set by | `SMTP_URL`, `MAIL_FROM` | `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY`, `SES_REGION`, `MAIL_FROM`; optionally `SES_SESSION_TOKEN`, `SES_CONFIGURATION_SET` |
| Goes through | nodemailer, to any SMTP server, on port 25, 465 or 587 | SESv2 `SendEmail` at `https://email.<region>.amazonaws.com/v2/email/outbound-emails`, port 443 |
| Why | Any provider | Many cloud hosts refuse outgoing SMTP ports, especially on new accounts; HTTPS is not refused |

If both are set, **SES is used and `SMTP_URL` is not** (the validator calls that `contradictory`
and a production marketplace refuses to take sign-ups on it: [email configuration](#email-configuration-and-its-checks)). SES is chosen only
when all four of its required settings are present; the `AWS_*` variable
names are deliberately not read, since other tools on a machine set them
(sometimes to placeholders). With neither set, messages queue and the
dashboard says so, as for any unconfigured channel; on a production marketplace
sign-up and forgotten-password requests are refused instead of answered
*check your email* ([email configuration](#email-configuration-and-its-checks)).

**How the SES transport sends** (`src/lib/ses.ts`). The message is built
with nodemailer (`streamTransport`), without sending it, to get the finished
email as raw MIME; that goes as base64 in `Content.Raw.Data` with the sender,
the one recipient and the configuration set if there is one. The request is
signed with AWS Signature Version 4, service `ses`, by the signer the
off-site copies use (`signV4` in `src/lib/offsite.ts`), with no SDK and no
new dependency; it has a 15-second limit. `SES_REGION` must look like an AWS
region (`ap-southeast-1`) before it becomes part of the host name. SES's
`MessageId` is kept as the message's provider id.

**When SES says no.** The error carries SES's own words and the HTTP status
(`Amazon SES refused it (400): …`) and never a credential. A throttle (429,
`TooManyRequestsException`) or a 5xx is worded as SES being throttled or
unavailable; everything else, including the sandbox refusing an address that
is not verified (`MessageRejected`, "Email address is not verified"), is a
plain failure with its reason. Every failure goes through the outbox's usual
retry ([a failing provider is waited out](#when-a-provider-is-down-and-what-keeps-a-message-from-being-lost):
backing off to two hours, kept for up to seven days) and only then is the
message abandoned with the reason, so a throttle, a sandbox rejection or a
suspended account is retried and not lost, and staff see why under *Venues*.

**Sandbox and production access.** A new SES account is in the sandbox: it
sends only to addresses and domains verified in SES, at most about 200 a day
and one a second, and the sender (`MAIL_FROM`) must be a verified identity.
For real customers the account needs *production access*, which the owner
requests in the SES console (a description of the use; usually answered
within a day). The domain is verified by publishing the DKIM records SES
gives, and DMARC should be set on it too. The real-service check reads the
account and the sender's identity and says which of these is the case
([checks](../development/testing.md#staging-and-real-services)).

**What a bounce looks like.** The app does not read bounces or complaints
back: SES accepting the request is "sent" in the outbox, which is not proof
the message arrived. A bounce, a complaint or a suppressed address is
visible in SES's console and, with `SES_CONFIGURATION_SET` pointing at a set
with an event destination, in the events it publishes; reading them back into
the outbox is a known limitation. Nothing here has been checked against a
real SES account yet: the transport is tested against a stand-in for SES, so
email stays `INTEGRATION_VERIFICATION_REQUIRED` until the real-service check
passes ([workstream](../roadmap/integration-workstream.md)); what a bounce
looks like in practice is recorded then.

### When a provider is down, and what keeps a message from being lost

*(Audit 9, G1, G7 to G11, G13; [ADR 0056](../architecture/decisions/0056-outbox-reliability-messages-survive-outages-and-stops.md).)*

- **A provider outage is waited out, not counted.** A message that fails is
  tried again after 1, 5, 30 and then 120 minutes, and every 120 minutes
  after that, for as long as it keeps failing, until it is older than
  `MYSENAM_MESSAGE_MAX_AGE_DAYS` (default 7). An expired WhatsApp token, a
  suspended email account or a DNS fault of a day or two therefore loses
  nothing: what waited goes when the provider is back. Only a transport can
  say sending again cannot help (an address that is not an address, a number
  WhatsApp says it cannot deliver to, a message written for the other
  channel: `PermanentSendError`, `lib/send-errors.ts`), and that message is
  given up at once with the reason. An error not marked so is treated as
  the provider's.
- **Giving up for age is told.** When a message is given up for its age, each
  venue's managers get one email a day saying how many (and the way to send
  again what is still worth sending), and the platform's owners get the
  `messages-aged-out` alert (email and `MYSENAM_ALERT_WEBHOOK`). The
  `messages` alert (several failures in an hour and none sent) is as before.
- **Send again everything that failed.** *Messages* shows, for a venue with
  messages that failed or were given up, a button that puts every one written
  in the chosen window (24 hours, 3 days, 7 days) back in the queue
  (`POST /api/admin/messages` with `resendFailed`; the venue's own staff,
  recorded in the activity log as *Sent a message again*). It leaves out an
  account email (its link is not kept), a safeguarding notice, anything older
  than the longest age or past its own expiry, and what no longer stands (a
  cancelled booking's reminder, a withdrawn consent); each message is held to
  the daily limit for its recipient as a single resend is; at most 500 at a
  time, the oldest first, and it says when there are more.
- **Account emails are not stranded.** A password reset, a sign-up
  confirmation, an invitation or an application's address check keeps being
  tried while its link lasts (a reset 30 minutes, a sign-up link as set in
  `lib/registration.ts`, a staff invitation and an application's check
  days) and is given up when the link runs out (its text is wiped, as
  before). There is a way to a new one that needs nobody to find the old
  message: asking again for a reset or a sign-up link, *Resend* on a staff
  invitation, inviting again, or an applicant applying again (the owners see the
  unconfirmed application meanwhile).
- **A message is looked at again as it goes** (`staleReason`, `lib/outbox.ts`).
  A reminder is for one booking at one time (`reminder:<code>:<date>:<start>`):
  not sent for a cancelled booking, for a booking moved to another time since,
  or for a time that has begun; the one for the new time is written when it is
  within a day. A venue's campaign goes only to somebody whose consent still
  stands: unsubscribing after it was queued, or erasure, stops it.
- **Queue order.** What somebody waits for (a confirmation, a waitlist offer,
  a reset link, a cancellation notice) is sent before a venue's bulk news (a
  campaign, review requests), each oldest first: a campaign to two thousand
  people does not hold a customer's confirmation behind it.
- **The daily limit never swallows urgent news.** The limit per recipient (8 a
  day over everything) is held back for marketing, reminders, confirmations and
  the like. The urgent set (`URGENT_NEWS_KINDS`, `lib/outbox.ts`: what the venue
  does to a booking, a waitlist offer, a guardian's notice, `refund_notice`, `venue_suspension_notice`;
  safeguarding notices, team decisions, tournament-day notices, no-show notices, coach lesson emails and staff alerts
  are exempt as before) has a ceiling of its own, `MYSENAM_URGENT_PER_RECIPIENT_PER_DAY`
  (default 30, at least 8, at most 1000), counted among urgent notices alone, so the
  site still cannot be used to flood a number.
- **A step before sending cannot stop the sending.** `tickOutbox` runs password
  resets, sign-ups, waitlist offers, owed notices, digests, reminders, refund
  notices and guardian tasks each on its own: one that throws is logged and
  raised to the owners (`outbox-step:<name>`) and the rest run, the drain above
  all. A route that awaits the tick after its own action no longer answers 500
  for a poison row.
- **A message a stopped request never wrote is found again** (`notices_owed`,
  migration 0299; `lib/notices-owed.ts`, `tellOwedNotices`). The transaction
  that makes a booking through the booking route, a venue's cancellation
  through the staff cancel route or a closure, or a customer's own cancellation,
  also writes one row saying the customer is owed that message. The request
  writes the message at once as before; the outbox's tick, a few minutes later,
  writes it for any row whose message does not exist (a venue's cancellation
  without the reason staff typed; a customer's with the refund as it stands) and
  stamps the row told. A booking held for payment is told when it is paid or not
  at all if released. A booking made, or a booking cancelled, by any other path
  (the desk's own screens, the venue's API key, a test booking, a lesson the
  venue moved) owes nothing here: those tell nobody, or tell in their own way.
  Not covered: a series cancelled in one go, class enrolments, and the booking's
  own money (which the refund reconciler already recovers).

#### A message to everyone booked on a session

Decided by the team on 23 November 2026, the owner having delegated it
([programmes](../features/programmes.md#a-message-to-everyone-booked-on-a-session);
`src/lib/session-messages.ts`). A short plain text (up to 500 characters, no
attachments) that the venue's staff or the session's own coach write about one
class session or lesson, sent to everyone booked on it.

- **Not marketing.** It is a service message about a session the person booked,
  so it asks for no marketing consent and carries no unsubscribe link. In return
  it is held to the session: sent only from that session's roster or the coach's
  own page, from 7 days before it starts until a day after it ends, at most three
  per session, and only to the people with a confirmed place on it (and a child's
  guardians who asked for copies of reminders), never to anybody else.
- **What the email says.** Subject *A message from {venue} about {class} on
  {date}*; the body greets the person, says the same with the time, gives the
  sender's text exactly as written, then *To reply, contact {venue} on {phone}*
  and why they get it (their place, or the place booked for a named child), *It
  is not marketing*. The wrapper is in the recipient's language (the language
  the booking was made in, a guardian's account's own), in English, Malay,
  Chinese and Tamil; the text is never translated.
- **Email only, through the outbox** (kind `session_message`, one per address,
  dedupe key `sessmsg:<message>:<address>`), written in the same transaction as
  the message's record; retried like any email and held to the day's limit per
  recipient (one written off for it shows as given up under *Messages*). Staff
  see who it did not reach for want of an email, to phone them.
- **No WhatsApp.** A business message with free text needs a template Meta has
  approved, and a template's variable cannot carry 500 characters of anybody's
  text; none is prepared. Recorded in
  [known limitations](../roadmap/known-limitations.md#a-message-to-everyone-booked-on-a-session).
- Tested against the outbox and the stand-in transport only: delivery stays with
  the email integration's live check (`INTEGRATION_VERIFICATION_REQUIRED`).

#### Refund notices

The customer is told what became of money they paid online (`notifyRefundStates`,
every minute in the tick): **made** (the amount and the date), **a problem**
(the payment provider could not send it; the venue has been told), **late** (a
refund the venue makes by hand is past the date it gave), or **owed by a date**
(a refund the venue makes by hand, for a booking the venue cancelled; one the
customer cancelled themselves was told the date in the cancellation message).
One message per payment and state and amount (`refund:<payment>:<state>:<amount>`),
so running it again, on any server, writes nothing twice; a refund still asked of
or settling at the provider is not told until it settles; a refund made more than
three days ago is not told (a deploy does not announce history). Email only, in
the language the booking was made in (English, Malay, Chinese, Tamil), to the
booking's email; the text is the same line the customer sees on their booking page.
WhatsApp is not used (it needs a template Meta has approved).

#### A payment that was not applied

When money arrived and was applied to nothing (it came after the booking's hold was let go, was less
than the page asked for, or could not be matched to it; [settlement checks](../features/payments-and-credit.md#settlement-checks),
[ADR 0065](../architecture/decisions/0065-a-payment-is-settled-for-the-amount-the-gateway-took-and-never-into-a-lapsed-hold.md)),
its payer is emailed once (`payment_not_applied`, `src/lib/notify.ts` `notifyPaymentNotApplied`) saying the
booking was not confirmed by that payment and that the money is owed back, in the language the booking was
made in, by email only (urgent news: not held to the day's limit). It goes only to the booking's email when the
booking's account has proved that address (`users.email_confirmed_at`); an address only typed on a booking is
not relied on, and staff see that payment on the list of payments to check with *no usable contact*. One message
per payment (`payment-not-applied:<payment>`), and the payment is stamped told. The generic refund notice
(*owed by a date*) is not sent as well for a payment this one told. An excess owed back after an overpayment is
told by the refund notice, not this one.

#### A venue taken off the marketplace

When a venue is suspended by the owner (itself or with its business) or held for an invoice more than 14 days
overdue, each customer with something at it is emailed once (`venue_suspension_notice`,
`src/lib/suspension-notices.ts`, [ADR 0063](../architecture/decisions/0063-a-suspended-venue-tells-its-customers-sells-nothing-new-and-an-overdue-one-can-be-given-time.md)):
a confirmed booking, class or lesson not yet played, an active pass with entries left, an
active membership, or stored credit. The email says the venue is unavailable for now and
that it was not the customer's doing, what they hold there, that bookings stand and can be
cancelled and refunded as usual (link to their account, or *My booking* for a guest), what
still lets them in and what waits, by the suspension's kind
([ADR 0105](../architecture/decisions/0105-door-admission-reversal-and-suspension-kinds.md)):
under a hold for an invoice or an administrative suspension, bookings, passes and memberships
still let them in and only stored credit waits; under a security suspension nobody is let in at
the doors or desk, and passes, memberships and credit wait. Nothing is lost. Then the venue's
telephone number. In the
account's language (English, Malay, Chinese, Tamil), or the language a guest booked in. Urgent
news: not held to the day's limit per recipient. Once per suspension: each email is keyed by
venue, suspension stamp and address, `venues.suspension_told_for` records the stamp told for,
and the scheduler's holds check tells any suspension a stop left untold. A suspension made
security after its customers were told under another kind is told again, once
(`venues.suspension_told_kind`, migration 0515); one eased from security is not, as a lift is
not; one told before kinds were told was told what a security suspension does. An account that said it
is under 18 is not written to; a pass or membership sold at the counter to nobody with an
account has no address, and its venue tells them. Suspensions already in force when migration
0311 ran were not told. Passes and memberships are not extended for the time off.

#### A venue closing for good

When the platform owner starts a venue's close-down ([closing a venue for good](../product/marketplace.md#closing-a-venue-for-good),
[ADR 0093](../architecture/decisions/0093-a-venues-close-down.md)), each customer with something at it is emailed once
(`venue_closing_notice`, `src/lib/venue-closedown.ts` `tellClosingCustomers`), keyed by venue, closing date and address: a
confirmed booking, class or lesson from today on, an active pass with entries left or a membership running past the date, or
stored credit there. It is a service message about what they hold, never marketing, and says so. It gives the closing date and,
for each thing they hold, what happens: bookings up to the date stand; bookings after it will be cancelled by the venue and
refunded in full the way they were paid (each is then told as any venue cancellation is); unused pass entries are refunded at
the price paid for each; a membership stops on the date with its unused whole months refunded; stored credit is refunded in money,
or stays valid at the business's other branches where it is valid there today. Then the venue's telephone number and a link to
their account, or *My booking* for a guest. In the account's language (English, Malay, Chinese, Tamil), or the language a guest
booked in; urgent news, not held to the day's limit. An account that said it is under 18 is not written to. Sent when the
close-down starts; a stop between starting and sending is not swept again
([known limitations](../roadmap/known-limitations.md#closing-a-venue-for-good)). A close-down called off sends each address the
closing notice went to one **staying open** notice (`venue_staying_open_notice`, in the language the closing notice was written in,
urgent news): the close-down was called off, what they hold carries on, and it takes bookings again. A close-down started again
later is a new one, told again (notices are keyed by when it started).

#### No-show marks and what ends soon

*Hosts' marks* (`no_show_notice`, `src/lib/no-show-marks.ts`, [ADR 0072](../architecture/decisions/0072-a-hosts-no-show-mark-is-told-answered-and-reviewed-and-counts-at-its-venue.md)):
the player is emailed when a host marks them, when the mark is taken off (by the host or a reviewer), when a reviewer lets it stand, and when the platform's owner makes it count at every venue,
in their language (English, Malay, Chinese, Tamil), with the host's first name, the game, the host's reason and what to do. Once per change, under a key of the mark and the stamp of the change.
Not held to the day's limit per recipient (the venue's decision about a person); never WhatsApp. An account that said it is under 18 is not written to.

*What ends soon* (`customer_notice`, `src/lib/standing-notices.ts`): an account holder who is an adult, with an address, is emailed once for each pass or membership that ends within 14 days
(under a key of the item and its end date, so an extension is a new notice and a second run writes nothing), by the scheduler. Not for an item under 7 days old, a pass with no entries left, or a membership that
renews itself, has a later term or is suspended; nor for a venue that is suspended. And once when staff mark a booking a no-show at a venue that counts strikes: which strike it is, what happens at the limit (pay
online to book, or book at the counter), and the venue's number to ask; to the account's own address or a guest's on the booking. These are held to the day's limit per recipient like any other message.
The membership's notice names the venue's page to renew it on where the venue sells a plan for it online (else it says to ask the venue), and a pass's names the
venue's page to buy another where the venue still sells that pass online. A membership that renews by itself is written about instead before it renews, when its renewal is not
paid and when its renewal failed, each once, never telling the member to renew it by hand ([where a renewal stands](../features/pricing.md#where-a-renewal-stands)).
Email only: no WhatsApp template exists for any of it. Gift vouchers are not written about (only the buyer's address is held); a late-cancellation strike is not written about.
**Not verified against a real mailbox** (`INTEGRATION_VERIFICATION_REQUIRED`: email); the tests read the outbox.

*Coaches* (`coach_lesson`): a coach is told of every lesson still to come that they have not heard of, however long ago it was booked, and these emails are no longer held to the day's limit
([programmes](../features/programmes.md#a-coachs-own-schedule-no-account-needed)).

#### The platform's invoice to a venue

The monthly invoice is emailed to the venue's managers (a business's, through its
first branch) when it is issued, with the amount, the due date and where to pay, and
again `MYSENAM_INVOICE_REMINDER_DAYS` (default 3; 0 turns it off) days before it
falls due; the warning a week after the due date stays. Each is written once per
invoice under its own key and the invoice stamped after (`issued_notified_at`,
`due_soon_notified_at`, migration 0300), so a stop between the two writes nothing
twice, and the overdue warning is now told before it is stamped. Invoices issued
before the change are not told as new. Front-desk staff are not sent the invoice.

### Security mail

*(Pilot-readiness limitations L1 and L4; [ADR 0073](../architecture/decisions/0073-security-mail-is-its-own-class-and-a-production-marketplace-needs-email-that-can-deliver.md).)*

The mail a person cannot get into, or keep, their own account without is a kind of its own, `auth_email`, and is
not counted with ordinary mail:

| Message | Where |
| ------- | ----- |
| A sign-up link, and the notice an existing account is sent in its place | `src/lib/registration.ts` |
| A password-reset link, customers and staff | `src/lib/password-reset.ts` |
| The notice that a staff member's two-factor authentication was reset | `src/lib/two-factor-reset.ts` |
| The notice to the old address that a staff account's address was moved | `src/lib/staff-accounts.ts` |

Staff and player invitations, guest invitations, guardians' requests, team invitations, membership suspensions and an
application's address check stay `account_email` (held to the day's limit for ordinary mail as before): they are not what gets a
person into their own account.

- **Handled as `account_email` is.** The link is never shown to staff and not kept once the message has gone, been given up or been
  written off; it is never readdressed and staff cannot put it back in the queue (the person asks again).
- **Counted apart.** Ordinary mail's limit (8 a day per recipient) neither counts it nor holds it: eight booking mails to an address
  leave its reset and sign-up links alone, and a flood of reset requests for a victim never uses up their booking confirmations.
  Security mail has an allowance of its own, **10 a day per address**
  (`MYSENAM_AUTH_MAIL_PER_RECIPIENT_PER_DAY`, 5 to 100), counted among security mail alone.
- **One email for one wish.** A reset request within 60 seconds of the account's last link, or while that link's email has not yet
  gone, is answered like any other and makes no second link or email; the account's cap is 3 links an hour; a sign-up address's
  3 an hour and 5 a day. Requests that arrive together make one.
- **Honest about delivery.** "Sent" is set only when the provider accepted the message. A temporary failure is tried again after
  1, 2, 5 and then every 10 minutes while the link is valid (ordinary mail's wait grows to two hours); a refusal that cannot be
  helped is given up at once with the reason; a link that ran out before delivery is dropped unsent, "Not sent: it ran out before
  it could go". All three stay in the platform's messages (*Venues & staff → Messages → Platform emails*) as `failed` or
  `abandoned` with the reason. `abandoned` is the outbox's one terminal "given up" status.
- **Past the allowance** the message is written `abandoned` ("Not sent: already 10 sign-in and account emails to this address
  today…"), the link it would have carried is void, and the platform's owners get the `auth-mail-ceiling` alert (at most one in six
  hours, never naming the address). A link that ran out unsent raises `auth-mail-expired`. The person is told what everybody is
  told: nothing about the address is revealed.
- **What the operator does for a legitimate person who is locked out.** Open the platform's messages and find the email to their
  address: *Not sent: already N sign-in and account emails* means the allowance (it falls as the day's count ages; asking again
  after the oldest of the counted emails is a day old works; an address that is being flooded is somebody else's attack and
  should wait, not be raised), *ran out before it could go* means the provider was down (check [email health](#email-configuration-and-its-checks),
  fix it, then they ask again), a provider's reason means that (a sender not verified, the sandbox). Confirm who they are by the
  means the venue already has (a booking code and the phone number on it). The operator **never sends a link by hand and never
  reads one out of the database**: tokens are kept only as keyed hashes and the text of an account email is not kept. A person
  whose account uses Google can sign in with Google meanwhile. Raising `MYSENAM_AUTH_MAIL_PER_RECIPIENT_PER_DAY` is for an install
  whose legitimate traffic needs it, not for one address.
- **Shared networks.** Sign-up requests are counted per client address (5 an hour) and reset requests per client address (30 an
  hour); many people behind one venue network count together. Both can be raised
  (`MYSENAM_SIGNUPS_PER_ADDRESS_PER_HOUR`, `MYSENAM_RESETS_PER_ADDRESS_PER_HOUR`); the sign-in budget (10 in 10 minutes) that the
  link pages share is not a setting ([rate limiting](../architecture/security.md#rate-limiting)).

Tested in `tests/auth-mail-allowance.test.ts` (eight ordinary messages then a reset, a sign-up and a notice; the allowance and its
alert; repeated and concurrent requests, on PGlite and Postgres; a temporary failure and its retries; a refusal; a link that ran out;
one-time use; an unknown address; a shared network) with a stand-in provider. That proves the app's handling, not delivery.

### Email configuration and its checks

*(Pilot-readiness limitation L2; [ADR 0073](../architecture/decisions/0073-security-mail-is-its-own-class-and-a-production-marketplace-needs-email-that-can-deliver.md).)*

`src/lib/email-config.ts` is the one validator of the install's email settings. It reads the environment and answers with a state:

| State | Means |
| ----- | ----- |
| `not_configured` | no provider at all |
| `invalid` | SES half set up, a region that is not an AWS region, an SMTP address that is not `smtp://` or `smtps://` with a host, or a `MAIL_FROM` with no address in it |
| `contradictory` | SES and SMTP both set (the app uses SES and ignores SMTP) |
| `missing_sender` | a provider and no `MAIL_FROM` |
| `log_only` | `MYSENAM_SEND=log`: every message, links included, goes to the server log and is marked sent |
| `configured_unverified` | looks right; no controlled delivery check is recorded |
| `delivery_verified` | looks right, and `MAIL_DELIVERY_VERIFIED` holds the fingerprint of exactly this provider and sender |

Problems name settings and never their values. **Provider reachable** is not a state but an explicit call that asks the provider
without sending a message (Amazon SES's account call, or an SMTP connection and sign-in): the owner's `POST /api/admin/system`
with `{"check":"email"}`, and the verification script. It is never made at start-up, by a page, or by the tests, and *reachable* is
not *delivered*. **Delivery verified** is never inferred from credentials: `node scripts/verify-integrations.mjs email --send`
(to an address the operator controls, `VERIFY_EMAIL_TO`) prints the fingerprint after the provider accepted the message; once a
person has confirmed in that inbox that it arrived, not in spam, with SPF, DKIM and DMARC passing, the operator sets
`MAIL_DELIVERY_VERIFIED` to it and restarts. Changing the provider (region or host) or the sender gives a new fingerprint and
returns the install to *configured, unverified*.

**On a production marketplace** (`NODE_ENV=production` and `MYSENAM_MARKETPLACE=on`, as the staff two-factor default reads
it), a state that cannot deliver (everything above except the last two, `log_only` included) **refuses** a sign-up request and a
forgotten-password request, for customers and staff: `503` `EMAIL_UNAVAILABLE` ("Sign-up and password reset are not available
right now. Please contact the venue you booked with, or try again later."), the same whatever the address, with nothing written
down. The start-up log says so as an error and the owners get a `config:email` alert. The one exception is
`MYSENAM_SEND=log` together with `MYSENAM_SYNTHETIC_DATA=on`, for staging and acceptance installs that hold synthetic data and no
real account; it is honoured and flagged all the same. There is no other bypass. `configured_unverified` does not refuse (requests
queue and are tried; the owners' alert says delivery has not been verified until it is). An install that is not a marketplace is
warned, not refused; there is no mode that switches authentication off. Development and tests keep their mock and log transports
and are never refused.

**What the owner sees** (`GET /api/admin/system`, `email`; the *System health* panel for the alerts, and its **Email** section for these numbers:
[email on System health](../operations/monitoring.md#email-on-system-health)): the state and its
problems; the last hour's sends (accepted, refused, share refused); the email waiting and the age of the oldest (a venue's bulk
news excluded); what was given up in the last day, security mail apart. The scheduler checks after each outbox pass, at most
every five minutes: `email:failing` when at least 5 sends in an hour were tried and at least half were refused, `email:backlog`
when the oldest waiting email is 30 minutes old, `config:email` for the configuration, each cleared when it stops. A message's
`last_attempt_at` (migration 0343) is what the hour is counted on; messages from before it are not counted. No token, link
or credential is ever in a log, an alert or this answer (tested across a full reset flow, a failure and a recovery).

Setting up Amazon SES for real customers, with the controlled check, is in the [SES checklist](../operations/email-ses-checklist.md).

### Emails that belong to no venue's customers

Emails to people applying to list a venue, password reset links, alerts to
the platform's owners and to a venue's staff, and WhatsApp credit alerts go
through the same outbox (`emailPlain` in `src/lib/outbox.ts`), so they are
retried with the same backoff, listed with how they went, and never sent
twice:

| Message | Kind | Belongs to | Gives up |
| ------- | ---- | ---------- | -------- |
| Password reset link (customers and staff), a sign-up link | `auth_email` ([security mail](#security-mail)) | the platform | when the link runs out (`expires_at`, the reset's own lifetime) |
| Confirming an application's email address | `account_email` | the platform | when the confirmation link runs out |
| An application approved, refused, or asked for more | `applicant` | the platform | after seven days of failing (`MYSENAM_MESSAGE_MAX_AGE_DAYS`), or at once for an address that is not one |
| Alerts to the platform's owners (system alerts such as a failed backup, courts or classes piling up, an application, a reported review, a dispute on the platform's account) | `staff_alert` | the platform | after seven days |
| Alerts to a venue's staff (a suspension or payment hold, a review hidden, a league or dispute matter, WhatsApp credit low) | `staff_alert` | that venue | after seven days |
| A support case arrived: *We got your message* with its number, never the message ([support cases](../operations/pilot-daily-operations.md#support-cases)) | `support_received` | the platform | after seven days; held to the daily limit per recipient |
| The platform owner's reply on a support case, in the case's language; its `Reply-To` is `MYSENAM_SUPPORT_EMAIL` where set | `support_reply` | the platform | after seven days; not held to the daily limit (the operator's own deliberate message) |

- **A link that has run out is not sent.** A reset email still queued when
  its link stops working is given up ("Not sent: it ran out before it could
  go"), not retried, and cannot be put back in the queue, to the same
  address or another.
- **What it carries is not kept.** Once an `account_email` or `auth_email` is sent, given up
  or capped, its body (with the link) is wiped from the outbox; the owners'
  list shows that it went, never the link.
- **Staff alerts are not held to the daily limit** that protects customers
  from being flooded, since an alert that does not arrive is worse than one
  too many; the request rate limits on asking for a reset or applying stay
  as they were.
- **Who sees them**: the platform's own messages are listed for the
  platform's owners under *Venues & staff → Messages → Platform emails*,
  and only they can resend one; a venue's staff alerts are listed with that
  venue's messages.
- Applying with no mail server configured still opens the application at
  once (development and log mode); with one, the confirmation waits in the
  queue rather than being skipped on a first failure.

Tested with a stand-in mail server that fails and recovers
(`tests/platform-messages.test.ts`, on PGlite and Postgres).

**Sent is not received.** *Sent* means the mail server accepted the message.
It may still bounce, be filtered as spam or sit in a full mailbox; bounces
and complaints are not read back from any provider. Live delivery,
SPF/DKIM and bounce handling are part of the
[launch checklist](../operations/deployment.md#launch-integration-checklist).

Closing a day that has bookings or classes on it is refused until staff say
to cancel them; then each customer is told, as above. Messages are written in
the language the customer booked in.

**In the message's language, links and times too.**

- *Links.* Every link MySenam puts in a message to a customer (a waiting-list
  offer, *My Booking*, a receipt, *I have seen this*, a review, a gift
  voucher, a loyalty reward, a company account's invoice, confirming
  marketing email, a customer's password reset, programme emails and the
  guardian emails' people page) carries the message's language as a fixed
  parameter, `?lang=ms`, so it opens in that language in a browser that has
  never been to the site; a language the person has chosen with the switch
  wins ([regions](../product/regions-and-tax.md)). A staff password reset's
  link carries the staff member's own language; staff alerts and coach
  emails carry no link parameter.
- *Times.* A message writes a time as its language does, by the same
  formatter as the pages (`formatHour` and `formatMinute`, from
  `clockTime` in `src/lib/region.ts`): *6:30 PM*, *6:30 PTG*, *下午6:30*,
  *18:30*; a moment (a guardian change, a payment deadline) in the venue's
  time zone. Staff and coaches are written to in their own language, times
  as it writes them ([a language of their own](../product/regions-and-tax.md#a-language-of-their-own-for-staff-and-coaches)).

Tests: `tests/link-locale.test.ts` (the parameter, the middleware, the
language a page opens in, links in an offer, a confirmation, a receipt and a
venue's cancellation), `tests/message-times.test.ts` (each language,
morning, afternoon and past midnight, in the venue's zone).

### Guardian notices

When who acts for a participant changes (ADR 0023;
[another guardian by invitation](../features/venue-operations.md#another-guardian-by-invitation)),
the participant's other guardians with an account (acting for them now, not
paused) are emailed through the outbox (`notifyGuardianChange` in
`src/lib/guardian-requests.ts`, kind `account_email`, in the language each
account last used):

| When | To | Says |
| ---- | -- | ---- |
| Another guardian added (a request agreed, or made by an exception) | every other guardian, except the new one and the one who just agreed | that a guardian was added for {name}, and when |
| A guardian's relationship ended (ended by them, or revoked by staff) | every remaining guardian | that a guardian stopped acting for {name}, and when |
| A request staff started was accepted and waits for agreement | every guardian who could agree | that another adult asked, that nothing changes unless they agree or a manager records an exception, and where to answer |

Each names the participant and the general nature of the change and when it
took effect (in the venue's time zone), links to the account's people page
(`/account#people`) to report a mistake or answer, and gives the venue to
contact (its name and number) where a venue is involved. Never the other
adult's name or details, and never a location, court, schedule or anything
else private. A guardian taking over, with their own account, the
relationship a venue recorded by name and number is told to the others the
same way (`gw5.mail.claimed`). An exception that requires it
(`suppressNotice`, a manager's) tells nobody, and the participant's history
says so (`guardian.notice_suppressed`).

Guardians a venue recorded by name and number only have no email
(`noticeContactGuardians` in `src/lib/contact-guardians.ts`;
[guardians without an account](../features/venue-operations.md#guardians-without-an-account)):

- At a number a code has come back from (staff sent a code to it and the
  guardian read it back), and where WhatsApp is set up, a WhatsApp message
  (kind `guardian_notice`, template `mysenam_guardian_notice` in
  [WhatsApp templates](whatsapp-templates.md)), in the language of the code
  that came back (`participant_guardians.contact_locale`, migration 0198;
  the install's first language for one confirmed before): the venue's name,
  what changed (another guardian added; a guardian stopped acting; another
  adult asked to become a guardian, nothing changing unless a guardian
  agrees or the manager records an exception; a guardian recorded by name
  and number now on their own account, nobody new acting), and the venue's
  page, in that language, to find its number; ask at the counter or call.
  Never the child's name, birth year or anything about them, nor the other
  adult's, since a number is not an identity. Paid by the platform, as
  urgent news is; queued, retried and capped per number like any other.
  SMS is not used: the outbox has no SMS channel.
- Otherwise nothing is sent, and the venue that recorded them gets a task
  (`guardian_notice_tasks`, migration 0173, with why: the number was never
  checked by a code, or no WhatsApp), shown under *Needs attention* to its
  staff until one of them marks it done (`POST /api/admin/attention`,
  `guardianTold`), with who.
- A WhatsApp notice that does not reach them becomes the same task, with
  why *not delivered* (`taskUndeliveredNotices`, migration 0184): given up
  by the outbox (too old after days of failing, a number WhatsApp cannot
  deliver to, over the day's limit for the number, run out) or reported undelivered by WhatsApp afterwards. Which notice went to
  which guardian about what is kept (`guardian_notice_messages`), and the
  task names the message; it is made once per notice, after each outbox
  drain (`tickOutbox`), and not for a guardian whose relationship has since
  ended. A notice that was sent and not reported undelivered makes no task:
  WhatsApp's acceptance is not proof it was read.
  Tests: `tests/guardian-notice-undelivered.test.ts`.

The codes staff send to such a number (`gw5.sms.code`: the code and the
venue's name) go through the phone-check delivery (`src/lib/phone-check.ts`,
SMS or WhatsApp's authentication template) and its daily limits, not the
outbox.

Queued like any other message: retried when the mail server is down, held
to the daily limit per address, its body (with the account link) wiped once
sent. The change is made and recorded before anything is queued, so a
failed delivery, or a failure even to queue it (recorded as
`guardian.notice_failed`), never undoes the change or loses its record; the
queued messages are listed in the participant's history
(`guardian.notified`, and `guardian.notified_contact` for those recorded by
name and number). Tested with a transport that fails and a queue that
throws (`tests/counter-guardians.test.ts`), and the WhatsApp notice and the
tasks with a stand-in SMS gateway and a queued WhatsApp message
(`tests/guardian-contact.test.ts`, the notice's language, each change's
wording and its three values too); live delivery is part of the email,
SMS and WhatsApp integrations' verification.

**The guardian notice template is prepared, not submitted.** Before any
notice can reach a guardian:

1. In WhatsApp Manager, under the business account that owns the number in
   `WHATSAPP_PHONE_NUMBER_ID`, create `mysenam_guardian_notice` (with this
   install's `WHATSAPP_TEMPLATE_PREFIX` if it has one), category
   **Utility**, with its four translations (`en`, `ms`, `zh_CN`, `ta`)
   exactly as in [WhatsApp templates](whatsapp-templates.md#mysenam_guardian_notice)
   and the sample values given there for its three variables.
2. Wait for Meta to approve each translation. Meta may re-categorise it or
   ask for changes; a changed wording is changed in the dictionaries first
   (the test that compares them with the document fails otherwise) and
   submitted again.
3. Nothing else is configured: the notice goes through the WhatsApp set-up
   every other message uses (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`).
   Until the template is approved a notice sent fails at Meta, is retried,
   is given up, and becomes the venue's task like any undelivered notice;
   nothing about a guardian's consent or relationship waits on it.

Then verify it live, as the WhatsApp integration's other templates are,
before calling it working ([testing](../development/testing.md)).

### Urgent news, and knowing it arrived

A cancellation or a move by the venue is something a customer must not miss —
otherwise they turn up to a court that is not theirs. Each one opens a notice
that stays on **Bookings → Needs attention** until somebody knows the customer
has it:

- The message carries a link; the customer taps *I have seen this* on the
  page it opens (opening the link alone does not count, since email scanners
  open links by themselves), and the notice closes.
- Until then the desk sees how far it got: *waiting to send*, *sent* (email
  accepted by the mail server), *delivered to phone* and *read* (WhatsApp
  reports both back through the webhook), *failed*, or *no email or
  WhatsApp — call them*, with the number to ring. Soonest booking first.
- *I have told them* closes it once staff have rung or spoken to them. Closed
  notices stay visible for a week.

The message list under *Venues & staff* shows the same delivered, read and
not-delivered states for every WhatsApp message.

Numbers are sent the way WhatsApp wants them, whatever was typed:
`012-345 6789` becomes `60123456789`.

### New-booking alerts to the venue

Under *Venue details → New-booking alerts* a venue gives an email address, a
WhatsApp number, both or neither (the default). Each booking a customer makes
online then goes to them too: who booked, their number, the court and time,
the code, the amount and whether it is paid. A booking held for payment is
announced once it is paid, when it stands. Bookings staff make at the desk
are not announced back to the desk.

- They go through the same outbox as customers' messages, so they are retried
  and show under delivery, but are **not held to the daily limit per
  recipient**: that limit is there to keep the site from flooding somebody
  else's phone, and a busy venue takes more bookings than it allows.
- On WhatsApp each alert counts against the venue's messages like any other,
  and needs the `mysenam_venue_new_booking` template below approved.
- They are written in the staff language chosen with the address and number
  (*Alerts written in*; `venues.alert_locale`), else the install's first
  staff language, their hours as it writes them
  ([a language of their own](../product/regions-and-tax.md#a-language-of-their-own-for-staff-and-coaches)).
- Where the venue asked, customers' online cancellations and changes are
  announced the same way, in the same language (kind `venue_booking_change`,
  template `mysenam_venue_booking_change`, prepared and not yet submitted to
  Meta); which ones, and how far ahead, is in
  [booking alerts](../features/venue-operations.md#booking-alerts).

A lesson's confirmation names the coach where it names the court (*Court 1,
lesson with Ana Lim*). A booking, class enrolment or waiting-list offer made for
somebody else ([booking for somebody else](../features/booking.md#booking-for-somebody-else))
goes to the customer who made it (the guardian), through their usual
channels and preferences, and names who it is for in the same place (*Court
1, for Alya*; *Kids gym, for Alya*); the participant needs no email or phone
of their own, and nothing else about them is said. The templates are
unchanged: the name is part of the place they already carry. A customer's cancellation says what happened to the
money: the late-cancellation fee kept, refunds on their way and how, or that
nothing is owed. That changed the `mysenam_booking_cancelled` template (a new
`{{5}}`), which has to be submitted to Meta again. A gift voucher bought online
is emailed in the language it was bought in.

### Bookings in staff's own calendar

Under *Venue details → Bookings in your own calendar* a manager turns on an
iCalendar feed (`lib/staff-calendar.ts`). Staff subscribe to it in Google
Calendar, Outlook or their phone, and the venue's bookings and classes show up
next to the rest of their day, from a week back to 90 days ahead. Each booking
is *Court 1: Name (unpaid)* with its code, times, number and amount. Each class
is *Yoga Flow (6/8)*. Cancelled bookings drop off at the next refresh, which
the feed asks for every 30 minutes.

- What people read (each event's title and description, the calendar's
  name) is in the staff language the address names (`?lang=ms`), with times
  as that language writes them: the address the dashboard shows names the
  own language of whoever turned the feed on or looked it up, else the
  language they were reading the dashboard in. A language staff
  screens do not have, or none, gives the install's first. What calendar
  apps read (start, end, zone, ids) is the same in every language
  ([times for staff](../product/regions-and-tax.md); `tests/staff-times.test.ts`).

- The address is `/api/calendar/<token>.ics` on the venue's own domain where
  it has one. A calendar app cannot sign in, so the long random token is the
  key. It shows customers' names and numbers, so *Make a new address* replaces
  it (calendars on the old one stop updating) and *Turn off* withdraws it. Both
  go in the activity log. Turning it on, renewing it and turning it off are for
  managers; front desk can copy it.
- The database keeps no readable copy of the token: the feed is found by its
  hash, and the copy the dashboard shows again is sealed with the install's
  secret, which a database copy or backup does not carry
  ([security](../architecture/security.md#private-links-and-who-decides-approvals)).
  An address made before that (migration 0240), or on an install restored
  without its secret, keeps working but is not shown: the dashboard says so,
  and a manager makes a new one to copy.
- Each address lapses a year after it is made; the dashboard shows the date,
  and once it has passed the feed answers nothing and the dashboard says to
  make a new one (`tests/calendar-feed-hash.test.ts`).
- The response is `Cache-Control: private, no-store` and `noindex`.

### What WhatsApp costs, and who pays

Meta charges the platform for each template it delivers to a customer — a
few sen each in Malaysia, more for marketing, which MySenam never sends.
Email costs next to nothing and is the default. The codes that check a
customer's phone number are the platform's own cost: they protect the whole
marketplace, not one venue.

- **Urgent news is included.** A venue's own cancellations and moves, and
  waitlist offers, are few — at an assumed 2% of bookings each and one
  surprise closure a month, roughly RM0.60 a month for a 1-court venue and
  RM11 for 20 courts at a few sen a message — so the platform pays for them
  and no venue needs credit to be sure its customers are told.
- **Prepaid, never billed afterwards,** for everything else. On a marketplace a venue buys
  WhatsApp messages in packs — `MYSENAM_WHATSAPP_PACK` (200) for
  `MYSENAM_WHATSAPP_PACK_PRICE` (RM20) — paid online into the platform's
  Billplz account, or by transfer and marked paid by the owner. Each message
  sent spends one; one that fails to send is given back. A message is spent for
  once: if the process stopped after the spend and before the message was marked
  sent, the retry does not spend again (`spendCredit` nets the message's own
  spend and give-backs; `tests/whatsapp-usage.test.ts`).
- **At zero, those messages stop; nothing else does.** Email, the on-screen
  code and urgent news on WhatsApp carry on, and nothing is sent on credit. The venue's staff are
  emailed at 20 left and again at none. So a venue that stops paying costs
  the platform nothing.
- **What staff see.** Under *Venue details → WhatsApp messages*: off, urgent
  only or everything; this month's urgent messages (included) and those from
  credit; and on *everything*, messages left, *Buy 200 messages · RM20*, what this month went on,
  and an estimate — bookings a month in, messages and packs out.
- **The platform owner** can mark a pack paid or void it, and give messages
  (a trial, goodwill).
- A venue's own install (not a marketplace) pays Meta itself: choosing
  *everything* is all it takes.

**Customers who ask on WhatsApp.** WhatsApp lets a business answer a customer
who wrote first with plain text; starting the conversation takes an approved
template. Meta's own pricing page says such replies are free, but resellers
report charges for them from 1 October 2026, so each reply spends a message
of the venue's credit like any other. Once `WHATSAPP_CHAT_NUMBER`,
`WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` are set, the confirmation
screen of a venue with WhatsApp on and credit left shows a green *Send it to
my WhatsApp* button. It opens a chat with the platform's number
with *Hi! Please send me booking MS-XXXXXX.* typed in; the customer presses
send.

- The confirmation waits `MYSENAM_WHATSAPP_CHAT_HOLD_MINUTES` (3) before it
  goes as a template. If the customer's message arrives first, the same words
  go as the reply instead, and the template never goes: one message either
  way, whichever Meta charges less for.
- Writing later — or again — gets the latest message about the booking.
- Only to the number the booking was made with. A code from any other number
  gets no answer.
- Waitlist offers and cancellations are never held; nobody is waiting on a
  screen for those.
- Staff see these as *reply in chat* in the message list, counted apart
  under *This month*.

To switch it on, in the Meta app: *WhatsApp → Configuration → Webhook*, set
the callback URL to `<MYSENAM_URL>/api/whatsapp/webhook` and the verify token
to `WHATSAPP_VERIFY_TOKEN`, then subscribe to the `messages` field. The same
subscription carries Meta's delivered, read and failed reports, which is what
lets staff see whether urgent news reached a phone. The app
secret is under *App settings → Basic*. A delivery without a valid signature
is refused.

## News from venues (marketing email)

A venue can email news and offers to customers who asked for them, and to
nobody else (`src/lib/marketing.ts`, migration 0059). Written for
Malaysia's PDPA and Singapore's PDPA and Spam Control Act; not legal
advice, and a venue running promotions should still check with its own
adviser.

- **Asked, never assumed.** Under the booking form, once an email address
  is typed, an unticked box: *Email me news and offers from {venue}. I can
  unsubscribe at any time.* Ticking it is recorded per venue and address,
  with the words as shown in the customer's language and when. Nothing else
  signs anybody up: not an account, not a booking at the counter, not staff.
  An address that is not the signed-in account's own (anybody can type
  one), or one that had unsubscribed, is sent one email asking it to confirm,
  and nothing else until it does.
- **Stopping is one click** from the link at the foot of every copy (a
  page with a button, so mail scanners following links do not unsubscribe
  people), or from *News from venues* on the account page. Booking
  confirmations, reminders and receipts are not marketing and keep coming.
- **Sending** is under *Venues & staff → News to customers* (managers): a
  subject and some words, a test copy to yourself first, then *Send to N*
  after a confirmation. Every copy ends with why the customer gets it and the
  unsubscribe link, in the customer's own language; the venue cannot remove
  it. At most 4 in 30 days per venue. The usual daily cap per recipient
  applies.
- **To some of them.** *Send to* chooses who, among those who agreed and
  have not unsubscribed, and only them (`segmentCount`, `sendCampaign`; the
  choices in `src/lib/marketing-segments.ts`):
  - *everyone who agreed*;
  - *not back in 30, 60 or 90 days*: came before (a confirmed booking at
    the venue, not marked no-show) and not since;
  - *membership ending in 14 or 30 days*: an active membership at the venue
    ending in that time that neither renews by itself nor already goes on
    into a later one;
  - *regulars of an activity*: three visits or more for one of the venue's
    activities in the last 90 days.

  A person is matched by the address they agreed with, or by the account it
  belongs to, and by a booking with neither an account nor an address made
  under the number that account has verified now, where no other account has
  it verified (a booking at the counter by phone alone, B173). A booking under
  another account or address is that one's, and memberships match by account;
  a number's earlier bookings count, though somebody else may have had it then.
  It is read at the consent's venue only. The panel says how many
  would receive it before anything is sent, never who; nothing is sent until
  *Send to N* is pressed and confirmed, and nothing is sent by itself on a
  schedule. The same subject and words are refused a second time within a
  day, and two presses at once send once (the venue's row is locked while it
  is sent; each copy has its own key in the outbox). The campaign keeps the
  group's name, never its list. The panel says it costs no message credit;
  an offer is a [promo code](../features/pricing.md#promo-codes) the venue makes and
  names in the words (`tests/marketing-segments.test.ts`,
  `tests/components/marketing-segments.test.tsx`).
- **Email only.** No WhatsApp: each message costs the venue, and in
  Singapore marketing messages to phone numbers fall under the Do Not Call
  registry.
- **Personal data:** consents (with their wording) are in the customer's
  data export, and closing an account deletes them.
