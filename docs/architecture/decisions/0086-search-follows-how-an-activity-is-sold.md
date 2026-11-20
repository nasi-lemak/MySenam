# ADR 0086: Search follows how an activity is sold, never which one it is

- **Status:** current, decided 2026-11-20 by the owner. No migration. How search reads is in
  [discovery](../../features/discovery.md#walk-in-or-a-time-and-how-many).
- **Context:** search asked every activity the same questions: a time of day and a length. That is right for a court held
  whole, but a gym floor or a climbing wall that lets people in as they come
  ([entry with no set time](../../features/venue-operations.md#entry-with-no-set-time)) has no time to choose, and on a
  resource with places the real question is whether there is room for everybody coming.

## Decision

- **One search, shaped by the resources, not the sport.** Nothing branches on an activity's name
  ([ADR 0013](0013-competition-framework.md) holds the same for competitions). What changes the form is data: whether a
  resource found lets people in with no set time that day (its booking rules' `entryMode`), whether one booking of it
  counts people (`placesPerBooking` above one: places on a resource with them, players on a court priced per player), and
  the catalogue's `entrySuited` hint for which way to open.
- **Walk in for the day.** Where somewhere found lets people walk in, the form offers *Walk in* or *Book a time*, opening on
  walking in for an activity the catalogue marks as usually sold that way. Walking in asks no time or length: each place
  shows its hours that day, what a walk-in costs at the desk (or that only members and pass holders come in), how full it is
  now on the venue's own today, and the way to the venue's own *No booking needed* section. Search sells nothing here: what
  lets somebody in is still the venue's membership, pass, day pass or desk.
- **How many.** Where one booking counts people, the form asks how many (1 to 12, as many as one booking names). On a
  resource with places, a time is found only with that many places left and only where one booking may take them, priced
  for all of them; a court held whole is found as before. The count goes to the venue's form, which starts there. Who is
  taking part, where a signed-in account chose it, gives the count instead.

## Consequences

- An activity no venue sells as entry, and a court sport, read exactly as before: no choice shown, no count asked.
- Working out the walk-ins reads only resources with places, so a search for courts held whole costs no more.
- Tests: `tests/search-shape.test.ts` (the API), `tests/components/search-shape.test.tsx` (the form),
  `tests/components/booking-form-places.test.tsx` (the venue's form starting at the count).
