import { defaultFee, freeMonths } from "./billing";
import { planTiers, priceFor, type PlanTiers } from "./plans";
import type { ProviderId } from "./gateways/types";
import { money, region } from "./region";
import { whatsappConfig } from "./transports";
import { packPrice, packSize } from "./whatsapp-credit";

/**
 * What a venue is offered, read from the settings its invoices are worked out
 * from: the tiers the platform owner saved (lib/plans.ts), else the flat fee
 * (`MYSENAM_VENUE_FEE`), else nothing yet; the free months after going live
 * (`MYSENAM_FREE_MONTHS`); whether this install sends WhatsApp, and what an
 * optional pack of messages costs. One reading for every page that states a
 * price (`/pricing`, the hero and the pricing preview of `/for-venues`), so
 * none can say one thing and the bill another
 * (docs/features/venue-guide.md#the-sales-page).
 *
 * Nothing here is a suggestion: the suggested tiers (`SUGGESTED_TIERS`) are
 * not prices until the owner saves them, and are never shown as one.
 */

export interface OfferTier {
  name: string;
  /** The first and last court or room it covers; `upTo` null on a last tier with no limit. */
  from: number;
  upTo: number | null;
  monthlyFee: number;
}

export type OfferPricing =
  | { kind: "tiers"; tiers: OfferTier[]; extraEach: number }
  | { kind: "flat"; fee: number }
  /** No fee is set: listing is free while the marketplace launches. */
  | { kind: "free" };

export interface VenueOffer {
  pricing: OfferPricing;
  /** The least a venue pays a month (a venue with one court or room); null when nothing is charged. */
  fromFee: number | null;
  /** Months free after the rest of the month a venue goes live in. */
  freeMonths: number;
  /** The gateway customers pay a venue through in this country (its own account). */
  gateway: ProviderId;
  /** Urgent notices by WhatsApp at no charge: only on an install that sends WhatsApp. */
  whatsapp: boolean;
  /** The optional prepaid pack for every message by WhatsApp; null without WhatsApp. */
  pack: { price: number; size: number } | null;
}

export function offerFrom(plan: PlanTiers, flat: number, months: number, whatsapp: boolean, pack: { price: number; size: number }): VenueOffer {
  let pricing: OfferPricing;
  let fromFee: number | null;
  if (plan.tiers.length > 0) {
    pricing = {
      kind: "tiers",
      tiers: plan.tiers.map((tier, i) => ({ name: tier.name, from: i === 0 ? 1 : (plan.tiers[i - 1].upTo ?? 0) + 1, upTo: tier.upTo, monthlyFee: tier.monthlyFee })),
      extraEach: plan.extraEach,
    };
    // The same function an invoice is priced by, for the smallest venue there is.
    fromFee = priceFor(1, plan)?.fee ?? null;
  } else if (flat > 0) {
    pricing = { kind: "flat", fee: flat };
    fromFee = flat;
  } else {
    pricing = { kind: "free" };
    fromFee = null;
  }
  return {
    pricing,
    fromFee: fromFee !== null && fromFee > 0 ? fromFee : null,
    freeMonths: months,
    gateway: region().gateway,
    whatsapp,
    pack: whatsapp ? pack : null,
  };
}

export async function venueOffer(): Promise<VenueOffer> {
  return offerFrom(await planTiers(), defaultFee(), freeMonths(), whatsappConfig() !== null, { price: packPrice(), size: packSize() });
}

/**
 * A fee as every venue sales page prints it, in the one money format the whole site uses (`money`): a whole amount
 * with no decimals, any other to the cent: RM30, RM19.90, S$29 (B135).
 */
export const feeShown = (n: number): string => money(n);
