import { NextRequest, NextResponse } from "next/server";
import { logAction } from "@/lib/activity";
import { canAccessVenue, isOwner, requireAdmin } from "@/lib/admin-auth";
import { tickOutbox } from "@/lib/notify";
import { rateLimitSubject } from "@/lib/rate-limit";
import { createSupportCase } from "@/lib/support";

export const dynamic = "force-dynamic";

/**
 * `{ venueId?, topic, bookingCode?, message }`: *Contact MySenam* from the dashboard, by a venue's staff, front desk
 * included (lib/support.ts). The case is marked as from that venue and member of staff, and replies go to the account's
 * own address. `venueId` may be left out by somebody who works at one venue only.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (isOwner(admin))
    return NextResponse.json({ error: "The platform owner answers support cases; this is for a venue's staff.", code: "SUPPORT_OWNER" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const venues = admin.venueIds ?? [];
  const venueId = body.venueId === undefined || body.venueId === null ? (venues.length === 1 ? venues[0] : null) : Number(body.venueId);
  if (venueId === null || !Number.isInteger(venueId)) return NextResponse.json({ error: "Say which venue it is about.", code: "SUPPORT_VENUE" }, { status: 400 });
  if (!canAccessVenue(admin, venueId)) return NextResponse.json({ error: "You do not manage that venue." }, { status: 403 });
  const tooMany = await rateLimitSubject("supportCaseEmail", admin.email);
  if (tooMany) return tooMany;
  const done = await createSupportCase(body, {
    locale: admin.locale ?? undefined,
    staff: { adminId: admin.id, name: admin.name, email: admin.email, venueId },
  });
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code }, { status: 400 });
  // In the venue's activity log by its number; what was written stays with the case.
  await logAction(admin, { venueId, action: "support.contacted", detail: done.case.ref });
  await tickOutbox();
  return NextResponse.json({ ok: true, ref: done.case.ref }, { status: 201 });
}
