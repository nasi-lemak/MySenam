import { NextRequest, NextResponse } from "next/server";
import { customerCourtName, laneHidden } from "@/lib/lanes";
import { currentLocale } from "@/lib/locale";
import { isMinute, parseClock } from "@/lib/interval";
import { jsonObject, refusal } from "@/lib/api";
import { notifyRescheduled, tickOutbox } from "@/lib/notify";
import { bookingPhone, PRIVATE_ANSWER } from "@/lib/booking-phone";
import { rateLimit } from "@/lib/rate-limit";
import { mayManageBooking, managementRequired } from "@/lib/booking-management";
import { customerChangeRefusal, customerRescheduleAllowance, customerRescheduleFeeRefusal, customerRescheduleLimitRefusal, findBooking, getVenueIdForBookingCode, rescheduleBooking, rescheduleOptions } from "@/lib/store";
import { houseRuleRefusal, houseRuleRefusalForMove } from "@/lib/house-rules";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** `?code&date`, the phone in `X-Booking-Phone` (lib/booking-phone.ts) → the start times this booking could change to that day; refused, saying why, once it is too late to change. */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const code = p.get("code") ?? "";
  const phone = bookingPhone(req) ?? "";
  const date = p.get("date") ?? "";
  if (!code || !phone || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return NextResponse.json({ error: "code, phone and date are required." }, { status: 400 });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const booking = await findBooking(code, phone);
  if (!booking) return NextResponse.json({ error: "Booking not found. Check the code and phone number.", code: "BOOKING_NOT_FOUND_CODE" }, { status: 404 });
  if (!(await mayManageBooking(req, booking))) return managementRequired();
  // Offer nothing that choosing would be refused for.
  const allowance = await customerRescheduleAllowance(booking.id);
  const tooLate = (await customerChangeRefusal(booking)) ?? (await customerRescheduleLimitRefusal(booking.id, date)) ?? (await customerRescheduleFeeRefusal(booking.id)) ?? (await houseRuleRefusalForMove(booking.id, date));
  if (tooLate) return NextResponse.json({ error: tooLate.error, code: tooLate.code, vars: tooLate.vars, allowance }, { status: 409, headers: PRIVATE_ANSWER });
  // A lane given on arrival is not named before check-in (lib/lanes.ts): every option is "a lane".
  const options = await rescheduleOptions(booking.code, date, { customer: true });
  if (!laneHidden(booking)) return NextResponse.json({ options, allowance }, { headers: PRIVATE_ANSWER });
  const locale = await currentLocale();
  return NextResponse.json(
    { options: options.map((o) => ({ ...o, courtId: booking.courtId, courtName: customerCourtName(o.courtName, booking, locale) })), allowance },
    { headers: PRIVATE_ANSWER }
  );
}

/**
 * `{ code, phone, date, start, preview? }` → the booking, at its new time (`start` in minutes of the day or HH:MM; `startHour` the older
 * form), with `money`: what the booking costs now and at the new time, and where the difference goes (a paid booking moved cheaper has it
 * given back the way it was paid; lib/move-money.ts). With `preview: true` nothing is changed: the answer is the same, as `preview`, to be
 * shown before the customer confirms.
 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await jsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { code, phone, date, startHour, preview } = body ?? {};
  const start =
    body.start !== undefined ? (typeof body.start === "string" ? parseClock(body.start) : body.start) : typeof startHour === "number" ? Math.round(startHour * 60) : null;
  if (typeof code !== "string" || typeof phone !== "string" || typeof date !== "string" || !isMinute(start))
    return NextResponse.json({ error: "code, phone, date and start are required." }, { status: 400 });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  // The code and the phone number together, as for cancelling.
  const booking = await findBooking(code, phone);
  if (!booking) return NextResponse.json({ error: "Booking not found. Check the code and phone number.", code: "BOOKING_NOT_FOUND_CODE" }, { status: 404 });
  if (!(await mayManageBooking(req, booking, body.token))) return managementRequired();
  // The venue's house rules hold for the new day as for a new booking: the members' longer window
  // is the account's privilege, asked now as booking online asks it (a number the account that made
  // the booking has proved or is linked to), never the number typed on it alone.
  const venueId = await getVenueIdForBookingCode(booking.code);
  if (venueId !== null) {
    const madeBy = ((await getDb().prepare("SELECT user_id FROM bookings WHERE id = ?").get(booking.id)) as { user_id: number | null } | undefined)?.user_id ?? null;
    const tooMany = await houseRuleRefusal({ venueId, phone: booking.phone, userId: madeBy, dates: [date], excluding: booking.id, online: true });
    if (tooMany) return refusal(tooMany);
  }
  if (preview === true) {
    const seen = await rescheduleBooking(booking.code, { date, start, preview: true }, "customer");
    if (!seen.ok) return refusal(seen);
    return NextResponse.json({ preview: { from: seen.from, to: seen.to, priceChange: seen.priceChange, money: seen.money } }, { headers: PRIVATE_ANSWER });
  }
  const result = await rescheduleBooking(booking.code, { date, start }, "customer");
  if (!result.ok) return refusal(result);
  await notifyRescheduled(result.booking, "customer", result.priceChange, booking, result.money.settles === "refund" ? result.money.refund : null);
  await tickOutbox();
  return NextResponse.json({ booking: result.booking, priceChange: result.priceChange, money: result.money }, { headers: PRIVATE_ANSWER });
}
