import { NextRequest, NextResponse } from "next/server";
import { jsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { answerRequest, withdrawRequest } from "@/lib/opponents";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * `{ action }` on one request to play: the booker's "accept" (→ `{ listing }`; the others waiting are told it was taken; where
 * they pay half, the booking is split two ways for them, refused saying why where the splits' rules no longer allow it) or
 * "decline"; the captain who asked "withdraw" (a match too, until the booking starts). 404 `OPP_NOT_FOUND` for anybody else's.
 */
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
  const id = Number((await params).id);
  if (body.action === "withdraw") {
    const done = await withdrawRequest(user.id, id);
    if (!done.ok) return NextResponse.json({ error: done.error, code: done.code }, { status: done.status });
    return NextResponse.json({ ok: true });
  }
  if (body.action !== "accept" && body.action !== "decline") return NextResponse.json({ error: "Accept, decline or withdraw." }, { status: 400 });
  const done = await answerRequest(user.id, id, body.action);
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code }, { status: done.status });
  return NextResponse.json({ listing: done.listing });
}
