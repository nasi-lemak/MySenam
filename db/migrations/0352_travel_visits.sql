-- Travel visits (ADR 0087; docs/features/venue-operations.md#travel-visits): venues agreeing to let one another's
-- members in while they are away from home, with no money between them.
--
-- travel_visits_per_month: NULL, not in the arrangement (every venue, until it joins); otherwise how many days a
-- month it lets each visitor in, and its own members may visit the others.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS travel_visits_per_month INTEGER
  CHECK (travel_visits_per_month IS NULL OR travel_visits_per_month BETWEEN 1 AND 8);

-- An entry on a travel visit: membership_id names the visitor's membership at home, home_venue_id the venue that sold
-- it (kept if the membership is later erased, so a month's count stays right).
ALTER TABLE entries ADD COLUMN IF NOT EXISTS home_venue_id INTEGER REFERENCES venues(id) ON DELETE SET NULL;
ALTER TABLE entries DROP CONSTRAINT IF EXISTS entries_admitted_by_check;
ALTER TABLE entries ADD CONSTRAINT entries_admitted_by_check
  CHECK (admitted_by IN ('membership', 'pass', 'day_pass', 'walk_in', 'travel'));
ALTER TABLE entries DROP CONSTRAINT IF EXISTS entries_travel_home;
ALTER TABLE entries ADD CONSTRAINT entries_travel_home CHECK (admitted_by <> 'travel' OR takes_part_as = 'customer');
CREATE INDEX IF NOT EXISTS entries_travel ON entries (venue_id, admitted_at) WHERE admitted_by = 'travel';
CREATE INDEX IF NOT EXISTS entries_travel_from ON entries (home_venue_id, admitted_at) WHERE home_venue_id IS NOT NULL;
