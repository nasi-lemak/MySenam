-- Who a venue's news went to (lib/marketing.ts `segmentKey`): 'all' for everybody who agreed to hear from the venue,
-- or the group it was narrowed to ('lapsed:60', 'expiring:30', 'regulars:badminton'). The group's name only, never
-- who was in it: a segment is worked out from the venue's bookings and memberships when it is sent, and kept nowhere.
ALTER TABLE marketing_campaigns ADD COLUMN IF NOT EXISTS segment TEXT NOT NULL DEFAULT 'all';
