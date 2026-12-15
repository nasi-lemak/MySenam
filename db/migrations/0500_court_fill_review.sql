-- Fill My Empty Courts reviewed (the owner's direction D6 of 15 December 2026, ADR 0113; lib/court-fill.ts).
--
-- A venue's own limits for its offers, inside the system's bounds (lib/court-fill-capacity.ts `FILL_BOUNDS`): the most
-- a manager may take off, the most bookings one offer is good for, and how long before its start an hour may get one.
-- No row: the system's defaults.
CREATE TABLE IF NOT EXISTS court_fill_settings (
  venue_id BIGINT PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
  max_percent INTEGER NOT NULL DEFAULT 20 CHECK (max_percent BETWEEN 5 AND 30),
  max_uses INTEGER NOT NULL DEFAULT 10 CHECK (max_uses BETWEEN 1 AND 20),
  lead_minutes INTEGER NOT NULL DEFAULT 180 CHECK (lead_minutes BETWEEN 60 AND 2880),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by BIGINT
);

-- What an offer was approved on, so that redeeming it is checked against it: its end (a booking may run 90 minutes
-- where the courts' rules ask for it), the discount, and each eligible court's price of the court time then (court id
-- to amount). Offers approved before this migration have none and are checked as any promo code is.
ALTER TABLE court_fill_offers ADD COLUMN IF NOT EXISTS end_min INTEGER;
ALTER TABLE court_fill_offers ADD COLUMN IF NOT EXISTS percent INTEGER;
ALTER TABLE court_fill_offers ADD COLUMN IF NOT EXISTS approved_prices JSONB;
ALTER TABLE court_fill_offers ADD COLUMN IF NOT EXISTS approved_by BIGINT;
ALTER TABLE court_fill_offers DROP CONSTRAINT IF EXISTS court_fill_offers_end_after_start;
ALTER TABLE court_fill_offers ADD CONSTRAINT court_fill_offers_end_after_start CHECK (end_min IS NULL OR (end_min > start_min AND end_min <= start_min + 240));
