import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { setGroupPlanInterest } from "@/lib/group-plan-interest";
import { rateLimit, rateLimitSubject } from "@/lib/rate-limit";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: NextRequest, { params }: Context) {
  const limited = await rateLimit(req, "planVote", "interest");
  if (limited) return limited;
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401, headers });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415, headers });
  const accountLimit = await rateLimitSubject("planVote", `interest:${user.id}`);
  if (accountLimit) return accountLimit;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { interested, revision } = body;
  if (typeof interested !== "boolean" || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647)
    return NextResponse.json({ error: "Specify interest and the current revision." }, { status: 400, headers });
  const { id } = await params;
  const result = await setGroupPlanInterest(id, user.id, revision, interested);
  if (result === "confirmEmail") return NextResponse.json({ error: "Confirm your account's email." }, { status: 403, headers });
  if (result !== "ok") return NextResponse.json({ error: "Interest is no longer open or the response limit has been reached." }, { status: 409, headers });
  return NextResponse.json({ ok: true }, { headers });
}
