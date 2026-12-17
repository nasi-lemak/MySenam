import { getDb, withTransaction } from "./db";
import { documentFor, issueReceipt, paidVia, saidLine } from "./documents";
import { gameById, pendingMove } from "./games";
import { gatewayFor } from "./gateways";
import { planReplacementRefund, type ReplacementRefundPlan } from "./game-replacement-refunds";
import { region } from "./region";
import { clockValue, said } from "./staff-text";
import { slotStartsAt } from "./time";

/** Do not enable until candidate creation, policy consent, settlement integration,
 * reversal and provider/receipt reconciliation have been reviewed and tested.
 * No environment variable, request parameter or manager switch can bypass this.
 */
export const REPLACEMENT_REFUND_READY = false;

type Refused = { ok: false; reason: "disabled" | "ineligible" | "invalid_ledger" | "insufficient_replacement" | "overcollection" };
type Review = Extract<ReplacementRefundPlan, { ok: true }>;
type Candidate = {
  id: number; game_id: number; original_payment_id: number; replacement_payment_id: number;
  original_counted_minor: number; session_starts_at: Date | string; departed_at: Date | string;
  original_consented_at: Date | string; replacement_consented_at: Date | string;
};
type Share = {
  id: number; game_player_id: number; game_share_generation: number | null; venue_id: number | null;
  purpose: string; status: string; amount: number; refund_due: number; refunded: number;
  settlement_issue: string | null; provider: string; payer_name: string | null; payer_phone: string | null;
  game_id: number; user_id: number; place_status: string; share_generation: number; place_paid_at: string | null;
  decided_at: Date | string | null;
};
type Booking = { id: number; status: string; payment_status: string; total_price: number; shares_paid: number; demo: boolean | number };
type Prepared = { ok: true; candidate: Candidate; original: Share; replacement: Share; booking: Booking; plan: Review; factor: number; currency: string; court: string; date: string; startHour: number; endHour: number };

const millis = (value: Date | string | null) => value === null ? NaN : new Date(value).getTime();

/** Must be called within a transaction. Stored candidate evidence is not a
 * substitute for the future consent flow that creates it. No amount is taken
 * from an HTTP request. Initially reject partial refunds/disputes entirely:
 * their interaction with pending claims is not yet reconciled.
 */
async function prepareAllocation(candidateId: number, replacementPaymentId: number): Promise<Prepared | Refused> {
  const db = getDb();
  const candidate = (await db.prepare("SELECT * FROM game_replacement_refund_candidates WHERE id = ? FOR UPDATE").get(candidateId)) as Candidate | undefined;
  if (!candidate || candidate.replacement_payment_id !== replacementPaymentId) return { ok: false, reason: "ineligible" };
  if (!(await db.prepare("SELECT id FROM open_games WHERE id = ? AND roll_call_group_id IS NULL FOR UPDATE").get(candidate.game_id))) return { ok: false, reason: "ineligible" };
  const game = await gameById(candidate.game_id);
  if (!game || game.status !== "open" || (await pendingMove(game.id)) !== null) return { ok: false, reason: "ineligible" };
  const start = slotStartsAt(game.date, game.startHour, game.timeZone).getTime();
  if (start !== millis(candidate.session_starts_at) || Date.now() >= start) return { ok: false, reason: "ineligible" };

  const booking = (await db.prepare("SELECT id, status, payment_status, total_price::float AS total_price, shares_paid::float AS shares_paid, demo FROM bookings WHERE id = ? FOR UPDATE").get(game.bookingId)) as Booking | undefined;
  if (!booking || booking.status !== "confirmed" || booking.payment_status !== "unpaid" || Boolean(booking.demo)) return { ok: false, reason: "ineligible" };

  const rows = (await db.prepare(
    `SELECT op.*, p.game_id, p.user_id, p.status AS place_status, p.share_generation, p.paid_at AS place_paid_at, p.decided_at
       FROM online_payments op JOIN open_game_players p ON p.id = op.game_player_id
       WHERE op.id IN (?, ?) ORDER BY op.id FOR UPDATE OF op, p`
  ).all(candidate.original_payment_id, replacementPaymentId)) as Share[];
  const original = rows.find(p => p.id === candidate.original_payment_id);
  const replacement = rows.find(p => p.id === replacementPaymentId);
  if (!original || !replacement || original.user_id === replacement.user_id ||
      original.place_status !== "left" || replacement.place_status !== "accepted" || replacement.place_paid_at ||
      millis(original.decided_at) !== millis(candidate.departed_at) ||
      rows.some(p => p.game_id !== game.id || p.venue_id !== game.venueId || p.purpose !== "share" ||
        p.status !== "paid" || p.game_share_generation === null || p.game_share_generation !== p.share_generation ||
        p.settlement_issue != null || Number(p.refund_due) !== 0 || Number(p.refunded) !== 0))
    return { ok: false, reason: "ineligible" };

  // Existing receipt identifies the original counted share. The replacement
  // must be a freshly claimed settlement, not a share already counted.
  if (!(await documentFor(`payment:${original.id}`)) || await documentFor(`payment:${replacement.id}`))
    return { ok: false, reason: "ineligible" };
  if (await db.prepare("SELECT 1 FROM payment_disputes WHERE payment_id IN (?, ?) LIMIT 1").get(original.id, replacement.id))
    return { ok: false, reason: "ineligible" };
  if (await db.prepare("SELECT 1 FROM online_refunds WHERE payment_id IN (?, ?) LIMIT 1").get(original.id, replacement.id))
    return { ok: false, reason: "ineligible" };
  // Conservative initial scope: no payment or reservation used in either role
  // can be reused in either role. Reversal/chain policy is still undecided.
  if (await db.prepare(
    `SELECT 1 FROM game_replacement_refund_allocations
       WHERE original_payment_id IN (?, ?) OR replacement_payment_id IN (?, ?)
       OR (original_player_id = ? AND original_generation = ?) OR (original_player_id = ? AND original_generation = ?)
       OR (replacement_player_id = ? AND replacement_generation = ?) OR (replacement_player_id = ? AND replacement_generation = ?)
       LIMIT 1`
  ).get(original.id, replacement.id, original.id, replacement.id,
    original.game_player_id, original.share_generation, replacement.game_player_id, replacement.share_generation,
    original.game_player_id, original.share_generation, replacement.game_player_id, replacement.share_generation))
    return { ok: false, reason: "ineligible" };

  const { code: currency, minorUnits } = region().currency;
  const factor = 10 ** minorUnits;
  const minor = (v: number) => Math.round(Number(v) * factor);
  const bookingPrice = minor(booking.total_price), countedBeforeReplacement = minor(booking.shares_paid);
  const originalPaid = minor(original.amount), replacementPaid = minor(replacement.amount);
  if (replacementPaid !== minor(game.share) || originalPaid !== Number(candidate.original_counted_minor))
    return { ok: false, reason: "invalid_ledger" };
  // Preserve gross remaining-balance protection as well as the planner's
  // net protection; do not rely on a future refund to permit overcollection.
  if (replacementPaid > bookingPrice - countedBeforeReplacement)
    return { ok: false, reason: "overcollection" };
  const plan = planReplacementRefund({
    sameGameAndBooking: true, distinctReservations: true, voluntaryLateDeparture: true,
    termsAgreed: true, bookingConfirmed: true, courtPaid: false, beforeStart: true,
    replacementPaymentVerified: true, replacementAlreadyAllocated: false,
    bookingPrice, countedBeforeReplacement, originalPaid, originalRefundDue: 0,
    originalCounted: Number(candidate.original_counted_minor), replacementPaid,
  });
  if (!plan.ok) return plan;
  return { ok: true, candidate, original, replacement, booking, plan, factor, currency, court: game.courtName, date: game.date, startHour: game.startHour, endHour: game.endHour };
}

/** Internal read-only review for development/integration tests; not an API. */
export async function reviewReplacementAllocation(candidateId: number, replacementPaymentId: number): Promise<Review | Refused> {
  return withTransaction(async () => {
    const prepared = await prepareAllocation(candidateId, replacementPaymentId);
    return prepared.ok ? prepared.plan : prepared;
  });
}

/** Future settlement-only hook. Call inside the existing verified payment
 * claim transaction, before ordinary share settlement; on success do not
 * also run settleShare. Any exception must roll back the outer claim.
 * There is intentionally no caller and no activation in this PR.
 */
export async function applyReplacementAllocation(candidateId: number, replacementPaymentId: number): Promise<Review | Refused> {
  if (!REPLACEMENT_REFUND_READY) return { ok: false, reason: "disabled" };
  return withTransaction(async () => {
    const prepared = await prepareAllocation(candidateId, replacementPaymentId);
    if (!prepared.ok) return prepared;
    const { candidate, original, replacement, booking, plan, factor, currency } = prepared;
    const db = getDb();
    await db.prepare(
      `INSERT INTO game_replacement_refund_allocations
        (candidate_id, game_id, original_player_id, original_generation, original_payment_id,
         replacement_player_id, replacement_generation, replacement_payment_id, currency,
         original_paid_minor, original_refund_due_before_minor, replacement_paid_minor, allocated_minor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(candidate.id, candidate.game_id, original.game_player_id, original.share_generation, original.id,
      replacement.game_player_id, replacement.share_generation, replacement.id, currency,
      plan.nextOriginalRefundDue, Math.round(Number(replacement.amount) * factor), plan.additionalRefund);
    await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(original.id);
    await db.prepare("UPDATE open_game_players SET paid_at = NULL WHERE id = ?").run(original.game_player_id);
    await db.prepare("UPDATE open_game_players SET paid_at = datetime('now') WHERE id = ?").run(replacement.game_player_id);
    await db.prepare("UPDATE bookings SET shares_paid = ? WHERE id = ?").run(plan.countedAfterReplacement / factor, booking.id);
    await issueReceipt({
      source: `payment:${replacement.id}`, venueId: replacement.venue_id, userId: replacement.user_id,
      name: replacement.payer_name ?? "Customer", phone: replacement.payer_phone,
      lines: [saidLine(said("srv.line.gameShare", { court: prepared.court, date: prepared.date,
        from: clockValue(prepared.startHour * 60), to: clockValue(prepared.endHour * 60) }), Number(replacement.amount))],
      paidVia: paidVia("online", gatewayFor(replacement.provider)?.name), taxable: true,
    });
    if (plan.hostOutstandingAfter === 0)
      await db.prepare("UPDATE bookings SET payment_status = 'paid', paid_at = datetime('now'), paid_via = 'online' WHERE id = ?").run(booking.id);
    return plan;
  });
}
