import { NextRequest, NextResponse } from "next/server";
import { canAccessVenue, denyBookingVenue, requireAdmin } from "@/lib/admin-auth";
import { notifyPaid, notifyPaidSeries } from "@/lib/notify";
import {
  getVenueIdForBookingCode,
  getVenueIdsForSeriesCode,
  paySeries,
  setPaymentStatus,
} from "@/lib/store";
import { COUNTER_METHODS, PAID_VIA_LABELS, type CounterMethod } from "@/lib/types";
import { logAction } from "@/lib/activity";
import { refusal } from "@/lib/api";
import { asStaff } from "@/lib/acting-staff";
import { money } from "@/lib/region";
import { takeCounterPayment } from "@/lib/counter-pay";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { code, seriesCode, paid, via, expectedCounterCents } = (body ?? {}) as Record<string, unknown>;
  // How the desk took the money: cash, DuitNow QR, a transfer or a card terminal.
  if (via !== undefined && via !== null && !COUNTER_METHODS.includes(via as CounterMethod))
    return NextResponse.json({ error: `via must be one of ${COUNTER_METHODS.join(", ")}.` }, { status: 400 });
  const method = (via ?? null) as CounterMethod | null;
  if (expectedCounterCents !== undefined && (typeof expectedCounterCents !== "number" || !Number.isSafeInteger(expectedCounterCents) || expectedCounterCents <= 0))
    return NextResponse.json({ error: "expectedCounterCents must be a positive whole number." }, { status: 400 });

  if (typeof seriesCode === "string" && seriesCode.trim() !== "") {
    const venueIds = await getVenueIdsForSeriesCode(seriesCode);
    if (venueIds.length === 0)
      return NextResponse.json({ error: "Series not found." }, { status: 404 });
    if (!venueIds.every((id) => canAccessVenue(admin, id)))
      return NextResponse.json({ error: "You do not manage that venue." }, { status: 403 });

    // As the member of staff taking it: the cash-up counts who took what (lib/acting-staff.ts).
    const result = await asStaff(admin, () => paySeries(seriesCode, method));
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
    await logAction(admin, {
      venueId: venueIds[0],
      action: "payment.paid",
      bookingCode: seriesCode,
      detail: `${result.paid} sessions of a series${method ? `, by ${PAID_VIA_LABELS[method]}` : ""}`,
    });
    await notifyPaidSeries(seriesCode, "counter");
    return NextResponse.json({ paid: result.paid });
  }

  if (typeof code !== "string" || code.trim() === "")
    return NextResponse.json({ error: "code or seriesCode is required." }, { status: 400 });
  if (typeof paid !== "boolean")
    return NextResponse.json({ error: "paid must be true or false." }, { status: 400 });

  const venueId = await getVenueIdForBookingCode(code);
  if (venueId === null) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const denied = denyBookingVenue(admin, venueId);
  if (denied) return denied;

  // Paid, the way staff said (lib/counter-pay.ts): the same payment as *In & paid* and an extension paid for.
  if (paid && method) {
    const taken = await takeCounterPayment(admin, venueId, code, method, undefined, expectedCounterCents as number | undefined);
    if (!taken.ok) return refusal(taken);
    return NextResponse.json({ booking: taken.booking });
  }
  const result = await setPaymentStatus(code, paid, method, admin.role, admin, venueId, expectedCounterCents as number | undefined);
  if (!result.ok) return refusal(result);
  await logAction(admin, {
    venueId,
    action: paid ? "payment.paid" : "payment.unpaid",
    bookingCode: result.booking.code,
    detail: `${money(result.booking.totalPrice)}`,
  });
  if (paid) await notifyPaid([result.booking], "counter");
  return NextResponse.json({ booking: result.booking });
}
