# ADR 0118: A court is retired, never deleted, and only a branch that never sold anything is removed

- **Status:** current, from 19 December 2026, decided by the owner from the [usability review](../../audits/usability-review-2026-12-19.md)
  (EO8: a court, or a branch still being set up, could not be removed from the dashboard). Built in migration 0614. How it works for
  a manager is in [retiring a court](../../features/venue-operations.md#retiring-a-court) and
  [removing a branch still being set up](../../features/venue-operations.md#removing-a-branch-still-being-set-up); the routes are in
  [the HTTP API](../http-api.md). Builds on [ADR 0093](0093-a-venues-close-down.md) (a live venue leaves through a close-down) and on
  the stale-draft purge (`src/lib/drafts.ts`).
- **Context:** a court once made stayed on sale for good: a venue that pulled a floor up, merged two courts or stopped hiring a
  kayak had no way to stop selling it except blocking it day after day. Deleting the row is not an option: bookings, receipts,
  credit notes, payments, reports, the activity log and the sales journal name it for as long as they are kept, and its claims carry
  the history of what was held. A branch started by mistake, or never opened, stayed as a draft under the business, counted against
  its five drafts, until the whole business was idle for 90 days, which a business with a live branch never is.

## Decision

1. **A court is retired, not deleted.** `courts.retired_at` records when; nothing about the court, its bookings, receipts, payments
   or history is removed or rewritten. From that moment it is **off sale**: every list of courts leaves it out at the data source
   (`getVenue`, `listVenues`, the booking grid `getAvailability`, search and the any-court choice through `offersSql`, the staff
   schedule from the day it was retired, the venue's cap on courts); every path that books refuses it with `COURT_RETIRED` (a
   booking or weekly series online, at the counter or by API, a quote, a move onto it, a class or a class moved onto it); and a
   trigger on `claims` refuses any new hold of its time for a customer (a booking, a class, an offer, an approval's or a recruitment's
   hold, a proposed move), so a booking that read the court just before it was retired cannot write its claim just after. A block or
   an outage, the venue's own, is still let through. It is read by its id everywhere else, so its name stays on what it sold.
2. **Refused while anything depends on it; nothing is cancelled or moved for it.** A court is retired only with none of it left:
   a booking not yet over (a test booking included), a class session to come, a hold on its time, a tournament or team-league match
   drawn on it, an event still to run that lists it among its courts, a block an event put on it, or a link with another court. The
   refusal (`COURT_IN_USE`) lists each with its code or name and date, up to 50, so the manager moves or cancels them through the
   existing paths, which tell the customers as they always do. The check runs under the same advisory locks a claim's writer takes,
   in the same order. A plain block the venue put on it for itself does not keep it.
3. **Bring back** puts it on sale again as it was (`retired_at` cleared), within the courts a venue may have itself (the platform
   owner past that). Retired courts are listed for staff in *Courts & rates → Retired*.
4. **A branch still being set up may be removed outright**, by its business manager or the platform owner, after the site's own
   dialog naming it: one never live (no `published_at`, no approved application, no close-down), not its business's only branch, that
   never sold anything and holds nobody's data. It is deleted with everything set up there (courts, rates, rules, classes, events,
   photos, its draft application and its own activity log), by the stale-draft purge's own plan from the foreign keys
   (`draftDeletionPlan`), all or nothing, under a lock on the venue; the removal is logged under the business (`venue.branch_removed`),
   since the branch's own log goes with it.
5. **What keeps a branch is read from the schema.** Every foreign key into `venues` and `courts` is classified, in
   `src/lib/branch-removal.ts`, as set-up (`SET_UP`, removed with it) or as something sold or somebody's (`HOLDS`: bookings, payments
   and receipts, passes, memberships, entries, customers' details, a staff account based there); a key in neither keeps every branch,
   so a table added later is somebody's until somebody says otherwise, and a test names it. Entrants of its events, signatures of its
   waiver, customers' favourite coaches, and a promo code of its own that was used or is offered at another branch keep it too
   (each would go through its cascade). **The one exception the owner's rule needs** is the set-up checklist's own
   trying-out: a *cancelled test booking* with no money taken on it and no customer's account is set-up. A standing test booking keeps
   the branch, since it may be an advance booking the manager means to keep as real.
6. **Anything else is refused**, naming what it holds with counts (`BRANCH_HOLDS`), and a branch that has gone live is pointed to the
   close-down (`BRANCH_LIVE`, [ADR 0093](0093-a-venues-close-down.md)), the one way a live venue leaves.

## Consequences

- One more column on courts, read in one place for selling (`onSaleSql` and `offersSql` in `src/lib/store.ts`) and by the database
  for holding time.
- Court pickers on the dashboard (classes, tournaments, leagues, rosters, outages, linked courts, rates) need no change: they read the
  venue's courts, which no longer include a retired one.
- A court number is not reused by the numbered batch (*Lane 9* after a retired *Lane 8*), since names are taken from every court.

## What was left open

- Reports count a retired court's hours as sellable for the days after it was retired, as for any court in the period, which lowers
  the utilisation shown for such a period.
- The platform owner removes a draft branch from the list of businesses, by the same route a business manager uses.
