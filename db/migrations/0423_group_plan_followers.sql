CREATE TABLE IF NOT EXISTS group_plan_followers (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES group_plans(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_state TEXT NOT NULL,
  notice_version INTEGER NOT NULL DEFAULT 0 CHECK (notice_version >= 0),
  followed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_plan_followers_user ON group_plan_followers(user_id);
