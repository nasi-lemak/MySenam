import { findGames, maySuggestOpenGame } from "./games";
import { fitsAgenda, fitsRoutine, type BusyInterval } from "./routine-fit";
import { dayOfWeek } from "./time";
import { USUAL_NEAR_MINUTES, type Usual } from "./usual";

export interface RoutineGame {
  id: number;
  title: string | null;
  date: string;
  startHour: number;
  endHour: number;
}

/** Reuse the public open-game discovery and its join eligibility rules.
 * No second matching system, teammate identity, or invitation is created. */
export async function routineGame(user: { id: number; phone: string }, usual: Usual, busy: readonly BusyInterval[], preferredMinutes: number | null = null): Promise<RoutineGame | null> {
  if (usual.times < 2) return null;
  const games = await findGames({ venueId: usual.venueId, sport: usual.sport, minPlaces: 1, forUser: user.id, limit: 20 });
  const candidates = games.filter(g => !g.yours && !g.mine && !g.move &&
    (preferredMinutes === null || Math.round((g.endHour - g.startHour) * 60) === preferredMinutes) &&
    fitsRoutine(dayOfWeek(g.date), Math.round(g.startHour * 60), usual, USUAL_NEAR_MINUTES) &&
    fitsAgenda(g.date, g.startHour, g.endHour, g.timeZone, busy))
    .slice(0, 3);
  for (const g of candidates) {
    if (!(await maySuggestOpenGame(user, g))) continue;
    return { id: g.id, title: g.title ?? null, date: g.date, startHour: g.startHour, endHour: g.endHour };
  }
  return null;
}
