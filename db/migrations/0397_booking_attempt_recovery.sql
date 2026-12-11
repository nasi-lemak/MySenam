-- A booking request that stopped after booking is finished by the app where that is safe, and an attempt stopped
-- part-way is kept until it is reconciled (B150, B124; ADR 0103 as amended 11 December 2026;
-- docs/features/booking.md#a-booking-sent-twice; lib/booking-attempts.ts `recoverStoppedAttempt`, lib/attempt-fence.ts).
--
-- On `booking_attempts`:
-- * `after_booking`: JSON, written with the plan before anything is booked: what the request will do once its bookings
--   are made that the app can finish by itself (pay them from credit, or from passes, named by id, never by code; the
--   booker's own agreement to the waiver; the language), and the steps it leaves to a person (people named, a renewal,
--   a guest at the counter, a manager's override, a ladder challenge, payment taken at the counter). No name, number or
--   email;
-- * `priced_at`: the bookings' terms were settled (a coach, extras, discounts, the price the customer accepted, the
--   account charged), so what is left is paying, holding and recording;
-- * `recoveries`: how many times the app has taken the attempt over to finish it; after three it is left to a person;
-- * `stop_reason`: why a stopped attempt was left to a person (`terms`, `by_hand`, `online_payment`, `hold`, `unknown`,
--   `failed`), said in the alert;
-- * `resolved_at`, `resolved_how`: when it was reconciled, by the app finishing it (`recovered`) or by the platform owner
--   marking the alert dealt with (`owner`). An attempt stopped part-way is never deleted before then (lib/privacy.ts).
--
-- Rows from before this have no `after_booking`: one of them that stopped part-way is left to a person, as before.
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS after_booking TEXT;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS priced_at TIMESTAMPTZ;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS recoveries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS stop_reason TEXT;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS resolved_how TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_attempts_resolved_how') THEN
    ALTER TABLE booking_attempts ADD CONSTRAINT booking_attempts_resolved_how
      CHECK ((resolved_how IN ('recovered', 'owner') AND resolved_at IS NOT NULL) OR (resolved_how IS NULL AND resolved_at IS NULL));
  END IF;
END $$;
-- The owners' list of attempts stopped part-way and not yet reconciled.
CREATE INDEX IF NOT EXISTS idx_booking_attempts_unreconciled ON booking_attempts (flagged_at)
  WHERE flagged_at IS NOT NULL AND resolved_at IS NULL AND booking_ids IS NULL AND settled_at IS NULL;
