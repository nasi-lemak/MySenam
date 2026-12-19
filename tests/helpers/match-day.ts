import { getDb } from "../../src/lib/db";
import { venueHours } from "../../src/lib/store";
import { todayISO } from "../../src/lib/time";

/**
 * A drawn tournament's matches put on today at its venue: the day they are played, so a player can report one
 * (lib/match-reports.ts refuses a report before the match's day, B326). A test sets a tournament up for days ahead,
 * as one is, and then plays it on the day. Returns that day.
 */
export async function playToday(tournamentId: number): Promise<string> {
  const venue = (await getDb().prepare("SELECT venue_id FROM tournaments WHERE id = ?").get(tournamentId)) as { venue_id: number };
  const today = todayISO((await venueHours(venue.venue_id)).zone);
  await getDb().prepare("UPDATE tournament_matches SET date = ? WHERE tournament_id = ? AND date IS NOT NULL").run(today, tournamentId);
  return today;
}
