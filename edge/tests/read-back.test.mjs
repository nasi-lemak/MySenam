// B179: bounded read-back settling for devices that report their new state a moment late.
import test from "node:test";
import assert from "node:assert/strict";
import { controller, readBackDelays } from "../src/core.mjs";
import { prepare } from "../src/config.mjs";

const epoch = Date.parse("2026-12-14T12:00:00Z");
const booking = courtId => ({ courtId, status: "confirmed", test: false, noShow: false, holdUntil: null,
  startsAt: new Date(epoch - 60000).toISOString(), endsAt: new Date(epoch + 3600000).toISOString() });
const venue = { venue: { id: 1, timeZone: "Asia/Kuala_Lumpur", courts: [{ id: 1 }, { id: 2 }, { id: 3 }] } };
const cloudOf = courts => async path => path === "/api/v1/venue" ? venue :
  path.includes("/bookings") ? { bookings: courts.map(booking), next: null } : { occupancy: [], next: null };

// A rig with virtual time: sleeping advances the clocks, and each device reports a command's
// state only `latency` ms after it was sent.
function rig({ latency = {}, delays = {}, failRead = new Set(), overrideAt = {} } = {}) {
  let time = 0;
  const outputs = ["one", "two", "three"].map((id, i) => ({ entity: id, override: id + ":override", courtIds: [i + 1], autoOff: false }));
  const state = new Map(outputs.map(o => [o.entity, { value: false, pending: null }]));
  const writes = [], logs = [], reports = [];
  const adapter = {
    readBack: id => ({ delaysMs: delays[id] ?? [], confirmation: "device_state" }),
    async read(id) {
      if (id.endsWith(":override")) { const at = overrideAt[id.split(":")[0]]; return at !== undefined && time >= at; }
      if (failRead.has(id)) throw Error("timeout");
      const s = state.get(id);
      if (s.pending && time >= s.pending.at) { s.value = s.pending.value; s.pending = null; }
      return s.value;
    },
    async set(id, on) {
      writes.push([id, on]);
      state.get(id).pending = { value: on, at: time + (latency[id] ?? 0) };
      return "acknowledged";
    },
  };
  const tick = controller({ config: { venueId: 1, pollSeconds: 30, leadMinutes: 0, tailMinutes: 0, outputs },
    cloud: cloudOf([1, 2, 3]), adapter, dryRun: false, clock: () => epoch + time, monotonic: () => time,
    sleep: async ms => { time += ms; }, log: line => logs.push(line), onHealth: (r, d) => reports.push({ r, d }) });
  return { tick, writes, logs, reports, state, advance: ms => { time += ms; }, circuit: id => reports.at(-1).r.circuits.find(c => c.id === id).state,
    detail: id => reports.at(-1).d.details.find(d => d.id === id) };
}

test("a slow device confirmed after a settling delay is checked, not a fault, and commanded once", async () => {
  const r = rig({ latency: { one: 800 }, delays: { one: [1000, 2000] } });
  assert.equal(await r.tick(), true);
  assert.deepEqual(r.writes.filter(([id]) => id === "one"), [["one", true]]);
  assert.equal(r.circuit("one"), "checked");
  assert.deepEqual({ ...r.detail("one") }, { id: "one", on: true, source: "snapshot", command: "acknowledged", confirmation: "device_state", readBacks: 2 });
  assert.ok(r.logs.some(l => l.startsWith("one on: command acknowledged; confirmed by the device's reported state after 2 reads")));
});

test("a response later than every settling delay is a visible fault and the command is not repeated", async () => {
  const r = rig({ latency: { one: 5000 }, delays: { one: [1000, 2000] } });
  assert.equal(await r.tick(), false);
  assert.deepEqual(r.writes.filter(([id]) => id === "one"), [["one", true]]);
  assert.equal(r.circuit("one"), "fault");
  assert.equal(r.detail("one").confirmation, "unconfirmed");
  assert.equal(r.detail("one").readBacks, 3);
  assert.ok(r.logs.some(l => l.startsWith("one on: command acknowledged; not confirmed after 3 reads; fault")));
  // The next poll, 30 s later, reads the state the device now reports and sends nothing.
  r.advance(30000);
  await r.tick();
  assert.deepEqual(r.writes.filter(([id]) => id === "one"), [["one", true]]);
  assert.equal(r.circuit("one"), "checked");
});

test("without settling delays, a late device is a fault on the cycle (the other adapters' contract)", async () => {
  const r = rig({ latency: { one: 500 } });
  assert.equal(await r.tick(), false);
  assert.equal(r.circuit("one"), "fault");
  assert.equal(r.detail("one").readBacks, 1);
});

test("a read-back that times out every time is unknown, a fault, with one command", async () => {
  let commanded = false;
  const outputs = [{ entity: "one", override: "one:override", courtIds: [1], autoOff: false }];
  const writes = [];
  let time = 0;
  const reports = [];
  const tick = controller({ config: { venueId: 1, pollSeconds: 30, leadMinutes: 0, tailMinutes: 0, outputs }, cloud: cloudOf([1]), dryRun: false,
    adapter: { readBack: () => ({ delaysMs: [1000, 1000], confirmation: "device_state" }),
      async read(id) { if (id.endsWith(":override")) return false; if (commanded) throw Error("timeout"); return false; },
      async set(id, on) { writes.push([id, on]); commanded = true; return "acknowledged"; } },
    clock: () => epoch + time, monotonic: () => time, sleep: async ms => { time += ms; }, log: () => {}, onHealth: (x, d) => reports.push({ x, d }) });
  assert.equal(await tick(), false);
  assert.deepEqual(writes, [["one", true]]);
  assert.equal(reports[0].x.circuits[0].state, "fault");
  assert.equal(reports[0].d.details[0].confirmation, "unknown");
  assert.equal(reports[0].d.details[0].readBacks, 3);
});

test("a manual override switched on while settling ends the read-back as an override, with nothing more sent", async () => {
  const r = rig({ latency: { one: 10000 }, delays: { one: [1000, 2000] }, overrideAt: { one: 500 } });
  await r.tick();
  assert.deepEqual(r.writes.filter(([id]) => id === "one"), [["one", true]]);
  assert.equal(r.circuit("one"), "override");
  assert.equal(r.detail("one").confirmation, "unconfirmed");
  assert.ok(r.logs.includes("one manual override during read-back; nothing more sent"));
});

test("a slow or failing circuit does not stop the others being commanded and confirmed", async () => {
  const r = rig({ latency: { one: 9000, two: 1500 }, delays: { one: [1000, 2000], two: [1000, 2000] } });
  assert.equal(await r.tick(), false);
  assert.deepEqual(r.writes.map(([id]) => id).sort(), ["one", "three", "two"]);
  assert.equal(r.circuit("one"), "fault");
  assert.equal(r.circuit("two"), "checked");
  assert.equal(r.circuit("three"), "checked");
  assert.equal(r.detail("three").readBacks, 1);
});

test("settling stops at the cycle's time bound: a later read is never used to conclude", async () => {
  const r = rig({ latency: { one: 30000, two: 30000, three: 30000 }, delays: { one: [5000, 3000], two: [5000, 3000], three: [5000, 3000] } });
  assert.equal(await r.tick(), false);
  // 16 s for the first two circuits; the third runs out of the 20 s bound during its first wait.
  assert.equal(r.writes.length, 3);
  assert.deepEqual(r.reports.at(-1).r.circuits.map(c => c.state), ["fault", "fault", "fault"]);
});

test("stale MQTT feedback: the state published before the command is not taken as confirmation", async () => {
  let time = 0, relay = false, reported = false, commandAt = null;
  const run = async (program, args) => {
    const topic = args[args.indexOf("-t") + 1];
    if (program === "mosquitto_pub") { relay = args[args.indexOf("-m") + 1] === "ON"; commandAt = time; return ""; }
    if (topic.endsWith("/manual")) return "OFF";
    // The device publishes its state once a second; the relay's new state appears 1.2 s after the command.
    if (commandAt !== null && time - commandAt >= 1200) reported = relay;
    return reported ? "ON" : "OFF";
  };
  const { config, adapter } = prepare({ version: 2, venueId: 1, mysenamUrl: "https://cloud.example",
    adapters: [{ id: "mqtt", kind: "mqtt", configDir: "/etc/mysenam-edge/mqtt" }],
    outputs: [{ id: "one", adapter: "mqtt", output: { stateTopic: "venue/c1/state", commandTopic: "venue/c1/set" }, override: "venue/c1/manual", courtIds: [1] }] },
  { MYSENAM_IOT_KEY: "ms_o_" + "a".repeat(32) }, { run });
  assert.deepEqual(adapter.readBack("one"), { delaysMs: [1000, 2000], confirmation: "device_state" });
  const reports = [];
  const tick = controller({ config, cloud: cloudOf([1]), adapter, dryRun: false, clock: () => epoch + time, monotonic: () => time,
    sleep: async ms => { time += ms; }, log: () => {}, onHealth: (x, d) => reports.push({ x, d }) });
  assert.equal(await tick(), true);
  assert.equal(reports[0].x.circuits[0].state, "checked");
  assert.equal(reports[0].d.details[0].readBacks, 3);
});

test("adapters' settling is bounded and labelled by what confirms them", () => {
  assert.deepEqual(readBackDelays(undefined, [1000]), [1000]);
  assert.deepEqual(readBackDelays([200, 5000, 2800]), [200, 5000, 2800]);
  for (const bad of [[50], [5001], [3000, 3000, 3000], [1, 2, 3, 4], "1000", [1000.5]]) assert.throws(() => readBackDelays(bad), /read-back-delays/);
  const env = { MYSENAM_IOT_KEY: "ms_o_" + "a".repeat(32), MYSENAM_EDGE_HA_TOKEN: "t" };
  const raw = { version: 2, venueId: 1, mysenamUrl: "https://cloud.example", adapters: [
    { id: "ha", kind: "home-assistant", url: "http://127.0.0.1:8123", tokenEnv: "MYSENAM_EDGE_HA_TOKEN", readBackDelaysMs: [500] },
    { id: "plc", kind: "modbus-tcp", host: "192.168.50.20", unitId: 1, isolatedNetwork: true },
  ], outputs: [
    { id: "one", adapter: "ha", output: "light.court1", override: "input_boolean.m1", courtIds: [1] },
    { id: "two", adapter: "plc", output: { coil: 1, feedbackInput: 2 }, override: 3, courtIds: [2] },
  ] };
  const { adapter } = prepare(raw, env);
  assert.deepEqual(adapter.readBack("one"), { delaysMs: [500], confirmation: "device_state" });
  assert.deepEqual(adapter.readBack("two"), { delaysMs: [], confirmation: "independent_feedback" });
  assert.throws(() => adapter.readBack("one:override"));
  assert.throws(() => prepare({ ...raw, adapters: [{ ...raw.adapters[0], readBackDelaysMs: [9000] }, raw.adapters[1]] }, env), /read-back-delays/);
  // The legacy Home Assistant configuration settles as the v2 one does by default.
  const legacy = prepare({ venueId: 9, mysenamUrl: "https://booking.example", homeAssistantUrl: "http://127.0.0.1:8123",
    outputs: [{ entity: "switch.court", courtIds: [1], override: "input_boolean.manual" }] }, { MYSENAM_IOT_KEY: env.MYSENAM_IOT_KEY, MYSENAM_HA_TOKEN: "t" });
  assert.deepEqual(legacy.adapter.readBack("switch.court"), { delaysMs: [1000, 2000], confirmation: "device_state" });
});
