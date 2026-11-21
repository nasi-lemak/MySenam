import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { isActivity } from "@/lib/activities";
import { priceGrid } from "@/lib/price-grid";
import { getCourt } from "@/lib/store";
import type { Sport } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * `?courtId&from=YYYY-MM-DD[&sport]` — what a customer pays for an hour on
 * that court on each of the seven days from `from`, public and member price,
 * holidays marked (lib/price-grid.ts). Read-only, for anybody on the venue's
 * staff: the desk sees the prices too.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const q = req.nextUrl.searchParams;
  const courtId = Number(q.get("courtId"));
  if (!Number.isInteger(courtId) || courtId <= 0) return NextResponse.json({ error: "courtId is required." }, { status: 400 });
  const court = await getCourt(courtId);
  if (!court) return NextResponse.json({ error: "Court not found." }, { status: 404 });
  const denied = denyVenue(admin, court.venueId);
  if (denied) return denied;
  const sport = q.get("sport");
  if (sport !== null && sport !== "" && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  const result = await priceGrid({ courtId, from: q.get("from") ?? "", ...(sport ? { sport: sport as Sport } : {}) });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ grid: result.grid }, { headers: { "Cache-Control": "no-store" } });
}
