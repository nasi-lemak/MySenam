import { getDb } from "./db";
import { roundMoney } from "./region";

export interface GamePaymentPolicy {
  allowPaidGames: boolean;
  requireOnlinePayments: boolean;
  minHostDepositPercent: number;
}

export function parseGamePaymentPolicy(input: Record<string, unknown>): GamePaymentPolicy | null {
  const { allowPaidGames, requireOnlinePayments, minHostDepositPercent } = input;
  if (typeof allowPaidGames !== "boolean" || typeof requireOnlinePayments !== "boolean" ||
      typeof minHostDepositPercent !== "number" || !Number.isInteger(minHostDepositPercent) ||
      minHostDepositPercent < 0 || minHostDepositPercent > 99) return null;
  return { allowPaidGames, requireOnlinePayments, minHostDepositPercent };
}

export async function venueGamePaymentPolicy(venueId: number): Promise<GamePaymentPolicy | null> {
  const row = (await getDb().prepare(
    "SELECT game_paid_allowed, game_paid_online_only, game_host_deposit_percent FROM venues WHERE id = ?"
  ).get(venueId)) as { game_paid_allowed: boolean; game_paid_online_only: boolean; game_host_deposit_percent: number } | undefined;
  return row ? { allowPaidGames: row.game_paid_allowed, requireOnlinePayments: row.game_paid_online_only, minHostDepositPercent: Number(row.game_host_deposit_percent) } : null;
}

export async function setVenueGamePaymentPolicy(venueId: number, policy: GamePaymentPolicy): Promise<boolean> {
  const changed = await getDb().prepare(
    "UPDATE venues SET game_paid_allowed = ?, game_paid_online_only = ?, game_host_deposit_percent = ? WHERE id = ?"
  ).run(policy.allowPaidGames, policy.requireOnlinePayments, policy.minHostDepositPercent, venueId);
  return changed.changes === 1;
}

/** Only admission of a new paid game; never retrospectively alters the booking's terms or collects money.
 * Caller holds its transaction. The paid deposit is recorded on the booking, not inferred from promised player shares.
 */
export async function paidGamePolicyRefusal(bookingId: number, share: number): Promise<{
  error: string; code: "GAME_VENUE_PAID_DISABLED" | "GAME_VENUE_ONLINE_REQUIRED" | "GAME_VENUE_DEPOSIT_REQUIRED"; status: number;
  vars?: Record<string, string | number>;
} | null> {
  if (roundMoney(share) <= 0) return null;
  const b = (await getDb().prepare(
    "SELECT c.venue_id, b.total_price::float AS total, b.deposit_paid::float AS deposit FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?"
  ).get(bookingId)) as { venue_id: number; total: number; deposit: number } | undefined;
  if (!b) return null; // booking existence is checked by the caller.
  const policy = await venueGamePaymentPolicy(b.venue_id);
  if (!policy) return null;
  if (!policy.allowPaidGames) return { error: "This venue does not allow new games with paid shares.", code: "GAME_VENUE_PAID_DISABLED", status: 409 };
  if (policy.requireOnlinePayments && !(await (await import("./payments")).takesPaymentOnline(b.venue_id)))
    return { error: "This venue requires online payments to be available for paid games.", code: "GAME_VENUE_ONLINE_REQUIRED", status: 409 };
  const required = Math.ceil(Math.round(Number(b.total) * 100) * policy.minHostDepositPercent / 100);
  if (Math.round(Number(b.deposit) * 100) < required)
    return { error: "This venue requires a host deposit before opening a paid game.", code: "GAME_VENUE_DEPOSIT_REQUIRED", vars: { percent: policy.minHostDepositPercent }, status: 409 };
  return null;
}
