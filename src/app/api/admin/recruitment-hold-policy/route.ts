import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin, roleAt, type Admin } from "@/lib/admin-auth";
import { logFromRequest } from "@/lib/activity";
import { readJsonObject } from "@/lib/api";
import { readRecruitmentHoldPolicy } from "@/lib/recruitment-hold-policy";
import { recruitmentAcceptingNewRequests } from "@/lib/recruitment-workflow-ready";
import { setVenueRecruitmentHoldPolicy, venueRecruitmentHoldPolicy } from "@/lib/venue-recruitment-hold-policy";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

function authorisedVenue(admin: Admin, raw: unknown): number | NextResponse {
  const id = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
    return json({ error: "venueId is required." }, 400);
  const denied = denyVenue(admin, id);
  if (denied) return denied;
  return roleAt(admin, id) === "manager" ? id : json({ error: "Ask a manager.", code: "MANAGER_ONLY" }, 403);
}

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const id = authorisedVenue(admin, req.nextUrl.searchParams.get("venueId"));
  if (id instanceof NextResponse) return id;
  const policy = await venueRecruitmentHoldPolicy(id);
  return policy ? json({ policy, ready: await recruitmentAcceptingNewRequests() }) : json({ error: "Venue not found." }, 404);
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return json({ error: "Expected JSON." }, 415);
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const id = authorisedVenue(admin, body.venueId);
  if (id instanceof NextResponse) return id;
  const policy = readRecruitmentHoldPolicy(body);
  if (!policy) return json({ error: "Choose valid recruitment hold bounds." }, 400);
  if (!(await setVenueRecruitmentHoldPolicy(id, policy))) return json({ error: "Venue not found." }, 404);
  await logFromRequest(req, {
    venueId: id, action: "settings.changed",
    detail: `Recruitment holds (${await recruitmentAcceptingNewRequests() ? "ready" : "inactive"}): ${policy.minutes ?? "off"} minutes, max ${policy.maxActive} active, resale notice ${policy.resaleMinutes} minutes`,
  });
  return json({ policy, ready: await recruitmentAcceptingNewRequests() });
}
