import { sportsOf } from "@/lib/court-activities";
import { ActivityGlyph, ActivityTile } from "@/components/Glyph";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listAreaCounts, listVenuePage, readNear, activitiesByPopularity, listClasses, dropInOffer, sportsOfferedAt, type DropInOffer } from "@/lib/store";
import { findGames } from "@/lib/games";
import { HomeNear } from "./HomeNear";
import { HomeSearch } from "./HomeSearch";
import { ClassCards, DropInCards, GameCards, SectionHead, SportExplorer, type SportWays } from "@/components/home/HomeDiscovery";
import { readHomeChoice, type HomeModeOffer } from "@/lib/home-modes";
import { addDays, isPastSlot, todayISO } from "@/lib/time";
import { NoticeBar } from "@/components/NoticeBar";
import { showingFor, siteNotice } from "@/lib/notices";
import { serverT } from "@/lib/locale";
import { currentStorefront } from "@/lib/storefront";
import { isMarketplace } from "@/lib/mode";
import { sourceQuery, withSource } from "@/lib/booking-source";
import { sportLabel } from "@/lib/i18n";
import { chipPhrase, FILTER_CHIPS, FILTER_ICONS, highlights, readFacilityFilters, type FilterChip } from "@/lib/facilities";
import { Highlights } from "@/components/VenueFacilities";
import { coversFor } from "@/lib/photos";
import { photoAt, srcSet } from "@/lib/photos-shared";
import { cookies } from "next/headers";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { usualFor } from "@/lib/usual";
import { YourUsual } from "@/components/YourUsual";

export const dynamic = "force-dynamic";

/** Beyond this many areas, a dropdown rather than a row of buttons. */
const AREA_CHIPS = 12;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const storefront = await currentStorefront();
  // A one-venue storefront is that venue's website: straight to its booking page.
  if (storefront?.venueIds.length === 1) redirect(`/venue/${storefront.venueIds[0]}`);
  const query = await searchParams;
  const venueIds = storefront?.venueIds;
  // A venue found from MySenam's own listing says so on its link (lib/booking-source.ts); a storefront's is the venue's own, known by its host.
  const fromHere = (path: string) => (storefront ? path : withSource(path, "marketplace"));
  const areas = await listAreaCounts({ venueIds });
  // Near somewhere, nearest first; otherwise by area.
  const near = readNear(query.near, query.km);
  const where = near && query.where ? query.where.slice(0, 80) : null;
  // An area nobody has a venue in is no area at all.
  const area = !near && areas.some((a) => a.area === query.area) ? query.area : undefined;
  // One page of venues, never all of them: with thousands, all of them is
  // megabytes of page for somebody who wants the court down the road.
  // Must have: air-con, showers, parking...
  const wanted = readFacilityFilters(query.has);
  const has = FILTER_CHIPS.filter((f) => (wanted.amenities as string[]).includes(f) || (wanted.courts as string[]).includes(f));
  const { venues, total, page, pageSize } = await listVenuePage({
    area,
    venueIds,
    near: near ?? undefined,
    amenities: wanted.amenities,
    courtFilters: wanted.courts,
    page: Number(query.page) || 1,
  });
  // One small picture each, if the venue has one.
  const covers = await coversFor(venues.map((v) => v.id));
  // On a venue's own storefront, its notices; on the marketplace, only the
  // platform's own — no venue's promotion leads the front page.
  const notices = storefront ? await showingFor(storefront.venueIds) : [await siteNotice()].filter((n) => n !== null);
  const t = await serverT();
  // Most booked first, for the few buttons; the rest stay one pick away. The venues in view (a storefront's), not the chosen
  // area's: the buttons keep their order while someone picks an area, rather than shuffling under their finger.
  const sportsOffered = await activitiesByPopularity({ venueIds });
  const link = (to: { area?: string; page?: number; has?: FilterChip[] }) => {
    const params = new URLSearchParams();
    if (to.area) params.set("area", to.area);
    const keep = to.has ?? has;
    if (keep.length > 0) params.set("has", keep.join(","));
    if (near) {
      params.set("near", `${near.lat},${near.lng}`);
      params.set("km", String(near.km));
      if (where) params.set("where", where);
    }
    if (to.page && to.page > 1) params.set("page", String(to.page));
    const qs = params.toString();
    return qs ? `/?${qs}` : "/";
  };
  const allVenues = areas.reduce((n, a) => n + a.venues, 0);
  // Somebody signed in sees where they usually play first; nobody else is asked for it.
  const sessionToken = (await cookies()).get(SESSION_COOKIE)?.value;
  const signedIn = !!sessionToken;
  // A signed-in customer's court search starts on the activity they play most here, rather than the most popular.
  const usualSport = sessionToken
    ? await getUserByToken(sessionToken)
        .then((u) => (u ? usualFor(u.id, { venueIds, limit: 1 }) : []))
        .then((list) => list[0]?.sport ?? "")
        .catch(() => "")
    : "";

  // What there really is to do here (ADR 0096): each way in is offered from what venues have, never made up.
  // MySenam's own site always offers classes (ADR 0095) and games (anybody with a booking can open one); a
  // storefront, or an install of one business, offers each only while there is one to find.
  const marketplace = isMarketplace() && !storefront;
  const today = todayISO();
  const [listed, found, dropIn, anyOffered] = await Promise.all([
    listClasses({ openOnly: true, venueIds, from: today, to: addDays(today, 13) }).catch(() => []),
    findGames({ venueIds, limit: 60 }).catch(() => []),
    dropInOffer({ venueIds }).catch((): DropInOffer => ({ sports: [], places: [] })),
    sportsOfferedAt(venueIds),
  ]);
  // Only what can still be joined: a class or game that started earlier today is gone from here.
  const classes = listed.filter((c) => !isPastSlot(c.date, c.startMin / 60));
  const games = found.filter((g) => !isPastSlot(g.date, g.startHour, g.timeZone));
  // The drop-in offer is kept ten minutes: a place that has shut since is left out.
  const dropInPlaces = dropIn.places.filter((p) => !isPastSlot(p.date, p.closeMin / 60));
  const byPopularity = (list: string[]) => {
    const rank = (s: string) => (sportsOffered.indexOf(s) + 1 || 999) * 1000 + anyOffered.indexOf(s);
    return [...new Set(list)].sort((a, b) => rank(a) - rank(b));
  };
  const classSports = byPopularity(classes.map((c) => c.sport));
  const gameSports = byPopularity(games.map((g) => g.sport));
  const offers: HomeModeOffer[] = [
    { mode: "venue" as const, sports: sportsOffered },
    ...(marketplace || classes.length > 0 ? [{ mode: "class" as const, sports: classSports }] : []),
    ...(marketplace || games.length > 0 ? [{ mode: "game" as const, sports: byPopularity([...gameSports, ...sportsOffered]) }] : []),
    ...(dropIn.sports.length > 0 ? [{ mode: "dropin" as const, sports: dropIn.sports }] : []),
  ];
  const start = readHomeChoice(new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => typeof e[1] === "string")), offers.map((o) => o.mode));
  // Every activity somebody can do here, with each way to do it.
  const ways: SportWays[] = byPopularity([...sportsOffered, ...classSports, ...dropIn.sports])
    .slice(0, 8)
    .map((sport) => ({
      sport,
      courts: sportsOffered.includes(sport),
      classes: classSports.includes(sport),
      games: gameSports.includes(sport),
      dropIn: dropIn.sports.includes(sport),
    }));
  const source = marketplace ? `&${sourceQuery("marketplace")}` : "";
  const heroSports = ways.slice(0, 4).map((w) => w.sport);

  return (
    <div className="space-y-10">
      {signedIn && <YourUsual />}
      {/* The sky field with court lines (ADR 0081): ink on it, never white; compact, so the search is in view at once (ADR 0096). */}
      <section className="rounded-2xl bg-field px-3 pb-3 pt-5 text-on-field sm:bg-court-lines sm:px-5 sm:pb-5 sm:pt-6">
        <div className="flex items-start justify-between gap-4 px-1">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{storefront?.name ?? t("home.hero.title")}</h1>
            <p className="mt-1 max-w-xl text-sm font-medium sm:text-base">{storefront ? (storefront.tagline ?? t("home.hero.body")) : t("home.hero.body")}</p>
          </div>
          {heroSports.length > 0 && (
            <div aria-hidden="true" className="hidden shrink-0 -space-x-2 sm:flex">
              {heroSports.map((s, i) => (
                <ActivityTile key={s} sport={s} size={44} className={`shadow-sm ${i % 2 ? "translate-y-2" : ""}`} />
              ))}
            </div>
          )}
        </div>
        {notices.length > 0 && (
          <div className="mt-3 space-y-2">
            {notices.slice(0, 3).map((n) => (
              <NoticeBar key={n.id} notice={n} more={t("notice.more")} tone="field" />
            ))}
          </div>
        )}
        <HomeSearch offers={offers} start={start} usualSport={usualSport} />
      </section>

      {ways.length > 1 && (
        <section aria-labelledby="home-sports-title">
          <SectionHead id="home-sports-title" title={t("home.sports.title")} />
          <SportExplorer t={t} sports={ways} source={source} />
        </section>
      )}

      {games.length > 0 && (
        <section aria-labelledby="home-games-title">
          <SectionHead id="home-games-title" title={t("home.games.title")} all={{ href: "/games", label: t("home.games.all") }} />
          <GameCards t={t} games={games.slice(0, 4)} />
        </section>
      )}

      {classes.length > 0 && (
        <section aria-labelledby="home-classes-title">
          <SectionHead id="home-classes-title" title={t("home.classes.title")} all={{ href: "/classes", label: t("home.classes.all") }} />
          <ClassCards t={t} classes={classes.slice(0, 4)} />
        </section>
      )}

      {dropInPlaces.length > 0 && (
        <section aria-labelledby="home-dropin-title">
          <SectionHead id="home-dropin-title" title={t("home.dropin.title")} />
          <DropInCards t={t} places={dropInPlaces} marketplace={marketplace} />
        </section>
      )}

      <section aria-labelledby="home-venues-title">
        <h2 id="home-venues-title" className="text-xl font-bold">{t("home.venuesTitle")}</h2>
        <p className="mt-1 text-sm text-slate-600">
          {t("home.venuesIntro")}{" "}
          <Link href="/search" className="font-medium text-brand-700 underline">
            {t("home.venuesSearchLink")}
          </Link>
          .
        </p>
        <div className="mt-4 max-w-2xl">
          <HomeNear value={near ? { ...near, where } : null} />
        </div>
        {!near &&
          areas.length > 1 &&
          (areas.length <= AREA_CHIPS ? (
            <nav className="mt-4 flex flex-wrap gap-2 text-sm">
              {[{ area: undefined, venues: allVenues, label: t("home.allAreas") }, ...areas.map((a) => ({ ...a, label: a.area }))].map(
                (a) => (
                  <Link
                    key={a.label}
                    href={link({ area: a.area })}
                    // The list changes below; the page stays where the finger is.
                    scroll={false}
                    className={`rounded-full border px-3 py-1 ${
                      a.area === area
                        ? "border-brand-600 bg-brand-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-brand-500"
                    }`}
                  >
                    {a.label} <span className="opacity-70">{a.venues}</span>
                  </Link>
                )
              )}
            </nav>
          ) : (
            // Plain GET form: works before any JavaScript has loaded.
            <form action="/" method="get" className="mt-4 flex gap-2 text-sm">
              {has.length > 0 && <input type="hidden" name="has" value={has.join(",")} />}
              <select
                name="area"
                defaultValue={area ?? ""}
                className="rounded-md border border-slate-300 px-2 py-1.5"
                aria-label={t("search.area")}
              >
                <option value="">
                  {t("home.allAreas")} ({allVenues})
                </option>
                {areas.map((a) => (
                  <option key={a.area} value={a.area}>
                    {a.area} ({a.venues})
                  </option>
                ))}
              </select>
              <button type="submit" className="rounded-md bg-brand-600 px-3 py-1.5 font-medium text-white">
                {t("search.area")}
              </button>
            </form>
          ))}
        <nav className="mt-4 flex flex-wrap items-center gap-2 text-sm" aria-label={t("fac.filterTitle")}>
          <span className="text-slate-500">{t("fac.filterTitle")}:</span>
          {FILTER_CHIPS.map((f) => {
            const on = has.includes(f);
            return (
              <Link
                key={f}
                href={link({ area, has: on ? has.filter((x) => x !== f) : [...has, f] })}
                scroll={false}
                // A link, so not "pressed" (not allowed on a link); the filters chosen are the current ones.
                aria-current={on ? "true" : undefined}
                className={`rounded-full border px-3 py-1 ${on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-brand-500"}`}
              >
                {FILTER_ICONS[f]} {t(chipPhrase(f))}
              </Link>
            );
          })}
          {has.length > 0 && (
            <Link href={link({ area, has: [] })} scroll={false} className="text-brand-700 underline">
              {t("fac.clear")}
            </Link>
          )}
        </nav>
        {venues.length === 0 && (
          <p className="mt-6 text-slate-500">{near ? t("near.none", { km: near.km }) : t("home.noVenues")}</p>
        )}
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {venues.map((venue) => {
            const sportsHere = sportsOf(venue.courts);
            const minRate = Math.min(...venue.courts.map((c) => c.offPeakRate));
            const cover = covers.get(venue.id);
            return (
              <Link
                key={venue.id}
                href={fromHere(
                  near
                    ? `/venue/${venue.id}?near=${near.lat},${near.lng}${where ? `&where=${encodeURIComponent(where)}` : ""}`
                    : `/venue/${venue.id}`
                )}
                className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-brand-500 hover:shadow-md"
              >
                {/* The same height with a photo or without, so no card looks lesser for having none. */}
                <div
                  className="flex aspect-[16/9] items-center justify-center bg-brand-50 text-4xl"
                  style={cover ? { backgroundColor: cover.color } : undefined}
                >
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
                      {sportsHere.slice(0, 3).map((s) => (
                        <ActivityGlyph key={s} sport={s} />
                      ))}
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-5">
                <div className="text-lg font-semibold group-hover:text-brand-700">
                  {venue.name}
                  {venue.access === "members" && (
                    <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 align-middle text-xs font-semibold text-violet-700">
                      🎟️ {t("access.membersBadge")}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-sm text-slate-500">
                  📍 {venue.area}
                  {venue.distanceKm !== undefined && ` · ${t("near.away", { km: venue.distanceKm })}`}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {sportsHere.map((sport) => (
                    <span
                      key={sport}
                      className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700"
                    >
                      <ActivityGlyph sport={sport} /> {sportLabel(t, sport)}
                    </span>
                  ))}
                </div>
                <div className="mt-3">
                  <Highlights t={t} items={highlights(venue.courts, venue.amenities)} />
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-sm">
                  <span className="text-slate-500">
                    {t.plural("home.courts", venue.courts.length)}
                  </span>
                  {venue.courts.length > 0 && (
                    <span className="font-semibold text-brand-700">
                      {minRate === 0 ? t("price.free") : t("home.fromRate", { rate: minRate })}
                    </span>
                  )}
                </div>
                </div>
              </Link>
            );
          })}
        </div>
        {total > pageSize && (
          <nav className="mt-6 flex items-center justify-between text-sm">
            {page > 1 ? (
              <Link href={link({ area, page: page - 1 })} className="font-medium text-brand-700 hover:underline">
                {t("home.previous")}
              </Link>
            ) : (
              <span />
            )}
            <span className="text-slate-500">
              {t("home.showing", {
                from: (page - 1) * pageSize + 1,
                to: Math.min(page * pageSize, total),
                total,
              })}
            </span>
            {page * pageSize < total ? (
              <Link href={link({ area, page: page + 1 })} className="font-medium text-brand-700 hover:underline">
                {t("home.next")}
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>

      <section aria-labelledby="home-how-title" className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 id="home-how-title" className="text-xl font-bold">{t("home.how.title")}</h2>
        <ol className="mt-3 grid gap-4 sm:grid-cols-3">
          {(["1", "2", "3"] as const).map((n) => (
            <li key={n} className="flex gap-3">
              <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-extrabold text-on-accent">
                {n}
              </span>
              <span>
                <span className="block font-semibold">{t(`home.how.step${n}Title`)}</span>
                <span className="mt-0.5 block text-sm text-slate-600">{t(`home.how.step${n}Body`)}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      {marketplace && (
        <section className="flex flex-col items-start gap-3 rounded-xl bg-brand-50 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <h2 className="text-lg font-bold">{t("home.list.title")}</h2>
            <p className="mt-0.5 text-sm text-slate-700">{t("home.list.body")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/list-your-venue" className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-bold text-white hover:bg-primary-hover">
              {t("nav.listVenue")}
            </Link>
            <Link href="/for-venues" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:border-brand-500">
              {t("home.list.more")}
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
