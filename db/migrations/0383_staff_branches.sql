-- One login for somebody who works at several branches of one business, with a role at each (ADR 0092,
-- docs/architecture/tenancy.md#one-login-for-several-branches).
--
-- A branch account (`admins.venue_id` set) used to hold that one venue and one role (`admins.role`). It now holds the
-- branches in `admin_branches`, each with its own role. `admins.venue_id` and `admins.role` stay, as the account's home
-- branch and its role there, so everything that tells a branch account from a business manager or a platform owner
-- (`venue_id IS NULL AND business_id IS NULL` is an owner) reads as before; the trigger below keeps the home branch's row
-- in step with them, whatever writes `admins`. A business-level account (`admins.business_id`) holds no rows: it manages
-- every branch of its business, as before. A platform owner holds none.

CREATE TABLE IF NOT EXISTS admin_branches (
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('manager', 'desk')),
  added_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT datetime('now'),
  PRIMARY KEY (admin_id, venue_id)
);
CREATE INDEX IF NOT EXISTS idx_admin_branches_venue ON admin_branches (venue_id, role);

-- Every existing branch account's one venue becomes its one row, with its role; a business-level account and a platform
-- owner get none.
INSERT INTO admin_branches (admin_id, venue_id, role)
SELECT id, venue_id, CASE WHEN role = 'desk' THEN 'desk' ELSE 'manager' END FROM admins WHERE venue_id IS NOT NULL
ON CONFLICT (admin_id, venue_id) DO NOTHING;

-- Only a branch account holds branches, and only its home branch or a branch of the same business as its home. Refused
-- here as well as in lib/staff-accounts.ts, so no path that writes the table can give an account a venue of another
-- business.
CREATE OR REPLACE FUNCTION admin_branches_checked() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  home INTEGER;
  scope INTEGER;
BEGIN
  SELECT venue_id, business_id INTO home, scope FROM admins WHERE id = NEW.admin_id;
  IF home IS NULL OR scope IS NOT NULL THEN
    RAISE EXCEPTION 'admin_branches: account % is not a branch account', NEW.admin_id;
  END IF;
  IF NEW.venue_id <> home AND NOT EXISTS (
       SELECT 1 FROM venues v JOIN venues h ON h.id = home
        WHERE v.id = NEW.venue_id AND v.business_id IS NOT NULL AND v.business_id = h.business_id) THEN
    RAISE EXCEPTION 'admin_branches: venue % is not a branch of the same business as account %''s', NEW.venue_id, NEW.admin_id;
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS admin_branches_checked ON admin_branches;
CREATE TRIGGER admin_branches_checked BEFORE INSERT OR UPDATE ON admin_branches
  FOR EACH ROW EXECUTE FUNCTION admin_branches_checked();

-- The home branch's row follows `admins.venue_id` and `admins.role`: made with the account, its role changed with the
-- role, moved when the home moves (the old home's row goes), and every row gone when the account becomes a business
-- manager (lib/branches.ts groupIntoBusiness).
CREATE OR REPLACE FUNCTION admin_home_branch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.venue_id IS NOT NULL AND OLD.venue_id IS DISTINCT FROM NEW.venue_id THEN
    DELETE FROM admin_branches WHERE admin_id = NEW.id AND venue_id = OLD.venue_id;
  END IF;
  IF NEW.venue_id IS NULL OR NEW.business_id IS NOT NULL THEN
    DELETE FROM admin_branches WHERE admin_id = NEW.id;
  ELSE
    INSERT INTO admin_branches (admin_id, venue_id, role)
    VALUES (NEW.id, NEW.venue_id, CASE WHEN NEW.role = 'desk' THEN 'desk' ELSE 'manager' END)
    ON CONFLICT (admin_id, venue_id) DO UPDATE SET role = EXCLUDED.role;
  END IF;
  RETURN NULL;
END
$$;
DROP TRIGGER IF EXISTS admins_home_branch ON admins;
CREATE TRIGGER admins_home_branch AFTER INSERT OR UPDATE OF venue_id, business_id, role ON admins
  FOR EACH ROW EXECUTE FUNCTION admin_home_branch();

-- Each member of staff's role at each venue they reach, in one place for SQL that asks who works where (alerts, counts,
-- credential owners): a branch account's rows, and a business manager as manager of every branch of their business.
-- Platform owners reach every venue and are not listed. lib/admin-auth.ts `roleAt` answers the same from the same rows.
CREATE OR REPLACE VIEW staff_venue_roles AS
  SELECT ab.admin_id, ab.venue_id, ab.role FROM admin_branches ab
  UNION ALL
  SELECT a.id AS admin_id, v.id AS venue_id, 'manager' AS role
    FROM admins a JOIN venues v ON v.business_id = a.business_id
   WHERE a.business_id IS NOT NULL;

-- The branch a session is working at, for an account that holds more than one: chosen on the dashboard, kept for the
-- session, read on every request against the account's branches as they are then.
ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS branch_venue_id INTEGER REFERENCES venues(id) ON DELETE SET NULL;

-- The role the member of staff acted with, written with each entry of the activity log (null for entries from before,
-- and for what the system or somebody without a staff account did).
ALTER TABLE staff_actions ADD COLUMN IF NOT EXISTS acting_role TEXT CHECK (acting_role IS NULL OR acting_role IN ('manager', 'desk'));
