# Group-plan payment sharing

A shared plan does not request money by default. The signed-in organiser first creates an ordinary friends' split through the existing My Booking payment controls, then explicitly chooses **Share payment link on this plan**. A visitor can open the existing split payment page and voluntarily pay their share directly to the venue through the existing gateway. The plan is not a payment ledger, an invitation, a booking credential, or a reimbursement service.

- The plan exposes only a boolean indicating an available published link; the owner also sees eligibility/consent controls. No booking code, phone, email, amount, split token or payer list is sent in the plan payload.
- The organiser is told that the destination split page shows their first name, the session and the share amount. Anyone with the plan link can follow the opt-in handoff. The existing split page and payment rules are authoritative.
- Consent records only the split ID and current plan recovery revision. No automatic consent for a different split or replacement booking. Changes to the existing split's amount or number of shares follow the ordinary split rules.
- Every handoff checks plan expiry, matching owner and booking, public venue/storefront scope, future confirmed session, payment eligibility, and the current open split with remaining shares. Opponent halves and open-game shares are not exposed through this feature.
- Stopping sharing removes discovery through the plan; it cannot revoke an existing split URL someone already copied. Cancellation/recovery stops discovery, and recovery deletes the consent record. Existing payment/refund semantics are unchanged.
- GET /api/plans/:id/payment-share returns 303 to the local split page or a uniform 404. POST accepts JSON {enabled, revision}, requires the organiser's session and current revision, and never creates a split, payment, refund or booking. Both paths are rate limited; successful handoffs are no-store, no-referrer and noindex. The destination split page also opts out of indexing and referrer transmission.

Deferred: automatic reimbursements, collection of funds by MySenam, named payer status on the shared plan, and automatic reminders. Regression assertions are included but runtime tests and browser verification are required before merging.
