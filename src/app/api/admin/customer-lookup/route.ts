import { NextRequest, NextResponse } from "next/server";
import { bookingPhone, PRIVATE_ANSWER } from "@/lib/booking-phone";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { knownCustomers } from "@/lib/counter-lookup";
import { rateLimitSubject } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * `?venueId=&` with `X-Booking-Phone`: the counter form's lookup (lib/counter-lookup.ts): this
 * venue's own customers on a number beginning with what staff typed (at least
 * six digits), latest first, each with the venue's note, strikes and waiver.
 * Only a venue this member of staff works at, never the marketplace's customer
 * table (ADR 0057); every lookup is counted against the staff account
 * (`counterLookup`, 240 an hour). Front desk and managers.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  const phone = bookingPhone(req) ?? "";
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  if (phone.replace(/\D/g, "").length < 6 || phone.length > 30) return NextResponse.json({ customers: [] }, { headers: PRIVATE_ANSWER });
  const limited = await rateLimitSubject("counterLookup", `admin:${admin.id}`);
  if (limited) return limited;
  return NextResponse.json({ customers: await knownCustomers(venueId, phone) }, { headers: PRIVATE_ANSWER });
}
