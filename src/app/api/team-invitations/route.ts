import { NextRequest, NextResponse } from "next/server";
import { readJsonObject, refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { acceptInvitation, declineInvitation, pendingInvitationsFor, previewInvitation, type InvitationRef } from "@/lib/teams";

export const dynamic = "force-dynamic";

/** The invitation asked about: by the token its link carries, or by its number on the invitee's own teams page. */
function refOf(token: unknown, invitation: unknown): InvitationRef {
  if (invitation === undefined || invitation === null || invitation === "") return token;
  return { invitationId: typeof invitation === "string" && /^\d+$/.test(invitation) ? Number(invitation) : invitation };
}

/**
 * `?token=` or `?invitation=` (an invitation by email, by its number, to the address this account has proved): what an
 * invitation to a team is for, to the account it is for (the team's name, who invited, and the people you manage, who
 * could be put on it instead of you). Whatever cannot be used is refused in the same words. Neither: the invitations by
 * email waiting for this account, to its proved address (lib/teams.ts `pendingInvitationsFor`).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in.", signIn: true }, { status: 401 });
  const limited = await rateLimit(req, "social");
  if (limited) return limited;
  const params = req.nextUrl.searchParams;
  if (!params.has("token") && !params.has("invitation")) {
    return NextResponse.json({ invitations: await pendingInvitationsFor(user) }, { headers: { "Cache-Control": "no-store" } });
  }
  const preview = await previewInvitation(user, refOf(params.get("token"), params.get("invitation")));
  if (!preview.ok) return refusal(preview, preview.status ?? 404);
  return NextResponse.json({ invitation: preview.value });
}

/** `{ token | invitationId, participantId?, birthDate?, gender? }`: accept it, for yourself or for a child you manage. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in.", signIn: true }, { status: 401 });
  const limited = await rateLimit(req, "social");
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const done = await acceptInvitation(user, refOf(body.token, body.invitationId), { participantId: body.participantId, birthDate: body.birthDate, gender: body.gender });
  if (!done.ok) return refusal(done, done.status ?? 409);
  return NextResponse.json({ team: done.value }, { status: 201 });
}

/**
 * `{ token | invitationId }`: decline an invitation by email, as the account it was sent to (lib/teams.ts `declineInvitation`).
 * Never rate-limited: saying no is never held back. Recorded; whatever cannot be declined is refused in the same words.
 */
export async function DELETE(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in.", signIn: true }, { status: 401 });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const done = await declineInvitation(user, refOf(body.token, body.invitationId));
  if (!done.ok) return refusal(done, done.status ?? 404);
  return NextResponse.json(done.value);
}
