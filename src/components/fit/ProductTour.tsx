import type { T } from "@/lib/i18n";
import { SHOTS, type ShotName } from "./shots";

/**
 * A guided look at the product: three people and the screen each works in, as real screenshots at a demo venue
 * (docs/features/venue-guide.md#the-sales-page). Not a live demo: the page says there is none yet, and that a draft
 * venue is the way to try it. `headingId` lets the tailored guide use it under its own heading.
 */
const ROLES: { shot: ShotName; title: "fv.tour.customer" | "fv.tour.desk" | "fv.tour.owner"; role: "fv.tour.customerRole" | "fv.tour.deskRole" | "fv.tour.ownerRole"; body: "fv.tour.customerBody" | "fv.tour.deskBody" | "fv.tour.ownerBody" }[] = [
  { shot: "customer", title: "fv.tour.customer", role: "fv.tour.customerRole", body: "fv.tour.customerBody" },
  { shot: "desk", title: "fv.tour.desk", role: "fv.tour.deskRole", body: "fv.tour.deskBody" },
  { shot: "owner", title: "fv.tour.owner", role: "fv.tour.ownerRole", body: "fv.tour.ownerBody" },
];

export default function ProductTour({ t, id = "see-it", title }: { t: T; id?: string; title?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20">
      <h2 id={`${id}-h`} className="text-2xl font-bold text-slate-900">
        {title ?? t("fv.tour.title")}
      </h2>
      <p className="mt-2 max-w-3xl text-slate-700">{t("fv.tour.lead")}</p>
      <ol className="m-0 mt-5 grid list-none gap-5 p-0 md:grid-cols-3">
        {ROLES.map((r) => {
          const shot = SHOTS[r.shot];
          return (
            <li key={r.shot} className="m-0">
              <figure className="m-0 flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={shot.src} width={shot.width} height={shot.height} alt={t(r.body)} loading="lazy" className="block h-auto w-full border-b border-slate-200" />
                <figcaption className="flex-1 p-4">
                  <p className="m-0 text-xs font-semibold uppercase tracking-wide text-brand-700">{t(r.role)}</p>
                  <h3 className="m-0 mt-1 text-base font-semibold text-slate-900">{t(r.title)}</h3>
                  <p className="m-0 mt-1 text-sm text-slate-700">{t(r.body)}</p>
                </figcaption>
              </figure>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-slate-600">{t("fv.shot.caption")}</p>
    </section>
  );
}
