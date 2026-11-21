import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject, refusal } from "@/lib/api";
import { logAction } from "@/lib/activity";
import { takeCounterPayment } from "@/lib/counter-pay";
import { extendBooking, getVenueIdForBookingCode } from "@/lib/store";
import { money } from "@/lib/region";
import { formatMinute } from "@/lib/interval";
import { COUNTER_METHODS, type CounterMethod } from "@/lib/types";

export const dynamic = "force-dynamic";

/** The booking's venue, where this member of staff works there: else the answer to give. */
async function venueOf(admin: Parameters<typeof denyVenue>[0], code: unknown): Promise<number | NextResponse> {
  if (typeof code !== "string" || code.trim() === "") return NextResponse.json({ error: "code is required." }, { status: 400 });
  const venueId = await getVenueIdForBookingCode(code);
  if (venueId === null) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  return denyVenue(admin, venueId) ?? venueId;
}

/**
 * `?code=&minutes=30|60`: what extending a booking by time would do (lib/store.ts
 * `extendBooking`, worked out and undone): the new end and the price added,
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
  return NextResponse.json({ until: result.until, priceChange: result.priceChange, total: result.booking.totalPrice });
}

/**
 * `{ code, minutes, via? }`: 30 or 60 minutes more on a booking by time while
 * the court is free after it, checked in or not (lib/store.ts `extendBooking`):
 * held on under the claims as any booking, the court's rules enforced, the time
 * priced by the booking's own quote and added to what is owed. With `via` (as
 * staff say: never assumed), the booking is then marked paid that way, as
 * `POST /api/admin/payments` marks it; refused, it stays extended and unpaid,
 * and the answer says so (`paymentError`). Front desk and managers; logged
 * (`booking.extended`).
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

  const result = await extendBooking(code as string, Number(minutes));
  if (!result.ok) return refusal(result);
  await logAction(admin, {
    venueId,
    action: "booking.extended",
    bookingCode: result.booking.code,
    detail: `${result.added} minutes more, until ${formatMinute(result.until)}, ${money(result.priceChange)} more`,
  });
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
