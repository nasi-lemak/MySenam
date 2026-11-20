# ADR 0085: A venue's waiver is asked once of each person, and of lessons as of courts and classes

- **Status:** current, decided 2026-11-20 by the owner, after the customer-friction review of that day. No migration. How waivers work is in
  [venue operations](../../features/venue-operations.md#waivers).
- **Context:** the waiver's box was shown and required on every booking and class enrolment, even to a signed-in customer who had agreed to it as it
  stands, because whether a number has agreed was not to be told to a stranger. The server, meanwhile, never refused somebody who had agreed. A
  lesson goes through the same booking route, and the route refuses an unagreed lesson as it refuses a court (`WAIVER_NEEDED`), but the lesson form
  had no box: at a venue with a waiver, no lesson could be booked online. The self check-in page showed its waiver box always, even where the venue
  has no waiver.

## Decision

- **Lessons need the waiver too.** A waiver covers taking part on the venue's premises, and a lesson is taken on the venue's court. Booking
  systems for sport and fitness treat it so: Mindbody's liability waiver is agreed per client, for every service the business sells, appointments
  included; CourtReserve clubs require a signed waiver "prior to being included in any court bookings, clinics or other activity on the courts",
  with a signing rule at booking or registration. The lesson form now asks, as the court form does, for the customer and each person it books
  for; the server's rule is unchanged.
- **Asked once of each person.** `GET /api/venues/[id]/waiver` answers `agreed` beside the waiver: whether everybody the booking is for has agreed
  to it as it stands. It says so only to a signed-in account whose number is proved (`phoneStatus().verified`), only of itself (`self`) and of
  people it manages (`people`, each checked with `managedPerson`); anybody else is `false`, so a stranger is still shown the box and learns
  nothing. The box (`WaiverTick`) is shown only when `agreed` is false. New words make everybody agree again, as before.
- **Self check-in** shows its box only where the person has still to agree (`EntryOptions.waiverNeeded`).

## Consequences

- Nothing about who must agree, or when the server refuses, changed: only who is asked to tick a box they have already ticked.
- A customer whose number is not proved, or who is signed out, still ticks the box each time; the server takes the tick as agreement, as before.
- Tests: `tests/waiver-agreed.test.ts`, `tests/components/coach-booking-assign.test.tsx`, `tests/entries.test.ts`.
