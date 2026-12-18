import { getDb, withTransaction } from "./db";
import { validPlanToken, type GroupPlanView } from "./group-plans";
import { isPastSlot } from "./time";

/** A count of account responses, not a roster or promise to play or pay. */
export const MAX_PLAN_INTERESTS = 50;
export type GroupPlanInterestView =
  | { owner: true; count: number }
  | { owner: false; mine: boolean; access: "yes" | "signIn" | "confirmEmail" };

type InterestPlan = {
  owner_id: number;
  choices: string;
  dates: string;
  selected_option: number;
};

function currentWindow(plan: InterestPlan): boolean {
  const date = (JSON.parse(plan.dates) as string[])[plan.selected_option];
  const { toHour } = JSON.parse(plan.choices) as GroupPlanView["choices"];
  return !!date && !isPastSlot(date, toHour);
}

function validRevision(revision: number) {
  return Number.isSafeInteger(revision) && revision >= 0 && revision <= 2147483647;
}

/** Only the organiser sees the aggregate. A visitor sees only their own response and access requirement.
 * Scope is the selected date, activity, area and broad time window, never the organiser's private court suggestion. */
export async function groupPlanInterest(id: string, userId: number | null, revision: number): Promise<GroupPlanInterestView | null> {
  if (!validPlanToken(id) || !validRevision(revision)) return null;
  const row = await getDb().prepare(`
    SELECT p.owner_id, p.choices, p.dates, p.selected_option,
      CASE WHEN p.owner_id = ? THEN (SELECT COUNT(*)::int FROM group_plan_interests i
        WHERE i.plan_id = p.id AND i.recovery_revision = p.recovery_revision) ELSE NULL END AS n,
      EXISTS (SELECT 1 FROM group_plan_interests i WHERE i.plan_id = p.id
        AND i.recovery_revision = p.recovery_revision AND i.user_id = ?) AS mine,
      EXISTS (SELECT 1 FROM users WHERE id = ? AND email_confirmed_at IS NOT NULL) AS confirmed
    FROM group_plans p WHERE p.id = ? AND p.recovery_revision = ? AND p.expires_at > now()
      AND p.closed_at IS NOT NULL AND p.selected_option IS NOT NULL AND p.booking_linked_at IS NULL
  `).get(userId ?? 0, userId ?? 0, userId ?? 0, id, revision) as
    (InterestPlan & { n: number | null; mine: boolean; confirmed: boolean }) | undefined;
  if (!row || !currentWindow(row)) return null;
  if (row.owner_id === userId) return { owner: true, count: row.n ?? 0 };
  return { owner: false, mine: row.mine, access: userId === null ? "signIn" : row.confirmed ? "yes" : "confirmEmail" };
}

export type InterestResult = "ok" | "closed" | "confirmEmail" | "full";

/** One account, not one browser. An affirmative response is optional and revocable, never inferred from a ballot.
 * The same plan lock as linking/recovery serialises changes and fences stale pages. */
export async function setGroupPlanInterest(id: string, userId: number, revision: number, interested: boolean): Promise<InterestResult> {
  if (!validPlanToken(id) || !validRevision(revision) || typeof interested !== "boolean") return "closed";
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(`
      SELECT owner_id, choices, dates, selected_option FROM group_plans WHERE id = ?
        AND recovery_revision = ? AND expires_at > now() AND closed_at IS NOT NULL
        AND selected_option IS NOT NULL AND booking_linked_at IS NULL FOR UPDATE
    `).get(id, revision) as InterestPlan | undefined;
    if (!plan || plan.owner_id === userId || !currentWindow(plan)) return "closed";
    if (!interested) {
      await db.prepare("DELETE FROM group_plan_interests WHERE plan_id = ? AND user_id = ? AND recovery_revision = ?")
        .run(id, userId, revision);
      return "ok";
    }
    if (!(await db.prepare("SELECT id FROM users WHERE id = ? AND email_confirmed_at IS NOT NULL").get(userId)))
      return "confirmEmail";
    const { n, mine } = await db.prepare(`
      SELECT COUNT(*)::int AS n, COALESCE(bool_or(user_id = ?), false) AS mine
      FROM group_plan_interests WHERE plan_id = ? AND recovery_revision = ?
    `).get(userId, id, revision) as { n: number; mine: boolean };
    if (!mine && n >= MAX_PLAN_INTERESTS) return "full";
    await db.prepare(`
      INSERT INTO group_plan_interests (plan_id, user_id, recovery_revision) VALUES (?, ?, ?)
      ON CONFLICT (plan_id, user_id) DO UPDATE
        SET recovery_revision = excluded.recovery_revision, expressed_at = now()
        WHERE group_plan_interests.recovery_revision <> excluded.recovery_revision
    `).run(id, userId, revision);
    return "ok";
  });
}
