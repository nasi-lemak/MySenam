import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { acceptPlayerInvitation, declinePlayerInvitation, previewPlayerInvitation } from "@/lib/player-invitations";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * `{ token }`, signed in: accept an emailed invitation to an open game or a
 * community group; `{ token, preview: true }` says what accepting would take,
 * or why it cannot be accepted yet; `{ token, decline: true }` turns a game's
 * down (a friend's place it kept is passed on). The account the invitation was
 * sent to is told what it can do (`409 PLAYER_INVITATION_AGE`: say whether you
 * are 18 or over; `403 PLAYER_INVITATION_CONFIRM_EMAIL`; `403
 * PLAYER_INVITATION_UNDER_18`, ADR 0119). Every other reason it cannot be
 * used, another address's link and a block included, is the same
 * `404 PLAYER_INVITATION_INVALID`.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const limited = await rateLimit(req, "playerAccept");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.preview === true) {
    const preview = await previewPlayerInvitation(user, body.token);
    const noStore = { "Cache-Control": "private, no-store" };
    if ("kind" in preview) return NextResponse.json({ preview }, { headers: noStore });
    return NextResponse.json({ error: preview.error, code: preview.code }, { status: preview.status ?? 409, headers: noStore });
  }
  if (body?.decline === true) {
    const declined = await declinePlayerInvitation(user, body.token);
    if (!declined.ok) return NextResponse.json({ error: declined.error, code: declined.code }, { status: declined.status ?? 409 });
    return NextResponse.json({ declined: true });
  }
  const result = await acceptPlayerInvitation(user, body?.token, body?.termsVersion);
  if (!result.ok) return NextResponse.json({ error: result.error, code: result.code, vars: result.vars }, { status: result.status ?? 409 });
  return NextResponse.json(result.kind === "game" ? { kind: "game", gameId: result.gameId, status: result.status } : { kind: "group", groupId: result.groupId, name: result.name });
}
