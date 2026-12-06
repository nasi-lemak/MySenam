import { isKnownActivity } from "@/lib/activity-registry";
import type { Metadata } from "next";
import { serverT } from "@/lib/locale";
import { publicLadders, publicLadderSports } from "@/lib/ladders";
import { siteOrigin } from "@/lib/seo";
import { currentStorefront } from "@/lib/storefront";
import { todayISO } from "@/lib/time";
import { type Sport } from "@/lib/types";
import { CompeteNav } from "@/components/competitions/CompeteNav";
import { CompetitionEmpty } from "@/components/competitions/CompetitionEmpty";
import { LadderCard } from "@/components/competitions/LadderCard";
import { listHref, SportChips } from "@/components/competitions/ListFilters";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("ldp.title"), description: t("cmp.meta.listLd"), alternates: { canonical: `${await siteOrigin()}/ladders` } };
}

/** Ladders taking players, at venues customers can reach: `?sport=` (docs/features/tournaments.md#finding-competitions). */
export default async function LaddersPage({ searchParams }: { searchParams: Promise<{ sport?: string }> }) {
  const t = await serverT();
  const { sport: raw } = await searchParams;
  const sport = isKnownActivity(raw) ? (raw as Sport) : undefined;
  const venueIds = (await currentStorefront())?.venueIds;
  const [list, sports] = await Promise.all([publicLadders({ sport, venueIds }), publicLadderSports({ venueIds })]);
  const today = todayISO();
  const href = (s?: string) => listHref("/ladders", { sport: s });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("ldp.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("ldp.intro")}</p>
      </div>
      <CompeteNav t={t} current="ladders" sport={sport} />
      {sports.length > 0 && <SportChips t={t} sports={sports} current={sport} href={href} />}
      {list.length === 0 ? (
        <CompetitionEmpty t={t} kind="ladder" anyListed={sports.length > 0} sport={sport} clearHref="/ladders" allSportsHref="/ladders" />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((x) => (
            <LadderCard key={x.id} t={t} ladder={x} today={today} />
          ))}
        </div>
      )}
    </div>
  );
}
