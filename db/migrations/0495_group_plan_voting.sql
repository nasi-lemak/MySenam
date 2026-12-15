-- A group plan's voting mode (docs/features/group-planning.md#voting, ADR 0112): casual, the default, one ballot per
-- browser with no account; verified, chosen by the organiser, one ballot per signed-in account with a confirmed email.
-- Every plan made before this migration is casual, as it always was; its ballots are kept as they are.
ALTER TABLE group_plans ADD COLUMN IF NOT EXISTS voting TEXT NOT NULL DEFAULT 'casual';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'group_plans'::regclass AND conname = 'group_plans_voting_check') THEN
    ALTER TABLE group_plans ADD CONSTRAINT group_plans_voting_check CHECK (voting IN ('casual', 'verified'));
  END IF;
END $$;

-- A verified ballot names the account that cast it, so it is one per account on any browser, goes when the account is
-- closed, and is in the account's own export. A casual ballot has none.
ALTER TABLE group_plan_votes ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS group_plan_votes_account ON group_plan_votes(plan_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS group_plan_votes_user ON group_plan_votes(user_id) WHERE user_id IS NOT NULL;
