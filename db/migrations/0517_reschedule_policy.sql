-- Opt-in limits for future sales. Existing venues and bookings retain their terms.
ALTER TABLE venues ADD COLUMN reschedule_max_changes INTEGER CHECK (reschedule_max_changes BETWEEN 0 AND 20);
ALTER TABLE venues ADD COLUMN reschedule_max_postponement_days INTEGER CHECK (reschedule_max_postponement_days BETWEEN 0 AND 365);
ALTER TABLE bookings ADD COLUMN reschedule_original_date TEXT;
ALTER TABLE bookings ADD COLUMN reschedule_customer_changes INTEGER NOT NULL DEFAULT 0 CHECK (reschedule_customer_changes >= 0);
