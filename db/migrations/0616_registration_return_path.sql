-- Where a sign-up was going (lib/registration.ts, B295): the page on this site the visitor asked to sign up from, kept
-- with the request until it is worked through and then carried in the emailed link (`/register?token=…&next=…`), so
-- the link opened in another browser, or on another device, still lands there once the account is made. Only a path
-- on this site, checked by the one check sign-in uses for `next` (lib/safe-path.ts) before it is written here and
-- again when the page reads it; NULL for none (the homepage).
ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS next_path TEXT CHECK (next_path IS NULL OR (left(next_path, 1) = '/' AND length(next_path) <= 500));
