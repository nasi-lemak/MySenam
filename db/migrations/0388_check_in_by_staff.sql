-- Who checked a booking in at the desk, and how they verified it (ADR 0097, docs/features/venue-operations.md,
-- "Scanning a customer's QR code"): the member of staff (kept by name too, as the confirmation is, so the record
-- survives their account) and, for a check-in or confirmation made from *Scan to check in*, whether they scanned the
-- customer's QR code (`scan`) or typed the booking code (`code`). Null on rows from before, on the desk's other buttons
-- (`checked_in_by_*` is kept for those from now on) and on the customer's own arrivals, which are `source` 'self',
-- 'door' or 'device' and stay unverified until staff confirm them.
ALTER TABLE check_ins ADD COLUMN IF NOT EXISTS checked_in_by_admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL;
ALTER TABLE check_ins ADD COLUMN IF NOT EXISTS checked_in_by_name TEXT;
ALTER TABLE check_ins ADD COLUMN IF NOT EXISTS verified_via TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_ins_verified_via_check') THEN
    ALTER TABLE check_ins ADD CONSTRAINT check_ins_verified_via_check CHECK (verified_via IS NULL OR verified_via IN ('scan', 'code'));
  END IF;
END
$$;
