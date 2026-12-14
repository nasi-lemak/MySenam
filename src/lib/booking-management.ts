import type { NextRequest } from "next/server";
import { getSessionUser } from "./auth";
import { checkBookingLink } from "./booking-access";
import { accountHasBooking } from "./store";
import type { Booking } from "./types";

/** Code and phone are a lookup hint, not permission to manage a booking. */
export async function mayManageBooking(req: NextRequest, booking: Booking, token: unknown): Promise<boolean> {
  if (typeof token === "string" && token.length <= 100 && checkBookingLink(booking.code, token) === "ok") return true;
  const user = await getSessionUser(req);
  return user !== null && await accountHasBooking(user.id, booking.id);
}
