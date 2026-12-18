import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin, roleAt } from "@/lib/admin-auth";
import { logFromRequest } from "@/lib/activity";
import { parseGamePaymentPolicy, setVenueGamePaymentPolicy, venueGamePaymentPolicy } from "@/lib/game-payment-policy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  if (roleAt(admin, venueId) !== "manager") return NextResponse.json({ error: "Ask a manager.", code: "MANAGER_ONLY" }, { status: 403 });
  const policy = await venueGamePaymentPolicy(venueId);
  return policy ? NextResponse.json({ policy }) : NextResponse.json({ error: "Venue not found." }, { status: 404 });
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
  const policy = parseGamePaymentPolicy(body);
  if (!policy) return NextResponse.json({ error: "Choose valid paid game settings and a deposit percentage from 0 to 99." }, { status: 400 });
  if (!(await setVenueGamePaymentPolicy(venueId, policy))) return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  await logFromRequest(req, { venueId, action: "settings.changed", detail: "New paid games: " + (policy.allowPaidGames ? "allowed" : "disabled") + "; online payment availability required: " + (policy.requireOnlinePayments ? "yes" : "no") + "; host deposit percent: " + policy.minHostDepositPercent });
  return NextResponse.json({ policy: await venueGamePaymentPolicy(venueId) });
}
