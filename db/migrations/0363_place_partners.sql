-- A doubles partner with an account of their own on a box league's or a ladder's place
-- (docs/features/tournaments.md#a-partner-with-their-own-account-in-leagues-and-ladders).
--
-- entry_partners (migration 0355) held a tournament pair's partner only. The same invitation and the same place, on the
-- same rules (only keyed hashes of the link and of the address; accepted by a declared adult for themselves; one
-- accepted partner at a time; ended by either side or by the place being left), now also belong to a league player's
-- place (`league_player_id`) or a ladder player's (`ladder_player_id`): each row is for exactly one of the three.
-- Nothing already written changes: every existing row is a tournament entry's.
ALTER TABLE entry_partners ALTER COLUMN tournament_entry_id DROP NOT NULL;
ALTER TABLE entry_partners ADD COLUMN IF NOT EXISTS league_player_id INTEGER REFERENCES league_players(id) ON DELETE CASCADE;
ALTER TABLE entry_partners ADD COLUMN IF NOT EXISTS ladder_player_id INTEGER REFERENCES ladder_players(id) ON DELETE CASCADE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'entry_partners'::regclass AND conname = 'entry_partners_one_place') THEN
    ALTER TABLE entry_partners
      ADD CONSTRAINT entry_partners_one_place CHECK (num_nonnulls(tournament_entry_id, league_player_id, ladder_player_id) = 1) NOT VALID;
    ALTER TABLE entry_partners VALIDATE CONSTRAINT entry_partners_one_place;
  END IF;
END $$;

-- One accepted partner per place at a time, as for an entry.
CREATE UNIQUE INDEX IF NOT EXISTS entry_partners_one_live_league ON entry_partners(league_player_id) WHERE league_player_id IS NOT NULL AND accepted_at IS NOT NULL AND ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS entry_partners_one_live_ladder ON entry_partners(ladder_player_id) WHERE ladder_player_id IS NOT NULL AND accepted_at IS NOT NULL AND ended_at IS NULL;
