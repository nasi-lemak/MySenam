import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireOwner } from "@/lib/admin-auth";
import { isMarketplace } from "@/lib/mode";
import { SALES_COUNT_DAYS_SHOWN, salesCounts } from "@/lib/venue-sales-counts";

export const dynamic = "force-dynamic";

/** The platform owner: the venue sales pages' daily totals for the last 30 days, by event and subject and by day (ADR 0100). Counts only; a marketplace's alone. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const denied = requireOwner(admin);
  if (denied) return denied;
  // Only a marketplace has the sales pages, so only a marketplace has anything to show.
  if (!isMarketplace()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ...(await salesCounts()), daysShown: SALES_COUNT_DAYS_SHOWN });
}
