import type { Admin } from "./admin-auth";
import { getDb } from "./db";
import { draftDeletionPlan, foreignKeysByParent, type ForeignKey } from "./drafts";
import { removeVenuePhotoFiles } from "./photos";

/**
 * Removing a branch still being set up (ADR 0118; docs/features/venue-operations.md#removing-a-branch-still-being-set-up).
 *
 * A branch that has never gone live and never sold anything nor holds anybody's data is only its business's set-up:
 * its owner or business manager may remove it outright, with everything set up there (courts, rates, rules, classes,
 * events, photos, its draft application). Anything else is refused, naming what it holds, and a branch that has gone
 * live leaves through the platform owner's close-down instead (ADR 0093), which settles what customers hold there.
 *
 * What keeps a branch is read from the schema, not from a list somebody keeps up to date: every foreign key into
 * `venues` and `courts` is either set-up (`SET_UP`, deleted with the branch) or something sold or somebody's
 * (`HOLDS`, any row of which keeps it), and a key in neither keeps it too, so a table added later keeps branches until
 * it is classified (tests/branch-removal.test.ts names it). A cancelled test booking with no money on it and no
 * customer's account (lib/test-bookings.ts) is set-up too: the set-up checklist asks for one.
 */

/** What a branch holds that keeps it, as the manager is told. */
export type Holding = "bookings" | "payments" | "passes" | "memberships" | "entries" | "customers" | "staff" | "promotions";

/** Foreign keys (`table.column`) into venues and courts whose rows are the branch's own set-up, removed with it. */
export const SET_UP = new Set([
  // Into venues.
  "accounting_chart.venue_id", "accounting_connections.venue_id", "accounting_mappings.venue_id", "accounting_oauth_states.venue_id",
  "activities.venue_id", "admin_branches.venue_id", "admin_sessions.branch_venue_id", "approval_requirements.venue_id",
  "attendance_sessions.venue_id", "blocks.venue_id", "booking_policies.venue_id", "claims.venue_id", "claims_archive.venue_id",
  "coaches.venue_id", "competition_templates.venue_id", "competitions.venue_id", "concessions.venue_id", "court_fill_settings.venue_id",
  "courts.venue_id", "deduction_tax_changes.venue_id", "einvoice_settings.venue_id", "ladders.venue_id", "launch_rules.venue_id",
  "leagues.venue_id", "marketing_campaigns.venue_id", "membership_plans.venue_id", "notices.venue_id", "oauth_codes.venue_id",
  "oauth_grants.venue_id", "occupancy_seen.venue_id", "pass_products.venue_id", "promo_code_branches.venue_id", "promo_codes.venue_id",
  "promo_name_reconciliations.venue_id", "promo_venue_names.venue_id", "rating_policy_log.venue_id", "rating_pools.venue_id",
  "recruitment_grant_venue_fences.venue_id", "retired_payment_accounts.venue_id", "roster_exceptions.venue_id",
  "roster_qualifications.venue_id", "roster_roles.venue_id", "roster_shifts.venue_id", "session_supervisors.venue_id", "spaces.venue_id",
  "sport_rules.venue_id", "staff_actions.venue_id", "staff_invitations.venue_id", "storefront_venues.venue_id",
  "supervision_rules.venue_id", "team_leagues.venue_id", "terms_dismissals.venue_id", "tide_events.venue_id", "tournaments.venue_id",
  "urgent_notices.venue_id", "venue_addons.venue_id", "venue_api_keys.venue_id", "venue_applications.venue_id",
  "venue_closures.venue_id", "venue_date_hours.venue_id", "venue_gateways.venue_id", "venue_guide.venue_id", "venue_holidays.venue_id",
  "venue_hours_changes.venue_id", "venue_ladder_hold_limits.venue_id", "venue_override_permissions.venue_id",
  "venue_payment_accounts.venue_id", "venue_photos.venue_id", "venue_rating_settings.venue_id", "venue_waivers.venue_id",
  "venue_window_override_settings.venue_id", "webhook_endpoints.venue_id",
  // Into courts. Bookings are checked on their own (`bookingsHeld`).
  "blocks.court_id", "booking_policies.court_id", "claims.court_id", "claims_archive.court_id", "classes.court_id",
  "competition_courts.court_id", "court_activities.court_id", "court_changes.court_id", "court_links.part_id", "court_links.whole_id",
  "court_outages.court_id", "court_spaces.court_id", "ladder_courts.court_id", "launch_rules.court_id", "spaces.court_id",
  "supervision_rules.court_id", "team_league_courts.court_id", "tournament_courts.court_id", "venue_api_key_courts.court_id",
  "venue_api_keys.entry_court_id", "venue_date_hours.court_id", "bookings.court_id",
]);

/** Foreign keys into venues and courts whose rows are something sold or somebody's: any one keeps the branch. */
export const HOLDS: Record<string, Holding> = {
  "admins.venue_id": "staff",
  // Bookings and what hangs on them.
  "api_changes.venue_id": "bookings", "approval_booking_flags.venue_id": "bookings", "booking_extensions.venue_id": "bookings",
  "booking_move_refunds.venue_id": "bookings", "booking_policy_overrides.venue_id": "bookings",
  "booking_price_adjustments.venue_id": "bookings", "booking_safety_flags.venue_id": "bookings",
  "booking_window_overrides.venue_id": "bookings", "booking_window_overrides.court_id": "bookings", "class_makeups.venue_id": "bookings",
  "class_move_requests.venue_id": "bookings", "class_moves.venue_id": "bookings", "class_place_moves.venue_id": "bookings",
  "class_place_releases.venue_id": "bookings", "counter_price_overrides.venue_id": "bookings",
  "counter_promo_permissions.venue_id": "bookings", "court_fill_offers.venue_id": "bookings", "attendance_marks.venue_id": "bookings",
  "lesson_coach_changes.venue_id": "bookings", "lesson_moves.venue_id": "bookings", "hire_enquiries.venue_id": "bookings",
  "group_plan_recruitment_holds.venue_id": "bookings", "group_plan_recruitment_requests.venue_id": "bookings",
  "group_plan_recruitment_holds.court_id": "bookings", "group_plan_recruitment_requests.court_id": "bookings",
  "session_proposals.venue_id": "bookings", "session_proposals.court_id": "bookings", "waitlist.court_id": "bookings",
  "game_moves.from_court_id": "bookings", "game_moves.to_court_id": "bookings", "open_games.was_court_id": "bookings",
  "recruitment_freed_court_days.court_id": "bookings", "ladder_agreed_times.court_id": "bookings", "ladder_court_holds.court_id": "bookings",
  "approval_requests.venue_id": "customers", "approval_requests.court_id": "customers",
  // Money.
  "account_credits.venue_id": "payments", "account_invoice_payments.venue_id": "payments", "account_invoices.venue_id": "payments",
  "accounting_queue.venue_id": "payments", "addon_purchases.venue_id": "payments", "cash_up_counts.venue_id": "payments",
  "counter_fee_refunds_owed.venue_id": "payments", "counter_payouts.venue_id": "payments", "counter_refunds_owed.venue_id": "payments",
  "counter_sales.venue_id": "payments", "e_invoices.venue_id": "payments", "gift_vouchers.venue_id": "payments",
  "invoice_lines.venue_id": "payments", "online_payments.venue_id": "payments", "receipts.venue_id": "payments",
  "receipts.counter_venue_id": "payments", "venue_accounts.venue_id": "payments", "venue_close_settled.venue_id": "payments",
  "venue_invoices.venue_id": "payments", "wallet_entries.venue_id": "payments", "whatsapp_credit.venue_id": "payments",
  "whatsapp_packs.venue_id": "payments", "loyalty_rewards.venue_id": "payments",
  "passes.venue_id": "passes",
  "membership_booking_flags.venue_id": "memberships", "membership_freeze_requests.venue_id": "memberships",
  "membership_purchases.venue_id": "memberships", "membership_renewal_notices.venue_id": "memberships",
  "membership_renewal_terms.venue_id": "memberships", "membership_subscriptions.venue_id": "memberships",
  "membership_suspensions.venue_id": "memberships", "memberships.venue_id": "memberships",
  // Entries: a day's, an event's, a match's, a result.
  "entries.venue_id": "entries", "entries.home_venue_id": "entries", "entries.court_id": "entries", "entry_device_events.venue_id": "entries",
  "entry_device_events.court_id": "entries", "entry_reversals.venue_id": "entries", "open_game_players.no_show_venue_id": "entries",
  "rated_results.venue_id": "entries", "rating_exclusions.venue_id": "entries", "rating_resets.venue_id": "entries",
  "tournament_matches.court_id": "entries", "team_fixtures.court_id": "entries", "team_league_teams.home_court_id": "entries",
  "strike_forgiveness.venue_id": "customers",
  // Customers and what is known about them.
  "concession_proofs.venue_id": "customers", "customer_imports.venue_id": "customers", "customer_note_history.venue_id": "customers",
  "customer_notes.venue_id": "customers", "favourite_venues.venue_id": "customers", "guardian_contact_codes.venue_id": "customers",
  "guardian_notice_messages.venue_id": "customers", "guardian_notice_tasks.venue_id": "customers", "guardian_requests.venue_id": "customers",
  "guest_invitations.venue_id": "customers", "inductions.venue_id": "customers", "marketing_consents.venue_id": "customers",
  "messages.venue_id": "customers", "participant_concession_proofs.venue_id": "customers", "participant_events.venue_id": "customers",
  "participant_guardians.venue_id": "customers", "participants.venue_id": "customers", "player_message_reports.venue_id": "customers",
  "player_message_suspensions.venue_id": "customers", "player_message_threads.venue_id": "customers",
  "public_name_consents.venue_id": "customers", "session_messages.venue_id": "customers", "sign_offs.venue_id": "customers",
  "support_cases.venue_id": "customers", "teams.venue_id": "customers", "venue_access_list.venue_id": "customers",
  "venue_blocked_phones.venue_id": "customers", "venue_customers.venue_id": "customers", "venue_reviews.venue_id": "customers",
  "youth_groups.venue_id": "customers", "youth_groups.venue_requested_id": "customers", "approval_audit.venue_id": "customers",
  "approval_document_access.venue_id": "customers", "approval_holds.venue_id": "customers",
};

/**
 * People in what the branch set up, which hang on set-up rather than on the branch itself: entrants of its events,
 * signatures of its waiver, customers' favourite coaches, and a coach's claims on its sessions.
 */
const PEOPLE_IN_SET_UP: { sql: string; holding: Holding }[] = [
  { sql: "SELECT COUNT(*)::int AS n FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id WHERE t.venue_id = ?", holding: "entries" },
  { sql: "SELECT COUNT(*)::int AS n FROM league_players p JOIN leagues l ON l.id = p.league_id WHERE l.venue_id = ?", holding: "entries" },
  { sql: "SELECT COUNT(*)::int AS n FROM ladder_players p JOIN ladders l ON l.id = p.ladder_id WHERE l.venue_id = ?", holding: "entries" },
  { sql: "SELECT COUNT(*)::int AS n FROM team_league_teams t JOIN team_leagues l ON l.id = t.league_id WHERE l.venue_id = ?", holding: "entries" },
  { sql: "SELECT COUNT(*)::int AS n FROM waiver_signatures s JOIN venue_waivers w ON w.id = s.waiver_id WHERE w.venue_id = ?", holding: "customers" },
  { sql: "SELECT COUNT(*)::int AS n FROM favourite_coaches f JOIN coaches c ON c.id = f.coach_id WHERE c.venue_id = ?", holding: "customers" },
  // Its promo codes are set-up only while nobody has used one and none covers another branch: removing the code would
  // take a use's record (who had a first-time discount) or a live branch's offer with it, through their cascades.
  {
    sql: `SELECT COUNT(*)::int AS n FROM promo_codes p WHERE p.venue_id = ?
      AND (EXISTS (SELECT 1 FROM promo_uses u WHERE u.promo_id = p.id)
        OR EXISTS (SELECT 1 FROM promo_code_branches b WHERE b.promo_id = p.id AND b.venue_id <> p.venue_id))`,
    holding: "promotions",
  },
];

/**
 * Bookings that keep a branch: any but a cancelled test booking with no money taken on it and no customer's account,
 * which is the branch's own trying-out (a standing one may be an advance booking the manager means to keep as real).
 */
const BOOKINGS_HELD = `SELECT COUNT(*)::int AS n FROM bookings b JOIN courts c ON c.id = b.court_id
  WHERE c.venue_id = ? AND NOT (b.test AND b.status = 'cancelled' AND b.user_id IS NULL AND b.payment_status <> 'paid'
    AND COALESCE(b.shares_paid, 0) = 0 AND COALESCE(b.deposit_paid, 0) = 0 AND COALESCE(b.counter_part, 0) = 0)`;

export type RemovalRefusal =
  | { ok: false; code: "BRANCH_NOT_FOUND"; error: string; status: 404 }
  | { ok: false; code: "BRANCH_NOT_YOURS"; error: string; status: 403 }
  | { ok: false; code: "BRANCH_LIVE"; error: string; status: 409 }
  | { ok: false; code: "BRANCH_ONLY_ONE"; error: string; status: 409 }
  | { ok: false; code: "BRANCH_HOLDS"; error: string; status: 409; holds: Partial<Record<Holding, number>> };

interface BranchRow {
  id: number;
  name: string;
  business_id: number | null;
  published_at: string | null;
  closing_since: string | null;
  went_live: boolean;
  siblings: number;
}

async function branchRow(venueId: number): Promise<BranchRow | undefined> {
  return (await getDb()
    .prepare(
      `SELECT v.id, v.name, v.business_id, v.published_at, v.closing_since,
              EXISTS (SELECT 1 FROM venue_applications a WHERE a.venue_id = v.id AND a.status = 'approved') AS went_live,
              (SELECT COUNT(*)::int FROM venues o WHERE o.business_id = v.business_id AND o.id <> v.id) AS siblings
         FROM venues v WHERE v.id = ?`
    )
    .get(venueId)) as BranchRow | undefined;
}

/** Who may remove a business's branch: the platform owner, or a manager of the whole business that may see it. */
function mayRemove(admin: Pick<Admin, "venueId" | "businessId" | "venueIds">, row: BranchRow): boolean {
  if (admin.venueId === null && admin.businessId === null) return true;
  return admin.businessId !== null && admin.businessId === row.business_id && (admin.venueIds === null || admin.venueIds.includes(row.id));
}

/** What the branch holds that keeps it, by kind, with counts; empty when it may be removed. */
export async function branchHoldings(venueId: number, byParent?: Map<string, ForeignKey[]>): Promise<Partial<Record<Holding, number>>> {
  const db = getDb();
  const keys = byParent ?? (await foreignKeysByParent());
  const holds: Partial<Record<Holding, number>> = {};
  const add = (h: Holding, n: number) => {
    if (n > 0) holds[h] = (holds[h] ?? 0) + n;
  };
  add("bookings", ((await db.prepare(BOOKINGS_HELD).get(venueId)) as { n: number }).n);
  for (const [parent, ids] of [["venues", "?"], ["courts", "(SELECT id FROM courts WHERE venue_id = ?)"]] as const) {
    for (const fk of keys.get(parent) ?? []) {
      const key = `${fk.child.replace(/"/g, "")}.${fk.column.replace(/"/g, "")}`;
      if (SET_UP.has(key)) continue;
      // Anything not classified keeps the branch: a new table is somebody's until somebody says it is not.
      const holding = HOLDS[key] ?? "customers";
      const where = parent === "venues" ? `${fk.column} = ?` : `${fk.column} IN ${ids}`;
      add(holding, Number(((await db.prepare(`SELECT COUNT(*)::int AS n FROM ${fk.child} WHERE ${where}`).get(venueId)) as { n: number }).n));
    }
  }
  for (const p of PEOPLE_IN_SET_UP) add(p.holding, Number(((await db.prepare(p.sql).get(venueId)) as { n: number }).n));
  return holds;
}

/** Whether this member of staff may remove the branch now, and why not. */
export async function removalRefusal(
  admin: Pick<Admin, "venueId" | "businessId" | "venueIds">,
  venueId: number,
  byParent?: Map<string, ForeignKey[]>
): Promise<RemovalRefusal | { ok: true; name: string; businessId: number }> {
  const row = await branchRow(venueId);
  if (!row) return { ok: false, code: "BRANCH_NOT_FOUND", error: "Branch not found.", status: 404 };
  if (!mayRemove(admin, row))
    return { ok: false, code: "BRANCH_NOT_YOURS", error: "Only the business's manager or the platform owner can remove a branch.", status: 403 };
  if (row.published_at !== null || row.went_live || row.closing_since !== null)
    return {
      ok: false,
      code: "BRANCH_LIVE",
      error: `${row.name} has gone live, so it is not removed: it closes for good through a close-down, which settles what its customers hold. Ask for one under Venues & staff → Close-down.`,
      status: 409,
    };
  if (row.business_id === null || row.siblings === 0)
    return {
      ok: false,
      code: "BRANCH_ONLY_ONE",
      error: `${row.name} is the business's only branch, so it is not removed here. A business that never goes live is cleared away by itself after a while.`,
      status: 409,
    };
  const holds = await branchHoldings(venueId, byParent);
  if (Object.keys(holds).length > 0)
    return {
      ok: false,
      code: "BRANCH_HOLDS",
      error: `${row.name} holds ${Object.entries(holds).map(([k, n]) => `${n} ${k}`).join(", ")}, so it is not removed.`,
      status: 409,
      holds,
    };
  return { ok: true, name: row.name, businessId: row.business_id };
}

/**
 * Remove a branch still being set up, all or nothing: what would stop the venue's row going is found from the foreign
 * keys and cleared (lib/drafts.ts `draftDeletionPlan`), the database cascading the rest, under a lock on the venue so a
 * booking or a sale being written now is seen. Its photos' files are removed once it has gone.
 */
export async function removeDraftBranch(
  admin: Pick<Admin, "venueId" | "businessId" | "venueIds">,
  venueId: number
): Promise<RemovalRefusal | { ok: true; name: string; businessId: number }> {
  const db = getDb();
  const photoKeys: string[] = [];
  const byParent = await foreignKeysByParent();
  const result = await db.transaction(async () => {
    await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(venueId);
    const may = await removalRefusal(admin, venueId, byParent);
    if (!may.ok) return may;
    photoKeys.push(
      ...((await db.prepare("SELECT key FROM venue_photos WHERE venue_id = ?").all(venueId)) as { key: string }[]).map((r) => r.key)
    );
    for (const sql of draftDeletionPlan(byParent, "venues", `id = ${Number(venueId)}`)) await db.prepare(sql).run();
    await db.prepare("DELETE FROM venues WHERE id = ?").run(venueId);
    return may;
  })();
  if (result.ok) await removeVenuePhotoFiles(photoKeys);
  return result;
}
