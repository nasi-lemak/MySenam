import { getDb } from "./db";

/** Attribution to standing promo uses, not an accounting or causal measure. */
export interface PromotionActivity {
  id: number;
  code: string;
  bookings: number;
  discount: number;
  bookedValue: number;
}
export interface QueueActivity {
  courtId: number;
  courtName: string;
  kind: "slot" | "class";
  waiting: number;
  offered: number;
  claimed: number;
  expired: number;
  cancelled: number;
  expiredDates: number;
  lastExpiredDate: string | null;
}
export interface DemandReport {
  promotions: PromotionActivity[];
  promotionCount: number;
  queues: QueueActivity[];
}

/** Booking/service dates, not code issuance or queue creation dates.
 * Promo uses are scoped to the actual booking's venue, including valid
 * cross-branch codes. Cancellation releases uses, so a historical redemption
 * or cancellation rate cannot be reconstructed from this table.
 * Queue rows show current recorded status, not an as-of-date snapshot.
 * A claim may later be cancelled; an expiry need not represent lost revenue.
 * No identifiers of customers, participants or contact information leave SQL.
 */
export async function demandReport(venueId: number, from: string, to: string): Promise<DemandReport> {
  const db = getDb();
  const rows = (await db.prepare(
    `SELECT p.id, p.code, COUNT(*)::int AS bookings,
             SUM(u.discount)::float AS discount, SUM(b.total_price)::float AS booked_value,
             COUNT(*) OVER ()::int AS code_count
        FROM bookings b JOIN promo_uses u ON u.booking_id = b.id
        JOIN promo_codes p ON p.id = u.promo_id
       WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id = ?)
         AND b.date BETWEEN ? AND ? AND b.status = 'confirmed' AND NOT b.test
       GROUP BY p.id, p.code
       ORDER BY COUNT(*) DESC, p.id LIMIT 20`
  ).all(venueId, from, to)) as { id: number; code: string; bookings: number; discount: number; booked_value: number; code_count: number }[];
  const queues = (await db.prepare(
    `WITH scoped AS (
        SELECT w.status, w.date AS service_date, c.id AS court_id, c.name AS court_name, 'slot' AS kind
          FROM waitlist w JOIN courts c ON c.id = w.court_id
         WHERE c.venue_id = ? AND w.class_id IS NULL AND w.date BETWEEN ? AND ?
        UNION ALL
        SELECT w.status, cl.date AS service_date, c.id AS court_id, c.name AS court_name, 'class' AS kind
          FROM waitlist w JOIN classes cl ON cl.id = w.class_id JOIN courts c ON c.id = cl.court_id
         WHERE c.venue_id = ? AND cl.date BETWEEN ? AND ?
      )
      SELECT court_id, court_name, kind,
             COUNT(*) FILTER (WHERE status = 'waiting')::int AS waiting,
             COUNT(*) FILTER (WHERE status = 'offered')::int AS offered,
             COUNT(*) FILTER (WHERE status = 'claimed')::int AS claimed,
             COUNT(*) FILTER (WHERE status = 'expired')::int AS expired,
             COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
             COUNT(DISTINCT service_date) FILTER (WHERE status = 'expired')::int AS expired_dates,
             MAX(service_date) FILTER (WHERE status = 'expired') AS last_expired_date
        FROM scoped GROUP BY court_id, court_name, kind
       ORDER BY expired DESC, waiting DESC, court_id, kind`
  ).all(venueId, from, to, venueId, from, to)) as { court_id: number; court_name: string; kind: "slot" | "class"; waiting: number; offered: number; claimed: number; expired: number; cancelled: number; expired_dates: number; last_expired_date: string | null }[];
  return {
    promotions: rows.map((r) => ({ id: r.id, code: r.code, bookings: r.bookings, discount: r.discount, bookedValue: r.booked_value })),
    promotionCount: rows[0]?.code_count ?? 0,
    queues: queues.map((r) => ({ courtId: r.court_id, courtName: r.court_name, kind: r.kind, waiting: r.waiting, offered: r.offered, claimed: r.claimed, expired: r.expired, cancelled: r.cancelled, expiredDates: r.expired_dates, lastExpiredDate: r.last_expired_date })),
  };
}
