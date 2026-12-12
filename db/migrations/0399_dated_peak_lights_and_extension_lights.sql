-- Peak hours and lights from a date, and the lights in time added to a paid booking (docs/features/pricing.md#prices-from-a-date,
-- docs/features/venue-operations.md#more-time-on-a-booking; the owner's brief of 12 December 2026, items 6 and 8).
--
-- A court's rates set from a later date (`court_changes`, kind 'rates', migration 0253) may carry its own peak hours and
-- its lights fee from then too (`peak_lights`): the weekday's and the weekend's windows, each pair given together or left
-- empty for the venue's (and a sport's own window over it), and a lights fee an hour from a time of day, or none; the same
-- checks as the court's own columns (migration 0382). A set that does not carry them (`peak_lights` false, as every set
-- made before this migration) leaves them as they are: the latest set from that date or an earlier one that carries them
-- decides, else the court's own. Bookings already made keep the price they were sold at.
ALTER TABLE court_changes ADD COLUMN IF NOT EXISTS peak_lights BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE court_changes ADD COLUMN IF NOT EXISTS peak_weekday_from_min INTEGER;
ALTER TABLE court_changes ADD COLUMN IF NOT EXISTS peak_weekday_until_min INTEGER;
ALTER TABLE court_changes ADD COLUMN IF NOT EXISTS peak_weekend_from_min INTEGER;
ALTER TABLE court_changes ADD COLUMN IF NOT EXISTS peak_weekend_until_min INTEGER;
ALTER TABLE court_changes ADD COLUMN IF NOT EXISTS lights_fee NUMERIC(12,2);
ALTER TABLE court_changes ADD COLUMN IF NOT EXISTS lights_from_min INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'court_changes'::regclass AND conname = 'court_changes_peak_lights_check') THEN
    ALTER TABLE court_changes ADD CONSTRAINT court_changes_peak_lights_check CHECK (
      (peak_lights OR (peak_weekday_from_min IS NULL AND peak_weekend_from_min IS NULL AND lights_fee IS NULL))
      AND (kind = 'rates' OR NOT peak_lights)
      AND (peak_weekday_from_min IS NULL) = (peak_weekday_until_min IS NULL)
      AND (peak_weekend_from_min IS NULL) = (peak_weekend_until_min IS NULL)
      AND (peak_weekday_from_min IS NULL OR (peak_weekday_from_min BETWEEN 0 AND 1680 AND peak_weekday_until_min BETWEEN peak_weekday_from_min AND 1680))
      AND (peak_weekend_from_min IS NULL OR (peak_weekend_from_min BETWEEN 0 AND 1680 AND peak_weekend_until_min BETWEEN peak_weekend_from_min AND 1680))
      AND (lights_fee IS NULL) = (lights_from_min IS NULL)
      AND (lights_fee IS NULL OR (lights_fee > 0 AND lights_fee <= 1000 AND lights_from_min BETWEEN 0 AND 1680))
    );
  END IF;
END $$;

-- The list on the court row carries them, as it carries the rates: `peakLights` null where the set leaves them as they are.
CREATE OR REPLACE FUNCTION court_changes_list(court INTEGER) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT COALESCE(json_agg(json_build_object('id', x.id, 'kind', x.kind, 'from', x.from_date,
                                             'offPeakRate', x.off_peak_rate, 'peakRate', x.peak_rate,
                                             'memberOffPeakRate', x.member_off_peak_rate, 'memberPeakRate', x.member_peak_rate,
                                             'activities', x.activity_rates::json,
                                             'weekHours', CASE WHEN x.week_hours IS NULL THEN NULL ELSE x.week_hours::json END,
                                             'peakLights', CASE WHEN NOT x.peak_lights THEN NULL ELSE json_build_object(
                                               'weekday', CASE WHEN x.peak_weekday_from_min IS NULL THEN NULL
                                                               ELSE json_build_object('from', x.peak_weekday_from_min, 'until', x.peak_weekday_until_min) END,
                                               'weekend', CASE WHEN x.peak_weekend_from_min IS NULL THEN NULL
                                                               ELSE json_build_object('from', x.peak_weekend_from_min, 'until', x.peak_weekend_until_min) END,
                                               'lights', CASE WHEN x.lights_fee IS NULL THEN NULL
                                                              ELSE json_build_object('perHour', x.lights_fee, 'fromMin', x.lights_from_min) END) END)
                           ORDER BY x.from_date, x.kind)::text, '[]')
    FROM court_changes x
   WHERE x.court_id = court
$$;
UPDATE courts SET dated_changes = court_changes_list(id) WHERE dated_changes <> '[]';

-- Time added to a paid booking (`booking_extensions`, migration 0360): the lights inside its amount, and from what time of
-- day they were charged, so its receipt shows them as a line of their own and the period report counts them.
ALTER TABLE booking_extensions ADD COLUMN IF NOT EXISTS lights_fee NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE booking_extensions ADD COLUMN IF NOT EXISTS lights_from_min INTEGER;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'booking_extensions'::regclass AND conname = 'booking_extensions_lights_check') THEN
    ALTER TABLE booking_extensions ADD CONSTRAINT booking_extensions_lights_check CHECK (lights_fee >= 0 AND lights_fee <= amount);
  END IF;
END $$;
