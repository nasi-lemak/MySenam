-- A make-up's two references to bookings (`class_makeups.booking_id`, the place it was earned on, and `used_booking_id`,
-- the make-up place) are checked at commit, as every row pointing at a booking is (migration 0206;
-- docs/architecture/booking-concurrency.md, "Independent bookings"). Migration 0358 declared them checked as each row was
-- written.
ALTER TABLE class_makeups ALTER CONSTRAINT class_makeups_booking_id_fkey DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE class_makeups ALTER CONSTRAINT class_makeups_used_booking_id_fkey DEFERRABLE INITIALLY DEFERRED;
