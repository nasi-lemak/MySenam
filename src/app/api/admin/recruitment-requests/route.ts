import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin, roleAt, type Admin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { readJsonObject } from "@/lib/api";
import { isBusy, withTransaction } from "@/lib/db";
import { isConflict } from "@/lib/claims";
import { RecruitmentCapacityUnavailable } from "@/lib/group-plan-recruitment-approval";
import { rateLimitSubject } from "@/lib/rate-limit";
import { approveRecruitmentHold } from "@/lib/group-plan-recruitment-capacity";
import { declineOrReleaseRecruitmentRequest } from "@/lib/group-plan-recruitment-release";
import { recruitmentId, venueHasRecruitmentHistory, venueRecruitmentQueue } from "@/lib/group-plan-recruitment-view";
import { recruitmentAcceptingNewRequests } from "@/lib/recruitment-workflow-ready";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const notFound = () => json({ error: "Not found." }, 404);
function authorisedVenue(admin: Admin, raw: unknown) {
  const id = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (!recruitmentId(id)) return json({ error: "venueId is required." }, 400);
  if (denyVenue(admin, id) || roleAt(admin, id) !== "manager") return json({ error: "Ask a manager of this venue." }, 403);
  return id;
}
function privateResponse(response: NextResponse) {
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return privateResponse(admin);
  const venueId = authorisedVenue(admin, req.nextUrl.searchParams.get("venueId"));
  if (venueId instanceof NextResponse) return venueId;
  const acceptingNewRequests = await recruitmentAcceptingNewRequests();
  if (!acceptingNewRequests && !(await venueHasRecruitmentHistory(venueId))) return notFound();
  const limited = await rateLimitSubject("recruitmentRead", `staff:${admin.id}`);
  if (limited) return privateResponse(limited);
  return json({ ...await venueRecruitmentQueue(venueId), acceptingNewRequests });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return privateResponse(admin);
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return json({ error: "Expected JSON." }, 415);
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return privateResponse(body);
  const venueId = authorisedVenue(admin, body.venueId);
  if (venueId instanceof NextResponse) return venueId;
  const { action, requestId, expectedState } = body;
  if (!recruitmentId(requestId) || (action !== "approve" && action !== "end"))
    return json({ error: "Choose a current recruitment request and action." }, 400);
  if (action === "end" && expectedState !== "pending" && expectedState !== "held")
    return json({ error: "Choose the current request state." }, 400);
  // Never prevent an authorised manager from releasing actual capacity.
  if (action === "approve") {
    if (!(await recruitmentAcceptingNewRequests())) return notFound();
    const limited = await rateLimitSubject("recruitmentApprove", String(admin.id));
    if (limited) return privateResponse(limited);
  }
  try {
    const done = await withTransaction(async () => {
    // Both operations independently re-read the manager's branch authority.
    const result = action === "approve" ? await approveRecruitmentHold(admin, venueId, requestId)
      : await declineOrReleaseRecruitmentRequest(admin, venueId, requestId, expectedState === "held" ? "held" : "pending");
    if (result.ok && (!("state" in result) || result.state !== "alreadyEnded"))
      await logAction(admin, { venueId, action: "recruitment." + action, detail: `Request ${requestId}: ${"state" in result ? result.state : "approved"}` });
    return result;
    });
    if (!done.ok) return done.reason === "notFound" ? notFound()
      : json({ error: "Recruitment request changed. Refresh the queue.", reason: done.reason }, 409);
    return json(done);
  } catch (err) {
    if (isBusy(err)) return NextResponse.json({ error: "Try again shortly.", reason: "busy" }, { status: 503, headers: { ...headers, "Retry-After": "2" } });
    if (err instanceof RecruitmentCapacityUnavailable || isConflict(err))
      return json({ error: "The court is no longer available.", reason: "ineligible" }, 409);
    throw err;
  }
}
