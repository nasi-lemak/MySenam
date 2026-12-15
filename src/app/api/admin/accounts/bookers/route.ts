import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { logFromRequest } from "@/lib/activity";
import { addBooker, removeBooker } from "@/lib/accounts";

export const dynamic = "force-dynamic";

async function venueOf(req: NextRequest, raw: unknown) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(raw);
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  return denyVenue(admin, venueId) ?? venueId;
}

/** `{ venueId, accountId, name, phone }`: somebody who may charge their own bookings to the account (managers). */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const venueId = await venueOf(req, body.venueId);
  if (venueId instanceof NextResponse) return venueId;
  const accountId = Number(body.accountId);
  if (!Number.isInteger(accountId) || accountId <= 0) return NextResponse.json({ error: "accountId is required." }, { status: 400 });
  const done = await addBooker(venueId, accountId, body);
  if (!done.ok) return NextResponse.json(done, { status: 400 });
  await logFromRequest(req, { venueId, action: "account.changed", detail: `Account ${body.accountId}: ${String(body.name)} may book on it` });
  return NextResponse.json({ ok: true });
}

/** `{ venueId, accountId, phone }`: no longer (managers). */
export async function DELETE(req: NextRequest) {
  // The number in the body, never the address (B153): signed in and the venue's first, as every staff request.
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const venueId = await venueOf(req, body?.venueId);
  if (venueId instanceof NextResponse) return venueId;
  if (!body || typeof body.phone !== "string" || !body.phone.trim()) return NextResponse.json({ error: "phone is required." }, { status: 400 });
  const accountId = Number(body.accountId);
  if (!Number.isInteger(accountId) || accountId <= 0) return NextResponse.json({ error: "accountId is required." }, { status: 400 });
  if (!(await removeBooker(venueId, accountId, body.phone)))
    return NextResponse.json({ error: "That number is not on the account." }, { status: 404 });
  await logFromRequest(req, { venueId, action: "account.changed", detail: `Account ${accountId}: a number taken off` });
  return NextResponse.json({ ok: true });
}
