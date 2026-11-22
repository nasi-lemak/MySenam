import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { refusal } from "@/lib/api";
import { setClassPlaceMoves } from "@/lib/class-place-moves";
import { getClass } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * `{ on }`: a manager lets customers move their own place to another session of a weekly class at the same price, before the
 * cutoff, or stops it, on every session of its series (lib/class-place-moves.ts; docs/features/programmes.md#moving-your-own-place-to-another-session).
 * Front desk is turned away (lib/roles.ts `MANAGER_ONLY`). In the activity log.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const classId = Number((await params).id);
  if (!Number.isInteger(classId) || classId <= 0) return NextResponse.json({ error: "Invalid class id." }, { status: 400 });
  const session = await getClass(classId);
  if (!session) return NextResponse.json({ error: "Class not found." }, { status: 404 });
  const denied = denyVenue(admin, session.venueId);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !("on" in body)) return NextResponse.json({ error: "on is required (true or false)." }, { status: 400 });
  const done = await setClassPlaceMoves(classId, body.on);
  if (!done.ok) return refusal(done, 409);
  await logAction(admin, {
    venueId: session.venueId,
    action: "class.place_moves",
    detail: `${session.name}: customers ${done.on ? "may" : "may not"} move their own place to another session (${done.sessions} sessions)`,
  });
  return NextResponse.json({ on: done.on, sessions: done.sessions });
}
