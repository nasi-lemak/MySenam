import { createHash } from "crypto";
import { getDb } from "./db";
import { benefitsOf, type MembershipPlan } from "./membership-plans";
import { membershipById } from "./store";
import { localDateOf, slotStartsAt } from "./time";
import type { MembershipBenefits } from "./types";
import { venueZoneOf } from "./zones";

/**
 * Seven days' notice before changed benefits apply to an automatic renewal (B169; the owner's decision of 15 December
 * 2026, ADR 0115; docs/features/pricing.md#where-a-renewal-stands). A term keeps the benefits it was sold with
 * (ADR 0071); the next term an automatic renewal makes takes the plan's changed benefits only where an email naming
 * exactly those benefits was sent to the account seven full days or more before the renewal: before the start of the
 * day the new term starts (in the venue's time) and before the provider's own time of payment, whichever is earlier.
 * Otherwise the next term keeps the previous term's benefits and version. Every change counts, better or worse. What
 * is charged is never delayed or changed here.
 *
 * What the member was told and what each renewal was given are kept (migration 0505): `membership_renewal_notices`
 * when a renewal email is written, `membership_renewal_terms` when a renewal's term is sold.
 */
export const CHANGED_RENEWAL_NOTICE_DAYS = 7;
/** An email written later than this before the deadline says the change comes too late: the outbox may take a while. */
export const NOTICE_MARGIN_MINUTES = 60;

function fingerprint(b: MembershipBenefits): string {
  const classes = b.classesIncluded;
  return createHash("sha256").update(JSON.stringify({
    ratePercent: b.ratePercent, aheadDays: b.aheadDays, scope: b.scope,
    admitsEntry: b.admitsEntry, admitsEntrySport: b.admitsEntry ? b.admitsEntrySport : null,
    extendOnSuspension: b.extendOnSuspension,
    classesIncluded: { kind: classes.kind, perMonth: classes.perMonth, activities: classes.activities ? [...classes.activities].sort() : null },
  })).digest("hex");
}

/** The exact terms sent to this term's holder, not merely a plan id or a queued reminder. */
export function renewalTermsKey(membershipId: number, expiresOn: string, next: MembershipBenefits | null): string {
  return `renewing:${membershipId}:${expiresOn}:${next ? fingerprint(next) : "same"}`;
}

/** The latest moment a notice of changed benefits may be sent for a renewal whose new term starts on `renewsOn`, in `zone`. */
export function noticeDeadline(renewsOn: string, zone: string): Date {
  return new Date(slotStartsAt(renewsOn, 0, zone).getTime() - CHANGED_RENEWAL_NOTICE_DAYS * 86_400_000);
}

/** Whether a notice written at `now` is in time for that renewal (with the outbox's margin). */
export function noticeInTime(renewsOn: string, zone: string, now = new Date()): boolean {
  return now.getTime() + NOTICE_MARGIN_MINUTES * 60_000 <= noticeDeadline(renewsOn, zone).getTime();
}

interface SentNotice {
  id: number;
  dedupe_key: string;
  sent_at: string | Date;
}

/** The latest renewal email about this term sent to `email` up to `until`: the outbox's own record of it, while it is kept. */
async function latestSentNotice(venueId: number, membershipId: number, email: string, until: Date): Promise<SentNotice | undefined> {
  return (await getDb()
    .prepare(
      `SELECT id, dedupe_key, sent_at::timestamptz AS sent_at
         FROM messages
        WHERE venue_id = ? AND kind = 'customer_notice' AND channel = 'email'
          AND status = 'sent' AND sent_at IS NOT NULL AND lower(recipient) = lower(?)
          AND dedupe_key LIKE ? AND sent_at::timestamptz <= ?::timestamptz
        ORDER BY sent_at::timestamptz DESC, id DESC LIMIT 1`
    )
    .get(venueId, email, `renewing:${membershipId}:%`, until.toISOString())) as SentNotice | undefined;
}

const stamp = (v: string | Date) => (v instanceof Date ? v : new Date(v)).toISOString();

/**
 * What the account page says about a scheduled renewal whose plan changed (`next`): `applies` where a notice of exactly
 * these benefits was sent in time (`sentOn`, the venue's date), `pending` while there is still time to send one, `kept` once there is not.
 * Judged by the renewal day shown (`renewsOn`), as the renewal itself is.
 */
export async function changeOutlook(
  venueId: number, membershipId: number, expiresOn: string, userId: number, next: MembershipBenefits, renewsOn: string, zone: string, now = new Date()
): Promise<{ outlook: "applies" | "pending" | "kept"; sentOn: string | null }> {
  const deadline = noticeDeadline(renewsOn, zone);
  const user = (await getDb().prepare("SELECT email FROM users WHERE id = ?").get(userId)) as { email: string | null } | undefined;
  const notice = user?.email ? await latestSentNotice(venueId, membershipId, user.email, deadline) : undefined;
  if (notice && notice.dedupe_key === renewalTermsKey(membershipId, expiresOn, next)) return { outlook: "applies", sentOn: localDateOf(stamp(notice.sent_at), zone) };
  return { outlook: user?.email && now.getTime() < deadline.getTime() ? "pending" : "kept", sentOn: null };
}

/** A renewal email just written (lib/standing-notices.ts): what it said, kept after the outbox forgets it (migration 0505). */
export async function recordRenewalNotice(input: {
  venueId: number; membershipId: number; userId: number; expiresOn: string; renewsOn: string;
  planId: number | null; planVersion: number | null; next: MembershipBenefits | null; applies: boolean | null; termsKey: string; messageId: number | null;
}): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO membership_renewal_notices (venue_id, membership_id, user_id, expires_on, renews_on, plan_id, plan_version, benefits, applies, terms_key, message_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?)
       ON CONFLICT (terms_key) DO NOTHING`
    )
    .run(input.venueId, input.membershipId, input.userId, input.expiresOn, input.renewsOn, input.planId, input.planVersion,
      input.next ? JSON.stringify(input.next) : null, input.applies, input.termsKey, input.messageId);
}

/** Whether each recorded notice still waiting was sent or given up on, copied from the outbox while it keeps the email. */
export async function syncRenewalNoticeDelivery(): Promise<number> {
  return (await getDb()
    .prepare(
      `UPDATE membership_renewal_notices n
          SET status = CASE WHEN m.status = 'sent' THEN 'sent' ELSE 'not_sent' END,
              sent_at = CASE WHEN m.status = 'sent' THEN m.sent_at::timestamptz ELSE NULL END
         FROM messages m
        WHERE n.status = 'queued' AND m.id = n.message_id AND m.status IN ('sent', 'abandoned')`
    )
    .run()).changes;
}

export type RenewalReason =
  | "same" | "no_previous" | "no_snapshot" | "notice"
  | "no_payment_time" | "no_address" | "no_notice" | "late_notice" | "other_terms";

export interface RenewalBenefitsSnapshot {
  benefits: MembershipBenefits;
  version: number | null;
  /** What decided it, for `membership_renewal_terms`. */
  decision: {
    applied: "plan" | "previous";
    reason: RenewalReason;
    previousId: number | null;
    planVersion: number;
    notice: { key: string; sentAt: string } | null;
  };
}

/**
 * The benefits the next term of an automatic renewal takes (see the top). `startsOn` is the day the new term starts,
 * `paidAt` the provider's actual time of payment (never the webhook's arrival). Missing evidence, including older short
 * notice hashes, is no notice; a later notice naming other benefits defeats an older matching one. A historical term with
 * no snapshot cannot be reconstructed: the plan's benefits apply, as before ADR 0071.
 */
export async function benefitsForRenewal(
  subscriptionId: string, userId: number, plan: MembershipPlan, paidAt: string | null, startsOn: string
): Promise<RenewalBenefitsSnapshot> {
  const latest = { benefits: benefitsOf(plan), version: plan.version };
  const decided = (applied: "plan" | "previous", reason: RenewalReason, previousId: number | null, notice: SentNotice | undefined = undefined) => ({
    applied, reason, previousId, planVersion: plan.version, notice: notice ? { key: notice.dedupe_key, sentAt: stamp(notice.sent_at) } : null,
  });
  const row = (await getDb().prepare(
    `SELECT s.membership_id, u.email, v.time_zone, v.lat, v.lng FROM membership_subscriptions s
       JOIN memberships m ON m.id = s.membership_id
       JOIN users u ON u.id = s.user_id
       JOIN venues v ON v.id = s.venue_id
      WHERE s.subscription_id = ? AND s.user_id = ? AND s.venue_id = ? AND s.plan_id = ?
        AND m.user_id = s.user_id AND m.venue_id = s.venue_id`
  ).get(subscriptionId, userId, plan.venueId, plan.id)) as { membership_id: number; email: string | null; time_zone: string | null; lat: number | null; lng: number | null } | undefined;
  if (!row) return { ...latest, decision: decided("plan", "no_previous", null) };
  const previous = await membershipById(row.membership_id);
  const saved = previous?.benefits;
  if (!previous || !saved || saved.source === "live") return { ...latest, decision: decided("plan", "no_snapshot", previous?.id ?? row.membership_id) };
  const old = { benefits: benefitsOf(saved), version: saved.version };
  if (fingerprint(old.benefits) === fingerprint(latest.benefits)) return { ...latest, decision: decided("plan", "same", previous.id) };
  const paid = paidAt ? Date.parse(paidAt) : NaN;
  if (!Number.isFinite(paid)) return { ...old, decision: decided("previous", "no_payment_time", previous.id) };
  if (!row.email) return { ...old, decision: decided("previous", "no_address", previous.id) };

  // The most recent notice before the actual charge must describe the exact current benefits, and have been sent seven
  // days before both the charge and the day the new term starts. Never the queue's time or the webhook's arrival.
  const deadline = Math.min(paid - CHANGED_RENEWAL_NOTICE_DAYS * 86_400_000, noticeDeadline(startsOn, venueZoneOf(row)).getTime());
  const notice = await latestSentNotice(plan.venueId, previous.id, row.email, new Date(paid));
  if (!notice) return { ...old, decision: decided("previous", "no_notice", previous.id) };
  if (notice.dedupe_key !== renewalTermsKey(previous.id, previous.expiresOn, latest.benefits)) return { ...old, decision: decided("previous", "other_terms", previous.id, notice) };
  if (Date.parse(stamp(notice.sent_at)) > deadline) return { ...old, decision: decided("previous", "late_notice", previous.id, notice) };
  return { ...latest, decision: decided("plan", "notice", previous.id, notice) };
}

/** What a renewal's new term was given and why (migration 0505), once per term. */
export async function recordRenewalTerms(
  membershipId: number, venueId: number, subscriptionId: string, paidAt: string | null, given: RenewalBenefitsSnapshot
): Promise<void> {
  const d = given.decision;
  const paid = paidAt && Number.isFinite(Date.parse(paidAt)) ? new Date(paidAt).toISOString() : null;
  await getDb()
    .prepare(
      `INSERT INTO membership_renewal_terms
         (membership_id, previous_membership_id, venue_id, subscription_id, paid_at, applied, reason, plan_version, benefits_version, notice_key, notice_id, notice_sent_at)
       VALUES (?, ?, ?, ?, ?::timestamptz, ?, ?, ?, ?, ?, (SELECT id FROM membership_renewal_notices WHERE terms_key = ?), ?::timestamptz)
       ON CONFLICT (membership_id) DO NOTHING`
    )
    .run(membershipId, d.previousId, venueId, subscriptionId, paid, d.applied, d.reason, d.planVersion, given.version,
      d.notice?.key ?? null, d.notice?.key ?? null, d.notice?.sentAt ?? null);
}
