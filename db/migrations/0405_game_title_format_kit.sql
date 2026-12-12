-- A game's title, format and what to bring (docs/features/matchmaking.md#a-games-title-format-and-what-to-bring;
-- lib/game-details.ts). Each is optional and the host's own word: no game has to have any, and a game opened before
-- them has none and shows as before.
--
-- title: a short name the host gives it ("Friday night casual badminton"), one line, checked for contact details as a
-- note is (lib/messages.ts contactDetail). format: one of the formats the game's activity offers (singles, doubles, a
-- friendly rotation, half court...), as data in lib/game-details.ts and the activity catalogue, never a column per
-- sport. equipment: what to bring or what is there (bring your own racket, shuttlecocks provided...), from the same
-- data. The values are checked by the app against the activity's own list, so a list can grow without a migration.
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS title TEXT CHECK (char_length(title) BETWEEN 1 AND 80);
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS format TEXT CHECK (char_length(format) BETWEEN 1 AND 40);
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS equipment TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(equipment) <= 12);
