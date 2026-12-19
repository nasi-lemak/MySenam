import Link from "next/link";
import type { T } from "@/lib/i18n";
import { currencySymbol, plainAmount } from "@/lib/region";
import { feeShown, type VenueOffer } from "@/lib/venue-offer";
import FeeEstimator from "./FeeEstimator";
import { ctaCount } from "@/lib/venue-sales-events";

/**
 * The pricing preview (docs/features/venue-guide.md#the-sales-page): the tiers or the flat fee from `venueOffer`, the
 * one reading every price on the site comes from; a size to try them with (`priceFor`, as invoices are priced); what is
 * counted; and who is paid what: the platform's fee, no commission, the payment provider's own fee, messages, other
 * companies. Links to `/pricing` for the full terms.
 */
export default function PricingPreview({ t, offer }: { t: T; offer: VenueOffer }) {
  const p = offer.pricing;
  const span = (from: number, to: number | null) =>
    to === null ? t("pricing.upward", { from }) : from === to && from === 1 ? t("pricing.one") : t("pricing.range", { from, to });
  const costs = [
    { id: "fee", title: t("fv.cost.fee"), body: t(p.kind === "tiers" ? "fv.cost.feeBody" : p.kind === "flat" ? "fv.cost.feeBodyFlat" : "fv.cost.feeBodyFree") },
    { id: "commission", title: t("fv.cost.commission"), body: t("fv.cost.commissionBody") },
    { id: "gateway", title: t("fv.cost.gateway"), body: t("fv.cost.gatewayBody") },
    {
      id: "messages",
      title: t("fv.cost.messages"),
      body: [t("fv.cost.messagesBody"), offer.pack ? t("fv.cost.messagesWhatsapp", { price: feeShown(offer.pack.price), n: offer.pack.size }) : null].filter(Boolean).join(" "),
    },
    { id: "other", title: t("fv.cost.other"), body: t("fv.cost.otherBody") },
  ];
  return (
    <section id="pricing" aria-labelledby="pricing-h" className="scroll-mt-20">
      <h2 id="pricing-h" className="text-2xl font-bold text-slate-900">
        {t("fv.price.title")}
      </h2>
      <p className="mt-2 max-w-3xl text-slate-700">{t(p.kind === "tiers" ? "pricing.intro" : p.kind === "flat" ? "pricing.introFlat" : "pricing.introFree")}</p>
      {p.kind === "tiers" && (
        <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2" data-testid="fv-tiers">
            {p.tiers.map((tier, i) => (
              <li key={tier.name} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="m-0 font-semibold text-slate-700">{tier.name}</p>
                <p className="m-0 mt-1 text-2xl font-bold text-brand-700">
                  {feeShown(tier.monthlyFee)} <span className="text-sm font-normal text-slate-600">{t("pricing.month")}</span>
                </p>
                <p className="m-0 mt-1 text-sm text-slate-600">{span(tier.from, tier.upTo)}</p>
                {i === p.tiers.length - 1 && p.extraEach > 0 && <p className="m-0 text-sm text-slate-600">{t("pricing.extra", { fee: plainAmount(p.extraEach) })}</p>}
              </li>
            ))}
          </ul>
          <div className="space-y-3">
            <FeeEstimator
              plan={{ tiers: p.tiers.map(({ name, upTo, monthlyFee }) => ({ name, upTo, monthlyFee })), extraEach: p.extraEach }}
              currency={currencySymbol()}
              label={t("fv.price.est")}
              result={t("fv.price.estResult")}
            />
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
              <h3 className="m-0 text-base font-semibold text-slate-900">{t("fv.price.counted")}</h3>
              <p className="m-0 mt-1 text-slate-700">{t("fv.price.countedBody")}</p>
            </div>
          </div>
        </div>
      )}
      {p.kind === "flat" && <p className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-lg font-semibold">{t("pricing.flat", { fee: plainAmount(p.fee) })}</p>}
      <h3 className="mt-6 text-lg font-semibold text-slate-900">{t("fv.price.costs")}</h3>
      <dl className="m-0 mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {costs.map((c) => (
          <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <dt className="font-semibold text-slate-900">{c.title}</dt>
            <dd className="m-0 mt-1 text-slate-700">{c.body}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4">
        <Link href="/pricing" data-count={ctaCount("pricing-full")} className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center font-medium text-brand-800 underline">
          {t("fv.price.more")}
        </Link>
      </p>
    </section>
  );
}
