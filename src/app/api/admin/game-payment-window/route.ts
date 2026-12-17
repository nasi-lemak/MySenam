import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin, roleAt } from "@/lib/admin-auth";
import { logFromRequest } from "@/lib/activity";
import { GAME_SHARE_DEADLINES_READY, parseGamePaymentWindow, setVenueGamePaymentWindow, venueGamePaymentWindow } from "@/lib/game-payment-window";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  if (roleAt(admin, venueId) !== "manager") return NextResponse.json({ error: "Ask a manager.", code: "MANAGER_ONLY" }, { status: 403 });
  const policy = await venueGamePaymentWindow(venueId);
  return policy ? NextResponse.json({ policy, ready: GAME_SHARE_DEADLINES_READY }) : NextResponse.json({ error: "Venue not found." }, { status: 404 });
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
  const policy = parseGamePaymentWindow(body);
  if (!policy) return NextResponse.json({ error: "Choose no deadline or a whole number of minutes from 5 to 1440." }, { status: 400 });
  if (!(await setVenueGamePaymentWindow(venueId, policy))) return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  await logFromRequest(req, { venueId, action: "settings.changed", detail: "Future game share payment window: " + (policy.minutes ?? "none") + "; rollout ready: " + GAME_SHARE_DEADLINES_READY });
  return NextResponse.json({ policy: await venueGamePaymentWindow(venueId), ready: GAME_SHARE_DEADLINES_READY });
}
