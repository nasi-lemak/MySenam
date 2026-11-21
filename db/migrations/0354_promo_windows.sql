-- Off-peak promo codes (docs/features/pricing.md#promo-codes): a code limited to certain weekdays and hours of the day.
--
-- promo_codes.days: the weekdays a booking must fall on, by the venue's business day ('1,2,3,4,5'; 0 is Sunday, as
-- venues.peak_weekend_days); NULL, any day, as every code before.
-- promo_codes.from_min / until_min: minutes of that day the booking's whole time must lie within, in the venue's
-- local time as peak hours are (an end past 1440 runs into the next morning); both NULL, all day.
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS days TEXT;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS from_min INTEGER;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS until_min INTEGER;
ALTER TABLE promo_codes DROP CONSTRAINT IF EXISTS promo_codes_window_check;
ALTER TABLE promo_codes ADD CONSTRAINT promo_codes_window_check CHECK (
  (from_min IS NULL) = (until_min IS NULL)
  AND (from_min IS NULL OR (from_min >= 0 AND from_min < 1440 AND until_min > from_min AND until_min <= from_min + 1440))
);
