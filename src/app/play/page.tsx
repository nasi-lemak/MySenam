import { PLAYER_PAGE, PLAYER_PANEL, PLAYER_SECTION_TITLE } from "@/components/ui/player-surface";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import lazy from "next/dynamic";
import { isMarketplace } from "@/lib/mode";
import { InviteCodeEntry } from "@/components/games/InviteCodeEntry";
import { OpponentFinder } from "@/components/Opponents";
import { minePlaces, PlayGames, PlayLadders, PlayLeagues, PlayTournaments } from "@/components/play/PlayDiscovery";
import { PlayCommunity, PlayHero, PlayModes, YourPlay } from "@/components/play/PlayHub";
import { PlaySportChips } from "@/components/play/PlaySportChips";
import { playerPreferences } from "@/lib/player-preferences-read";
import { defaultPreferences, wantsActivity } from "@/lib/player-preferences";
import { compactPlayDashboard } from "@/lib/journey-priority";
import { PreferenceShortcuts } from "@/components/PreferenceShortcuts";
import { PlayRecommendations } from "@/components/PlayRecommendations";
import { readUpcomingHome } from "@/lib/upcoming-preview-read";
import { PlayerJourneyLinks } from "@/components/PlayerJourneyLinks";
import { orderSports, PLAY_GAMES_SHOWN, perSportShare, playHref, readPlayMode, type PlayMode } from "@/components/play/play-hub";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { findGames, openGameCounts, type OpenGame } from "@/lib/games";
import { sportLabel } from "@/lib/i18n";
import { publicLadders, publicLadderSports, type Ladder } from "@/lib/ladders";
import { publicLeagues, publicLeagueSports, type League } from "@/lib/leagues";
import { serverT } from "@/lib/locale";
import { playDashboard } from "@/lib/play-dashboard";
import { siteOrigin } from "@/lib/seo";
import { PLAY_SPORT_COOKIE, playSportDefault } from "@/lib/sport-preference";
import { sportsOfferedAt } from "@/lib/store";
import { currentStorefront } from "@/lib/storefront";
import { publicTeamLeagues, publicTeamLeagueSports, type TeamLeague } from "@/lib/team-leagues";
import { todayISO } from "@/lib/time";
import { publicTournaments, publicTournamentSports, type Tournament } from "@/lib/tournaments";
import type { Sport } from "@/lib/types";

// Cards only a signed-in player is shown: rendered on the server as before, their scripts fetched only when one is on the
// page, as on the front page (tests/page-weight.test.ts).
const PreArrivalCard = lazy(() => import("@/components/PreArrivalCard").then((m) => m.PreArrivalCard));
const PostSessionCard = lazy(() => import("@/components/PostSessionCard").then((m) => m.PostSessionCard));
const SavedDiscovery = lazy(() => import("@/components/SavedDiscovery").then((m) => m.SavedDiscovery));

export const dynamic = "force-dynamic";

/** Every view of the hub (`?mode=`, `?sport=`, `?opponent=`) is the one page to a search engine. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("play.title"), description: t("play.metaDescription"), alternates: { canonical: `${await siteOrigin()}/play` } };
}

/** At most this many of each kind of competition on the hub; the full lists are one link away. */
const TOURNAMENTS_SHOWN = 4;
const LEAGUES_SHOWN = 3;
const LADDERS_SHOWN = 4;
/** The games read for one sport's taste on the hub: the few shown and one more (B121: filtered in the database, never read and then sifted). */
const GAMES_READ = PLAY_GAMES_SHOWN + 1;

type ModeView =
  | { mode: "games"; games: OpenGame[]; sports: string[] }
  | { mode: "tournaments"; list: Tournament[]; sports: string[] }
  | { mode: "leagues"; box: League[]; team: TeamLeague[]; sports: string[] }
  | { mode: "ladders"; list: Ladder[]; sports: string[] };

/**
 * One activity's listings and the sports it has anything for: one bounded query for the listings of each kind and one
 * for its sports (games: the open games counted by sport in the database, then a few of the sport shown, B121).
 */
async function loadMode(mode: PlayMode, venueIds: number[] | undefined, sport: Sport | undefined, viewerId: number | undefined): Promise<ModeView> {
  if (mode === "tournaments") {
    const [list, sports] = await Promise.all([
      publicTournaments({ venueIds, sport, open: true, limit: TOURNAMENTS_SHOWN }),
      publicTournamentSports({ venueIds, open: true }),
    ]);
    return { mode, list, sports };
  }
  if (mode === "leagues") {
    const [box, team, boxSports, teamSports] = await Promise.all([
      publicLeagues({ venueIds, sport, limit: LEAGUES_SHOWN }),
      publicTeamLeagues({ venueIds, sport, limit: LEAGUES_SHOWN }),
      publicLeagueSports({ venueIds }),
      publicTeamLeagueSports({ venueIds }),
    ]);
    return { mode, box, team, sports: [...boxSports, ...teamSports] };
  }
  if (mode === "ladders") {
    const [list, sports] = await Promise.all([publicLadders({ venueIds, sport, limit: LADDERS_SHOWN }), publicLadderSports({ venueIds })]);
    return { mode, list, sports };
  }
  if (sport) {
    const [counts, games] = await Promise.all([openGameCounts({ venueIds }), findGames({ venueIds, sport, limit: GAMES_READ, forUser: viewerId })]);
    return { mode, games, sports: Object.keys(counts.sports) };
  }
  const sports = Object.keys((await openGameCounts({ venueIds })).sports);
  const games = sports.length === 0 ? [] : await findGames({ venueIds, limit: GAMES_READ, perSport: perSportShare(sports.length), forUser: viewerId });
  return { mode, games, sports };
}

/**
 * Play (docs/features/matchmaking.md#play-the-hub): somewhere to find a game, a competition and people to play with,
 * for somebody with nobody to play with yet as much as for a regular. A short welcome with *Find a game* and *Host a
 * game*; for somebody signed in, *Your play*; the four activities (`?mode=games|tournaments|leagues|ladders`, games by
 * default) and the sports each has (`?sport=`, `all` for all; else the server's default: the person's own recent play
 * of that activity, then of every activity, then the sport last chosen by hand, then all sports); a few real listings of the activity with its full list a link
 * away, or an empty state that says which empty it is; an invitation code; the sporting community; how the money goes.
 * `?opponent=ID`, the link a booker shares to find an opposing team, opens that request first (components/Opponents.tsx).
 */
export default async function PlayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await serverT();
  const q = await searchParams;
  const mode = readPlayMode(q.mode);
  const asked = q.opponent;
  const sharedId = typeof asked === "string" && /^\d{1,9}$/.test(asked) ? Number(asked) : null;
  const venueIds = (await currentStorefront())?.venueIds;
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const [user, offered] = await Promise.all([token ? getUserByToken(token).catch(() => null) : Promise.resolve(null), sportsOfferedAt(venueIds)]);
  const signedIn = user !== null;
  const prefs = user && isMarketplace() && !venueIds ? await playerPreferences(user.id).catch(() => ({ ...defaultPreferences(), enabled: false })) : defaultPreferences();
  const chosen = await playSportDefault({
    url: typeof q.sport === "string" ? q.sport : null,
    viewerId: user?.id ?? null,
    preferences: prefs,
    cookie: jar.get(PLAY_SPORT_COOKIE)?.value ?? null,
    offered,
    // The activity shown starts on the person's own play of it (B122): tournaments from their entries, games from their games.
    kind: mode,
  });
  const sport = chosen.sport;
  // A sport the address chose (all included) goes along to another activity; a default is worked out afresh there.
  const inAddress = chosen.source === "url" ? sport : undefined;
  const [dashboard, view, upcoming] = await Promise.all([
    user ? playDashboard(user.id).catch(() => null) : Promise.resolve(null),
    loadMode(mode, venueIds, sport ?? undefined, user?.id),
    user && !venueIds && sharedId === null ? readUpcomingHome(user.id, t, prefs.enabled).catch(() => null) : Promise.resolve(null),
  ]);
  const today = todayISO();
  const mine = minePlaces(dashboard?.competitions);
  const compactDashboard = dashboard ? compactPlayDashboard(dashboard, upcoming?.next, upcoming?.recent) : null;

  // Only sports this activity has something for, and the one shown (so it can be undone); none while it has nothing.
  const have = orderSports(view.sports, offered);
  const chipSports = sport && have.length > 0 && !have.includes(sport) ? [...have, sport] : have;
  const chips =
    chipSports.length > 1 || (sport && chipSports.length > 0)
      ? [
          { sport: null, name: t("games.allSports"), href: playHref(mode, null), on: sport === null },
          ...chipSports.map((s) => ({ sport: s, name: sportLabel(t, s), href: playHref(mode, s), on: s === sport })),
        ]
      : [];

  const findHref = mode === "games" ? "#play-discover" : `${playHref("games", inAddress)}#play-discover`;
  const finder = <OpponentFinder sharedId={sharedId} sports={offered} signedIn={signedIn} />;

  return (
    <div className={PLAYER_PAGE}>
      <PlayHero t={t} signedIn={signedIn} findHref={findHref} />
      {isMarketplace() && venueIds === undefined && <Link href={sport ? `/make-it-happen?sport=${encodeURIComponent(sport)}` : "/make-it-happen"} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t("intent.homeLink")}</Link>}
      {/* A shared request for an opposing team is what its link was opened for: first. */}
      {sharedId !== null && (
        <div id="opponents" className="scroll-mt-4">
          {finder}
        </div>
      )}
      {upcoming?.next && <PreArrivalCard next={upcoming.next} renderedAt={Date.now()} />}
      {compactDashboard && <YourPlay t={t} dashboard={compactDashboard} today={today} />}
      {dashboard && sharedId === null && !upcoming?.next && !upcoming?.recent && !dashboard.items.length && !dashboard.waiting.length && !dashboard.competitions.length && !dashboard.lastHosted && (
        <section className={`${PLAYER_PANEL} p-4`} data-testid="your-play-empty">
          <h2 className={PLAYER_SECTION_TITLE}>{t("play.yours.title")}</h2>
          <p className="mt-1 text-sm text-fg-muted">{t("journey.playEmpty")}</p>
          <Link href={findHref} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">{t("games.title")} →</Link>
        </section>
      )}

      {signedIn && sharedId === null && (
        <nav id="your-plans" aria-label={t("poll.myPlans")} className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-2 scroll-mt-4" data-testid="play-plans">
          <Link href="/my-plans" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline">{t("poll.myPlans")}</Link>
          {isMarketplace() && venueIds === undefined && <Link href="/make-it-happen#saved" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline">{t("intent.savedTitle")}</Link>}
        </nav>
      )}
      <div id="play-discover" className="scroll-mt-4 space-y-4">
        <PlayModes t={t} current={mode} sport={inAddress} />
        {chips.length > 0 && <PlaySportChips label={t("cmp.filter.sport")} chips={chips} />}
        {view.mode === "games" ? (
          <PlayGames t={t} games={view.games} anyGames={view.sports.length > 0} sport={sport} signedIn={signedIn} today={today} />
        ) : view.mode === "tournaments" ? (
          <PlayTournaments t={t} list={view.list} anyOpen={view.sports.length > 0} sport={sport} mine={mine} />
        ) : view.mode === "leagues" ? (
          <PlayLeagues t={t} box={view.box} team={view.team} anyListed={view.sports.length > 0} sport={sport} mine={mine} />
        ) : (
          <PlayLadders t={t} list={view.list} anyListed={view.sports.length > 0} sport={sport} mine={mine} />
        )}
      </div>

      {upcoming?.recent && <PostSessionCard session={upcoming.recent} renderedAt={Date.now()} />}
      {signedIn && !venueIds && isMarketplace() && sharedId === null && prefs.enabled && <>
        {(wantsActivity(prefs, "court") || wantsActivity(prefs, "social") || wantsActivity(prefs, "learning")) && <PlayRecommendations />}
        <PreferenceShortcuts t={t} preferences={prefs} offered={offered} />
      </>}
      <section className={`${PLAYER_PANEL} px-4 py-3`} aria-label={t("games.code.title")} data-testid="play-invite-code">
        <InviteCodeEntry />
      </section>

      <PlayerJourneyLinks page="play" choice={{ sport }} knownSignedIn={signedIn} />
      {signedIn && sharedId === null && <SavedDiscovery choice={{ sport }} />}
      <PlayCommunity t={t} signedIn={signedIn} sport={sport} />
      {sharedId === null && (
        <div id="opponents" className="scroll-mt-4">
          {finder}
        </div>
      )}

      <section aria-labelledby="play-how-title" className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">
        <h2 id="play-how-title" className="font-semibold text-slate-900">
          {t("play.how.title")}
        </h2>
        <p className="mt-1">{t("play.how.body")}</p>
      </section>
    </div>
  );
}
