# ADR 0087: Travel visits between venues, opt-in, capped, with no money between them

- **Status:** current. The owner decided on 2026-11-20 that it is opt-in, for people on a trip, with limits so it is not
  abused; the figures here (25 km, 1 to 8 days a month, no money between venues) were proposed with it and are the
  owner's to confirm. Migration `0352_travel_visits.sql`. How it works is in
  [travel visits](../../features/venue-operations.md#travel-visits).
- **Context:** a business's membership is already honoured at every branch of that business
  ([what a benefit applies to](../../features/pricing.md#what-a-benefit-applies-to)). Members of independent gyms on a trip
  had no way in elsewhere but a walk-in. A network sold as one subscription (one business, or the platform, taking money
  and paying the others per visit) needs decisions on who holds customers' money (a platform holding it for other
  businesses may need a payments licence, [whose credit it is](../../features/payments-and-credit.md#whose-credit-it-is)),
  what a host is paid, tax and e-invoices on each side, and visits already sold when a business leaves. The owner asked for
  the trip, not a product to sell.

## Decision

- **Reciprocal and free.** A venue turns *travel visits* on with one number: how many days a month it lets each visitor in.
  Turned on, it lets in members of the other venues that have it on, and its own members may visit them. Nothing is sold
  and nothing is owed: the visitor pays their home venue as ever, the host is paid nothing, no receipt or e-invoice is
  written, and turning it off owes nobody anything and takes effect at once.
- **Only what lets them in at home.** Somebody themself (never a participant), on their own membership: active, not
  suspended, on a plan that lets them in with no booking, for the host resource's activity (as the term was sold, ADR 0071);
  held at a venue with travel visits on, of another business. Online, only on the account's proved number, as a membership
  at home asks.
- **Away from home.** The host must be at least 25 km from every branch of the home business whose place is set, and both
  the host and the venue that sold the membership must have their place set; a venue cannot turn it on without one. It is
  for somebody on a trip, not a second gym down the road.
- **Limits.** A day with a travel visit at a host is one visit however often they come in that day; the host's number (1 to
  8, 4 offered) caps those days in the host's calendar month, counted under a lock on the host and the number. One of the
  host's own memberships, passes or a walk-in comes first and is untouched.
- **Every check stays.** The host's own rules apply as to any admission: open, refused numbers, who the venue is for, its
  waiver, sign-offs, capacity.
- **What each side sees.** The host sees the visitor as any entry (name, number) with the home venue's name; the home venue
  sees only how many visits its members made elsewhere this month, never where or who.

## Consequences

- No money moves, so no settlement, tax or licence question arises; a paid network stays a proposal in the
  [roadmap](../../roadmap/roadmap.md) with those questions.
- A members-only or private host still turns visitors away: they are not its members.
- Fairness between busy and quiet venues is each host's number; nothing balances visits given against visits taken.
