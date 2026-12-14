import { getDb, withTransaction } from "./db";
import { groupPlan, validPlanToken, type GroupPlanView } from "./group-plans";
import { groupPlanShareBookingId } from "./group-plan-court";
import { getBookingById } from "./store";
import { splitBar, splitFor, splitPath } from "./splits";

export interface GroupPlanPaymentShareView {
  published: boolean;
  canEnable: boolean;
  canDisable: boolean;
}

async function pinnedSplit(plan: GroupPlanView): Promise<number | null> {
  const row = await getDb().prepare(
    "SELECT split_id FROM group_plan_payment_shares WHERE plan_id = ? AND recovery_revision = ?"
  ).get(plan.id, plan.revision) as { split_id: number | string } | undefined;
  return row ? Number(row.split_id) : null;
}

/** The existing ordinary friends' split, never an opponent's half or a game's payment. */
async function activeSplit(plan: GroupPlanView, scope?: number[]) {
  const bookingId = await groupPlanShareBookingId(plan, scope);
  if (bookingId === null) return null;
  const booking = await getBookingById(bookingId);
  if (!booking || await splitBar(booking)) return null;
  const split = await splitFor(bookingId);
  return split && split.share > 0 && split.paid < split.parts - 1 ? split : null;
}

/** Only booleans cross the shared page boundary, not the split token, booking code, amount or payer list. */
export async function groupPlanPaymentShare(plan: GroupPlanView, scope?: number[]): Promise<GroupPlanPaymentShareView> {
  const pinned = await pinnedSplit(plan);
  if (!plan.owner && pinned === null) return { published: false, canEnable: false, canDisable: false };
  const split = await activeSplit(plan, scope);
  const published = split !== null && split.id === pinned;
  return { published, canEnable: plan.owner && split !== null && !published, canDisable: plan.owner && pinned !== null };
}

/** Resolve the exact opted-in split on every visit; a plan alone does not grant access to any other booking. */
export async function groupPlanPaymentSharePath(plan: GroupPlanView, scope?: number[]): Promise<string | null> {
  const pinned = await pinnedSplit(plan);
  if (pinned === null) return null;
  const split = await activeSplit(plan, scope);
  if (!split || split.id !== pinned || await pinnedSplit(plan) !== pinned) return null;
  return splitPath(split.token);
}

/** Explicit owner consent for this split and this recovery revision; never creates or changes a split. */
export async function setGroupPlanPaymentShare(id: string, ownerId: number, revision: number, enabled: boolean, scope?: number[]): Promise<boolean> {
  if (!validPlanToken(id) || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647 || typeof enabled !== "boolean") return false;
  return withTransaction(async () => {
    const db = getDb();
    const row = await db.prepare(`
      SELECT proposed_venue_id FROM group_plans WHERE id = ? AND owner_id = ?
        AND recovery_revision = ? AND expires_at > now() FOR UPDATE
    `).get(id, ownerId, revision) as { proposed_venue_id: number | null } | undefined;
    if (!row || (scope && (row.proposed_venue_id === null || !scope.includes(row.proposed_venue_id)))) return false;
    if (!enabled) {
      await db.prepare("DELETE FROM group_plan_payment_shares WHERE plan_id = ? AND recovery_revision = ?").run(id, revision);
      return true;
    }
    const plan = await groupPlan(id, ownerId);
    if (!plan?.owner) return false;
    const bookingId = await groupPlanShareBookingId(plan, scope);
    if (bookingId === null) return false;
    // Same plan -> booking lock order as recovery and linkage. Split changes also lock the booking.
    const booking = await db.prepare("SELECT id FROM bookings WHERE id = ? AND user_id = ? FOR UPDATE").get(bookingId, ownerId);
    if (!booking) return false;
    const split = await activeSplit(plan, scope);
    if (!split || split.bookingId !== bookingId) return false;
    await db.prepare(`
      INSERT INTO group_plan_payment_shares (plan_id, recovery_revision, split_id) VALUES (?, ?, ?)
      ON CONFLICT (plan_id) DO UPDATE SET recovery_revision = excluded.recovery_revision, split_id = excluded.split_id
    `).run(id, revision, split.id);
    return true;
  });
}
