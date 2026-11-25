-- Where each booking came from (docs/features/reporting.md#where-bookings-came-from; the team's decisions of
-- 23 and 25 November 2026, delegated by the owner).
--
-- `came_from`: the channel the booking came through, set where it is known for certain as the booking is made
-- (lib/booking-source.ts): `marketplace` (found through MySenam's own search and listing pages), `venue_link` (the
-- venue's own storefront, link, QR code or poster), `shared` (a link someone shared: an open game, a split),
-- `counter` (made by the venue's staff), `api` (the venue's own system, through its API key) or `other` (nothing
-- said, or not one of these). Bookings made before this migration are left NULL and shown as "Not recorded": a
-- channel is never guessed backwards.
--
-- `campaign_tag`: the venue's own campaign tag from its link (`?c=`), with a `venue_link` booking only: letters,
-- digits, dashes and underscores, lower case, up to 40 characters. Nothing personal; no cookie or tracker sets it.
--
-- Neither changes a price or a permission. Kept for the booking's lifetime, as its other fields are.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS came_from TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS campaign_tag TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'bookings'::regclass AND conname = 'bookings_came_from_check') THEN
    ALTER TABLE bookings ADD CONSTRAINT bookings_came_from_check CHECK (
      (came_from IS NULL OR came_from IN ('marketplace', 'venue_link', 'shared', 'counter', 'api', 'other'))
      AND (campaign_tag IS NULL OR (came_from = 'venue_link' AND campaign_tag ~ '^[a-z0-9_-]{1,40}$'))
    );
  END IF;
END $$;
