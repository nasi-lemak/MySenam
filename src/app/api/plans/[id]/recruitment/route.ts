import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { readJsonObject } from "@/lib/api";
import { isBusy } from "@/lib/db";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n";
import { rateLimit, rateLimitSubject } from "@/lib/rate-limit";
import { storefrontForRequest } from "@/lib/storefront";
import { requestRecruitmentApproval } from "@/lib/group-plan-recruitment-approval";
import { withdrawRecruitmentRequest } from "@/lib/group-plan-recruitment-release";
import { convertRecruitmentHold } from "@/lib/group-plan-recruitment-checkout";
import { ownerRecruitmentView, ownedRecruitmentRequestVenue, readRecruitmentRequest, recruitmentId, recruitmentVenueInScope } from "@/lib/group-plan-recruitment-view";
import { recruitmentAcceptingNewRequests } from "@/lib/recruitment-workflow-ready";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const notFound = () => json({ error: "Not found." }, 404);
const refused = (reason: string, extra: Record<string, unknown> = {}) => reason === "notFound" ? notFound()
  : json({ error: "Recruitment request could not be completed. Refresh your plan.", reason, ...extra }, reason === "invalid" ? 400 : 409);
function privateResponse(response: NextResponse) {
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

export async function GET(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "Sign in." }, 401);
  const limited = await rateLimitSubject("recruitmentRead", `host:${user.id}`);
  if (limited) return privateResponse(limited);
  const { id } = await params;
  const result = await ownerRecruitmentView(id, user, (await storefrontForRequest(req))?.venueIds, await recruitmentAcceptingNewRequests());
  return result ? json(result) : notFound();
}

async function post(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "Sign in." }, 401);
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return json({ error: "Expected JSON." }, 415);
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return privateResponse(body);
  const { id } = await params;
  const scope = (await storefrontForRequest(req))?.venueIds;
  if (body.action === "request") {
    if (!(await recruitmentAcceptingNewRequests())) return notFound();
    // One account allowance regardless of the plan, generation or venue.
    const limited = await rateLimitSubject("recruitmentRequest", String(user.id)) ?? await rateLimit(req, "recruitmentAddress");
    if (limited) return privateResponse(limited);
    const input = readRecruitmentRequest(id, body);
    if (!input) return refused("invalid");
    if (!recruitmentVenueInScope(input.venueId, scope)) return notFound();
    const done = await requestRecruitmentApproval(user.id, input);
    return done.ok ? json(done) : refused(done.reason);
  }
  if (body.action !== "withdraw" && body.action !== "checkout") return refused("invalid");
  if (!recruitmentId(body.requestId)) return refused("invalid");
  const requestId = body.requestId;
  // Withdrawal remains available even after the request allowance is spent.
  if (body.action === "checkout") {
    const limited = await rateLimitSubject("recruitmentCheckout", String(user.id));
    if (limited) return privateResponse(limited);
  }
  if (!(await ownedRecruitmentRequestVenue(id, user.id, requestId, scope))) return notFound();
  if (body.action === "withdraw") {
    const done = await withdrawRecruitmentRequest(user.id, requestId);
    return done.ok ? json(done) : refused(done.reason);
  }
  // The browser must explicitly acknowledge the currently shown terms,
  // plus a server-priced total, before the existing conversion is invoked.
  const { expectedTotalCents, expectedTermsVersion } = body;
  if (body.acceptTerms !== true || typeof expectedTotalCents !== "number" || !Number.isSafeInteger(expectedTotalCents) ||
      expectedTotalCents <= 0 || typeof expectedTermsVersion !== "string" || !/^[a-f0-9]{16}$/.test(expectedTermsVersion))
    return refused("invalid");
  const using = req.cookies.get(LOCALE_COOKIE)?.value;
  const done = await convertRecruitmentHold(user.id, { planId: id, requestId, expectedTotalCents, expectedTermsVersion,
    locale: isLocale(using) ? using : "en" });
  if (!done.ok) return refused(done.reason, {
    ...(done.currentTotalCents === undefined ? {} : { currentTotalCents: done.currentTotalCents }),
    ...(done.refusal ? { refusal: { code: done.refusal.code } } : {}),
  });
  // No phone, email or raw booking row. The code is returned only to the
  // owning account so it can continue ordinary online checkout.
  return json({ ok: true, code: done.code, state: done.state, holdUntil: done.holdUntil, totalPrice: done.totalPrice, replayed: done.replayed });
}

export async function POST(req: NextRequest, context: Context) {
  try { return await post(req, context); }
  catch (err) {
    if (isBusy(err)) return NextResponse.json({ error: "Try again shortly.", reason: "busy" }, { status: 503, headers: { ...headers, "Retry-After": "2" } });
    throw err;
  }
}
