import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest, NextResponse } from "next/server";
import * as gatewaysRoute from "../src/app/api/admin/gateways/route";
import * as integrationsRoute from "../src/app/api/admin/integrations/route";
import { GET as availabilityGet } from "../src/app/api/v1/availability/route";
import { GET as bookingsGet } from "../src/app/api/v1/bookings/route";
import { GET as changesGet } from "../src/app/api/v1/changes/route";
import { POST as heartbeat } from "../src/app/api/v1/edge/heartbeat/route";
import { POST as checkRoute } from "../src/app/api/v1/entry/check/route";
import { GET as occupancyGet } from "../src/app/api/v1/occupancy/route";
import { GET as venueGet } from "../src/app/api/v1/venue/route";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, type Admin } from "../src/lib/admin-auth";
import { apiCaller, createApiKey, listApiKeys, MAX_KEYS, reassignApiKey } from "../src/lib/api-keys";
import { getDb } from "../src/lib/db";
import { edgeGateways, registerEdgeGateway } from "../src/lib/edge-health";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createOutage } from "../src/lib/outages";
import { createResources } from "../src/lib/resources";
import { createBooking, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { addGatewayCredential, createGateway, decommissionGateway, listGateways } from "../src/lib/venue-gateways";

/**
 * A gateway's own credentials (ADR 0106; lib/venue-gateways.ts, lib/api-keys.ts): one key per capability (occupancy of the
 * courts it was given, health reports, entry at one door), each identifiable, revocable and rotated on its own, held hashed,
 * logged; decommissioning stops them all; the venue's own venue-wide keys keep working and are marked broad.
 */

let n = 0;
const today = todayISO();
const tomorrow = addDays(today, 1);
const later = addDays(today, 2);

interface Place {
  venueId: number;
  courts: number[];
  manager: Admin;
  managerCookie: string;
  deskCookie: string;
}

async function place(name: string): Promise<Place> {
  const v = await createVenue({ name, area: "Petaling Jaya", address: `${++n} Jalan Gerbang`, phone: `0315${String(n).padStart(6, "0")}`, openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  const r = await createResources({ venueId: v.venue.id, sport: "badminton", count: 3, offPeakRate: 15, peakRate: 25 });
  if (!r.ok) throw new Error(r.error);
  const m = await createAdmin({ name: `${name} Manager`, email: `m${++n}@gateway.test`, password: "a long enough password", venueId: v.venue.id, role: "manager" });
  const d = await createAdmin({ name: `${name} Desk`, email: `d${++n}@gateway.test`, password: "a long enough password", venueId: v.venue.id, role: "desk" });
  if (!m.ok || !d.ok) throw new Error("admin");
  return {
    venueId: v.venue.id,
    courts: r.courts.map((c) => c.id),
    manager: m.admin,
    managerCookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(m.admin.id)).token}`,
    deskCookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(d.admin.id)).token}`,
  };
}

let ip = 1;
const get = (url: string, key: string) => new NextRequest(`http://localhost${url}`, { headers: { authorization: `Bearer ${key}`, "x-forwarded-for": `198.51.100.${ip++ % 250}` } });
const report = { version: "0.2.0", mode: "dry_run", pollSeconds: 30, snapshot: "ok", circuits: [{ id: "court-1", state: "checked" }] };
const beat = (key: string) =>
  heartbeat(new NextRequest("http://localhost/api/v1/edge/heartbeat", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(report) }));
const admin = (cookie: string, body: unknown, route: { POST: (r: NextRequest) => Promise<Response> } = gatewaysRoute) =>
  route.POST(new NextRequest("http://localhost/api/admin/gateways", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) }));
const keyOf = (secrets: { capability: string; key: string }[], capability: string) => secrets.find((s) => s.capability === capability)!.key;

let p: Place;
beforeAll(async () => {
  p = await place("Gate Hall");
  // A booking on each court tomorrow, so what a key reads shows whose courts it is.
  for (const court of p.courts) {
    const made = await createBooking({ courtId: court, date: tomorrow, hours: [10], name: "Ben Booker", phone: `0175${String(++n).padStart(6, "0")}` });
    if (!made.ok) throw new Error(made.error);
    // And an outage the day after, which is what the occupancy feed carries.
    expect(await createOutage({ courtId: court, startsOn: later, endsOn: later, reason: "Resurfacing", adminId: p.manager.id })).toMatchObject({ ok: true });
  }
});
afterEach(async () => {
  await resetRateLimits();
});

describe("a gateway's own keys", () => {
  it("are made by a manager, one per capability, shown once, named after the gateway, held hashed and logged", async () => {
    const res = await admin(p.managerCookie, { venueId: p.venueId, action: "create", name: "Hall A cabinet", occupancy: { courts: [p.courts[0]] }, health: true, entry: { door: p.courts[1] } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { gateway: { id: number; credentials: { scope: string; name: string; courtIds: number[]; entryCourtId: number | null; broad: boolean }[] }; secrets: { capability: string; key: string }[] };
    expect(body.secrets.map((s) => s.capability).sort()).toEqual(["entry", "health", "occupancy"]);
    expect(keyOf(body.secrets, "occupancy")).toMatch(/^ms_o_/);
    expect(keyOf(body.secrets, "health")).toMatch(/^ms_h_/);
    expect(keyOf(body.secrets, "entry")).toMatch(/^ms_e_/);
    const creds = body.gateway.credentials;
    expect(creds.map((c) => c.name).sort()).toEqual(["Hall A cabinet: entry", "Hall A cabinet: health", "Hall A cabinet: occupancy"]);
    expect(creds.find((c) => c.scope === "occupancy")).toMatchObject({ courtIds: [p.courts[0]], broad: false });
    expect(creds.find((c) => c.scope === "entry")).toMatchObject({ entryCourtId: p.courts[1], broad: false });
    // Never the secret itself in the database, the list or the log.
    const stored = JSON.stringify(await getDb().prepare("SELECT * FROM venue_api_keys WHERE gateway_id = ?").all(body.gateway.id));
    const listed = JSON.stringify(await listGateways(p.venueId));
    const logged = JSON.stringify(await listActivity([p.venueId]));
    for (const s of body.secrets) for (const text of [stored, listed, logged]) expect(text).not.toContain(s.key);
    expect(logged).toContain("Gateway made: Hall A cabinet");
    // Its health shows from the start, waiting for its first report.
    expect((await edgeGateways(p.venueId)).find((g) => g.name === "Hall A cabinet")).toMatchObject({ status: "waiting", broad: false });
  });

  it("an occupancy key reads its own courts only, through the venue, bookings, occupancy and the change feed, and nothing else", async () => {
    const made = await createGateway(p.venueId, { name: "Lights east", occupancy: { courts: [p.courts[0], p.courts[2]] } }, p.manager);
    if (!made.ok) throw new Error(made.error);
    const key = keyOf(made.secrets, "occupancy");
    const venue = (await (await venueGet(get("/api/v1/venue", key))).json()) as { venue: { courts: { id: number }[] } };
    expect(venue.venue.courts.map((c) => c.id).sort()).toEqual([p.courts[0], p.courts[2]].sort());
    const bookings = (await (await bookingsGet(get(`/api/v1/bookings?from=${tomorrow}&to=${tomorrow}`, key))).json()) as { bookings: { courtId: number; name?: unknown; phone?: unknown }[] };
    expect(bookings.bookings.map((b) => b.courtId).sort()).toEqual([p.courts[0], p.courts[2]].sort());
    expect(JSON.stringify(bookings)).not.toContain("Ben Booker");
    expect((await bookingsGet(get(`/api/v1/bookings?from=${tomorrow}&to=${tomorrow}&courtId=${p.courts[1]}`, key))).status).toBe(404);
    const occ = (await (await occupancyGet(get(`/api/v1/occupancy?from=${tomorrow}&to=${later}`, key))).json()) as { occupancy: { courtId: number }[] };
    expect(occ.occupancy.map((o) => o.courtId).sort()).toEqual([p.courts[0], p.courts[2]].sort());
    expect(occ.occupancy.every((o) => o.courtId === p.courts[0] || o.courtId === p.courts[2])).toBe(true);
    expect((await occupancyGet(get(`/api/v1/occupancy?from=${tomorrow}&to=${tomorrow}&courtId=${p.courts[1]}`, key))).status).toBe(404);
    const changes = await changesGet(get("/api/v1/changes", key));
    expect(changes.status).toBe(200);
    const feed = (await changes.json()) as { events: { data: { booking?: { courtId: number }; occupancy?: { courtId: number } } }[] };
    for (const e of feed.events) {
      const court = e.data.booking?.courtId ?? e.data.occupancy?.courtId;
      if (court !== undefined) expect([p.courts[0], p.courts[2]]).toContain(court);
    }
    // Not availability (a route that is not kept to its courts), not MCP, no health report, nobody let in.
    expect((await availabilityGet(get(`/api/v1/availability?date=${tomorrow}`, key))).status).toBe(403);
    const mcp = await apiCaller(get("/api/mcp", key), "availability");
    expect(mcp instanceof NextResponse && mcp.status).toBe(403);
    expect((await beat(key)).status).toBe(403);
    expect((await checkRoute(new NextRequest("http://localhost/api/v1/entry/check", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ credential: "mse_" + "x".repeat(32) }) }))).status).toBe(403);
  });

  it("a health key reports its gateway's health and reads nothing", async () => {
    const made = await createGateway(p.venueId, { name: "Pi in the store", health: true }, p.manager);
    if (!made.ok) throw new Error(made.error);
    const key = keyOf(made.secrets, "health");
    expect((await beat(key)).status).toBe(200);
    expect((await edgeGateways(p.venueId)).find((g) => g.name === "Pi in the store")).toMatchObject({ status: "reporting", broad: false });
    expect((await venueGet(get("/api/v1/venue", key))).status).toBe(403);
    expect((await occupancyGet(get(`/api/v1/occupancy?from=${tomorrow}&to=${tomorrow}`, key))).status).toBe(403);
    expect((await bookingsGet(get(`/api/v1/bookings?from=${tomorrow}&to=${tomorrow}`, key))).status).toBe(403);
    expect((await changesGet(get("/api/v1/changes", key))).status).toBe(403);
  });

  it("an entry key answers for its own door only", async () => {
    const v = await place("Door Hall");
    const made = await createGateway(v.venueId, { name: "Turnstile", entry: { door: v.courts[0] } }, v.manager);
    if (!made.ok) throw new Error(made.error);
    const key = keyOf(made.secrets, "entry");
    const ask = async (door?: number) =>
      (await (await checkRoute(new NextRequest("http://localhost/api/v1/entry/check", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip++ % 250}` }, body: JSON.stringify({ credential: "mse_" + "x".repeat(32), ...(door ? { door } : {}) }) }))).json()) as { reason: string };
    expect(await ask(v.courts[1])).toMatchObject({ reason: "wrong_door" });
    expect((await venueGet(get("/api/v1/venue", key))).status).toBe(403);
  });

  it("are revoked and rotated one at a time; decommissioning stops every one and its health", async () => {
    const made = await createGateway(p.venueId, { name: "Hall B cabinet", occupancy: { courts: [p.courts[1]] }, health: true }, p.manager);
    if (!made.ok) throw new Error(made.error);
    const occKey = keyOf(made.secrets, "occupancy");
    const healthKey = keyOf(made.secrets, "health");
    const occ = made.gateway.credentials.find((c) => c.scope === "occupancy")!;
    // A second working key for a capability it has is refused; after revoking it, one can be added.
    expect(await addGatewayCredential(p.venueId, made.gateway.id, { occupancy: { courts: [p.courts[0]] } }, p.manager)).toMatchObject({ ok: false, status: 409 });
    const revoked = await admin(p.managerCookie, { venueId: p.venueId, action: "revoke", id: occ.id }, integrationsRoute);
    expect(revoked.status).toBe(200);
    expect((await venueGet(get("/api/v1/venue", occKey))).status).toBe(401);
    expect((await beat(healthKey)).status).toBe(200); // the other key goes on
    const added = await admin(p.managerCookie, { venueId: p.venueId, action: "add", gatewayId: made.gateway.id, occupancy: { courts: [p.courts[0]] } });
    expect(added.status).toBe(200);
    const occ2 = keyOf(((await added.json()) as { secrets: { capability: string; key: string }[] }).secrets, "occupancy");
    expect((await venueGet(get("/api/v1/venue", occ2))).status).toBe(200);

    // Rotated: the new key works, the old one for its overlap, with the same courts.
    const id2 = (await listGateways(p.venueId)).find((g) => g.id === made.gateway.id)!.credentials.find((c) => c.scope === "occupancy" && !c.revokedAt)!.id;
    const rotated = await admin(p.managerCookie, { venueId: p.venueId, action: "rotate", kind: "key", id: id2 }, integrationsRoute);
    expect(rotated.status).toBe(200);
    const newKey = ((await rotated.json()) as { key: string }).key;
    for (const k of [newKey, occ2]) {
      const seen = (await (await venueGet(get("/api/v1/venue", k))).json()) as { venue: { courts: { id: number }[] } };
      expect(seen.venue.courts.map((c) => c.id)).toEqual([p.courts[0]]);
    }

    // Decommissioned: every key stops, the old one included, and its health row goes; asked again, nothing more.
    const gone = await admin(p.managerCookie, { venueId: p.venueId, action: "decommission", gatewayId: made.gateway.id });
    expect(gone.status).toBe(200);
    for (const k of [newKey, occ2]) expect((await venueGet(get("/api/v1/venue", k))).status).toBe(401);
    expect((await beat(healthKey)).status).toBe(401);
    expect((await edgeGateways(p.venueId)).some((g) => g.name === "Hall B cabinet")).toBe(false);
    const listed = (await listGateways(p.venueId)).find((g) => g.id === made.gateway.id)!;
    expect(listed).toMatchObject({ decommissionedBy: "Gate Hall Manager" });
    expect(listed.credentials.every((c) => c.revokedAt !== null)).toBe(true);
    expect(await decommissionGateway(p.venueId, made.gateway.id, p.manager)).toMatchObject({ ok: true, revoked: 0 });
    expect(await addGatewayCredential(p.venueId, made.gateway.id, { health: true }, p.manager)).toMatchObject({ ok: false, status: 404 });
    expect((await listActivity([p.venueId])).some((a) => a.detail?.startsWith("Gateway decommissioned: Hall B cabinet"))).toBe(true);
  });

  it("are a manager's of the venue: the desk, another venue's manager and a court of another venue are refused", async () => {
    const other = await place("Other Hall");
    expect((await admin(p.deskCookie, { venueId: p.venueId, action: "create", name: "Desk's gateway", health: true })).status).toBe(403);
    expect((await gatewaysRoute.GET(new NextRequest(`http://localhost/api/admin/gateways?venueId=${p.venueId}`, { headers: { cookie: p.deskCookie } }))).status).toBe(403);
    expect((await admin(other.managerCookie, { venueId: p.venueId, action: "create", name: "Intruder", health: true })).status).toBe(403);
    const theirs = await admin(p.managerCookie, { venueId: p.venueId, action: "create", name: "Borrowed", occupancy: { courts: [other.courts[0]] } });
    expect(theirs.status).toBe(400);
    // Another venue's gateway is not reached by naming one's own venue.
    const mine = await createGateway(p.venueId, { name: "Mine", health: true }, p.manager);
    if (!mine.ok) throw new Error(mine.error);
    expect((await admin(other.managerCookie, { venueId: other.venueId, action: "decommission", gatewayId: mine.gateway.id })).status).toBe(404);
    expect((await admin(p.managerCookie, { venueId: p.venueId, action: "create", name: "Nothing" })).status).toBe(400);
  });

  it("are not the venue's own keys: no health key made there, none reassigned, none counted against its ten", async () => {
    expect(await createApiKey(p.venueId, { name: "Sneaky health", scope: "health", ownership: "venue" }, null)).toMatchObject({ ok: false });
    const g = (await listGateways(p.venueId)).find((x) => !x.decommissionedAt && x.credentials.length > 0)!;
    expect(await reassignApiKey(g.credentials[0].id, p.venueId, "venue", p.manager)).toMatchObject({ ok: false, status: 409 });
    const own = (await listApiKeys(p.venueId)).filter((k) => k.gatewayId === null && !k.revokedAt).length;
    for (let i = own; i < MAX_KEYS; i++) expect((await createApiKey(p.venueId, { name: `Own ${i}`, scope: "read", ownership: "venue" }, null)).ok).toBe(true);
    expect((await createApiKey(p.venueId, { name: "One too many", scope: "read", ownership: "venue" }, null)).ok).toBe(false);
  });
});

describe("the venue's own venue-wide keys", () => {
  it("keep working as before, marked broad, and a registered occupancy key still reports health", async () => {
    const v = await place("Legacy Hall");
    const occ = await createApiKey(v.venueId, { name: "Old lights", scope: "occupancy", ownership: "venue" }, null);
    const door = await createApiKey(v.venueId, { name: "Old turnstile", scope: "entry", ownership: "venue" }, null);
    const bound = await createApiKey(v.venueId, { name: "Bound turnstile", scope: "entry", ownership: "venue", door: v.courts[0] }, null);
    if (!occ.ok || !door.ok || !bound.ok) throw new Error("key");
    const keys = await listApiKeys(v.venueId);
    expect(keys.find((k) => k.id === occ.record.id)).toMatchObject({ broad: true, gatewayId: null });
    expect(keys.find((k) => k.id === door.record.id)).toMatchObject({ broad: true });
    expect(keys.find((k) => k.id === bound.record.id)).toMatchObject({ broad: false, entryCourtId: v.courts[0] });
    const venue = (await (await venueGet(get("/api/v1/venue", occ.key))).json()) as { venue: { courts: unknown[] } };
    expect(venue.venue.courts.length).toBe(3);
    expect((await beat(occ.key)).status).toBe(403); // not registered
    expect(await registerEdgeGateway(v.venueId, occ.record.id)).toBe(true);
    expect((await beat(occ.key)).status).toBe(200);
    expect((await edgeGateways(v.venueId)).find((g) => g.keyId === occ.record.id)).toMatchObject({ broad: true, status: "reporting" });
    // A gateway's own key is never registered as an old-style one.
    const gw = await createGateway(v.venueId, { name: "New", occupancy: { courts: [v.courts[0]] } }, v.manager);
    if (!gw.ok) throw new Error(gw.error);
    expect(await registerEdgeGateway(v.venueId, gw.gateway.credentials[0].id)).toBe(false);
  });
});
