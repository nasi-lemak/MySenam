# ADR 0112: A group plan's voting modes, its calendar identity, its payment link's consent and its retention

- **Status:** current, decided 2026-12-15 (the owner's brief of 15 December
  2026, sections 7 and 8, and decisions D8 and D9). How organisers and friends
  meet it is [group planning](../../features/group-planning.md).
- **Context:** a [group plan](../../features/group-planning.md) is one link a
  WhatsApp group shares from the first vote to the day played. Its ballots
  were one per browser, so anybody could vote again from another browser
  (B182); its calendar file had one identity per plan, chosen without a record
  of why; the payment link was turned on with a sentence of explanation
  beside the button; and a plan lasted a week or until the day after its last
  date, whichever was later, with no rule for the notice emails its followers
  had been sent.
- **Decision:**
  - **Two voting modes, chosen by the organiser** (`group_plans.voting`,
    migration 0495). *Casual*, the default, is the browser ballot as it was:
    no account, a key derived from a random HTTP-only cookie and the plan, the
    plan's 50 ballots and the address's vote limit; the plan says plainly
    that it cannot guarantee one vote per person. *Verified* counts one ballot
    per signed-in account whose email is confirmed (the existing
    `email_confirmed_at`, proved by the sign-up link, Google or a reset link:
    no new verification), whatever browser or device it votes from: the
    ballot carries the account (`group_plan_votes.user_id`, deleted with the
    account, in the account's export) and nothing else about the person.
    Signed out is asked to sign in, unconfirmed to confirm; the 50 ballots,
    the address's limit and a limit per account apply. Nobody is shown who
    voted for what, and a vote never reserves or buys anything: the organiser
    still picks the date.
  - **The mode is changed only while the round has no ballot** (and the poll
    is open). The simplest honest rule: no ballot is ever counted under a mode
    it was not cast in, none is dropped and none counted twice, with nothing
    to label. A fresh poll after a cancellation deletes the round's ballots,
    so the mode can be chosen again then. The alternative, keeping casual
    ballots beside verified ones and labelling them, was rejected: two kinds
    of total on one date are harder for a casual group to read than a choice
    made before sharing the link.
  - **One calendar identity per plan, not per booking.** The `.ics` file's UID
    is a hash of the plan; its `SEQUENCE` is the plan's recovery revision,
    which rises on every restart. What a friend keeps in their calendar is
    the group's game: when the booking falls through and a replacement is
    shown, importing the new file replaces the old entry in calendars that
    honour UIDs, instead of leaving a cancelled session beside the new one. A
    UID per booking would do exactly that. Google Calendar's link carries no
    identity, so the page asks a friend there to delete the old entry. The
    booking, its payments and its refund are never identified by the plan:
    the payment link is consented per split and per round (below), so an
    original booking's split is never what a replacement's plan links to.
  - **The payment link is turned on explicitly, with disclosure at that
    moment** (D8). Nothing goes on the plan until the organiser confirms a
    dialog saying who can open it (anyone with the plan's link, including
    anyone it is forwarded to) and exactly what they see (the organiser's
    first name; the venue, court, date and time; one share's amount; how many
    shares are paid), what they never see (phone, email, booking code, who
    paid), and that taking it off later does not withdraw a payment page
    already opened. The consent is kept per split and per round, as before.
  - **A plan lasts until the end of the day after its last date, and no
    longer** (D9): `planExpiry` in `src/lib/group-plans.ts`, in the install's
    time zone; a fresh poll extends it to its new dates. The week's minimum is
    gone. At expiry the link stops opening and nothing more is sent; the
    scheduler's retention step (`pruneGroupPlans`, each pass) deletes the plan
    with its ballots, poll history, payment-link consent, followers and link
    to the booking, and first the change notices emailed to its followers,
    found by their exact keys, rather than leaving them for the outbox's 90
    days. The booking itself is kept by the booking's own rules.
  - **One next action per stage.** The page reads the plan's stage from what
    it already has (`src/lib/group-plan-stage.ts`) and gives the organiser one
    primary action and a friend one thing to do or wait for; a friend never
    sees the organiser's unfinished work (a suggested court, the court search,
    payment set-up).
- **Consequences:** an organiser who needs one vote per person can have it
  without the casual group losing its no-account vote. A casual poll remains
  a show of hands (B182, narrowed). Calendars that ignore UIDs keep the old
  entry until deleted by hand. Verified voting reveals nothing more to the
  organiser or the group, but the server now knows which account voted for
  which date on such a plan, for as long as the plan lasts.
