# ADR 0113: Fill My Empty Courts by unused court-hours, rechecked when approved and when used, with a reviewed demand band

- **Status:** current, decided 2026-12-15 (the owner's direction D6 of
  15 December 2026, in the
  [refinement round](../../audits/refinement-2026-12-15.md#owner-decisions)).
  How managers meet it is
  [Fill My Empty Courts](../../features/pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour);
  the demand band's review is in
  [privacy](../privacy.md#venues-demand-the-privacy-review).
- **Context:** as integrated (pull request #38, rebuilt on the booking board),
  Fill read hours on the hour and one-hour bookings only, priced an hour from
  the board's columns without a booking's fees or minimum charge, made a code
  good for as many bookings as courts were free, and checked nothing again
  when a customer used it. Its demand band started at five accounts and had not
  been reviewed for privacy (S45 in known limitations). The owner asked for actual unused
  court-hours, every capacity rule honoured and nothing counted twice; the
  capacity and price checked again when a manager approves and when a customer
  redeems; sensible defaults with a few venue settings in safe bounds; a
  dedicated privacy review of demand with proportionate protections; and
  outcomes said plainly.
- **Decision:**
  - **Capacity is the booking board's, never a second engine.** Unused time is
    what a customer could still book: from each start the board offers
    (`getAvailability`, `startOptions`: hours, hours from a date, special
    hours, outages, blocks, competitions' and classes' time, holds, notice,
    rosters, buffers, the court's starts and lengths), as long as the court
    lets a booking run from it. Open time is the board's columns inside the
    hours, not closed. Only ordinary courts (held whole, staffed, no sign-off,
    not by the game or lane) count.
  - **Nothing is counted twice:** at each moment, the most of the free courts
    that could be booked at once, no two sharing a space (`court_spaces`, the
    rows the database already refuses a double booking by; an exact search,
    each group of linked courts being one hall). An hour's offer counts its
    bookings the same way. Each activity's figures are its own (B218 in known limitations).
  - **An offer's length is the courts' own:** the shortest booking of an hour
    or more each court takes from that start; where they differ, the length
    most of them can be booked for at once. Offers start on the hour (B217 in known limitations).
  - **Priced as the quote prices it** (`priceBooking` with the court's own
    pricing rules and peak hours, for anybody, now): the price a customer is
    charged, lights, fees and minimum charge in, and apart the court time a
    code comes off.
  - **Rechecked under the venue's lock when approved**, each refusal said:
    a court still free, off-peak on every court that could take it, no
    last-minute price, not sooner than the venue's lead time, the price as
    scanned, within the venue's largest discount, one offer for the time. Its
    uses are the courts free then, up to the venue's limit.
  - **Rechecked when used** (`fillRedeemRefusal`, called by `quotePromo` and so
    by the booking's claim): each ordinary court off-peak then has its court
    time's price kept with the offer (`court_fill_offers.approved_prices`,
    migration 0500); the code goes only on court time on one of them, still
    off-peak by the peak hours now, at no more than its approved price. A lower
    price takes the percent off the lower price (the customer pays less, the
    venue gives less). A higher one, or the time made peak, refuses the code
    with the reason rather than give more than was approved; the booking is then
    refused with the price now ([ADR 0054](0054-money-paid-never-above-price-and-no-silent-price.md)).
    Whether a court is still free is the booking's own check.
  - **A venue's own limits, inside fixed bounds** (`court_fill_settings`,
    checked in code and by the table): the largest discount (20%, 5–30), the
    most bookings an offer (10, 1–20), the lead time (3 hours, 1–48). The demand
    band's threshold and bands are not a venue's setting: a privacy bound is
    not for the reader to loosen. Offers stay manager-approved, one at a time.
  - **The demand band, reviewed:** ten distinct consenting adults at least;
    coarse fixed bands (10–24, 25–49, 50+); one fixed bucket (the venue's own
    area, one activity, one date), so no two readings nest or can be
    subtracted; agreements enter at the start of the next venue day, all
    together; a withdrawal, a removed or ended request leaves at once (the
    owner's rule, outranking hiding when it happens); 40 readings a venue a day
    (`courtFillDemand`), past which the band is withheld and the hours shown;
    nothing stored. Offers reach people only by the venue's consented
    marketing email.
  - **Outcomes said plainly:** the offers made, those sent in a venue email (one
    carrying the code) and to how many, those used, the bookings that stand on
    them, what they are charged after the codes, the discount given, and the
    same at full price; never that a booking was won, since it might have been
    made anyway.
- **Consequences:** the figures and the offers agree with what a customer can
  book and is charged, and a manager is told what changed when an approval is
  refused. A code never gives more off a booking than its manager approved, at
  the cost of refusing it where a rate went up since; the venue can approve a
  new one. The band shows less than before (ten, not five, and a day late for
  joiners), which a small market may never reach. What the review leaves is S45
  (narrowed) and S58 in
  [known limitations](../../roadmap/known-limitations.md#make-it-happen-and-fill-my-empty-courts),
  with B216 to B218. Offers approved before migration 0500 kept nothing to
  check against and are checked as any code is; they lapse within a week.
  Verified by `tests/court-fill.test.ts` (each capacity rule on a fixture, both
  rechecks, the bounds, the privacy protections, the outcomes) and
  `tests/components/court-fill-panel.test.tsx`, on PGlite.
