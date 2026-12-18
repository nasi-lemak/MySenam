-- Advisory host targets only; no job or trigger closes or cancels a game.
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS recruitment_min_players INTEGER CHECK (recruitment_min_players >= 2);
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS recruitment_min_paid INTEGER CHECK (recruitment_min_paid >= 0);
ALTER TABLE open_games DROP CONSTRAINT IF EXISTS game_recruitment_targets_pair;
ALTER TABLE open_games ADD CONSTRAINT game_recruitment_targets_pair CHECK (
  (recruitment_min_players IS NULL AND recruitment_min_paid IS NULL)
  OR (recruitment_min_players IS NOT NULL AND recruitment_min_paid IS NOT NULL)
);
