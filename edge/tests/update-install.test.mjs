// B180: an install interrupted at each point recovers safely, against a real (temporary) managed root.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, chmod, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { sha256 } from "../update/verify.mjs";
import { main, RELEASE_MANIFEST } from "../update/install.mjs";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const driver = fileURLToPath(new URL("./install-driver.mjs", import.meta.url));
const stamp = ms => new Date(Math.floor(ms / 1000) * 1000).toISOString();

function bundle(sequence, version = "1.0." + sequence) {
  const payload = { "src/main.mjs": "// edge " + sequence, "src/adapters/x.mjs": "export const x = " + sequence + ";",
    "package.json": JSON.stringify({ name: "@mysenam/edge", type: "module", version }) };
  const files = Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, Buffer.from(v).toString("base64")]));
  const now = Date.now();
  const manifest = JSON.stringify({ product: "mysenam-edge", format: 1, channel: "pilot", sequence, version,
    issuedAt: stamp(now - 3600000), expiresAt: stamp(now + 86400000),
    files: Object.entries(payload).map(([path, v]) => ({ path, size: Buffer.byteLength(v), sha256: sha256(v) })) });
  return { manifest, signature: sign(null, Buffer.from(manifest), privateKey).toString("base64"), files, digest: sha256(manifest) };
}
async function managed() {
  const base = await mkdtemp(join(tmpdir(), "edge-update-"));
  const root = join(base, "managed");
  await mkdir(join(root, "releases"), { recursive: true, mode: 0o755 });
  await chmod(root, 0o755); await chmod(join(root, "releases"), 0o755);
  await writeFile(join(root, "policy.json"), JSON.stringify({ channel: "pilot", minimumSequence: 10 }), { mode: 0o644 });
  await writeFile(join(root, "release-public.pem"), publicKey.export({ type: "spki", format: "pem" }), { mode: 0o644 });
  const lines = [];
  const options = { root, owner: process.getuid(), log: l => lines.push(l) };
  const run = args => main(args, options);
  await run(["init", "--new-install"]);
  const file = async b => { const p = join(base, "bundle-" + JSON.parse(b.manifest).sequence + ".json"); await writeFile(p, JSON.stringify({ manifest: b.manifest, signature: b.signature, files: b.files })); return p; };
  const state = async () => JSON.parse(await readFile(join(root, "state.json"), "utf8"));
  const crash = (point, args) => spawnSync(process.execPath, [driver, root, point, ...args], { encoding: "utf8" });
  return { base, root, run, file, state, crash, lines, done: () => rm(base, { recursive: true, force: true }) };
}

test("an install interrupted at each point recovers, and the release in use is the signed one", async () => {
  for (const point of ["locked", "staging", "staged", "state-temp", "recorded"]) {
    const m = await managed();
    try {
      const b10 = bundle(10), b11 = bundle(11);
      await m.run(["install", await m.file(b10), "--services-stopped"]);
      const path11 = await m.file(b11);
      const killed = m.crash(point, ["install", path11, "--services-stopped"]);
      assert.equal(killed.status, 70, point);
      // The lock outlives the process: a retry is refused until recover is run.
      await assert.rejects(m.run(["install", path11, "--services-stopped"]), /update-locked/, point);
      await m.run(["recover", "--no-installer-running"]);
      const summary = JSON.parse(m.lines.at(-1));
      assert.equal(summary.lockCleared, true);
      assert.equal(summary.removed.staging, point === "staging" ? 1 : 0, point);
      assert.equal(summary.removed.stateTemp, point === "state-temp" ? 1 : 0, point);
      const recorded = point === "recorded";
      assert.deepEqual(summary.unreferencedReleases, ["staged", "state-temp"].includes(point) ? ["11-" + b11.digest] : [], point);
      assert.equal((await m.state()).active.sequence, recorded ? 11 : 10, point);
      await m.run(["install", path11, "--services-stopped"]);
      assert.match(m.lines.at(-1), recorded ? /already installed and active/ : /Release installed/, point);
      if (["staged", "state-temp"].includes(point)) assert.ok(m.lines.includes("Reusing the release staged by an interrupted install, verified against the signed manifest."), point);
      const s = await m.state();
      assert.deepEqual([s.highWater, s.active.sequence, s.previous.sequence], [11, 11, 10], point);
      await m.run(["active-path"]);
      assert.equal(m.lines.at(-1), join(m.root, "releases", "11-" + b11.digest));
      assert.equal(await readFile(join(m.lines.at(-1), "src/main.mjs"), "utf8"), "// edge 11");
      assert.deepEqual((await readdir(join(m.root, "releases"))).sort(), ["10-" + b10.digest, "11-" + b11.digest].sort(), point);
    } finally { await m.done(); }
  }
});

test("a staged directory that does not match its signed manifest is never adopted", async () => {
  for (const damage of [
    async dir => writeFile(join(dir, "src/main.mjs"), "// tampered"),
    async dir => writeFile(join(dir, "src/extra.mjs"), "// extra"),
    async dir => rm(join(dir, "src/adapters/x.mjs")),
    async dir => rm(join(dir, RELEASE_MANIFEST)),
    async dir => { await rm(join(dir, "src/main.mjs")); await symlink("/etc/passwd", join(dir, "src/main.mjs")); },
    async dir => chmod(join(dir, "src/main.mjs"), 0o666),
  ]) {
    const m = await managed();
    try {
      const b10 = bundle(10), path10 = await m.file(b10);
      assert.equal(m.crash("staged", ["install", path10, "--services-stopped"]).status, 70);
      await m.run(["recover", "--no-installer-running"]);
      const dir = join(m.root, "releases", "10-" + b10.digest);
      await damage(dir);
      await assert.rejects(m.run(["install", path10, "--services-stopped"]), e => e.message === "update-staged-release-mismatch" && e.hint.includes(dir));
      assert.equal((await m.state()).active, null);
      // The operator's procedure: remove the named directory, install again.
      await rm(dir, { recursive: true, force: true });
      await m.run(["install", path10, "--services-stopped"]);
      assert.equal((await m.state()).active.sequence, 10);
    } finally { await m.done(); }
  }
});

test("recover refuses while the installer holding the lock is alive, and never deletes a release", async () => {
  const m = await managed();
  try {
    const lock = join(m.root, ".update-lock");
    await mkdir(lock, { mode: 0o700 });
    const bootId = (await readFile("/proc/sys/kernel/random/boot_id", "utf8").catch(() => "")).trim();
    await writeFile(join(lock, "owner.json"), JSON.stringify({ pid: process.pid, bootId, startedAt: new Date().toISOString() }));
    if (bootId) await assert.rejects(m.run(["recover", "--no-installer-running"]), /update-installer-running/);
    await assert.rejects(m.run(["recover"]), /update-recover-approval/);
    // A lock from another boot (or a dead process) is cleared.
    await writeFile(join(lock, "owner.json"), JSON.stringify({ pid: process.pid, bootId: "another-boot", startedAt: new Date().toISOString() }));
    await m.run(["install", await m.file(bundle(10)), "--services-stopped"]).catch(() => {});
    await m.run(["recover", "--no-installer-running"]);
    await m.run(["install", await m.file(bundle(10)), "--services-stopped"]);
    await m.run(["install", await m.file(bundle(11)), "--services-stopped"]);
    await m.run(["recover", "--no-installer-running"]);
    assert.deepEqual(JSON.parse(m.lines.at(-1)).unreferencedReleases, []);
    assert.equal((await readdir(join(m.root, "releases"))).length, 2);
  } finally { await m.done(); }
});

test("rollback and active-path check the release against its kept manifest; replay stays refused", async () => {
  const m = await managed();
  try {
    const b10 = bundle(10), b11 = bundle(11);
    await m.run(["install", await m.file(b10), "--services-stopped"]);
    await m.run(["install", await m.file(b11), "--services-stopped"]);
    // The previous release altered on disk: rollback to it is refused and the state is unchanged.
    const old = join(m.root, "releases", "10-" + b10.digest);
    await writeFile(join(old, "src/main.mjs"), "// changed");
    await assert.rejects(m.run(["rollback", "--services-stopped"]), /update-release-file-integrity/);
    assert.equal((await m.state()).active.sequence, 11);
    await writeFile(join(old, "src/main.mjs"), "// edge 10");
    await m.run(["rollback", "--services-stopped"]);
    assert.deepEqual([(await m.state()).active.sequence, (await m.state()).highWater], [10, 11]);
    await assert.rejects(m.run(["install", await m.file(b11), "--services-stopped"]), /update-downgrade-or-replay/);
    await writeFile(join(old, "src/adapters/x.mjs"), "export const x = 0;");
    await assert.rejects(m.run(["active-path"]), /update-release-file-integrity/);
  } finally { await m.done(); }
});
