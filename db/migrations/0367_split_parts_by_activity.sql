-- A booking can be split ten ways, or as many as its activity's game takes (futsal 14, football 22), never more than
-- thirty (lib/court-activities.ts `mostSplitParts`, MOST_GAME_PLAYERS). The application checks the activity's own
-- limit; the database keeps the bound. Widening only: every split already held stays within it.
ALTER TABLE booking_splits DROP CONSTRAINT IF EXISTS booking_splits_parts_check;
ALTER TABLE booking_splits ADD CONSTRAINT booking_splits_parts_check CHECK (parts BETWEEN 2 AND 30);
