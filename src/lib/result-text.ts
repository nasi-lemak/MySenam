import type { T } from "./i18n";
import { flipScore } from "./brackets";
import type { CompetitionRules } from "./tournament-rules";
import "./phrases/competitions";

/**
 * A score as a sentence that names the winner says it: the winner's points first. Every score is kept with the
 * first-named side's (`first`, the match's side a) first, so one the other side won is turned round ("Siti won
 * 21-12, 21-16", never "Siti won 12-21, 16-21", B325). A draw, or a score with no winner, stays as kept.
 */
export function winnerFirst(score: string | null, winner: number | null, first: number | null): string {
  if (!score) return "";
  return winner !== null && first !== null && winner !== first ? flipScore(score) : score;
}

/** A result as a sentence: "Aina won 21-15, 21-18" (the winner's points first), a walkover, a draw. `first` is the match's first-named side. */
export function resultSentence(t: T, r: { winner: number | null; score: string | null; walkover: boolean }, names: Map<number, string>, first: number | null): string {
  if (r.walkover) return t("result.walkoverTo", { name: names.get(r.winner ?? 0) ?? "" });
  if (r.winner === null) return t("result.drawn", { score: r.score ?? "" });
  return t("result.wonBy", { name: names.get(r.winner) ?? "", score: winnerFirst(r.score, r.winner, first) });
}

/**
 * How a score is written in each head-to-head sport template (lib/competition-templates.ts), by its key: data, as the
 * templates are, and a won score for the first-named side under that template's own rules (tests/score-examples.test.ts
 * checks each with `scoreRefusal`). Kept apart from the templates so a page can read it without the database.
 */
export const SCORE_EXAMPLES: Readonly<Record<string, { kind: "sets" | "tally"; example: string }>> = {
  racket_best_of_3: { kind: "sets", example: "21-15, 18-21, 21-10" },
  racket_best_of_5: { kind: "sets", example: "11-7, 9-11, 11-5, 11-8" },
  tennis_sets: { kind: "sets", example: "6-4, 3-6, 7-5" },
  volleyball_sets: { kind: "sets", example: "25-20, 23-25, 15-12" },
  volleyball_points: { kind: "sets", example: "25-20, 23-25, 25-18, 25-22" },
  goals_league: { kind: "tally", example: "3-2" },
  basketball_points: { kind: "tally", example: "78-71" },
  chess_results: { kind: "tally", example: "1-0" },
};

/**
 * How this competition's scores are written, for a result form's hint: the example of the template it was set up from,
 * while its scoring is still of that kind (sets or a tally); otherwise the general one for its kind.
 */
export function scoreExample(x: { rules: Pick<CompetitionRules, "scoring">; template?: string | null }): string {
  const own = x.template ? SCORE_EXAMPLES[x.template] : undefined;
  if (own && own.kind === x.rules.scoring.kind) return own.example;
  return x.rules.scoring.kind === "tally" ? "3-2" : "21-15, 18-21, 21-10";
}
