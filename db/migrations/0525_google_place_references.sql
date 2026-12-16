-- Only the opaque identifier, never Google prediction text or coordinates.
ALTER TABLE venue_applications ADD COLUMN IF NOT EXISTS google_place_id TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS google_place_id TEXT;
