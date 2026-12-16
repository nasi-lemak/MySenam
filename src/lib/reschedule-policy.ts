import { getDb } from "./db";

/** Public to the booking's authorised customer only. Null limits mean unlimited. */
export interface RescheduleAllowance {
  maxCustomerChanges: number | null;
  remainingChanges: number | null;
  latestDate: string | null;
  /** The effective notice in hours, where a separate rule was sold. */
  noticeHours?: number;
  feeDueCents?: number;
}

export interface ReschedulePolicy {
  maxCustomerChanges: number | null;
  maxPostponementDays: number | null;
  /** Omitted on older writes: preserve the existing setting; null inherits cancellation notice. */
  minNoticeHours?: number | null;
  keepPromoWindow?: boolean;
  /** Both supplied together; 0 fee disables paid changes. */
  feeCents?: number;
  freeChanges?: number;
}

export async function venueReschedulePolicy(venueId: number): Promise<ReschedulePolicy> {
  const row = (await getDb().prepare("SELECT reschedule_max_changes, reschedule_max_postponement_days, reschedule_notice_hours, reschedule_keep_promo_window, reschedule_fee_cents, reschedule_free_changes FROM venues WHERE id = ?").get(venueId)) as
    | { reschedule_max_changes: number | null; reschedule_max_postponement_days: number | null; reschedule_notice_hours: number | null; reschedule_keep_promo_window: boolean; reschedule_fee_cents: number; reschedule_free_changes: number }
    | undefined;
  return { maxCustomerChanges: row?.reschedule_max_changes ?? null, maxPostponementDays: row?.reschedule_max_postponement_days ?? null, minNoticeHours: row?.reschedule_notice_hours ?? null, keepPromoWindow: row?.reschedule_keep_promo_window === true, ...(row && row.reschedule_fee_cents > 0 ? { feeCents: row.reschedule_fee_cents, freeChanges: row.reschedule_free_changes } : {}) };
}

/** Null is unlimited; zero changes means contact staff. Settings apply only to new booking snapshots. */
export function parseReschedulePolicy(input: Record<string, unknown>): ReschedulePolicy | null {
  const { maxCustomerChanges, maxPostponementDays, minNoticeHours, keepPromoWindow, feeCents, freeChanges } = input;
  const valid = (value: unknown, maximum: number): value is number | null =>
    value === null || (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= maximum);
  if (!valid(maxCustomerChanges, 20) || !valid(maxPostponementDays, 365)) return null;
  if (minNoticeHours !== undefined && !valid(minNoticeHours, 168)) return null;
  if (keepPromoWindow !== undefined && typeof keepPromoWindow !== "boolean") return null;
  if ((feeCents === undefined) !== (freeChanges === undefined)) return null;
  if (feeCents !== undefined && (typeof feeCents !== "number" || !valid(feeCents, 100000) || typeof freeChanges !== "number" || !valid(freeChanges, 20))) return null;
  return { maxCustomerChanges, maxPostponementDays, ...(typeof feeCents === "number" && typeof freeChanges === "number" ? { feeCents, freeChanges } : {}), ...(minNoticeHours !== undefined ? { minNoticeHours } : {}), ...(keepPromoWindow !== undefined ? { keepPromoWindow } : {}) };
}

export async function setVenueReschedulePolicy(venueId: number, policy: ReschedulePolicy): Promise<void> {
  await getDb().prepare(
    "UPDATE venues SET reschedule_max_changes = ?, reschedule_max_postponement_days = ?, reschedule_notice_hours = CASE WHEN ? THEN ? ELSE reschedule_notice_hours END, reschedule_keep_promo_window = COALESCE(?, reschedule_keep_promo_window), reschedule_fee_cents = COALESCE(?, reschedule_fee_cents), reschedule_free_changes = COALESCE(?, reschedule_free_changes) WHERE id = ?"
  ).run(policy.maxCustomerChanges, policy.maxPostponementDays, policy.minNoticeHours !== undefined, policy.minNoticeHours ?? null, policy.keepPromoWindow ?? null, policy.feeCents ?? null, policy.freeChanges ?? null, venueId);
}

/** Stored policy, in minor currency units. Staff moves and failed changes never consume the free allowance. */
export function rescheduleFeeDue(terms: { rescheduleFeeCents?: number; rescheduleFreeChanges?: number } | null, completedChanges: number): number {
  const cents = terms?.rescheduleFeeCents ?? 0;
  const free = terms?.rescheduleFreeChanges ?? 0;
  return Number.isInteger(cents) && cents > 0 && cents <= 100000 && Number.isInteger(free) && free >= 0 && free <= 20 && completedChanges >= free ? cents : 0;
}

/** Compare a preview's financial outcome, not just the fee, before recording collection. */
export interface RescheduleCounterQuote {
  oldPrice: number;
  newPrice: number;
  difference: number;
  settles: string;
  refundAmount: number;
  refundHow: string | null;
  account: number;
}
export function rescheduleCounterQuote(money: import("./move-money").MoveMoney): RescheduleCounterQuote {
  return { oldPrice: money.oldPrice, newPrice: money.newPrice, difference: money.difference, settles: money.settles,
    refundAmount: money.refund?.amount ?? 0, refundHow: money.refund?.how ?? null, account: money.account ?? 0 };
}
export function sameRescheduleCounterQuote(expected: unknown, actual: import("./move-money").MoveMoney): boolean {
  if (!expected || typeof expected !== "object") return false;
  const q = expected as Record<string, unknown>;
  return Object.entries(rescheduleCounterQuote(actual)).every(([key, value]) => q[key] === value);
}
