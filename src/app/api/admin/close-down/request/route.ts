import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { jsonObject } from "@/lib/api";
import { logAction } from "@/lib/activity";
import { requestCloseDown, withdrawCloseRequest } from "@/lib/venue-closedown";

export const dynamic = "force-dynamic";

/**
 * `{ venueId, note? }` — a venue's manager asks the platform owner to close it for good (ADR 0093). Nothing changes for customers:
 * the request is shown to the platform owner, who is emailed and starts the close-down. Managers only (`MANAGER_ONLY`); logged.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  let body: Record<string, unknown>;
  try {
    body = await jsonObject(req);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const venueId = Number(body.venueId);
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "Which venue?" }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const note = typeof body.note === "string" ? body.note : "";
  const result = await requestCloseDown(venueId, note, admin);
  if (!result.ok) {
    const { status, ...rest } = result;
    return NextResponse.json(rest, { status: status ?? 409 });
  }
  await logAction(admin, { venueId, action: "venue.close_requested", detail: note.trim().slice(0, 300) || null });
  return NextResponse.json(result, { status: 201 });
}

/** `?venueId=` — the manager takes the request back, while no close-down has been started. Logged. */
export async function DELETE(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "Which venue?" }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const result = await withdrawCloseRequest(venueId);
  if (!result.ok) {
    const { status, ...rest } = result;
    return NextResponse.json(rest, { status: status ?? 409 });
  }
  await logAction(admin, { venueId, action: "venue.close_request_withdrawn" });
  return NextResponse.json({ ok: true });
}
