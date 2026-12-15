-- B163: every name has at most one owner at each venue it covers, including
-- withdrawn and expired codes (the existing application does not reuse names).
CREATE TABLE IF NOT EXISTS promo_venue_names (
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  promo_id INTEGER NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
  PRIMARY KEY (venue_id, code)
);
CREATE INDEX IF NOT EXISTS idx_promo_venue_names_promo ON promo_venue_names(promo_id);

-- Names that already overlap (two managers racing before this table existed)
-- are not refused, which would stop the upgrade: each venue's name goes to the
-- code that venue already resolves it to (`getPromoCode`: its own code first,
-- then the oldest), so no booking or quote changes which code it finds.
INSERT INTO promo_venue_names (venue_id, code, promo_id)
SELECT DISTINCT ON (venue_id, code) venue_id, code, promo_id
  FROM (SELECT venue_id, upper(trim(code)) AS code, id AS promo_id, 0 AS rank FROM promo_codes
        UNION ALL
        SELECT b.venue_id, upper(trim(p.code)), p.id, 1
          FROM promo_code_branches b JOIN promo_codes p ON p.id = b.promo_id) named
 ORDER BY venue_id, code, rank, promo_id
ON CONFLICT DO NOTHING;

-- The owner and any branches reserve names in the same transaction as the
-- code. A unique-index conflict rolls back the entire creation, not just one
-- branch. The triggers also protect older app writers during deployment.
CREATE OR REPLACE FUNCTION promo_name_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.code IS NOT DISTINCT FROM OLD.code AND NEW.venue_id IS NOT DISTINCT FROM OLD.venue_id THEN
      RETURN NEW;
    END IF;
    -- Identity is immutable in the existing admin workflow; allowing a
    -- change here would change the meaning of historical promo uses.
    RAISE EXCEPTION 'Promo code identity is immutable' USING ERRCODE = '23514';
  END IF;
  INSERT INTO promo_venue_names(venue_id, code, promo_id)
    VALUES (NEW.venue_id, upper(trim(NEW.code)), NEW.id);
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS promo_name_owner_insert ON promo_codes;
CREATE TRIGGER promo_name_owner_insert AFTER INSERT ON promo_codes
  FOR EACH ROW EXECUTE FUNCTION promo_name_owner();
DROP TRIGGER IF EXISTS promo_name_owner_update ON promo_codes;
CREATE TRIGGER promo_name_owner_update BEFORE UPDATE OF code, venue_id ON promo_codes
  FOR EACH ROW EXECUTE FUNCTION promo_name_owner();

CREATE OR REPLACE FUNCTION promo_name_branch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
    DELETE FROM promo_venue_names WHERE venue_id = OLD.venue_id AND promo_id = OLD.promo_id;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
  INSERT INTO promo_venue_names(venue_id, code, promo_id)
    SELECT NEW.venue_id, upper(trim(code)), id FROM promo_codes WHERE id = NEW.promo_id;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS promo_name_branch_changed ON promo_code_branches;
CREATE TRIGGER promo_name_branch_changed AFTER INSERT OR DELETE OR UPDATE ON promo_code_branches
  FOR EACH ROW EXECUTE FUNCTION promo_name_branch();
