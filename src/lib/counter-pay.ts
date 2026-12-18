import type { Admin } from "./admin-auth";
import { logAction } from "./activity";
import { notifyBookingConfirmed, notifyPaid } from "./notify";
import { money } from "./region";
import { setPaymentStatus } from "./store";
import { PAID_VIA_LABELS, type Booking, type CounterMethod, type Refusal } from "./types";

/**
 * One booking marked paid at the counter, the way the staff member said it was
 * paid (never assumed): `setPaymentStatus` under the booking's lock, the
 * activity log's `payment.paid`, and the customer's paid message, exactly as
 * *Unpaid → method* does (`POST /api/admin/payments`). Shared by that route,
 * by *In & paid* (`POST /api/admin/check-in` with `paidVia`) and by extending
 * a booking and taking payment (`POST /api/admin/bookings/extend` with `via`),
 * so each of them is the same payment on the record.
 */
export async function takeCounterPayment(
  admin: Admin,
  venueId: number,
  code: string,
  via: CounterMethod,
  /** Said after the amount in the log, e.g. "on check-in". */
  context?: string,
  expectedCounterCents?: number
): Promise<{ ok: true; booking: Booking } | Refusal> {
  const result = await setPaymentStatus(code, true, via, admin.role, admin, venueId, expectedCounterCents);
  if (!result.ok) return result;
  await logAction(admin, {
    venueId,
    action: "payment.paid",
    bookingCode: result.booking.code,
    detail: `${money(result.counterAmount ?? result.booking.totalPrice)}, by ${PAID_VIA_LABELS[via]}${context ? `, ${context}` : ""}`,
  });
  if (result.confirmedHoldLocale) await notifyBookingConfirmed([result.booking], result.confirmedHoldLocale, null);
  else await notifyPaid([result.booking], "counter");
  return { ok: true, booking: result.booking };
}
