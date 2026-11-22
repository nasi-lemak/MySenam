import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { emergencyContactFor, removeEmergencyContact, setEmergencyContact } from "@/lib/emergency-contacts";
import type { ParticipantRefusal } from "@/lib/participants";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const refused = (r: ParticipantRefusal) => NextResponse.json({ error: r.error, code: r.code, ...(r.vars ? { vars: r.vars } : {}) }, { status: r.status });

/**
 * The one emergency contact a guardian gives for somebody they manage (lib/emergency-contacts.ts;
 * docs/features/programmes.md#an-emergency-contact-for-a-child). `?id=` the participant: the contact, or null. Only for an account
 * that manages them now; never a venue's, a coach's or the participant's own login.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const found = await emergencyContactFor(user.id, req.nextUrl.searchParams.get("id"));
  if (!found.ok) return refused(found);
  return NextResponse.json({ contact: found.contact }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * `{ action: "set", id, name, phone, relationship }` gives or changes it (anything else sent, a note or a condition, is refused,
 * never stored); `{ action: "remove", id }` deletes it.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const limited = await rateLimit(req, "booking", "emergency-contact");
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { action, id, ...fields } = body;
  if (action === "remove") {
    const done = await removeEmergencyContact(user, id);
    if (!done.ok) return refused(done);
    return NextResponse.json({ ok: true, removed: done.removed });
  }
  if (action === "set") {
    const done = await setEmergencyContact(user, id, fields);
    if (!done.ok) return refused(done);
    return NextResponse.json({ contact: done.contact });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
