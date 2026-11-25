import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { venueBookingUrl } from "@/lib/venue-link";
import { readTag } from "@/lib/booking-source";

export const dynamic = "force-dynamic";

/**
 * `?venueId` → the venue's own booking link, on its storefront domain if it has one, saying it is the venue's own
 * (`via=venue_link`); with `?tag`, the venue's campaign tag on it (lib/booking-source.ts `readTag`: anything that is
 * not one is dropped).
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const tag = readTag(req.nextUrl.searchParams.get("tag"));
  return NextResponse.json({ url: await venueBookingUrl(venueId, { tag }), tag });
}
