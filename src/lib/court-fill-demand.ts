import { getDb } from "./db";
import { validPlanToken } from "./group-plans";
import { isMarketplace } from "./mode";

/** Independent consent: a private saved search or player-matching opt-in is never enough. */
export async function setVenueDemandConsent(userId: number, id: string, on: boolean): Promise<boolean> {
  if (!validPlanToken(id) || (on && !isMarketplace())) return false;
  const result = await getDb().prepare(`
    UPDATE play_intents SET venue_demand_opted_at = CASE WHEN ?::boolean THEN COALESCE(venue_demand_opted_at, now()) ELSE NULL END
    WHERE id = ? AND user_id = ? AND (NOT ?::boolean OR (expires_at > now() AND EXISTS (
      SELECT 1 FROM users u JOIN player_profiles p ON p.user_id = u.id WHERE u.id = ? AND u.email_confirmed_at IS NOT NULL AND p.adult = 1)))
  `).run(on, id, userId, on, userId);
  return result.changes > 0;
}

export async function myVenueDemandConsents(userId: number): Promise<string[]> {
  const rows = await getDb().prepare("SELECT id FROM play_intents WHERE user_id = ? AND expires_at > now() AND venue_demand_opted_at IS NOT NULL").all(userId) as { id: string }[];
  return rows.map(r => r.id);
}

/** Fixed sport/area/date buckets only. A band is not a count of people or a forecast of bookings. */
export type DemandBand = "5–9" | "10–19" | "20–49" | "50+" | null;
export function demandBand(n: number): DemandBand {
  return n < 5 ? null : n < 10 ? "5–9" : n < 20 ? "10–19" : n < 50 ? "20–49" : "50+";
}

export async function venueDemandBand(area: string, sport: string, date: string): Promise<DemandBand> {
  if (!isMarketplace()) return null;
  const row = await getDb().prepare(`
    SELECT COUNT(DISTINCT i.user_id)::int AS n
    FROM play_intents i JOIN users u ON u.id = i.user_id JOIN player_profiles p ON p.user_id = i.user_id
    WHERE i.area = ? AND i.sport = ? AND i.play_date = ? AND i.expires_at > now()
      AND i.venue_demand_opted_at IS NOT NULL AND i.match_consumed_at IS NULL
      AND u.email_confirmed_at IS NOT NULL AND p.adult = 1
  `).get(area, sport, date) as { n: number };
  return demandBand(Number(row.n));
}
