-- Joining a game with a friend (docs/features/matchmaking.md#joining-with-a-friend): two people, one request.
--
-- The requester's own row is an ordinary row in open_game_players. Their friend is invited by email, through the one
-- invitation path (player_invitations): the address is never looked up, and the friend accepts, and pays any share, on
-- their own. `pair_player_id` names the requester's row the invitation goes with: while that row is in the game
-- (accepted), the invitation holds the friend's place, counted with the places taken under the game's row lock, until
-- it is accepted, withdrawn, turned down or runs out (cancelled_at is then set, so the place is passed on once).
-- `pair_of` on the friend's own row, once they accept, names the requester's row: where the host decides, the two are
-- one request, accepted or declined together. Nothing here moves money or books a court.
ALTER TABLE player_invitations ADD COLUMN IF NOT EXISTS pair_player_id INTEGER REFERENCES open_game_players(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_player_invitations_pair ON player_invitations (pair_player_id) WHERE pair_player_id IS NOT NULL;
ALTER TABLE open_game_players ADD COLUMN IF NOT EXISTS pair_of INTEGER REFERENCES open_game_players(id) ON DELETE SET NULL;
