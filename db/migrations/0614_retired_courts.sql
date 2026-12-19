-- A court taken off sale for good (lib/court-retirement.ts, ADR 0118): `retired_at` is when a manager retired it, NULL
-- while it is on sale. Nothing about it is deleted: its bookings, receipts, payments and history keep naming it, and
-- *Bring back* sets it to NULL again. A court is retired only with nothing upcoming on it, so the date is also the day
-- from which the staff schedule leaves it out.
ALTER TABLE courts ADD COLUMN IF NOT EXISTS retired_at TEXT;

-- The database refuses anything new that would hold a retired court's time for a customer (a booking, a waiting-list
-- offer, a class, a proposed move, an approval's or a recruitment's hold), however it was written: the check in
-- lib/store.ts refuses it first with words, and this catches a booking that read the court just before it was retired
-- and wrote its claim just after. A block or an outage, the venue's own, is still let through.
CREATE OR REPLACE FUNCTION refuse_claim_on_retired_court() RETURNS trigger AS $$
BEGIN
  IF NEW.kind NOT IN ('block', 'outage') AND EXISTS (SELECT 1 FROM courts WHERE id = NEW.court_id AND retired_at IS NOT NULL) THEN
    RAISE EXCEPTION 'COURT_RETIRED: court % is retired', NEW.court_id USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS claims_not_on_retired_court ON claims;
CREATE TRIGGER claims_not_on_retired_court
BEFORE INSERT ON claims
FOR EACH ROW EXECUTE FUNCTION refuse_claim_on_retired_court();
