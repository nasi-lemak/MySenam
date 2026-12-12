import type { Metadata } from "next";
import type { ReactNode } from "react";
import { sportLabel } from "@/lib/i18n";
import { serverT } from "@/lib/locale";
import { venueToday } from "@/lib/competition-status";
import { tournamentById } from "@/lib/tournaments";
import { competitionMetadata, idOf } from "@/components/competitions/detail-metadata";
import { dateRange } from "@/components/competitions/shared";

export const dynamic = "force-dynamic";

/** The live board's own title and canonical address, so it is not taken for the tournament's page (decision D3: no structured data). */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = idOf((await params).id);
  const x = id ? await tournamentById(id) : null;
  if (!x || x.status === "cancelled") return competitionMetadata(null);
  const t = await serverT();
  const description = t("cmp.meta.tour", { sport: sportLabel(t, x.sport), venue: x.venueName, area: x.area, dates: dateRange(t, x.startsOn, x.endsOn, venueToday(x)) });
  return competitionMetadata({ venueId: x.venueId, path: `/tournaments/${x.id}/live`, title: t("cmp.meta.live", { name: x.name }), description });
}

export default function LiveLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
