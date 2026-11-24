-- Who works where (`staff_venue_roles`, migration 0383; ADR 0092) counts a branch account's row only for its home branch
-- or a branch of the same business as its home, as lib/admin-auth.ts `toAdmins` does. Rows outside that are refused when
-- written (the trigger of migration 0383) and a venue cannot move from one business to another today (lib/branches.ts
-- groupIntoBusiness leaves a venue already in a business where it is), so none should exist; the view is read for access
-- (who may hold an API key, who decides a safety assessment), so it does not rely on that staying true.
CREATE OR REPLACE VIEW staff_venue_roles AS
  SELECT ab.admin_id, ab.venue_id, ab.role
    FROM admin_branches ab
    JOIN admins a ON a.id = ab.admin_id
    JOIN venues v ON v.id = ab.venue_id
    JOIN venues h ON h.id = a.venue_id
   WHERE a.business_id IS NULL
     AND (ab.venue_id = a.venue_id OR (v.business_id IS NOT NULL AND v.business_id = h.business_id))
  UNION ALL
  SELECT a.id AS admin_id, v.id AS venue_id, 'manager' AS role
    FROM admins a JOIN venues v ON v.business_id = a.business_id
   WHERE a.business_id IS NOT NULL;
