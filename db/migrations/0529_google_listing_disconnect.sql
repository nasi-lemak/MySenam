-- A removal request identifies the currently linked listing, not a replacement.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS pending_google_unlink_id TEXT;
