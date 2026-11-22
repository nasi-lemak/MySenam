import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireOwner } from "@/lib/admin-auth";
import { QUIET_DAYS, platformOverview } from "@/lib/platform-overview";

export const dynamic = "force-dynamic";

/** The platform owner: every venue with its status, bookings made in 7 and 30 days, staff last seen, open support cases and flags. Counts only. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const denied = requireOwner(admin);
  if (denied) return denied;
  return NextResponse.json({ venues: await platformOverview(), quietDays: QUIET_DAYS });
}
