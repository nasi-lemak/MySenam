import { NextRequest, NextResponse } from "next/server";
import { readJsonObject, refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { acceptPartnerInvitation, previewPartnerInvitation } from "@/lib/entry-partners";

export const dynamic = "force-dynamic";

/**
 * `?token=`: what an invitation to be a pair's partner is for, to the account it is for (the tournament, who invited,
 * and the people you act for, who could be the partner instead of you). Whatever cannot be used is refused in the same
 * words (lib/entry-partners.ts).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in.", signIn: true }, { status: 401 });
  const limited = await rateLimit(req, "playerAccept");
  if (limited) return limited;
  const preview = await previewPartnerInvitation(user, req.nextUrl.searchParams.get("token"));
  if (!preview.ok) return refusal(preview, preview.status ?? 404);
  return NextResponse.json({ invitation: preview.value });
}

/** `{ token, participantId? }`: accept it, for yourself or for a child you act for. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in.", signIn: true }, { status: 401 });
  const limited = await rateLimit(req, "playerAccept");
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const done = await acceptPartnerInvitation(user, body.token, { participantId: body.participantId });
  if (!done.ok) return refusal(done, done.status ?? 409);
  return NextResponse.json({ partner: done.value }, { status: 201 });
}
