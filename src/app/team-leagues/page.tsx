import Link from "next/link";
import type { Metadata } from "next";
import { listAddress, narrowedBy, readListQuery, teamLeagueFilter } from "@/lib/competition-filters";
import { serverT } from "@/lib/locale";
import { siteOrigin } from "@/lib/seo";
import { publicTeamLeagueAreas, publicTeamLeagues, publicTeamLeagueSports } from "@/lib/team-leagues";
import { currentStorefront } from "@/lib/storefront";
import { CompeteNav } from "@/components/competitions/CompeteNav";
import { CompetitionEmpty } from "@/components/competitions/CompetitionEmpty";
import { CompetitionFilters, SportChips } from "@/components/competitions/ListFilters";
import { TeamLeagueCard } from "@/components/competitions/TeamLeagueCard";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("tml.title"), description: t("cmp.meta.listTml"), alternates: { canonical: `${await siteOrigin()}/team-leagues` } };
}

/**
 * Leagues of teams taking teams or under way, at venues customers can reach (lib/team-leagues.ts;
 * docs/features/tournaments.md#finding-competitions): the sport as chips, the area in view, taking teams, fixtures once or
 * home and away, level and open to everyone behind *More filters*; each an address, each applied by `publicTeamLeagues`
 * in its query.
 */
export default async function TeamLeaguesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await serverT();
  const chosen = readListQuery("team-leagues", await searchParams);
  const filter = teamLeagueFilter(chosen);
  const venueIds = (await currentStorefront())?.venueIds;
  const [list, sports, areas] = await Promise.all([
    publicTeamLeagues({ ...filter, venueIds }),
    publicTeamLeagueSports({ venueIds }),
    publicTeamLeagueAreas({ venueIds, sport: filter.sport }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("tml.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("tml.intro")}</p>
        <p className="mt-2 text-sm">
          <Link href="/teams" className="text-brand-700 underline">
            {t("tm.ui.title")}
          </Link>
        </p>
      </div>
      <CompeteNav t={t} current="team-leagues" sport={filter.sport} />
      {sports.length > 0 && (
        <div className="space-y-3">
          <SportChips t={t} sports={sports} current={filter.sport} href={(s) => listAddress("team-leagues", chosen, { sport: s ?? null })} />
          <CompetitionFilters t={t} list="team-leagues" chosen={chosen} areas={areas} />
        </div>
      )}
      {list.length === 0 ? (
        <CompetitionEmpty
          t={t}
          kind="team_league"
          anyListed={sports.length > 0}
          sport={filter.sport}
          filtered={narrowedBy(chosen) > 0}
          clearHref="/team-leagues"
          allSportsHref={listAddress("team-leagues", chosen, { sport: null })}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((x) => (
            <TeamLeagueCard key={x.id} t={t} league={x} />
          ))}
        </div>
      )}
    </div>
  );
}
