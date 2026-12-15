import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { PLAN_VOTING, setPlanVoting, type PlanVoting } from "@/lib/group-plans";
import { rateLimitSubject } from "@/lib/rate-limit";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };

/** The organiser chooses casual or verified voting, only while the poll is open and nobody has voted in this round. */
export async function POST(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401, headers });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415, headers });
  const limited = await rateLimitSubject("planCreate", `voting:${user.id}`);
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { mode, revision } = body;
  if (!PLAN_VOTING.includes(mode as PlanVoting) || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647)
    return NextResponse.json({ error: "Choose casual or verified voting and a current revision." }, { status: 400, headers });
  const { id } = await params;
  if (!(await setPlanVoting(id, user.id, mode as PlanVoting, revision)))
    return NextResponse.json({ error: "Voting can be changed only by the organiser, while the poll is open and before anybody votes." }, { status: 409, headers });
  return NextResponse.json({ ok: true }, { headers });
}
