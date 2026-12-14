import { NextRequest, NextResponse } from "next/server";
import { refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { bookingPhone, PRIVATE_ANSWER } from "@/lib/booking-phone";
import { rateLimit } from "@/lib/rate-limit";
import { mayManageBooking, managementRequired } from "@/lib/booking-management";
import { isRenewal, renewalFor } from "@/lib/series-renewal";
import { findBooking, quoteFor } from "@/lib/store";
import { addDays } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * `?code` (a booking of a weekly series), with the number it was booked with in `X-Booking-Phone` (lib/booking-phone.ts) → `{renewal, prices}`: what renewing the series
 * would book (lib/series-renewal.ts `renewalFor`: the court, weekday, start and length, from `from`, `weeks` weeks by default and at
 * most `maxWeeks`) and each of those weeks' price at today's rates (`prices`, `null` for a week the court's rules would not take),
 * or why it is not offered (`RENEW_NOT_FOUND`, `RENEW_CANCELLED`, `RENEW_DONE`, `RENEW_NOT_YET`, `RENEW_TOO_LATE`). Advisory: the
 * renewal itself is `POST /api/bookings` with `{renews, phone, weeks}`, which books what is free then and says what was skipped.
 */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code") ?? "";
  const phone = bookingPhone(req) ?? "";
  if (!code.trim() || !phone.trim()) return NextResponse.json({ error: "code and phone are required." }, { status: 400 });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const booking = await findBooking(code, phone);
  if (booking && !(await mayManageBooking(req, booking))) return managementRequired();
  const plan = await renewalFor(code, phone);
  if (!isRenewal(plan)) return refusal(plan, plan.code === "RENEW_NOT_FOUND" ? 404 : 409);
  const user = await getSessionUser(req);
  const prices: (number | null)[] = [];
  for (let w = 0; w < plan.maxWeeks; w++) {
    const q = await quoteFor({
      courtId: plan.courtId,
      sport: plan.sport,
      date: addDays(plan.from, 7 * w),
      start: plan.startMin,
      ...(plan.games !== null ? { games: plan.games } : { end: plan.endMin }),
      phone: plan.phone,
      players: plan.players,
      userId: user?.id ?? null,
      by: "customer",
      ...(plan.participantIds.length > 0 ? { people: { participants: plan.participantIds.map((id) => ({ id })), customerTakesPart: plan.customerTakesPart } } : {}),
    });
    prices.push(q.ok && q.allowed ? q.quote.total : null);
  }
  return NextResponse.json(
    {
      renewal: {
        seriesCode: plan.seriesCode,
        code: plan.code,
        lastDate: plan.lastDate,
        from: plan.from,
        weeks: plan.weeks,
        maxWeeks: plan.maxWeeks,
        venueName: plan.venueName,
        courtName: plan.courtName,
        startMin: plan.startMin,
        endMin: plan.endMin,
      },
      prices,
    },
    { headers: PRIVATE_ANSWER }
  );
}
