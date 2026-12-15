-- Make It Happen: a saved request a declared adult lets compatible players propose a session on (ADR 0111). Off unless
-- turned on, request by request; turning it off, the request ending or being removed ends what it allowed.
ALTER TABLE play_intents ADD COLUMN IF NOT EXISTS proposals_opted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS play_intents_proposals ON play_intents(sport, area, play_date) WHERE proposals_opted_at IS NOT NULL;

-- A session one player proposes to another whose request is compatible by the published rules (lib/session-proposals.ts):
-- a court and time from real availability at its price then, which each must accept. Agreed, the proposer books it as
-- any booking and opens it as a private open game, inviting the other (lib/games.ts): the game is the record from then
-- on, and nothing here books, holds or charges anything.
CREATE TABLE IF NOT EXISTS session_proposals (
  id TEXT PRIMARY KEY,
  proposer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The pair, the lower account first, so one proposal per pair, activity and date holds whoever proposed.
  pair_low INTEGER NOT NULL,
  pair_high INTEGER NOT NULL,
  proposer_intent TEXT REFERENCES play_intents(id) ON DELETE SET NULL,
  invitee_intent TEXT REFERENCES play_intents(id) ON DELETE SET NULL,
  sport TEXT NOT NULL,
  area TEXT NOT NULL,
  play_date TEXT NOT NULL,
  -- The hours both are free to start in (the overlap of the two requests' windows).
  from_hour INTEGER NOT NULL CHECK (from_hour BETWEEN 0 AND 23),
  to_hour INTEGER NOT NULL CHECK (to_hour BETWEEN from_hour AND 23),
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  court_id INTEGER NOT NULL REFERENCES courts(id) ON DELETE CASCADE,
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1439),
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 30 AND 180),
  -- The court's total when proposed, its mandatory fees and lights included, and each one's half of it.
  price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  share NUMERIC(10,2) NOT NULL CHECK (share >= 0),
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'agreed', 'arranged', 'declined', 'withdrawn', 'expired', 'ended')),
  ended_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  game_id INTEGER REFERENCES open_games(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  CHECK (proposer_id <> invitee_id),
  CHECK (pair_low < pair_high)
);
-- One proposal at a time per pair, activity and date, whichever of them proposed: two proposing at once make one.
CREATE UNIQUE INDEX IF NOT EXISTS session_proposals_one_per_pair ON session_proposals(pair_low, pair_high, sport, play_date)
  WHERE status IN ('proposed', 'agreed', 'arranged');
CREATE INDEX IF NOT EXISTS session_proposals_proposer ON session_proposals(proposer_id, created_at);
CREATE INDEX IF NOT EXISTS session_proposals_invitee ON session_proposals(invitee_id, status);
CREATE INDEX IF NOT EXISTS session_proposals_expiry ON session_proposals(expires_at) WHERE status IN ('proposed', 'agreed');
