import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { aiPersonalData, setAiPersonalData } from "@/lib/ai-personal-data";
import { createApiKey, listApiKeys, reassignApiKey, revokeApiKey, rotateApiKey, stopOldApiKey } from "@/lib/api-keys";
import { googleReserveOn, setGoogleReserve } from "@/lib/google-feeds";
import { RETENTION } from "@/lib/privacy";
import { courtsOfVenues } from "@/lib/store";
import {
  MAX_ATTEMPTS,
  REDELIVER_AT_MOST,
  addEndpoint,
  listEndpoints,
  pingEndpoint,
  reassignEndpoint,
  redeliverFailed,
  removeEndpoint,
  resumeEndpoint,
  rotateEndpointSecret,
  setEndpointDeviceEvents,
  stopOldSecret,
} from "@/lib/webhooks";

export const dynamic = "force-dynamic";

/** `?venueId=` → the venue's API keys (never the keys themselves), webhook addresses and recent deliveries. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  return NextResponse.json({
    // Whose account is asking, so the screen can offer "take it over" for what is the venue's.
    me: admin.id,
    keys: await listApiKeys(venueId),
    // The courts and resources a door's key may be bound to (migration 0460), by id and name only.
    doors: (await courtsOfVenues([venueId])).map((c) => ({ id: c.id, name: c.name })),
    endpoints: await listEndpoints(venueId),
    // What the failed-deliveries panel says: tries before giving up, days a delivery is kept.
    webhookRetry: { tries: MAX_ATTEMPTS, days: RETENTION.webhookDeliveryDays, most: REDELIVER_AT_MOST },
    google: await googleReserveOn(venueId),
    // Whether AI assistants using the venue's keys through the MCP server see customers' personal data (lib/ai-personal-data.ts).
    aiPersonalData: await aiPersonalData(venueId),
  });
}

/**
 * `{ venueId, action }`: `key` with `name`, `scope` (`availability`,
 * `occupancy`, `read`, `write` or `entry`), `ownership` (`venue`, or the
 * maker's own, the default), `test` (a write key's bookings are test
 * bookings; migration 0380; the key is in the answer, this once) and `door`
 * (an entry key bound to that one court or resource; migration 0460); `revoke`
 * with `id`; `webhook` with `url`, `ownership` and `deviceEvents` (false: bookings'
 * four events only; its signing secret in the answer, this once); `deviceEvents`
 * with `id` and `on` (an address is sent arrivals, no-shows and court occupancy
 * too, or not); `remove`, `ping` or `resume` with `id`; `redeliver` with
 * `deliveryId` (one failed delivery) or `id` (an address's failed deliveries, at
 * most 50 at once): the same events sent again, audited
 * (docs/integrations/external-api.md#public-api-and-webhooks); `handOver` with
 * `kind` (`key` or `webhook`), `id` and `to` (`venue`, or a manager's account
 * id); `rotate` with `kind` and `id` (a new key, or a new signing secret, in
 * the answer this once: the old one keeps working, or still signs, for 24
 * hours, unless `now: true` stops it at once; ADR 0064); `stopOld` with `kind`
 * and `id` ("Stop the old one now": the key or secret a rotation replaced
 * stops before its 24 hours are up); `google`
 * with `on`; `aiPersonalData` with `on` (true or false): whether AI assistants
 * using the venue's keys through the MCP server see customers' names, phone
 * numbers and emails, recorded with who and when (managers only, as all of
 * this; the screen warns first).
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !Number.isInteger(body.venueId)) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const venueId = body.venueId as number;
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const id = body.id as number;
  const log = (detail: string) => logAction(admin, { venueId, action: "integration.changed", detail });
  switch (body.action) {
    case "key": {
      const made = await createApiKey(venueId, { name: body.name, scope: body.scope, ownership: body.ownership, test: body.test, door: body.door }, admin.id);
      if (!made.ok) return NextResponse.json({ error: made.error }, { status: 400 });
      await log(
        `API key made: ${made.record.name} (${made.record.scope}${made.record.test ? ", a test key: what it books is a test booking" : ""}${made.record.entryCourtId ? `, for door ${made.record.entryCourtId} only` : ""}), ${made.record.ownership === "venue" ? "the venue's" : `${admin.name}'s`}`
      );
      return NextResponse.json({ key: made.key, record: made.record, keys: await listApiKeys(venueId) });
    }
    case "revoke":
      if (!Number.isInteger(id) || !(await revokeApiKey(id, venueId))) return NextResponse.json({ error: "Key not found." }, { status: 404 });
      await log(`API key revoked: ${id}`);
      return NextResponse.json({ keys: await listApiKeys(venueId) });
    case "webhook": {
      const added = await addEndpoint(venueId, body.url, { adminId: admin.id, ownership: body.ownership, deviceEvents: body.deviceEvents });
      if (!added.ok) return NextResponse.json({ error: added.error }, { status: 400 });
      await log(
        `Webhook added: ${added.endpoint.url}, ${added.endpoint.ownership === "venue" ? "the venue's" : `${admin.name}'s`}${added.endpoint.deviceEvents ? "" : ", bookings only"}`
      );
      return NextResponse.json({ secret: added.secret, endpoints: await listEndpoints(venueId) });
    }
    case "deviceEvents": {
      if (!Number.isInteger(id) || typeof body.on !== "boolean") return NextResponse.json({ error: "Say id and on: true or on: false." }, { status: 400 });
      if (!(await setEndpointDeviceEvents(id, venueId, body.on))) return NextResponse.json({ error: "Address not found." }, { status: 404 });
      await log(`Webhook ${id}: arrivals, no-shows and court occupancy ${body.on ? "sent" : "no longer sent"}`);
      return NextResponse.json({ endpoints: await listEndpoints(venueId) });
    }
    case "remove":
    case "ping":
    case "resume": {
      const done =
        Number.isInteger(id) &&
        (body.action === "remove" ? await removeEndpoint(id, venueId) : body.action === "ping" ? await pingEndpoint(id, venueId) : await resumeEndpoint(id, venueId));
      if (!done) return NextResponse.json({ error: "Address not found, or turned off." }, { status: 404 });
      if (body.action !== "ping") await log(`Webhook ${body.action === "remove" ? "removed" : "turned back on"}: ${id}`);
      return NextResponse.json({ endpoints: await listEndpoints(venueId) });
    }
    case "redeliver": {
      const deliveryId = body.deliveryId as number;
      const target = Number.isInteger(deliveryId) ? { deliveryId } : Number.isInteger(id) ? { endpointId: id } : null;
      if (!target) return NextResponse.json({ error: "Say which delivery or address to send again." }, { status: 400 });
      const again = await redeliverFailed(venueId, target);
      if (!again.ok)
        return again.reason === "NOT_FOUND"
          ? NextResponse.json({ error: "That delivery was not found for this venue." }, { status: 404 })
          : NextResponse.json({ error: "Turn the address back on before sending an event again." }, { status: 409 });
      // Every press is logged, with how many were sent again (none: it was already waiting or delivered).
      await log(`Webhook events sent again: ${"deliveryId" in target ? `delivery ${target.deliveryId}` : `address ${target.endpointId}`}, ${again.requeued} queued`);
      return NextResponse.json({ requeued: again.requeued, endpoints: await listEndpoints(venueId) });
    }
    case "handOver": {
      const to = body.to === "venue" ? "venue" : Number.isInteger(body.to) ? (body.to as number) : null;
      if ((body.kind !== "key" && body.kind !== "webhook") || !Number.isInteger(id) || to === null)
        return NextResponse.json({ error: "Say kind (key or webhook), id, and to (venue, or a manager's account id)." }, { status: 400 });
      const done = body.kind === "key" ? await reassignApiKey(id, venueId, to, admin) : await reassignEndpoint(id, venueId, to, admin);
      if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
      await log(done.detail);
      return NextResponse.json({ keys: await listApiKeys(venueId), endpoints: await listEndpoints(venueId) });
    }
    case "rotate": {
      if ((body.kind !== "key" && body.kind !== "webhook") || !Number.isInteger(id)) return NextResponse.json({ error: "Say kind (key or webhook) and id." }, { status: 400 });
      const stopOldNow = body.now === true;
      if (body.kind === "key") {
        const done = await rotateApiKey(id, venueId, admin, { stopOldNow });
        if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
        await log(done.detail);
        return NextResponse.json({ key: done.key, record: done.record, keys: await listApiKeys(venueId) });
      }
      const done = await rotateEndpointSecret(id, venueId, admin, { stopOldNow });
      if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
      await log(done.detail);
      return NextResponse.json({ secret: done.secret, endpoints: await listEndpoints(venueId) });
    }
    case "stopOld": {
      if ((body.kind !== "key" && body.kind !== "webhook") || !Number.isInteger(id)) return NextResponse.json({ error: "Say kind (key or webhook) and id." }, { status: 400 });
      const done = body.kind === "key" ? await stopOldApiKey(id, venueId, admin) : await stopOldSecret(id, venueId, admin);
      if (!done) return NextResponse.json({ error: "Nothing to stop: there is no old key or secret still working." }, { status: 404 });
      await log(done.detail);
      return NextResponse.json({ keys: await listApiKeys(venueId), endpoints: await listEndpoints(venueId) });
    }
    case "google":
      await setGoogleReserve(venueId, body.on === true);
      await log(`Reserve with Google feeds: ${body.on === true ? "in" : "out"}`);
      return NextResponse.json({ google: await googleReserveOn(venueId) });
    case "aiPersonalData": {
      if (typeof body.on !== "boolean") return NextResponse.json({ error: "Say on: true or on: false." }, { status: 400 });
      const now = await setAiPersonalData(venueId, body.on, admin);
      await logAction(admin, { venueId, action: "integration.ai_personal_data", detail: `Customers' personal data shown to AI assistants (MCP): ${body.on ? "on" : "off"}` });
      return NextResponse.json({ aiPersonalData: now });
    }
    default:
      return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }
}
