# ADR 0103: A booking attempt's bookings are linked to it as they are made, and a retry reads what became of it from them

- **Status:** current, decided 11 December 2026 by the owner (B124,
  [known limitations](../../roadmap/known-limitations.md#fixed-since-the-audit)). Builds on the booking attempt
  (migrations 0391 and 0393). Amended the same day by two further decisions of the owner
  ([below](#amendment-11-december-2026-finishing-a-stopped-request-and-seven-days-to-replay)): a stopped request is
  finished by the app where that is safe (B150), and completed attempts are kept seven days, stopped ones until
  reconciled (B124). What the customer and the owners see is in
  [a booking sent twice](../../features/booking.md#a-booking-sent-twice).

## Context

A booking sent twice books once: the form sends a key with every try of one choice, and `POST /api/bookings` answers a
key it has seen with the bookings it made. Until now the attempt knew what it made only from a count, bumped in each
booking's transaction, and a list of ids written with the answer after everything else. A request that booked and then
died, or could not store its answer, left the key answering *busy* for two days, saying nothing true about what stood;
and once the record was deleted the same key could book again. A request that threw after booking even gave its key
back. Nothing told anybody that money or a booking might be half done.

## Decision

1. **Each booking is linked to its attempt in the transaction that makes it** (`booking_attempt_bookings`, migration
   0394), under the existing fence: the attempt's row is updated first (the claim must still be the request's), so the
   booking, the count and the link commit together or not at all, and a retry taking the key over waits for that
   transaction and then sees it. The count stays as the fence's row-level check (a takeover is conditional on it); the
   links are the record of which bookings. Undoing or deleting a booking takes its link.
2. **The request writes what it means to book before booking** (one date per booking) and **that it finished** once every
   step after booking is done (coach, extras, discounts, account, payment, hold), before messaging and the answer.
3. **A retry classifies the attempt** from the row and its links: *completed* (answered, or finished: answered again,
   rebuilt from the links when the answer was lost), *processing* (heard from within 20 seconds, or two minutes once it
   has booked), *failed* (nothing stands: taken over, as before), *partial* (stopped with fewer bookings than planned) and
   *unresolved* (stopped with all made, the steps after not known done). Partial and unresolved are never answered as
   done and never continued: the customer is told which bookings stand, and a new booking is a new choice. Nothing is
   booked, charged or spent again; completing a stopped request automatically was rejected, because the steps after
   booking (a pass, credit, an account, a coach) each move money or commitments a person should see first.
   *(Amended 11 December 2026: a stopped request is now finished by the app where each step is safe to finish, and only
   what is not is left to a person; below.)*
4. **The owners are alerted** (`booking-attempts-stopped`) for every partial or unresolved attempt, by the scheduler each
   minute and at once by a retry, so a stopped request is found whether or not the customer comes back.
5. **A fingerprint of the material choices** is kept with the claim. The same key with other choices is refused
   (`ATTEMPT_KEY_REUSED`) rather than answered with the first's bookings (which would confirm something other than what
   was asked) or booked (which could double a booking whose answer was lost). The booker's name and email, consent, the
   waiver tick, the total shown and how the number is written are not material: correcting them after a lost answer
   must still find the booking. A key whose request failed with nothing standing may be taken over with other choices.
6. **Retention:** answered, finished and empty attempts two days, as before; a stopped one, once flagged, until the day
   after the last date it was for, after which the same choices could not be booked again anyway. Never deleted merely
   because it is old. *(Amended 11 December 2026: answered and finished ones seven days, a stopped one until it is
   reconciled; below.)*

## Consequences

- A lost answer, a killed process, an answer that cannot be stored, several servers at once, a weekly booking or several
  courts stopped part-way, and payment or a pass already taken each have a defined, tested answer
  (`tests/booking-attempt-recovery.test.ts`, `tests/booking-attempts.test.ts`), on PGlite and Postgres.
- A series or a group is still made in one transaction, so a stop while booking leaves all or none; *partial* arises
  where weeks were skipped as taken (or dropped for want of a coach) and the request then stopped.
- Settling a stopped request is a person's job, from the alert
  ([incident response](../../operations/incident-response.md#a-booking-request-stopped-part-way)), where the app could
  not safely finish it (as amended below).
- One more statement per booking (the link) and three per request (the plan, the mark that the terms are settled, the
  finish mark).

## Amendment, 11 December 2026: finishing a stopped request, and seven days to replay

Decided by the owner on 11 December 2026. B150: *implement practical automatic recovery of interrupted bookings
wherever the existing transaction, ledger and scheduler infrastructure makes this safe; prevent duplicate charges,
bookings, pass deductions and credit deductions; complete or reverse deterministic operations where appropriate;
escalate ambiguous cases through the existing alert; no large workflow engine.* B124: *keep completed booking attempts
replayable for seven days with duplicate-operation protection; retain unresolved attempts until reconciled; tell the
platform owners and the affected venue's authorised managers.*

1. **The request records what it will do after booking** with its plan (`after_booking`, migration 0397: how it is
   paid, passes by id, the booker's waiver, the language, and the steps that are a person's), and marks when the
   bookings' terms are settled (`priced_at`: coach, extras, discounts, the price check, the account), before paying.
2. **The app finishes a stopped request where each step is safe** (`recoverStoppedAttempt`, lib/booking-attempts.ts),
   from the scheduler each minute and from a retry that finds one. It first takes the attempt over with a token of its
   own, conditional on the token it read and the request having been quiet two minutes, so of two servers, or a server
   and the customer's retry, one finishes it. Then: a request stopped before its terms were settled, with a step that is
   a person's (payment at the counter, people named, a renewal, a member's guest, an override, a ladder challenge), with
   an online payment started for an unpaid booking, or where a number's no-shows or a guest surge would now decide a
   hold, is left to a person. Otherwise, in one transaction under its token: each unpaid booking paid from credit or
   the passes named, through the same functions the request uses (each locks the booking and pays it only while
   unpaid; pass entries are unique per place); the booker's waiver agreement recorded; the venue's hold put from when
   the booking was made (lib/holds.ts `holdAsMade`), so one whose time has passed is let go as any unpaid hold; the
   language kept; the attempt marked finished, answered and reconciled. A run that stops is undone whole and tried
   again after two quiet minutes, three times at most, then left to a person. The rule for each step is in
   [a booking sent twice](../../features/booking.md#a-request-that-stopped-after-booking).
3. **Left to a person** is the alert of decision 4, now naming why for each, listing every one not yet reconciled and
   raised again daily while any is, and an email to the managers of the venue whose bookings they are (lib/owner-alerts.ts
   `tellVenueStaffEach`, managers only, that venue's codes only). The owner's *Dealt with* reconciles every one it named.
4. **Retention:** answered and finished attempts seven days from when they were answered or finished, answered again
   all that time; after that the same request is a new one, checked as any: for a chosen court it finds the court taken
   by its own first booking, but one for any court, or for places on a shared session, can book again
   ([B154](../../roadmap/known-limitations.md#booking-and-availability-b)). With nothing standing: two days. Stopped: never before it is reconciled, then seven days more and not
   before the day after its last date.

Rejected: a general workflow engine or a queue of after-booking steps (each step already has a function that checks
what is done under the booking's lock; one function and a scheduler hook suffice); reversing bookings made before their
terms were settled (the customer may already have been told they stand, and the confirmation may already be on its
way); recomputing a hold from a number's no-shows or a guest surge now (it may not be what applied then); keeping keys
forever to refuse a replay after seven days (the owner chose seven days; the record would grow without end).

Consequences: what is safe is finished without anybody, and the alert is for what is not. A request still at work two
minutes after its last step is taken over; every step it then takes is one that refuses to do twice what the app did,
so it may answer *already paid* for a booking the app paid. Tests: `tests/booking-attempt-recovery.test.ts`
(*money and entitlements, each written once*, *at a venue that holds bookings for payment online*, *two at once*,
*a recovery that stops part-way*, *left to a person*, *the clean-up*).

## Amendment, 12 December 2026: each step fenced, and the customer told booking by booking

The remainder of B150 and B124 in the brief of 12 December 2026.

1. **Each step after booking is fenced** (`attemptStep`, lib/attempt-fence.ts): the coach, extras, discounts, the
   account, each payment, the renewal, the waiver, people named, the hold, a ladder challenge, the language and news
   consent each run in one transaction that marks the attempt touched under the request's own token before and after
   the step (by `clock_timestamp()`, not the transaction's start). The app's takeover is conditional on that token and
   two quiet minutes, so it waits for a step under way and finds it touched; once it has taken over, the request's next
   step, its terms-settled mark and its finish mark each find the token changed and throw `AttemptSuperseded`: the
   request is answered `ATTEMPT_BUSY` and pays, holds, finishes, keeps an answer and messages nothing. This replaces
   the consequence above that a woken request could go on and answer *already paid*.
2. **The threshold stays two minutes.** It is measured only between two steps of a request (a long weekly booking marks
   each week made by the clock), so a slow payment start or a long series makes a step slower, never the gap the
   takeover measures; a gap that long means the request has stopped for every purpose the customer can see, and one
   that wakes after it is refused, not run twice.
3. **The customer is told booking by booking.** A `409` for a partial, unresolved or still-processing request that has
   bookings carries `stopped` (`describeStopped`): each booking's date, time and court, whether it stands and is paid
   and how, a payment started online and not confirmed, the dates not booked, whether the venue was told, and not to
   book again; shown by the booking and lesson forms in four languages (`components/StoppedBooking.tsx`). A recovery that
   fails and is not yet left to a person is said as still being finished, never as the venue having been told.
4. **Alerts unchanged in scope**: one the app finishes alerts nobody; one left to a person goes to the platform's owners
   and that venue's managers only, naming venues and codes, never a customer.

Tests: `tests/booking-attempt-recovery.test.ts` (*a slow request, and the app taking over between its steps*, *who is
told of a request left to a person*), `tests/components/booking-sheet-safety.test.tsx` (*a request that stopped after
booking*).
