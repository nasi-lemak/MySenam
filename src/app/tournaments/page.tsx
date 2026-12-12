import type { Metadata } from "next";
import { listAddress, narrowedBy, readListQuery, tournamentFilter } from "@/lib/competition-filters";
import { serverT } from "@/lib/locale";
import { siteOrigin } from "@/lib/seo";
import { currentStorefront } from "@/lib/storefront";
import { publicTournamentAreas, publicTournaments, publicTournamentSports } from "@/lib/tournaments";
import { CompeteNav } from "@/components/competitions/CompeteNav";
import { CompetitionEmpty } from "@/components/competitions/CompetitionEmpty";
import { CompetitionFilters, SportChips } from "@/components/competitions/ListFilters";
import { TournamentCard } from "@/components/competitions/TournamentCard";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("tour.title"), description: t("cmp.meta.listTour"), alternates: { canonical: `${await siteOrigin()}/tournaments` } };
}

/**
 * Tournaments coming up, or just played, at venues customers can reach (docs/features/tournaments.md#finding-competitions):
 * the sport as chips; the area and the dates in view; entries open or closing soon, places left, singles, doubles or teams,
 * category, level and entry fee behind *More filters*. Each an address (lib/competition-filters.ts), so back, forward and
 * shared links work, and each applied by `publicTournaments` in its query.
 */
export default async function TournamentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await serverT();
  const chosen = readListQuery("tournaments", await searchParams);
  const filter = tournamentFilter(chosen);
  const venueIds = (await currentStorefront())?.venueIds;
  const [list, sports, areas] = await Promise.all([
    publicTournaments({ ...filter, venueIds }),
    publicTournamentSports({ venueIds }),
    publicTournamentAreas({ venueIds, sport: filter.sport }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("tour.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("tour.intro")}</p>
      </div>
      <CompeteNav t={t} current="tournaments" sport={filter.sport} />
      {sports.length > 0 && (
        <div className="space-y-3">
          <SportChips t={t} sports={sports} current={filter.sport} href={(s) => listAddress("tournaments", chosen, { sport: s ?? null })} />
          <CompetitionFilters t={t} list="tournaments" chosen={chosen} areas={areas} />
        </div>
      )}
      {list.length === 0 ? (
        <CompetitionEmpty
          t={t}
          kind="tournament"
          anyListed={sports.length > 0}
          sport={filter.sport}
          filtered={narrowedBy(chosen) > 0}
          clearHref="/tournaments"
          allSportsHref={listAddress("tournaments", chosen, { sport: null })}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((x) => (
            <TournamentCard key={x.id} t={t} tournament={x} />
          ))}
        </div>
      )}
    </div>
  );
}
