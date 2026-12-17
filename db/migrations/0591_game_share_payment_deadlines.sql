-- Dormant until the host/venue policy and player disclosure are implemented.
-- Existing games and accepted places keep their current payment terms.
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS share_payment_minutes INTEGER CHECK (share_payment_minutes BETWEEN 5 AND 1440);
ALTER TABLE open_game_players ADD COLUMN IF NOT EXISTS share_payment_deadline TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS open_game_players_share_payment_deadline
  ON open_game_players (share_payment_deadline, game_id)
  WHERE status = 'accepted' AND paid_at IS NULL AND share_payment_deadline IS NOT NULL;
