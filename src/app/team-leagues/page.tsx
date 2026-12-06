import { isKnownActivity } from "@/lib/activity-registry";
import Link from "next/link";
import type { Metadata } from "next";
import { serverT } from "@/lib/locale";
import { siteOrigin } from "@/lib/seo";
import { publicTeamLeagues, publicTeamLeagueSports } from "@/lib/team-leagues";
import { currentStorefront } from "@/lib/storefront";
import { todayISO } from "@/lib/time";
import { CompeteNav } from "@/components/competitions/CompeteNav";
import { CompetitionEmpty } from "@/components/competitions/CompetitionEmpty";
import { listHref, SportChips } from "@/components/competitions/ListFilters";
import { TeamLeagueCard } from "@/components/competitions/TeamLeagueCard";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("tml.title"), description: t("cmp.meta.listTml"), alternates: { canonical: `${await siteOrigin()}/team-leagues` } };
}

/**
 * Leagues of teams taking teams or under way, at venues customers can reach (lib/team-leagues.ts): `?sport=`
 * (docs/features/tournaments.md#finding-competitions).
 */
export default async function TeamLeaguesPage({ searchParams }: { searchParams: Promise<{ sport?: string }> }) {
  const t = await serverT();
  const { sport: raw } = await searchParams;
  const sport = isKnownActivity(raw) ? raw : undefined;
  const venueIds = (await currentStorefront())?.venueIds;
  const [list, sports] = await Promise.all([publicTeamLeagues({ sport, venueIds }), publicTeamLeagueSports({ venueIds })]);
  const today = todayISO();
  const href = (s?: string) => listHref("/team-leagues", { sport: s });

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
      <CompeteNav t={t} current="team-leagues" sport={sport} />
      {sports.length > 0 && <SportChips t={t} sports={sports} current={sport} href={href} />}
      {list.length === 0 ? (
        <CompetitionEmpty t={t} kind="team_league" anyListed={sports.length > 0} sport={sport} clearHref="/team-leagues" allSportsHref="/team-leagues" />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((x) => (
            <TeamLeagueCard key={x.id} t={t} league={x} today={today} />
          ))}
        </div>
      )}
    </div>
  );
}
