import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { groupPlan } from "@/lib/group-plans";
import { groupPlanPaymentSharePath, setGroupPlanPaymentShare } from "@/lib/group-plan-payment-share";
import { rateLimit, rateLimitSubject } from "@/lib/rate-limit";
import { storefrontForRequest } from "@/lib/storefront";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(req: NextRequest, { params }: Context) {
  const limited = await rateLimit(req, "splitShares");
  if (limited) return limited;
  const { id } = await params;
  const plan = await groupPlan(id, null);
  const path = plan && await groupPlanPaymentSharePath(plan, (await storefrontForRequest(req))?.venueIds);
  if (!path) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  return new Response(null, { status: 303, headers: { ...headers, Location: path } });
}

export async function POST(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401, headers });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415, headers });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { enabled, revision } = body;
  if (typeof enabled !== "boolean" || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647)
    return NextResponse.json({ error: "Choose a current revision and sharing preference." }, { status: 400, headers });
  // Taking the pay link off the plan is never refused by a limit; only putting it on is counted.
  if (enabled) {
    const limited = await rateLimitSubject("planCreate", `payment-share:${user.id}`);
    if (limited) return limited;
  }
  const { id } = await params;
  if (!(await setGroupPlanPaymentShare(id, user.id, revision, enabled, (await storefrontForRequest(req))?.venueIds)))
    return NextResponse.json({ error: "Payment sharing is unavailable. Refresh the plan." }, { status: 409, headers });
  return NextResponse.json({ ok: true }, { headers });
}
