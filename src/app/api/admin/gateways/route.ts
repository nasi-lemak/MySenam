import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { listApiKeys } from "@/lib/api-keys";
import { addGatewayCredential, createGateway, decommissionGateway, listGateways, MAX_GATEWAYS } from "@/lib/venue-gateways";
import { courtsOfVenues } from "@/lib/store";

export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * A venue's gateways and their own keys (lib/venue-gateways.ts, ADR 0106; docs/integrations/external-api.md#gateway-credentials):
 * `?venueId` → the gateways (live and decommissioned) with each key's record (never the key), the venue's courts to choose
 * from, and its venue-wide occupancy and entry keys still working (broad: to replace). A manager's, as the API keys are.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return reply({ error: "venueId is required." }, 400);
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const broad = (await listApiKeys(venueId)).filter((k) => k.broad && !k.revokedAt && !k.ownerLost).map((k) => ({ id: k.id, name: k.name, scope: k.scope, prefix: k.prefix }));
  return reply({
    gateways: await listGateways(venueId),
    courts: (await courtsOfVenues([venueId])).map((c) => ({ id: c.id, name: c.name })),
    broad,
    max: MAX_GATEWAYS,
  });
}

/**
 * `{ venueId, action }`: `create` with `name` and what it does (`occupancy: { courts: [ids] }`, `health: true`, `entry: { door: id }`),
 * its keys in the answer this once; `add` with `gatewayId` and one of those (a key for a capability it has no working key for);
 * `decommission` with `gatewayId` (every key it holds stops at once). Rotating or revoking one key is the API keys' own
 * (`/api/admin/integrations`, `rotate` and `revoke`). Each change is logged.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !Number.isInteger(body.venueId)) return reply({ error: "venueId is required." }, 400);
  const venueId = body.venueId as number;
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const asked = {
    occupancy: body.occupancy && typeof body.occupancy === "object" ? (body.occupancy as { courts: unknown }) : null,
    health: body.health === true,
    entry: body.entry && typeof body.entry === "object" ? (body.entry as { door: unknown }) : null,
  };
  const who = { id: admin.id, name: admin.name };
  if (body.action === "create" || body.action === "add") {
    const done =
      body.action === "create"
        ? await createGateway(venueId, { name: body.name, ...asked }, who)
        : Number.isInteger(body.gatewayId)
          ? await addGatewayCredential(venueId, body.gatewayId as number, asked, who)
          : ({ ok: false, error: "gatewayId is required.", status: 400 } as const);
    if (!done.ok) return reply({ error: done.error }, done.status);
    await logAction(admin, { venueId, action: "integration.changed", detail: done.detail });
    return reply({ gateway: done.gateway, secrets: done.secrets, gateways: await listGateways(venueId) });
  }
  if (body.action === "decommission") {
    if (!Number.isInteger(body.gatewayId)) return reply({ error: "gatewayId is required." }, 400);
    const done = await decommissionGateway(venueId, body.gatewayId as number, who);
    if (!done.ok) return reply({ error: done.error }, done.status);
    if (done.revoked > 0) await logAction(admin, { venueId, action: "integration.changed", detail: done.detail });
    return reply({ gateways: await listGateways(venueId) });
  }
  return reply({ error: "action is create, add or decommission." }, 400);
}
