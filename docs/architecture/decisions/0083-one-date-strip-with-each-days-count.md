# ADR 0083: One date strip on every page that offers days, with each day's count where it is known

- **Status:** current, decided 2026-11-19 by the owner. No migration. The component is `src/components/DateStrip.tsx`; the counts are in
  [the HTTP API](../http-api.md) (`GET /api/games` and `GET /api/classes` answer `days`).
- **Context:** the venue's grid, search, *Find a game* and classes each had their own row of days, in three styles. On a wide screen the pill rows wrapped
  into two lines of fifteen alike pills; each repeated the month; the weekend did not stand out; and a day with no game or class looked like any other until
  it was chosen.

## Decision

- **One component**, on the venue's grid, search, *Find a game* and classes: one row that scrolls sideways at every width, with arrows on a wide screen and
  the chosen day kept in view; each day its short weekday (or *Today*) over its number, the month only on the first day shown and on a 1st; a line before
  each Monday after the first day shown; the arrow keys, Home and End move between days; each day's full date is its accessible name.
- **The weekend** is marked by weight (bold), not colour alone. On a venue's grid it is the venue's own weekend days (its peak rules, `peak_weekend_days`;
  Saturday and Sunday unless it keeps others, as some Malaysian states do); on pages across venues, Saturday and Sunday.
- **How many each day.** Where the page can count it exactly, each day shows how many there are for the other choices made, and a day with none is faded but
  can still be chosen: classes (counted from the window's classes, as the list is) and *Find a game* (counted in the database by the list's own conditions,
  `openGameCounts` in `src/lib/games.ts`, so every game is counted however many there are). Not on the venue's grid or search: free court time per day is not counted ahead.
- **Any day**, where a page has it (games, classes), stays at the start and does not scroll away.

## Consequences

- `GET /api/games` answers `days`; `GET /api/classes` answers `days`; both count every day of the window for the choices other than the day, so
  choosing a day never changes the others' numbers.
- Search keeps its *Later day* field beside the strip for days past the fortnight.
- Tests: `tests/components/date-strip.test.tsx`, `tests/class-filters.test.ts` (days), `tests/matchmaking.test.ts` and `tests/open-game-counts.test.ts`
  (games' days).
- Changed 10 December 2026: games' days were first counted from the list's own read of at most 200 games, `null` past that; they are now
  counted in the database (known limitation B121), so a count is always given.
