/**
 * What a venue of a given size pays a month under the owner's tiers (lib/plans.ts reads and saves them). Browser-safe:
 * the invoices, the pricing page and the fee estimator on `/for-venues` all price by this one function.
 */

export interface PlanTier {
  name: string;
  /** The most resources it covers; null on a last tier with no limit. */
  upTo: number | null;
  monthlyFee: number;
}

export interface PlanTiers {
  tiers: PlanTier[];
  /** What each resource past the last tier's limit adds. */
  extraEach: number;
}

const money = (n: number) => Math.round(n * 100) / 100;

/** The tier a venue of this size is on, and what it pays; null with no tiers. */
export function priceFor(count: number, plan: PlanTiers): { name: string; fee: number } | null {
  if (plan.tiers.length === 0) return null;
  const tier = plan.tiers.find((t) => t.upTo === null || count <= t.upTo);
  if (tier) return { name: tier.name, fee: tier.monthlyFee };
  const last = plan.tiers[plan.tiers.length - 1];
  return { name: last.name, fee: money(last.monthlyFee + plan.extraEach * (count - (last.upTo ?? count))) };
}
