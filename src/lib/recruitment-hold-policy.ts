/** Proposed recruitment windows, separate from payment holds and from a game with a standing booking.
 * A future capacity-claim writer must not be enabled until expiry, checkout conversion, release and venue approval are verified.
 */
export const RECRUITMENT_HOLDS_READY = false;
export const RECRUITMENT_HOLD_LIMITS = {
  minMinutes: 15,
  maxMinutes: 120,
  minActive: 1,
  maxActive: 3,
  minResaleMinutes: 120,
  maxResaleMinutes: 1440,
  accountCooldownMinutes: 1440,
} as const;

export interface RecruitmentHoldPolicy {
  /** Null means not even a proposed recruitment hold is allowed. */
  minutes: number | null;
  maxActive: number;
  resaleMinutes: number;
}

export const DEFAULT_RECRUITMENT_HOLD_POLICY: Readonly<RecruitmentHoldPolicy> = {
  minutes: null, maxActive: 1, resaleMinutes: RECRUITMENT_HOLD_LIMITS.minResaleMinutes,
};

function int(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function readRecruitmentHoldPolicy(body: Record<string, unknown>): RecruitmentHoldPolicy | null {
  const { minutes, maxActive, resaleMinutes } = body;
  const l = RECRUITMENT_HOLD_LIMITS;
  if ((minutes !== null && !int(minutes, l.minMinutes, l.maxMinutes)) ||
      !int(maxActive, l.minActive, l.maxActive) || !int(resaleMinutes, l.minResaleMinutes, l.maxResaleMinutes)) return null;
  return { minutes, maxActive, resaleMinutes };
}

/** Hypothetical facts, not proofs of availability, approval or identity. A future writer must obtain
 * them under its own plan, venue, account and inventory locks and use the ordinary claim constraints.
 */
export interface RecruitmentHoldFacts {
  ownerVerified: boolean;
  currentUnbookedProposal: boolean;
  managerApprovedExactProposal: boolean;
  ordinaryPaidWholeCourt: boolean;
  liveAvailable: boolean;
  /** Venue takes payment online to hold ordinary bookings; conversion cannot fall back to a counter promise. */
  onlinePaymentRequired: boolean;
  planAlreadyUsedHold: boolean;
  activeForAccount: number;
  activeForVenue: number;
  /** Most recent capacity hold created by this account across venues, even if released or expired. */
  lastAccountHoldAtMs: number | null;
  sessionStartsAtMs: number;
  planExpiresAtMs: number;
}

export type RecruitmentHoldPreview =
  | { ok: true; expiresAtMs: number; minutes: number }
  | { ok: false; reason: "disabled" | "invalid" | "ineligible" | "approvalRequired" | "planUsed" | "accountLimit" | "venueLimit" | "cooldown" | "tooLate" };

const MINUTE = 60_000;
const instant = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

/** A pure candidate calculation, not a grant. No timer, database write, reservation, payment or public
 * availability change follows. This is deliberately independent of the rollout gate so tests can exercise
 * the proposed rules before a real writer or approval workflow exists.
 */
export function previewRecruitmentHold(
  policy: RecruitmentHoldPolicy, facts: RecruitmentHoldFacts, requestedMinutes: number, nowMs: number,
): RecruitmentHoldPreview {
  const l = RECRUITMENT_HOLD_LIMITS;
  if (!readRecruitmentHoldPolicy({ ...policy }) || !instant(nowMs) || !instant(facts.sessionStartsAtMs) ||
      !instant(facts.planExpiresAtMs) || !int(facts.activeForAccount, 0, 2147483647) ||
      !int(facts.activeForVenue, 0, 2147483647) ||
      (facts.lastAccountHoldAtMs !== null && (!instant(facts.lastAccountHoldAtMs) || facts.lastAccountHoldAtMs > nowMs)) ||
      !int(requestedMinutes, l.minMinutes, l.maxMinutes)) return { ok: false, reason: "invalid" };
  if (policy.minutes === null) return { ok: false, reason: "disabled" };
  if (requestedMinutes > policy.minutes) return { ok: false, reason: "invalid" };
  if (facts.ownerVerified !== true || facts.currentUnbookedProposal !== true || facts.ordinaryPaidWholeCourt !== true ||
      facts.liveAvailable !== true || facts.onlinePaymentRequired !== true) return { ok: false, reason: "ineligible" };
  if (facts.managerApprovedExactProposal !== true) return { ok: false, reason: "approvalRequired" };
  if (facts.planAlreadyUsedHold !== false) return { ok: false, reason: "planUsed" };
  if (facts.activeForAccount >= 1) return { ok: false, reason: "accountLimit" };
  if (facts.activeForVenue >= policy.maxActive) return { ok: false, reason: "venueLimit" };
  if (facts.lastAccountHoldAtMs !== null && nowMs - facts.lastAccountHoldAtMs < l.accountCooldownMinutes * MINUTE)
    return { ok: false, reason: "cooldown" };
  // Reserve at most the requested duration and leave the venue a resale window. Round down to
  // complete minutes, never extend to or beyond the session's start or the plan's expiry.
  const minutes = Math.min(requestedMinutes, Math.floor((Math.min(
    facts.sessionStartsAtMs - policy.resaleMinutes * MINUTE, facts.planExpiresAtMs,
  ) - nowMs) / MINUTE));
  if (minutes < l.minMinutes) return { ok: false, reason: "tooLate" };
  return { ok: true, expiresAtMs: nowMs + minutes * MINUTE, minutes };
}
