-- How the venue sales pages are used, as daily totals and nothing else (ADR 0100,
-- docs/features/venue-guide.md#counting-the-sales-page).
--
-- One row per day, event and subject: `day` is the install's own date (YYYY-MM-DD, text like every other date
-- here), `event` one of a fixed list (a page viewed, a call to action clicked, a fit result shown, the application
-- form opened from a choice, an application made) and `subject` one of that event's fixed list (which page, which
-- button, which kind of business), checked in src/lib/venue-sales-counts.ts. Each count is one upsert adding one.
-- No visitor, address, cookie, device or account is recorded, so nothing here is personal data; rows older than
-- 400 days are deleted by the daily retention run.
CREATE TABLE IF NOT EXISTS venue_sales_counts (
  day TEXT NOT NULL CHECK (day ~ '^\d{4}-\d{2}-\d{2}$'),
  event TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (day, event, subject)
);
