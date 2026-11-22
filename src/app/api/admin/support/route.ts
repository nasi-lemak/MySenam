import { NextRequest, NextResponse } from "next/server";
import { logAction } from "@/lib/activity";
import { requireAdmin, requireOwner } from "@/lib/admin-auth";
import { tickOutbox } from "@/lib/notify";
import {
  SUPPORT_STATUSES,
  listSupportCases,
  noteOnSupportCase,
  replyToSupportCase,
  setSupportStatus,
  supportCounts,
  supportEmail,
  supportRef,
  type SupportStatus,
} from "@/lib/support";

export const dynamic = "force-dynamic";

/** The platform owner's support queue: `?status=open|waiting|closed` (open by default), with how many are in each. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const denied = requireOwner(admin);
  if (denied) return denied;
  const asked = req.nextUrl.searchParams.get("status");
  const status: SupportStatus = SUPPORT_STATUSES.includes(asked as SupportStatus) ? (asked as SupportStatus) : "open";
  return NextResponse.json({ status, cases: await listSupportCases(status), counts: await supportCounts(), replyTo: supportEmail() !== null });
}

/**
 * The platform owner on one case: `{ id, action: "reply", text, close? }` emails the person (through the outbox);
 * `{ id, action: "note", text }` keeps an internal note; `{ id, action: "status", status }` closes, reopens or marks waiting.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const denied = requireOwner(admin);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = Number(body?.id);
  if (!body || !Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Which case?" }, { status: 400 });
  const author = { id: admin.id, name: admin.name };
  const done =
    body.action === "reply"
      ? await replyToSupportCase(id, author, body.text, body.close === true)
      : body.action === "note"
        ? await noteOnSupportCase(id, author, body.text)
        : body.action === "status"
          ? await setSupportStatus(id, body.status)
          : null;
  if (!done) return NextResponse.json({ error: "Reply, note or status?" }, { status: 400 });
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code }, { status: done.status });
  // Who did what to which case; never what was written.
  await logAction(admin, { venueId: null, action: `support.${String(body.action)}`, detail: `${supportRef(id)}${body.action === "status" ? ` → ${done.case.status}` : ""}` });
  if (body.action === "reply") await tickOutbox();
  return NextResponse.json({ ok: true, case: done.case });
}
