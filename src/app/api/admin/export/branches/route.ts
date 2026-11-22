import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { BRANCH_EXPORTS, branchesCsv, branchesToReport } from "@/lib/business-reports";
import { isValidDateString } from "@/lib/time";

export const dynamic = "force-dynamic";

const MAX_DAYS = 400;

/**
 * `?from&to&kind=bookings|payments|journal|summary[&businessId]` → one CSV of that kind for every branch of a
 * business, with a `Branch` column (lib/business-reports.ts `branchesCsv`). Who may: as `GET /api/admin/reports/branches`.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const p = req.nextUrl.searchParams;
  const from = p.get("from") ?? "";
  const to = p.get("to") ?? "";
  const kind = BRANCH_EXPORTS.find((k) => k === p.get("kind")) ?? "bookings";
  const rawBusiness = p.get("businessId");
  const asked = rawBusiness === null || rawBusiness === "" ? null : Number(rawBusiness);
  if (asked !== null && (!Number.isInteger(asked) || asked <= 0))
    return NextResponse.json({ error: "businessId must be a business's id." }, { status: 400 });
  if (!isValidDateString(from) || !isValidDateString(to) || to < from)
    return NextResponse.json({ error: "from and to must be YYYY-MM-DD, in order." }, { status: 400 });
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1 > MAX_DAYS)
    return NextResponse.json({ error: `An export can cover at most ${MAX_DAYS} days.` }, { status: 400 });

  const reach = await branchesToReport(admin, asked);
  if (!reach.ok) return NextResponse.json({ error: reach.error }, { status: reach.status });
  const { business } = reach;
  const csv = await branchesCsv(kind, business, from, to);
  // Customers' names and numbers left the building: in each branch's own log, where its managers read it.
  for (const b of business.branches)
    await logAction(admin, { venueId: b.id, action: "export", detail: `${kind}, all branches of ${business.name}, ${from} to ${to}` });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kind}-business-${business.id}-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
