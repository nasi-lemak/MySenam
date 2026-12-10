import type { T } from "@/lib/i18n";
import { LIVE_VERIFIED, type Integration } from "@/lib/guide/capabilities";
import { feeShown, type VenueOffer } from "@/lib/venue-offer";

/** The free months after going live, as the pricing page says them ("the rest of that month and 1 more month"). */
export function monthsText(t: T, n: number): string {
  return n === 0 ? t("pricing.monthsNone") : n === 1 ? t("pricing.monthsOne") : t("pricing.monthsMany", { n });
}

/** The least a venue pays, as the hero says it: "From RM19.90 a month", or free while the marketplace launches. */
export function priceLine(t: T, offer: VenueOffer): string {
  return offer.fromFee !== null ? t("fv.hero.from", { price: feeShown(offer.fromFee) }) : t("fv.hero.free");
}

/** Whether online payment in this country rests on a gateway MySenam has not yet been checked against for real. */
export function gatewayUnverified(offer: VenueOffer): boolean {
  return LIVE_VERIFIED[offer.gateway as Integration] !== true;
}
