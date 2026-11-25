import { NextRequest, NextResponse } from "next/server";
import { denyVenue, isOwner, requireAdmin, requireOwner } from "@/lib/admin-auth";
import { jsonObject } from "@/lib/api";
import { logAction } from "@/lib/activity";
import {
  callOffCloseDown,
  closeDownView,
  isCloseLine,
  markClosed,
  markLineSettled,
  recordCreditRefunded,
  settleBookings,
  settleMemberships,
  settlePasses,
  settleRefunds,
  startCloseDown,
} from "@/lib/venue-closedown";

export const dynamic = "force-dynamic";

/**
 * `?venueId=` — a venue's close-down (ADR 0093): where it stands and what it owes, line by line, with counts and amounts. The
 * platform owner's to act on; the venue's managers read it (the front desk does not: `MANAGER_ONLY`). Customers holding credit the
 * venue owes are listed for the platform owner only.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "Which venue?" }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const view = await closeDownView(venueId, { withHolders: isOwner(admin) });
  if (!view) return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  return NextResponse.json(view);
}

/**
 * The platform owner's: `{ venueId, action }` with
 * - `start` `{ closedAt, reason }`: start closing it for good on that date (its last day open). New sales stop now; renewals are
 *   stopped; its staff and customers are told.
 * - `settle` `{ line }`: settle a line with the existing paths: `bookings` (cancelled and refunded in full), `memberships` (stopped at
 *   the closing date, unused months given back), `passes` (unused entries given back), `refunds` (refunded through the gateway where
 *   it can).
 * - `creditRefunded` `{ userId, note }`: a customer's credit refunded in money by hand, recorded with how.
 * - `markSettled` `{ line, reason }`: a line settled outside the app, or with nothing to do, and why.
 * - `close`: after the closing date with every line settled, mark the venue closed.
 * - `callOff` `{ reason }`: a close-down started by mistake, called off on or before the closing date while nothing of it is settled
 *   (`409` `VC_CALL_OFF_SETTLED`, `VC_CALL_OFF_PASSED`); sales resume, those told are told it stays open, and the renewals it stopped
 *   are answered (`renewalsNotRestarted`) for the owner to restart by hand.
 * Each is in the staff activity log.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const notOwner = requireOwner(admin);
  if (notOwner) return notOwner;
  let body: Record<string, unknown>;
  try {
    body = await jsonObject(req);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const venueId = Number(body.venueId);
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "Which venue?" }, { status: 400 });
  const text = (x: unknown) => (typeof x === "string" ? x : "");
  const answer = (result: { ok: true } | { ok: false; status?: number; error: string; code?: string; vars?: Record<string, string | number> }, ok = 200) => {
    if (result.ok) return NextResponse.json(result, { status: ok });
    const { status, ...rest } = result;
    return NextResponse.json(rest, { status: status ?? 409 });
  };
  switch (body.action) {
    case "start": {
      const result = await startCloseDown(venueId, { closedAt: text(body.closedAt).trim(), reason: text(body.reason) }, admin);
      if (result.ok)
        await logAction(admin, {
          venueId,
          action: "venue.closing_started",
          detail: `Closing for good on ${result.state.closedAt}: ${result.state.closingReason}; ${result.told} customer(s) emailed, ${result.renewalsStopped} renewal(s) stopped${
            result.renewalWarnings.length > 0 ? `, ${result.renewalWarnings.length} still renewing at the gateway` : ""
          }`,
        });
      return answer(result, 201);
    }
    case "settle": {
      const line = body.line;
      if (line === "bookings") return answer(await settleBookings(venueId, admin));
      if (line === "memberships") return answer(await settleMemberships(venueId, admin));
      if (line === "passes") return answer(await settlePasses(venueId, admin));
      if (line === "refunds") return answer(await settleRefunds(venueId, admin));
      return NextResponse.json({ error: "That line is settled where it is kept, then marked settled." }, { status: 400 });
    }
    case "creditRefunded": {
      const userId = Number(body.userId);
      if (!Number.isInteger(userId) || userId <= 0) return NextResponse.json({ error: "Whose credit?" }, { status: 400 });
      return answer(await recordCreditRefunded(venueId, userId, text(body.note), admin));
    }
    case "markSettled": {
      if (!isCloseLine(body.line)) return NextResponse.json({ error: "Which line?" }, { status: 400 });
      return answer(await markLineSettled(venueId, body.line, text(body.reason), admin));
    }
    case "close":
      return answer(await markClosed(venueId, admin));
    case "callOff": {
      const result = await callOffCloseDown(venueId, text(body.reason));
      if (result.ok)
        await logAction(admin, {
          venueId,
          action: "venue.closing_called_off",
          detail: `${text(body.reason).trim().slice(0, 300)}; ${result.told} customer(s) told it stays open${
            result.renewalsNotRestarted.length > 0 ? `; renewals not restarted: ${result.renewalsNotRestarted.map((r) => r.code).join(", ")}` : ""
          }`,
        });
      return answer(result);
    }
    default:
      return NextResponse.json({ error: "Say start, settle, creditRefunded, markSettled, close or callOff." }, { status: 400 });
  }
}
