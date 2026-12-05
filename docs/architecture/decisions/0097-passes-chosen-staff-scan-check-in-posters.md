# ADR 0097: The booking form chooses a pass, staff scan customers in, and a printed poster lets people check themselves in

- **Status:** current, decided 5 December 2026 by the owner, who approved three proposals with the requirements below; the choices marked
  *the team's* are where the approval left them open. What customers and staff see is in
  [the pass the booking form chooses](../../features/pricing.md#the-pass-the-booking-form-chooses),
  [scanning a customer's QR code](../../features/venue-operations.md#scanning-a-customers-qr-code) and
  [the self check-in poster](../../features/venue-operations.md#the-self-check-in-poster). Builds on
  [ADR 0025](0025-benefits-and-privileges-by-scope.md) (how passes pay), [ADR 0071](0071-a-membership-keeps-the-benefits-it-was-sold-with.md)
  (the order passes are used in), [ADR 0058](0058-safety-and-access-after-a-booking-is-made.md) (self check-in is not verified attendance)
  and [ADR 0002](0002-database-enforced-concurrency.md).

## Context

A customer holding a pass had to notice it on the booking form and tick it, or they paid for a session they had already bought. The desk
checked people in by finding their booking by name or phone number; customers' bookings already carried a QR code, but only the customer
could use it (self check-in), so a staffed desk with a queue had no fast way to verify arrivals. And a resource that lets people in with no
set time had a self check-in page, but nothing to put on the wall: staff copied its address into a QR generator of their choosing.

## Decision

**1. The booking form chooses a pass** (`passToOffer` in `src/lib/pass-rules.ts`, used by `src/components/BookingBoard.tsx`).

- Of the signed-in customer's own passes, it chooses the one that ends soonest among those that pay for the whole booking by themselves:
  this venue, this activity (or any), not a lesson pack or a day pass, good on the booking's last date (a weekly booking's last week), on
  the booking's phone number, and with enough left for every week by the plan the server pays by (`planPassSpends`). A pass with no end
  date comes last. Passes are never combined by the form: a booking only several passes could cover gets none chosen, and the customer
  may still choose them.
- Before the booking it says *Use your {pass}*, never *Paid with*: what it uses, what is left after, the date it is good until, and what
  is left to pay now. *Pay another way* clears it; choosing another pass is kept. Stored credit stays unticked.
- Nothing changes on the server. The booking is made, then paid from the pass inside one transaction under the booking's lock, with every
  balance re-read (`payBookingWithPasses`); two bookings sent at once with a pass that has one entry left spend it once, and the other is
  booked unpaid and told why. Cancelling gives entries back as before. The counter and the entry desk do not choose a pass by themselves.

**2. Staff scan customers in** (`src/components/admin/QrCheckIn.tsx`, `POST /api/admin/check-in`).

- *Scan to check in* on the Bookings tab opens the camera. It reads the QR code on a customer's booking (its `/checkin/<token>` link) with
  the browser's own `BarcodeDetector` where there is one, else with jsQR (Apache-2.0, pinned at 1.4.0), loaded only when the
  camera starts. A booking code can be typed instead, and is the fallback where there is no camera or it is not allowed.
- It is the desk's own check-in: the same route, the venue rule (`denyVenue`), the check-in window, a cancelled booking or a refused
  number refused, a membership warning to decide on, and a customer's own check-in confirmed (ADR 0058). The route takes `token` in place
  of `code`, and `via` (`scan` or `code`). No payment is required to check in, as at the desk; what is still to pay is shown, and taken by
  the method staff press (`POST /api/admin/payments`).
- Idempotent: a booking in already is `CHECKIN_ALREADY` (409) with when, how and by whom, and nothing changes. Two scans at once insert
  one row: the unique booking on `check_ins` refuses the second, which is answered the same way.
- Recorded (migration 0388): who checked the booking in (`checked_in_by_admin_id`, `checked_in_by_name`, on every desk check-in), and how
  it was verified (`verified_via`, by the scanner only), and logged (`checkin.verified`).
- The camera is allowed on the staff dashboard only: `Permissions-Policy` is `camera=()` everywhere but `/admin`, where it is
  `camera=(self)` ([security](../security.md#response-headers)).
- **The team's:** the same code is read again only once it has been out of view for four seconds, and no code is read while one is being checked, so a customer
  holding their phone up is checked in once and the next customer can follow at once. The scanner does not take a payment by itself
  or require one.

**3. A printed self check-in poster** (`/checkin/entry/<court>/poster`, `src/lib/checkin-poster.ts`).

- For a resource that takes entries with no set time: the QR code of its own check-in page on the venue's storefront domain, the address
  to type, and what to do, in English with one more of the site's languages (Malay unless another is asked), on A4 or A5, in the
  storefront's blue with the lime accent. The entry desk links to it.
- It carries nothing of anybody's: no customer, token or staff credential. Where the venue's booking rules do not let customers check
  themselves in there (`entry_self_check_in`, at the venue, an activity or the resource), the poster has no code and says to go to the desk.
- A static code proves nobody was there. A check-in made from it is the customer's own (`entries.channel` `self`), shown to the desk as
  such, and, like any self check-in, never taken for a staff-verified one. No GPS, rotating codes or new hardware.

## Consequences

- A customer with a pass books with it by default and can see, before booking, what it costs them; the server's guarantees are unchanged.
- The desk can check a queue in quickly, and the record says who did and how. Nobody can be checked in twice.
- A camera in a browser needs a secure page (HTTPS, or `localhost`) and the person's permission; where either is missing, a typed code
  works the same.
- A self check-in poster can be photographed and used from elsewhere; that is accepted, recorded as self-reported, and listed in
  [known limitations](../../roadmap/known-limitations.md).

## Tests

`tests/pass-preselect.test.ts`, `tests/components/pass-preselect.test.tsx`; `tests/qr-check-in.test.ts`,
`tests/components/qr-check-in.test.tsx`, `tests/launch-security.test.ts`; `tests/checkin-poster.test.tsx`.
