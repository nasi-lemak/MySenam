ALTER TABLE play_intents ADD COLUMN match_opted_at TIMESTAMPTZ;
ALTER TABLE play_intents ADD COLUMN match_checked_at TIMESTAMPTZ;
ALTER TABLE play_intents ADD COLUMN match_consumed_at TIMESTAMPTZ;
CREATE UNIQUE INDEX play_intents_one_match_optin ON play_intents(user_id) WHERE match_opted_at IS NOT NULL;
CREATE INDEX play_intents_match_candidates ON play_intents(sport, area, play_date, minutes, match_opted_at) WHERE match_opted_at IS NOT NULL;

CREATE TABLE play_match_proposals (
  id TEXT PRIMARY KEY,
  a_intent TEXT NOT NULL REFERENCES play_intents(id) ON DELETE CASCADE,
  b_intent TEXT NOT NULL REFERENCES play_intents(id) ON DELETE CASCADE,
  venue_id BIGINT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  court_id BIGINT NOT NULL REFERENCES courts(id) ON DELETE CASCADE,
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1380),
  quoted_total NUMERIC(10,2) NOT NULL CHECK (quoted_total >= 0),
  expires_at TIMESTAMPTZ NOT NULL,
  a_accepted BOOLEAN NOT NULL DEFAULT false,
  b_accepted BOOLEAN NOT NULL DEFAULT false,
  linked_game_id BIGINT REFERENCES open_games(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (a_intent <> b_intent),
  UNIQUE (a_intent),
  UNIQUE (b_intent)
);
CREATE INDEX play_match_proposals_expiry ON play_match_proposals(expires_at);
