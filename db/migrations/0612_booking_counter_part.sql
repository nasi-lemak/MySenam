-- What a host had paid at the counter towards a booking before a share it
-- counted on was handed back (a player leaving or removed, lib/games.ts
-- `unpayShare`): the booking is unpaid again for that share, and the host's
-- payment is a part paid, as an online one already was (where it is kept as
-- a deposit paid online). It stays on a receipt of its own, dated when it was
-- taken (`booking-part:<booking>:counter-<n>`); `counter_part` is counted in
-- `shares_paid`, so what is owed is the share alone, and is given back at the
-- counter with the booking if it is cancelled (lib/counter-refunds.ts
-- `counterMoney`). `counter_part_via` is how it was taken (null where parts
-- were taken in different ways); `counter_part_at` when the first was.
-- Additive: every existing booking has none.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS counter_part NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (counter_part >= 0);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS counter_part_via TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS counter_part_at TEXT;
