import { activity } from "./activity-registry";
import type { ActivityCategory } from "./activity-catalogue";
import type { Sport } from "./types";

/**
 * A game's title, format and what to bring (docs/features/matchmaking.md#a-games-title-format-and-what-to-bring):
 * each optional, each the host's own word, none a rule anybody is held to. Which formats and which things to bring
 * an activity offers is data: an activity in the catalogue may name its own (`gameFormats`, `gameKit` in
 * lib/activity-catalogue.ts), and every other activity, an operator's own included, takes its category's below. No
 * code asks which sport it is (AGENTS.md: configured by data), so a racket's words are never offered for a pitch.
 *
 * Browser-safe: no database. The server checks what a host gives against these lists (lib/games.ts `readGameDetails`).
 */

/** Every format a game can say it is; the words are i18n phrases `games.format.<key>`. */
export const GAME_FORMATS = [
  "singles",
  "doubles",
  "mixed_doubles",
  "rotation",
  "match",
  "small_sided",
  "half_court",
  "full_court",
  "drills",
  "social",
  "training",
] as const;
export type GameFormat = (typeof GAME_FORMATS)[number];

/** Everything a game can say about kit; the words are i18n phrases `games.kit.<key>`. */
export const GAME_KIT = [
  "own_racket",
  "own_bat",
  "rackets_to_borrow",
  "shuttles_provided",
  "balls_provided",
  "indoor_shoes",
  "boots",
  "bibs_provided",
  "swim_cap",
  "own_kit",
  "kit_provided",
  "hire_at_venue",
] as const;
export type GameKit = (typeof GAME_KIT)[number];

/** The most characters a title keeps (as a weekly game's own title, lib/game-series.ts). */
export const GAME_TITLE_MAX = 80;

/** What each category of activity offers, unless the activity names its own. */
const BY_CATEGORY: Record<ActivityCategory, { formats: GameFormat[]; kit: GameKit[] }> = {
  racket: { formats: ["singles", "doubles", "mixed_doubles", "rotation"], kit: ["own_racket", "rackets_to_borrow", "balls_provided", "indoor_shoes", "hire_at_venue"] },
  team: { formats: ["match", "small_sided", "rotation", "drills"], kit: ["balls_provided", "bibs_provided", "indoor_shoes", "hire_at_venue"] },
  aquatic: { formats: ["social", "training"], kit: ["swim_cap", "own_kit", "hire_at_venue"] },
  water: { formats: ["social", "training"], kit: ["kit_provided", "own_kit", "hire_at_venue"] },
  fitness: { formats: ["social", "training"], kit: ["own_kit", "kit_provided", "hire_at_venue"] },
  studio: { formats: ["social", "training"], kit: ["own_kit", "kit_provided", "hire_at_venue"] },
  specialist: { formats: ["social", "training", "match"], kit: ["own_kit", "kit_provided", "hire_at_venue"] },
};

/**
 * How many play one game of a format that fixes it, the host included: two for singles, four for doubles, three a side
 * on a half court, five a side on a full one. A format that fixes no number (a rotation, a match, drills) is left out.
 * A fact of the format, never a branch on the sport (AGENTS.md: configured by data): choosing a format on the hosting
 * form sets *Players wanted* from it, one fewer for the host, and the host may still change it.
 */
export const FORMAT_PLAYERS: Partial<Record<GameFormat, number>> = { singles: 2, doubles: 4, mixed_doubles: 4, half_court: 6, full_court: 10 };

/** The players a game of this format looks for besides the host, at most `most`; null where the format fixes none. */
export function playersWantedFor(format: GameFormat | "" | null, most?: number): number | null {
  const n = format ? FORMAT_PLAYERS[format] : undefined;
  if (n === undefined) return null;
  return Math.max(1, Math.min(n - 1, most ?? n - 1));
}

const known = <T extends string>(all: readonly T[], keys: readonly string[] | undefined): T[] | undefined =>
  keys ? keys.filter((k): k is T => (all as readonly string[]).includes(k)) : undefined;

/** The formats a game of this activity may say it is, in the order offered. */
export function gameFormatsFor(sport: Sport): GameFormat[] {
  const a = activity(sport);
  return known(GAME_FORMATS, a.gameFormats) ?? BY_CATEGORY[a.category]?.formats ?? BY_CATEGORY.specialist.formats;
}

/** What a game of this activity may say about kit, in the order offered. */
export function gameKitFor(sport: Sport): GameKit[] {
  const a = activity(sport);
  return known(GAME_KIT, a.gameKit) ?? BY_CATEGORY[a.category]?.kit ?? BY_CATEGORY.specialist.kit;
}

export const isGameFormat = (x: unknown): x is GameFormat => typeof x === "string" && (GAME_FORMATS as readonly string[]).includes(x);
export const isGameKit = (x: unknown): x is GameKit => typeof x === "string" && (GAME_KIT as readonly string[]).includes(x);

/** A title as it is kept: one line, control characters out, spaces squeezed, trimmed; empty is none. */
export function cleanTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const one = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return one || null;
}

export type GameDetails = { title: string | null; format: GameFormat | null; equipment: GameKit[] };

/**
 * How long a friend's place is kept for them when somebody joins a game with them (lib/games.ts `joinWithFriend`): a
 * day, or until the game starts. Here, browser-safe, so the page says the number the server keeps to.
 */
export const PAIR_HOLD_HOURS = 24;

/**
 * The longest a link to a game lasts (lib/games.ts `createGameLink`): fourteen days, never past the game's start. Here,
 * browser-safe, so the host's page offers no longer.
 */
export const LINK_MAX_HOURS = 24 * 14;
