# Group-plan change notifications

A friend or organiser who holds a plan link may explicitly choose email updates for their own signed-in account. The email must already be confirmed. Anonymous voting is unchanged and never subscribes anybody. No contact-list imports, invites, SMS or WhatsApp are sent.

The account's Followed plans page lists its active subscriptions and opens the current plan, where updates can be turned off. A subscription expires with the original plan (normally seven days), including after recovery. At most 20 active follows per account and 100 followers per plan, plus the existing per-account API rate limit.

The outbox's minute-throttled reminder step compares a minimal fingerprint of plan revision, poll closure/selection, linkage and exact live booking status. Date selection, first confirmation, loss of confirmation (including cancellation or moves), fresh polling and replacement confirmation cause an update. Votes, tentative proposals, payment sharing and ordinary passage of time do not. Several changes between observations coalesce; this is a current-state notification, not an event log or real-time push service.

Messages are generic, in the account locale, with a link to the sign-in-protected /my-plans page. No plan token, booking code, venue or payer identity, or recipient information appears in shared plan data or email text. The existing programme outbox retains and retries messages subject to ordinary recipient caps and delivery rules. The subscription baseline and deduplication key are committed with the outbox record; a repeat sweep does not queue the same observed change. Before sending, the outbox checks the live subscription, verified email, plan expiry, latest state and notice version. Older queued notices are superseded by newer changes. A send already in flight cannot be recalled.

The subscription row is removed when the user unfollows, the account is deleted or the plan is pruned. Account privacy export includes active subscriptions without link tokens. The existing message retention policy applies to notification history. No booking, payment or calendar data is changed. Emails are not a substitute for checking the current shared plan.

Implementation uses the existing outbox tick, not a new scheduler. Delivery timing depends on that tick and the configured email transport; live delivery, runtime tests and browser checks remain to be verified.
