import { getDb } from "./db";
import { region } from "./region";
import { hoursOf } from "./interval";
import { isPastSlot } from "./time";
import { venueZoneOf } from "./zones";

export interface HostFinancialExposure {
  bookingTotal: number;
  covered: number;
  outstanding: number;
  unpaidAccepted: number;
  possibleAcceptedContribution: number;
  outstandingIfAcceptedPay: number;
  /** Recorded, potentially refundable online player money; not a guaranteed future loss. */
  refundablePlayerShares: number;
}

export function calculateHostFinancialExposure(input: {
  total: number; counted: number; deposit: number; paid: boolean;
  share: number; unpaidAccepted: number; canProject: boolean; refundableShares: number;
}): HostFinancialExposure | null {
  const factor = 10 ** region().currency.minorUnits;
  const minor = (n: number) => Math.round(n * factor);
  const values = [input.total, input.counted, input.deposit, input.share, input.refundableShares];
  if (values.some(n => !Number.isFinite(n) || n < 0 || !Number.isSafeInteger(minor(n))) ||
      !Number.isSafeInteger(input.unpaidAccepted) || input.unpaidAccepted < 0) return null;
  const total = minor(input.total), counted = minor(input.counted), deposit = minor(input.deposit);
  if (counted > total || deposit > counted) return null;
  const outstanding = input.paid ? 0 : total - counted;
  const possible = input.canProject && !input.paid
    ? Math.min(outstanding, minor(input.share) * input.unpaidAccepted) : 0;
  return {
    bookingTotal: total / factor, covered: (total - outstanding) / factor, outstanding: outstanding / factor,
    unpaidAccepted: input.unpaidAccepted, possibleAcceptedContribution: possible / factor,
    outstandingIfAcceptedPay: (outstanding - possible) / factor,
    refundablePlayerShares: Math.min(counted - deposit, minor(input.refundableShares)) / factor,
  };
}

type ExposureRow = {
  game_id: number; total: number; counted: number; deposit: number; paid: boolean;
  share: number; unpaid_accepted: number; refundable_shares: number;
  date: string; start_min: number; time_zone: string | null; lat: number | null; lng: number | null;
};

/** Host-scoped, batched read; no payment references or individual payer data
 * leave this function. The booking ledger includes deposits and partial payments.
 * The estimate is explicitly conditional and is never used for settlement.
 */
export async function hostFinancialExposureOf(hostId: number, gameIds: number[]): Promise<Map<number, HostFinancialExposure>> {
  const result = new Map<number, HostFinancialExposure>();
  if (gameIds.length === 0) return result;
  const rows = (await getDb().prepare(
    `SELECT g.id AS game_id, b.total_price::float AS total, b.shares_paid::float AS counted,
      b.deposit_paid::float AS deposit, (b.payment_status = 'paid') AS paid, g.share::float AS share,
      b.date, b.start_min, v.time_zone, v.lat, v.lng,
      (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status = 'accepted' AND p.paid_at IS NULL) AS unpaid_accepted,
      (SELECT COALESCE(SUM(GREATEST(0, op.amount - op.refund_due)), 0)::float
       FROM open_game_players p JOIN online_payments op ON op.game_player_id = p.id
       WHERE p.game_id = g.id AND p.status = 'accepted' AND op.purpose = 'share' AND op.status = 'paid'
         AND EXISTS (SELECT 1 FROM receipts r WHERE r.source = 'payment:' || op.id AND r.kind = 'receipt')) AS refundable_shares
      FROM open_games g JOIN bookings b ON b.id = g.booking_id
      JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
      WHERE g.host_id = ? AND g.id IN (${gameIds.map(() => "?").join(",")})
        AND g.status <> 'cancelled' AND b.status = 'confirmed' AND b.account_id IS NULL AND b.account_invoice_id IS NULL`
  ).all(hostId, ...gameIds)) as ExposureRow[];
  for (const r of rows) {
    const value = calculateHostFinancialExposure({
      total: Number(r.total), counted: Number(r.counted), deposit: Number(r.deposit ?? 0), paid: Boolean(r.paid),
      share: Number(r.share), unpaidAccepted: Number(r.unpaid_accepted),
      canProject: !isPastSlot(r.date, hoursOf(r.start_min), venueZoneOf(r)), refundableShares: Number(r.refundable_shares),
    });
    if (value) result.set(Number(r.game_id), value);
  }
  return result;
}
