-- Optional venue-managed arrival notes and destinations, kept together.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS arrival TEXT;
