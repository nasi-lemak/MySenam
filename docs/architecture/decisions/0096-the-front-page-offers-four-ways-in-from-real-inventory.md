# ADR 0096: The front page offers four ways in, each searched where it already is, and shows only what is really there

- **Status:** current, decided 4 December 2026 by the owner (the homepage redesign brief), with the choices below marked as the team's where
  the brief left them open. Supersedes the front-page part of the decision recorded in the roadmap on 22 November 2026 (the court search
  alone, with *Not booking a court?* beside it) and the front-page part of
  [ADR 0095](0095-classes-always-offered-on-mysenams-own-site.md). Amended 5 December 2026 by the owner: a signed-in customer's default
  activity is their usual one; and 10 December 2026 by the owner: a guest starts on all activities, the activity chosen scopes the
  whole page, and prices are said per activity in its own unit (see *Changes*). The page is described in
  [discovery](../../features/discovery.md#the-front-page).

## Context

The front page was a court search with two links above it (*Join a class*, *Find a game or a tournament*) and the venue list below. A
visitor who came to join a class, find players or walk into a gym had to notice a link, and nothing on the page showed the games, classes or
places to walk in that were there. The owner's brief asked for one search with four intentions (book a venue, join a class, find a game, day
passes or drop in), fields that change with the intention, discovery built from real inventory only, nothing made up, and every existing
link and search kept working.

## Decision

- **One panel, four ways in.** *Book a venue*, *Join a class*, *Find a game* and *Drop in* are one radio group (arrow keys move it, the
  chosen one is the only tab stop) above one form whose fields change in place: each way asks only what its search reads
  (`HOME_MODE_SPECS` in `src/lib/home-modes.ts`). *Find* hands the choices to the page that already searches them, with the names that page
  reads: court search (`/search`, with `way=walkIn` for dropping in), the classes page or the games page. No new search engine.
- **Offered from what there is.** *Book a venue* always. On MySenam's own site, *Join a class* and *Find a game* always (ADR 0095's reason:
  a visitor must be able to learn the site does them); on a storefront or an install of one business, each only while there is one to find.
  *Drop in* only while a venue in view lets people walk in (a resource with places and its entry on); it is left out rather than shown as
  *coming soon*. With one way, there is no choice to make, and none is drawn.
- **Drop in, not day passes.** A day pass is sold on the venue's page only; search finds where to walk in, not passes to buy. The fourth way
  is called *Drop in* (*Walk in & get active*), and says the venue decides on the day whether there is room.
- **The front page's address keeps the choices** (`for`, `sport`, `date`, `time`, `level`, beside the venue list's own `area`, `near`, `has`),
  written as they change without a new history entry, so Back, a refresh or a shared link finds them. This browser remembers the last way,
  a chosen activity and a place (`localStorage`), used only when the address says neither the way nor the activity. A default activity (a
  signed-in customer's usual one where the way offers it, else the most popular, for a court or a drop-in) is neither written nor carried to
  another way: a game or class search starts at any activity unless one was chosen.
- **Discovery is real inventory.** Below the search: the activities here with each way to do them, the soonest open games, the soonest classes,
  places to drop in (today, else tomorrow, with hours and the desk price, never how full), then the venue list as before. Each section is
  drawn only when it has something; nothing is invented, ranked by a model or paid for.
- **The brand stays.** The brief's orange selected state is the brand's own (sky border and tint, ADR 0081), on the owner's word; dark mode
  is a separate piece of work ([roadmap](../../roadmap/roadmap.md)).

## Consequences

- The games and classes pages read `sport`, `date`, `level` and `near`/`km`/`where` from their address on arriving (`src/lib/list-start.ts`),
  so a search handed over from the front page, or a link, opens already chosen.
- The front page asks for open games, the next fortnight's classes and the drop-in offer on each view; the drop-in offer is kept ten minutes
  (`dropInOffer` in `src/lib/store.ts`), like the activities' popularity.
- Not built, and on the roadmap: a next free time per venue card, favourites, a list of recent searches, the mascot's artwork and dark mode.

## Changes

- **5 December 2026, the owner:** a signed-in customer's court search and drop-in start at the activity they play most here (the first of
  their usual places, `usualFor` in `src/lib/usual.ts`, on a storefront only its venues) where that way offers it, rather than the most
  popular: somebody who plays badminton every week was offered the gym first. It is still a default: the address and this browser's memory
  come first, and it is not written into the address or carried to a game or class search.
- **10 December 2026, the owner (decisions D-2 and D-3 of the product redesign round):**
  - **No silent default (D-2).** A guest starts on *All activities* in every way in, never on the most popular one picked for them. A
    signed-in customer's usual activity is pre-selected, visibly in the field, in every way in that offers it (no longer only the court
    search and dropping in); it is still not written into the address, and choosing *All activities* over it is written `sport=all`.
    Court search does the same: the activity in its address, else the usual one, else the only one there is, else it asks for one.
  - **The activity scopes the whole page (D-2, option B).** The venue list with its area counts and card prices, the games, the classes,
    the places to drop in and the activities to explore all follow the chosen activity, and the page says so with a way back to all.
    The server draws the page for the activity in the address (or the usual one), so a change of activity redraws it. As a consequence
    this browser no longer remembers an activity, only the way and a place: a remembered activity would scope the page without anybody
    seeing why.
  - **Prices per activity (D-3).** A venue's prices are said per activity with its unit (*from RM12 a court-hour*, *RM4 a person an
    hour*), worked out from its resources (`src/lib/activity-prices.ts`), never one lowest price across activities.
  - The front page's address also keeps the length (`minutes`), and the venue list's links carry the search panel's choices.
- **11 December 2026, building DSC-15 and DSC-24 of the product redesign audit (no business rule changed):**
  - **Search by venue.** Court search, where *Book a venue* hands over, answers with one card per venue, its free times as chips under it,
    and the activity's price in its own unit as the venue cards say it, in every sort
    ([results by venue](../../features/discovery.md#results-by-venue)). The map beside it waits on decision D-10.
  - **Drop in for the activity chosen.** With an activity chosen, the places to drop in are up to four of that activity's own, looked for as
    such (`dropInOffer` with `sport`), not the top four for all activities narrowed to it.
  - **Classes and coaching.** *Join a class* and the navigation's *Classes* lead to one page for classes and the coaching venues show on
    their own pages ([finding coaching](../../features/programmes.md#finding-coaching)); see [ADR 0095](0095-classes-always-offered-on-mysenams-own-site.md#changes).
- **12 December 2026, the owner's brief of that day (items 11 and 12):** two of the consequences' *not built* are built. Favourite
  venues, saved by hand, are a section after *Your usual* for somebody who has saved one, and a heart on each venue card
  ([favourite venues](../../features/discovery.md#favourite-venues)); each venue card says its next free time, from court search, asked for
  by the cards of a page together after the page is drawn, so the page itself waits on no search
  ([the next free time on a card](../../features/discovery.md#the-next-free-time-on-a-card)). A list of recent searches is still on the
  roadmap.
