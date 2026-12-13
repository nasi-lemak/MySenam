import { createHash } from "crypto";
import { getDb } from "./db";
import { benefitsOf, type MembershipPlan } from "./membership-plans";
import { membershipById } from "./store";
import type { MembershipBenefits } from "./types";

/** Draft policy: allow a full seven days after notice was sent before changing an automatic renewal's benefits. */
export const CHANGED_RENEWAL_NOTICE_DAYS = 7;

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

export interface RenewalBenefitsSnapshot {
  benefits: MembershipBenefits;
  version: number | null;
}

/**
 * Payment is never delayed or changed here. Apply the terms that were actually
 * sold before unless the current terms were sent to the account at least seven
 * days before the provider's actual paid timestamp. Missing evidence (including
 * older short notice hashes) is not notice. A later conflicting sent notice
 * defeats an older matching one. This intentionally covers all changed snapshot
 * benefits, since mixed changes cannot safely be called improvements.
 * A historical term with no snapshot cannot be reconstructed.
 */
export async function benefitsForRenewal(
  subscriptionId: string, userId: number, plan: MembershipPlan, paidAt: string | null
): Promise<RenewalBenefitsSnapshot> {
  const latest = { benefits: benefitsOf(plan), version: plan.version };
  const row = (await getDb().prepare(
    `SELECT s.membership_id, u.email FROM membership_subscriptions s
       JOIN memberships m ON m.id = s.membership_id
       JOIN users u ON u.id = s.user_id
      WHERE s.subscription_id = ? AND s.user_id = ? AND s.venue_id = ? AND s.plan_id = ?
        AND m.user_id = s.user_id AND m.venue_id = s.venue_id`
  ).get(subscriptionId, userId, plan.venueId, plan.id)) as { membership_id: number; email: string } | undefined;
  if (!row) return latest;
  const previous = await membershipById(row.membership_id);
  const saved = previous?.benefits;
  if (!previous || !saved || saved.source === "live") return latest;
  const old = { benefits: benefitsOf(saved), version: saved.version };
  if (fingerprint(old.benefits) === fingerprint(latest.benefits)) return latest;
  if (!paidAt || !Number.isFinite(Date.parse(paidAt)) || !row.email) return old;

  // The most recent notice before the actual charge must describe the exact
  // current benefits. Do not trust queue creation time or webhook arrival time.
  const notice = (await getDb().prepare(
    `SELECT dedupe_key, sent_at::timestamptz <= ?::timestamptz AS timely
       FROM messages
      WHERE venue_id = ? AND kind = 'customer_notice' AND channel = 'email'
        AND status = 'sent' AND sent_at IS NOT NULL AND lower(recipient) = lower(?)
        AND dedupe_key LIKE ? AND sent_at::timestamptz <= ?::timestamptz
      ORDER BY sent_at::timestamptz DESC, id DESC LIMIT 1`
  ).get(new Date(Date.parse(paidAt) - CHANGED_RENEWAL_NOTICE_DAYS * 86_400_000).toISOString(),
    plan.venueId, row.email, `renewing:${previous.id}:%`, paidAt)) as { dedupe_key: string; timely: boolean } | undefined;
  return notice?.timely && notice.dedupe_key === renewalTermsKey(previous.id, previous.expiresOn, latest.benefits) ? latest : old;
}
