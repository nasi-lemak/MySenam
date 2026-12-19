# ADR 0109: Getting back into a booking, and a guardian's access to a child's counter booking, without a number deciding

- **Status:** current, decided 2026-12-15 (the owner's decisions D14 and D19 of the
  [refinement round](../../audits/refinement-2026-12-15.md#owner-decisions)). Built in migration 0475. What people
  see is [getting a booking's link again](../../features/booking.md#getting-a-bookings-link-again) and
  [who may do what with a booking](../../features/booking.md#who-may-do-what-with-a-booking). Keeps S38
  ([known limitations](../../roadmap/known-limitations.md)); fixes B190. Builds on
  [ADR 0023](0023-participants-apart-from-accounts.md) (participants and guardians) and
  [ADR 0049](0049-guardians-in-conflict-and-a-reported-adult-is-not-told.md) (guardians are not assumed to have equal authority).
- **Context:** since S38 a booking's code and phone only find it ("Booking found — verify access"); seeing it whole,
  every change to it, cancelling, its door code and its payment need its signed link (`/my-booking?code=…&t=…`) or the
  signed-in account it is on (`ACCOUNT_BOOKING`: made with it, or under an address it has proved). The owner kept that
  (D14) and asked for better recovery: a guest who lost the link could have a 30-minute link emailed to the address on
  the booking, and one with no email could only ask the venue, which had no way to give it. And (D19, B190) a child
  booked at the counter on a guardian's number with no email was on nobody's account: the guardian saw the session under
  *Your family's sessions* (no code, no door code) and had to ask the venue. The owner's direction: never infer
  ownership from a shared number; use the explicit guardian relationship and a trustworthy association between the
  booking and the child; no SMS made mandatory, nothing paid.
- **Decision, 1: the link again.**
  - **By email, to the booking's own address only** (`POST /api/bookings/recover`, `sendLinkAgain` in
    `src/lib/booking-recovery.ts`): the booking's ordinary signed link (to 30 days after its day, 14 days from now at
    least), not a 30-minute one (*chosen here*: the guest needs it at the door, days later, and it goes only where the
    confirmation carrying the same link went). Never to an address in the request. The answer is the same `{ok: true}`
    whether or not the code and phone match a booking, it has an email, or its allowance is spent. Per booking: one in 15
    minutes and three a day (counted from the outbox, so past restarts), past which nothing is sent and nothing said; per
    address: the lookup's 20 in 10 minutes and six an hour of its own. Security mail (`account_email`): staff never see
    its body and its link is forgotten once it went.
  - **At the counter** (`POST /api/admin/bookings/link`, `reissueAtDesk`): a member of staff of the booking's venue
    (front desk or manager), having checked the person in front of them, shows the link as a QR code on the staff screen
    for the customer to scan (and the link, to read out), or emails it to the address on the booking. They say in a few
    words how they checked (an identity number is refused: none is collected); the staff activity log keeps who, which
    booking, how and that reason (`booking.link_reissued`). How staff check is the venue's practice: the app records
    what they say and verifies nothing (S51).
  - **By the account's checked number** (`POST /api/bookings/claim`, `claimByCheckedPhone`): the app already has a
    trustworthy proof that an account holds a number (`users.phone_verified_at` and `verified_phone`, by a code sent to it
    or a WhatsApp message from it; one account holds a checked number at a time; the counter's first-time code relies on
    the same). A signed-in account whose number is checked, unchanged since, and is the booking's may put a booking made
    without an account on itself by its code (`bookings.claimed_by_user_id`, `claimed_at`), with the rest of its weekly
    series on the same number. Never a booking naming a participant (a child's name is their guardians' only), one made
    with an account, or one under another account's proved address; one answer (`404 BOOKING_CLAIM_REFUSED`) for each
    of those and for a code that does not exist. An account with no checked number is told to check it
    (`409 BOOKING_CLAIM_UNCHECKED`). In an install that cannot check numbers nobody can claim: no SMS is required by
    this, and nothing is sent. Explicit only: nothing is ever claimed because numbers match.
  - **By the booking's own link** (added 19 December 2026, S71, `claimByLink`): a signed-in account holding the
    booking's signed link (the device a guest booked on keeps it) may put it on itself by that link, with no checked
    number, since the link already lets its holder see and change the booking whole (S38). The same exclusions and the
    same one answer, the link taken from the request's body only.
- **Decision, 2: a guardian's access through the relationship.**
  - **The association is the relationship the venue booked the child through.** The venue may book a child (its
    counter, its own system's key) only where the child has a live guardian on the booking's number
    (`selectionAtVenue`), and staff choose the child from those the venue knows on that number. That relationship is now
    kept on the child's place (`booking_participants.via_guardian_id`, written by `placeParticipants` where exactly one
    live relationship of the child is on the number; two, or none, keep none). A booking made with an account keeps none:
    it is that account's, as ever.
  - **While it is live, the booking is on that guardian's account** (`HELD_THROUGH_RELATIONSHIP` in `src/lib/store.ts`,
    part of `ACCOUNT_BOOKING`): listed with the account's bookings, opened on My Booking by its code, and managed as if
    the guardian had booked it online, by every route that already asks `mayManageBooking`. Only where the booking has no
    account of its own and **every** child on it was booked through this account's own live relationship: another
    family's child on it, or a sibling booked through another guardian's number, and it is not. Revoked, paused for a
    manager's review or archived, and it is gone at the next read; back when a pause is lifted.
  - **Nobody else gets it through the child.** The child's other guardians see the session under *Your family's
    sessions*, as before, and none of the booking (*chosen here*, after ADR 0049: guardians are not assumed equal, and the
    one at the counter booked and paid); an adult on the same number with no relationship gets nothing; the code and
    phone still only find it. A participant with a login of their own is not given it by this.
  - **Money stays where it was paid.** A guardian's cancellation refunds as any cancellation does: online back to the
    payment it came from, a counter payment owed back at the counter (ADR 0074), never to whoever cancels.
  - **Nothing before is moved.** Migration 0475 adds the two columns and fills in neither: a child's place booked before
    keeps no relationship, and no booking is put on an account because a number on it matches one. Their guardians use
    the counter's link (B203).
- **Saying so where a booking is made.** The confirmation screen, its email and its text message say to keep the
  booking's link and that the code and phone only find it (`done.body`, `msg.confirmedLink`, `msg.seriesLink`); the
  lookup says the same (`mine.intro`). The WhatsApp templates keep the wording Meta approved until resubmitted; their
  link opens the booking all the same. Every part of My Booking opened by its link sends the link from its first
  request: the page holds it before any part asks for its state (`MyBookingClient`, a layout effect), so the extras and
  the rest are not refused for want of it.
- **The permissions table** (who may do what, enforced by the routes, never by hiding buttons) is in
  [who may do what with a booking](../../features/booking.md#who-may-do-what-with-a-booking).
- **Consequences:** recovery needs no SMS or WhatsApp and adds no service; the counter can always give the link back, on
  the record. A guardian at the counter with no email reaches their child's booking from their own account. The risks
  kept are named: the counter's check is the venue's (S51); a household sharing a checked number shares the guest
  bookings made on it, as it already shares their messages (S52); a place booked before 0475, or on a number two of the
  child's guardians share, is reached through the counter (B203).
- **Verified by:** `tests/booking-recovery.test.ts` (enumeration, allowances per booking and per address, the link's
  lifetime, the counter's refusals and log, claims and their refusals, the guardian's rights per action, the other
  guardian, the same number, revoked, paused and archived relationships, mixed and ambiguous bookings),
  `tests/booking-access-migration.test.ts` (0475 on bookings made before it), `tests/booking-phone.test.ts`,
  `tests/components/q8a-customer-flows.test.tsx` (the extras asked with the link), `tests/message-previews.test.ts`; the
  acceptance scenario *Participants A* opens Bilal's counter booking from the guardian's account (written, not run in
  this change). Email delivery is the [email integration](../../integrations/messaging.md), not yet verified against the
  live provider.
