# ADR 0100: The venue sales pages count daily totals, with nothing that identifies a visitor

- **Status:** current, decided 6 December 2026 by the owner, who asked for the venue sales funnel to be counted (page
  views, calls to action, fit results, applications started and made) by server-side daily counters with no cookie, no
  identifier, no IP address stored and no third party, shown to the platform owner only. The choices marked *the
  team's* are where the request left them open. Replaces point 6 of
  [ADR 0099](0099-the-venue-sales-page-says-only-what-the-registry-and-the-price-settings-say.md) (*nothing is
  measured*). What is counted and where it shows is
  [counting the sales page](../../features/venue-guide.md#counting-the-sales-page); the privacy side is
  [counting the sales pages](../privacy.md#counting-the-sales-pages).

## Context

The sales page (ADR 0099) said what MySenam is and costs, but nothing said whether anybody read it, which kinds of
business looked, which calls to action were used or how many visits became applications. The usual answer, an analytics
script, sets a cookie or fingerprints the browser, sends every visit to another company and keeps a record per visitor,
none of which the page needs: the question is how many, not who.

## Decision

1. **One row per day, event and subject, and nothing else.** `venue_sales_counts` (migration 0390) holds the day (the
   install's own date, from its time zone), the event, the subject and a count; a count is one upsert adding one. There
   is no column for a visitor, an address, a device, an account, a referrer, a time of day or a session, so there is
   nothing to join one count to another.
2. **A fixed list of what is counted** (`src/lib/venue-sales-events.ts`), and anything else refused:
   - `view`: `/for-venues`, or the page of one of the thirteen kinds of business (by its slug);
   - `cta`: a call to action clicked, by a fixed id (`hero-setup`, `hero-fit`, `picker-submit`, `industry-guide`,
     `result-apply`, `result-pricing`, `pricing-full`, `final-setup`, `final-pricing`, `type-combine`, `type-all`, and, since 15 December 2026, the
     sample venue's `hero-demo` and `demo-setup`);
   - `fit`: a choice's result shown on `/for-venues`, once for each kind chosen, or `activities-only`;
   - `register-start`: the application form opened with a choice carried from the pages (`/list-your-venue?fit=`);
   - `register-done`: a venue application made, `fit` or `plain` by whether it carried a choice.
3. **The browser asks, the server counts.** A small client component on the sales pages sends the page's counts once
   for each page shown, and a call to action's on its click (one listener for every element marked `data-count`), by
   `navigator.sendBeacon` to `POST /api/venue-sales/count`. Drawing a page writes nothing, so a crawler, a preview or a
   visitor without script is not counted. An application is counted by its own route once it is made, outside its
   transaction; a count that fails is logged and never refuses the application.
4. **A browser that asks not to be tracked is not counted** (`Sec-GPC: 1`, `DNT: 1`, also checked in the browser before
   anything is sent), though counting keeps nothing about it; the endpoint answers 204 either way. A request another
   site made (`Sec-Fetch-Site` other than `same-origin`) is not counted either.
5. **No cookie is read or set, and no address is written down.** The endpoint is limited per address
   (`salesCount`, 120 in ten minutes) in the process's memory only, even where the other limits are shared through
   Postgres, so the address is held for ten minutes in memory and never in the database or a log.
6. **The platform owner's alone.** A read-only panel in the dashboard's oversight (`VenueSalesCounts`,
   `GET /api/admin/venue-sales-counts`, refused to every venue's staff) shows the last 30 days by event and subject,
   and each day's totals. No export. *The team's:* only a marketplace has the sales pages, so elsewhere the endpoint
   and the panel are not there.
7. **Kept 400 days** (*the team's*), long enough to compare a month with the same month a year before, then deleted by
   the daily retention run. The rows are not personal data, so erasure and export do not touch them.

## What is not counted

Who visited, from where, on what device, from which link or search, for how long, in which order, or whether two counts
came from one person. Scrolling, time on page, sections read, the estimator's numbers, the picker's boxes before the
form is sent, and anything on the application form beyond its being opened with a choice and sent. Nothing is sent to
any other company.

## Consequences

- The totals are fewer than the real visits: a browser without script or `sendBeacon`, one that asks not to be tracked,
  and visits beyond the rate limit from one shared address are not counted. They are trends, not an audience size.
- Nothing ties a view to an application, so the funnel is read as totals for each step, not as people moving through
  it; a visitor who opens the page twice counts twice.
- A call to action added to the pages needs its id in the list and its `data-count` attribute; a test checks that every
  id is drawn on the pages and nothing else is.
- The privacy notice says the pages count visits and clicks as daily totals with no cookie and nothing that identifies a
  visitor.
