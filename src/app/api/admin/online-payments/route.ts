import { NextRequest, NextResponse } from "next/server";
import { denyVenue, isOwner, requireAdmin } from "@/lib/admin-auth";
import {
  disputesFor,
  listOnlinePayments,
  markRefunded,
  refundOnline,
  refundsInFlight,
  refundsOwed,
  refundWorkload,
  settleRefundClaims,
} from "@/lib/payments";
import { cancelPolicy } from "@/lib/cancel-policy";
import { gatewayFor } from "@/lib/gateways";
import { paymentsToCheck, reviewPayment } from "@/lib/payment-settlement";
import { schedulerEnabled } from "@/lib/scheduler";
import { deskTurnedAway } from "@/lib/roles";
import { money } from "@/lib/region";
import { logAction } from "@/lib/activity";
import { clearRecruitmentDispute, type DisputeClearanceRefusal } from "@/lib/recruitment-disputes";

export const dynamic = "force-dynamic";

/** What a refused reconciliation of a dispute is told; another venue's case is not found, as one that does not exist. */
const CLEARANCE_REFUSED: Record<Exclude<DisputeClearanceRefusal, "forbidden">, [number, string]> = {
  invalid: [400, "Say whether the dispute was won or lost, the amount taken back if lost, and a note of 3 to 500 characters."],
  notFound: [404, "Dispute not found."],
  stale: [409, "This dispute has changed since you opened it. Reload and check it again."],
  notUnderReview: [409, "This dispute is not waiting for reconciliation."],
  alreadyCleared: [409, "This dispute has already been reconciled."],
  tooMuch: [409, "That is more than is left on this payment after what has already gone back."],
  refundInFlight: [409, "A refund on this payment is still waiting for the gateway's answer. Reconcile this dispute once it has gone through or failed."],
  notSettled: [409, "This payment is not recorded here as paid in full yet. Check it in the gateway first."],
  bookingChanged: [409, "The booking has changed since this payment was applied, so this case cannot be reconciled here yet. Refunds and collection on it stay paused."],
  receiptChanged: [409, "The receipt for this payment cannot be credited by that amount, so this case cannot be reconciled here yet. Refunds and collection on it stay paused."],
  earlierAdjustment: [409, "An automatic adjustment was already made on this dispute, so this case cannot be reconciled here yet. Refunds and collection on it stay paused."],
  legacy: [409, "This dispute was recorded before reconciliations were kept, so it cannot be reconciled here yet. Refunds and collection on it stay paused."],
};

/**
 * `?venueId=` → the venue's recent online payments, what it owes back, and
 * the work its refunds by hand have made. `?workload=all` → that work across
 * every venue, for the platform's owner.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (req.nextUrl.searchParams.get("workload") === "all") {
    if (!isOwner(admin)) return NextResponse.json({ error: "Only the platform's owner sees every venue's refunds." }, { status: 403 });
    return NextResponse.json({ workload: await refundWorkload(null) });
  }
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0)
    return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  // Without the scheduler, a refund interrupted mid-call is settled when staff look at what is owed.
  if (!schedulerEnabled()) await settleRefundClaims().catch(() => 0);
  return NextResponse.json({
    payments: await listOnlinePayments(venueId),
    refundsOwed: await refundsOwed(venueId),
    // Asked of the gateway and not yet answered, or still going through: neither owed nor done.
    refundsInFlight: await refundsInFlight(venueId),
    disputes: await disputesFor(venueId),
    // Money received and not applied, an excess to pay back, a payment that came after a hold was let go: for staff to look at (ADR 0065).
    paymentsToCheck: await paymentsToCheck(venueId, (id) => gatewayFor(id)?.name ?? id),
    workload: await refundWorkload(venueId),
    refundWithinDays: (await cancelPolicy(venueId)).refundWithinDays,
  });
}

/**
 * `{ venueId, paymentId, note? }` → staff have refunded it themselves (in the
 * gateway's dashboard, by transfer), with the reference they wrote down.
 * `{ venueId, paymentId, through: "gateway" }` → refund it now, through the
 * gateway's API with the venue's account.
 * `{ venueId, paymentId, action: "review", note? }` → staff have looked at a
 * payment on the list of payments to check (`paymentsToCheck`); money owed on
 * it stays under Refunds owed until it is refunded.
 * `{ venueId, action: "reconcile-dispute", disputeId, outcome: "won" | "lost", amountMinor?, note, token }` → a manager
 * reconciles one converted dispute held for review, with what they checked in the gateway (lib/recruitment-disputes.ts).
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { venueId, paymentId, through, note, action } = (body ?? {}) as Record<string, unknown>;
  if (action === "reconcile-dispute") {
    if (!Number.isInteger(venueId)) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
    const denied = denyVenue(admin, venueId as number);
    if (denied) return denied;
    const { disputeId, outcome, amountMinor, token } = body as Record<string, unknown>;
    const cleared = await clearRecruitmentDispute(admin, venueId as number, { disputeId, outcome, amountMinor, note, token });
    if (!cleared.ok) {
      if (cleared.reason === "forbidden") return deskTurnedAway();
      const [status, error] = CLEARANCE_REFUSED[cleared.reason];
      // `reason`, not `code`: these are this action's own, not the customer refusal codes (lib/i18n.ts).
      return NextResponse.json({ error, reason: cleared.reason }, { status });
    }
    if (!cleared.replayed)
      await logAction(admin, {
        venueId: venueId as number,
        action: "payment.dispute_reconciled",
        bookingCode: cleared.bookingCode,
        detail: `Online payment ${cleared.paymentId}, dispute ${disputeId as number}: ${
          cleared.outcome === "won" ? "won, nothing went back" : `lost, ${money(cleared.amount)} taken back (${money(cleared.fromRefundOwed)} of a refund owed, ${money(cleared.fromBooking)} off the booking)`
        } (${(note as string).trim().slice(0, 200)})`,
      });
    return NextResponse.json(cleared);
  }
  if (!Number.isInteger(venueId) || !Number.isInteger(paymentId))
    return NextResponse.json({ error: "venueId and paymentId are required." }, { status: 400 });
  const denied = denyVenue(admin, venueId as number);
  if (denied) return denied;
  if (action === "review") {
    const reviewed = await reviewPayment(paymentId as number, venueId as number, admin, typeof note === "string" ? note : null);
    return reviewed.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: reviewed.error }, { status: reviewed.status });
  }
  const owed = (await refundsOwed(venueId as number)).find((p) => p.id === paymentId);
  const byApi = through === "gateway";
  const result = byApi
    ? await refundOnline(paymentId as number, venueId as number, admin.id)
    : await markRefunded(paymentId as number, venueId as number, admin.id, typeof note === "string" ? note : null);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
  await logAction(admin, {
    venueId: venueId as number,
    action: "payment.refunded",
    detail: `Online payment ${paymentId}${owed ? `, ${money(owed.refundOwed)} to ${owed.payerName ?? "the payer"}` : ""}${
      byApi ? `, through ${result.payment.providerName}` : `, by hand${typeof note === "string" && note.trim() ? ` (${note.trim().slice(0, 200)})` : ""}`
    }`,
  });
  return NextResponse.json({ payment: result.payment, pending: result.pending });
}
