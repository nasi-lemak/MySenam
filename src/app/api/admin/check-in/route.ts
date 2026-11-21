import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { checkIn, checkInOnLane, checkOut, getCourt, getVenueIdForBookingCode, markPlace } from "@/lib/store";
import { logAction } from "@/lib/activity";
import { getDb } from "@/lib/db";
import { participationLapses, type MemberCover } from "@/lib/entitlements";
import { takeCounterPayment } from "@/lib/counter-pay";
import { COUNTER_METHODS, type CounterMethod } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * `{ code }` checks a booking in, `{ code, out: true }` out. `{ code, placeId,
 * mark }` records one person a booking names (lib/participant-bookings.ts):
 * `arrived`, `no_show`, or `clear`; who recorded it is kept, and logged.
 * Somebody on a members' session whose membership no longer covers its date
 * is a warning (`MV6_DESK_WARNING`, 409, with `warnings`); staff decide, and
 * `admit: true` (with a `note`) checks them in all the same, kept and logged
 * (`checkin.membership_admitted`). `{ code, laneId }` checks a booking in on
 * the lane given to it there (a lane given on arrival, lib/lanes.ts): moved to
 * that lane first, as any booking is moved, and refused (nothing checked in)
 * where the lane is not free for its time; the move is logged as one.
 * `paidVia` (cash, qr, transfer or card, as staff say: never assumed) is
 * *In & paid*: once it is checked in, an unpaid booking is marked paid that
 * way, as `POST /api/admin/payments` marks it (lib/counter-pay.ts), in the
 * same request. Refused, nothing is paid; checked in but the payment refused,
 * the answer carries the booking and `paymentError`, and it stays unpaid.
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
  const { code, out, placeId, mark, admit, note, laneId, paidVia } = (body ?? {}) as Record<string, unknown>;
  if (typeof code !== "string" || code.trim() === "")
    return NextResponse.json({ error: "code is required." }, { status: 400 });
  if (paidVia !== undefined && paidVia !== null && (!COUNTER_METHODS.includes(paidVia as CounterMethod) || out === true || placeId !== undefined))
    return NextResponse.json({ error: `paidVia must be one of ${COUNTER_METHODS.join(", ")}, with a check-in.` }, { status: 400 });

  const venueId = await getVenueIdForBookingCode(code);
  if (venueId === null) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  // Admitting somebody whose membership no longer covers the session: staff decided, on the record.
  const admitting = admit === true ? { admit: { adminId: admin.id, adminName: admin.name, note: typeof note === "string" ? note : null } } : {};
  const why = typeof note === "string" && note.trim() !== "" ? `: ${note.trim().slice(0, 300)}` : "";
  const admitted = (warnings: MemberCover[]) =>
    warnings
      .map(
        (w) =>
          `${w.name} (${
            w.lapse?.kind === "ended"
              ? `membership ended ${w.lapse.until}`
              : w.lapse?.kind === "cancelled"
                ? "membership cancelled"
                : w.lapse?.kind === "suspended"
                  ? "membership suspended"
                  : "no membership"
          } for ${w.date})`
      )
      .join(", ");

  if (placeId !== undefined) {
    if (!Number.isInteger(placeId) || (mark !== "arrived" && mark !== "no_show" && mark !== "clear"))
      return NextResponse.json({ error: "placeId and mark (arrived, no_show or clear) are required." }, { status: 400 });
    const lapsed = mark === "arrived" && admit === true ? (await lapsesForCode(code)).filter((w) => w.placeId === placeId) : [];
    const marked = await markPlace(code, placeId as number, mark, { id: admin.id, name: admin.name }, mark === "arrived" ? admitting : {});
    if (!marked.ok) return warned(marked);
    const who = marked.places.find((p) => p.placeId === placeId);
    await logAction(admin, { venueId, action: `attendance.${mark}`, bookingCode: marked.booking.code, detail: `${who?.name ?? "Somebody"} (place ${placeId})` });
    if (lapsed.length > 0)
      await logAction(admin, { venueId, action: "checkin.membership_admitted", bookingCode: marked.booking.code, detail: `Admitted ${admitted(lapsed)}${why}` });
    return NextResponse.json({ booking: marked.booking, people: marked.places });
  }

  if (laneId !== undefined && laneId !== null) {
    if (out === true || !Number.isInteger(laneId) || (laneId as number) <= 0) return NextResponse.json({ error: "laneId must be a court's id." }, { status: 400 });
    // The lane given must be one this member of staff manages (the store refuses another venue's, or one without the sport).
    const lane = await getCourt(laneId as number);
    if (!lane) return NextResponse.json({ error: "Court not found." }, { status: 404 });
    const deniedLane = denyVenue(admin, lane.venueId);
    if (deniedLane) return deniedLane;
  }
  const lapsed = out !== true && admit === true ? await lapsesForCode(code) : [];
  const onLane = out !== true && Number.isInteger(laneId) ? await checkInOnLane(code, laneId as number, admitting) : null;
  // Somebody the customer checked in themselves (QR code or door code), unconfirmed: the desk's check-in is the confirmation (ADR 0058).
  const unconfirmed = out !== true && onLane === null && (await selfCheckInWaiting(code));
  const result = onLane ?? (out === true ? await checkOut(code) : await checkIn(code, { ...admitting, by: { adminId: admin.id, name: admin.name } }));
  if (!result.ok) return warned(result);
  if (unconfirmed) await logAction(admin, { venueId, action: "checkin.confirmed", bookingCode: result.booking.code, detail: "Staff confirmed a self check-in as attendance" });
  // Given another lane on arrival: on the record as a move.
  if (onLane?.ok && onLane.moved)
    await logAction(admin, { venueId, action: "booking.moved", bookingCode: result.booking.code, detail: `${onLane.moved.from.name} to ${onLane.moved.to.name}, given on arrival` });
  if (lapsed.length > 0)
    await logAction(admin, { venueId, action: "checkin.membership_admitted", bookingCode: result.booking.code, detail: `Admitted ${admitted(lapsed)}${why}` });
  // In & paid: the payment as staff took it, once they are in. Nothing owed (paid already, free) takes nothing.
  if (typeof paidVia === "string" && result.booking.paymentStatus !== "paid" && result.booking.totalPrice > 0) {
    const taken = await takeCounterPayment(admin, venueId, result.booking.code, paidVia as CounterMethod, "on check-in");
    if (!taken.ok)
      return NextResponse.json({ booking: result.booking, paymentError: { error: taken.error, ...(taken.code ? { code: taken.code } : {}), ...(taken.vars ? { vars: taken.vars } : {}) } });
    return NextResponse.json({ booking: taken.booking });
  }
  return NextResponse.json({ booking: result.booking });
}

/** Did the customer check this booking in themselves, with staff yet to confirm it? */
async function selfCheckInWaiting(code: string): Promise<boolean> {
  return !!(await getDb()
    .prepare("SELECT 1 AS x FROM check_ins ci JOIN bookings b ON b.id = ci.booking_id WHERE UPPER(b.code) = UPPER(?) AND ci.source <> 'desk' AND ci.confirmed_at IS NULL")
    .get(code.trim()));
}

/** The people on a booking its members' session no longer covers, before it is checked in. */
async function lapsesForCode(code: string): Promise<MemberCover[]> {
  const row = (await getDb().prepare("SELECT id FROM bookings WHERE UPPER(code) = UPPER(?)").get(code.trim())) as { id: number } | undefined;
  return row ? participationLapses(row.id) : [];
}

/**
 * A refusal, or the warning staff decide on: `MV6_DESK_WARNING` with `warnings`
 * (each person's `name`, `date` and `lapse`), to send again with `admit: true`
 * (and a `note`) to check them in all the same, on the record.
 */
function warned(r: { error: string; code?: string; vars?: Record<string, string | number>; warnings?: MemberCover[] }): NextResponse {
  return NextResponse.json(
    { error: r.error, ...(r.code ? { code: r.code } : {}), ...(r.vars ? { vars: r.vars } : {}), ...(r.warnings ? { warnings: r.warnings } : {}) },
    { status: 409 }
  );
}
