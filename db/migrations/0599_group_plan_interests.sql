-- A separate, non-binding response to the chosen date/window, not a date ballot, court claim or game place.
CREATE TABLE IF NOT EXISTS group_plan_interests (
  plan_id TEXT NOT NULL REFERENCES group_plans(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recovery_revision INTEGER NOT NULL CHECK (recovery_revision >= 0),
  expressed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (plan_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_plan_interests_user ON group_plan_interests(user_id);
