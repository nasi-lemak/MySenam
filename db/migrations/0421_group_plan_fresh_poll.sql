ALTER TABLE group_plans ADD COLUMN IF NOT EXISTS poll_revision INTEGER NOT NULL DEFAULT 0 CHECK (poll_revision >= 0 AND poll_revision <= recovery_revision);

CREATE TABLE IF NOT EXISTS group_plan_poll_history (
  plan_id TEXT NOT NULL REFERENCES group_plans(id) ON DELETE CASCADE,
  poll_revision INTEGER NOT NULL CHECK (poll_revision >= 0),
  dates TEXT NOT NULL,
  vote_totals TEXT NOT NULL,
  selected_option INTEGER CHECK (selected_option BETWEEN 0 AND 2),
  PRIMARY KEY (plan_id, poll_revision)
);
