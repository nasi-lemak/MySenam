import { NextRequest, NextResponse } from "next/server";
import { denyVenue, isOwner, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject } from "@/lib/api";
import { logAction } from "@/lib/activity";
import { bringBackCourt, retireCourt, retiredCourts, retirementBlockers } from "@/lib/court-retirement";
import { getCourt } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Retiring a court (ADR 0118). `GET ?venueId=`: the venue's retired courts, for Courts & rates. `GET ?courtId=`: what
 * keeps that court from being retired now (bookings not over, class sessions, holds, matches, events, event blocks,
 * links), each with its code or name and date. Front desk may read both.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const courtParam = req.nextUrl.searchParams.get("courtId");
  if (courtParam !== null) {
    const court = await getCourt(Number(courtParam));
    if (!court) return NextResponse.json({ error: "Court not found." }, { status: 404 });
    const denied = denyVenue(admin, court.venueId);
    if (denied) return denied;
    return NextResponse.json({ court, blockers: await retirementBlockers(court.id) }, { headers: { "Cache-Control": "no-store" } });
  }
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "Which venue?" }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  return NextResponse.json({ retired: await retiredCourts(venueId) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * `{ courtId, action: "retire" | "bringBack" }`. Retire: off sale from now, refused (`409 COURT_IN_USE`, with `blockers`)
 * while anything customers or an event depend on is on it; nothing is cancelled or moved for it. Bring back: on sale
 * again (`409 COURT_CAP` past the courts a venue may have itself). A manager's (`MANAGER_ONLY`); logged.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const courtId = Number(body.courtId);
  if (!Number.isInteger(courtId) || courtId <= 0) return NextResponse.json({ error: "Which court?" }, { status: 400 });
  if (body.action !== "retire" && body.action !== "bringBack")
    return NextResponse.json({ error: "action is retire or bringBack." }, { status: 400 });
  const court = await getCourt(courtId);
  if (!court) return NextResponse.json({ error: "Court not found.", code: "COURT_NOT_FOUND" }, { status: 404 });
  const denied = denyVenue(admin, court.venueId);
  if (denied) return denied;
  if (body.action === "retire") {
    const result = await retireCourt(courtId);
    if (!result.ok) return NextResponse.json(result, { status: result.code === "COURT_NOT_FOUND" ? 404 : 409 });
    await logAction(admin, {
      venueId: court.venueId,
      action: "court.retired",
      detail: `${court.name} (#${court.id}): retired, off sale from now; its bookings and history are kept`,
    });
    return NextResponse.json(result);
  }
  const result = await bringBackCourt(courtId, { owner: isOwner(admin) });
  if (!result.ok) return NextResponse.json(result, { status: result.code === "COURT_NOT_FOUND" ? 404 : 409 });
  await logAction(admin, { venueId: court.venueId, action: "court.brought_back", detail: `${court.name} (#${court.id}): on sale again` });
  return NextResponse.json(result);
}
