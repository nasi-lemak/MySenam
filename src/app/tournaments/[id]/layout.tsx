import type { Metadata } from "next";
import type { ReactNode } from "react";
import { tournamentStatus, venueToday } from "@/lib/competition-status";
import { sportLabel } from "@/lib/i18n";
import { serverT } from "@/lib/locale";
import { tournamentById } from "@/lib/tournaments";
import { competitionMetadata, idOf } from "@/components/competitions/detail-metadata";
import { dateRange, statusDate, statusLabel } from "@/components/competitions/shared";

export const dynamic = "force-dynamic";

/**
 * A tournament's title, description and canonical address for search engines and shared links (decision D3: no structured
 * data). The page itself stays the client component it was; the layout is where its metadata is written. A tournament
 * called off is not found, as its page and `GET /api/tournaments/:id` say.
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = idOf((await params).id);
  const x = id ? await tournamentById(id) : null;
  if (!x || x.status === "cancelled") return competitionMetadata(null);
  const t = await serverT();
  // The venue's day, as the cards, the page and its share message count it (B116, B117).
  const today = venueToday(x);
  const status = tournamentStatus(x, today);
  const when = statusDate(t, status, today);
  const lines = [
    t("cmp.meta.tour", { sport: sportLabel(t, x.sport), venue: x.venueName, area: x.area, dates: dateRange(t, x.startsOn, x.endsOn, today) }),
    `${statusLabel(t, "tournament", status)}${when ? `: ${when}` : ""}.`,
    x.description ?? "",
  ];
  return competitionMetadata({ venueId: x.venueId, path: `/tournaments/${x.id}`, title: x.name, description: lines.join(" ") });
}

export default function TournamentLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
