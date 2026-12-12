import { clockOf } from "./interval";
import { region, roundMoney } from "./region";
import type { PromoCode, PromoKind } from "./types";

/**
 * What a code takes off a price: a percentage rounded down to the sen or
 * cent (in the venue's favour), or a fixed amount; never more than the price.
 *
 * The one calculation (lib/discounts.ts uses it, and re-exports it): kept
 * apart from the database so the booking form can show a code's discount
 * before booking by the same arithmetic the booking will use.
 */
export function promoDiscount(p: { kind: PromoKind; value: number }, price: number): number {
  const scale = 10 ** region().currency.minorUnits;
  const base = Math.max(0, roundMoney(price));
  // The small allowance is for floating point (10.05 × 20% is 2.0100000000000002), not for rounding.
  const off = p.kind === "percent" ? Math.floor((base * p.value * scale) / 100 + 1e-6) / scale : p.value;
  return roundMoney(Math.max(0, Math.min(off, base)));
}

/** The staff form for a new code (components/admin/CreditTab.tsx `PromosPanel`), as its fields hold it. */
export interface PromoForm {
  code: string;
  description: string;
  kind: string;
  value: string;
  sport: string;
  minHours: string;
  validFrom: string;
  validTo: string;
  maxUses: string;
  maxPerCustomer: string;
  combinable: boolean;
  days: number[];
  fromTime: string;
  untilTime: string;
  firstTime: boolean;
  branchIds: number[];
}

/**
 * A new code's form filled from another (*Duplicate*, 9a), for staff to check and create: its terms (the discount,
 * activity, shortest booking, weekdays and hours, limits as limits, whether it goes with a concession price, first
 * booking only, the other branches still offered) but never its uses, and no date already past: it starts today at the
 * earliest, and an end already past is left for staff to choose. The code is a new one: the original's name with the
 * first free `-2`, `-3`… (within 20 characters), which staff may change and the server checks is unique. A code itself
 * is never edited: issued terms stay as they were.
 */
export function promoCopyForm(p: PromoCode, today: string, codesTaken: string[], branchesOffered: number[]): PromoForm {
  const validFrom = p.validFrom > today ? p.validFrom : today;
  return {
    code: freeCopyName(p.code, codesTaken),
    description: p.description,
    kind: p.kind,
    value: String(p.value),
    sport: p.sport ?? "",
    minHours: String(p.minHours),
    validFrom,
    validTo: p.validTo >= validFrom ? p.validTo : "",
    maxUses: p.maxUses === null ? "" : String(p.maxUses),
    maxPerCustomer: p.maxPerCustomer === null ? "" : String(p.maxPerCustomer),
    combinable: p.combinable === true,
    days: [...(p.days ?? [])],
    fromTime: p.fromMin != null ? clockOf(p.fromMin) : "",
    untilTime: p.untilMin != null ? clockOf(p.untilMin % 1440) : "",
    firstTime: p.firstTime === true,
    branchIds: (p.branches ?? []).map((b) => b.id).filter((id) => branchesOffered.includes(id)),
  };
}

/** `RAYA20` → `RAYA20-2` (or `-3`…, the first not taken), from the name without a copy's own number. */
function freeCopyName(code: string, taken: string[]): string {
  const used = new Set(taken.map((c) => c.toUpperCase()));
  const base = code.toUpperCase().replace(/-\d+$/, "") || code.toUpperCase();
  for (let n = 2; n < 1000; n++) {
    const suffix = `-${n}`;
    const name = `${base.slice(0, 20 - suffix.length)}${suffix}`;
    if (!used.has(name)) return name;
  }
  return "";
}
