// A gateway's own credentials (ADR 0106): occupancy reads with its occupancy key, the heartbeat with its health key, entry
// with its entry key, and the older single venue-wide occupancy key still working for both reads and health.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepare } from "../src/config.mjs";
import { cloudClients } from "../src/main.mjs";
import { offlineSchedule } from "../src/local-state.mjs";
import { accessConfig, accessAuthorizer } from "../src/access.mjs";

const OCCUPANCY = "ms_o_" + "o".repeat(32);
const HEALTH = "ms_h_" + "h".repeat(32);
const ENTRY = "ms_e_" + "e".repeat(32);
const raw = { version: 2, venueId: 1, mysenamUrl: "https://cloud.example", adapters: [
  { id: "bms", kind: "bacnet-ip", host: "192.168.50.40", deviceInstance: 100, isolatedNetwork: true, bmsDemandOnly: true },
], outputs: [{ id: "lights", adapter: "bms", output: { demandInstance: 1, feedbackInstance: 2 }, override: 3, courtIds: [1] }] };

// A fetcher that records which key went to which path, and answers as MySenam does.
function recorder() {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ path: new URL(url).pathname, auth: init.headers.Authorization });
    return new Response(JSON.stringify(new URL(url).pathname === "/api/v1/edge/heartbeat" ? { ok: true } : { venue: { id: 1 } }),
      { status: 200, headers: { "content-type": "application/json", date: new Date().toUTCString() } });
  };
  return { calls, fetcher };
}

test("a single venue-wide occupancy key still reads occupancy and reports health, as before", async () => {
  const { config } = prepare({ ...raw, reportHealth: true }, { MYSENAM_IOT_KEY: OCCUPANCY });
  assert.equal(config.credentials, "venue-wide");
  assert.equal(config.key, OCCUPANCY);
  assert.equal(config.healthKey, OCCUPANCY);
  const { calls, fetcher } = recorder();
  const { cloud, health } = cloudClients(config, fetcher);
  await cloud("/api/v1/venue");
  await health("/api/v1/edge/heartbeat", { version: "0.9.0" });
  assert.deepEqual(calls.map(c => c.auth), ["Bearer " + OCCUPANCY, "Bearer " + OCCUPANCY]);
  // Without reportHealth nothing reports, and no health client exists.
  const quiet = prepare(raw, { MYSENAM_IOT_KEY: OCCUPANCY }).config;
  assert.equal(quiet.healthKey, undefined);
  assert.equal(cloudClients(quiet, fetcher).health, null);
});

test("a gateway's own keys: occupancy reads with the occupancy key, the heartbeat with the health key, never crossed", async () => {
  const { config } = prepare({ ...raw, credentials: "gateway", reportHealth: true }, { MYSENAM_IOT_KEY: OCCUPANCY, MYSENAM_HEALTH_KEY: HEALTH });
  assert.equal(config.credentials, "gateway");
  assert.equal(config.key, OCCUPANCY);
  assert.equal(config.healthKey, HEALTH);
  const { calls, fetcher } = recorder();
  const { cloud, health } = cloudClients(config, fetcher);
  await cloud("/api/v1/venue");
  await cloud("/api/v1/bookings?from=2026-12-14&to=2026-12-16&limit=1000");
  await health("/api/v1/edge/heartbeat", { version: "0.9.0" });
  assert.deepEqual(calls, [
    { path: "/api/v1/venue", auth: "Bearer " + OCCUPANCY },
    { path: "/api/v1/bookings", auth: "Bearer " + OCCUPANCY },
    { path: "/api/v1/edge/heartbeat", auth: "Bearer " + HEALTH },
  ]);
  // A venue-wide occupancy key can be paired with a gateway's health key too.
  assert.equal(prepare({ ...raw, reportHealth: true }, { MYSENAM_IOT_KEY: OCCUPANCY, MYSENAM_HEALTH_KEY: HEALTH }).config.healthKey, HEALTH);
});

test("the keys are checked before anything is asked: each in its own variable, of its own kind", () => {
  const gateway = { ...raw, credentials: "gateway" };
  // MySenam refuses a gateway's own occupancy key for health, so reporting health with gateway keys needs the health key.
  assert.throws(() => prepare({ ...gateway, reportHealth: true }, { MYSENAM_IOT_KEY: OCCUPANCY }), /health-key-required/);
  assert.equal(prepare(gateway, { MYSENAM_IOT_KEY: OCCUPANCY }).config.healthKey, undefined);
  // A health key set where nothing reports would look like monitoring that is not happening.
  assert.throws(() => prepare(gateway, { MYSENAM_IOT_KEY: OCCUPANCY, MYSENAM_HEALTH_KEY: HEALTH }), /health-key-without-report/);
  for (const key of [OCCUPANCY, ENTRY, "ms_h_short", ""])
    assert.throws(() => prepare({ ...gateway, reportHealth: true }, { MYSENAM_IOT_KEY: OCCUPANCY, MYSENAM_HEALTH_KEY: key }), /health-key-format/);
  for (const key of [HEALTH, ENTRY, undefined])
    assert.throws(() => prepare({ ...gateway, reportHealth: true }, { MYSENAM_IOT_KEY: key, MYSENAM_HEALTH_KEY: HEALTH }), /occupancy-key-required/);
  for (const credentials of ["broad", "", null, true])
    assert.throws(() => prepare({ ...raw, credentials }, { MYSENAM_IOT_KEY: OCCUPANCY }), /edge-credentials/);
});

test("the door client sends its entry key only, whatever lighting keys are set", async () => {
  const env = { MYSENAM_ENTRY_KEY: ENTRY, MYSENAM_IOT_KEY: OCCUPANCY, MYSENAM_HEALTH_KEY: HEALTH };
  const config = accessConfig({ version: 1, mysenamUrl: "https://cloud.example", door: 7, mode: "observe" }, env);
  assert.equal(config.key, ENTRY);
  for (const key of [OCCUPANCY, HEALTH]) assert.throws(() => accessConfig({ version: 1, mysenamUrl: "https://cloud.example", door: 7, mode: "observe" }, { MYSENAM_ENTRY_KEY: key }), /entry-key-required/);
  const auths = [];
  const fetcher = async (_url, init) => {
    auths.push(init.headers.Authorization);
    return new Response(JSON.stringify({ allow: false, reason: "unknown_credential" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  await accessAuthorizer(config, { fetcher }).check("mse_" + "a".repeat(32));
  assert.deepEqual(auths, ["Bearer " + ENTRY]);
});

test("the offline schedule is sealed with the occupancy key: a gateway's own works, a health key changes nothing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "edge-credentials-"));
  try {
    const settings = { enabled: true, ordinaryLightingOnly: true, outputs: ["lights"] };
    const configured = (env) => prepare({ ...raw, credentials: "gateway", reportHealth: true, offlineSchedule: settings }, env).config;
    // As localState (src/main.mjs) opens it: sealed with config.key, in one boot.
    const open = (config) => offlineSchedule({ dir, venueId: config.venueId, outputs: config.outputs, settings: config.offlineSchedule,
      key: config.key, bootId: "00000000-0000-4000-8000-000000000000", uptimeMs: () => 0 });
    const now = Date.now();
    const first = open(configured({ MYSENAM_IOT_KEY: OCCUPANCY, MYSENAM_HEALTH_KEY: HEALTH }));
    assert.equal(await first.remember([{ courtId: 1, lo: now - 60000, hi: now + 600000 }], now), true);
    // Read back from the file by a fresh start with the same occupancy key and another health key: accepted.
    const plan = await open(configured({ MYSENAM_IOT_KEY: OCCUPANCY, MYSENAM_HEALTH_KEY: "ms_h_" + "x".repeat(32) })).plan(now);
    assert.equal(plan.ok, true, plan.reason);
    assert.equal(plan.on("lights", now), true);
    // Another occupancy key (a rotated one, or another gateway's) cannot produce a file this one accepts.
    assert.equal((await open(configured({ MYSENAM_IOT_KEY: "ms_o_" + "z".repeat(32), MYSENAM_HEALTH_KEY: HEALTH })).plan(now)).ok, false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
