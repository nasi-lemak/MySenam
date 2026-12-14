import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import AiAssistants from "@/components/fit/AiAssistants";
import CapabilityOverview from "@/components/fit/CapabilityOverview";
import FitGuide from "@/components/fit/FitGuide";
import FitPicker from "@/components/fit/FitPicker";
import { priceLine } from "@/components/fit/offer-text";
import GettingStarted from "@/components/fit/GettingStarted";
import IntegrationsOverview from "@/components/fit/IntegrationsOverview";
import OfferFacts from "@/components/fit/OfferFacts";
import PricingPreview from "@/components/fit/PricingPreview";
import InteractiveVenueDemo from "@/components/fit/InteractiveVenueDemo";
import { demoText } from "@/components/fit/venue-demo-text";
import { currencySymbol } from "@/lib/region";
import ProductTour from "@/components/fit/ProductTour";
import SalesCount from "@/components/fit/SalesCount";
import VenueFaq, { venueFaqItems } from "@/components/fit/VenueFaq";
import VenueHero from "@/components/fit/VenueHero";
import { applicationJsonLd, faqJsonLd, shareImagePath, shareLocale, sharing } from "@/lib/for-venues-seo";
import { notOfferedHere } from "@/lib/guide/public/install";
import { fitView } from "@/lib/guide/public/view";
import { isEmptySelection, parseSelection, type Params } from "@/lib/guide/public/select";
import { translator } from "@/lib/i18n";
import { currentSiteName, serverT } from "@/lib/locale";
import { isMarketplace } from "@/lib/mode";
import { siteOrigin } from "@/lib/seo";
import { venueOffer } from "@/lib/venue-offer";
import { ctaCount, pageCounts } from "@/lib/venue-sales-events";

/**
 * For venues: the marketplace's page for the businesses it sells to
 * (docs/features/venue-guide.md#the-sales-page), and the picker of the kinds
 * of business with its tailored explanation (#the-public-guide).
 *
 * With nothing chosen it is the sales page: the offer, as the invoices would
 * charge it (`venueOffer`); the picker; every capability by what it takes;
 * real screens at a demo venue; prices; how a venue joins; the services it
 * connects; questions; the way in. With a choice it is the explanation for
 * that choice, then its prices.
 *
 * The choice is in the address (`?types=a,b&activities=x`), so the page is
 * the same for the same address, works with no script and writes nothing:
 * no cookie, no record. Only a marketplace has it, as it alone takes venues.
 * In the visitor's language, which is why it is rendered for each request
 * rather than built once. The bare page is the one to index; a choice is a
 * view of the same content and points back to it. With script, the browser
 * counts the view, a choice's kinds and the calls to action as daily totals
 * (`SalesCount`, ADR 0100); drawing the page counts nothing.
 *
 * A shared link shows the page's own picture (`share-image/`), and the bare
 * page tells search engines what it sells and the questions it answers, from
 * the same offer and the same list of questions it renders
 * (docs/features/venue-guide.md#sharing-and-search).
 */
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Params> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const t = await serverT();
  const chosen = !isEmptySelection(parseSelection(await searchParams));
  const origin = await siteOrigin();
  const title = chosen ? t("fit.title") : t("fv.metaTitle");
  const description = t("fv.metaDesc");
  // The picture is in the language it is drawn in (`shareLocale`), and so is what it says.
  const alt = translator(shareLocale(), await currentSiteName())("fv.hero.title");
  return {
    title,
    description,
    alternates: { canonical: `${origin}/for-venues` },
    ...sharing(origin, "/for-venues", title, description, alt),
    ...(chosen ? { robots: { index: false, follow: true } } : {}),
  };
}

const H2 = "text-2xl font-bold text-slate-900";

export default async function ForVenuesPage({ searchParams }: Props) {
  if (!isMarketplace()) notFound();
  const t = await serverT();
  const selection = parseSelection(await searchParams);
  // What this install does not offer (another country's gateway, MyInvois outside Malaysia) is left out throughout.
  const view = fitView(selection, notOfferedHere());
  const offer = await venueOffer();
  const origin = await siteOrigin();
  const ai = <AiAssistants t={t} url={`${origin}/api/mcp`} />;

  if (!view.empty)
    return (
      <div className="mx-auto max-w-5xl space-y-10 py-2">
        <header className="max-w-3xl">
          <h1 className="text-2xl font-bold sm:text-3xl">{t("fit.title")}</h1>
          <p className="mt-2 text-slate-600">{t("fit.lead")}</p>
        </header>
        <FitPicker selection={selection} t={t} guidesHeading="h2" />
        <FitGuide view={view} t={t} price={priceLine(t, offer)} />
        <p><Link href="/for-venues#interactive-demo" className="font-semibold text-brand-800 underline">{demoText(t.locale).title}</Link></p>
        <PricingPreview t={t} offer={offer} />
        {ai}
        <SalesCount beacons={pageCounts("for-venues", selection)} />
      </div>
    );

  return (
    <div className="mx-auto max-w-6xl space-y-16 py-2">
      <JsonLd
        data={applicationJsonLd({
          name: await currentSiteName(),
          url: `${origin}/for-venues`,
          description: t("fv.metaDesc"),
          image: `${origin}${shareImagePath("/for-venues")}`,
          offer,
        })}
      />
      <JsonLd data={faqJsonLd(venueFaqItems(t, offer))} />
      <div className="space-y-8">
        <VenueHero t={t} offer={offer} />
        <OfferFacts t={t} offer={offer} />
      </div>

      <section id="fit" aria-labelledby="fit-h" className="scroll-mt-20">
        <h2 id="fit-h" className={H2}>
          {t("fv.pick.title")}
        </h2>
        <p className="mt-2 max-w-3xl text-slate-700">{t("fv.pick.lead")}</p>
        <div className="mt-5">
          <FitPicker selection={selection} t={t} />
        </div>
      </section>

      <CapabilityOverview t={t} />
      <InteractiveVenueDemo text={demoText(t.locale)} currency={currencySymbol()} />
      <ProductTour t={t} />
      <PricingPreview t={t} offer={offer} />
      <GettingStarted t={t} offer={offer} />
      <IntegrationsOverview t={t} />
      {ai}
      <VenueFaq t={t} offer={offer} />

      <section aria-labelledby="final-h" className="rounded-2xl bg-brand-900 p-6 text-white sm:p-8">
        <h2 id="final-h" className="text-2xl font-bold">
          {t("fv.final.title")}
        </h2>
        <p className="mt-2 max-w-2xl text-brand-100">{t("fv.final.body")}</p>
        <p className="mt-5 flex flex-wrap items-center gap-3">
          <Link href="/list-your-venue" data-count={ctaCount("final-setup")} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-semibold text-on-accent hover:bg-accent-hover">
            {t("fv.hero.cta")}
          </Link>
          <Link href="/pricing" data-count={ctaCount("final-pricing")} className="inline-flex min-h-11 items-center rounded-lg border border-white/70 px-5 font-semibold text-white hover:bg-white/10">
            {t("pricing.see")}
          </Link>
        </p>
      </section>
      <SalesCount beacons={pageCounts("for-venues")} />
    </div>
  );
}
