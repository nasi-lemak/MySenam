import { getDb, withTransaction } from "./db";
import { accountLocale, baseUrl, enqueue } from "./outbox";
import { linkIn } from "./link-locale";
import { recruitmentWorkflowReady } from "./recruitment-workflow-ready";
import { RECRUITMENT_LATEST, RECRUITMENT_STATE, type RecruitmentRequestState } from "./group-plan-recruitment-state";
import type { Phrase } from "./i18n";

const PREFIX = "recruitment-notice:";
const STATES = {
  held: "recruit.noticeHeld", expired: "recruit.noticeExpired", declined: "recruit.noticeDeclined",
  released: "recruit.noticeReleased", invalidated: "recruit.noticeInvalidated",
} as const satisfies Partial<Record<RecruitmentRequestState, Phrase>>;
type NoticeState = keyof typeof STATES;
const isNoticeState = (value: string): value is NoticeState => Object.prototype.hasOwnProperty.call(STATES, value);
const CURRENT = `FROM group_plan_recruitment_requests r
  JOIN group_plans p ON p.id = r.plan_id AND p.owner_id = r.owner_id
  JOIN users u ON u.id = r.owner_id`;
const ELIGIBLE = `p.expires_at > clock_timestamp() AND p.booking_linked_at IS NULL
  AND u.email_confirmed_at IS NOT NULL AND ${RECRUITMENT_LATEST}`;
const OWED = `(r.notice_state IS NULL OR r.notice_state IN ('held','expired'))
  AND (${RECRUITMENT_STATE}) IN ('held','expired','declined','released','invalidated')
  AND r.notice_state IS DISTINCT FROM (${RECRUITMENT_STATE})`;

/** Mirroring the owner screen, queue only the latest request's current
 * decision. No mail on submission or voluntary withdrawal and no second
 * payment/booking notification. Expiry is detected even without a visit
 * or an explicit grant expiry sweep. A crash cannot advance the notice
 * marker without writing the existing outbox row in the same transaction. */
export async function queueRecruitmentNotices(): Promise<number> {
  if (!recruitmentWorkflowReady()) return 0;
  const db = getDb();
  const candidates = await db.prepare(`SELECT r.id ${CURRENT}
    WHERE ${ELIGIBLE} AND ${OWED}
    ORDER BY CASE WHEN (${RECRUITMENT_STATE}) = 'held' THEN 0 ELSE 1 END,
      COALESCE(r.grant_expires_at, r.request_expires_at), r.id LIMIT 100`).all() as { id: number }[];
  let queued = 0;
  for (const candidate of candidates) {
    const made = await withTransaction(async () => {
      const row = await db.prepare(`SELECT r.owner_id, u.email, ${RECRUITMENT_STATE} AS state
        ${CURRENT} WHERE r.id = ? AND ${ELIGIBLE} AND ${OWED}
        FOR UPDATE OF r SKIP LOCKED`).get(candidate.id) as { owner_id: number; email: string; state: string } | undefined;
      if (!row || !isNoticeState(row.state)) return false;
      const locale = await accountLocale(row.owner_id);
      // Only their verified account address, not a booking phone, friend,
      // WhatsApp number or venue inbox. No plan token, slot or payment link.
      await enqueue({ venueId: null, kind: "programme", channel: "email", recipient: row.email, locale,
        subject: "recruit.noticeSubject", body: STATES[row.state],
        vars: { link: linkIn(baseUrl() + "/my-plans", locale) },
        dedupeKey: `${PREFIX}${candidate.id}:${row.state}` });
      await db.prepare("UPDATE group_plan_recruitment_requests SET notice_state = ? WHERE id = ?").run(row.state, candidate.id);
      return true;
    });
    if (made) queued++;
  }
  return queued;
}

/** Delivery and every retry recheck the current decision, ownership /
 * verification, address, plan lifetime, latest-request rule and gates.
 * This also makes a queued approval obsolete after conversion or expiry. */
export async function recruitmentNoticeStillAllowed(key: string, recipient: string): Promise<boolean> {
  if (!recruitmentWorkflowReady()) return false;
  const match = /^recruitment-notice:([1-9]\d{0,9}):([a-z]+)$/.exec(key);
  if (!match || Number(match[1]) > 2147483647 || !isNoticeState(match[2])) return false;
  return !!await getDb().prepare(`SELECT 1 ${CURRENT}
    WHERE r.id = ? AND r.notice_state = ? AND (${RECRUITMENT_STATE}) = ?
      AND lower(u.email) = lower(?) AND ${ELIGIBLE}`).get(Number(match[1]), match[2], match[2], recipient);
}

/** Only the owner's displayed plans; never query or decorate followed plans.
 * Limit the parameter set independently of the page's existing 20-plan cap. */
export async function ownedRecruitmentStatuses(ownerId: number, planIds: string[]): Promise<Map<string, RecruitmentRequestState>> {
  if (!recruitmentWorkflowReady() || !planIds.length) return new Map();
  const ids = [...new Set(planIds)].slice(0, 20);
  const rows = await getDb().prepare(`SELECT r.plan_id, ${RECRUITMENT_STATE} AS state
    FROM group_plan_recruitment_requests r JOIN group_plans p ON p.id = r.plan_id AND p.owner_id = r.owner_id
    WHERE r.owner_id = ? AND p.expires_at > clock_timestamp() AND p.booking_linked_at IS NULL
      AND r.plan_id IN (${ids.map(() => "?").join(",")}) AND ${RECRUITMENT_LATEST}`).all(ownerId, ...ids) as { plan_id: string; state: RecruitmentRequestState }[];
  return new Map(rows.map(row => [row.plan_id, row.state]));
}
