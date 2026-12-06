import type { Metadata } from "next";
import type { ReactNode } from "react";
import { leagueStatus } from "@/lib/competition-status";
import { sportLabel } from "@/lib/i18n";
import { leagueById } from "@/lib/leagues";
import { serverT } from "@/lib/locale";
import { todayISO } from "@/lib/time";
import { competitionMetadata, idOf } from "@/components/competitions/detail-metadata";
import { statusDate, statusLabel } from "@/components/competitions/shared";

export const dynamic = "force-dynamic";

/**
 * A box league's title, description and canonical address for search engines and shared links (decision D3: no structured
 * data). The page itself stays the client component it was; the layout is where its metadata is written.
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = idOf((await params).id);
  const x = id ? await leagueById(id) : null;
  if (!x) return competitionMetadata(null);
  const t = await serverT();
  const status = leagueStatus(x);
  const when = statusDate(t, status, todayISO());
  const lines = [
    t("cmp.meta.leag", { sport: sportLabel(t, x.sport), venue: x.venueName, area: x.area }),
    `${statusLabel(t, "league", status)}${when ? `: ${when}` : ""}.`,
    x.description ?? "",
  ];
  return competitionMetadata({ venueId: x.venueId, path: `/leagues/${x.id}`, title: x.name, description: lines.join(" ") });
}

export default function LeagueLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
