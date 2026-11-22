import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { freezeQueue } from "@/lib/membership-freezes";

export const dynamic = "force-dynamic";

/**
 * `?venueId` → `{open, recent}`: members' requests to freeze their membership at this venue, those waiting oldest first, and
 * those decided or withdrawn in the past 30 days (lib/membership-freezes.ts). The desk reads them; deciding is a manager's.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  return NextResponse.json(await freezeQueue(venueId), { headers: { "Cache-Control": "no-store" } });
}
