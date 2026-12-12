import type { Metadata } from "next";
import { ladderFilter, listAddress, narrowedBy, readListQuery } from "@/lib/competition-filters";
import { serverT } from "@/lib/locale";
import { publicLadderPlaces, publicLadders, publicLadderSports } from "@/lib/ladders";
import { siteOrigin } from "@/lib/seo";
import { currentStorefront } from "@/lib/storefront";
import { CompeteNav } from "@/components/competitions/CompeteNav";
import { CompetitionEmpty } from "@/components/competitions/CompetitionEmpty";
import { LadderCard } from "@/components/competitions/LadderCard";
import { CompetitionFilters, SportChips } from "@/components/competitions/ListFilters";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("ldp.title"), description: t("cmp.meta.listLd"), alternates: { canonical: `${await siteOrigin()}/ladders` } };
}

/**
 * Ladders taking players, at venues customers can reach (docs/features/tournaments.md#finding-competitions): the sport as
 * chips, the area and the venue running it in view, adults or juniors and who may play behind *More filters*; each an
 * address, each applied by `publicLadders` in its query.
 */
export default async function LaddersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await serverT();
  const chosen = readListQuery("ladders", await searchParams);
  const filter = ladderFilter(chosen);
  const venueIds = (await currentStorefront())?.venueIds;
  const [list, sports, places] = await Promise.all([
    publicLadders({ ...filter, venueIds }),
    publicLadderSports({ venueIds }),
    publicLadderPlaces({ venueIds, sport: filter.sport }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("ldp.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("ldp.intro")}</p>
      </div>
      <CompeteNav t={t} current="ladders" sport={filter.sport} />
      {sports.length > 0 && (
        <div className="space-y-3">
          <SportChips t={t} sports={sports} current={filter.sport} href={(s) => listAddress("ladders", chosen, { sport: s ?? null })} />
          <CompetitionFilters t={t} list="ladders" chosen={chosen} areas={places.areas} venues={places.venues} />
        </div>
      )}
      {list.length === 0 ? (
        <CompetitionEmpty
          t={t}
          kind="ladder"
          anyListed={sports.length > 0}
          sport={filter.sport}
          filtered={narrowedBy(chosen) > 0}
          clearHref="/ladders"
          allSportsHref={listAddress("ladders", chosen, { sport: null })}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((x) => (
            <LadderCard key={x.id} t={t} ladder={x} />
          ))}
        </div>
      )}
    </div>
  );
}
