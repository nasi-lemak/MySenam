# ADR 0108: One definition per report term, money apart from capacity, and a sentence first in each section

- **Status:** current, decided 2026-12-15 (the owner's decision D16 of 15 December 2026, on the reporting review of
  14 December 2026). What managers read is [reports](../../features/reporting.md#definitions).
- **Context:** the period report counted a booking whose hold for an online payment was still running as booked and
  owed, so the same report read higher during the hold than after it (B183). Utilisation's in-use hours were not
  clipped to open hours, so a staff booking after closing time could take a court over 100%, and an empty class held
  its court yet counted as unsold (B185). Cancellations were one count, with no way to tell the venue's from the
  customers'. Each query said for itself which bookings it counted, and the sections opened on tables, with nothing
  to read while they were folded.
- **Decision:**
  - **One definition per term,** written once in the reporting document and once in code
    (`REPORT_DEFINITIONS` in `src/lib/report-definitions.ts`, also the management CSV's *Definition* column), for
    collected revenue, booked value, outstanding payments, active and expired unpaid holds, customer and staff
    cancellations, physical occupancy, reserved capacity, revenue-generating utilisation, programme capacity,
    unavailable capacity and sellable court-hours. Which bookings a figure counts is decided by SQL predicates in
    the same file (`standingBooking`, `runningHold`, `lapsedHold`, `staffCancelled`), used by every query that
    counts them.
  - **An unpaid hold is never money.** A booking that stands is confirmed and not an unpaid hold (a hold set and
    nothing paid, the same condition the sweep lets go by). Only those are booked, owed or collected. A running hold
    is shown apart, how many, at what price and for how many court-floor hours, and in the capacity account as
    reserved; one run out counts with those let go, before the sweep reaches it.
  - **Capacity is an account that adds up.** Each piece of court floor's open hours on each date (its own hours,
    special hours for one date and hours from a date) split into unavailable (outages, blocks), programme (class
    sessions, with or without enrolments, and competitions' court bookings) and sellable; the sellable into reserved
    (paid, free, held) and not booked. In-use hours are clipped to the open hours; a booking outside them is
    counted apart and in no utilisation figure. Physical occupancy is check-ins recorded on finished days, with how
    many bookings have an arrival recorded, never presented as a headcount.
  - **A cancellation is the staff's where the activity log says so,** and the customer's otherwise.
  - **Each measuring section opens with one sentence** in its folded summary, from fixed rules over the period's
    figures and a real comparison (`src/lib/report-answers.ts`): no language model, no cause, and a plain statement
    when there is no comparison or no data. No chart, figure card or colour is added for it.
- **Consequences:**
  - A report run during a hold and after it reads the same money. Booked value, still owed and the confirmed count
    can be lower than before this decision by the holds running at the time.
  - A class's time is programme capacity even when places are enrolled: the court is occupied, not sold. Shared
    facilities keep their place arithmetic and have no programme accounting.
  - Cancellations by staff depend on the activity log: an entry it failed to write (logging never stops the action)
    or one past its two years reads as the customer's.
  - Tests: `tests/report-definitions.test.ts` (holds, capacity, cancellations, reconciliation, the venue's calendar),
    `tests/report-answers.test.ts` (every sentence's branches, every language), `tests/competition-report.test.ts`,
    `tests/components/report-answers.test.tsx`.
