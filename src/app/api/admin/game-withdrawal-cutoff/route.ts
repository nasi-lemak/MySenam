import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin, roleAt } from "@/lib/admin-auth";
import { logFromRequest } from "@/lib/activity";
import { GAME_WITHDRAWAL_CUTOFF_ACTIVE } from "@/lib/game-settings-ready";
import { parseGameWithdrawalPreference, setVenueGameWithdrawalPreference, venueGameWithdrawalPreference } from "@/lib/game-withdrawal-cutoff";

export const dynamic = "force-dynamic";

async function venueOf(req: NextRequest, raw: unknown, admin: Exclude<Awaited<ReturnType<typeof requireAdmin>>, NextResponse>) {
  const venueId = Number(raw);
  if (!Number.isSafeInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  if (roleAt(admin, venueId) !== "manager") return NextResponse.json({ error: "Ask a manager.", code: "MANAGER_ONLY" }, { status: 403 });
  return venueId;
}

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = await venueOf(req, req.nextUrl.searchParams.get("venueId"), admin);
  if (venueId instanceof NextResponse) return venueId;
  const policy = await venueGameWithdrawalPreference(venueId);
  return policy ? NextResponse.json({ policy, active: GAME_WITHDRAWAL_CUTOFF_ACTIVE }, { headers: { "Cache-Control": "private, no-store" } })
    : NextResponse.json({ error: "Venue not found." }, { status: 404 });
}

export async function POST(req: NextRequest) {
  // Staff sign-in is checked before the body is read.
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const venueId = await venueOf(req, body.venueId, admin);
  if (venueId instanceof NextResponse) return venueId;
  const policy = parseGameWithdrawalPreference(body);
  if (!policy) return NextResponse.json({ error: "Choose no cutoff or a whole number of minutes from 15 to 10080." }, { status: 400 });
  if (!(await setVenueGameWithdrawalPreference(venueId, policy))) return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  await logFromRequest(req, { venueId, action: "settings.changed", detail: "Proposed game withdrawal cutoff (inactive): " + (policy.cutoffMinutes ?? "none") });
  return NextResponse.json({ policy: await venueGameWithdrawalPreference(venueId), active: GAME_WITHDRAWAL_CUTOFF_ACTIVE });
}
