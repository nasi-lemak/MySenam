-- A venue's close-down (ADR 0093; lib/venue-closedown.ts; docs/product/marketplace.md#closing-a-venue-for-good).
--
-- `venues.closed_at`: the venue's closing date (YYYY-MM-DD, the venue's own date), its last day open, set when the platform owner
-- starts a close-down. From then the venue sells nothing new (no bookings, sign-ups, memberships, passes, entries or credit) and
-- its storefront says it is closing; bookings up to that date stand. `closing_since`, `closing_by` and `closing_reason` say when,
-- by whom and why it was started; `closing_told_at` that its customers were emailed (once).
ALTER TABLE venues ADD COLUMN IF NOT EXISTS closed_at TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS closing_since TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS closing_by TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS closing_reason TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS closing_told_at TEXT;
-- When something of the close-down was first settled (a line settled by its action, credit recorded refunded, a line marked):
-- from then it can no longer be called off, since what was settled cannot be put back.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS closing_settled_at TEXT;
-- Marked closed by the platform owner after the closing date, once every liability was settled or marked settled with a reason:
-- the venue shows customers a plain "this venue has closed" page, and credit, passes and memberships there no longer keep a
-- customer's account from being erased. Its records are kept for the retention period as any venue's are.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS closed_marked_at TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS closed_marked_by TEXT;
-- A venue's manager asking the platform owner to close it (shown to the owner; the owner starts it).
ALTER TABLE venues ADD COLUMN IF NOT EXISTS close_requested_at TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS close_requested_by TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS close_request_note TEXT;

-- A liability line of a close-down the platform owner marked settled with a reason (settled outside the app, or nothing to be
-- done): the line itself is read from the tables that hold it (bookings, wallet_entries, passes, memberships, tournament_entries,
-- league_places, online_payments, counter_refunds_owed, counter_fee_refunds_owed, venue_invoices), never copied here.
CREATE TABLE IF NOT EXISTS venue_close_settled (
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  line TEXT NOT NULL CHECK (line IN ('bookings', 'credit', 'passes', 'memberships', 'entries', 'refunds', 'invoices')),
  reason TEXT NOT NULL,
  by_name TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT datetime('now'),
  PRIMARY KEY (venue_id, line)
);
