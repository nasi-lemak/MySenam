-- A venue's online-payment account as it was before the venue replaced its
-- keys, connected another gateway or removed it (lib/payments.ts
-- `savePaymentSettings`, `removePaymentSettings`; known limitation M32): kept
-- for seven days, so a page opened with it, paid in the venue's own gateway
-- account, is still checked with the keys it was opened with and recorded
-- (`accountForBill`). The keys stay sealed at rest, as the live account's are.
-- A venue that says its old keys may have leaked keeps none: payments on pages
-- opened with them are then recorded by hand from the gateway's own record.
-- `in_force_from` is when that account was saved; `retired_at` when it was
-- replaced or removed; past `keep_until` it is deleted (lib/scheduler.ts).
CREATE TABLE IF NOT EXISTS retired_payment_accounts (
  id SERIAL PRIMARY KEY,
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  credentials TEXT NOT NULL,
  sandbox INTEGER NOT NULL DEFAULT 0,
  in_force_from TEXT NOT NULL,
  retired_at TEXT NOT NULL DEFAULT datetime('now'),
  keep_until TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_retired_payment_accounts_venue ON retired_payment_accounts (venue_id, retired_at);
