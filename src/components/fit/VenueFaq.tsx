import type { Phrase, T } from "@/lib/i18n";
import { BUILTIN_ACTIVITIES } from "@/lib/activity-catalogue";
import { plainAmount } from "@/lib/region";
import type { VenueOffer } from "@/lib/venue-offer";
import { gatewayUnverified, monthsText } from "./offer-text";

/**
 * What venues ask, answered from what the code and the pricing settings hold true (docs/features/venue-guide.md#the-sales-page).
 * An answer that rests on a setting is given only where the setting makes it true: what is counted only with tiers, the
 * WhatsApp answer only on an install that sends WhatsApp; the fee said to be set by size only when it is; online payment
 * with the note that it is not yet live-verified while that is so. Where the registry already says it, its words are used.
 * Plain `<details>`, so every answer is in the page and opens with no script.
 */
export default function VenueFaq({ t, offer }: { t: T; offer: VenueOffer }) {
  const items = venueFaqItems(t, offer);
  return (
    <section id="faq" aria-labelledby="faq-h" className="scroll-mt-20">
      <h2 id="faq-h" className="text-2xl font-bold text-slate-900">
        {t("fv.faq.title")}
      </h2>
      <div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {items.map((f) => (
          <details key={f.id} id={`faq-${f.id}`} className="group px-4">
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 py-3 font-semibold text-slate-900">
              {f.q}
              <span aria-hidden className="text-brand-700 transition group-open:rotate-45">
                +
              </span>
            </summary>
            <p className="m-0 pb-4 text-slate-700">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/**
 * The questions and answers in the order shown: the one list the section renders and the page's `FAQPage` data
 * (lib/for-venues-seo.ts) is built from, so the two cannot differ.
 */
export function venueFaqItems(t: T, offer: VenueOffer): { id: string; q: string; a: string }[] {
  const charged = offer.pricing.kind !== "free";
  return [
    { id: "commission", q: t("fv.faq.commission"), a: t(offer.pricing.kind === "tiers" ? "fv.faq.commissionA" : charged ? "fv.faq.commissionAFlat" : "fv.faq.commissionAFree") },
    { id: "money", q: t("fv.faq.money"), a: [t("fv.faq.moneyA"), gatewayUnverified(offer) ? t("fv.fact.directNote") : null].filter(Boolean).join(" ") },
    { id: "setup", q: t("fv.faq.setup"), a: charged ? t("fv.faq.setupA", { months: monthsText(t, offer.freeMonths) }) : t("fv.hero.ctaNoteFree") },
    { id: "try", q: t("fv.faq.try"), a: t("fv.faq.tryA") },
    ...(offer.pricing.kind === "tiers" ? [{ id: "counted", q: t("fv.faq.counted"), a: t("fv.price.countedBody") }] : []),
    { id: "sport", q: t("fv.faq.sport"), a: t("fv.faq.sportA", { n: BUILTIN_ACTIVITIES.length }) },
    { id: "import", q: t("fv.faq.import"), a: t("gcap.customer-import.blurb" as Phrase) },
    { id: "languages", q: t("fv.faq.languages"), a: t("gcap.languages.blurb" as Phrase) },
    ...(offer.whatsapp && offer.pack
      ? [{ id: "whatsapp", q: t("fv.faq.whatsapp"), a: `${t("pricing.inc3")}. ${t("pricing.whatsapp", { price: plainAmount(offer.pack.price), n: offer.pack.size })}` }]
      : []),
    ...(charged ? [{ id: "stop", q: t("fv.faq.stop"), a: t("fv.faq.stopA") }] : []),
  ];
}
