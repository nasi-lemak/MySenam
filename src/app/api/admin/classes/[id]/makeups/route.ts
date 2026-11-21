import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { refusal } from "@/lib/api";
import { setClassMakeups } from "@/lib/class-makeups";
import { getClass } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * `{ days }`: a manager offers make-ups for an absence told in advance on a weekly class (1 to 365 days after the missed session), or
 * turns them off (`days: null`), on every session of its series (lib/class-makeups.ts; docs/features/programmes.md#make-ups). Front
 * desk is turned away (lib/roles.ts `MANAGER_ONLY`). In the activity log.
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
  if (!body || !("days" in body)) return NextResponse.json({ error: "days is required (a number, or null for none)." }, { status: 400 });
  const done = await setClassMakeups(classId, body.days);
  if (!done.ok) return refusal(done, 409);
  await logAction(admin, {
    venueId: session.venueId,
    action: "class.makeups",
    detail: `${session.name}: ${done.days === null ? "make-ups off" : `make-ups for ${done.days} days after a missed session`} (${done.sessions} sessions)`,
  });
  return NextResponse.json({ days: done.days, sessions: done.sessions });
}
