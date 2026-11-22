-- Rotating an API key or a webhook signing secret keeps the old one working for a while (the team's decision of 22 November
-- 2026; docs/integrations/external-api.md, ADR 0064): a door or lights controller holding the old key keeps working while it is
-- changed over, and then the old one stops by itself, unless a manager stops it at once (a leaked key).
--
-- `venue_api_keys.old_key_hash`:   the SHA-256 of the key it replaced (never the key), accepted until `old_key_until`.
-- `venue_api_keys.old_prefix`:     that key's first characters, so the list can say which one still works.
-- `venue_api_keys.old_key_until`:  when the old key stops ('YYYY-MM-DD HH:MM:SS', UTC, as every timestamp here).
-- `webhook_endpoints.old_secret`:  the signing secret it replaced, sealed like the secret (lib/secrets.ts); deliveries carry a
--                                  second signature made with it until `old_secret_until`.
--
-- All null for a key or an address never rotated, or rotated with the old one stopped at once: nothing changes for them.
ALTER TABLE venue_api_keys ADD COLUMN IF NOT EXISTS old_key_hash TEXT;
ALTER TABLE venue_api_keys ADD COLUMN IF NOT EXISTS old_prefix TEXT;
ALTER TABLE venue_api_keys ADD COLUMN IF NOT EXISTS old_key_until TEXT;
CREATE INDEX IF NOT EXISTS venue_api_keys_old_hash ON venue_api_keys (old_key_hash) WHERE old_key_hash IS NOT NULL;

ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS old_secret TEXT;
ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS old_secret_until TEXT;
