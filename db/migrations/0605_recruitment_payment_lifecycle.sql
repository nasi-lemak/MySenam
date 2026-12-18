-- The non-personal marker remains with the payment even if the booking
-- link is removed. A converted booking is paid for on its own page.
ALTER TABLE online_payments ADD COLUMN IF NOT EXISTS recruitment_checkout INTEGER NOT NULL DEFAULT 0 CHECK (recruitment_checkout IN (0, 1));
ALTER TABLE online_payments DROP CONSTRAINT IF EXISTS recruitment_checkout_booking_payment;
ALTER TABLE online_payments ADD CONSTRAINT recruitment_checkout_booking_payment CHECK (recruitment_checkout = 0 OR purpose = 'booking');
-- No live recruitment routes exist; identify any staged synthetic bill.
UPDATE online_payments p SET recruitment_checkout = 1
  WHERE p.purpose = 'booking' AND EXISTS (
    SELECT 1 FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id
    WHERE pb.payment_id = p.id AND b.recruitment_resale_deadline IS NOT NULL);
