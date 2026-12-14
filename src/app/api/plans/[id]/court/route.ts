import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { proposeGroupCourt, readCourtProposal } from "@/lib/group-plan-court";
import { rateLimitSubject } from "@/lib/rate-limit";
import { storefrontForRequest } from "@/lib/storefront";
import { releaseExpiredHolds } from "@/lib/holds";

type Context = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415 });
  const limited = await rateLimitSubject("planCreate", `court:${user.id}`);
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const revision = body.revision ?? 0;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647)
    return NextResponse.json({ error: "Invalid revision." }, { status: 400 });
  const input = readCourtProposal(body);
  if (!input) return NextResponse.json({ error: "Choose a court and time." }, { status: 400 });
  const { id } = await params;
  const scope = (await storefrontForRequest(req))?.venueIds;
  await releaseExpiredHolds();
  if (!(await proposeGroupCourt(id, user.id, input, scope, revision)))
    return NextResponse.json({ error: "That proposal could not be saved. Check live courts again." }, { status: 409 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
}
