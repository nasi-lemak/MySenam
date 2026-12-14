import { NextRequest, NextResponse } from "next/server";
import { groupPlan } from "@/lib/group-plans";
import { groupPlanCalendarDetails } from "@/lib/group-plan-court";
import { groupPlanGoogleCalendar, groupPlanIcs } from "@/lib/group-plan-calendar";
import { storefrontForRequest } from "@/lib/storefront";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const plan = await groupPlan(id, null);
  const details = plan && await groupPlanCalendarDetails(plan, (await storefrontForRequest(req))?.venueIds);
  if (!plan || !details) return NextResponse.json({ error: "No upcoming confirmed session." }, { status: 404, headers });
  const format = req.nextUrl.searchParams.get("format");
  if (format === "google") return NextResponse.redirect(groupPlanGoogleCalendar(details), { status: 303, headers });
  if (format !== null && format !== "ics") return NextResponse.json({ error: "Unknown format." }, { status: 400, headers });
  return new Response(groupPlanIcs(id, details, new Date(), plan.revision), { headers: {
    ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="mysenam-group-session.ics"',
  } });
}
