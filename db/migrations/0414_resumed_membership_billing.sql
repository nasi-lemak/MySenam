-- B168: the term's expiry is not the provider's billing cycle after a pause.
-- Null next_billing_at after resume means the provider did not supply a reliable date.
ALTER TABLE membership_subscriptions ADD COLUMN IF NOT EXISTS resumed_at TEXT;
ALTER TABLE membership_subscriptions ADD COLUMN IF NOT EXISTS next_billing_at TIMESTAMPTZ;
