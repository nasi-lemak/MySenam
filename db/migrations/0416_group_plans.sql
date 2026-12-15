CREATE TABLE IF NOT EXISTS group_plans (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  choices TEXT NOT NULL,
  dates TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS group_plans_expiry ON group_plans(expires_at);

CREATE TABLE IF NOT EXISTS group_plan_votes (
  plan_id TEXT NOT NULL REFERENCES group_plans(id) ON DELETE CASCADE,
  voter_key TEXT NOT NULL,
  option_index INTEGER NOT NULL CHECK (option_index BETWEEN 0 AND 2),
  PRIMARY KEY (plan_id, voter_key)
);
