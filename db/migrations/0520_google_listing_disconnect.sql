-- A removal request identifies the currently linked listing, not a replacement.
ALTER TABLE venues ADD COLUMN pending_google_unlink_id TEXT;
