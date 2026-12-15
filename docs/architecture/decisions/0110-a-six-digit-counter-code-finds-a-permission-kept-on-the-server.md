# ADR 0110: A six-digit counter code finds a permission kept on the server

- **Status:** current, decided 2026-12-15 (the owner's brief of 15 December
  2026, §4; workstream E of the [refinement round](../../audits/refinement-2026-12-15.md)).
  How customers and staff meet it is
  [a first-time code at the counter](../../features/pricing.md#a-first-time-code-at-the-counter).
- **Context:** a [first-time code](../../features/pricing.md#first-time-codes)
  goes only to a signed-in account, judged by the account and its numbers. At
  the counter staff book for the customer, not as them, so the customer's
  permission has to reach the desk. It was a ten-minute authorisation bound to
  the venue, the code and the account's verified number, encrypted under the
  install's key and copied from the customer's phone into the booking form as
  a long string: hard to hand over at a real desk, a bearer string that worked
  for anybody holding it until it expired, and sealed with the key that also
  locks stored provider keys. Its single use rested on the first-time key alone.
- **Decision:**
  - **The digits are a lookup, never the authorisation.** The customer asks
    on the venue's page for a *counter code*: six random digits
    (`crypto.randomInt`) and a QR code of them, good for ten minutes. The
    server keeps a permission (`counter_promo_permissions`, migration 0480)
    bound to the venue, the account, the promo code and the account's
    verified number's key. The digits are stored only as a keyed hash of the
    venue and the digits (`keyedHash`, the install's key), unique among the
    venue's open permissions, so one code finds one permission and the same
    digits at another venue find nothing. The QR code carries
    `counter-offer:` and the six digits, nothing else: no address, no token.
  - **One open code per account and venue.** A new code ends the last one
    (`replaced`); the customer may cancel it (`cancelled`), which is never
    rate-limited; an expired one is ended when the venue next issues one.
    The customer's card counts down from what the server says is left, and
    asks every fifteen seconds whether it has been used.
  - **Staff of the venue look it up, server-side.** `POST /api/admin/counter-promo`
    takes front desk or a manager who may act at the venue (`requireAdmin`,
    `denyVenue`). A wrong code gets one answer (`PROMO_COUNTER_INVALID`, 404)
    whatever is wrong with it; a code found says whether it expired or was
    replaced, was used, or its offer ended, and otherwise gives the
    customer's first name and initial and the offer, nothing more. Wrong
    codes count against the staff account (five in fifteen minutes) and the
    venue's staff together (twenty), after which lookups are refused
    (`PROMO_COUNTER_LOCKED`, 429) for the rest of the window; every lookup
    counts against an hourly allowance. A lookup found is in the staff
    activity log, without the digits.
  - **Only who looked it up may use it.** The lookup records the member of
    staff (`counter_promo_lookups`); the quote and the booking carry the
    permission's id, which works only for that member of staff, at that
    venue, with that promo code, on a booking on the account's verified
    number, while the account still has that number verified. The id alone,
    sent by anybody else, is nothing.
  - **Quoting changes nothing; the booking uses it up once.** The quote reads
    the permission (`counterPromoUse`). The claim (`applyPromo`) checks it
    again in its own transaction and uses it up there, with the code's use,
    by a conditional update of its row (`consumeCounterPromo`: open, unused,
    in time), so of two bookings at once one takes it; the first-time key
    on the use (migration 0400) stays the second guard. A booking that does
    not stand is discarded (deleted), which sets the permission's booking
    back to none (`ON DELETE SET NULL`): usable again until it expires. The
    booking stays nobody's account, as before.
  - **Kept a day.** Permissions, used or not, and their lookups are deleted
    by the retention job a day after they were made (`counterPromoDays`);
    the booking and the code's use keep what the books need.
- **Consequences:**
  - Customers read six digits out or show a QR code; staff type or scan
    them (the staff scanner's decoding, `lib/qr-detect.ts`), and the
    check-in scanner says a counter code is no booking.
  - No bearer token leaves the server; the secret key is used for a hash,
    not to seal a permission a desk carries.
  - Six digits are guessable in principle: an insider at the venue gets at
    most twenty wrong tries in fifteen minutes there, and a code found works
    only for that customer's booking on their verified number. The venue's
    lockout can be set off on purpose by its own staff (S53).
  - The digits are shown once: a page reloaded asks for a new code (B206).
- **Supersedes:** the encrypted ten-minute authorisation of B162 (built 12 and
  14 December 2026), removed with this change.
