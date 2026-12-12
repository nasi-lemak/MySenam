import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { audience, readSegment, segmentActivities, segmentCount, segmentKey, sendCampaign, testCampaign } from "@/lib/marketing";

export const dynamic = "force-dynamic";

/**
 * `?venueId=` → how many agreed to hear from the venue, how many stopped, what it has sent, and the activities its
 * regulars can be found for; with `&segment=` (lib/marketing.ts `readSegment`), how many of those who agreed are in it
 * now: a count, never who. Managers only (lib/roles.ts).
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const asked = req.nextUrl.searchParams.get("segment");
  const segment = readSegment(asked);
  if (!segment) return NextResponse.json({ error: "Unknown group." }, { status: 400 });
  const activities = await segmentActivities(venueId);
  if (segment.kind === "regulars" && !activities.includes(segment.sport))
    return NextResponse.json({ error: "This venue does not offer that activity." }, { status: 400 });
  return NextResponse.json({
    ...(await audience(venueId)),
    activities,
    ...(asked ? { segment: segmentKey(segment), segmentCount: await segmentCount(venueId, segment) } : {}),
  });
}

/**
 * `{ venueId, action: "test" | "send", subject, body, segment? }`: a copy to yourself, or the real thing, to everybody
 * who agreed or to those of them in `segment` (lib/marketing.ts).
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !Number.isInteger(body.venueId)) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const venueId = body.venueId as number;
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const input = { subject: body.subject, body: body.body };
  if (body.action === "test") {
    const sent = await testCampaign(venueId, admin.email, input);
    return sent.ok ? NextResponse.json({ sentTo: admin.email }) : NextResponse.json({ error: sent.error }, { status: 400 });
  }
  if (body.action !== "send") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const segment = readSegment(body.segment);
  if (!segment) return NextResponse.json({ error: "Unknown group." }, { status: 400 });
  const sent = await sendCampaign(venueId, admin.id, input, segment);
  if (!sent.ok) return NextResponse.json({ error: sent.error }, { status: 409 });
  await logAction(admin, {
    venueId,
    action: "campaign.sent",
    detail: `"${String(body.subject).slice(0, 80)}" to ${sent.recipients}${segment.kind === "all" ? "" : ` (${segmentKey(segment)})`}`,
  });
  return NextResponse.json({ recipients: sent.recipients, ...(await audience(venueId)), activities: await segmentActivities(venueId) });
}
