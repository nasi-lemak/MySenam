-- B192 (ADR 0105, lib/suspension-notices.ts): what a suspension's customers were told depends on its kind. Under a commercial or
-- administrative suspension what they hold keeps letting them in; under a security one nobody is let in by a door. The kind the
-- customers of the current suspension were told under is kept here, so a suspension made security after they were told is told
-- again, once. NULL where they were told before kinds were told: that notice said what a security suspension does, so it is not
-- told again on a change to security. No row is changed here: a deploy is no reason to send old news again.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS suspension_told_kind TEXT;
ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_suspension_told_kind_check;
ALTER TABLE venues ADD CONSTRAINT venues_suspension_told_kind_check
  CHECK (suspension_told_kind IS NULL OR suspension_told_kind IN ('commercial', 'administrative', 'security'));
