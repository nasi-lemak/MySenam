# ADR 0115: Changed benefits apply to an automatic renewal only after seven days' notice, and what decided each renewal is kept

- **Status:** current, decided 2026-12-15 by the owner (decision D13 of the
  [refinement round](../../audits/refinement-2026-12-15.md#owner-decisions)); built in migration 0505. Amends
  [ADR 0071](0071-a-membership-keeps-the-benefits-it-was-sold-with.md)'s rule that a renewal takes the plan as it is
  then. What members read is [where a renewal stands](../../features/pricing.md#where-a-renewal-stands); the remaining
  restrictions are B169 and B224 in [known limitations](../../roadmap/known-limitations.md#booking-and-availability-b).
  This is product policy, not a finding that it meets consumer law: that is
  [L17](../../operations/legal-review-packet-2026-11-08.md#l17-automatic-renewal-and-changed-membership-benefits),
  for a lawyer.
- **Context:** a term keeps the benefits it was sold with (ADR 0071), but a membership that renews by itself took the
  plan's benefits as they were when the charge came in, so a venue could change what the next term gives days before
  the card was charged, and the member learned of it after paying. The reminder of 12 December 2026 told the member,
  with no minimum notice. The integration built a seven-day rule as a default (B169); the email and account page said
  only that changed benefits "apply only after seven days' notice", which a member could not apply to their own case.
  And nothing kept what a member was told: the outbox deletes a sent email after 90 days and its key holds only a hash.

## Decision

- **Seven days, for every change.** The next term of an automatic renewal takes the plan's changed benefits only where
  the latest renewal email sent to the account before the provider's time of payment named exactly those benefits and
  was sent seven full days or more before the earlier of that payment and the start of the day the new term begins, in
  the venue's time. Otherwise it keeps the previous term's benefits and version. Better and worse changes count alike,
  since a mixed change cannot be called an improvement. Nothing about the charge changes: the provider charges the
  plan's price, which a plan cannot change.
- **The member is told which.** The email written before the renewal says, where the plan changed, either *From (the
  renewal day), your next term gives …; this email is your notice* (written seven days and an hour or more before that
  day begins) or that the change comes too late for this renewal and the next term keeps what this one has, and that
  they will be told again before the following renewal. It names the renewal day for *Stop renewing* and the venue's
  phone. The account page says *applies* (with the day the email was sent), *keeps* (no such email in time), or,
  before either, both outcomes and the deadline.
- **Records kept with the membership** (migration 0505): each renewal email written, under its own key, with what it
  said the next term gives, the plan and its version, whether it said the change applies, and whether and when the
  outbox sent it (`membership_renewal_notices`); and for each term a renewal's charge made, whether it took the plan's
  benefits or kept the previous ones and why, the provider's payment time, and the notice that counted or the latest one
  found, with when it was sent (`membership_renewal_terms`). The account is an id: neither table holds a name, an
  address or an amount. They are kept as long as the membership.

## Consequences

- A member whose renewal emails do not reach them keeps the old benefits term after term; a venue that wants a change
  to reach such members ends their term and sells another, as before.
- An email that says the change applies but is delivered more than an hour late is no notice; the account page then
  says the old benefits are kept (B224).
- Renewals and emails before migration 0505 have no record, and are not reconstructed.
- New purchases and renewals by hand still take the plan as it is (ADR 0071).
