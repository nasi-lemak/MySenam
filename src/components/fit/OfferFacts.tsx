import type { T } from "@/lib/i18n";
import type { VenueOffer } from "@/lib/venue-offer";
import { gatewayUnverified, monthsText } from "./offer-text";

/**
 * The commercial points, each one what the pricing page and the invoices already hold true
 * (docs/features/venue-guide.md#the-sales-page): no commission, no setup fee, every feature at every size, money paid
 * into the venue's own gateway account (and, while it is so, that online payment is not yet checked against the live
 * service), the free months after going live, month to month. Points that need a fee to be true are left out when no
 * fee is set, and the size setting the price is said only when the owner has saved prices by size.
 */
export default function OfferFacts({ t, offer }: { t: T; offer: VenueOffer }) {
  const charged = offer.pricing.kind !== "free";
  const facts = [
    { id: "commission", title: t("fv.fact.commission"), body: t(charged ? "fv.fact.commissionBody" : "fv.fact.commissionBodyFree") },
    charged && { id: "setup", title: t("fv.fact.setup"), body: t("fv.fact.setupBody") },
    { id: "features", title: t("fv.fact.features"), body: t(offer.pricing.kind === "tiers" ? "fv.fact.featuresBody" : "fv.fact.featuresBodyAll") },
    { id: "direct", title: t("fv.fact.direct"), body: t("fv.fact.directBody"), note: gatewayUnverified(offer) ? t("fv.fact.directNote") : null },
    charged && offer.freeMonths > 0 && { id: "free", title: t("fv.fact.free"), body: t("fv.fact.freeBody", { months: monthsText(t, offer.freeMonths) }) },
    charged && { id: "monthly", title: t("fv.fact.monthly"), body: t("fv.fact.monthlyBody") },
  ].filter((f): f is { id: string; title: string; body: string; note?: string | null } => Boolean(f));
  return (
    <ul aria-label={t("fv.facts.label")} className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3" data-testid="fv-facts">
      {facts.map((f) => (
        <li key={f.id} className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="m-0 flex items-center gap-2 font-semibold text-slate-900">
            <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-accent ring-1 ring-accent-fg/30" />
            {f.title}
          </p>
          <p className="m-0 mt-1 text-sm text-slate-700">{f.body}</p>
          {f.note && <p className="m-0 mt-2 text-xs text-amber-900">{f.note}</p>}
        </li>
      ))}
    </ul>
  );
}
