# ADR 0087: Travel visits between venues, opt-in, capped, with no money between them

- **Status:** current. The owner decided on 2026-11-20 that it is opt-in, for people on a trip, with limits so it is not
  abused, and on 2026-11-21 the figures and rules here: 50 km from home, 1 to 8 days a month with 4 offered, no money
  between venues, members-only hosts letting visitors in, private venues taking no part, and one allowance per host
  business. Migration `0352_travel_visits.sql`. How it works is in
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
  at home asks. A private venue takes no part, as host or as home: it cannot turn travel visits on, and a number it had
  counts for nothing while it is private.
- **Away from home.** The host must be at least 50 km from every branch of the home business whose place is set, and both
  the host and the venue that sold the membership must have their place set; a venue cannot turn it on without one. It is
  for somebody on a trip, not a second gym down the road.
- **Limits.** A day with a travel visit at a host's business is one visit however often, and at however many of its
  branches, they come in that day. Each visitor has one allowance per host business: the days are counted across all its
  branches in the calendar month, and the admitting branch's own number (1 to 8, 4 offered) caps them, counted under a
  lock on the business and the number. One of the host's own memberships, passes or a walk-in comes first and is
  untouched.
- **Every other check stays.** The host's own rules apply as to any admission: open, refused numbers, its waiver,
  sign-offs, capacity. Who the venue is for gives way on a members-only host only, for the travel visit: the visitor is a
  member of a venue in the arrangement, which the travel visit checks. Anybody else there still needs the host's own
  membership or a place on its list.
- **What each side sees.** The host sees the visitor as any entry (name, number) with the home venue's name; the home venue
  sees only how many visits its members made elsewhere this month, never where or who.

## Consequences

- No money moves, so no settlement, tax or licence question arises; a paid network stays a proposal in the
  [roadmap](../../roadmap/roadmap.md) with those questions.
- A members-only venue that takes part opens its door to the network's members on a trip, a few days a month; a venue that
  wants nobody but its own stays out, or is private.
- Fairness between busy and quiet venues is each host's number; nothing balances visits given against visits taken.
