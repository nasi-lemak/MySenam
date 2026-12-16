-- A live venue's player-facing location stays unchanged until platform-owner review.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS pending_google_place_id TEXT;
