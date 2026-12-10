import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { accountBookings } from "@/lib/account-summary";

export const dynamic = "force-dynamic";

/**
 * The account's bookings (lib/store.ts `ACCOUNT_BOOKING`: its own, and those
 * made without an account under its proved address), with what My Booking
 * says of each one still to come, so the account page offers the same
 * (components/BookingPayment.tsx): whether the venue takes payment online,
 * the deposit that holds one held unpaid, and the last day it may move to
 * (lib/account-summary.ts `accountBookings`).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json(await accountBookings(user.id));
}
