-- A player row is reused after leaving; an old checkout must never pay a new place.
ALTER TABLE open_game_players ADD COLUMN IF NOT EXISTS share_generation INTEGER NOT NULL DEFAULT 1 CHECK (share_generation > 0);
-- NULL is an unfenced legacy checkout; it must not be reused or applied to a place.
-- Existing paid rows retain their historical accounting.
ALTER TABLE online_payments ADD COLUMN IF NOT EXISTS game_share_generation INTEGER CHECK (game_share_generation > 0);

-- All paths into an accepted place (host decision, direct join, invitation, friend,
-- waitlist offer and future expiry/rejoin flows) use the same generation rule.
CREATE OR REPLACE FUNCTION bump_game_share_generation() RETURNS trigger AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM 'accepted' AND NEW.status = 'accepted' THEN
    NEW.share_generation := OLD.share_generation + 1;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS game_share_generation_on_accept ON open_game_players;
DROP TRIGGER IF EXISTS game_share_generation_on_accept ON open_game_players;
CREATE TRIGGER game_share_generation_on_accept
BEFORE UPDATE OF status ON open_game_players
FOR EACH ROW EXECUTE FUNCTION bump_game_share_generation();
