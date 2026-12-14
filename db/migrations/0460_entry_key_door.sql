-- A key for a door or turnstile may be bound to one door (ADR 0090, lib/api-keys.ts, lib/entry-devices.ts): it then answers
-- for that court or resource only, whatever door a request names, so a key copied from one reader cannot let anybody in
-- through another. NULL is the venue-wide key every entry key was before. Only an entry key has a door.
ALTER TABLE venue_api_keys ADD COLUMN IF NOT EXISTS entry_court_id INTEGER REFERENCES courts(id) ON DELETE CASCADE;
ALTER TABLE venue_api_keys DROP CONSTRAINT IF EXISTS venue_api_keys_entry_court_scope;
ALTER TABLE venue_api_keys ADD CONSTRAINT venue_api_keys_entry_court_scope CHECK (entry_court_id IS NULL OR scope = 'entry');
