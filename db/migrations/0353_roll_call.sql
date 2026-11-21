-- Roll call for a group's games (ADR 0089; docs/features/matchmaking.md#roll-call-for-a-groups-games): a game, or a
-- weekly game, tied to one of the host's community groups, whose members are each invited to it and answer in or out.
--
-- game_series.group_id: the group a weekly game invites each week; NULL, nobody is invited by itself (as before).
ALTER TABLE game_series ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES community_groups(id) ON DELETE SET NULL;

-- open_games.roll_call_group_id: the group this game's roll call goes to; roll_call_at: when it went (NULL: not yet).
-- A weekly game's dates are opened weeks ahead and each one's roll call goes out only once it is near.
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS roll_call_group_id INTEGER REFERENCES community_groups(id) ON DELETE SET NULL;
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS roll_call_at TEXT;
CREATE INDEX IF NOT EXISTS open_games_roll_call_due ON open_games(id) WHERE roll_call_group_id IS NOT NULL AND roll_call_at IS NULL;

-- open_game_players.roll_call: invited by a roll call (not counted against the host's daily invitations), the only
-- invitation that out may be changed to in after all.
ALTER TABLE open_game_players ADD COLUMN IF NOT EXISTS roll_call BOOLEAN NOT NULL DEFAULT FALSE;
