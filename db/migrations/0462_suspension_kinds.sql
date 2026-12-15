-- What a venue's (or a business's) suspension by the platform owner is for (ADR 0105; lib/suspensions.ts): `administrative`
-- (complaints, a dispute, a venue that has shut) or `security` (credentials or a gateway compromised, or another reason the
-- doors must stop letting anybody in). A hold for an unpaid invoice is commercial and keeps `suspended_by = 'payment'`, as
-- before. NULL on a suspended venue is read as administrative (every owner suspension before this one): no row is changed here.
-- Commercial and administrative suspensions sell nothing new and let existing bookings, passes and memberships through the door;
-- a security suspension lets nobody in by a door. Cleared when the suspension is lifted.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS suspension_kind TEXT;
ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_suspension_kind_check;
ALTER TABLE venues ADD CONSTRAINT venues_suspension_kind_check CHECK (suspension_kind IS NULL OR suspension_kind IN ('administrative', 'security'));
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS suspension_kind TEXT;
ALTER TABLE businesses DROP CONSTRAINT IF EXISTS businesses_suspension_kind_check;
ALTER TABLE businesses ADD CONSTRAINT businesses_suspension_kind_check CHECK (suspension_kind IS NULL OR suspension_kind IN ('administrative', 'security'));
