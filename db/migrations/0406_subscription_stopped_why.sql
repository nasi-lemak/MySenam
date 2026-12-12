-- Why a membership's automatic renewal stopped (the owner's brief of 12 December 2026, item 13;
-- docs/features/pricing.md#renewing-automatically; lib/membership-renewals.ts): so the member is told the difference
-- between a renewal they stopped, one the venue stopped, and one that stopped because the card kept failing.
--
-- `member`: *Stop renewing*. `venue`: the venue cancelled the membership, or closed down. `bought_nothing`: a charge
-- that bought nothing (owed back). `disputed`: the payment was disputed. `gateway`: ended at the gateway for another
-- or unknown reason (cancelled there). `payment_failed`: the gateway ended it after its payments kept failing.
-- NULL: stopped before this column, or still running. No names, no money.
ALTER TABLE membership_subscriptions ADD COLUMN IF NOT EXISTS stopped_why TEXT
  CHECK (stopped_why IN ('member', 'venue', 'bought_nothing', 'disputed', 'gateway', 'payment_failed'));
