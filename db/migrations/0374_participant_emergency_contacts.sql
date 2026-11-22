-- One emergency contact for somebody a guardian manages (the team's decision of 23 November 2026, the owner having left it to
-- the team; docs/features/programmes.md#an-emergency-contact-for-a-child; docs/architecture/privacy.md#participants;
-- lib/emergency-contacts.ts).
--
-- A second person to call, given by a guardian who manages the participant now: a name, a phone number as typed, and how they
-- are related ("Aunt", "Father"). Nothing else: no medical or health details are collected, and there is no free-text field.
-- One per participant (the primary key); any guardian who manages them may change or remove it, and removing it deletes the
-- row. Deleted with the participant's record (ON DELETE CASCADE, so erasure and the retention of unused participants take it)
-- and when the account that last gave it is erased (lib/participants.ts eraseGuardian). Shown only on the register of a session
-- the participant is booked into, to the venue's staff and the session's coach, from the session's day until it ends.
CREATE TABLE IF NOT EXISTS participant_emergency_contacts (
  participant_id INTEGER PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  contact_name TEXT NOT NULL CHECK (length(contact_name) BETWEEN 1 AND 60),
  phone TEXT NOT NULL CHECK (length(phone) BETWEEN 7 AND 24),
  relationship TEXT NOT NULL CHECK (length(relationship) BETWEEN 1 AND 30),
  set_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS participant_emergency_contacts_set_by ON participant_emergency_contacts (set_by_user_id);
