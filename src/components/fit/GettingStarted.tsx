import type { T } from "@/lib/i18n";
import type { VenueOffer } from "@/lib/venue-offer";
import { monthsText } from "./offer-text";

/**
 * How a venue joins, as the application and go-live code does it (docs/product/marketplace.md): the form (with the
 * guide's choice), the email confirmed, a draft only its staff see with the setup journey, test bookings that are
 * marked as tests and message nobody, asking to go live and the operator's check, then the free months and the first
 * invoice (docs/features/venue-guide.md#the-sales-page).
 */
const STEPS = ["s1", "s2", "s3", "s4", "s5", "s6"] as const;

export default function GettingStarted({ t, offer }: { t: T; offer: VenueOffer }) {
  const body = (s: (typeof STEPS)[number]) => {
    if (s === "s6") return offer.pricing.kind === "free" ? t("fv.start.s6BodyFree") : t("fv.start.s6Body", { months: monthsText(t, offer.freeMonths) });
    return t(`fv.start.${s}Body`);
  };
  return (
    <section id="get-started" aria-labelledby="get-started-h" className="scroll-mt-20">
      <h2 id="get-started-h" className="text-2xl font-bold text-slate-900">
        {t("fv.start.title")}
      </h2>
      <p className="mt-2 max-w-3xl text-slate-700">{t("fv.start.lead")}</p>
      <ol className="m-0 mt-5 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-700 text-sm font-bold text-white">
              {i + 1}
            </span>
            <div>
              <h3 className="m-0 text-base font-semibold text-slate-900">{t(`fv.start.${s}`)}</h3>
              <p className="m-0 mt-1 text-sm text-slate-700">{body(s)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
