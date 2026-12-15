// ADR 0107: sessions in progress remembered across restarts, and the optional on-only offline schedule.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile, chmod } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { controller, snapshotFailure } from "../src/core.mjs";
import { prepare } from "../src/config.mjs";
import { holdStore, offlineSchedule, offlineScheduleConfig, checkStateDir, HOLD_STATE_MAX_AGE_MS, UNTRUSTED_HOLD_MS } from "../src/local-state.mjs";
import { localState } from "../src/main.mjs";

const epoch = Date.parse("2026-12-14T12:00:00Z"); // 20:00 in Kuala Lumpur
const iso = m => new Date(epoch + m * 60000).toISOString();
const booking = (courtId, lo, hi) => ({ courtId, status: "confirmed", test: false, noShow: false, holdUntil: null, startsAt: iso(lo), endsAt: iso(hi) });
const KEY = "ms_o_" + "k".repeat(32);
const BOOT = "0f3c2a5e-1111-4222-8333-444455556666";
const unreachable = () => { throw new TypeError("fetch failed"); };

async function stateDir() { return mkdtemp(join(tmpdir(), "edge-state-")); }

// Three lighting circuits, courts 1–3, automatic off on; the clocks move together unless told otherwise.
function rig(dir, { autoOff = true, approved, maxAgeMinutes = 240, bootId = BOOT, dryRun = false, clocks } = {}) {
  const c = clocks ?? { wall: epoch, mono: 0, boot: 1000000 };
  const outputs = [1, 2, 3].map(id => ({ entity: "light" + id, override: "manual" + id, courtIds: [id], autoOff }));
  const config = { venueId: 1, pollSeconds: 30, leadMinutes: 0, tailMinutes: 0, outputs };
  const data = { bookings: [], fail: null };
  const states = new Map(outputs.map(o => [o.entity, false])), overrides = new Map(outputs.map(o => [o.override, false]));
  const writes = [], logs = [], reports = [];
  const cloud = async path => {
    if (data.fail) data.fail();
    if (path === "/api/v1/venue") return { venue: { id: 1, timeZone: "Asia/Kuala_Lumpur", courts: [{ id: 1 }, { id: 2 }, { id: 3 }] } };
    return path.includes("/bookings") ? { bookings: data.bookings, next: null } : { occupancy: [], next: null };
  };
  const adapter = {
    async read(id) { return overrides.has(id) ? overrides.get(id) : states.get(id); },
    async set(id, on) { writes.push([id, on]); states.set(id, on); return "acknowledged"; },
  };
  const settings = approved ? offlineScheduleConfig({ enabled: true, ordinaryLightingOnly: true, maxAgeMinutes, outputs: approved }, outputs) : null;
  const make = () => controller({ config, cloud, adapter, dryRun, clock: () => c.wall, monotonic: () => c.mono, sleep: async () => {},
    holds: holdStore({ dir, venueId: 1, outputs: outputs.map(o => o.entity) }),
    offline: settings ? offlineSchedule({ dir, venueId: 1, outputs, settings, key: KEY, bootId, uptimeMs: () => c.boot }) : null,
    log: l => logs.push(l), onHealth: (r, d) => reports.push({ r, d }) });
  let tick = make();
  return { data, states, overrides, writes, logs, reports, clocks: c, cycle: () => tick(), restart() { tick = make(); },
    advance(ms, { wall = ms, mono = ms, boot = ms } = {}) { c.wall += wall; c.mono += mono; c.boot += boot; } };
}
const cycles = async (r, n, step = 30000) => { for (let i = 0; i < n; i++) { await r.cycle(); r.advance(step); } };

test("a session in progress is remembered across a restart: a booking cancelled mid-session keeps its lights", async () => {
  const dir = await stateDir();
  try {
    const r = rig(dir);
    r.data.bookings = [booking(1, -10, 30)];
    await r.cycle();
    assert.deepEqual(r.writes, [["light1", true]]);
    const saved = JSON.parse(await readFile(join(dir, "holds.json"), "utf8"));
    assert.deepEqual(saved.holds, { light1: epoch + 30 * 60000 });
    assert.equal((await readdir(dir)).filter(f => f.endsWith(".tmp")).length, 0);
    // Cancelled, then the process restarts: the hold is read back from disk.
    r.data.bookings = []; r.advance(60000); r.restart();
    await cycles(r, 20);
    assert.deepEqual(r.writes, [["light1", true]]);
    assert.ok(r.logs.some(l => l === "sessions in progress remembered from before the restart: light1"));
    while (r.clocks.wall < epoch + 30 * 60000) await cycles(r, 1);
    await cycles(r, 2);
    assert.deepEqual(r.writes, [["light1", true], ["light1", false]]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("without a state directory a restart still forgets the session (dry-run and no automatic off only)", async () => {
  const outputs = [{ entity: "a", courtIds: [1], autoOff: true }];
  await assert.rejects(localState({ venueId: 1, outputs, stateDir: undefined }, { apply: true }), /edge-state-dir-required/);
  assert.deepEqual(await localState({ venueId: 1, outputs, stateDir: undefined }, { apply: false }), { holds: null, offline: null });
  assert.deepEqual(await localState({ venueId: 1, outputs: [{ ...outputs[0], autoOff: false }] }, { apply: true }), { holds: null, offline: null });
  await assert.rejects(localState({ venueId: 1, outputs, offlineSchedule: { outputs: ["a"], maxAgeMs: 1 } }, { apply: false }), /edge-state-dir-required/);
  const dir = await stateDir();
  try {
    await chmod(dir, 0o777);
    await assert.rejects(checkStateDir(dir), /edge-state-dir-not-private/);
    await chmod(dir, 0o700);
    await checkStateDir(dir);
    await assert.rejects(checkStateDir(dir, (process.getuid?.() ?? 0) + 1), /edge-state-dir-not-private/);
    await assert.rejects(checkStateDir("relative/dir"), /edge-state-dir/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("a corrupt or tampered hold file is not trusted: automatic off is suspended for a bounded time, the file kept aside", async () => {
  for (const damage of [
    () => "{not json",
    text => text.replace(/"light1":\d+/, '"light1":' + (epoch + 99 * 60000)), // checksum no longer matches
    text => JSON.stringify({ ...JSON.parse(text), format: 2 }),
  ]) {
    const dir = await stateDir();
    try {
      const r = rig(dir);
      r.data.bookings = [booking(1, -10, 30), booking(2, -10, 30)];
      await r.cycle();
      await writeFile(join(dir, "holds.json"), damage(await readFile(join(dir, "holds.json"), "utf8")));
      r.data.bookings = []; r.advance(60000); r.restart();
      await cycles(r, 10);
      assert.deepEqual(r.writes.filter(([, on]) => !on), []);
      assert.ok(r.logs.some(l => l.startsWith("hold state unreadable or corrupt; automatic off suspended until")));
      assert.ok((await readdir(dir)).includes("holds.untrusted.json"));
      const kept = JSON.parse(await readFile(join(dir, "holds.json"), "utf8")).holds;
      assert.deepEqual(Object.keys(kept), ["light1", "light2", "light3"]);
      assert.ok(Object.values(kept).every(until => until === epoch + 60000 + UNTRUSTED_HOLD_MS));
      // After the bound, the ordinary rule: two empty observations, then off.
      r.advance(UNTRUSTED_HOLD_MS);
      await cycles(r, 2);
      assert.deepEqual(r.writes.filter(([, on]) => !on).map(([id]) => id).sort(), ["light1", "light2"]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});

test("a stale, foreign or interrupted write is ignored safely; a future-dated one is untrusted", async () => {
  const dir = await stateDir();
  try {
    const store = holdStore({ dir, venueId: 1, outputs: ["light1"] });
    await store.save(new Map([["light1", epoch + 3600000]]), epoch);
    // An interrupted later write leaves only its temporary file: the last complete file is read.
    await writeFile(join(dir, ".holds.json.0123456789abcdef.tmp"), '{"format":1,"kind":"mysenam-');
    assert.deepEqual(await holdStore({ dir, venueId: 1, outputs: ["light1"] }).load(epoch + 60000), { status: "loaded", holds: new Map([["light1", epoch + 3600000]]) });
    assert.equal((await holdStore({ dir, venueId: 1, outputs: ["light1"] }).load(epoch + HOLD_STATE_MAX_AGE_MS + 1)).status, "stale");
    assert.equal((await holdStore({ dir, venueId: 2, outputs: ["light1"] }).load(epoch + 60000)).status, "foreign");
    assert.equal((await holdStore({ dir, venueId: 1, outputs: ["light1"] }).load(epoch - 10 * 60000)).status, "untrusted");
    // A hold for an output no longer configured is dropped.
    assert.equal((await holdStore({ dir, venueId: 1, outputs: ["other"] }).load(epoch + 60000)).holds.size, 0);
    // A hold reaching more than a day past its writing is untrusted.
    const far = holdStore({ dir, venueId: 1, outputs: ["light1"] });
    await far.save(new Map([["light1", epoch + 25 * 3600000]]), epoch);
    assert.equal((await holdStore({ dir, venueId: 1, outputs: ["light1"] }).load(epoch + 60000)).status, "untrusted");
    // A stale file behaves as no file: the ordinary two empty observations switch off.
    const r = rig(dir);
    r.states.set("light1", true);
    await holdStore({ dir, venueId: 1, outputs: ["light1"] }).save(new Map([["light1", epoch - 30 * 60000]]), epoch - HOLD_STATE_MAX_AGE_MS - 60000);
    await cycles(r, 2);
    assert.deepEqual(r.writes, [["light1", false]]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("the offline schedule is off unless commissioned, and only for configured ordinary lighting", () => {
  const env = { MYSENAM_IOT_KEY: KEY };
  const raw = { version: 2, venueId: 1, mysenamUrl: "https://cloud.example", adapters: [
    { id: "bms", kind: "bacnet-ip", host: "192.168.50.40", deviceInstance: 100, isolatedNetwork: true, bmsDemandOnly: true },
  ], outputs: [
    { id: "lights", adapter: "bms", output: { demandInstance: 1, feedbackInstance: 2 }, override: 3, courtIds: [1] },
    { id: "cooling", adapter: "bms", output: { demandInstance: 4, feedbackInstance: 5 }, override: 6, courtIds: [1], hvac: { bmsApproved: true } },
  ] };
  assert.equal(prepare(raw, env).config.offlineSchedule, undefined);
  const ok = prepare({ ...raw, offlineSchedule: { enabled: true, ordinaryLightingOnly: true, outputs: ["lights"] } }, env).config.offlineSchedule;
  assert.deepEqual(ok, { maxAgeMs: 240 * 60000, outputs: ["lights"] });
  for (const [schedule, code] of [
    [{ enabled: false, ordinaryLightingOnly: true, outputs: ["lights"] }, /offline-schedule-commissioning-required/],
    [{ enabled: true, outputs: ["lights"] }, /offline-schedule-commissioning-required/],
    [{ enabled: true, ordinaryLightingOnly: true, outputs: ["cooling"] }, /offline-schedule-lighting-only/],
    [{ enabled: true, ordinaryLightingOnly: true, outputs: ["door"] }, /offline-schedule-lighting-only/],
    [{ enabled: true, ordinaryLightingOnly: true, outputs: [] }, /offline-schedule-outputs/],
    [{ enabled: true, ordinaryLightingOnly: true, outputs: ["lights", "lights"] }, /offline-schedule-outputs/],
    [{ enabled: true, ordinaryLightingOnly: true, maxAgeMinutes: 721, outputs: ["lights"] }, /offline-schedule-max-age/],
    [{ enabled: true, ordinaryLightingOnly: true, outputs: ["lights"], offOnSchedule: true }, /offline-schedule-fields/],
  ]) assert.throws(() => prepare({ ...raw, offlineSchedule: schedule }, env), code);
});

test("offline, approved lighting switches on for a cached session, is read back, and never switches off", async () => {
  const dir = await stateDir();
  try {
    const r = rig(dir, { approved: ["light1", "light2"] });
    r.data.bookings = [booking(1, 10, 40), booking(2, 10, 20), booking(3, 10, 40)];
    await r.cycle();
    assert.deepEqual(r.writes, []);
    r.data.fail = unreachable;
    r.advance(10 * 60000);
    assert.equal(await r.cycle(), false);
    assert.deepEqual(r.writes, [["light1", true], ["light2", true]]); // court 3 is not approved
    const last = r.reports.at(-1);
    assert.deepEqual(last.r, { snapshot: "unavailable", circuits: ["light1", "light2", "light3"].map(id => ({ id, state: "not_checked" })) });
    assert.deepEqual(last.d.details.map(d => [d.id, d.source, d.command, d.confirmation]),
      [["light1", "offline_schedule", "acknowledged", "device_state"], ["light2", "offline_schedule", "acknowledged", "device_state"]]);
    assert.ok(r.logs.some(l => l.startsWith("light1 on: command acknowledged; confirmed by the device's reported state after 1 read (offline schedule, cached at")));
    // After court 2's session ends nothing is switched off offline, however long it lasts.
    await cycles(r, 120);
    assert.deepEqual(r.writes, [["light1", true], ["light2", true]]);
    // Back online with nothing booked: the ordinary rule (two empty observations) switches off.
    r.data.fail = null; r.data.bookings = [];
    await cycles(r, 2);
    assert.deepEqual(r.writes.slice(2).map(([id, on]) => [id, on]).sort(), [["light1", false], ["light2", false]]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("offline, a manual override keeps authority and dry-run sends nothing", async () => {
  const dir = await stateDir();
  try {
    const r = rig(dir, { approved: ["light1", "light2"] });
    r.data.bookings = [booking(1, 5, 60), booking(2, 5, 60)];
    await r.cycle();
    r.data.fail = unreachable; r.overrides.set("manual1", true); r.advance(6 * 60000);
    await r.cycle();
    assert.deepEqual(r.writes, [["light2", true]]);
    assert.equal(r.reports.at(-1).d.circuits.find(c => c.id === "light1").state, "override");
    const dry = rig(await stateDir(), { approved: ["light1"], dryRun: true });
    dry.data.bookings = [booking(1, 5, 60)];
    await dry.cycle(); dry.data.fail = unreachable; dry.advance(6 * 60000); await dry.cycle();
    assert.deepEqual(dry.writes, []);
    assert.ok(dry.logs.includes("light1 dry-run on (offline schedule)"));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("the cached schedule is refused when too old, when the clock moved, after a reboot, or when tampered with", async () => {
  const cases = [
    ["too old", r => r.advance(241 * 60000), "cached schedule too old"],
    ["clock jumped", r => r.advance(6 * 60000, { boot: 60000, mono: 60000 }), "clock moved since the schedule was cached"],
    ["clock went back", r => r.advance(-60000, { boot: 3 * 60000, mono: 3 * 60000 }), "clock moved since the schedule was cached"],
  ];
  for (const [name, move, reason] of cases) {
    const dir = await stateDir();
    try {
      const r = rig(dir, { approved: ["light1"] });
      r.data.bookings = [booking(1, 5, 600)];
      await r.cycle(); r.data.fail = unreachable; move(r);
      await r.cycle();
      assert.deepEqual(r.writes, [], name);
      assert.ok(r.logs.includes("snapshot unavailable; offline schedule not used (" + reason + "); no commands sent"), name);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  const dir = await stateDir();
  try {
    const r = rig(dir, { approved: ["light1"] });
    r.data.bookings = [booking(1, 5, 60)];
    await r.cycle();
    // A process restart in the same boot uses the persisted schedule; a reboot does not.
    r.data.fail = unreachable; r.advance(6 * 60000);
    const same = rig(dir, { approved: ["light1"], clocks: r.clocks });
    same.data.fail = unreachable;
    await same.cycle();
    assert.deepEqual(same.writes, [["light1", true]]);
    const rebooted = rig(dir, { approved: ["light1"], bootId: "aaaaaaaa-1111-4222-8333-444455556666", clocks: r.clocks });
    rebooted.data.fail = unreachable;
    await rebooted.cycle();
    assert.deepEqual(rebooted.writes, []);
    assert.ok(rebooted.logs.some(l => l.includes("cached schedule is from before a restart of the gateway")));
    // A window added by hand breaks the seal.
    const file = join(dir, "offline-schedule.json");
    const sealed = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify({ ...sealed, windows: [...sealed.windows, ["light1", epoch, epoch + 86400000]] }));
    const tampered = rig(dir, { approved: ["light1"], clocks: r.clocks });
    tampered.data.fail = unreachable;
    await tampered.cycle();
    assert.deepEqual(tampered.writes, []);
    assert.ok(tampered.logs.some(l => l.includes("offline schedule not used (no cached schedule)")));
    // Another set of approved outputs (or venue) is another scope: not used.
    await writeFile(file, JSON.stringify(sealed));
    const other = rig(dir, { approved: ["light1", "light2"], clocks: r.clocks });
    other.data.fail = unreachable;
    await other.cycle();
    assert.deepEqual(other.writes, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("only an unreachable MySenam uses the schedule; a refused key withdraws it; an older snapshot never replaces a newer", async () => {
  const dir = await stateDir();
  try {
    const r = rig(dir, { approved: ["light1"] });
    r.data.bookings = [booking(1, 5, 60)];
    await r.cycle();
    r.advance(6 * 60000);
    for (const fail of [() => { throw Error("clock-skew"); }, () => { throw Error("wrong-venue"); }, () => { throw Error("http-400"); }]) {
      r.data.fail = fail;
      await r.cycle();
    }
    assert.deepEqual(r.writes, []);
    r.data.fail = () => { throw Error("http-401"); };
    await r.cycle();
    assert.equal((await readdir(dir)).includes("offline-schedule.json"), false);
    r.data.fail = () => { throw Error("http-503"); };
    await r.cycle();
    assert.deepEqual(r.writes, []);
    assert.ok(r.logs.at(-1).includes("(no cached schedule)"));
    // Replay: remembering an older snapshot than the one held changes nothing.
    const outputs = [{ entity: "light1", courtIds: [1] }];
    const settings = { maxAgeMs: 3600000, outputs: ["light1"] };
    const s = offlineSchedule({ dir, venueId: 1, outputs, settings, key: KEY, bootId: BOOT, uptimeMs: () => 0 });
    assert.equal(await s.remember([{ courtId: 1, lo: epoch, hi: epoch + 600000 }], epoch), true);
    assert.equal(await s.remember([{ courtId: 1, lo: epoch - 600000, hi: epoch + 3600000 }], epoch - 1000), false);
    assert.deepEqual(JSON.parse(await readFile(join(dir, "offline-schedule.json"), "utf8")).windows, [["light1", epoch, epoch + 600000]]);
    // Another gateway key cannot produce a file this one accepts.
    const other = offlineSchedule({ dir, venueId: 1, outputs, settings, key: "ms_o_" + "z".repeat(32), bootId: BOOT, uptimeMs: () => 0 });
    assert.equal((await other.plan(epoch + 1000)).ok, false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("a schedule is a snapshot: a booking cancelled after it was cached still lights its court while offline", async () => {
  const dir = await stateDir();
  try {
    const r = rig(dir, { approved: ["light1"] });
    r.data.bookings = [booking(1, 30, 90)];
    await r.cycle();
    r.data.bookings = []; // cancelled in MySenam, but the gateway is offline from now on
    r.data.fail = unreachable; r.advance(31 * 60000);
    await r.cycle();
    assert.deepEqual(r.writes, [["light1", true]]);
    r.data.fail = null;
    await cycles(r, 2);
    assert.deepEqual(r.writes, [["light1", true], ["light1", false]]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("only a network failure, a timeout or a server error counts as unreachable; a malformed reply never uses the schedule", () => {
  assert.equal(snapshotFailure(new TypeError("fetch failed")), "unreachable");
  assert.equal(snapshotFailure(Object.assign(new Error("timed out"), { name: "TimeoutError" })), "unreachable");
  assert.equal(snapshotFailure(new Error("http-503")), "unreachable");
  assert.equal(snapshotFailure(new Error("http-401")), "refused");
  // A 200 whose JSON is null: reading it throws a TypeError of its own, which is a malformed reply.
  assert.equal(snapshotFailure(new TypeError("Cannot destructure property 'venue' of 'null' as it is null.")), "invalid");
  assert.equal(snapshotFailure(new SyntaxError("Unexpected token")), "invalid");
  assert.equal(snapshotFailure(new Error("wrong-venue")), "invalid");
});
