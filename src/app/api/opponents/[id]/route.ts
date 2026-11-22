import { NextRequest, NextResponse } from "next/server";
import { jsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { askToPlay, mayFind, opponentListing, withdrawListing } from "@/lib/opponents";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const ADULTS = { error: "Finding an opponent is for players who have said they are 18 or over, in their playing profile.", code: "OPP_ADULT" };
const GONE = { error: "That booking is not looking for an opponent.", code: "OPP_NOT_FOUND" };

/**
 * One booking looking for an opponent, as its shared link opens it: 401 signed out (the page asks them to sign in), 403
 * `OPP_ADULT` for an account not declared 18 or over, 404 `OPP_NOT_FOUND` for one missing, closed, started, your own or
 * across a block (one answer).
 */
export async function GET(req: NextRequest, { params }: Params) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!(await mayFind(user.id))) return NextResponse.json(ADULTS, { status: 403 });
  const listing = await opponentListing(user.id, Number((await params).id));
  if (!listing) return NextResponse.json(GONE, { status: 404 });
  return NextResponse.json({ listing });
}

/** `{ teamName }` — ask to play it, as the captain of your team. */
export async function POST(req: NextRequest, { params }: Params) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const limited = await rateLimit(req, "social");
  if (limited) return limited;
  let body: Record<string, unknown>;
  try {
    body = (await jsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const asked = await askToPlay(user.id, Number((await params).id), { teamName: body.teamName });
  if (!asked.ok) return NextResponse.json({ error: asked.error, code: asked.code }, { status: asked.status });
  return NextResponse.json({ request: asked.request }, { status: 201 });
}

/** The booker withdraws their listing, before the booking starts; the booking stays theirs. */
export async function DELETE(req: NextRequest, { params }: Params) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const done = await withdrawListing(user.id, Number((await params).id));
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code }, { status: done.status });
  return NextResponse.json({ ok: true });
}
