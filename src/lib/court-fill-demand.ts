import { getDb } from "./db";
import { validPlanToken } from "./group-plans";
import { isMarketplace } from "./mode";
import { instantOf } from "./interval";
import { installZone, todayISO } from "./time";
import { demandBand, type DemandBand } from "./court-fill-capacity";

export { demandBand, DEMAND_MIN_COHORT, type DemandBand } from "./court-fill-capacity";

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

/**
 * The band of consented demand for one fixed bucket: an area, one activity and one date (ADR 0113, the privacy review in
 * docs/architecture/privacy.md#make-it-happen-requests). Counted as distinct accounts, declared adults with a confirmed
 * email, whose request still stands and still counts now, and who let it count before the venue's day began (`zone`):
 * somebody joining shows from the next day, together with everybody else who joined that day, never on its own; a
 * request taken out, ended or removed leaves at once. Never a count, a time, a budget or who.
 */
export async function venueDemandBand(area: string, sport: string, date: string, zone?: string): Promise<DemandBand> {
  if (!isMarketplace()) return null;
  const where = zone ?? installZone();
  const dayBegan = instantOf(todayISO(where), 0, where).toISOString();
  const row = await getDb().prepare(`
    SELECT COUNT(DISTINCT i.user_id)::int AS n
    FROM play_intents i JOIN users u ON u.id = i.user_id JOIN player_profiles p ON p.user_id = i.user_id
    WHERE i.area = ? AND i.sport = ? AND i.play_date = ? AND i.expires_at > now()
      AND i.venue_demand_opted_at IS NOT NULL AND i.venue_demand_opted_at < ?::timestamptz
      AND u.email_confirmed_at IS NOT NULL AND p.adult = 1
  `).get(area, sport, date, dayBegan) as { n: number };
  return demandBand(Number(row.n));
}
