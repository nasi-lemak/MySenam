import { NextRequest, NextResponse } from "next/server";
import { logAction } from "@/lib/activity";
import { jsonObject } from "@/lib/api";
import { sessionLabel, type Viewer } from "@/lib/attendance";
import { coachForToken } from "@/lib/coach-schedule";
import { rateLimit } from "@/lib/rate-limit";
import { sendSessionMessage, sessionMessagesFor } from "@/lib/session-messages";
import { onlyText, sessionMessageRefusal, sessionRefOf } from "@/lib/session-message-routes";

export const dynamic = "force-dynamic";

/**
 * A coach's message to everyone booked on a session of theirs, at the private link the venue gave them (lib/session-messages.ts):
 * a lesson of theirs, or a class they are the instructor of. Another coach's session is answered as not found, whoever's it is.
 *
 * - `GET ?id[&kind=lesson|class]` → `{ messages }` as the dashboard has it, but counts only: how many it reached and did not,
 *   never a recipient's address, number or name.
 * - `POST { id, kind?, text }` → `201 { message }`, the same rules as from the roster (the window, three per session). Recorded in
 *   the venue's activity log under the coach's name, at their own link.
 */
async function coachOf(req: NextRequest, params: Promise<{ token: string }>) {
  const limited = await rateLimit(req, "official", "coach-session-message");
  if (limited) return { error: limited };
  const found = await coachForToken((await params).token);
  if (!found || !found.coach.active) return { error: NextResponse.json({ error: "This link is no longer in use." }, { status: 404 }) };
  const viewer: Viewer = { kind: "coach", coachId: found.coach.id, name: found.coach.name };
  return { found, viewer };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const who = await coachOf(req, params);
  if (who.error) return who.error;
  const ref = sessionRefOf(req.nextUrl.searchParams.get("kind") ?? undefined, req.nextUrl.searchParams.get("id"));
  if (!ref) return NextResponse.json({ error: "id is required." }, { status: 400 });
  const messages = await sessionMessagesFor(who.viewer, ref);
  if ("ok" in messages) return sessionMessageRefusal(messages);
  return NextResponse.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const who = await coachOf(req, params);
  if (who.error) return who.error;
  let body: Record<string, unknown>;
  try {
    body = await jsonObject(req);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const ref = sessionRefOf(body.kind, body.id);
  if (!ref) return NextResponse.json({ error: "id is required." }, { status: 400 });
  const extra = onlyText(body);
  if (extra) return sessionMessageRefusal(extra);
  const sent = await sendSessionMessage(who.viewer, ref, { text: body.text });
  if (!sent.ok) return sessionMessageRefusal(sent);
  await logAction(
    { id: null, name: who.found.coach.name },
    {
      venueId: sent.info.venueId,
      action: "session.messaged",
      detail: `${sessionLabel(sent.info)}: a message to everyone booked, by email to ${sent.message.reached}, ${sent.message.notReached} not reached; at their own link`,
    }
  );
  return NextResponse.json({ message: sent.message }, { status: 201 });
}
