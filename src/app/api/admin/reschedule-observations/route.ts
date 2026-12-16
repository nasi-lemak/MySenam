import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin, roleAt } from "@/lib/admin-auth";
import { rescheduleObservations } from "@/lib/reschedule-observations";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  if (roleAt(admin, venueId) !== "manager") return NextResponse.json({ error: "Ask a manager.", code: "MANAGER_ONLY" }, { status: 403 });
  return NextResponse.json({ observations: await rescheduleObservations(venueId) }, { headers: { "Cache-Control": "private, no-store" } });
}
