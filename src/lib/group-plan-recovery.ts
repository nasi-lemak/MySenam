import { getDb, withTransaction } from "./db";
import { validPlanToken, type GroupPlanView } from "./group-plans";
import { isBookableDate, isPastSlot } from "./time";
import { MAX_VENUE_AHEAD_DAYS } from "./types";

/** Restart only after the previous booking is cancelled or deleted, never merely hidden or moved.
 * Keep the link, original date options, votes and expiry. Do not alter bookings or payments. */
export async function recoverGroupPlan(id: string, ownerId: number, option: number, revision: number, scope?: number[]): Promise<boolean> {
  if (!validPlanToken(id) || !Number.isInteger(option) || option < 0 || option > 2 ||
      !Number.isSafeInteger(revision) || revision < 0 || revision >= 2147483647) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(`
      SELECT choices, dates, linked_booking_id, proposed_venue_id, recovery_revision
      FROM group_plans WHERE id = ? AND owner_id = ? AND expires_at > now()
        AND booking_linked_at IS NOT NULL AND recovery_revision = ? FOR UPDATE
    `).get(id, ownerId, revision) as {
      choices: string; dates: string; linked_booking_id: number | null;
      proposed_venue_id: number | null; recovery_revision: number;
    } | undefined;
    if (!plan || (scope && (plan.proposed_venue_id === null || !scope.includes(plan.proposed_venue_id)))) return false;
    if (plan.linked_booking_id !== null) {
      const previous = await db.prepare("SELECT status FROM bookings WHERE id = ? FOR UPDATE")
        .get(plan.linked_booking_id) as { status: string } | undefined;
      if (previous && previous.status !== "cancelled") return false;
    }
    const date = (JSON.parse(plan.dates) as string[])[option];
    const choices = JSON.parse(plan.choices) as GroupPlanView["choices"];
    if (!date || !isBookableDate(date, undefined, MAX_VENUE_AHEAD_DAYS) || isPastSlot(date, choices.toHour)) return false;
    await db.prepare(`
      UPDATE group_plans SET selected_option = ?, proposed_venue_id = NULL, proposed_court_id = NULL,
        proposed_start_min = NULL, linked_booking_id = NULL, booking_linked_at = NULL,
        recovery_revision = recovery_revision + 1
      WHERE id = ?
    `).run(option, id);
    return true;
  });
}
