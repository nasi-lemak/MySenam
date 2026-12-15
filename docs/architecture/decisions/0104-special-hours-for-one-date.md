# ADR 0104: Special hours for one date, read by the same lookups as every other hours

- **Status:** current, decided 2026-12-12 (the owner's brief of 12 December
  2026, item 5). How staff and customers meet it is
  [special hours for one date](../../features/booking.md#special-hours-for-one-date).
- **Context:** a venue could close a whole date (`venue_closures`), set its
  hours by weekday, and change them [from a date](0027-hours-and-rates-from-a-date.md),
  but not keep different hours on one date only: 25 December from noon to
  10 PM, a late opening, an early close for a staff shortage, a private
  event, or opening on a weekday it is usually closed. A late opening took two
  changes from a date (that day, and the usual hours again from the next),
  and nothing could be done for one court alone. Every path that sells or
  shows time already asks for the hours of a date (`hoursOn`,
  `policyHoursOn`, `courtDays`, `venueHours(venue, date)`).
- **Decision:**
  - **One row is one date** (`venue_date_hours`, migration 0399): an opening
    and a closing to the minute, as the venue's own hours are (up to 4 AM the
    next morning, at least an hour), and a reason, for the whole venue
    (`court_id` null) or one resource; at most one row per date for the whole
    venue and one per resource. Several resources with the same hours are
    several rows, saved and removed together.
  - **The existing lookups resolve it:** on its date it replaces the hours
    that would otherwise apply (the usual hours, the weekday's own, hours set
    from a date, a resource's own), a resource's row before the whole
    venue's (`specialOn` in `src/lib/week-hours.ts`, used by `hoursOn` and
    `policyHoursOn`). It opens a weekday the venue is usually closed, for
    what it covers; a closure still shuts the date, and a court out of
    service stays out. The readers that resolve a date (`courtDays`,
    `venueHours`, `getVenueClosure`, `courtVenueHours`, the staff schedule,
    class scheduling, the utilisation report, and the checks that refuse
    narrowing hours over bookings) read the rows for the dates they ask
    about; nothing has a path of its own. The next day keeps its usual hours
    by the same rule.
  - **Before saving, a preview** of the day: each resource whose hours
    change, before and after, the time newly open and newly shut, and what
    is already on the day outside the new hours (bookings, lessons, classes,
    blocks, a court out of service, live waiting-list offers), each with
    what it needs.
  - **Saving never cancels, moves or refunds.** While a booking, lesson or
    class still to be played would fall outside the new hours, the save is
    refused with the preview, for staff to move or cancel through the usual
    screens (with their own refunds and messages) and save again; read and
    written in one serializable transaction, as narrowing the hours is
    ([ADR 0069](0069-the-terms-a-booking-was-sold-on-govern-it-arrival-goes-to-staff-and-edits-meet-bookings-in-one-transaction.md)).
    Removing special hours is refused the same way where something booked
    under them would fall outside the usual hours. Blocks and an
    out-of-service court in time that is shut anyway need nothing; live
    waiting-list offers for time no longer open are let go (the entry waits
    again), as a closed day lets them go. The evening before may not run
    into the new opening, nor the new hours into the next day's.
  - **Managers only**, as hours and closed days are; the desk sees them. Each
    save and removal is in the activity log (`hours.date_set`,
    `hours.date_removed`).
- **Consequences:** a holiday's hours are one entry, made whenever it is
  decided; the customer sees them on the venue's page beside the closed days,
  and every way of booking answers by them. A manager may still go past the
  hours on record, as on any day (`staff.override`). Changing the usual hours
  later never moves a date that has hours of its own. Every later hours edit
  (the usual hours, hours from a date, a court's own, booking rules') is
  checked in its own transaction against every court's special dates, and
  refused where an evening would run past the next morning on a court; late
  hours it opens on a court's outage's last day are taken by the outage
  (B159, B160, 15 December 2026; [booking](../../features/booking.md#special-hours-for-one-date)).
- **Alternatives considered:**
  - *A closure with hours* (`venue_closures` carrying an opening and a
    closing): every reader of closures treats a row as a shut day, and the
    closure route cancels, refunds and tells customers; mixing the two would
    put cancellation next to a change that must never cancel. Rejected.
  - *A row in `venue_hours_changes` lasting one day*: those rows are whole
    sets from a date, made the current settings when their date comes and
    unique per date; a one-day row would need exceptions in each of those
    rules, and a resource could not have one. Rejected.
  - *Cancelling what is in the way on saving, with a confirmation*, as a
    closed day does: that is a refund decision, and the brief asks for
    nothing to be cancelled or refunded automatically. Rejected for now; the
    owner may decide otherwise.
- **Reversibility:** additive. Dropping the table returns every date to its
  usual hours; bookings keep their own times and prices.
