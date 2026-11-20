-- Where a customer was going when they asked for a password reset link (lib/password-reset.ts requestReset).
--
-- Signing in from a page (`/login?next=/venue/4?date=…`) and then "Forgot password" used to end on the account page,
-- the page they were going to forgotten. The request now keeps that page, only ever a path on this site (lib/safe-path.ts),
-- so the emailed link carries it (`&next=`) and the reset ends there, on whichever device the link is opened. Kept only
-- as long as the request itself: seconds as a rule, the link's 30 minutes at most.
ALTER TABLE password_reset_requests ADD COLUMN IF NOT EXISTS next TEXT;
