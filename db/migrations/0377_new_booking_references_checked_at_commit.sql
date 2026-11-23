-- Three references to bookings added in this round are checked at commit, as every row pointing at a booking is (migration
-- 0206; docs/architecture/booking-concurrency.md, "Independent bookings"): a door's answer on a booking
-- (`entry_device_events.booking_id`, migration 0372), a booking looking for an opposing team (`opponent_listings.booking_id`,
-- migration 0374) and a support case naming a booking (`support_cases.booking_id`, migration 0375).
ALTER TABLE entry_device_events ALTER CONSTRAINT entry_device_events_booking_id_fkey DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE opponent_listings ALTER CONSTRAINT opponent_listings_booking_id_fkey DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE support_cases ALTER CONSTRAINT support_cases_booking_id_fkey DEFERRABLE INITIALLY DEFERRED;
