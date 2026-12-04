# ADR 0082: The classes page offers only choices that lead to a class, and the navigation offers it only while there is one

- **Status:** current, decided 2026-11-19 by the owner; its navigation part amended by
  [ADR 0095](0095-classes-always-offered-on-mysenams-own-site.md) (always offered on MySenam's own site), from their finding that choosing *Badminton* on the classes page always ended in *No upcoming
  classes*. No migration. The page is described in [programmes](../../features/programmes.md#finding-a-class); the route in [the HTTP API](../http-api.md).
- **Context:** the classes page listed the next fourteen days' classes across venues, with a sport button for every activity any venue had a *court* for
  (`/api/sports`), not for those with *classes*: most buttons led to an empty page. It had no day, area or distance choice, though the route took dates. During
  the pilot there may be no classes at all, and the navigation still sent every customer to an empty page.

## Decision

- **Choices from the list itself.** `GET /api/classes` answers, beside the classes, `sports` (each activity with classes, and how many) and `areas` (each
  area with classes, and how many). Each choice is counted with the other choices applied and not its own, so another can always be chosen: the activities
  for the area and day chosen, the areas for the activity and day chosen. Counts are of the classes the page would list (at most six of one venue's a day, as
  before). The activity chosen stays on offer to be let go of even when it has none for the other choices.
- **Day, area, distance.** `?date=` narrows to one day of the fourteen; `?area=` to one area, offered when the classes span more than one; `?near=lat,lng&km=`
  (the phone's location or a place typed, the same picker as *Find a game*) to classes within reach, each with how far, and then `area` is not asked.
- **Navigation.** *Classes* is in the site's navigation only while a class is scheduled in the next fourteen days at a venue the classes page would list (on a
  storefront, its own venues) (`hasUpcomingClasses`). The page itself stays at `/classes` for links and search engines, and says so when empty. If that check
  fails, the link is shown.
- **Empty.** With nothing for the choices made, the page says so and offers every class instead, and a court for the activity chosen
  ([the shared empty state](../../development/images.md#the-mascot)).

## Consequences

- One query of the window's classes answers the list and both sets of counts; the window is bounded (fourteen days, the open venues), as the list already was.
- The layout asks one bounded `SELECT … LIMIT 1` per page rendered.
- Tests: `tests/class-filters.test.ts` (choices and counts, day, area, distance, the navigation's check), `tests/components/empty-state.test.tsx` (the page's
  choices and its way back to every class), `tests/components/site-nav.test.tsx`.
