# Authentication and sessions

Authoritative for customer sign-up, customer and staff sign-in, sessions, two-factor authentication, Google sign-in, phone checks and password resets.

## Admin access

`/admin` is protected by operator accounts (scrypt-hashed passwords, HTTP-only
session cookies) held in the `admins` table. On a fresh database the first
platform owner is created automatically:

- Email: `ADMIN_EMAIL`, default `admin@mysenam.my`
- Password: `ADMIN_PASSWORD`, default `mysenam-admin` in development only

**In production the default password opens nothing.** With `NODE_ENV=production`
no owner is created unless `ADMIN_PASSWORD` is set, is not the published
default and is at least 12 characters; the server logs why and the install
stays locked until it is set. Signing in with the published default is
refused for any account. An owner created earlier that still has the default
is given `ADMIN_PASSWORD` at the next start (and signed out everywhere), which
is how an older install gets its owner back: set it, restart
(`adminPasswordProblem`, `replaceDefaultOwnerPasswords` in
`src/lib/admin-auth.ts`). Once signed in, the owner can add venues and issue
staff accounts from the *Venues & staff* tab.

Staff accounts are a platform owner (no venue, no business), a business
manager (a business, every branch of it), or branch staff at one venue, who
are a manager or front desk. What each may see and do, and how that is
enforced on every admin route, is in [tenancy and roles](tenancy.md). Each
account may have a language of its own (English, Malay or Chinese), set by
whoever makes it or by the person with the dashboard's language switch
([regions](../product/regions-and-tax.md#a-language-of-their-own-for-staff-and-coaches)).

Customer accounts are separate (`users`, `src/lib/auth.ts`): an email and
scrypt-hashed password, or Google sign-in, and an HTTP-only session cookie.
An account with a password is made by a link emailed to its address
([signing up](#signing-up)).
Signing in, a customer's or staff's, hashes the password given even when no
account has the address or the account has no password, so a wrong address
takes about as long as a wrong password
([no account enumeration](security.md#no-account-enumeration)).
A booking needs no account; a weekly series, stored credit, passes bought
online and the personal-data export do. A customer account keeps
the language it last chose (`users.locale`); signing in (password, Google,
finishing a sign-up or a password reset) puts that language on the device, so
the account's choice wins over whatever the browser had (`src/lib/saved-language.ts`).

**Coaches reviewing approval applications** do so signed in to their own
customer account, which a manager links to the coach record by the account's
email (`coaches.user_id`, *Courts & rates → Online applications*); the
account's approvals page lists what that venue named them for, and every
decision records the coach and the account. A coach's private schedule link
(`/coach/<token>`) shows their lessons and takes their hours, and decides no
application ([ADR 0020](decisions/0020-approval-to-booking-payment-and-authority.md)).
Customer accounts have no two-factor authentication.

## Two-factor authentication (2FA)

Staff accounts can change payment keys, refund money and read every
customer's number, so each can add a second step to signing in: a six-digit
code from an authenticator app (Google Authenticator, 1Password, Authy and the
like; RFC 6238 time-based codes), set up from *Two-factor authentication* at the top
of the admin dashboard by scanning a QR code.

- **Signing in** with it on takes the password, then the code. The password
  alone earns a five-minute ticket, not a session, and five wrong codes void
  it. A code is good once: the same one twice is refused.
- **Attempts are counted before the code is looked at** ([ADR 0064](decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md)).
  The ticket's attempt is taken in the statement that claims it, so parallel
  requests cannot all pass the cap of five before any is counted (forty wrong
  codes sent at once on one ticket are five answers); then the attempt is
  counted against the account from that address (10 in 15 minutes) and the
  account from anywhere (50 in an hour), in `admin_two_factor_attempts`
  (migration 0313), by one atomic upsert each, so every instance and every
  parallel request counts against one number. Past a limit the attempt is
  refused (`429`, `Retry-After`) and the code is **not** looked at, a right one
  included. Every limit ends by itself when its fixed window does (failing again
  does not extend it); a refused attempt from one address does not count
  against the account, so one address cannot lock everybody out; a wrong code
  never clears a counter, and a right one clears only that address's and gives the
  account's attempt back. The same count guards the other places a code is
  asked for (turning it off, new recovery codes, an owner resetting somebody
  else's). A ticket is used up by the first right code (a second request
  holding it, however close, is turned away), and a ticket that never existed,
  ran out or was used is answered alike: the answers say nothing of whether an
  account exists or which factor it has. **The way back from a lock** is waiting
  out the window, signing in from another address meanwhile, or a reset by
  somebody with authority over the account, which clears the counters at once
  ([below](#two-factor-authentication-2fa)); nothing here locks an account for good, and the
  addresses are kept as a keyed hash, not as addresses
  (`tests/two-factor-attempts.test.ts`).
- **Recovery codes**, ten, are shown once when it is turned on, for a lost
  phone, and stay on screen until *I have saved them* is pressed, even where
  the page goes on to the dashboard once two-factor is on; each signs in once, and new ones can be made (which voids the old).
  Only their hashes are kept, and the app's secret is sealed like payment keys.
  Shown, they can be copied all at once or downloaded as a text file; the
  setup key has its own *Copy*. Setting up on a phone, where the QR code cannot
  be scanned by the phone showing it, a link opens the same setup address in
  the authenticator app. A recovery code has letters and a dash, so the
  sign-in's code field, which shows a phone's number pad for the app's six
  digits, has *Use a recovery code instead* for the keyboard, and the panel's
  field once it is on takes the keyboard. Enter there does nothing: new codes
  and turning it off are each only their own button
  (`tests/components/copy-and-codes.test.tsx`, `tests/components/sign-in-errors.test.tsx`).
- **Compulsory by default on a production marketplace** (`MYSENAM_MARKETPLACE=on`
  and `NODE_ENV=production`): the platform owner, business managers and venue
  managers must have it, front desk may choose, with nothing set. `off` (or a
  value that is not `owners`, `managers` or `all`) **cannot undo it**: it is
  refused, enforcement carries on at `managers`, the start-up log says so and the
  owners are alerted (`config:staff-2fa`); `owners` is raised to `managers`, and
  `all` stays `all`. The one way a production marketplace runs without it is
  `MYSENAM_SYNTHETIC_DATA=on` together with `MYSENAM_STAFF_2FA=off`, which says the
  install holds synthetic data and no real account (staging and the acceptance
  server): honoured, and flagged by an alert all the same. Anywhere else (a
  development machine, the tests, one venue's own install) it is as configured, and
  unset, each account chooses (`staffTwoFactor` in `src/lib/two-factor.ts`,
  [ADR 0064](decisions/0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md),
  `tests/staff-two-factor-default.test.ts`). It is read on every request, so the
  first owner enrols at first sign-in (nothing skips it), a session made before
  the rule applied is not staff until its account has enrolled, and a branch staff
  member made manager (or a desk account made manager) must enrol at the next
  thing they do; after a reset the account is back to enrolling.
- **By the highest role**: a login working at several branches is held to its
  highest role there, so a manager at any branch counts as a manager wherever it
  works ([one login for several branches](tenancy.md#one-login-for-several-branches)).
- **Compulsory** with `MYSENAM_STAFF_2FA` (`owners`, `managers` or `all`): an
  account without it can sign in only to set it up, and cannot turn it off. What the
  dashboard is told about such an account (`/api/admin/auth/me`) is that and nothing else:
  no venues.
  It is staff nowhere else until it has: not in the admin routes
  (`requireAdmin`), and not where a public route or page recognises staff
  (`getActingStaff`, `getActingStaffByToken` in `src/lib/admin-auth.ts`): the
  counter booking or enrolling through `/api/bookings` and
  `/api/classes/enrol`, staff-only rooms and the manager's override in
  `/api/availability`, a preview of a venue not yet open, a platform invoice's
  page, the day's cash-up sheet. Asking one of those for what only staff do (an override, paid at the
  counter) answers `403` `TWO_FACTOR_REQUIRED`; anything else is answered as
  for anybody signed out (`tests/staff-two-factor-gate.test.ts`).
- Turning it on or off goes in the staff activity log.
- **Lost both phone and recovery codes:** somebody with authority over the
  account resets it from *Venues & staff* (a platform owner; a business
  manager for their own business's staff; only another owner for an owner).
  They must have two-factor on themselves and enter their own current code,
  and they write down how they knew it was really that person. The reset
  clears the account's two-factor, signs it out everywhere, voids any sign-in
  half done, is recorded (`two_factor_resets`, and the staff activity log), and
  is emailed to the account and to every platform owner, each in their own
  language ([regions](../product/regions-and-tax.md#a-language-of-their-own-for-staff-and-coaches)), so a reset somebody
  was talked into is seen at once. Nobody resets their own. The last owner,
  with nobody above them, is reset on the server:
  `npm run reset-two-factor -- <email> --reason "…"`, which is recorded and
  emailed the same way (`src/lib/two-factor-reset.ts`,
  `tests/two-factor-reset.test.ts`).

## Session cookies

Both session cookies (`ms_session`, `ms_admin`) are `HttpOnly`, `SameSite=Lax`,
site-wide, and `Secure` — but only when the request is actually on HTTPS.
Marking `Secure` on a plain-HTTP deployment would stop the browser sending the
cookie at all, so the flag follows the connection rather than a build-time
guess: the request's own protocol, or `x-forwarded-proto` behind a proxy.
`SECURE_COOKIES=1` forces it on for a proxy that sets no such header.

Every place that issues a session cookie (signing in, Google, a password
reset) goes through one `sessionCookieOptions()` helper, so another cannot
quietly ship without the flags.

Sessions last 30 days for customers and 7 for staff (`SESSION_DAYS` in
`src/lib/auth.ts` and `src/lib/admin-auth.ts`), to the second. They are rows
in `sessions` and `admin_sessions` that hold the SHA-256 of the token, not the
token (`sessionKey`), so a backup or a read of the table hands out no live
sign-in; migration `0086_session_tokens.sql` converted sessions already issued.

**Requests from another site.** Session cookies are `SameSite=Lax`, which
keeps them off cross-site `POST`s in current browsers. Behind that, a request
to `/api/` that changes something and carries a sign-in cookie is refused
with `403` when its `Origin` is another site or its `Sec-Fetch-Site` says
`cross-site` ([security](security.md#requests-from-another-site)). There is
no CSRF token.

## Signing up

A customer account with a password is made by a link emailed to its address,
so the sign-up form never says whether an address already has an account
(the owner's decision of 28 October 2026; `src/lib/registration.ts`). Google
sign-in and signing in with a password are unchanged, and nobody has to use
one rather than the other.

- **The form** (*Register* at `/login`) asks for the email address only and
  always answers the same: *check your email*, `202 {ok: true}`, no cookie,
  whether the address is new, has an account, has a link already out, or has
  had its fill of emails. Nothing else is taken before the address is proved:
  a name, number or password kept for an address nobody has proved would be
  data about somebody who may not have asked, and a password set before then
  is what Google sign-in has to clear (below). The reply waits only on writing
  the request down (`registration_requests`); finding out whether an account
  holds the address, and what to send, happen afterwards, in the background
  and on the scheduler's next tick, as a [forgotten password's](#forgotten-passwords)
  request does, so the time taken does not tell either. A request not worked
  through within a link's life is dropped.
- **The email**, through the outbox in the language the page was in, held
  like a password reset's (no venue's, its text not kept once sent, never
  readdressed, not sent once its link would have run out), as **security
  mail** (kind `auth_email`: [forgotten passwords](#forgotten-passwords),
  [ADR 0073](decisions/0073-security-mail-is-its-own-class-and-a-production-marketplace-needs-email-that-can-deliver.md)):
  - an address no account holds gets a link to `/register` to finish;
  - an address with an account gets a notice saying it already has one, that
    nothing was made or changed, with a link to sign in and one to ask for a
    password reset (to set a first password, for an account made with Google),
    and, where the account uses Google and the install offers it, to continue
    with Google. It carries no token: nothing in it creates an account, sets a
    password or joins a sign-in method.
- **The link** is 24 random bytes, kept only as a keyed hash
  (`registration_links`), never logged. It works **once**, for **60
  minutes**: twice a reset's, since mail can be slow and nothing exists yet to
  take over. Only the **newest** for an address works: asking again replaces
  it, and the database allows one open link per address. The page shows the
  address and asks for the name, phone number and password (at least 8
  characters), as signing up always has, the name and number starting as this
  device last booked with as a guest where it remembers them (`src/lib/guest-memory.ts`,
  as the booking form does; the venue's counter keeps none;
  `tests/components/register-prefill.test.tsx`), and once the account is made goes
  where the sign-up started: the page the form was opened from (its `next`)
  goes with the request (`registration_requests.next_path`, migration 0616)
  and is carried in the emailed link (`/register?token=…&next=…`), so another
  browser or device lands there too (B295); with none, the browser that asked
  goes where it remembered, else the homepage. The path is checked as sign-in's
  `next` is, on the way in and again on the page
  ([security](security.md#where-sign-in-sends-you-next)): only a page on this
  site, never an absolute address. An address that has an account is sent a
  sign-in link that goes there too. The page sends no
  `Referer`, and the token goes in request bodies, not addresses.
- **One account per address.** Using the link and making the account are one
  transaction; the unique address on `users` is the backstop. The same link
  used twice at once, a replaced link, or a link for an address that has an
  account by now (another link, Google, staff) makes nothing, and every link
  that cannot be used gets one answer, `REGISTRATION_INVALID`, which says to
  sign in or ask for a new link. Whoever holds a link was sent it at the
  address, so that says nothing they could not find out. The page says the
  same, with *Sign in* and *Ask for a new link* to follow, for a link that
  cannot be used and for `/register` opened with no link at all
  (`tests/components/sign-up.test.tsx`).
- **Limits.** Asking counts against the registration limit per client
  address ([rate limiting](security.md#rate-limiting)); an address is sent at
  most 3 emails an hour and 5 a day, links and notices together
  (`registration_links`, kept a day for the count), past which requests are
  answered the same and nothing is sent. A request made within 60 seconds of
  the last, or while the last email has not gone yet (the provider is down),
  makes no second link and no second email: the one waiting is sent when it
  can be. Behind these stands the security-mail allowance of the outbox (10 a
  day to an address, apart from the ordinary mail limit). Checking and using a
  link count against the sign-in limit, as a reset does. The form's hidden
  field, filled in only by scripts, gets the same answer, and nothing is sent.
  **Many people behind one venue network count together** against the per-address
  registration limit (5 an hour; raise it with `MYSENAM_SIGNUPS_PER_ADDRESS_PER_HOUR`
  where a venue's own Wi-Fi is the front door).
- **When email cannot deliver.** On a production marketplace whose email is not
  set up, is invalid or contradictory, has no sender, or only logs, the form
  does not answer *check your email*: it answers `503` `EMAIL_UNAVAILABLE`
  (*Sign-up and password reset are not available right now. Please contact the
  venue you booked with, or try again later.*), the same for every address,
  and writes nothing down ([email configuration](../integrations/messaging.md#email-configuration-and-its-checks)).
  The page's *check your email* says an email is on its way, not that it was sent.

An account records when its address was proved (`email_confirmed_at`,
migration 0224): made by this link, made by Google with an address Google has
verified, or given its password by a reset link emailed to it. Google sign-in
keeps the password of such an account when it joins it (below); accounts made
before migration 0224, and never reset since, have no such record. Tests and
the demo make accounts directly with
`registerUser` (`src/lib/auth.ts`), which no route exposes.

## Signing in with Google

With `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set, the sign-in page
offers *Continue with Google* above the email and password form, which stays.

- **The flow** is OpenID Connect's authorisation code with PKCE, a `state`
  tying the answer to the browser that asked (kept for ten minutes in an
  HTTP-only cookie) and a `nonce` tying the ID token to the request. The token
  comes straight from Google's token endpoint over TLS; its issuer, audience,
  expiry and nonce are checked. Nothing of Google's but the person's id, email
  and name is kept, and no Google token at all.
- **Which account.** Google's id for the person, which never changes, finds
  it. The first time, an existing account with the same email is joined to it
  only if Google says it has verified that email — otherwise anybody could
  create a Google account with somebody else's address and walk into theirs.
  An address Google has not verified is refused whether or not an account has
  it, in the same words, so the answer says nothing about accounts. Joining
  clears the account's password and signs it out everywhere, since whoever
  set it may have registered the address before its owner, unless the
  address was proved first (above), when the password is the owner's and
  stays. Failing both, a new account is made, with no password and no phone
  number; a [sign-up link](#signing-up) still out for that address can no
  longer be used, and an account made for the address at the same moment by
  another route is joined instead (`tests/sign-in.test.ts`,
  `tests/registration.test.ts`).
- **Only at the main address.** Google sends people back to the one redirect
  registered with it, so the button is not shown on a venue's own storefront
  domain, where the session would land on another site.
- **Staff** still sign in with email and password, so a venue's dashboard is
  never tied to somebody's personal Google account.

Set it up in Google Cloud: *APIs & Services → Credentials → Create OAuth
client ID → Web application*, with the redirect URI above, and the consent
screen published. Apple's *Sign in with Apple* fits the same shape
(`user_identities` already allows `apple`) once there is an Apple developer
account to configure it with.

## Checking a customer's phone number

A venue rings the number on a booking, confirmations go to it, limits and
blocks are kept by it, and league box-mates are given it — so an account
proves it holds its number, once. *Verify your phone number* offers two ways:

- **Verify via WhatsApp** (recommended). The customer taps the button;
  WhatsApp opens with *Verify my number: V-K7P2QX* ready to send to the
  platform's number; they press send. The message arriving, through the
  webhook, from the number being proved is the proof — stronger than a typed
  code, since it can only come from that phone. Nothing is sent to the
  customer, so it costs nothing and cannot be used to make the site message
  strangers. The page carries on by itself once the message arrives (it checks
  every few seconds); the token lasts 15 minutes. Needs
  `WHATSAPP_CHAT_NUMBER` and `WHATSAPP_APP_SECRET` with the webhook subscribed
  (see *Customers who ask on WhatsApp*).
- **Verify via SMS.** A six-digit code by text, through Twilio or any
  HTTP-GET gateway (`SMS_*`). Every text starts `RM0` and names the site. A
  local Malaysian aggregator is usually several times cheaper per message than
  Twilio for Malaysian numbers. Where no SMS gateway is set up but WhatsApp
  sending is, this option sends the code on WhatsApp instead (an
  authentication template, below).
- **A ceiling on codes.** Codes cost money, so the whole site sends at most
  `MYSENAM_PHONE_CODES_PER_DAY` (300) in a day; past that, customers are asked
  to verify via WhatsApp, and the platform owner is emailed once that day.

- **When.** Not at sign-in: before the first thing that needs it — booking,
  enrolling in a class, opening or joining a game, entering a tournament,
  joining a league — the account is sent to *Your phone number*, and then
  straight back to the same court, day and hour. An account made with Google
  adds its number there.
- **The code** lasts 10 minutes and allows 5 tries, each counted in the
  statement that checks the count, before the code is looked at, so tries made
  at once cannot all pass it; an account may ask for 3
  an hour (6 WhatsApp verifications) and a number be sent 5 a day, so nobody
  can use it to flood a phone. Only a keyed hash of the code is stored, and
  codes are deleted after a day by the retention run
  ([privacy](privacy.md#retention)), or sooner when a new one is asked for.
- **Checked stays checked** until the number on the account changes. If
  another account proves the same number, the first loses its check: only one
  of them can be holding that phone now.
- **Staff see** a ✓ beside a booking's number when it was booked from an
  account that proved that number.
- **Sign-offs rely on it.** An activity sign-off recorded against a number
  counts online only for an account that has proved that number (or that
  staff linked it to): a typed number is not enough
  ([activities](../features/activities.md#sign-offs)).
- **Guests** booking one court without an account are not asked, any more
  than at a counter; weekly series already need an account.
- **On** whenever either way is set up (`MYSENAM_PHONE_CHECK=off` turns it
  off). With neither, there is nothing to check with, and numbers are taken
  as given, as before.
- **The template**, only for codes on WhatsApp. In WhatsApp Manager create a template named
  `mysenam_login_code` (or set `WHATSAPP_CODE_TEMPLATE`), category
  *Authentication*, with the *Copy code* button, in English and Malay. Meta
  writes the wording of authentication templates itself; the code goes in as
  its one parameter.

## Changing the account's name

The account page's *Your details* shows the name the account goes by with *Change*
(`PATCH /api/my/name`, `src/lib/account-name.ts`). Only the signed-in account's own name
changes, taken from the session: two to a hundred characters once trimmed, as every name a
customer gives, and no control characters, line breaks or direction overrides
(`NAME_CHARACTERS`), ten changes an hour. What a booking, receipt or entry took when it was
made keeps the name given then. Changing the email is not offered: it would move which
guest bookings the account sees, and is [proposed](../roadmap/roadmap.md) until designed.
Tested in `tests/account-name.test.ts` and `tests/components/customer-forms.test.tsx`.

## Forgotten passwords

*Forgot your password?* sits under both sign-in forms — the customer one at
`/login` and the staff one at `/admin` — so a forgotten password is not a
message to whoever runs the site (`src/lib/password-reset.ts`).

- It emails a link to `/reset-password`. The link works **once**, for **30
  minutes**; using it voids any other link still out for that account.
- Only a keyed hash of the token is stored (`password_resets.token_hash`), so a
  copy of the database cannot be used to take an account over. The reset page
  sends no `Referer`, so the token in its address is not passed on.
- Setting a new password **signs the account out everywhere**, then signs in
  the browser that used the link. Whoever had the old password no longer has
  a session.
- The form never says whether an address has an account: the reply is the
  same either way, and so is the work it waits on. The request is written
  down (`password_reset_requests`) and the reply sent; finding the account,
  making the link and queuing its email happen afterwards, in the background
  and on the scheduler's next tick, so the time taken does not tell either.
  A request not worked through within the link's 30 minutes is dropped, and
  the address is kept only until it is worked through. An account gets at
  most three links an hour (a link lives 30 minutes, so that is also the most
  that can be open at once), and the endpoints share the sign-in rate limit;
  asking is also limited per client address whichever accounts it names (30
  an hour; many people behind one network count together, and the limit can be
  raised with `MYSENAM_RESETS_PER_ADDRESS_PER_HOUR`), so one place cannot send a
  link to every account it can name or fill the queue ahead of everybody
  else's ([rate limiting](security.md#rate-limiting)).
- **One email for one wish.** A request made within 60 seconds of the last
  link for the account, or while the last link's email has not gone yet (the
  provider is down), makes no second link and no second email, and is answered
  the same: what is waiting is sent when it can be. The link, its email and the
  checks are one transaction under a lock on the account, so requests that
  arrive together make one.
- **Security mail, not ordinary mail** (`auth_email`, [ADR 0073](decisions/0073-security-mail-is-its-own-class-and-a-production-marketplace-needs-email-that-can-deliver.md)).
  The email is not held to the outbox's limit of 8 a day for ordinary mail and
  does not count towards it; it has an allowance of its own, 10 a day to an
  address (`MYSENAM_AUTH_MAIL_PER_RECIPIENT_PER_DAY`). Past it the email is
  written off, marked not sent with the reason, its link is void, and the
  platform's owners are told ([what the operator does](../integrations/messaging.md#security-mail)).
  The person is told what everybody is told.
- A link for an account that has been erased or removed since it was sent is
  refused like any other that cannot be used (`RESET_INVALID`): nobody is
  signed in. Changing the password signed in voids the links still out, as
  using one does (`tests/auth-review.test.ts`).
- Customers get the email in the language they asked in. Staff get it in
  their own language (`admins.locale`, else the install's first staff
  language, [regions](../product/regions-and-tax.md#a-language-of-their-own-for-staff-and-coaches)),
  whatever the browser that asked was reading; its link opens the reset page
  in the same language (`?lang=`). The language is looked up only with the
  account, after the reply, so it says nothing about whether one exists.

Signed in, a password is changed from the account page (*Change password*,
under *Sign out*) or the admin dashboard (under *Sign out*). The current
password is needed, and every other session ends; this one stays. An account
made with Google has no password, so it can set one without giving one —
then it can sign in with email too.

The links go out by email (Amazon SES or SMTP, with `MAIL_FROM`: [email transports](../integrations/messaging.md#email-transports)). An install with no email set up cannot
send them; with `MYSENAM_SEND=log` they are written to the server log instead,
which is how to test it locally.

What the person sees when no email arrives is always *a link is on its way*:
the answer must not depend on the address, and it promises nothing the provider
has not accepted. The email is queued and tried again soon, after 1, 2, 5 and
then every 10 minutes, while its link could still be used (it is "sent" only once
the provider accepted it); one the mail server could not take before the link
ran out is dropped unsent (*not sent: it ran out*), the platform's owners get
the `auth-mail-expired` alert, and the person asks again. The person is not
told. Whether mail reaches an inbox at all also depends on the domain's SPF,
DKIM and DMARC records and the mail provider's sender verification, which are
set up outside the code and are not checked by it
([SES checklist](../operations/email-ses-checklist.md)); the app itself checks
only that email is set up and valid, and on a production marketplace refuses
the request when it is not.

## Staff invitations

New staff choose their own password; nobody who adds them ever knows it
(audit R8 X1-14; `src/lib/staff-accounts.ts`). Who may add, change and
remove whom is in [tenancy](tenancy.md#who-manages-staff-accounts).

- Adding a member of staff under *Venues & staff* (name, address, where they
  work and their role, and their language where known; a business with one
  branch starts the form on that branch's front desk, one with several on the
  business, for its manager to choose) emails them an
  **invitation** in their own staff language. Its link opens
  `/reset-password?kind=invite`, works **once**, for **seven days**
  (`INVITE_DAYS`), and only a keyed hash of it is stored
  (`staff_invitations.token_hash`, migration 0250), as a reset link's is.
- **No account exists until the link is used.** Choosing a password there
  makes the account and signs that browser in (`POST /api/admin/auth/invitation`,
  counted against the sign-in rate limit), so an invitation not yet accepted
  can never sign in.
- An invitation not yet accepted is listed under *Staff accounts* with who
  sent it and when, and can be **sent again** (a new link and a new seven
  days; the old link stops working; the name and address can be corrected on
  the way) or **withdrawn** (its link stops working at once). Removing a
  member of staff withdraws the invitations they sent that are still out.
- **No account enumeration.** Inviting an address answers the same whether or
  not it has a staff account somewhere the inviter cannot see; only the
  invitee, who holds the address, is told when they open the link that it
  already has one (`R9A_ADDRESS_TAKEN`), and nothing changes. An address the
  inviter can already see (an account or invitation of their own) is said at
  once.
- **Correcting an address re-invites.** A manager who changes a member of
  staff's address sends an invitation to the new one and an email to the old
  one saying so. The account moves to the new address only when that
  invitation is accepted, with a password chosen there, and every session it
  had ends; until then it signs in as before.
- **Where the install cannot send email** (neither Amazon SES nor SMTP set up, with `MAIL_FROM`),
  there is nothing to send an invitation with: the manager gives a password
  (8+ characters) and the account is made at once, which they can change once
  signed in, and an address is corrected at once. Where email is set up, a
  typed password is refused. With `MYSENAM_SEND=log` (development, staging
  and the acceptance scenarios) both work: a blank password invites, the
  email written to the server log.
- **The link is never shown to staff.** The email is filed under the venue it is for, and the venue's messages screen is open to the
  front desk, so a link into somebody's account (kind `account_email` or `auth_email`: an invitation, a reset, an address to confirm) is not shown
  there or in the platform owner's list, whatever state the message is in, nor any other link with a `token=` in a staff view
  (`forStaff` in `src/lib/outbox.ts`); a front-desk account cannot read an invitation to become a manager and accept it first. Sending
  an invitation again gives up an earlier one that had not gone, link and all.
- Every step is in the staff activity log: `staff.invited`,
  `staff.invitation_resent`, `staff.invitation_withdrawn`, `staff.joined`,
  `staff.added` (a typed password), `staff.corrected`, `staff.address_invited`,
  `staff.address_changed`, `staff.role`, `staff.removed`.

## Staff signed in from an AI assistant

A member of staff can sign an AI assistant's connector (claude.ai, ChatGPT,
another OAuth-capable MCP client) in as themselves, through an OAuth 2.1
authorization server inside the app; the whole of it is in
[the MCP server](../integrations/mcp.md#signing-in-from-an-ai-assistant) and
[ADR 0030](decisions/0030-oauth-sign-in-for-ai-assistants.md). What it shares
with the sign-in here:

- The consent page (`/oauth/authorize`) uses the staff session: somebody not
  signed in, or held back by two-factor authentication still to set up, is sent to
  the staff sign-in (`/admin?next=…`) and comes back; the code is asked for
  there as at any sign-in.
- Its tokens are kept as SHA-256 only, as sessions are; an access token lasts
  an hour and a refresh token is replaced on each use.
- It is no session: no cookie is set or read on the MCP server, and each call
  reads the person's staff record afresh, so removing them, taking the venue
  away or lowering their role ends the connection at once. A password reset
  or change, a two-factor reset, or the account moving to a new address ends
  every connection of theirs, as it ends their other sessions. One
  connection alone is revoked under *AI assistants connected*.
