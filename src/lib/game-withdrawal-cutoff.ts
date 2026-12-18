import { getDb } from "./db";
import { slotStartsAt } from "./time";

export const MIN_GAME_WITHDRAWAL_NOTICE = 15;
export const MAX_GAME_WITHDRAWAL_NOTICE = 10080;
export type GameWithdrawalPreference = { cutoffMinutes: number | null };

/** This is only a preference, not an agreed cancellation term. */
export function parseGameWithdrawalPreference(input: Record<string, unknown>): GameWithdrawalPreference | null {
  const n = input.cutoffMinutes;
  return n === null || (typeof n === "number" && Number.isInteger(n) &&
    n >= MIN_GAME_WITHDRAWAL_NOTICE && n <= MAX_GAME_WITHDRAWAL_NOTICE) ? { cutoffMinutes: n } : null;
}

export async function venueGameWithdrawalPreference(venueId: number): Promise<GameWithdrawalPreference | null> {
  const row = (await getDb().prepare("SELECT game_withdrawal_cutoff_minutes FROM venues WHERE id = ?").get(venueId)) as { game_withdrawal_cutoff_minutes: number | null } | undefined;
  return row ? { cutoffMinutes: row.game_withdrawal_cutoff_minutes == null ? null : Number(row.game_withdrawal_cutoff_minutes) } : null;
}

export async function setVenueGameWithdrawalPreference(venueId: number, value: GameWithdrawalPreference): Promise<boolean> {
  const valid = parseGameWithdrawalPreference(value);
  if (!valid) return false;
  return (await getDb().prepare("UPDATE venues SET game_withdrawal_cutoff_minutes = ? WHERE id = ?").run(valid.cutoffMinutes, venueId)).changes === 1;
}

/** Snapshot a nonbinding proposal for a new eligible game only. No existing game
 * is rewritten, including if a venue subsequently changes its preference.
 * Never promote this value to an active policy without new consent.
 */
export async function proposedGameWithdrawalCutoff(bookingId: number, share: number, rollCall: boolean): Promise<number | null> {
  if (share <= 0 || rollCall) return null;
  const row = (await getDb().prepare(
    `SELECT v.game_withdrawal_cutoff_minutes, b.payment_status, b.demo,
      EXISTS (SELECT 1 FROM venue_payment_accounts a WHERE a.venue_id = v.id AND a.enabled = 1) AS online
      FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id WHERE b.id = ?`
  ).get(bookingId)) as { game_withdrawal_cutoff_minutes: number | null; payment_status: string; demo: number | boolean; online: boolean } | undefined;
  if (!row || row.payment_status === "paid" || row.demo || !row.online) return null;
  return parseGameWithdrawalPreference({ cutoffMinutes: row.game_withdrawal_cutoff_minutes == null ? null : Number(row.game_withdrawal_cutoff_minutes) })?.cutoffMinutes ?? null;
}

/** Future policy preview only. Absolute instants from the venue's time zone;
 * the cutoff instant itself is late. Invalid inputs never imply retention.
 */
export function classifyProposedWithdrawal(
  cutoffMinutes: number | null,
  session: { date: string; startHour: number; timeZone: string },
  withdrawnAt: Date
): { timing: "early" | "late" | "started"; cutoffAt: string | null } | null {
  if (!parseGameWithdrawalPreference({ cutoffMinutes })) return null;
  const start = slotStartsAt(session.date, session.startHour, session.timeZone).getTime();
  const at = withdrawnAt.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(at)) return null;
  const cutoff = cutoffMinutes === null ? null : start - cutoffMinutes * 60000;
  return { timing: at >= start ? "started" : cutoff !== null && at >= cutoff ? "late" : "early",
    cutoffAt: cutoff === null ? null : new Date(cutoff).toISOString() };
}
