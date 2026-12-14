import { GlyphTile } from "@/components/Glyph";
import JsonLd from "@/components/JsonLd";
import { BUSINESS_TONES } from "@/lib/icons/glyphs";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { demoText } from "@/components/fit/venue-demo-text";
import FitGuide from "@/components/fit/FitGuide";
import { priceLine } from "@/components/fit/offer-text";
import PricingPreview from "@/components/fit/PricingPreview";
import SalesCount from "@/components/fit/SalesCount";
import { breadcrumbJsonLd, shareLocale, sharing } from "@/lib/for-venues-seo";
import { businessType } from "@/lib/guide/business-types";
import { typeName } from "@/lib/guide/public/present";
import { guideAddress, parseSelection, type Params } from "@/lib/guide/public/select";
import { notOfferedHere } from "@/lib/guide/public/install";
import { fitView } from "@/lib/guide/public/view";
import { translator } from "@/lib/i18n";
import { currentSiteName, serverT } from "@/lib/locale";
import { isMarketplace } from "@/lib/mode";
import { siteOrigin } from "@/lib/seo";
import { venueOffer } from "@/lib/venue-offer";
import { ctaCount, pageCounts } from "@/lib/venue-sales-events";

/**
 * One kind of business: its own indexable page, server-rendered in the
 * visitor's language, with its own title, description and canonical address
 * (docs/features/venue-guide.md#the-public-guide). The same content as the
 * picker shows for that choice, from the same model, in the same layers: at a
 * glance, how it fits, a typical day, revenue, real screens, what is set up,
 * capabilities and limitations; then its prices. Writes nothing; with
 * script, the browser counts the view and the calls to action as daily totals
 * (`SalesCount`, ADR 0100). A shared link shows its own picture (`share-image/`),
 * and search engines are told where it sits: under For venues
 * (docs/features/venue-guide.md#sharing-and-search).
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ type: string }>; searchParams: Promise<Params> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { type } = await params;
  const t = await serverT();
  const known = businessType(type);
  if (!known || !isMarketplace()) return { title: t("fit.title"), robots: { index: false, follow: false } };
  const name = typeName(t, known.id);
  const origin = await siteOrigin();
  const page = `/for-venues/${known.id}`;
  const title = t("fit.type.title", { type: name });
  const description = t("fit.type.desc", { type: name });
  // The picture is in the language it is drawn in (`shareLocale`), and so is what it says.
  const alt = typeName(translator(shareLocale(), await currentSiteName()), known.id);
  return { title, description, alternates: { canonical: `${origin}${page}` }, ...sharing(origin, page, title, description, alt) };
}

export default async function ForVenueTypePage({ params, searchParams }: Props) {
  if (!isMarketplace()) notFound();
  const known = businessType((await params).type);
  if (!known) notFound();
  const t = await serverT();
  const selection = { types: [known.id], activities: parseSelection(await searchParams).activities };
  // What this install does not offer (another country's gateway, MyInvois outside Malaysia) is left out throughout.
  const view = fitView(selection, notOfferedHere());
  const name = typeName(t, known.id);
  const origin = await siteOrigin();
  const offer = await venueOffer();
  return (
    <div className="mx-auto max-w-5xl space-y-10 py-2">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: t("fit.nav"), url: `${origin}/for-venues` },
          { name, url: `${origin}/for-venues/${known.id}` },
        ])}
      />
      <header className="max-w-2xl">
        <div className="flex items-center gap-3">
          <GlyphTile name={`business/${known.id}`} tone={BUSINESS_TONES[known.id]} size={48} />
          <h1 className="text-2xl font-bold">{t("fit.type.title", { type: name })}</h1>
        </div>
        <p className="mt-2 text-slate-600">{t("fit.type.desc", { type: name })}</p>
        <p className="mt-3 flex flex-wrap gap-x-4 text-sm">
          <Link href={guideAddress({ types: [known.id], activities: [] })} data-count={ctaCount("type-combine")} className="inline-flex min-h-9 items-center font-medium text-brand-800 underline">
            {t("fit.type.combine")}
          </Link>
          <Link href="/for-venues" data-count={ctaCount("type-all")} className="inline-flex min-h-9 items-center font-medium text-brand-800 underline">
            {t("fit.type.all")}
          </Link>
        </p>
      </header>
      <FitGuide view={view} t={t} price={priceLine(t, offer)} />
      <p><Link href="/for-venues#interactive-demo" className="font-semibold text-brand-800 underline">{demoText(t.locale).title}</Link></p>
      <PricingPreview t={t} offer={offer} />
      <SalesCount beacons={pageCounts(known.id)} />
    </div>
  );
}
