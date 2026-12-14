import { getDb, withTransaction } from "./db";
import { groupPlan, newPlanToken, validPlanToken, type GroupPlanView } from "./group-plans";
import { LISTED_PUBLICLY } from "./listing";
import { accountLocale, baseUrl, enqueue } from "./outbox";
import { linkIn } from "./link-locale";

const MAX_FOLLOWS = 20;
const MAX_FOLLOWERS = 100;
const NOTICE_PREFIX = "groupplan-notice:";

// No votes, payer details or contact information in the change fingerprint. A booking
// that has moved away from the exact linked session is no longer confirmed on this plan.
const STATE = `concat(p.recovery_revision, ':', CASE WHEN p.closed_at IS NULL THEN 'poll' ELSE 'closed' END,
  ':', COALESCE(p.selected_option, -1), ':',
  CASE WHEN p.booking_linked_at IS NULL THEN 'unlinked'
    WHEN EXISTS (
      SELECT 1 FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
      WHERE b.id = p.linked_booking_id AND b.user_id = p.owner_id AND c.id = p.proposed_court_id
        AND v.id = p.proposed_venue_id AND b.date::text = (p.dates::jsonb ->> p.selected_option)
        AND b.sport = (p.choices::jsonb ->> 'sport') AND b.start_min = p.proposed_start_min
        AND b.end_min = p.proposed_start_min + (p.choices::jsonb ->> 'minutes')::int
        AND b.status = 'confirmed' AND (b.payment_status = 'paid' OR b.deposit_paid > 0 OR b.hold_until IS NULL)
        AND ${LISTED_PUBLICLY} AND v.access = 'public'
    ) THEN 'confirmed' ELSE 'unavailable' END)`;

export type PlanFollowStatus = "signedOut" | "unverified" | "off" | "on";

export async function planFollowStatus(id: string, userId: number | null): Promise<PlanFollowStatus> {
  if (userId === null) return "signedOut";
  const row = await getDb().prepare(`
    SELECT email_confirmed_at IS NOT NULL AS verified,
      EXISTS (SELECT 1 FROM group_plan_followers WHERE plan_id = ? AND user_id = u.id) AS following
    FROM users u WHERE u.id = ?
  `).get(id, userId) as { verified: boolean; following: boolean } | undefined;
  if (row?.following) return "on"; // Opting out stays possible even after verification is lost.
  return row?.verified ? "off" : "unverified";
}

/** A session holder can follow only for themselves. The current state is the baseline, never a notice about history. */
export async function setPlanFollow(id: string, userId: number, on: boolean, scope?: number[]): Promise<boolean> {
  if (!validPlanToken(id) || typeof on !== "boolean") return false;
  return withTransaction(async () => {
    const db = getDb();
    if (!on) {
      await db.prepare("DELETE FROM group_plan_followers WHERE plan_id = ? AND user_id = ?").run(id, userId);
      return true;
    }
    const plan = await db.prepare(`
      SELECT ${STATE} AS state, p.proposed_venue_id FROM group_plans p
      WHERE p.id = ? AND p.expires_at > now() FOR UPDATE OF p
    `).get(id) as { state: string; proposed_venue_id: number | null } | undefined;
    if (!plan || (scope && plan.proposed_venue_id !== null && !scope.includes(plan.proposed_venue_id))) return false;
    const user = await db.prepare("SELECT id FROM users WHERE id = ? AND email_confirmed_at IS NOT NULL FOR UPDATE").get(userId);
    if (!user) return false;
    if (await db.prepare("SELECT 1 FROM group_plan_followers WHERE plan_id = ? AND user_id = ?").get(id, userId)) return true;
    const mine = await db.prepare("SELECT COUNT(*)::int AS n FROM group_plan_followers f JOIN group_plans p ON p.id = f.plan_id WHERE f.user_id = ? AND p.expires_at > now()").get(userId) as { n: number };
    const theirs = await db.prepare("SELECT COUNT(*)::int AS n FROM group_plan_followers WHERE plan_id = ?").get(id) as { n: number };
    if (mine.n >= MAX_FOLLOWS || theirs.n >= MAX_FOLLOWERS) return false;
    await db.prepare("INSERT INTO group_plan_followers (id, plan_id, user_id, last_state) VALUES (?, ?, ?, ?)").run(newPlanToken(), id, userId, plan.state);
    return true;
  });
}

/** Only this account's active follows; plan tokens never leave the signed-in list in email. */
export async function followedPlans(userId: number): Promise<GroupPlanView[]> {
  const rows = await getDb().prepare(`
    SELECT f.plan_id FROM group_plan_followers f JOIN group_plans p ON p.id = f.plan_id
    WHERE f.user_id = ? AND p.expires_at > now() ORDER BY f.followed_at DESC LIMIT ?
  `).all(userId, MAX_FOLLOWS) as { plan_id: string }[];
  const plans = await Promise.all(rows.map(r => groupPlan(r.plan_id, userId)));
  return plans.filter((p): p is GroupPlanView => p !== null);
}

/** Called by the existing outbox tick. At most 100 changed follows per pass;
 * recheck under a lock and commit the baseline and outbox entry together. */
export async function queueGroupPlanNotices(): Promise<number> {
  const db = getDb();
  const candidates = await db.prepare(`
    SELECT f.id FROM group_plan_followers f JOIN group_plans p ON p.id = f.plan_id
      JOIN users u ON u.id = f.user_id
    WHERE p.expires_at > now() AND u.email_confirmed_at IS NOT NULL AND f.last_state <> (${STATE})
    ORDER BY f.followed_at, f.id LIMIT 100
  `).all() as { id: string }[];
  let queued = 0;
  for (const candidate of candidates) {
    const made = await withTransaction(async () => {
      const row = await db.prepare(`
        SELECT f.user_id, f.last_state, f.notice_version, u.email, ${STATE} AS state
        FROM group_plan_followers f JOIN group_plans p ON p.id = f.plan_id JOIN users u ON u.id = f.user_id
        WHERE f.id = ? AND p.expires_at > now() AND u.email_confirmed_at IS NOT NULL FOR UPDATE OF f
      `).get(candidate.id) as { user_id: number; last_state: string; notice_version: number; email: string; state: string } | undefined;
      if (!row || row.state === row.last_state) return false;
      const version = row.notice_version + 1;
      const locale = await accountLocale(row.user_id);
      await enqueue({ venueId: null, kind: "programme", channel: "email", recipient: row.email, locale,
        subject: "poll.noticeSubject", body: "poll.noticeBody",
        vars: { link: linkIn(baseUrl() + "/my-plans", locale) },
        dedupeKey: `${NOTICE_PREFIX}${candidate.id}:${version}` });
      await db.prepare("UPDATE group_plan_followers SET last_state = ?, notice_version = ? WHERE id = ?").run(row.state, version, candidate.id);
      return true;
    });
    if (made) queued++;
  }
  return queued;
}

/** Recheck before sending, including retries after an unsubscribe, expiry or email-address change. */
export async function groupPlanNoticeStillAllowed(key: string, recipient: string): Promise<boolean> {
  const match = /^groupplan-notice:([a-f0-9]{36}):(\d+)$/.exec(key);
  if (!match) return false;
  return !!await getDb().prepare(`
    SELECT 1 FROM group_plan_followers f JOIN group_plans p ON p.id = f.plan_id JOIN users u ON u.id = f.user_id
    WHERE f.id = ? AND f.notice_version = ? AND p.expires_at > now() AND u.email_confirmed_at IS NOT NULL
      AND lower(u.email) = lower(?) AND f.last_state = (${STATE})
  `).get(match[1], Number(match[2]), recipient);
}
