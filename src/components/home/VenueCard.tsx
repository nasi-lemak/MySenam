/**
 * One venue in the front page's list (docs/features/discovery.md#the-front-page): its picture, name and area, then
 * what it sells, each activity with its starting price in its own unit, the lowest rate configured for it, always said
 * "From" since no date or time was asked ("Badminton · From RM12 a court-hour", "Swimming · From RM4 a person an hour";
 * lib/activity-prices.ts `startingPriceText`, B141), and its resources counted in their own nouns ("6 courts · 1 pool"). Never
 * one lowest price across activities (decision D-3). With an activity chosen for the whole page, only that activity:
 * its count and its price, and the link opens the venue on it. A server component: a plain link, no script.
 *
 * Beside the link, never inside it (one control may not hold another): for somebody signed in, the heart that saves the
 * venue as a favourite (`heart`, components/home/FavouriteButton.tsx), over the picture; and where asked (`nextFree`),
 * the next free time for the page's activity, else the first activity the card prices, a tap to the booking form with
 * it picked (components/home/NextFreeLine.tsx).
 */
import { LocationAttribution } from "@/components/LocationAttribution";
import { PLAYER_CARD, PLAYER_CLICKABLE } from "@/components/ui/player-surface";
import Link from "next/link";
import { ActivityGlyph } from "@/components/Glyph";
import { FavouriteButton } from "@/components/home/FavouriteButton";
import { NextFreeLine } from "@/components/home/NextFreeLine";
import { Highlights } from "@/components/VenueFacilities";
import { activityPrices, nounCount, resourceLine, startingPriceText, type ActivityPrice } from "@/lib/activity-prices";
import { courtSports, sportsOf } from "@/lib/court-activities";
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
  heart,
  nextFree,
}: {
  t: T;
  venue: Venue & { courts: Court[]; distanceKm?: number };
  cover?: Photo;
  href: string;
  /** The activity the page is about, or "" for all. */
  sport?: string;
  /** Somebody is signed in: the heart, with whether it is saved where already known. */
  heart?: { saved?: boolean };
  /** Say the next free time, for bookings this long (60 minutes unless given). */
  nextFree?: { minutes?: number };
}) {
  const prices = activityPrices(venue.courts);
  // Activities run here only as classes (a studio's yoga): named, with no hourly price.
  const classesOnly = sportsOf(venue.courts.filter((c) => c.classesOnly)).filter((s) => !prices.some((p) => p.sport === s));
  const rows: { sport: string; price?: ActivityPrice }[] = sport
    ? [prices.find((p) => p.sport === sport) ? { sport, price: prices.find((p) => p.sport === sport) } : { sport }]
    : [...prices.map((p) => ({ sport: p.sport, price: p })), ...classesOnly.map((s) => ({ sport: s }))];
  // The resources that take the chosen activity, for its facts; all of them otherwise.
  const courts = sport ? venue.courts.filter((c) => courtSports(c).includes(sport)) : venue.courts;
  const glyphs = rows.map((r) => r.sport);
  const rest = rows.slice(SHOWN);
  // The next free time is for one activity: the page's, else the first the card prices (one sold only as classes has none).
  const nextSport = sport ? (rows[0]?.price ? sport : "") : (rows.find((r) => r.price)?.sport ?? "");
  return (
    <div
      className={`${PLAYER_CARD} ${PLAYER_CLICKABLE} relative flex flex-col overflow-hidden`}
      data-testid={`venue-card-box-${venue.id}`}
    >
      <Link href={href} className="group flex flex-1 flex-col focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus" data-testid={`venue-card-${venue.id}`}>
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
        <div className="flex flex-1 flex-col p-4 sm:p-5">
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
            {rows.slice(0, SHOWN).map(({ sport: s, price: p }) =>
              p ? (
                <li key={s} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 font-medium text-slate-800">
                    <ActivityGlyph sport={s} /> {sportLabel(t, s)}
                    {sport && <span className="font-normal text-slate-600"> · {nounCount(t, p.noun, p.count)}</span>}
                  </span>
                  <span className="max-w-full text-right font-semibold text-primary">{startingPriceText(t, p, true)}</span>
                </li>
              ) : (
                // Sold here only as classes: no hourly price to give.
                <li key={s} className="font-medium text-slate-800">
                  <ActivityGlyph sport={s} /> {sportLabel(t, s)} · {t("nav.classes")}
                </li>
              )
            )}
            {rest.length > 0 && <li className="text-slate-600">+ {rest.map((r) => sportLabel(t, r.sport)).join(", ")}</li>}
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
      {venue.independentLocation && <div className="px-4 pb-3 sm:px-5"><LocationAttribution source={venue.independentLocation} /></div>}
      {nextFree && nextSport && (
        <div className="border-t border-slate-100 px-5">
          <NextFreeLine venueId={venue.id} venueName={venue.name} sport={nextSport} href={href} minutes={nextFree.minutes} named={!sport} />
        </div>
      )}
      {heart && <FavouriteButton venueId={venue.id} venueName={venue.name} initial={heart.saved} className="absolute right-2 top-2" />}
    </div>
  );
}
