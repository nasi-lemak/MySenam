CREATE TABLE IF NOT EXISTS group_plan_payment_shares (
  plan_id TEXT PRIMARY KEY REFERENCES group_plans(id) ON DELETE CASCADE,
  recovery_revision INTEGER NOT NULL CHECK (recovery_revision >= 0),
  split_id BIGINT NOT NULL REFERENCES booking_splits(id) ON DELETE CASCADE
);
