-- Peak hours per court, and a lights fee (docs/features/pricing.md#a-courts-own-peak-hours and #lights; the team's
-- decisions of 23 November 2026, delegated by the owner).
--
-- A court may keep its own peak windows over the venue's (`venues.peak_weekday_from_min` and the rest): the weekday's
-- and the weekend's, each a from and an until in minutes of the business day, each pair set together or left empty
-- (NULL: the venue's, and any sport's own window over it). Holidays are the venue's, priced as the weekend.
ALTER TABLE courts ADD COLUMN IF NOT EXISTS peak_weekday_from_min INTEGER;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS peak_weekday_until_min INTEGER;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS peak_weekend_from_min INTEGER;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS peak_weekend_until_min INTEGER;

-- A lights fee: so much an hour (`lights_fee`) for the part of a booking at or after a time of day (`lights_from_min`),
-- for the booking whatever the number of players, shown as its own line. Both or neither.
ALTER TABLE courts ADD COLUMN IF NOT EXISTS lights_fee NUMERIC(12,2);
ALTER TABLE courts ADD COLUMN IF NOT EXISTS lights_from_min INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'courts'::regclass AND conname = 'courts_own_peak_check') THEN
    ALTER TABLE courts ADD CONSTRAINT courts_own_peak_check CHECK (
      (peak_weekday_from_min IS NULL) = (peak_weekday_until_min IS NULL)
      AND (peak_weekend_from_min IS NULL) = (peak_weekend_until_min IS NULL)
      AND (peak_weekday_from_min IS NULL OR (peak_weekday_from_min BETWEEN 0 AND 1680 AND peak_weekday_until_min BETWEEN peak_weekday_from_min AND 1680))
      AND (peak_weekend_from_min IS NULL OR (peak_weekend_from_min BETWEEN 0 AND 1680 AND peak_weekend_until_min BETWEEN peak_weekend_from_min AND 1680))
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'courts'::regclass AND conname = 'courts_lights_check') THEN
    ALTER TABLE courts ADD CONSTRAINT courts_lights_check CHECK (
      (lights_fee IS NULL) = (lights_from_min IS NULL)
      AND (lights_fee IS NULL OR (lights_fee > 0 AND lights_fee <= 1000 AND lights_from_min BETWEEN 0 AND 1680))
    );
  END IF;
END $$;

-- What a booking's lights came to when it was sold, inside its `total_price` (as `fee_amount` holds its setup and
-- cleanup fees): its own line on the receipt and in the reports, never discounted by a code, a concession or a
-- member's price, and given back with the booking as the rest of its price is.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS lights_fee NUMERIC(12,2) NOT NULL DEFAULT 0;
