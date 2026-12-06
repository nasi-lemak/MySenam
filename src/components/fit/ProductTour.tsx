import type { T } from "@/lib/i18n";
import { realAltKey, realTextKey, realTitleKey, type RealScreen } from "@/lib/guide/public/model";
import GuidedTour, { type TourRole } from "./GuidedTour";
import { SHOTS } from "./shots";

/**
 * A guided walkthrough of the product: three people, each a few steps through the screens they work in, as real
 * screenshots at a demo venue (docs/features/venue-guide.md#the-screens). Not a live demo: the page says there is
 * none yet, and that a draft venue is the way to try it. `id` and `title` let the tailored guide use it under its own
 * heading.
 */
export const TOUR: { id: string; label: "fv.tour.customer" | "fv.tour.desk" | "fv.tour.owner"; who: "fv.tour.customerRole" | "fv.tour.deskRole" | "fv.tour.ownerRole"; steps: RealScreen[] }[] = [
  { id: "customer", label: "fv.tour.customer", who: "fv.tour.customerRole", steps: ["customer", "customer-sheet", "customer-booking"] },
  { id: "desk", label: "fv.tour.desk", who: "fv.tour.deskRole", steps: ["desk", "desk-schedule", "desk-counter", "desk-cashup"] },
  { id: "owner", label: "fv.tour.owner", who: "fv.tour.ownerRole", steps: ["owner-prices", "owner", "owner-occupancy"] },
];

export default function ProductTour({ t, id = "see-it", title }: { t: T; id?: string; title?: string }) {
  const roles: TourRole[] = TOUR.map((r) => ({
    id: r.id,
    label: t(r.label),
    who: t(r.who),
    steps: r.steps.map((name) => ({ name, shot: SHOTS[name], alt: t(realAltKey(name)), title: t(realTitleKey(name)), text: t(realTextKey(name)) })),
  }));
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20">
      <h2 id={`${id}-h`} className="text-2xl font-bold text-slate-900">
        {title ?? t("fv.tour.title")}
      </h2>
      <p className="mt-2 max-w-3xl text-slate-700">{t("fv.tour.lead")}</p>
      <GuidedTour roles={roles} text={{ stepN: t("fv.walk.stepN"), previous: t("fv.walk.prev"), next: t("fv.walk.next"), roles: t("fv.walk.roles") }} />
      <p className="mt-3 text-xs text-slate-600">{t("fv.shot.caption")}</p>
    </section>
  );
}
