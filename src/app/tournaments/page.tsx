import { isKnownActivity } from "@/lib/activity-registry";
import type { Metadata } from "next";
import { serverT } from "@/lib/locale";
import { siteOrigin } from "@/lib/seo";
import { currentStorefront } from "@/lib/storefront";
import { todayISO } from "@/lib/time";
import { publicTournaments, publicTournamentSports } from "@/lib/tournaments";
import type { EntryKind } from "@/lib/competition-templates";
import { type Sport } from "@/lib/types";
import { CompeteNav } from "@/components/competitions/CompeteNav";
import { CompetitionEmpty } from "@/components/competitions/CompetitionEmpty";
import { ChipRow, listHref, SportChips } from "@/components/competitions/ListFilters";
import { TournamentCard } from "@/components/competitions/TournamentCard";

export const dynamic = "force-dynamic";

/** `?format=`: singles, doubles or teams, as the address says it, and the entry kind it means. */
const FORMATS: { param: string; kind: EntryKind }[] = [
  { param: "singles", kind: "player" },
  { param: "doubles", kind: "pair" },
  { param: "teams", kind: "team" },
];

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("tour.title"), description: t("cmp.meta.listTour"), alternates: { canonical: `${await siteOrigin()}/tournaments` } };
}

/**
 * Tournaments coming up, or just played, at venues customers can reach (docs/features/tournaments.md#finding-competitions):
 * `?sport=`, `?format=singles|doubles|teams` and `?entries=open`, each a link, so back, forward and shared links work.
 */
export default async function TournamentsPage({ searchParams }: { searchParams: Promise<{ sport?: string; format?: string; entries?: string }> }) {
  const t = await serverT();
  const q = await searchParams;
  const sport = isKnownActivity(q.sport) ? (q.sport as Sport) : undefined;
  const format = FORMATS.find((f) => f.param === q.format);
  const open = q.entries === "open";
  const venueIds = (await currentStorefront())?.venueIds;
  const [list, sports] = await Promise.all([
    publicTournaments({ sport, venueIds, entryKind: format?.kind, open }),
    publicTournamentSports({ venueIds }),
  ]);
  const today = todayISO();
  // `null` takes a filter off; leaving one out keeps it as it is.
  const href = (over: { sport?: string | null; format?: string | null; entries?: string | null }) =>
    listHref("/tournaments", {
      sport: over.sport === undefined ? sport : (over.sport ?? undefined),
      format: over.format === undefined ? format?.param : (over.format ?? undefined),
      entries: over.entries === undefined ? (open ? "open" : undefined) : (over.entries ?? undefined),
    });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("tour.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("tour.intro")}</p>
      </div>
      <CompeteNav t={t} current="tournaments" sport={sport} />
      {sports.length > 0 && (
        <div className="space-y-3">
          <SportChips t={t} sports={sports} current={sport} href={(s) => href({ sport: s ?? null })} />
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <ChipRow
              label={t("cmp.filter.format")}
              testId="format-chips"
              chips={[
                { key: "", label: t("cmp.filter.anyFormat"), href: href({ format: null }), on: !format },
                ...FORMATS.map((f) => ({
                  key: f.param,
                  label: f.kind === "team" ? t("cmp.format.team") : f.kind === "pair" ? t("tour.doubles") : t("tour.singles"),
                  href: href({ format: f.param }),
                  on: format?.param === f.param,
                })),
              ]}
            />
            <ChipRow
              label={t("cmp.filter.entries")}
              testId="entries-chips"
              chips={[
                { key: "", label: t("cmp.filter.anyEntries"), href: href({ entries: null }), on: !open },
                { key: "open", label: t("tour.status.open"), href: href({ entries: "open" }), on: open },
              ]}
            />
          </div>
        </div>
      )}
      {list.length === 0 ? (
        <CompetitionEmpty
          t={t}
          kind="tournament"
          anyListed={sports.length > 0}
          sport={sport}
          filtered={Boolean(format) || open}
          clearHref="/tournaments"
          allSportsHref={href({ sport: null })}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((x) => (
            <TournamentCard key={x.id} t={t} tournament={x} today={today} />
          ))}
        </div>
      )}
    </div>
  );
}
