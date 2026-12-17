import crypto from "node:crypto";
import { getDb, withTransaction } from "./db";
import { hoursOf } from "./interval";
import { region } from "./region";
import { venueZoneOf } from "./zones";

export const CURRENT_SHARE_REFUND_POLICY = "full-refund-before-start-v1" as const;

type ShareTermsRow = {
  player_id: number; share_generation: number; booking_id: number;
  venue_id: number; venue_name: string; court_id: number; court_name: string;
  date: string; start_min: number; end_min: number; share: number;
  time_zone: string | null; lat: number | null; lng: number | null;
};

export interface GameShareTerms {
  version: string;
  policy: typeof CURRENT_SHARE_REFUND_POLICY;
  venueName: string; courtName: string; date: string; startHour: number; endHour: number;
  timeZone: string; share: number; currency: string;
}

type Snapshot = Omit<GameShareTerms, "version"> & {
  gameId: number; playerId: number; generation: number; bookingId: number; venueId: number; courtId: number;
};
type Reviewed = { snapshot: Snapshot; version: string };

/** Only the signed-in player's own accepted, unpaid online share. No data
 * about the host's payments, other players or private links is returned.
 */
async function currentTerms(userId: number, gameId: number, lock = false): Promise<Reviewed | null> {
  const row = (await getDb().prepare(
    `SELECT p.id AS player_id, p.share_generation, b.id AS booking_id, v.id AS venue_id, v.name AS venue_name,
      c.id AS court_id, c.name AS court_name, b.date, b.start_min, b.end_min, g.share::float AS share,
      v.time_zone, v.lat, v.lng
      FROM open_game_players p JOIN open_games g ON g.id = p.game_id
      JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
      WHERE g.id = ? AND p.user_id = ? AND p.status = 'accepted' AND p.paid_at IS NULL
        AND g.status <> 'cancelled' AND b.status = 'confirmed' AND b.payment_status <> 'paid' AND g.share > 0
        AND EXISTS (SELECT 1 FROM venue_payment_accounts a WHERE a.venue_id = v.id AND a.enabled = 1)`
      + (lock ? " FOR UPDATE OF p, b" : "")
  ).get(gameId, userId)) as ShareTermsRow | undefined;
  if (!row) return null;
  const snapshot: Snapshot = {
    policy: CURRENT_SHARE_REFUND_POLICY,
    gameId, playerId: row.player_id, generation: row.share_generation, bookingId: row.booking_id,
    venueId: row.venue_id, courtId: row.court_id, venueName: row.venue_name, courtName: row.court_name,
    date: row.date, startHour: hoursOf(row.start_min), endHour: hoursOf(row.end_min),
    timeZone: venueZoneOf(row), share: Number(row.share), currency: region().currency.code,
  };
  const version = crypto.createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  return { snapshot, version };
}

export async function reviewGameShareTerms(userId: number, gameId: number): Promise<GameShareTerms | null> {
  const reviewed = await currentTerms(userId, gameId);
  if (!reviewed) return null;
  const { policy, venueName, courtName, date, startHour, endHour, timeZone, share, currency } = reviewed.snapshot;
  return { version: reviewed.version, policy, venueName, courtName, date, startHour, endHour, timeZone, share, currency };
}

/** Explicitly acknowledge only the CURRENT full-refund policy. The caller
 * supplies the version and affirmative confirmation, never the ledger facts.
 * A different reservation generation, price or session requires fresh review.
 * This evidence alone does not authorize a checkout or any future penalty.
 */
export async function recordGameShareConsent(
  userId: number, gameId: number, version: unknown, confirmed: unknown
): Promise<(Snapshot & { consentId: number }) | null> {
  if (confirmed !== true || typeof version !== "string" || !/^[0-9a-f]{64}$/.test(version)) return null;
  return withTransaction(async () => {
    const db = getDb();
    if (!(await db.prepare("SELECT id FROM open_games WHERE id = ? FOR UPDATE").get(gameId))) return null;
    const reviewed = await currentTerms(userId, gameId, true);
    if (!reviewed || reviewed.version !== version) return null;
    const s = reviewed.snapshot;
    await db.prepare(
      `INSERT INTO game_share_cancellation_consents (player_id, share_generation, terms_version, policy_version, terms_snapshot)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT (player_id, share_generation, terms_version) DO NOTHING`
    ).run(s.playerId, s.generation, version, s.policy, JSON.stringify(s));
    const saved = (await db.prepare(
      "SELECT id FROM game_share_cancellation_consents WHERE player_id = ? AND share_generation = ? AND terms_version = ?"
    ).get(s.playerId, s.generation, version)) as { id: number } | undefined;
    if (!saved) throw new Error("SHARE_CONSENT_NOT_RECORDED");
    return { ...s, consentId: saved.id };
  });
}
