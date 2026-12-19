import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin, roleAt } from "@/lib/admin-auth";
import { paymentSettings, removePaymentSettings, savePaymentSettings } from "@/lib/payments";
import { logFromRequest } from "@/lib/activity";
import { venueHasRecruitmentHistory } from "@/lib/group-plan-recruitment-view";
import { recruitmentAcceptingNewRequests } from "@/lib/recruitment-workflow-ready";

export const dynamic = "force-dynamic";

async function venueFor(
  req: NextRequest,
  params: Promise<{ id: string }>
): Promise<{ venueId: number; manager: boolean } | NextResponse> {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number((await params).id);
  if (!Number.isInteger(venueId) || venueId <= 0)
    return NextResponse.json({ error: "Invalid venue id." }, { status: 400 });
  return denyVenue(admin, venueId) ?? { venueId, manager: roleAt(admin, venueId) === "manager" };
}

async function recruitmentFlags(venueId: number, manager: boolean) {
  const ready = await recruitmentAcceptingNewRequests();
  return { recruitmentReady: ready, recruitmentQueueAvailable: manager && (ready || await venueHasRecruitmentHistory(venueId)) };
}

/** The venue's gateway account as staff may see it: never the keys. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await venueFor(req, params);
  if (access instanceof NextResponse) return access;
  const { venueId, manager } = access;
  return NextResponse.json({ settings: await paymentSettings(venueId), ...await recruitmentFlags(venueId, manager) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await venueFor(req, params);
  if (access instanceof NextResponse) return access;
  const { venueId, manager } = access;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  // `{ provider, credentials: { … }, sandbox, enabled }`; Billplz's three keys
  // may also come at the top level, as they did before there was a choice.
  const { provider, credentials, apiKey, collectionId, xSignatureKey, sandbox, enabled, revokeOld } = (body ?? {}) as Record<
    string,
    unknown
  >;
  if (provider !== undefined && typeof provider !== "string")
    return NextResponse.json({ error: "provider must be text." }, { status: 400 });
  if (credentials !== undefined && (typeof credentials !== "object" || credentials === null || Array.isArray(credentials)))
    return NextResponse.json({ error: "credentials must be an object." }, { status: 400 });
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);

  const result = await savePaymentSettings(venueId, {
    provider,
    credentials: credentials as Record<string, unknown> | undefined,
    apiKey: text(apiKey),
    collectionId: text(collectionId),
    xSignatureKey: text(xSignatureKey),
    sandbox: sandbox === true,
    enabled: enabled !== false,
    // A wrong key shows up here, not as a customer's failed payment.
    check: true,
    // The old keys may have leaked: pages opened with them are no longer checked with them (M32).
    revokeOld: revokeOld === true,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  await logFromRequest(req, {
    venueId,
    action: "settings.changed",
    detail: `Online payment account saved (${result.settings.providerName})${revokeOld === true ? "; the old keys were said to have leaked and are no longer trusted" : ""}`,
  });
  return NextResponse.json({ settings: result.settings, ...await recruitmentFlags(venueId, manager) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await venueFor(req, params);
  if (access instanceof NextResponse) return access;
  const { venueId, manager } = access;
  // `?revoke=1`: the keys may have leaked, so none is kept for pages already sent (M32).
  const revoke = req.nextUrl.searchParams.get("revoke") === "1";
  await removePaymentSettings(venueId, { revoke });
  await logFromRequest(req, {
    venueId,
    action: "settings.changed",
    detail: `Online payment account removed${revoke ? "; its keys were said to have leaked and are no longer trusted" : ""}`,
  });
  return NextResponse.json({ settings: await paymentSettings(venueId), ...await recruitmentFlags(venueId, manager) }, { headers: { "Cache-Control": "private, no-store" } });
}
