-- B165: the lighting threshold is part of the price accepted when booked,
-- not the court's present configuration. Unknown legacy values remain NULL:
-- today's court settings cannot establish what applied to an earlier sale.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS lights_from_min INTEGER;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'bookings'::regclass AND conname = 'bookings_lights_from_min_check') THEN
    ALTER TABLE bookings ADD CONSTRAINT bookings_lights_from_min_check
      CHECK (lights_from_min IS NULL OR lights_from_min BETWEEN 0 AND 1680);
  END IF;
END $$;
