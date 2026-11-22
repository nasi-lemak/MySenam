-- Staffed times to the minute (docs/features/venue-operations.md, "Resources nobody is standing next to"): a desk that
-- shuts at 21:30 is entered as 21:30, not 21:00 or 22:00. `staffed_from_min`/`staffed_to_min` are minutes of the
-- venue's business day (past 1440 is after midnight, up to 1680, 4 AM), read exactly as the whole hours they replace:
-- NULL for both means always staffed, equal values never staffed, a start after the end a window across midnight.
-- Every venue's whole hours are carried over times 60, so no venue's door changes. Running it again changes nothing.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS staffed_from_min INTEGER;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS staffed_to_min INTEGER;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'venues' AND column_name = 'staffed_from') THEN
    UPDATE venues SET staffed_from_min = staffed_from * 60, staffed_to_min = staffed_to * 60;
    ALTER TABLE venues DROP COLUMN staffed_from;
    ALTER TABLE venues DROP COLUMN staffed_to;
  END IF;
END $$;

-- Both ends or neither, within the business day: checked for every row written from now on (NOT VALID leaves a row the
-- old code could not have written, should one exist, to be put right rather than stop the migration).
ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_staffed_minutes_check;
ALTER TABLE venues ADD CONSTRAINT venues_staffed_minutes_check CHECK (
  (staffed_from_min IS NULL) = (staffed_to_min IS NULL)
  AND (staffed_from_min IS NULL OR (staffed_from_min BETWEEN 0 AND 1680 AND staffed_to_min BETWEEN 0 AND 1680))
) NOT VALID;
