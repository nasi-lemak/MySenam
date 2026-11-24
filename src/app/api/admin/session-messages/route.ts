import { NextRequest, NextResponse } from "next/server";
import { logAction } from "@/lib/activity";
import { denyVenue, isOwner, requireAdmin } from "@/lib/admin-auth";
import { jsonObject } from "@/lib/api";
import { sessionInfo, sessionLabel, staffViewer } from "@/lib/attendance";
import { refuse } from "@/lib/entitlements";
import { sendSessionMessage, sessionMessagesFor } from "@/lib/session-messages";
import { onlyText, sessionMessageRefusal, sessionRefOf } from "@/lib/session-message-routes";

export const dynamic = "force-dynamic";

/**
 * A message to everyone booked on one session, from the class's roster or the lesson's row (lib/session-messages.ts;
 * docs/features/programmes.md#a-message-to-everyone-booked-on-a-session). The venue's own staff, a manager or the front desk:
 *
 * - `GET ?kind=class|lesson&id` → `{ messages }`: the window (`state` early | open | closed | cancelled, `opensAt`, `closesAt` on the
 *   venue's clock), `left` of `limit`, whom a message now would reach (`reach`: email addresses, and bookings without one, listed in
 *   `notReachedPeople` with name and number to phone), and every message sent (`sent`: who, when, the text, how many it reached, and
 *   who it did not). Never an address.
 * - `POST { kind, id, text }` → `201 { message }`: sent by email through the outbox to everyone booked on it, in each one's language;
 *   recorded in the activity log (`session.messaged`), naming the session and the counts, never the text or a person. The platform's
 *   owners are refused (`SMSG_STAFF_ONLY`): only the venue's own staff send.
 */
async function sessionOf(req: NextRequest, kind: unknown, id: unknown) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return { error: admin };
  const ref = sessionRefOf(kind, id);
  if (!ref) return { error: NextResponse.json({ error: "kind (class or lesson) and id are required." }, { status: 400 }) };
  const info = await sessionInfo(ref);
  if (!info) return { error: sessionMessageRefusal(refuse("SMSG_NOT_FOUND")) };
  const denied = denyVenue(admin, info.venueId);
  if (denied) return { error: denied };
  return { admin, ref, info };
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const found = await sessionOf(req, p.get("kind"), p.get("id"));
  if (found.error) return found.error;
  const messages = await sessionMessagesFor(staffViewer(found.admin), found.ref);
  if ("ok" in messages) return sessionMessageRefusal(messages);
  return NextResponse.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await jsonObject(req);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const found = await sessionOf(req, body.kind, body.id);
  if (found.error) return found.error;
  if (isOwner(found.admin)) return sessionMessageRefusal(refuse("SMSG_STAFF_ONLY"));
  const extra = onlyText(body);
  if (extra) return sessionMessageRefusal(extra);
  const sent = await sendSessionMessage(staffViewer(found.admin), found.ref, { text: body.text });
  if (!sent.ok) return sessionMessageRefusal(sent);
  await logAction(found.admin, {
    venueId: found.info.venueId,
    action: "session.messaged",
    detail: `${sessionLabel(found.info)}: a message to everyone booked, by email to ${sent.message.reached}, ${sent.message.notReached} not reached`,
  });
  return NextResponse.json({ message: sent.message }, { status: 201 });
}
