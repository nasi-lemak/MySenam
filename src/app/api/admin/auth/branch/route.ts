import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, chooseBranch, requireAdmin } from "@/lib/admin-auth";
import { readJsonObject } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * `{ venueId }`: the branch this session works at, for an account that works at several (ADR 0092). One of the
 * account's branches as they are now, kept for the session; every request is then read at that branch, with the role
 * held there. Answers `{ admin }` as it now is; `403` for a branch that is not theirs.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const token = req.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  // An AI assistant acting for somebody is connected to one venue already; there is no session to choose for.
  if (!token) return NextResponse.json({ error: "Only a signed-in session chooses a branch." }, { status: 400 });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  if (!Number.isInteger(body.venueId) || (body.venueId as number) <= 0) return NextResponse.json({ error: "Invalid venueId." }, { status: 400 });
  const chosen = await chooseBranch(token, body.venueId as number);
  if (!chosen) return NextResponse.json({ error: "You do not work at that branch." }, { status: 403 });
  return NextResponse.json({ admin: chosen });
}
