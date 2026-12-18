import { getDb, withTransaction } from "./db";
import { LINKED_BOOKING_STANDS } from "./group-plan-booking";
import { planExpiry, validPlanToken, readPlanInput, type GroupPlanView } from "./group-plans";
import { isBookableDate, isPastSlot } from "./time";
import { MAX_VENUE_AHEAD_DAYS } from "./types";

/** Restart only once the shared booking no longer stands as the group was told (LINKED_BOOKING_STANDS): cancelled,
 * deleted, moved to another court or time, or at a venue no longer public. Keep the link. A fresh poll archives prior
 * totals and keeps the plan until the day after its new last date; an original-date recovery keeps its votes and expiry.
 * Never alter bookings or payments. */
export async function recoverGroupPlan(id: string, ownerId: number, option: number | string[], revision: number, scope?: number[]): Promise<boolean> {
  if (!validPlanToken(id) || (!Array.isArray(option) && (!Number.isInteger(option) || option < 0 || option > 2)) ||
      !Number.isSafeInteger(revision) || revision < 0 || revision >= 2147483647) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(`
      SELECT choices, dates, linked_booking_id, proposed_venue_id, recovery_revision, poll_revision, selected_option
      FROM group_plans p WHERE id = ? AND owner_id = ? AND expires_at > now()
        AND booking_linked_at IS NOT NULL AND recovery_revision = ? FOR UPDATE
    `).get(id, ownerId, revision) as {
      choices: string; dates: string; linked_booking_id: number | null;
      proposed_venue_id: number | null; recovery_revision: number; poll_revision: number; selected_option: number | null;
    } | undefined;
    if (!plan || (scope && (plan.proposed_venue_id === null || !scope.includes(plan.proposed_venue_id)))) return false;
    // The booking is locked first, so a move or cancellation in flight is seen whole.
    if (plan.linked_booking_id !== null) await db.prepare("SELECT id FROM bookings WHERE id = ? FOR UPDATE").get(plan.linked_booking_id);
    const stands = await db.prepare(`SELECT ${LINKED_BOOKING_STANDS} AS stands FROM group_plans p WHERE p.id = ?`).get(id) as { stands: boolean };
    if (stands.stands) return false;
    const choices = JSON.parse(plan.choices) as GroupPlanView["choices"];
    // Interest is separate from the original date ballots. Clear it only in a successful recovery below.
    if (Array.isArray(option)) {
      const fresh = readPlanInput({ ...choices, dates: option });
      if (!fresh) return false;
      const counts = await db.prepare("SELECT option_index, COUNT(*)::int AS n FROM group_plan_votes WHERE plan_id = ? GROUP BY option_index")
        .all(id) as { option_index: number; n: number }[];
      const dates = JSON.parse(plan.dates) as string[];
      const totals = dates.map((_, index) => counts.find(row => row.option_index === index)?.n ?? 0);
      // Archive aggregate totals only; old voter identifiers and choices are not carried into the new poll.
      await db.prepare("INSERT INTO group_plan_poll_history (plan_id, poll_revision, dates, vote_totals, selected_option) VALUES (?, ?, ?, ?, ?)")
        .run(id, plan.poll_revision, plan.dates, JSON.stringify(totals), plan.selected_option);
      await db.prepare("DELETE FROM group_plan_votes WHERE plan_id = ?").run(id);
      await db.prepare("DELETE FROM group_plan_interests WHERE plan_id = ?").run(id);
      await db.prepare("DELETE FROM group_plan_payment_shares WHERE plan_id = ?").run(id);
      await db.prepare(`
        UPDATE group_plans SET dates = ?, closed_at = NULL, selected_option = NULL,
          proposed_venue_id = NULL, proposed_court_id = NULL, proposed_start_min = NULL,
          linked_booking_id = NULL, booking_linked_at = NULL,
          recovery_revision = recovery_revision + 1, poll_revision = recovery_revision + 1,
          expires_at = GREATEST(expires_at, ?::timestamptz)
        WHERE id = ?
      `).run(JSON.stringify(fresh.dates), planExpiry(fresh.dates).toISOString(), id);
      return true;
    }
    const date = (JSON.parse(plan.dates) as string[])[option];
    if (!date || !isBookableDate(date, undefined, MAX_VENUE_AHEAD_DAYS) || isPastSlot(date, choices.toHour)) return false;
    await db.prepare("DELETE FROM group_plan_interests WHERE plan_id = ?").run(id);
    await db.prepare("DELETE FROM group_plan_payment_shares WHERE plan_id = ?").run(id);
    await db.prepare(`
      UPDATE group_plans SET selected_option = ?, proposed_venue_id = NULL, proposed_court_id = NULL,
        proposed_start_min = NULL, linked_booking_id = NULL, booking_linked_at = NULL,
        recovery_revision = recovery_revision + 1
      WHERE id = ?
    `).run(option, id);
    return true;
  });
}
