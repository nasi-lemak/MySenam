import type { T } from "@/lib/i18n";
import type { Tournament } from "@/lib/tournaments";
import "@/lib/phrases/competitions";

/** A tournament's format in words, said once for its card and its page (client-safe). */

/** Singles, doubles or teams. */
export function entryKindLabel(t: T, x: Pick<Tournament, "entryKind" | "teamSize">): string {
  return x.entryKind === "team" ? t("cmp.format.team") : x.teamSize === 2 ? t("tour.doubles") : t("tour.singles");
}

/** How it is played: a knockout (with a consolation draw), groups then knockout, a round robin, Swiss rounds, heats, double elimination. */
export function tournamentFormatLabel(t: T, x: Pick<Tournament, "format" | "rules">): string {
  return x.format === "groups"
    ? t("tour.groups")
    : x.format === "round_robin"
      ? t("tour.roundRobin")
      : x.format === "performance"
        ? t("tour.performance")
        : x.format === "swiss"
          ? t("tour.swiss")
          : x.format === "double_elimination"
            ? t("fm1.doubleElimination")
            : x.rules.bracket?.consolation
              ? t("fm1.knockoutConsolation")
              : t("tour.knockout");
}
