import { isPastSlot } from "./time";
import type { PlayIntent } from "./play-intent";

/** Initial automatic formation supports solo requests for singles-friendly sports only. */
export const MATCH_SPORTS = ["badminton", "tennis", "squash", "table_tennis", "pickleball"] as const;
export function matchableIntent(intent: Pick<PlayIntent, "sport" | "people" | "maxShare">): boolean {
  return intent.people === 1 && intent.maxShare !== null && (MATCH_SPORTS as readonly string[]).includes(intent.sport);
}

export function commonPlay(a: PlayIntent, b: PlayIntent): PlayIntent | null {
  if (!matchableIntent(a) || !matchableIntent(b) || a.sport !== b.sport || a.area !== b.area ||
      a.date !== b.date || a.minutes !== b.minutes) return null;
  const fromHour = Math.max(a.fromHour, b.fromHour);
  const toHour = Math.min(a.toHour, b.toHour);
  if (fromHour > toHour || isPastSlot(a.date, toHour)) return null;
  return { sport: a.sport, area: a.area, date: a.date, fromHour, toHour, minutes: a.minutes, people: 2,
    maxShare: Math.min(a.maxShare!, b.maxShare!) };
}
