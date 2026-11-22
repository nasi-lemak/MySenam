import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { decideFreeze, freezeRequestById } from "@/lib/membership-freezes";
import { membershipById } from "@/lib/store";
import { tickOutbox } from "@/lib/notify";

export const dynamic = "force-dynamic";

/**
 * `{ decision: "approve" | "decline", reason? }` (managers; lib/roles.ts): decide a member's request to freeze their
 * membership. Approving applies the suspension for the days asked, as *Suspend* does (bookings flagged, the holder emailed,
 * its end moved where its plan says); declining needs a `reason`, which the member is told. `FRZ_CLOSED` once decided or
 * withdrawn; `FRZ_PAST` where its first day has passed. Another venue's request is not found.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const id = Number((await params).id);
  const request = Number.isInteger(id) && id > 0 ? await freezeRequestById(id) : null;
  if (!request) return NextResponse.json({ error: "Request not found.", code: "FRZ_NOT_FOUND" }, { status: 404 });
  const denied = denyVenue(admin, request.venueId);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { decision?: unknown; reason?: unknown } | null;
  const done = await decideFreeze({ id: admin.id, name: admin.name }, id, body ?? {});
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code, vars: done.vars }, { status: done.status });
  await tickOutbox();
  return NextResponse.json({ request: done.request, flagged: done.flagged, membership: await membershipById(request.membershipId) });
}
