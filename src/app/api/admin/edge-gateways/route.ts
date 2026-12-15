import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { listApiKeys } from "@/lib/api-keys";
import { logAction } from "@/lib/activity";
import { edgeGateways, registerEdgeGateway, removeEdgeGateway } from "@/lib/edge-health";

export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const valid = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!valid(venueId)) return reply({ error: "venueId is required." }, 400);
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const gateways = await edgeGateways(venueId);
  const availableKeys = (await listApiKeys(venueId)).filter(k => k.scope === "occupancy" && k.gatewayId === null && k.ownership === "venue" && !k.revokedAt && !k.ownerLost &&
    !gateways.some(g => g.keyId === k.id)).map(k => ({ id: k.id, name: k.name }));
  return reply({ gateways, availableKeys });
}
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = await req.json().catch(() => null);
  if (!body || !valid(body.venueId) || !valid(body.keyId) || !["register", "remove"].includes(body.action)) return reply({ error: "Invalid gateway request." }, 400);
  const denied = denyVenue(admin, body.venueId);
  if (denied) return denied;
  const ok = body.action === "register" ? await registerEdgeGateway(body.venueId, body.keyId) : await removeEdgeGateway(body.venueId, body.keyId);
  if (!ok) return reply({ error: "Gateway or eligible key not available." }, 409);
  await logAction(admin, { venueId: body.venueId, action: "integration.changed", detail: `Edge monitoring ${body.action}: key ${body.keyId}` });
  return reply({ ok: true });
}
