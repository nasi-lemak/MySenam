-- The venues' whole-hour staffed times, obsolete since migration 0365 put them in minutes
-- (`staffed_from_min`/`staffed_to_min`; docs/features/venue-operations.md, "Resources nobody is standing next to").
-- 0365 kept them only for a release still serving while it migrated; every release since reads and writes the
-- minutes alone, and the one serving while this runs is one of them, so nothing reads these.
ALTER TABLE venues DROP COLUMN IF EXISTS staffed_from;
ALTER TABLE venues DROP COLUMN IF EXISTS staffed_to;
