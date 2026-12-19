import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { bookingPhone, PRIVATE_ANSWER } from "@/lib/booking-phone";
import { rateLimit } from "@/lib/rate-limit";
import { mayManageBooking, managementRequired } from "@/lib/booking-management";
import { accountHasBooking, bookAgainLink, findBooking } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * `?code` (signed in, one's own booking; or with the booking's phone in
 * `X-Booking-Phone`, lib/booking-phone.ts) → `{ url }`: the
 * venue page with the same court and hours picked on the next day they are
 * free.
 */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code") ?? "";
  const phone = bookingPhone(req);
  if (!code) return NextResponse.json({ error: "code is required." }, { status: 400 });
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;

  let mine = false;
  if (phone) {
    const booking = await findBooking(code, phone);
    if (booking && !(await mayManageBooking(req, booking))) return managementRequired();
    mine = booking !== null;
  }
  else {
    const user = await getSessionUser(req);
    // Every booking the account lists as its own (`ACCOUNT_BOOKING`), as cancelling from the account does.
    const row = user ? ((await getDb().prepare("SELECT id FROM bookings WHERE UPPER(code) = UPPER(?)").get(code.trim())) as { id: number } | undefined) : undefined;
    mine = !!user && !!row && (await accountHasBooking(user.id, row.id));
  }
  if (!mine)
    return NextResponse.json({ error: "Booking not found. Check the code and phone number.", code: "BOOKING_NOT_FOUND_CODE" }, { status: 404 });
  const url = await bookAgainLink(code);
  if (!url) return NextResponse.json({ error: "Booking not found.", code: "BOOKING_NOT_FOUND" }, { status: 404 });
  return NextResponse.json({ url }, { headers: PRIVATE_ANSWER });
}
