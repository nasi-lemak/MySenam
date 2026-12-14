# ADR 0099: The venue sales page says only what the capability registry and the price settings say

- **Status:** current, decided 6 December 2026 by the owner (the *For Venues* redesign brief), with the choices below marked
  as the team's where the brief left them open. Builds on [ADR 0028](0028-venue-guide-as-read-models-over-real-configuration.md)
  (the guide is read models over what exists). The page is described in
  [the sales page](../../features/venue-guide.md#the-sales-page). Point 6 (*nothing is measured*) is replaced by
  [ADR 0100](0100-the-sales-pages-count-daily-totals-without-identifiers.md): daily totals, with nothing that
  identifies a visitor.

## Context

`/for-venues` was the picker of the public guide and nothing else: a venue owner arriving from a search learned what MySenam
fits but not what it costs, what it connects to, what using it looks like or how to start. The owner asked for a sales page
with a hero, an assessment of fit, industry guides, a demonstration, transparent pricing and a way in, and, as firmly, for no
testimonials, invented logos, statistics or unverified claims, prices from the authoritative configuration rather than
written into the page, and labels that say what is built, what needs configuration or an integration, what is not
live-verified, what is not supported and what is planned.

A sales page is where an unchecked sentence is most tempting and most costly. The registry already ties each capability to
its feature-status row, and the invoices already price a venue from one function.

## Decision

1. **Every claim has a source in code.** The capabilities, their groups and their states come from the registry
   (`src/lib/guide/capabilities.ts`); the commercial points and every price from `venueOffer()` (`src/lib/venue-offer.ts`),
   which reads what an invoice is worked out from. A point that needs a fee (no setup fee, month to month, free months) is
   left out when no fee is set; the suggested tiers are never a price. The estimate in the browser is `priceFor`, moved to
   `src/lib/plan-price.ts` so the browser and the invoice use the same function.
2. **Two labels beside `availabilityOf`.** *Not yet live-verified*: a capability whose outside service's feature-status row
   (`INTEGRATION_ROWS`) is `INTEGRATION_VERIFICATION_REQUIRED`; `LIVE_VERIFIED` changes only with that row, and a test holds
   them together. *Planned*: only with `planned` naming a roadmap row whose status is `PLANNED`.
3. **What this install does not offer is left out** of the sales sections (`notOfferedHere`): another country's gateway and
   MyInvois outside Malaysia. The registry stays one list for every install. *Amended the same day* (the brief's layered
   guides): the tailored guide of a choice, the type pages and the MCP server's `guide_fit` leave it out too, through
   `fitView(selection, notOfferedHere())`. It is not listed, so a section, step, note or line that needs it is not shown;
   a limit about it (Billplz refunds) and an illustrative line naming it (`about`) go with it; a chip names only the
   providers offered; and a journey whose required step only it made possible is dropped rather than shown with a gap.
   First the team had left the tailored guide listing both gateways, as a known limitation.
4. **The demonstration is real screens, not a mock-up or a clickable imitation.** Three screens of the application at the
   demo venue (`src/lib/demo.ts`, which refuses an install that has taken a real booking), taken by
   `scripts/for-venues-shots.mjs`, each captioned as a demo venue with invented data. *The team's:* no interactive demo is
   built; a sandbox with isolated data, no real payments or messages, rate limits and a demo label is a roadmap proposal,
   and the page sends a visitor to the draft every venue already tests before going live. *The team's, the same day:*
   the three screens became a guided walkthrough of ten (three people, three or four steps each, tabs and
   *Previous*/*Next* with script, every step listed without), and a journey step of the public guide that one of them
   shows displays it, labelled as a real screen at a demo venue, in place of its illustration. Still screenshots: the
   script that takes them books nothing, since a booking it made would be real and end the demo.
   *Amended 14 December 2026:* a separately labelled interactive sample uses only a small synthetic browser state, never the actual application, server mutations, sessions or integrations. The original screenshot claims and restrictions remain; the isolated live application sandbox is still deferred.
5. **The door wording corrected.** *The team's:* the registry gained `door-devices` (a venue's own door or turnstile asking
   the entry API who may enter, built and integration-dependent), and the unsupported `door-credentials` now says what it
   is: one keypad code per person is not built, and revealing a shared code records who was shown it, not who walked in.
6. **Nothing is measured.** No analytics, cookie or pixel is added to the page, as before.
7. **Outcomes, not features alone.** *Amended the same day* (the brief's sections 12, 14 and 15): every available
   capability carries an outcome (`gcap.<id>.outcome`: why it matters to the business) and one of four themes (less
   administrative work, customers, ways to sell, accountability). An outcome says what the capability is for, a reasonable
   consequence of what it does, never a saving, an income, an occupancy or a figure; a test bans them. Wherever a capability
   is listed its outcome leads and its description follows. The tailored guide adds *What it changes for your business*
   after the opening, folds what MySenam checks in each journey step and folds long lists, keeping every explanation.
   *The team's:* the brief's *Zero commission* and *Marketplace discovery* are not capabilities of the registry, so they
   have no outcome there: no commission is the offer's (`venueOffer`, said by the commercial points), and being found
   rests on the marketplace's cross-venue search, which the registry does not list as a venue's capability (listing it
   would be a registry row of its own).

## Consequences

- A capability added to the registry appears on the page with its label; one removed disappears; a price saved by the
  platform owner is the price shown, on this page and `/pricing` alike.
- A provider checked against its live service changes its feature-status row and `LIVE_VERIFIED` together, and the label goes.
- The screens are retaken by script when the screens they show change; they are not regenerated on every build.
- The page has no dark theme, as the application has none.
- What search engines and shared links are told follows the same rule
  ([sharing and search](../../features/venue-guide.md#sharing-and-search)): the structured data's offers come from
  `venueOffer()` and its questions from the list the page renders, never a rating or a review; the preview picture states
  no price. *The team's:* the picture is drawn by a route the metadata names at the site's own origin, rather than by
  Next's `opengraph-image` file, whose address would rest on a `metadataBase` the application does not set and could
  not follow a storefront's host.
