import type { NextRequest, NextResponse } from "next/server";
import { canAccessVenue, getActingStaff } from "./admin-auth";
import { rateLimit, rateLimitSubject } from "./rate-limit";

/**
 * The limit on making bookings (`POST /api/bookings`; docs/architecture/security.md#rate-limiting, B139).
 *
 * The venue's own staff, booking at their venue (a session that is valid, past the install's two-factor rule, and
 * reaches the venue booked, as the route decides who books as the counter), are counted per staff account
 * (`staffBooking`) and under a ceiling for the venue (`venueBooking`), never by the address: a counter's staff share one
 * connection, and its customers often book on the venue's own Wi-Fi. Everybody else (a customer, nobody signed in, a
 * forged or expired staff cookie, staff of another venue) keeps the per-address limit (`booking`), unchanged.
 */
export async function bookingRateLimit(req: NextRequest, venueId: number | undefined): Promise<NextResponse | null> {
  const staff = venueId === undefined ? null : await getActingStaff(req);
  if (!staff || venueId === undefined || !canAccessVenue(staff, venueId)) return rateLimit(req, "booking");
  return (await rateLimitSubject("staffBooking", `admin:${staff.id}`)) ?? (await rateLimitSubject("venueBooking", `venue:${venueId}`));
}
