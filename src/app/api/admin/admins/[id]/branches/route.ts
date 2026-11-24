import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { readJsonObject } from "@/lib/api";
import { addBranch, removeBranch } from "@/lib/staff-accounts";

export const dynamic = "force-dynamic";

/**
 * The branches a member of staff works at, each with its role (lib/staff-accounts.ts, ADR 0092): the platform owner's
 * and a business manager's, under *Branches & staff*. Front desk is refused before this (`MANAGER_ONLY`), a branch
 * manager inside.
 */

function idOf(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function read(req: NextRequest, params: Promise<{ id: string }>) {
  const adminId = idOf((await params).id);
  if (adminId === null) return NextResponse.json({ error: "Invalid admin id." }, { status: 400 });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  if (!Number.isInteger(body.venueId) || (body.venueId as number) <= 0) return NextResponse.json({ error: "Invalid venueId." }, { status: 400 });
  return { adminId, venueId: body.venueId as number, role: body.role };
}

/** `{ venueId, role: "manager" | "desk" }`: another branch of the same business for this account, with its role there (`staff.branch_added`). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const asked = await read(req, params);
  if (asked instanceof NextResponse) return asked;
  if (asked.role !== "manager" && asked.role !== "desk") return NextResponse.json({ error: "A manager or front desk." }, { status: 400 });
  const done = await addBranch(admin, asked.adminId, asked.venueId, asked.role);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json({ ok: true }, { status: 201 });
}

/** `{ venueId }`: take that branch off the account, from its next request (`staff.branch_removed`); not its last one. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const asked = await read(req, params);
  if (asked instanceof NextResponse) return asked;
  const done = await removeBranch(admin, asked.adminId, asked.venueId);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json({ ok: true });
}
