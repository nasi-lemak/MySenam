import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin, roleAt } from "@/lib/admin-auth";
import { logFromRequest } from "@/lib/activity";
import { parseReschedulePolicy, setVenueReschedulePolicy, venueReschedulePolicy } from "@/lib/reschedule-policy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  return NextResponse.json({ policy: await venueReschedulePolicy(venueId) });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const venueId = Number(body.venueId);
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  if (roleAt(admin, venueId) !== "manager") return NextResponse.json({ error: "Ask a manager.", code: "MANAGER_ONLY" }, { status: 403 });
  const policy = parseReschedulePolicy(body);
  if (!policy) return NextResponse.json({ error: "Changes: 0–20 or null; postponement: 0–365 days or null; notice: 0–168 hours or null; fee: 0–100000 minor units and 0–20 free changes." }, { status: 400 });
  await setVenueReschedulePolicy(venueId, policy);
  const saved = await venueReschedulePolicy(venueId);
  await logFromRequest(req, { venueId, action: "settings.changed", detail: "Customer rescheduling for new bookings: " + (policy.maxCustomerChanges ?? "unlimited") + " changes, " + (policy.maxPostponementDays ?? "unlimited") + " days from original date; minimum notice: " + (saved.minNoticeHours ?? "same as cancellation") + "; restrict promotional moves: " + (saved.keepPromoWindow ? "yes" : "no") + "; counter fee minor units: " + (saved.feeCents ?? 0) + "; free changes: " + (saved.freeChanges ?? 0) });
  return NextResponse.json({ policy: saved });
}
