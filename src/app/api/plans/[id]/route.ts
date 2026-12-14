import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { closeGroupPlan, newPlanToken, PLAN_VOTER_COOKIE, PLAN_VOTER_COOKIE_DAYS, validPlanToken, voteOnPlan } from "@/lib/group-plans";
import { rateLimit, rateLimitSubject } from "@/lib/rate-limit";

type Context = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Context) {
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415 });
  const limited = await rateLimit(req, "planVote");
  if (limited) return limited;
  const { id } = await params;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const option = body.option;
  const revision = body.revision ?? 0;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647)
    return NextResponse.json({ error: "Invalid revision." }, { status: 400 });
  if (typeof option !== "number" || !Number.isInteger(option) || option < 0 || option > 2)
    return NextResponse.json({ error: "Choose an option." }, { status: 400 });
  const existing = req.cookies.get(PLAN_VOTER_COOKIE)?.value;
  const voter = validPlanToken(existing) ? existing : newPlanToken();
  if (!(await voteOnPlan(id, voter, option, revision)))
    return NextResponse.json({ error: "That option is no longer open." }, { status: 409 });
  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(PLAN_VOTER_COOKIE, voter, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: PLAN_VOTER_COOKIE_DAYS * 86400,
  });
  return res;
}

export async function PATCH(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  const limit = await rateLimitSubject("planCreate", `close:${user.id}`);
  if (limit) return limit;
  let option: number | null = null;
  let revision = 0;
  if (req.body !== null) {
    if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
      return NextResponse.json({ error: "Expected JSON." }, { status: 415 });
    const body = await readJsonObject(req);
    if (body instanceof NextResponse) return body;
    const submittedRevision = body.revision ?? 0;
    if (typeof submittedRevision !== "number" || !Number.isSafeInteger(submittedRevision) || submittedRevision < 0 || submittedRevision > 2147483647)
      return NextResponse.json({ error: "Invalid revision." }, { status: 400 });
    revision = submittedRevision;
    if (body.option !== null && (typeof body.option !== "number" || !Number.isInteger(body.option) || body.option < 0 || body.option > 2))
      return NextResponse.json({ error: "Choose an option." }, { status: 400 });
    option = body.option;
  }
  const { id } = await params;
  if (!(await closeGroupPlan(id, user.id, option, revision))) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
