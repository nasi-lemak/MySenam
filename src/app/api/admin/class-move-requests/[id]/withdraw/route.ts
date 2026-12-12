import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { withdrawMoveRequest } from "@/lib/class-move-requests";

export const dynamic = "force-dynamic";

/**
 * Withdraw a front-desk request to move a class while it waits for a manager (lib/class-move-requests.ts `withdrawMoveRequest`, ADR 0045): the member of
 * staff who asked, at their venue, or a manager of the venue. 200 `{ request }` with the request closed as `withdrawn`; nothing moves and nobody is told.
 * 403 `CLS3_REQ_NOT_YOURS` for another front desk, 404 for a request at a venue the account does not reach, 409 `CLS3_REQ_DECIDED` once it is approved,
 * declined, expired or closed (an approval at the same moment wins or loses whole). Logged `class.move_withdrawn`.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const { id } = await params;
  const requestId = Number(id);
  if (!Number.isInteger(requestId) || requestId <= 0) return NextResponse.json({ error: "Invalid request id." }, { status: 400 });
  const done = await withdrawMoveRequest(admin, requestId);
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code, vars: done.vars }, { status: done.status });
  return NextResponse.json({ request: done.request });
}
