# ADR 0095: Classes are always offered on MySenam's own site, and an empty classes page invites whoever runs them

- **Status:** current, decided 4 December 2026 by the owner; its front-page part (*Not booking a court?*) is superseded by
  [ADR 0096](0096-the-front-page-offers-four-ways-in-from-real-inventory.md), which offers *Join a class* the same way. Amends the navigation part of
  [ADR 0082](0082-the-classes-page-offers-only-choices-that-lead-to-a-class.md). The page is described in
  [programmes](../../features/programmes.md#finding-a-class), the front page in [discovery](../../features/discovery.md#the-front-page).

## Context

ADR 0082 offered *Classes* in the navigation and on the front page only while a class was coming up, so that nobody was sent to an empty
page. During the pilot no venue has a class, so the site never showed that it does classes at all: a visitor could not learn it, and a coach or
studio who might run classes on MySenam had no sign that they could.

## Decision

- **On MySenam's own site** (the marketplace, not a venue's storefront), *Classes* is always in the navigation and under *Not booking a court?*
  on the front page.
- **On a venue's storefront, or an install of one business,** it stays as ADR 0082 decided: offered only while one of its venues has a class
  in the next fourteen days (`hasUpcomingClasses`). There it is one business's own site, and inviting others to list classes would be wrong.
- **An empty classes page invites hosts.** On MySenam's own site, with no class at all for the next fourteen days (no choice made), the page
  says so, says that venues and coaches list their classes here, and offers *List your classes*, to
  [listing a venue](../../product/marketplace.md) (`/list-your-venue`). `GET /api/classes` says when to (`listYourClasses`). With a choice that leads to nothing,
  the page offers every class and a court, as before.

## Consequences

- A visitor who taps *Classes* during the pilot finds an empty page with a way on: a court, a game, or listing their own classes.
- The front page and the navigation no longer ask the database about classes on the marketplace; a storefront still asks once per page.

## Changes

- **11 December 2026, building DSC-24 of the product redesign audit:** the classes page is *Classes and coaching*, and lists below the classes
  the coaches venues show on their own pages ([finding coaching](../../features/programmes.md#finding-coaching)). On a venue's storefront, or an
  install of one business, *Classes* is offered while a class is coming up in the next fourteen days or one of its venues shows coaching
  (`hasPublicCoaching` in `src/lib/coach-finder.ts`), so that it leads to something either way. The label in the navigation stays *Classes*.
