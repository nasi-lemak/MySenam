import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { serverT } from "@/lib/locale";
import { isMarketplace } from "@/lib/mode";
import { venueOffer } from "@/lib/venue-offer";
import { money } from "@/lib/region";
import { gatewayUnverified, monthsText } from "@/components/fit/offer-text";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("pricing.title") };
}

const rm = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/**
 * What a venue pays, published: worked out from the same tiers and settings
 * the invoices use (`venueOffer`, which the venue pages' prices read too), so
 * no page can say one thing and the bill another. With no fee set it says only
 * that listing is free while the marketplace launches: no plans, no billing
 * terms and no free months, which need a fee to be true. Online payment carries
 * the same note as the sales page while its gateway is not live-verified
 * (docs/features/venue-guide.md#the-sales-page).
 */
export default async function PricingPage() {
  if (!isMarketplace()) notFound();
  const t = await serverT();
  const offer = await venueOffer();
  const plan = offer.pricing.kind === "tiers" ? offer.pricing : { tiers: [], extraEach: 0 };
  const flat = offer.pricing.kind === "flat" ? offer.pricing.fee : 0;
  const charged = offer.pricing.kind !== "free";
  const whatsapp = offer.whatsapp;

  const span = (from: number, to: number | null) =>
    to === null ? t("pricing.upward", { from }) : from === to && from === 1 ? t("pricing.one") : t("pricing.range", { from, to });

  return (
    <div className="mx-auto max-w-4xl space-y-8 py-2">
      <header className="max-w-2xl">
        <h1 className="text-2xl font-bold">{t("pricing.title")}</h1>
        <p className="mt-2 text-slate-600">
          {t(plan.tiers.length > 0 ? "pricing.intro" : flat > 0 ? "pricing.introFlat" : "pricing.introFree")}
        </p>
      </header>

      {plan.tiers.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {plan.tiers.map((tier, i) => {
            const from = tier.from;
            const last = i === plan.tiers.length - 1;
            return (
              <li key={tier.name} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="font-semibold text-slate-700">{tier.name}</h2>
                <p className="mt-2 text-3xl font-bold text-brand-700">{money(tier.monthlyFee.toFixed(2))}</p>
                <p className="text-sm text-slate-500">{t("pricing.month")}</p>
                <p className="mt-2 text-sm text-slate-600">{span(from, tier.upTo)}</p>
                {last && plan.extraEach > 0 && (
                  <p className="text-sm text-slate-500">{t("pricing.extra", { fee: rm(plan.extraEach) })}</p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-lg font-semibold">
          {flat > 0 ? t("pricing.flat", { fee: rm(flat) }) : t("pricing.free")}
        </p>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <h2 className="font-bold">{t(plan.tiers.length > 0 ? "pricing.included" : "pricing.includedAll")}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>{t("pricing.inc1")}</li>
            <li>{t("pricing.inc2")}</li>
            {whatsapp && <li>{t("pricing.inc3")}</li>}
            <li>{t("pricing.inc4")}</li>
          </ul>
        </section>
        <section>
          <h2 className="font-bold">{t("pricing.money")}</h2>
          <p className="mt-2 text-sm text-slate-700">{t("pricing.money1")}</p>
          {gatewayUnverified(offer) && (
            <p className="mt-2 text-sm text-amber-900" data-testid="pricing-unverified">
              {t("fv.fact.directNote")}
            </p>
          )}
        </section>
        {charged && (
          <section>
            <h2 className="font-bold">{t("pricing.terms")}</h2>
            <p className="mt-2 text-sm text-slate-700">{t("pricing.terms1", { months: monthsText(t, offer.freeMonths) })}</p>
            {plan.tiers.length > 0 && <p className="mt-1 text-sm text-slate-700">{t("pricing.terms2")}</p>}
          </section>
        )}
        {offer.pack && (
          <section>
            <h2 className="font-bold">{t("pricing.extras")}</h2>
            <p className="mt-2 text-sm text-slate-700">{t("pricing.whatsapp", { price: rm(offer.pack.price), n: offer.pack.size })}</p>
          </section>
        )}
      </div>

      <Link
        href="/list-your-venue"
        className="inline-block rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700"
      >
        {t("pricing.cta")}
      </Link>
    </div>
  );
}
