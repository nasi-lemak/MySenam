-- An invitation to a team by email, declined by the person it was sent to (lib/teams.ts `declineInvitation`): closed as a
-- withdrawn one is (`cancelled_at`, so every check that an invitation can still be used refuses it), and `declined_at` and
-- `declined_by` record that the invitee closed it, and when. No row is changed here.
ALTER TABLE team_invitations ADD COLUMN IF NOT EXISTS declined_at TEXT;
ALTER TABLE team_invitations ADD COLUMN IF NOT EXISTS declined_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
