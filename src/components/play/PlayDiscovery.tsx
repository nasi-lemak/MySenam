/**
 * What the Play hub lists for the activity chosen (docs/features/matchmaking.md#play-the-hub): a few real ones, with
 * the full list one link away, or an empty state that says which empty it is and offers a way on. Nothing is counted
 * and nothing is made up. Server components.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { CompetitionEmpty } from "@/components/competitions/CompetitionEmpty";
import { LadderCard } from "@/components/competitions/LadderCard";
import { LeagueCard } from "@/components/competitions/LeagueCard";
import { TeamLeagueCard } from "@/components/competitions/TeamLeagueCard";
import { TournamentCard } from "@/components/competitions/TournamentCard";
import { EmptyState } from "@/components/EmptyState";
import { StatusPill } from "@/components/StatusPill";
import { GameCard } from "@/components/games/GameCard";
import { SectionHead } from "@/components/home/HomeDiscovery";
import type { OpenGame } from "@/lib/games";
import { sportLabel, type T } from "@/lib/i18n";
import type { Ladder } from "@/lib/ladders";
import type { League } from "@/lib/leagues";
import type { CompetitionPlace, MyCompetition } from "@/lib/play-dashboard";
import type { TeamLeague } from "@/lib/team-leagues";
import type { Tournament } from "@/lib/tournaments";
import { hostHref, placeChip } from "./PlayHub";
import { TellMeWhen } from "./TellMeWhen";
import { gamesPreview, playHref } from "./play-hub";

const withSport = (path: string, sport: string | null) => (sport ? `${path}?sport=${encodeURIComponent(sport)}` : path);

/** The viewer's own places, by competition ("league-3"), for the chip on its card. */
export type MinePlaces = Map<string, CompetitionPlace>;

export function minePlaces(list: readonly MyCompetition[] | undefined): MinePlaces {
  // A place held for a child is the child's, not the viewer's own: the card's chip is for the viewer's own place only.
  return new Map((list ?? []).filter((c) => c.forName === null).map((c) => [`${c.kind}-${c.id}`, c.place]));
}

/** A card, with the viewer's own place in it above, where they have one (PLY-17). */
function Mine({ t, place, children }: { t: T; place: CompetitionPlace | undefined; children: ReactNode }) {
  return (
    <li className="flex flex-col gap-1">
      {place && (
        <span data-testid="my-place-chip">
          <StatusPill tone="success">{placeChip(t, place)}</StatusPill>
        </span>
      )}
      {children}
    </li>
  );
}

function Cards({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid={testId}>
      {children}
    </ul>
  );
}

/**
 * Open games: today's, then the rest of the week's (at most six), and only where the week has none, the soonest after.
 * Empty, it tells no games at all (be the first: host one, book a court) from none of this sport (host one, all
 * sports, a court for it).
 */
export function PlayGames({ t, games, anyGames, sport, signedIn, today }: { t: T; games: OpenGame[]; anyGames: boolean; sport: string | null; signedIn: boolean; today: string }) {
  const preview = gamesPreview(games, sport, today);
  const all = { href: withSport("/games", sport), label: sport ? t("play.games.allSport", { sport: sportLabel(t, sport) }) : t("play.games.all") };
  const host = { label: signedIn ? t("games.host") : t("games.hostSignIn"), href: hostHref(signedIn) };
  const groups: { key: string; title: string; games: OpenGame[] }[] = [
    { key: "today", title: t("search.today"), games: preview.today },
    { key: "week", title: t("play.games.week"), games: preview.week },
    { key: "later", title: t("play.games.later"), games: preview.later },
  ].filter((g) => g.games.length > 0);
  return (
    <section aria-labelledby="play-games-title" data-testid="play-games">
      <SectionHead id="play-games-title" title={t("play.games.title")} all={groups.length > 0 ? all : undefined} />
      {groups.length === 0 ? (
        <div className="mt-3">
          {!anyGames ? (
            <EmptyState
              title={t("play.empty.gamesNone")}
              body={t("play.empty.gamesNoneBody")}
              glyph="feature/games"
              actions={[host, { label: t("acct.bookOne"), href: withSport("/search", sport) }]}
            />
          ) : (
            <>
              <EmptyState
                title={t("play.empty.gamesSport", { sport: sportLabel(t, sport ?? "") })}
                body={t("play.empty.gamesSportBody")}
                sport={sport ?? undefined}
                glyph="feature/games"
                actions={[host, { label: t("games.allSports"), href: playHref("games", null) }, { label: t("acct.bookOne"), href: withSport("/search", sport) }]}
              />
              {signedIn && sport && (
                <div className="mt-3 flex justify-center">
                  <TellMeWhen sport={sport} />
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        groups.map((g) => (
          <div key={g.key} className="mt-3" data-testid={`play-games-${g.key}`}>
            <h3 className="text-sm font-semibold text-slate-700">{g.title}</h3>
            <ul className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {g.games.map((game) => (
                <li key={game.id}>
                  <GameCard t={t} game={game} href={`/games?game=${game.id}`} />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

/**
 * Tournaments taking entries now (soonest first, at most four). Empty, it says none is taking entries (for this sport,
 * or at all) and points to the full list, where those coming up are, and to games; customers never create one.
 */
export function PlayTournaments({ t, list, anyOpen, sport, today, mine = new Map() }: { t: T; list: Tournament[]; anyOpen: boolean; sport: string | null; today: string; mine?: MinePlaces }) {
  const all = { href: withSport("/tournaments", sport), label: t("play.tour.all") };
  const game = sport ? { label: t("cmp.empty.gamesSport", { sport: sportLabel(t, sport) }), href: playHref("games", sport) } : { label: t("games.title"), href: playHref("games") };
  return (
    <section aria-labelledby="play-tour-title" data-testid="play-tournaments">
      <SectionHead id="play-tour-title" title={t("play.tour.title")} all={list.length > 0 ? all : undefined} />
      {list.length === 0 ? (
        <div className="mt-3">
          {!anyOpen || !sport ? (
            <EmptyState title={t("play.empty.tourNone")} body={t("play.empty.tourNoneBody")} glyph="feature/tournaments" actions={[all, game]} />
          ) : (
            <EmptyState
              title={t("play.empty.tourSport", { sport: sportLabel(t, sport) })}
              body={t("cmp.empty.otherSports")}
              sport={sport}
              glyph="feature/tournaments"
              actions={[{ label: t("games.allSports"), href: playHref("tournaments", null) }, all, game]}
            />
          )}
        </div>
      ) : (
        <Cards testId="play-tournament-cards">
          {list.map((x) => (
            <Mine key={x.id} t={t} place={mine.get(`tournament-${x.id}`)}>
              <TournamentCard t={t} tournament={x} today={today} heading="h3" />
            </Mine>
          ))}
        </Cards>
      )}
    </section>
  );
}

/**
 * Leagues: box leagues and leagues of teams, each with its own cards and its own full list, at most three of each; a
 * kind with none is left out. Empty, it tells none at all from none of this sport.
 */
export function PlayLeagues({
  t,
  box,
  team,
  anyListed,
  sport,
  today,
  mine = new Map(),
}: {
  t: T;
  box: League[];
  team: TeamLeague[];
  anyListed: boolean;
  sport: string | null;
  today: string;
  mine?: MinePlaces;
}) {
  const games = sport ? { label: t("cmp.empty.gamesSport", { sport: sportLabel(t, sport) }), href: playHref("games", sport) } : { label: t("games.title"), href: playHref("games") };
  const venues = { label: t("cmp.empty.venues"), href: withSport("/search", sport) };
  return (
    <section aria-labelledby="play-leagues-title" data-testid="play-leagues">
      <h2 id="play-leagues-title" className="text-xl font-bold">
        {t("nav.leagues")}
      </h2>
      {box.length === 0 && team.length === 0 ? (
        <div className="mt-3">
          {!anyListed || !sport ? (
            <EmptyState title={t("play.empty.leaguesNone")} body={t("cmp.empty.byVenues")} glyph="feature/leagues" actions={[games, venues]} />
          ) : (
            <EmptyState
              title={t("play.empty.leaguesSport", { sport: sportLabel(t, sport) })}
              body={t("cmp.empty.otherSports")}
              sport={sport}
              glyph="feature/leagues"
              actions={[{ label: t("games.allSports"), href: playHref("leagues", null) }, games, venues]}
            />
          )}
        </div>
      ) : (
        <>
          {box.length > 0 && (
            <div className="mt-3" data-testid="play-box-leagues">
              <SubHead title={t("cmp.nav.leagues")} href={withSport("/leagues", sport)} label={t("play.leagues.allBox")} />
              <Cards testId="play-league-cards">
                {box.map((x) => (
                  <Mine key={x.id} t={t} place={mine.get(`league-${x.id}`)}>
                    <LeagueCard t={t} league={x} today={today} heading="h4" />
                  </Mine>
                ))}
              </Cards>
            </div>
          )}
          {team.length > 0 && (
            <div className="mt-5" data-testid="play-team-leagues">
              <SubHead title={t("tml.title")} href={withSport("/team-leagues", sport)} label={t("play.leagues.allTeam")} />
              <Cards testId="play-team-league-cards">
                {team.map((x) => (
                  <li key={x.id}>
                    <TeamLeagueCard t={t} league={x} today={today} heading="h4" />
                  </li>
                ))}
              </Cards>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function SubHead({ title, href, label }: { title: string; href: string; label: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="font-semibold text-slate-800">{title}</h3>
      <Link href={href} className="shrink-0 text-sm font-semibold text-brand-700 hover:underline">
        {label} →
      </Link>
    </div>
  );
}

/** Club ladders open to join (at most four), or the competition lists' own empty state. */
export function PlayLadders({ t, list, anyListed, sport, today, mine = new Map() }: { t: T; list: Ladder[]; anyListed: boolean; sport: string | null; today: string; mine?: MinePlaces }) {
  return (
    <section aria-labelledby="play-ladders-title" data-testid="play-ladders">
      <SectionHead id="play-ladders-title" title={t("play.ladders.title")} all={list.length > 0 ? { href: withSport("/ladders", sport), label: t("play.ladders.all") } : undefined} />
      {list.length === 0 ? (
        <div className="mt-3">
          <CompetitionEmpty t={t} kind="ladder" anyListed={anyListed} sport={sport ?? undefined} clearHref="/ladders" allSportsHref={playHref("ladders", null)} />
        </div>
      ) : (
        <Cards testId="play-ladder-cards">
          {list.map((x) => (
            <Mine key={x.id} t={t} place={mine.get(`ladder-${x.id}`)}>
              <LadderCard t={t} ladder={x} today={today} heading="h3" />
            </Mine>
          ))}
        </Cards>
      )}
    </section>
  );
}
