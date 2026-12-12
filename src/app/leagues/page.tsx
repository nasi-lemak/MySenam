import type { Metadata } from "next";
import { leagueFilter, listAddress, narrowedBy, readListQuery } from "@/lib/competition-filters";
import { serverT } from "@/lib/locale";
import { publicLeagueAreas, publicLeagues, publicLeagueSports } from "@/lib/leagues";
import { siteOrigin } from "@/lib/seo";
import { currentStorefront } from "@/lib/storefront";
import { CompeteNav } from "@/components/competitions/CompeteNav";
import { CompetitionEmpty } from "@/components/competitions/CompetitionEmpty";
import { LeagueCard } from "@/components/competitions/LeagueCard";
import { CompetitionFilters, SportChips } from "@/components/competitions/ListFilters";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("leag.title"), description: t("cmp.meta.listLeag"), alternates: { canonical: `${await siteOrigin()}/leagues` } };
}

/**
 * Box leagues taking players, at venues customers can reach (docs/features/tournaments.md#finding-competitions): the sport
 * as chips, the area and the season's dates in view, joining before a season starts, singles or doubles and level behind
 * *More filters*; each an address, each applied by `publicLeagues` in its query.
 */
export default async function LeaguesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await serverT();
  const chosen = readListQuery("leagues", await searchParams);
  const filter = leagueFilter(chosen);
  const venueIds = (await currentStorefront())?.venueIds;
  const [list, sports, areas] = await Promise.all([
    publicLeagues({ ...filter, venueIds }),
    publicLeagueSports({ venueIds }),
    publicLeagueAreas({ venueIds, sport: filter.sport }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("leag.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("leag.intro")}</p>
      </div>
      <CompeteNav t={t} current="leagues" sport={filter.sport} />
      {sports.length > 0 && (
        <div className="space-y-3">
          <SportChips t={t} sports={sports} current={filter.sport} href={(s) => listAddress("leagues", chosen, { sport: s ?? null })} />
          <CompetitionFilters t={t} list="leagues" chosen={chosen} areas={areas} />
        </div>
      )}
      {list.length === 0 ? (
        <CompetitionEmpty
          t={t}
          kind="league"
          anyListed={sports.length > 0}
          sport={filter.sport}
          filtered={narrowedBy(chosen) > 0}
          clearHref="/leagues"
          allSportsHref={listAddress("leagues", chosen, { sport: null })}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((x) => (
            <LeagueCard key={x.id} t={t} league={x} />
          ))}
        </div>
      )}
    </div>
  );
}
