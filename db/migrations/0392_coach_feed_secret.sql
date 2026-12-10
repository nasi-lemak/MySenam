-- A coach's calendar feed gets its own secret, apart from their page's (lib/coach-schedule.ts; FAM-04 of the product
-- redesign audit, docs/audits/product-redesign-2026-12-10.md). The feed's address is read-only: it opens no page and
-- changes nothing, so a calendar app, or anybody it is passed to, holding it cannot set the coach's hours, mark a
-- register or message a lesson's people. The feed's secret is derived one way from the page's (an HMAC keyed by it),
-- so the page can show the feed's address and a new link makes a new feed too; only its hash is kept, as the page's is.
--
-- No link made before this migration has a feed hash: the page's own secret no longer opens the feed, and the coach's
-- page sets the feed's hash, and shows its new address to subscribe to, the next time it is opened.
ALTER TABLE coaches ADD COLUMN IF NOT EXISTS feed_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS coaches_feed_hash ON coaches (feed_hash) WHERE feed_hash IS NOT NULL;
