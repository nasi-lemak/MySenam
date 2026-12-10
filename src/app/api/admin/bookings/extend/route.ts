import { NextRequest, NextResponse } from "next/server";
import { denyBookingVenue, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject, refusal } from "@/lib/api";
import { logAction } from "@/lib/activity";
import { takeCounterPayment } from "@/lib/counter-pay";
import { extendBooking, getVenueIdForBookingCode } from "@/lib/store";
import { money } from "@/lib/region";
import { formatMinute } from "@/lib/interval";
import { COUNTER_METHODS, PAID_VIA_LABELS, type CounterMethod } from "@/lib/types";
import { asStaff } from "@/lib/acting-staff";

export const dynamic = "force-dynamic";

/** The booking's venue, where this member of staff works there: else the answer to give. */
async function venueOf(admin: Parameters<typeof denyBookingVenue>[0], code: unknown): Promise<number | NextResponse> {
  if (typeof code !== "string" || code.trim() === "") return NextResponse.json({ error: "code is required." }, { status: 400 });
  const venueId = await getVenueIdForBookingCode(code);
  if (venueId === null) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  return denyBookingVenue(admin, venueId) ?? venueId;
}

/**
 * `?code=&minutes=30|60`: what extending a booking by time would do (lib/store.ts
 * `extendBooking`, worked out and undone): the new end, the price added and
 * whether the booking is paid (the difference then taken on its own receipt),
 * or the refusal. Nothing is kept.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const code = req.nextUrl.searchParams.get("code");
  const venueId = await venueOf(admin, code);
  if (venueId instanceof NextResponse) return venueId;
  const result = await extendBooking(code as string, Number(req.nextUrl.searchParams.get("minutes")), { preview: true });
  if (!result.ok) return refusal(result);
  return NextResponse.json({ until: result.until, priceChange: result.priceChange, total: result.booking.totalPrice, paid: result.paid });
}

/**
 * `{ code, minutes, via? }`: 30 or 60 minutes more on a booking by time while
 * the court is free after it, checked in or not (lib/store.ts `extendBooking`):
 * held on under the claims as any booking, the court's rules enforced, the time
 * priced by the booking's own quote.
 *
 * Nothing paid towards it yet: the time is added to what is owed, and with
 * `via` (as staff say: never assumed) the booking is then marked paid that
 * way, as `POST /api/admin/payments` marks it; refused, it stays extended and
 * unpaid, and the answer says so (`paymentError`).
 *
 * Paid in full: `via` is required (`EXTEND_PAID_METHOD`) and is how the
 * difference is taken now, on a receipt of its own (`receipt`), the booking's
 * own price and receipt as sold (lib/booking-extensions.ts). Part-paid or on an
 * account is refused. Front desk and managers; logged (`booking.extended`).
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { code, minutes, via } = body;
  if (via !== undefined && via !== null && !COUNTER_METHODS.includes(via as CounterMethod))
    return NextResponse.json({ error: `via must be one of ${COUNTER_METHODS.join(", ")}.` }, { status: 400 });
  const venueId = await venueOf(admin, code);
  if (venueId instanceof NextResponse) return venueId;

  // Who took the money is kept with its receipt (lib/acting-staff.ts), as for every sale at the counter.
  const result = await asStaff(admin, () =>
    extendBooking(code as string, Number(minutes), { via: typeof via === "string" ? (via as CounterMethod) : null, staff: { id: admin.id, name: admin.name } })
  );
  if (!result.ok) return refusal(result);
  const taken = result.paid && result.priceChange > 0 && typeof via === "string" ? `, taken by ${PAID_VIA_LABELS[via as CounterMethod]}${result.receipt ? ` on receipt ${result.receipt}` : ""}` : "";
  await logAction(admin, {
    venueId,
    action: "booking.extended",
    bookingCode: result.booking.code,
    detail: `${result.added} minutes more, until ${formatMinute(result.until)}, ${money(result.priceChange)} more${taken}`,
  });
  if (result.paid) return NextResponse.json({ booking: result.booking, priceChange: result.priceChange, paid: true, receipt: result.receipt ?? null });
  if (typeof via === "string" && result.booking.totalPrice > 0) {
    const taken = await takeCounterPayment(admin, venueId, result.booking.code, via as CounterMethod, "with the time added");
    if (!taken.ok)
      return NextResponse.json({
        booking: result.booking,
        priceChange: result.priceChange,
        paymentError: { error: taken.error, ...(taken.code ? { code: taken.code } : {}), ...(taken.vars ? { vars: taken.vars } : {}) },
      });
    return NextResponse.json({ booking: taken.booking, priceChange: result.priceChange });
  }
  return NextResponse.json({ booking: result.booking, priceChange: result.priceChange });
}
