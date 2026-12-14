import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { branchesToReport, businessReport } from "@/lib/business-reports";
import { isValidDateString } from "@/lib/time";

export const dynamic = "force-dynamic";

/** The longest period a report may cover, as for one branch. */
const MAX_DAYS = 400;

/**
 * `?from&to[&businessId]` → every branch of a business side by side, and their total (lib/business-reports.ts,
 * docs/features/reporting.md#all-branches-at-once). A business manager's own business; the platform owner names one.
 * Branch staff are refused.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  const params = req.nextUrl.searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const rawBusiness = params.get("businessId");
  const asked = rawBusiness === null || rawBusiness === "" ? null : Number(rawBusiness);
  if (asked !== null && (!Number.isInteger(asked) || asked <= 0))
    return NextResponse.json({ error: "businessId must be a business's id." }, { status: 400 });
  if (!isValidDateString(from) || !isValidDateString(to))
    return NextResponse.json({ error: "from and to must be YYYY-MM-DD." }, { status: 400 });
  if (to < from) return NextResponse.json({ error: "The period ends before it starts." }, { status: 400 });
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_DAYS) return NextResponse.json({ error: `A report can cover at most ${MAX_DAYS} days.` }, { status: 400 });

  const reach = await branchesToReport(admin, asked);
  if (!reach.ok) return NextResponse.json({ error: reach.error }, { status: reach.status });
  return NextResponse.json({ report: await businessReport(reach.business, from, to, { extended: false }) });
}
