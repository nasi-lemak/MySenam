import { EmptyState, type EmptyAction } from "@/components/EmptyState";
import { sportLabel, type Phrase, type T } from "@/lib/i18n";
import type { CompetitionKind } from "./shared";

const NONE: Record<CompetitionKind, Phrase> = {
  tournament: "cmp.empty.tour",
  league: "cmp.empty.leag",
  team_league: "cmp.empty.tml",
  ladder: "cmp.empty.ld",
};

const NONE_FOR_SPORT: Record<CompetitionKind, Phrase> = {
  tournament: "cmp.empty.tourSport",
  league: "cmp.empty.leagSport",
  team_league: "cmp.empty.tmlSport",
  ladder: "cmp.empty.ldSport",
};

const NONE_FILTERED: Record<CompetitionKind, Phrase> = {
  tournament: "cmp.empty.filtered",
  league: "cmp.empty.filteredLeag",
  team_league: "cmp.empty.filteredTml",
  ladder: "cmp.empty.filteredLd",
};

/**
 * An empty competition list that says which empty it is (brief §27): nothing listed at all; nothing for the sport chosen
 * (other sports have some, or none do); or nothing for the other filters. Each with ways on that work here and now: all
 * sports or no filters, a game of the sport, a venue to book. Competitions are the venues' to run, so it never offers to
 * create one; and it never shows a count of nothing.
 */
export function CompetitionEmpty({
  t,
  kind,
  anyListed,
  sport,
  filtered = false,
  clearHref,
  allSportsHref,
}: {
  t: T;
  kind: CompetitionKind;
  /** Whether the list has anything at all, for any sport, before any filter. */
  anyListed: boolean;
  /** The sport chosen, if one is. */
  sport?: string;
  /** Whether a filter other than the sport is in force. */
  filtered?: boolean;
  /** The list with no filters. */
  clearHref: string;
  /** The list with the other filters kept and any sport. */
  allSportsHref: string;
}) {
  const glyph = kind === "tournament" ? "feature/tournaments" : "feature/leagues";
  const games: EmptyAction = sport ? { label: t("cmp.empty.gamesSport", { sport: sportLabel(t, sport) }), href: `/games?sport=${encodeURIComponent(sport)}` } : { label: t("games.title"), href: "/games" };
  const venues: EmptyAction = { label: t("cmp.empty.venues"), href: sport ? `/search?sport=${encodeURIComponent(sport)}` : "/search" };
  if (!anyListed)
    return <EmptyState title={t(NONE[kind])} body={t("cmp.empty.byVenues")} glyph={glyph} actions={[{ label: t("games.title"), href: "/games" }, { label: t("cmp.empty.venues"), href: "/search" }]} />;
  if (filtered)
    return <EmptyState title={t(NONE_FILTERED[kind])} sport={sport} glyph={glyph} actions={[{ label: t("cmp.empty.clear"), href: clearHref }, games]} />;
  if (sport)
    return (
      <EmptyState
        title={t(NONE_FOR_SPORT[kind], { sport: sportLabel(t, sport) })}
        body={t("cmp.empty.otherSports")}
        sport={sport}
        glyph={glyph}
        actions={[{ label: t("games.allSports"), href: allSportsHref }, games, venues]}
      />
    );
  return <EmptyState title={t(NONE[kind])} body={t("cmp.empty.byVenues")} glyph={glyph} actions={[games, venues]} />;
}
