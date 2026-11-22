import { activity } from "./activity-registry";
import type { Level } from "./games";
import type { Phrase } from "./i18n";
import type { Sport } from "./types";

/**
 * What each playing level means, in one line, worded for the kind of sport
 * (docs/features/matchmaking.md#what-each-level-means): racket sports by
 * rallies and shots, team sports by passing and playing in a side, anything
 * else in general words. Only words: the stored levels and every rule that
 * compares them (lib/matchmaking.ts) are unchanged. There is no separate
 * "first time" level; beginner says it includes first-timers.
 *
 * Browser-safe: no database.
 */

export type LevelFamily = "racket" | "team" | "general";

/** Whose words fit this sport: the catalogue's category (racket or team), or general for anything else and for no sport. */
export function levelFamily(sport: Sport | null | undefined): LevelFamily {
  if (!sport) return "general";
  const category = activity(sport).category;
  return category === "racket" ? "racket" : category === "team" ? "team" : "general";
}

/** The phrase that describes a level for this sport. */
export function levelHintPhrase(level: Level, sport?: Sport | null): Phrase {
  return `games.levelHint.${levelFamily(sport)}.${level}`;
}
