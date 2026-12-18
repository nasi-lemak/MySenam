-- Private, durable notice progress. No email address or share token is
-- stored here, and this does not enable recruitment or send any message.
ALTER TABLE group_plan_recruitment_requests ADD COLUMN IF NOT EXISTS notice_state TEXT
  CHECK (notice_state IN ('held','expired','declined','released','invalidated'));
CREATE INDEX IF NOT EXISTS idx_recruitment_notice_work ON group_plan_recruitment_requests(id)
  WHERE notice_state IS NULL OR notice_state IN ('held','expired');

-- Notice copies carry only a private request ID and a state in their
-- dedupe key. Erase them atomically with the request, whatever deleted it
-- (plan retention, court/venue removal or the owner's account erasure).
CREATE OR REPLACE FUNCTION delete_recruitment_notice_copies() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM messages WHERE dedupe_key IN (
    SELECT concat('recruitment-notice:', OLD.id, ':', state)
    FROM (VALUES ('held'), ('expired'), ('declined'), ('released'), ('invalidated')) AS states(state)
  );
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS recruitment_notice_copies_deleted ON group_plan_recruitment_requests;
CREATE TRIGGER recruitment_notice_copies_deleted BEFORE DELETE ON group_plan_recruitment_requests
  FOR EACH ROW EXECUTE FUNCTION delete_recruitment_notice_copies();
