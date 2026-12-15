import { test } from "node:test";
import assert from "node:assert/strict";
import { prepare } from "../src/config.mjs";
import { shelly, shellyOrigin, shellyRequest } from "../src/adapters/shelly.mjs";
import { mqttAdapter, mqttOutput } from "../src/adapters/mqtt.mjs";
import { controller, desiredLights } from "../src/core.mjs";

const env = { MYSENAM_IOT_KEY: "ms_o_" + "a".repeat(32), MYSENAM_EDGE_PASSWORD: "test-password" };
const raw = { version: 2, venueId: 1, mysenamUrl: "https://booking.example",
  adapters: [{ id: "s", kind: "shelly", url: "http://192.168.1.3", deviceId: "shellypro4pm-abc", passwordEnv: "MYSENAM_EDGE_PASSWORD" }],
  outputs: [{ id: "court1", adapter: "s", courtIds: [1], output: 0, override: 0 }] };
const now = Date.parse("2026-12-14T10:00:00Z");
const booking = { courtId: 1, status: "confirmed", test: false, noShow: false, holdUntil: null,
  startsAt: "2026-12-14T10:00:00Z", endsAt: "2026-12-14T11:00:00Z" };
test("native config needs no HA, denies write keys, duplicate outputs, overrides and public IPs", async () => {
  const { config, adapter } = prepare(raw, env);
  assert.equal(config.outputs[0].autoOff, false);
  assert.equal(desiredLights({ bookings: [booking], occupancy: [] }, config, now)[0].on, true);
  await assert.rejects(adapter.set("court1:override", true));
  assert.throws(() => prepare(raw, { ...env, MYSENAM_IOT_KEY: "ms_w_" + "a".repeat(32) }));
  assert.throws(() => prepare({ ...raw, outputs: [...raw.outputs, { ...raw.outputs[0], id: "other" }] }, env));
  assert.throws(() => shellyOrigin("http://8.8.8.8"));
  assert.throws(() => shellyOrigin("http://192.168.1.3/other"));
});
test("Shelly checks identity and auth, reads switch/input, writes explicit state only", async () => {
  const calls = [];
  const driver = shelly(async (method, params) => {
    calls.push([method, params]);
    if (method === "Shelly.GetDeviceInfo") return { id: "shellypro4pm-abc", gen: 2, auth_en: true };
    if (method === "Input.GetStatus") return { id: 0, state: false };
    if (method === "Switch.GetStatus") return { id: 1, output: true };
    return { was_on: true };
  }, "shellypro4pm-abc");
  assert.equal(await driver.read({ kind: "input", channel: 0 }), false);
  assert.equal(await driver.read({ kind: "switch", channel: 1 }), true);
  await driver.set({ kind: "switch", channel: 1 }, false);
  assert.deepEqual(calls.at(-1), ["Switch.Set", { id: 1, on: false }]);
  await assert.rejects(driver.set({ kind: "input", channel: 0 }, true));
  const before = calls.filter(([method]) => method === "Switch.Set").length;
  await assert.rejects(driver.set({ kind: "switch", channel: 1 }, true, () => false));
  assert.equal(calls.filter(([method]) => method === "Switch.Set").length, before);
  await assert.rejects(shelly(async () => ({ id: "other", gen: 2, auth_en: true }), "shellypro4pm-abc").read({ kind: "switch", channel: 1 }));
  await assert.rejects(shelly(async () => ({ id: "shellypro4pm-abc", gen: 2, auth_en: false }), "shellypro4pm-abc").read({ kind: "switch", channel: 1 }));
});
test("Shelly credentials are stdin only and curl does not follow redirects", async () => {
  const req = shellyRequest("http://192.168.1.3", "my-secret", async (program, args, options) => {
    assert.equal(program, "curl"); assert.ok(args.includes("--digest"));
    assert.ok(!args.join(" ").includes("my-secret")); assert.ok(!args.includes("--location"));
    assert.ok(options.input.includes("my-secret"));
    return '{"id":0,"output":true}';
  });
  assert.equal((await req("Switch.GetStatus", { id: 0 })).output, true);
  await assert.rejects(req("Switch.Toggle"));
});
test("MQTT exact topics, fresh non-retained read, bounded non-retained explicit command", async () => {
  const calls = [];
  const adapter = mqttAdapter({ configDir: "/etc/mysenam-edge/mqtt" }, async (program, args, options) => {
    calls.push({ program, args, options }); return '{"state":"ON"}';
  });
  const target = mqttOutput({ stateTopic: "court/state", commandTopic: "court/set", format: "json-state" });
  assert.equal(await adapter.read(target), true);
  assert.equal(calls[0].program, "mosquitto_sub");
  assert.ok(calls[0].args.includes("-R") && calls[0].args.includes("--retain-as-published"));
  await adapter.set(target, false);
  assert.equal(calls[1].program, "mosquitto_pub");
  assert.ok(calls[1].args.includes('{"state":"OFF"}') && calls[1].args.includes("message-expiry-interval"));
  assert.ok(!calls[1].args.includes("-r"));
  await assert.rejects(adapter.set({ kind: "override", stateTopic: "court/manual" }, true));
  assert.throws(() => mqttOutput({ stateTopic: "court/#", commandTopic: "court/set" }));
  await assert.rejects(mqttAdapter({ configDir: "/etc/mysenam-edge/mqtt" }, async () => "unavailable").read({ stateTopic: "court/manual" }));
});
test("core dry-run, outage and override do not actuate; auto-off is opt-in", async () => {
  const { config } = prepare(raw, env);
  let bookings = [booking], fail = false, override = false, on = false;
  const writes = [];
  const cloud = async (path) => {
    if (fail) throw Error("offline");
    if (path === "/api/v1/venue") return { venue: { id: 1, timeZone: "Asia/Kuala_Lumpur", courts: [{ id: 1 }] } };
    return path.includes("bookings") ? { bookings, next: null } : { occupancy: [], next: null };
  };
  const adapter = { read: async (id) => id.endsWith(":override") ? override : on,
    set: async (_, value) => { writes.push(value); on = value; } };
  const opts = { config, cloud, adapter, clock: () => now, log: () => {} };
  await controller(opts)(); assert.deepEqual(writes, []);
  const tick = controller({ ...opts, dryRun: false });
  override = true; await tick(); assert.deepEqual(writes, []);
  override = false; await tick(); assert.deepEqual(writes, [true]);
  fail = true; assert.equal(await tick(), false);
  fail = false; bookings = []; await tick(); await tick(); assert.deepEqual(writes, [true]);
});

test("health callback describes checks, override, fault and unavailable snapshots without leaking device settings", async () => {
  const { config } = prepare({ ...raw, reportHealth: true, outputs: [
    raw.outputs[0], { ...raw.outputs[0], id: "court2", output: 1, override: 1 },
    { ...raw.outputs[0], id: "court3", output: 2, override: 2 },
  ] }, env);
  let offline = false;
  const reports = [];
  const cloud = async (path) => {
    if (offline) throw Error("offline");
    if (path === "/api/v1/venue") return { venue: { id: 1, timeZone: "Asia/Kuala_Lumpur", courts: [{ id: 1 }] } };
    return path.includes("bookings") ? { bookings: [booking], next: null } : { occupancy: [], next: null };
  };
  const adapter = {
    read: async id => {
      if (id === "court3") throw Error("local secret must not appear");
      return id === "court2:override";
    },
    set: async () => { throw Error("dry run must not write"); },
  };
  const tick = controller({ config, cloud, adapter, clock: () => now, log: () => {}, onHealth: r => reports.push(r) });
  assert.equal(config.reportHealth, true);
  assert.equal(await tick(), false);
  assert.deepEqual(reports[0], { snapshot: "ok", circuits: [
    { id: "court1", state: "checked" }, { id: "court2", state: "override" }, { id: "court3", state: "fault" },
  ] });
  offline = true;
  assert.equal(await tick(), false);
  assert.deepEqual(reports[1], { snapshot: "unavailable", circuits: config.outputs.map(o => ({ id: o.entity, state: "not_checked" })) });
  assert.equal(prepare(raw, env).config.reportHealth, false);
});
