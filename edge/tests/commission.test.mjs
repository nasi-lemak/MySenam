import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { venueOf, courtSelection, missingLinks, wizard, writeNewConfig, commission } from "../src/commission.mjs";

const venue = { id: 9, name: "Sample", courts: [
  { id: 1, name: "A", sharesFloorWith: [2] },
  { id: 2, name: "B", sharesFloorWith: [1] },
  { id: 3, name: "Walk-in", sharesFloorWith: [], entry: {} },
] };
test("venue identity, court selection, and linked-floor review", () => {
  assert.throws(() => venueOf({ venue }, 8));
  assert.deepEqual(courtSelection(venue, "1, 2,1"), [1,2]);
  for (const value of ["3", "4", "1e0", "1,", ""]) assert.throws(() => courtSelection(venue, value));
  assert.deepEqual(missingLinks(venue, [1]), [2]);
});
test("wizard confirms origin and creates a conservative multi-circuit config with no secret values", async () => {
  const answers = [
    "https://book.example", "yes", "9", "shelly", "", "http://192.168.1.2", "shellypro4pm-abc", "",
    "", "1,2", "0", "0", "yes",
    "", "2,1", "1", "1", "no", "no", "", "no", "yes",
  ];
  let validated = false, contacted = false;
  const config = await wizard({
    ask: async () => { assert.ok(answers.length); return answers.shift(); }, show: () => {},
    normalizeOrigin: raw => new URL(raw).origin,
    getVenue: async base => { assert.equal(base, "https://book.example"); contacted = true; return { venue }; },
    validate: () => { validated = true; },
  });
  assert.ok(contacted && validated);
  assert.equal(answers.length, 0);
  assert.equal(config.reportHealth, false);
  assert.equal(config.credentials, "gateway");
  assert.equal(config.adapters[0].passwordEnv, "MYSENAM_EDGE_SHELLY_1");
  assert.equal(config.outputs.length, 2);
  assert.ok(config.outputs.every(o => o.autoOff === false));
  assert.deepEqual(config.outputs[0].courtIds, [1,2]);
});
test("refusing trusted origin does not make a network request", async () => {
  const answers = ["https://wrong.example", "no"];
  let contacted = false;
  await assert.rejects(wizard({
    ask: async () => answers.shift(), show: () => {}, normalizeOrigin: x => x,
    getVenue: async () => { contacted = true; return { venue }; }, validate: () => {},
  }));
  assert.equal(contacted, false);
});
test("exclusive private file creation refuses overwrites and symlinks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "edge-commission-"));
  try {
    const file = join(dir, "config.json"), link = join(dir, "link.json");
    await writeNewConfig(file, { version: 2 });
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    await assert.rejects(writeNewConfig(file, { version: 3 }));
    await symlink(file, link);
    await assert.rejects(writeNewConfig(link, { version: 4 }));
    assert.equal(JSON.parse(await readFile(file, "utf8")).version, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
const config = { venueId: 9, outputs: [
  { entity: "one", override: "one:override", courtIds: [1,2], autoOff: false },
  { entity: "two", override: "two:override", courtIds: [2], autoOff: true },
] };
const opts = {
  config, readVenue: async () => ({ venue }), readSnapshot: async () => ({}),
  desiredLights: () => config.outputs.map(o => ({ ...o, on: true })),
  clock: () => 0,
};
test("check reads both states despite override, rejects incomplete auto-off mapping, redacts errors", async () => {
  const calls = [];
  const result = await commission({ ...opts, read: async id => { calls.push(id); return id === "one:override"; } });
  assert.deepEqual(calls, ["one:override", "one", "two:override", "two"]);
  assert.equal(result.circuits[0].status, "checked");
  assert.equal(result.circuits[0].override, true);
  assert.equal(result.circuits[1].status, "fault");
  assert.deepEqual(result.circuits[1].missingLinkedCourts, [1]);
  assert.equal(result.readyForDryRun, false);
  const failed = await commission({ ...opts, read: async () => { throw Error("secret"); } });
  assert.ok(!JSON.stringify(failed).includes("secret"));
  const invalid = await commission({ ...opts, read: async () => "secret" });
  assert.ok(!JSON.stringify(invalid).includes("secret"));
  assert.equal(invalid.readyForDryRun, false);
});
test("no device calls if cloud is unavailable or the venue key is wrong", async () => {
  let n = 0;
  const read = async () => { n++; return false; };
  const report = await commission({ ...opts, read, readSnapshot: async () => { throw Error("offline"); } });
  assert.equal(report.snapshot, "unavailable");
  assert.equal(report.readyForDryRun, false);
  await commission({ ...opts, read, readVenue: async () => ({ venue: { ...venue, id: 8 } }) });
  assert.equal(n, 0);
});
