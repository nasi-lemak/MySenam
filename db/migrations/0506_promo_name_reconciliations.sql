-- What migration 0413 settled where two promo codes already shared a name at one venue (B163, B223; the owner's
-- decision D15 of 15 December 2026; docs/features/pricing.md#promo-codes; lib/promo-names.ts).
--
-- 0413 gave each venue's name to the code that venue already resolved it to (`getPromoCode`: the venue's own code
-- first, then the oldest) and changed nothing else: the other code still names that venue (`promo_code_branches`),
-- keeps its uses and its other venues, and is simply not the one a customer typing the name is given there. 0413 wrote
-- down none of it. Every such pair is still identifiable from the data: a code covering a venue (its own, or a branch
-- it names) whose name at that venue is held by another code. Nothing here changes which code a customer is given.
--
-- 1. The names themselves, once more by 0413's rule (B223): a name freed when a branch was taken off the code that
--    held it goes back to the code that branch resolves it to, and a name a later code took there since is handed to
--    that one too. Only the reservation (`promo_venue_names`) is written; no code, branch, use or booking.
WITH named AS (
  SELECT venue_id, upper(trim(code)) AS code, id AS promo_id, 0 AS rank FROM promo_codes
  UNION ALL
  SELECT b.venue_id, upper(trim(p.code)), p.id, 1 FROM promo_code_branches b JOIN promo_codes p ON p.id = b.promo_id
), resolved AS (
  SELECT DISTINCT ON (venue_id, code) venue_id, code, promo_id FROM named ORDER BY venue_id, code, rank, promo_id
)
UPDATE promo_venue_names n SET promo_id = r.promo_id
  FROM resolved r
 WHERE n.venue_id = r.venue_id AND n.code = r.code AND n.promo_id <> r.promo_id;

INSERT INTO promo_venue_names (venue_id, code, promo_id)
SELECT DISTINCT ON (venue_id, code) venue_id, code, promo_id
  FROM (SELECT venue_id, upper(trim(code)) AS code, id AS promo_id, 0 AS rank FROM promo_codes
        UNION ALL
        SELECT b.venue_id, upper(trim(p.code)), p.id, 1
          FROM promo_code_branches b JOIN promo_codes p ON p.id = b.promo_id) named
 ORDER BY venue_id, code, rank, promo_id
ON CONFLICT DO NOTHING;

-- 2. promo_name_reconciliations: one row for each code set aside at a venue, recorded by this migration only: the venue,
--    the name in capitals, the code that keeps it there (`kept_promo_id`), the one set aside there
--    (`set_aside_promo_id`), and how many bookings at that venue had used the set-aside code by then
--    (`set_aside_uses`), which keep the discount they were given. Staff see each one still in force beside the code
--    (`GET /api/admin/promos`, `setAside`). Re-running it records nothing twice.
CREATE TABLE IF NOT EXISTS promo_name_reconciliations (
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  kept_promo_id INTEGER NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
  set_aside_promo_id INTEGER NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
  set_aside_uses INTEGER NOT NULL DEFAULT 0,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (venue_id, set_aside_promo_id)
);
CREATE INDEX IF NOT EXISTS idx_promo_name_reconciliations_set_aside ON promo_name_reconciliations (set_aside_promo_id);

INSERT INTO promo_name_reconciliations (venue_id, code, kept_promo_id, set_aside_promo_id, set_aside_uses)
SELECT c.venue_id, c.code, n.promo_id, c.promo_id,
       (SELECT COUNT(*) FROM promo_uses u
          JOIN bookings b ON b.id = u.booking_id
          JOIN courts ct ON ct.id = b.court_id
         WHERE u.promo_id = c.promo_id AND ct.venue_id = c.venue_id)
  FROM (SELECT p.venue_id, upper(trim(p.code)) AS code, p.id AS promo_id FROM promo_codes p
        UNION
        SELECT b.venue_id, upper(trim(p.code)), p.id FROM promo_code_branches b JOIN promo_codes p ON p.id = b.promo_id) c
  JOIN promo_venue_names n ON n.venue_id = c.venue_id AND n.code = c.code AND n.promo_id <> c.promo_id
ON CONFLICT DO NOTHING;

-- 3. B223: taking a branch off the code that holds its name freed the name there, though another code still covering
--    that branch is the one a customer is then given (`getPromoCode`), so a third code could take the name again. The
--    name now passes, in the same statement, to the code that branch resolves it to (its own code first, then the
--    oldest), where one still covers it. Adding a branch is unchanged: a name held by another code there is refused.
CREATE OR REPLACE FUNCTION promo_name_branch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  freed TEXT;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
    DELETE FROM promo_venue_names WHERE venue_id = OLD.venue_id AND promo_id = OLD.promo_id RETURNING code INTO freed;
    IF freed IS NOT NULL THEN
      INSERT INTO promo_venue_names (venue_id, code, promo_id)
      SELECT OLD.venue_id, freed, c.promo_id
        FROM (SELECT p.id AS promo_id, 0 AS rank FROM promo_codes p
               WHERE p.venue_id = OLD.venue_id AND upper(trim(p.code)) = freed
              UNION ALL
              SELECT p.id, 1 FROM promo_code_branches b JOIN promo_codes p ON p.id = b.promo_id
               WHERE b.venue_id = OLD.venue_id AND upper(trim(p.code)) = freed AND p.id <> OLD.promo_id) c
       ORDER BY c.rank, c.promo_id
       LIMIT 1
      ON CONFLICT DO NOTHING;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
  INSERT INTO promo_venue_names(venue_id, code, promo_id)
    SELECT NEW.venue_id, upper(trim(code)), id FROM promo_codes WHERE id = NEW.promo_id;
  RETURN NEW;
END
$$;
