import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { cancelBooking, findBooking } from "@/lib/store";
import { mayManageBooking } from "@/lib/booking-management";
import { PRIVATE_ANSWER } from "@/lib/booking-phone";
import { currentLocale } from "@/lib/locale";
import { notifyBookingCancelled, tickOutbox } from "@/lib/notify";
import { refundCancelled, refundStatusFor } from "@/lib/payments";
import { counterRefundLines, counterRefundStatus, previewCustomerCancel } from "@/lib/counter-refunds";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { code, phone } = (body ?? {}) as Record<string, unknown>;
  if (typeof code !== "string" || typeof phone !== "string")
    return NextResponse.json({ error: "code and phone are required." }, { status: 400 });

  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;

  const booking = await findBooking(code, phone);
  if (!booking || !(await mayManageBooking(req, booking, (body as Record<string, unknown>).token)))
    return NextResponse.json({ error: "Open your signed booking link or sign in to manage this booking.", code: "BOOKING_MANAGEMENT_REQUIRED" }, { status: 403, headers: PRIVATE_ANSWER });

  // `preview: true`: what cancelling will give back and keep, by the figures the cancellation uses; nothing is written.
  if ((body as Record<string, unknown>).preview === true) {
    const seen = await previewCustomerCancel(code, phone);
    if (!seen.ok) return refusal(seen);
    return NextResponse.json({ preview: seen.preview });
  }
  const result = await cancelBooking(code, phone);
  if (!result.ok) return refusal(result);
  // Money paid online goes back as the venue chose, before the customer is told.
  // Money paid at the counter is not returned by cancelling: the customer is told the venue will return it there (ADR 0074).
  const refunds = [...(await refundCancelled([result.booking.id])), ...(await counterRefundLines([result.booking.id]))];

  await notifyBookingCancelled(result.booking, await currentLocale(), { kept: result.kept ?? null, refunds });
  // A cancellation is what frees a place, so it is also what makes an
  // offer worth telling somebody about.
  await tickOutbox();
  // A read failure must not make an already successful cancellation look like it failed.
  const states = await Promise.allSettled([counterRefundStatus([result.booking.id]), refundStatusFor([result.booking.id])]);
  return NextResponse.json({
    booking: result.booking, kept: result.kept ?? null, refunds,
    ...(states[0].status === "fulfilled" ? { counterRefund: states[0].value[0] ?? null } : {}),
    ...(states[1].status === "fulfilled" ? { refundStatuses: states[1].value } : {}),
  });
}
