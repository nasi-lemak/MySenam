CREATE TABLE IF NOT EXISTS play_intents (
  id TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport TEXT NOT NULL,
  area TEXT NOT NULL,
  play_date TEXT NOT NULL,
  from_hour INTEGER NOT NULL CHECK (from_hour BETWEEN 0 AND 23),
  to_hour INTEGER NOT NULL CHECK (to_hour BETWEEN from_hour AND 23),
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 30 AND 180),
  people INTEGER NOT NULL CHECK (people BETWEEN 1 AND 12),
  max_share NUMERIC(10,2) CHECK (max_share >= 0),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS play_intents_user ON play_intents(user_id, expires_at);
CREATE INDEX IF NOT EXISTS play_intents_expiry ON play_intents(expires_at);
