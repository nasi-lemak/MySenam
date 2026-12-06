import type { Metadata } from "next";
import type { ReactNode } from "react";
import { teamLeagueStatus } from "@/lib/competition-status";
import { sportLabel } from "@/lib/i18n";
import { serverT } from "@/lib/locale";
import { teamLeagueById } from "@/lib/team-leagues";
import { todayISO } from "@/lib/time";
import { competitionMetadata, idOf } from "@/components/competitions/detail-metadata";
import { dateRange, statusDate, statusLabel } from "@/components/competitions/shared";

export const dynamic = "force-dynamic";

/**
 * A league of teams' title, description and canonical address for search engines and shared links (decision D3: no
 * structured data; no player is named). The page itself stays the client component it was; the layout writes its metadata.
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = idOf((await params).id);
  const x = id ? await teamLeagueById(id) : null;
  if (!x) return competitionMetadata(null);
  const t = await serverT();
  const today = todayISO();
  const status = teamLeagueStatus(x, today);
  const when = statusDate(t, status, today);
  const lines = [
    t("cmp.meta.tml", { sport: sportLabel(t, x.sport), venue: x.venueName, area: x.area, dates: dateRange(t, x.startsOn, x.endsOn, today) }),
    `${statusLabel(t, "team_league", status)}${when ? `: ${when}` : ""}.`,
    x.description ?? "",
  ];
  return competitionMetadata({ venueId: x.venueId, path: `/team-leagues/${x.id}`, title: x.name, description: lines.join(" ") });
}

export default function TeamLeagueLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
