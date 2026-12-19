import { PLAYER_PAGE, PLAYER_PAGE_TITLE, PLAYER_SECTION_TITLE, PLAYER_PANEL } from "@/components/ui/player-surface";
import { ActivityTile } from "@/components/Glyph";
import Link from "next/link";
import { redirect } from "next/navigation";
import lazy from "next/dynamic";
import { listAreaCounts, listVenuePage, listVenuesByIds, readNear, activitiesByPopularity, listClasses, dropInOffer, sportsOfferedAt, type DropInOffer } from "@/lib/store";
import { findGames, type OpenGame } from "@/lib/games";
import { HomeNear } from "./HomeNear";
import { HomeSearch } from "./HomeSearch";
import { PlayerJourneyLinks } from "@/components/PlayerJourneyLinks";
import { readUpcomingHome } from "@/lib/upcoming-preview-read";
import { remainingUpcoming } from "@/lib/pre-arrival";
import { ClassCards, DropInCards, GameCards, SectionHead, SportExplorer, type SportWays } from "@/components/home/HomeDiscovery";
import { HomeLink } from "@/components/home/HomeLink";
import { VenueCard } from "@/components/home/VenueCard";
import { TAP } from "@/components/ui/Button";
import { ALL_ACTIVITIES, homeScope, panelParams, readHomeChoice, type HomeModeOffer } from "@/lib/home-modes";
import { addDays, isPastSlot, todayISO } from "@/lib/time";
import { NoticeBar } from "@/components/NoticeBar";
import { showingFor, siteNotice } from "@/lib/notices";
import { serverT } from "@/lib/locale";
import { currentStorefront } from "@/lib/storefront";
import { isMarketplace } from "@/lib/mode";
import { sourceQuery, withSource } from "@/lib/booking-source";
import { sportLabel } from "@/lib/i18n";
import { chipPhrase, FILTER_CHIPS, FILTER_ICONS, readFacilityFilters, type FilterChip } from "@/lib/facilities";
import { coversFor } from "@/lib/photos";
import { cookies } from "next/headers";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { usualFor } from "@/lib/usual";
import { playerPreferences } from "@/lib/player-preferences-read";
import { defaultPreferences, preferredSport, wantsActivity } from "@/lib/player-preferences";
import { PreferenceShortcuts } from "@/components/PreferenceShortcuts";
import { YourUsual } from "@/components/YourUsual";
import { favouriteIds } from "@/lib/favourites";
import { courtSports } from "@/lib/court-activities";
import { MAX_COURT_HOURS } from "@/lib/types";

// Cards only a signed-in customer is shown: rendered on the server as before, their scripts fetched only when one is on
// the page, so a visitor signed out downloads none of them (tests/page-weight.test.ts, B255).
const PreArrivalCard = lazy(() => import("@/components/PreArrivalCard").then((m) => m.PreArrivalCard));
const UpcomingActivityPreview = lazy(() => import("@/components/UpcomingActivityPreview").then((m) => m.UpcomingActivityPreview));
const PostSessionCard = lazy(() => import("@/components/PostSessionCard").then((m) => m.PostSessionCard));
const SavedDiscovery = lazy(() => import("@/components/SavedDiscovery").then((m) => m.SavedDiscovery));

export const dynamic = "force-dynamic";

/** Beyond this many areas, a dropdown rather than a row of buttons. */
const AREA_CHIPS = 12;
/** A signed-in customer's favourite venues shown here, the latest saved first; the rest are on the account page. */
const HOME_FAVOURITES = 3;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const storefront = await currentStorefront();
  // A one-venue storefront is that venue's website: straight to its booking page.
  if (storefront?.venueIds.length === 1) redirect(`/venue/${storefront.venueIds[0]}`);
  const query = await searchParams;
  const address = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => typeof e[1] === "string"));
  const venueIds = storefront?.venueIds;
  // A venue found from MySenam's own listing says so on its link (lib/booking-source.ts); a storefront's is the venue's own, known by its host.
  const fromHere = (path: string) => (storefront ? path : withSource(path, "marketplace"));
  const t = await serverT();

  // Somebody signed in: where they usually play (shown after the search, its space kept from the start), the activity
  // they play most here (the page's default), and where they stand in the games shown.
  const sessionToken = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = sessionToken ? await getUserByToken(sessionToken).catch(() => null) : null;
  const prefs = user && isMarketplace() && !storefront ? await playerPreferences(user.id).catch(() => ({ ...defaultPreferences(), enabled: false })) : defaultPreferences();
  const usual = user && prefs.enabled ? await usualFor(user.id, { venueIds, limit: 1 }).catch(() => []) : [];
  // Their favourite venues (lib/favourites.ts): only those they may still see; the hearts on the cards say which.
  const favourites = user ? await favouriteIds(user.id, { venueIds }).catch(() => []) : [];

  // What there really is to do here (ADR 0096): each way in is offered from what venues have, never made up.
  // MySenam's own site always offers classes (ADR 0095) and games (anybody with a booking can open one); a
  // storefront, or an install of one business, offers each only while there is one to find.
  const marketplace = isMarketplace() && !storefront;
  const today = todayISO();
  // Most booked first, for the few buttons; the rest stay one pick away. The venues in view (a storefront's), not the chosen
  // area's: the buttons keep their order while someone picks an area, rather than shuffling under their finger.
  const [sportsOffered, anyOffered, listed, found, dropIn, upcoming] = await Promise.all([
    activitiesByPopularity({ venueIds }),
    sportsOfferedAt(venueIds),
    listClasses({ openOnly: true, venueIds, from: today, to: addDays(today, 13) }).catch(() => []),
    findGames({ venueIds, limit: 60 }).catch((): OpenGame[] => []),
    dropInOffer({ venueIds }).catch((): DropInOffer => ({ sports: [], places: [] })),
    // A signed-in customer's next session, on every install as on Play; not on a storefront, whose page is the venue's.
    user && !storefront ? readUpcomingHome(user.id, t, prefs.enabled).catch(() => ({ rows: [], next: null, recent: null })) : Promise.resolve({ rows: [], next: null, recent: null }),
  ]);

  // The activity the whole page is about (decision D-2, option B; ADR 0096 as amended on 10 December 2026): the
  // address's, else a signed-in customer's usual one, else all activities. A guest is never put on one silently.
  const usualSport = preferredSport(prefs, anyOffered) ?? (usual[0] && anyOffered.includes(usual[0].sport) ? usual[0].sport : "");
  const scope = homeScope(query.sport, anyOffered, usualSport);
  const sport = scope || undefined;

  // Near a place the visitor chose (typed, or their phone's own, in the address: never one guessed for them), the games,
  // classes and places to drop in below are those within its distance, nearest first, as the venue list is.
  const near = readNear(query.near, query.km);
  const where = near && query.where ? query.where.slice(0, 80) : null;

  // Only what can still be joined: a class or game that started earlier today is gone from here.
  const classes = listed.filter((c) => !isPastSlot(c.date, c.startMin / 60));
  const games = found.filter((g) => !isPastSlot(g.date, g.startHour, g.timeZone));
  // The chosen activity's own places to drop in (B128), not those of the top few for all that happen to be it. The offer
  // is kept ten minutes: a place that has shut since is left out.
  const dropInShown =
    scope && dropIn.sports.includes(scope)
      ? await dropInOffer({ venueIds, sport: scope, ...(near ? { near } : {}) }).catch(() => (near ? { ...dropIn, places: [] } : dropIn))
      : near
        ? await dropInOffer({ venueIds, near }).catch(() => ({ ...dropIn, places: [] }))
        : dropIn;
  const dropInPlaces = dropInShown.places.filter((p) => !isPastSlot(p.date, p.closeMin / 60) && (!scope || p.sport === scope));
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
  const enabled = offers.map((o) => o.mode);
  const start = readHomeChoice(address, enabled);

  // The games shown, of the chosen activity, with where the viewer stands in each.
  const shownGames = (
    scope || user || near
      ? await findGames({ venueIds, sport, limit: 4, ...(near ? { near, nearestFirst: true } : {}), ...(user ? { forUser: user.id } : {}) })
          .then((list) => list.filter((g) => !isPastSlot(g.date, g.startHour, g.timeZone)))
          .catch(() => (near ? [] : games.filter((g) => !scope || g.sport === scope)))
      : games
  ).slice(0, 4);
  const shownClasses = (
    near
      ? (await listClasses({ openOnly: true, venueIds, from: today, to: addDays(today, 13), near }).catch(() => []))
          .filter((c) => !isPastSlot(c.date, c.startMin / 60))
          .sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || a.date.localeCompare(b.date) || a.startMin - b.startMin)
      : classes
  )
    .filter((c) => !scope || c.sport === scope)
    .slice(0, 4);

  // Every activity somebody can do here, with each way to do it: the chosen one alone, once one is chosen.
  const waysFor = (s: string): SportWays => ({
    sport: s,
    courts: sportsOffered.includes(s),
    classes: classSports.includes(s),
    games: gameSports.includes(s),
    dropIn: dropIn.sports.includes(s),
  });
  const ways: SportWays[] = scope ? [waysFor(scope)] : byPopularity([...sportsOffered, ...classSports, ...dropIn.sports]).slice(0, 8).map(waysFor);
  const source = marketplace ? `&${sourceQuery("marketplace")}` : "";
  const heroSports = byPopularity([...sportsOffered, ...classSports, ...dropIn.sports]).slice(0, 4);

  // The venue list, of the chosen activity: its areas counted for it too.
  const areas = await listAreaCounts({ venueIds, sport, classesToo: true });
  // Near somewhere, nearest first; otherwise by area.
  // An area nobody has a venue in is no area at all.
  const area = !near && areas.some((a) => a.area === query.area) ? query.area : undefined;
  // One page of venues, never all of them: with thousands, all of them is
  // megabytes of page for somebody who wants the court down the road.
  // Must have: air-con, showers, parking...
  const wanted = readFacilityFilters(query.has);
  const has = FILTER_CHIPS.filter((f) => (wanted.amenities as string[]).includes(f) || (wanted.courts as string[]).includes(f));
  const { venues, total, page, pageSize } = await listVenuePage({
    area,
    sport,
    classesToo: true,
    venueIds,
    near: near ?? undefined,
    amenities: wanted.amenities,
    courtFilters: wanted.courts,
    page: Number(query.page) || 1,
  });
  // A few of their favourites, of the chosen activity: each one's card as in the list below, the heart filled.
  const favouriteCards = favourites.length
    ? (await listVenuesByIds(favourites.slice(0, 12)))
        .filter((v) => !scope || v.courts.some((c) => courtSports(c).includes(scope)))
        .sort((a, b) => favourites.indexOf(a.id) - favourites.indexOf(b.id))
    : [];
  // One small picture each, if the venue has one.
  const covers = await coversFor([...new Set([...venues, ...favouriteCards.slice(0, HOME_FAVOURITES)].map((v) => v.id))]);
  // The next free time on each card (lib/next-free.ts), for the length asked in the search panel, else an hour.
  const asked = Number(query.minutes);
  const nextFree = { minutes: Number.isInteger(asked) && asked >= 15 && asked <= MAX_COURT_HOURS * 60 ? asked : undefined };
  const heart = (id: number) => (user ? { saved: favourites.includes(id) } : undefined);
  // On a venue's own storefront, its notices; on the marketplace, only the
  // platform's own — no venue's promotion leads the front page.
  const notices = storefront ? await showingFor(storefront.venueIds) : [await siteNotice()].filter((n) => n !== null);

  // The venue list's own links keep the search panel's choices (DSC-04): the way, the activity, the day, the time, the
  // level and the length, beside the list's area, must-haves, place and page.
  const panel = panelParams(address, enabled);
  const link = (to: { area?: string; page?: number; has?: FilterChip[]; sport?: string }) => {
    const params = new URLSearchParams(panel);
    if (to.sport !== undefined) params.set("sport", to.sport);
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
  // The full list of games or classes, on the chosen activity and near the place chosen, as these few are.
  const listHref = (path: string) => {
    const q = new URLSearchParams();
    if (scope) q.set("sport", scope);
    if (near) {
      q.set("near", `${near.lat},${near.lng}`);
      q.set("km", String(near.km));
      if (where) q.set("where", where);
    }
    const qs = q.toString();
    return qs ? `${path}?${qs}` : path;
  };
  // A venue's page opens on the chosen activity, and says how far it is from the place searched near.
  const venueHref = (id: number) => {
    const q = new URLSearchParams();
    if (scope) q.set("sport", scope);
    if (near) q.set("near", `${near.lat},${near.lng}`);
    if (near && where) q.set("where", where);
    const qs = q.toString();
    return fromHere(qs ? `/venue/${id}?${qs}` : `/venue/${id}`);
  };
  // 44 pixels tall on a phone and any touch screen (B97), 36 with a mouse on a wider one.
  const chip = (on: boolean) =>
    `inline-flex min-h-11 items-center rounded-full border px-3 sm:min-h-9 pointer-coarse:min-h-11 ${on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-brand-500"}`;

  return (
    <div className={PLAYER_PAGE}>
      {/* The sky field with court lines (ADR 0081): ink on it, never white; compact, so the search is in view at once (ADR 0096). */}
      <section className="rounded-2xl bg-field px-3 pb-3 pt-5 text-on-field sm:bg-court-lines sm:px-5 sm:pb-5 sm:pt-6">
        <div className="flex items-start justify-between gap-4 px-1">
          <div>
            <h1 className={PLAYER_PAGE_TITLE}>{storefront?.name ?? t(user && marketplace ? "journey.homeTitle" : "home.hero.title")}</h1>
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
        <HomeSearch offers={offers} start={start} usualSport={usualSport} scope={scope} />
        {marketplace && <Link href={scope ? `/make-it-happen?sport=${encodeURIComponent(scope)}` : "/make-it-happen"} className="mt-3 inline-flex min-h-11 items-center gap-2 px-1 font-semibold text-on-field underline">{t("intent.homeLink")}</Link>}
      </section>

      {/* After the search, never above it: its space is kept from the first paint, so the search never moves (DSC-06). */}
      {user && !storefront && <>
        <PreArrivalCard next={upcoming.next} renderedAt={Date.now()} />
        <UpcomingActivityPreview rows={remainingUpcoming(upcoming.rows, upcoming.next)} />
        {!upcoming.next && <PostSessionCard session={upcoming.recent} renderedAt={Date.now()} />}
      </>}
      {(usual.length > 0 || (user && marketplace && (wantsActivity(prefs, "court") || wantsActivity(prefs, "social") || wantsActivity(prefs, "learning")))) && <YourUsual reserve={usual.length > 0} continuity={marketplace} />}

      {favouriteCards.length > 0 && (
        <section aria-labelledby="home-favourites-title" data-testid="home-favourites">
          <SectionHead
            id="home-favourites-title"
            title={t("fav.homeTitle")}
            all={favourites.length > HOME_FAVOURITES ? { href: "/account#favourites", label: t("fav.all") } : undefined}
          />
          <div className="mt-3 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {favouriteCards.slice(0, HOME_FAVOURITES).map((venue) => (
              <VenueCard
                key={venue.id}
                t={t}
                venue={venue}
                cover={covers.get(venue.id)}
                href={venueHref(venue.id)}
                sport={scope}
                heart={{ saved: true }}
                nextFree={nextFree}
              />
            ))}
          </div>
        </section>
      )}

      {user && !storefront && upcoming.next && <PostSessionCard session={upcoming.recent} renderedAt={Date.now()} />}
      {user && marketplace && <PreferenceShortcuts t={t} preferences={prefs} offered={anyOffered} />}
      {user && marketplace && <SavedDiscovery />}
      {ways.length > (scope ? 0 : 1) && (
        <section aria-labelledby="home-sports-title">
          <SectionHead id="home-sports-title" title={t("home.sports.title")} />
          <SportExplorer t={t} sports={ways} source={source} />
        </section>
      )}

      {shownGames.length > 0 && (
        <section aria-labelledby="home-games-title">
          <SectionHead id="home-games-title" title={t("home.games.title")} all={{ href: listHref("/games"), label: t("home.games.all") }} />
          <GameCards t={t} games={shownGames} />
        </section>
      )}

      {shownClasses.length > 0 && (
        <section aria-labelledby="home-classes-title">
          <SectionHead id="home-classes-title" title={t("home.classes.title")} all={{ href: listHref("/classes"), label: t("home.classes.all") }} />
          <ClassCards t={t} classes={shownClasses} />
        </section>
      )}

      {dropInPlaces.length > 0 && (
        <section aria-labelledby="home-dropin-title">
          <SectionHead id="home-dropin-title" title={t("home.dropin.title")} />
          <DropInCards t={t} places={dropInPlaces} marketplace={marketplace} />
        </section>
      )}

      <section aria-labelledby="home-venues-title">
        <h2 id="home-venues-title" className={PLAYER_SECTION_TITLE}>{t("home.venuesTitle")}</h2>
        <p className="mt-1 text-sm text-slate-600">
          {t("home.venuesIntro")}{" "}
          <Link href={scope ? `/search?sport=${scope}` : "/search"} className="font-medium text-brand-700 underline">
            {t("home.venuesSearchLink")}
          </Link>
          .
        </p>
        {scope && (
          <p className="mt-2 text-sm text-slate-700" data-testid="home-scope">
            {t("home.showingFor", { sport: sportLabel(t, scope) })}{" "}
            <HomeLink href={link({ area, sport: ALL_ACTIVITIES })} scroll={false} className="font-medium text-brand-700 underline">
              {t("home.showAll")}
            </HomeLink>
          </p>
        )}
        <div className="mt-4 max-w-2xl">
          <HomeNear value={near ? { ...near, where } : null} />
        </div>
        {!near &&
          areas.length > 1 &&
          (areas.length <= AREA_CHIPS ? (
            <nav className="mt-4 flex flex-wrap gap-2 text-sm" aria-label={t("search.area")}>
              {[{ area: undefined, venues: allVenues, label: t("home.allAreas") }, ...areas.map((a) => ({ ...a, label: a.area }))].map(
                (a) => (
                  <HomeLink
                    key={a.label}
                    href={link({ area: a.area })}
                    // The list changes below; the page stays where the finger is.
                    scroll={false}
                    aria-current={a.area === area ? "true" : undefined}
                    className={chip(a.area === area)}
                  >
                    {a.label} <span className="ml-1">{a.venues}</span>
                  </HomeLink>
                )
              )}
            </nav>
          ) : (
            // Plain GET form: works before any JavaScript has loaded, and keeps the panel's choices.
            <form action="/" method="get" className="mt-4 flex gap-2 text-sm">
              {[...panel.entries()].map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              {has.length > 0 && <input type="hidden" name="has" value={has.join(",")} />}
              <select
                name="area"
                defaultValue={area ?? ""}
                className={`rounded-md border border-slate-300 px-2 py-1.5 ${TAP}`}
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
              <button type="submit" className={`rounded-md bg-brand-600 px-3 py-1.5 font-medium text-white ${TAP}`}>
                {t("search.area")}
              </button>
            </form>
          ))}
        <nav className="mt-4 flex flex-wrap items-center gap-2 text-sm" aria-label={t("fac.filterTitle")}>
          <span className="text-slate-600">{t("fac.filterTitle")}:</span>
          {FILTER_CHIPS.map((f) => {
            const on = has.includes(f);
            return (
              <HomeLink
                key={f}
                href={link({ area, has: on ? has.filter((x) => x !== f) : [...has, f] })}
                scroll={false}
                // A link, so not "pressed" (not allowed on a link); the filters chosen are the current ones.
                aria-current={on ? "true" : undefined}
                className={chip(on)}
              >
                {FILTER_ICONS[f]} {t(chipPhrase(f))}
              </HomeLink>
            );
          })}
          {has.length > 0 && (
            <HomeLink href={link({ area, has: [] })} scroll={false} className={`inline-flex items-center text-brand-700 underline ${TAP}`}>
              {t("fac.clear")}
            </HomeLink>
          )}
        </nav>
        {venues.length === 0 && (
          <p className="mt-6 text-slate-600">
            {near ? t("near.none", { km: near.km }) : scope ? t("home.noVenuesFor", { sport: sportLabel(t, scope) }) : t("home.noVenues")}
          </p>
        )}
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {venues.map((venue) => (
            <VenueCard
              key={venue.id}
              t={t}
              venue={venue}
              cover={covers.get(venue.id)}
              href={venueHref(venue.id)}
              sport={scope}
              heart={heart(venue.id)}
              nextFree={nextFree}
            />
          ))}
        </div>
        {total > pageSize && (
          <nav className="mt-6 flex items-center justify-between text-sm" aria-label={t("home.venuesTitle")}>
            {page > 1 ? (
              <HomeLink href={link({ area, page: page - 1 })} className="font-medium text-brand-700 hover:underline">
                {t("home.previous")}
              </HomeLink>
            ) : (
              <span />
            )}
            <span className="text-slate-600">
              {t("home.showing", {
                from: (page - 1) * pageSize + 1,
                to: Math.min(page * pageSize, total),
                total,
              })}
            </span>
            {page * pageSize < total ? (
              <HomeLink href={link({ area, page: page + 1 })} className="font-medium text-brand-700 hover:underline">
                {t("home.next")}
              </HomeLink>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>

      <PlayerJourneyLinks page="home" knownSignedIn={!!user} />
      <section aria-labelledby="home-how-title" className={`${PLAYER_PANEL} p-5 sm:p-6`}>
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

      {marketplace && !user && (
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
