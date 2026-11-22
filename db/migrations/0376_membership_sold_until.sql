-- A manager cancelling a membership may give back its unused whole months (the team's decision of 23 November 2026, the
-- owner having left it to them; docs/features/pricing.md#cancelling-a-membership; lib/membership-refunds.ts).
--
-- memberships.sold_until: the last day of the term as it was sold. `expires_on` moves later when days are given back or a
-- suspension extends the end; the months it was sold for are counted from `starts_on` to this, so neither adds months.
-- Written at the sale. A term sold before this column existed is given the end its receipt names, where the receipt
-- says it as written by MySenam, and otherwise its end less the days its suspensions added (days a manager gave back
-- before this cannot be told apart and stay in).
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS sold_until TEXT;

UPDATE memberships m
   SET sold_until = r.lines::jsonb -> 0 -> 'phrase' -> 'vars' ->> 'to'
  FROM receipts r
 WHERE m.sold_until IS NULL
   AND r.source = 'membership:' || m.id
   AND r.kind = 'receipt'
   AND (r.lines::jsonb -> 0 -> 'phrase' -> 'vars' ->> 'to') ~ '^\d{4}-\d{2}-\d{2}$';

UPDATE memberships m
   SET sold_until = to_char(m.expires_on::date - COALESCE((SELECT SUM(s.extended_days) FROM membership_suspensions s WHERE s.membership_id = m.id), 0)::int, 'YYYY-MM-DD')
 WHERE m.sold_until IS NULL;
