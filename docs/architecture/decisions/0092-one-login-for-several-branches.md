# ADR 0092: One login for somebody who works at several branches of one business, with a role at each

- **Status:** current, decided 23 November 2026 by the team, the owner having delegated it. How it works is in
  [tenancy](../tenancy.md#one-login-for-several-branches); what was checked is in
  [security](../security.md#one-login-for-several-branches).
- **Context:** a staff account was one of three shapes: branch staff of one venue with one role (manager or front desk),
  a business manager of every branch of one business, or a platform owner. Somebody who works the desk at one branch and
  manages another needed two logins (two addresses, two passwords, two authenticators), or a business-level account that
  made them a manager everywhere. The persona review of 22 November 2026 found it. Every access check read one venue
  and one role per account (`admins.venue_id`, `admins.role`), so a second branch could not be added without deciding
  how every check reads the role.
- **Decision:**
  - **Shape.** A branch account may hold more than one branch of the *same* business, each with its own role
    (`admin_branches`, migration 0383). The two shapes before keep working unchanged: an account of one branch (one row)
    and a business-level account (no rows; a manager of every branch). `admins.venue_id` and `admins.role` stay, as the
    account's home branch and its role there, kept in step with its row by a trigger, so every check that tells branch
    staff from an owner reads as before. A branch of another business is refused by the library and by the database.
  - **One function for the role at a venue.** `roleAt(admin, venueId)` in `src/lib/admin-auth.ts` answers the role held
    at that venue, or none; `staff_venue_roles` (a view over the same rows) answers it for SQL (alerts, counts,
    credential owners). Nothing reads "the account's role" for a decision at a venue.
  - **A session works at one branch.** An account holding several chooses on the dashboard which branch it works at
    (`POST /api/admin/auth/branch`), kept for the session (`admin_sessions.branch_venue_id`). Every request of that
    session is read as an account of that one branch with the role held there (`atBranch`): `venueIds` is that branch
    and `role` the role there, so `requireAdmin`'s `MANAGER_ONLY`, `denyVenue` and every route's own checks apply
    unchanged. Until it has chosen, every admin route but signing in, out and choosing answers `409 BRANCH_REQUIRED`.
    Read as a whole (the consent page of an AI assistant, pages outside the admin routes), the account reaches its
    branches with the lowest of its roles, never more than it holds at any of them.
  - **Managed by** a business manager or the platform owner under *Branches & staff*: give another branch with a role,
    change the role at one, take one off (never the last). A branch manager manages none of it, even at their own
    branch, since the account reaches past it.
  - **Taken off at once.** The branches are read on every request, so a branch taken off is out of reach at the next one.
  - **Credentials** owned by a person follow their role at the key's venue (ADR 0064): a manager at B, front desk at A
    holds keys and webhook addresses at B only; made front desk at B, or B taken off, theirs at B stop and are logged.
  - **The activity log** records the role each entry was done with (`staff_actions.acting_role`).
  - **Everything else that asks** reads the role at the venue concerned: approving a safety assessment and recording
    a sign-off, the "verified by" role in a person's export, who works where (`staff_venue_roles`, limited to the home
    business by migration 0384). A new address waiting for an account is withdrawn when it is given more, and accepting
    one asks again whether its inviter may still manage the account.
  - **Two-factor** rules apply as they do for the account's highest role: a manager anywhere is a manager for
    `MYSENAM_STAFF_2FA=managers`, whichever branch it works at.
- **Consequences:** an account working at several branches sees one at a time; seeing two side by side needs a business
  manager. Every route was swept for such an account (`tests/staff-branches.test.ts`). Branches of two businesses in one
  login are not offered. What is left is in [known limitations](../../roadmap/known-limitations.md#one-login-for-several-branches).
