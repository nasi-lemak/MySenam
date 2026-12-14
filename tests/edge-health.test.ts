import { beforeAll, describe, expect, it } from "vitest";

// A database of its own in memory, never the development one on disk (data/pglite), so a second run starts clean.
process.env.MYSENAM_DB = ":memory:";
import { NextRequest } from "next/server";
import { createApiKey, revokeApiKey } from "../src/lib/api-keys";
import { edgeGateways, edgeStatus, parseEdgeReport, registerEdgeGateway, removeEdgeGateway } from "../src/lib/edge-health";
import { listVenues } from "../src/lib/store";
import { POST } from "../src/app/api/v1/edge/heartbeat/route";

const body = { version: "0.2.0", mode: "dry_run", pollSeconds: 30, snapshot: "ok", circuits: [{ id: "court-1", state: "checked" }] };
const report = parseEdgeReport(body)!;
let venue: number, other: number;
const call = (key: string, raw: unknown = body) => POST(new NextRequest("http://localhost/api/v1/edge/heartbeat", {
  method: "POST", headers: { authorization: "Bearer " + key, "content-type": "application/json" }, body: JSON.stringify(raw),
}));
beforeAll(async () => {
  const venues = await listVenues();
  venue = venues[0].id; other = venues[1].id;
});
describe("edge heartbeat monitoring", () => {
  it("strictly validates bounded reports without arbitrary metadata", () => {
    expect(report).not.toBeNull();
    for (const raw of [{ ...body, venueId: 1 }, { ...body, version: "my-secret" }, { ...body, pollSeconds: 0 },
      { ...body, circuits: [body.circuits[0], body.circuits[0]] }, { ...body, circuits: [{ id: "court-1", state: "checked", ip: "192.168.1.1" }] },
      { ...body, snapshot: "unavailable" }]) expect(parseEdgeReport(raw)).toBeNull();
    expect(edgeStatus(true, null, null)).toBe("waiting");
    expect(edgeStatus(false, 100, report, 101)).toBe("disabled");
    expect(edgeStatus(true, 0, report, 151000)).toBe("stale");
    expect(edgeStatus(true, 100, { ...report, circuits: [{ id: "court-1", state: "fault" }] }, 101)).toBe("degraded");
  });
  it("requires explicit same-venue registration, rate limits, stores only latest, and respects revocation", async () => {
    const made = await createApiKey(venue, { name: "Edge test", scope: "occupancy", ownership: "venue" }, null);
    if (!made.ok) throw Error(made.error);
    const id = made.record.id;
    expect((await call(made.key)).status).toBe(403);
    expect(await registerEdgeGateway(other, id)).toBe(false);
    expect(await registerEdgeGateway(venue, id)).toBe(true);
    expect(await registerEdgeGateway(venue, id)).toBe(false);
    expect((await call(made.key, { ...body, secret: "not allowed" })).status).toBe(400);
    expect((await call(made.key)).status).toBe(200);
    expect((await call(made.key)).status).toBe(429);
    const oversized = await call(made.key, { padding: "x".repeat(8200) });
    expect(oversized.status).toBe(413);
    const row = (await edgeGateways(venue)).find(g => g.keyId === id)!;
    expect(row.status).toBe("reporting");
    expect(row.report).toEqual(report);
    expect((await edgeGateways(other)).some(g => g.keyId === id)).toBe(false);
    expect(await removeEdgeGateway(other, id)).toBe(false);
    expect(await revokeApiKey(id, venue)).toBe(true);
    expect((await call(made.key)).status).toBe(401);
    expect((await edgeGateways(venue)).find(g => g.keyId === id)?.status).toBe("disabled");
    expect(await removeEdgeGateway(venue, id)).toBe(true);
  });
  it("does not accept higher scopes or auto-register another key", async () => {
    const made = await createApiKey(venue, { name: "Read test", scope: "read" }, null);
    if (!made.ok) throw Error(made.error);
    expect(await registerEdgeGateway(venue, made.record.id)).toBe(false);
    expect((await call(made.key)).status).toBe(403);
    expect((await call("invalid")).status).toBe(401);
  });
});

describe("the dashboard's gateway list", () => {
  it("is a manager's, for their own venue only: the desk and another venue's manager are refused, and a key of another venue is never registered", async () => {
    const { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } = await import("../src/lib/admin-auth");
    const { GET, POST: change } = await import("../src/app/api/admin/edge-gateways/route");
    const cookieOf = async (venueId: number, role: "manager" | "desk", n: string) => {
      const made = await createAdmin({ name: "Gateway " + n, email: `gateway-${n}@example.my`, password: "example password", venueId, role });
      if (!made.ok) throw new Error(made.error);
      return `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}`;
    };
    const manager = await cookieOf(venue, "manager", "manager");
    const desk = await cookieOf(venue, "desk", "desk");
    const list = (cookie: string, venueId: number) => GET(new NextRequest(`http://localhost/api/admin/edge-gateways?venueId=${venueId}`, { headers: { cookie } }));
    const post = (cookie: string, payload: unknown) => change(new NextRequest("http://localhost/api/admin/edge-gateways", {
      method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(payload),
    }));
    expect((await list(manager, venue)).status).toBe(200);
    expect((await list(manager, other)).status).toBe(403);
    expect((await list(desk, venue)).status).toBe(403);
    const theirs = await createApiKey(other, { name: "Other venue's gateway", scope: "occupancy", ownership: "venue" }, null);
    if (!theirs.ok) throw new Error(theirs.error);
    expect((await post(manager, { venueId: other, keyId: theirs.record.id, action: "register" })).status).toBe(403);
    // Naming its own venue does not reach another venue's key either.
    expect((await post(manager, { venueId: venue, keyId: theirs.record.id, action: "register" })).status).toBe(409);
    expect((await post(desk, { venueId: venue, keyId: theirs.record.id, action: "register" })).status).toBe(403);
  });
});
