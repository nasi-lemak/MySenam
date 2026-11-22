-- A weekly booking renewed (docs/features/booking.md#renewing-a-weekly-booking, lib/series-renewal.ts): each booking a renewal made
-- carries the code of the series it renews, so a renewed series is neither warned about nor listed as ending again. NULL for every
-- other booking, and for every booking made before this migration.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS renews_series TEXT;
CREATE INDEX IF NOT EXISTS bookings_renews_series ON bookings (UPPER(renews_series)) WHERE renews_series IS NOT NULL;
