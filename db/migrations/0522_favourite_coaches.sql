-- Private account bookmarks, not public follower counts or coach contact access.
CREATE TABLE IF NOT EXISTS favourite_coaches (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coach_id INTEGER NOT NULL REFERENCES coaches(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, coach_id)
);
CREATE INDEX IF NOT EXISTS favourite_coaches_coach_idx ON favourite_coaches(coach_id);
