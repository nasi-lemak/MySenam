import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "./auth";
import { checkBookingLink } from "./booking-access";
import { BOOKING_LINK_HEADER, PRIVATE_ANSWER } from "./booking-phone";
import { getDb } from "./db";
import { accountHasBooking } from "./store";
import type { Booking } from "./types";

/**
 * Code and phone are a lookup hint, not permission to manage a booking (S38): only the booking's own signed link (its
 * token in the body, or in `X-Booking-Link`) or the signed-in account it is on may see it whole or change it. Every
 * customer route that takes a code and phone asks this before it reads or changes the booking.
 */
export async function mayManageBooking(req: NextRequest, booking: Booking, token?: unknown): Promise<boolean> {
  const proof = typeof token === "string" && token !== "" ? token : req.headers.get(BOOKING_LINK_HEADER);
  if (typeof proof === "string" && proof.length <= 100 && checkBookingLink(booking.code, proof) === "ok") return true;
  const user = await getSessionUser(req);
  return user !== null && (await accountHasBooking(user.id, booking.id));
}

/**
 * The same for a weekly series named by its code and phone (`POST /api/bookings/cancel-series`): the signed link of any of
 * its bookings (a series' messages link to its first), or the signed-in account one of them is on. True where the code and
 * phone find no booking, so the route answers as it always has (`SERIES_NOT_FOUND`), the same for a guess as for a stranger.
 */
export async function mayManageSeries(req: NextRequest, seriesCode: string, phone: string, token?: unknown): Promise<boolean> {
  const rows = (await getDb()
    .prepare("SELECT id, code FROM bookings WHERE UPPER(series_code) = UPPER(?) AND phone_key = phone_key(?) ORDER BY id LIMIT 200")
    .all(seriesCode.trim(), phone.trim())) as { id: number; code: string }[];
  if (rows.length === 0) return true;
  const proof = typeof token === "string" && token !== "" ? token : req.headers.get(BOOKING_LINK_HEADER);
  if (typeof proof === "string" && proof.length <= 100 && rows.some((r) => checkBookingLink(r.code, proof) === "ok")) return true;
  const user = await getSessionUser(req);
  if (user === null) return false;
  for (const r of rows) if (await accountHasBooking(user.id, Number(r.id))) return true;
  return false;
}

/** The answer to a code and phone without the link or the account: what to do, never the booking. */
export function managementRequired(): NextResponse {
  return NextResponse.json(
    { error: "Open your signed booking link or sign in to manage this booking.", code: "BOOKING_MANAGEMENT_REQUIRED" },
    { status: 403, headers: PRIVATE_ANSWER }
  );
}
