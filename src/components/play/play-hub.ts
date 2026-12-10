/**
 * The Play hub's addresses and choices (docs/features/matchmaking.md#play-the-hub): which activity is shown
 * (`?mode=games|tournaments|leagues|ladders`, games when not given) and which sport (`?sport=`, `all` for all sports,
 * else the default worked out on the server). Each view is a plain address, so it works without script, can be shared,
 * and Back and Forward step through views as the browser does. Pure and browser-safe.
 */
import type { OpenGame } from "@/lib/games";
import { addDays } from "@/lib/time";

export const PLAY_MODES = ["games", "tournaments", "leagues", "ladders"] as const;
export type PlayMode = (typeof PLAY_MODES)[number];

/** The activity an address asks for; games, the lowest step in, when it asks for none or for something else. */
export function readPlayMode(raw: unknown): PlayMode {
  return typeof raw === "string" && (PLAY_MODES as readonly string[]).includes(raw) ? (raw as PlayMode) : "games";
}

/**
 * The address of one view of the hub. `sport`: a sport's id; null for all sports chosen (`sport=all`); undefined to
 * leave the sport out of the address, so the default applies.
 */
export function playHref(mode: PlayMode, sport?: string | null): string {
  const q = new URLSearchParams({ mode });
  if (sport !== undefined) q.set("sport", sport ?? "all");
  return `/play?${q}`;
}

/** The sports a mode has something for, in the order sports are offered here (the catalogue's), any others after. */
export function orderSports(have: Iterable<string>, offered: readonly string[]): string[] {
  const set = new Set(have);
  return [...offered.filter((s) => set.has(s)), ...[...set].filter((s) => !offered.includes(s)).sort()];
}

/** How many games the hub shows: a taste, with the full list one link away. */
export const PLAY_GAMES_SHOWN = 6;

/**
 * All sports: how many of each sport's soonest games the hub reads, so one busy sport does not hide the rest (B121):
 * at least two of each, all six of the one sport where only one has games.
 */
export const perSportShare = (sports: number) => Math.max(2, Math.ceil(PLAY_GAMES_SHOWN / Math.max(sports, 1)));

export interface GamesPreview {
  /** Starting later today. */
  today: OpenGame[];
  /** The next six days after today (shown as *In the next 7 days*). */
  week: OpenGame[];
  /** Only where nothing is on this week: the soonest after it, within the list's two weeks. */
  later: OpenGame[];
}

/**
 * The games the hub shows for a sport (or all), soonest first as the list reads them: today's, then the rest of the
 * week's, at most `PLAY_GAMES_SHOWN` in all; and only when the week has none, the soonest after it.
 */
export function gamesPreview(games: readonly OpenGame[], sport: string | null, today: string): GamesPreview {
  const mine = games.filter((g) => !sport || g.sport === sport);
  const weekEnd = addDays(today, 6);
  const soon = mine.filter((g) => g.date <= weekEnd).slice(0, PLAY_GAMES_SHOWN);
  if (soon.length === 0) return { today: [], week: [], later: mine.slice(0, PLAY_GAMES_SHOWN) };
  return { today: soon.filter((g) => g.date <= today), week: soon.filter((g) => g.date > today), later: [] };
}
