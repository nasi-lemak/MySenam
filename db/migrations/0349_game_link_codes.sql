-- A short code beside each link to a game (lib/games.ts createGameLink; ADR 0080; docs/features/matchmaking.md#invitations-links-and-private-games).
--
-- A private game's way in was a link only, which is long to read out or type from a WhatsApp message. Each link now also has a
-- short code (eight characters, shown as K7Q4-MXR2) that a player types under "Join with a code" on Find a game. It is the same
-- way in as its link: it lasts as long, is withdrawn with it, and is a way to ask, not the host's yes. As for the link, only the
-- SHA-256 of the code is kept. Links made before this have no code; nothing is backfilled (their secrets are not kept).
ALTER TABLE game_links ADD COLUMN IF NOT EXISTS code_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_game_links_code ON game_links (code_hash) WHERE code_hash IS NOT NULL;
