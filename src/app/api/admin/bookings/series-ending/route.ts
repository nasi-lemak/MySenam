import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { seriesEnding } from "@/lib/series-renewal";

export const dynamic = "force-dynamic";

/**
 * Weekly bookings at the venues this member of staff works at whose last week still booked is within the next two weeks, not
 * renewed or cancelled (lib/series-renewal.ts `seriesEnding`): each with its customer's name and number, and whether they are
 * emailed about it. Staff renew one with `POST /api/bookings` `{renews, phone, weeks}`, as the counter books.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json({ series: await seriesEnding(admin.venueIds) });
}
