-- A venue's own words on how to pay it (docs/features/payments-and-credit.md#how-to-pay-the-venue): optional, short free
-- text such as its DuitNow or bank-transfer details or "pay at the counter before play", set by a manager in the venue's
-- details and shown to customers where payment is at the counter (the booking form, the confirmation, My Booking). The
-- money goes to the venue directly; MySenam holds none of it. NULL where the venue has said nothing.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS payment_note TEXT;
ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_payment_note_length;
ALTER TABLE venues ADD CONSTRAINT venues_payment_note_length CHECK (payment_note IS NULL OR char_length(payment_note) <= 300);
