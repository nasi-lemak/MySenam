import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ladderStatus } from "@/lib/competition-status";
import { sportLabel } from "@/lib/i18n";
import { ladderById } from "@/lib/ladders";
import { serverT } from "@/lib/locale";
import { competitionMetadata, idOf } from "@/components/competitions/detail-metadata";
import { statusLabel } from "@/components/competitions/shared";

export const dynamic = "force-dynamic";

/**
 * A ladder's title, description and canonical address for search engines and shared links (decision D3: no structured data;
 * no rank, challenge or player is named). The page itself stays the client component it was; the layout writes its metadata.
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = idOf((await params).id);
  const x = id ? await ladderById(id) : null;
  if (!x) return competitionMetadata(null);
  const t = await serverT();
  const lines = [
    t("cmp.meta.ld", { sport: sportLabel(t, x.sport), venue: x.venueName, area: x.area }),
    `${statusLabel(t, "ladder", ladderStatus(x))}.`,
    t("ldp.cardRule", { reach: x.settings.reach }) + ".",
    x.description ?? "",
  ];
  return competitionMetadata({ venueId: x.venueId, path: `/ladders/${x.id}`, title: x.name, description: lines.join(" ") });
}

export default function LadderLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
