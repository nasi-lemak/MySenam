/**
 * One venue in the front page's list (docs/features/discovery.md#the-front-page): its picture, name and area, then
 * what it sells, each activity with its price in its own unit ("Badminton · from RM12 a court-hour", "Swimming · RM4 a
 * person an hour"; lib/activity-prices.ts), and its resources counted in their own nouns ("6 courts · 1 pool"). Never
 * one lowest price across activities (decision D-3). With an activity chosen for the whole page, only that activity:
 * its count and its price, and the link opens the venue on it. A server component: a plain link, no script.
 */
import Link from "next/link";
import { ActivityGlyph } from "@/components/Glyph";
import { Highlights } from "@/components/VenueFacilities";
import { activityPrices, nounCount, priceText, resourceLine } from "@/lib/activity-prices";
import { courtSports } from "@/lib/court-activities";
import { highlights } from "@/lib/facilities";
import { sportLabel, type T } from "@/lib/i18n";
import { photoAt, srcSet, type Photo } from "@/lib/photos-shared";
import type { Court, Venue } from "@/lib/types";

/** Activities named on a card before the rest are counted ("+2"). */
const SHOWN = 3;

export function VenueCard({
  t,
  venue,
  cover,
  href,
  sport = "",
}: {
  t: T;
  venue: Venue & { courts: Court[]; distanceKm?: number };
  cover?: Photo;
  href: string;
  /** The activity the page is about, or "" for all. */
  sport?: string;
}) {
  const prices = activityPrices(venue.courts);
  const shown = sport ? prices.filter((p) => p.sport === sport) : prices;
  // The resources that take the chosen activity, for its facts; all of them otherwise.
  const courts = sport ? venue.courts.filter((c) => courtSports(c).includes(sport)) : venue.courts;
  const glyphs = sport ? [sport] : prices.map((p) => p.sport);
  const rest = sport ? [] : prices.slice(SHOWN);
  return (
    <Link
      href={href}
      className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-brand-500 motion-reduce:transition-none"
      data-testid={`venue-card-${venue.id}`}
    >
      {/* The same height with a photo or without, so no card looks lesser for having none. */}
      <div className="flex aspect-[16/9] items-center justify-center bg-brand-50 text-4xl" style={cover ? { backgroundColor: cover.color } : undefined}>
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoAt(cover, 400)}
            srcSet={srcSet(cover)}
            sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
            alt={cover.caption ?? venue.name}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <span aria-hidden className="flex gap-2 text-brand-700">
            {glyphs.slice(0, 3).map((s) => (
              <ActivityGlyph key={s} sport={s} />
            ))}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="text-lg font-semibold group-hover:text-brand-700">
          {venue.name}
          {venue.access === "members" && (
            <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 align-middle text-xs font-semibold text-violet-700">🎟️ {t("access.membersBadge")}</span>
          )}
        </div>
        <div className="mt-1 text-sm text-slate-600">
          📍 {venue.area}
          {venue.distanceKm !== undefined && ` · ${t("near.away", { km: venue.distanceKm })}`}
        </div>
        <ul className="mt-3 space-y-1 text-sm" data-testid="venue-card-prices">
          {(sport ? shown : shown.slice(0, SHOWN)).map((p) => (
            <li key={p.sport} className="flex items-baseline justify-between gap-x-3">
              <span className="min-w-0 font-medium text-slate-800">
                <ActivityGlyph sport={p.sport} /> {sportLabel(t, p.sport)}
                {sport && <span className="font-normal text-slate-600"> · {nounCount(t, p.noun, p.count)}</span>}
              </span>
              <span className="shrink-0 text-right font-semibold text-brand-700">{priceText(t, p)}</span>
            </li>
          ))}
          {/* Chosen, but sold here only as classes: no hourly price to give. */}
          {sport && shown.length === 0 && (
            <li className="font-medium text-slate-800">
              <ActivityGlyph sport={sport} /> {sportLabel(t, sport)} · {t("nav.classes")}
            </li>
          )}
          {rest.length > 0 && <li className="text-slate-600">+ {rest.map((p) => sportLabel(t, p.sport)).join(", ")}</li>}
        </ul>
        <div className="mt-3">
          <Highlights t={t} items={highlights(courts, venue.amenities)} />
        </div>
        {!sport && venue.courts.length > 0 && (
          <div className="mt-auto pt-4">
            <div className="border-t border-slate-100 pt-3 text-sm text-slate-600" data-testid="venue-card-resources">
              {resourceLine(t, venue.courts)}
            </div>
          </div>
        )}
      </div>
    </Link>
  );
}
