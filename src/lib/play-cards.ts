import type { T } from "./i18n";

/**
 * What each card on the Play page (`/play`) says under its title: how many there are, or, with none, a word that does not read
 * as a count of nothing (docs/features/matchmaking.md#hosting-and-joining).
 */
export function playCount(t: T, kind: "games" | "tournaments" | "leagues", n: number): string {
  if (kind === "games") return n > 0 ? t("play.games", { n }) : t("play.gamesNone");
  if (kind === "tournaments") return n > 0 ? t("play.tournaments", { n }) : t("play.tournamentsNone");
  return n > 0 ? t("play.leagues", { n }) : t("play.leaguesNone");
}
