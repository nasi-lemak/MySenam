import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireOwner } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { makePersonas, personaState } from "@/lib/personas";

export const dynamic = "force-dynamic";

/** Whether this install may have test accounts (it holds invented data), and whether they exist. Owner-only. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const denied = requireOwner(admin);
  if (denied) return denied;
  return NextResponse.json(await personaState(), { headers: { "Cache-Control": "no-store" } });
}

/**
 * Make the test accounts, or give the ones already made a new password (lib/personas.ts). Owner-only, and refused on
 * any install that does not hold invented data. The answer carries the password, once: it is never cached or kept.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const denied = requireOwner(admin);
  if (denied) return denied;
  const result = await makePersonas({ adminId: admin.id });
  if (!result.ok) return NextResponse.json({ error: result.error, code: result.code }, { status: 409, headers: { "Cache-Control": "no-store" } });
  // Logged without the password: staff accounts were made, or every test account's password changed.
  await logAction(admin, {
    venueId: null,
    action: result.again ? "personas.renewed" : "personas.made",
    detail: `${result.accounts.length} test accounts${result.missed.length ? `; not made: ${result.missed.join("; ")}` : ""}`,
  });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
