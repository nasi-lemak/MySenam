import Link from "next/link";
import type { T } from "@/lib/i18n";
import { feeShown, type VenueOffer } from "@/lib/venue-offer";
import { monthsText } from "./offer-text";
import { demoText } from "./venue-demo-text";
import { SHOTS } from "./shots";
import { ctaCount } from "@/lib/venue-sales-events";

/**
 * The sales page's opening (docs/features/venue-guide.md#the-sales-page): who it is for, what it does, the least a
 * venue pays as the invoices would charge it (`venueOffer`), the way in, and a real screen at a demo venue. The price
 * is never written here: with no fee set it says listing is free while the marketplace launches.
 */
export default function VenueHero({ t, offer }: { t: T; offer: VenueOffer }) {
  const shot = SHOTS.desk;
  return (
    <section aria-labelledby="fv-hero-h" className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div>
        <p className="m-0 text-sm font-semibold uppercase tracking-wide text-brand-700">{t("fv.hero.eyebrow")}</p>
        <h1 id="fv-hero-h" className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          {t("fv.hero.title")}
        </h1>
        <p className="mt-3 max-w-xl text-lg text-slate-700">{t("fv.hero.lead")}</p>
        <p className="mt-4 text-slate-900" data-testid="fv-from">
          {offer.fromFee !== null ? (
            <span className="text-xl font-bold">{t("fv.hero.from", { price: feeShown(offer.fromFee) })}</span>
          ) : (
            <span className="text-xl font-bold">{t("fv.hero.free")}</span>
          )}
          <span className="mt-1 block text-sm text-slate-600">{t(offer.pricing.kind === "free" ? "fv.hero.termsFree" : "fv.hero.terms")}</span>
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link href="/list-your-venue" data-count={ctaCount("hero-setup")} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-semibold text-on-accent shadow-sm hover:bg-accent-hover">
            {t("fv.hero.cta")}
          </Link>
          <a href="#fit-picker" data-count={ctaCount("hero-fit")} className="inline-flex min-h-11 items-center rounded-lg border border-brand-600 bg-white px-5 font-semibold text-brand-800 hover:bg-brand-50">
            {t("fv.hero.secondary")}
          </a>
        </div>
        <p className="mt-3"><a href="#interactive-demo" className="inline-flex min-h-11 items-center font-semibold text-brand-800 underline">{demoText(t.locale).title}</a></p>
        <p className="mt-2 text-sm text-slate-600">
          {offer.pricing.kind === "free" ? t("fv.hero.ctaNoteFree") : t("fv.hero.ctaNote", { months: monthsText(t, offer.freeMonths) })}
        </p>
      </div>
      <figure className="m-0">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-md">
          {/* A plain image: the screenshot is already the size it is shown at, and needs no resizing service. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot.src} width={shot.width} height={shot.height} alt={t("fv.tour.deskBody")} className="block h-auto w-full" fetchPriority="high" />
        </div>
        <figcaption className="mt-2 text-xs text-slate-600">{t("fv.shot.caption")}</figcaption>
      </figure>
    </section>
  );
}
