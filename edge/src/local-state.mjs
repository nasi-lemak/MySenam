// Local state the scheduler keeps across restarts (ADR 0107). Two files in the service's own state
// directory, each written atomically (a new file, synced, renamed over the old, directory synced):
//  - holds.json: the outputs a session was seen in progress on, and until when. It only ever keeps
//    an output from being switched off automatically; it never switches anything on.
//  - offline-schedule.json: optional, commissioned per output. The last authenticated snapshot's
//    sessions on approved ordinary lighting, used only to switch those on while MySenam cannot be
//    reached. Sealed with a key derived from the gateway's occupancy key, bound to the venue, the
//    approved outputs and this boot, time-bounded and never replaced by an older one.
import { constants, readFileSync } from "node:fs";
import { lstat, open, rename, rm } from "node:fs/promises";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { uptime as osUptime } from "node:os";
import { join } from "node:path";
import { assert, integer } from "./core.mjs";

export const HOLD_STATE_MAX_AGE_MS = 24 * 3600000; // an older file is stale: its sessions are over
export const HOLD_MAX_MS = 24 * 3600000;           // no hold reaches further than this past its writing
export const UNTRUSTED_HOLD_MS = 4 * 3600000;      // a file that cannot be trusted holds every output this long
export const STATE_CLOCK_SKEW_MS = 120000;         // a file written further in the future than this is untrusted
export const OFFLINE_CLOCK_DRIFT_MS = 60000;       // wall clock against boot time since the snapshot
export const OFFLINE_MAX_AGE_LIMIT_MINUTES = 720;
const MAX_FILE = 256 * 1024;
const MAX_WINDOWS = 4000;
const PERSIST_EVERY_MS = 5 * 60000;

const sha256 = text => createHash("sha256").update(text).digest("hex");
const record = v => v !== null && typeof v === "object" && !Array.isArray(v);
const exactKeys = (o, keys) => record(o) && Object.keys(o).sort().join(",") === [...keys].sort().join(",");

// The directory must be the service's own: a real directory (not a link), owned by this account,
// not writable by group or others.
export async function checkStateDir(dir, uid = process.getuid?.()) {
  assert(typeof dir === "string" && dir.startsWith("/") && !dir.split("/").includes(".."), "edge-state-dir");
  const s = await lstat(dir);
  assert(s.isDirectory() && (s.mode & 0o022) === 0 && (uid === undefined || s.uid === uid), "edge-state-dir-not-private");
  return dir;
}
export async function writeAtomic(dir, name, text) {
  const tmp = join(dir, "." + name + "." + randomBytes(8).toString("hex") + ".tmp");
  try {
    const f = await open(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try { await f.writeFile(text); await f.sync(); } finally { await f.close(); }
    await rename(tmp, join(dir, name));
    const d = await open(dir, constants.O_RDONLY | constants.O_DIRECTORY);
    try { await d.sync(); } finally { await d.close(); }
  } finally { await rm(tmp, { force: true }); }
}
async function readSmall(path) {
  const f = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const s = await f.stat();
    assert(s.isFile() && s.size <= MAX_FILE, "edge-state-file");
    return (await f.readFile()).toString("utf8");
  } finally { await f.close(); }
}

// Sessions seen in progress, kept across restarts. Statuses of a load: none (no file), loaded,
// stale (older than a day, ignored), foreign (another venue's, ignored), untrusted (unreadable,
// corrupt, wrong checksum or version, written in the future, a hold beyond its bound).
export function holdStore({ dir, venueId, outputs }) {
  const known = new Set(outputs);
  const path = join(dir, "holds.json");
  let saved = null;
  const body = (writtenAt, holds) => ({ format: 1, kind: "mysenam-edge-holds", venueId, writtenAt,
    holds: Object.fromEntries([...holds].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) });
  return {
    untrustedHoldMs: UNTRUSTED_HOLD_MS,
    async load(now) {
      let text;
      try { text = await readSmall(path); } catch (e) { return { status: e?.code === "ENOENT" ? "none" : "untrusted", holds: new Map() }; }
      try {
        const raw = JSON.parse(text);
        assert(exactKeys(raw, ["format", "kind", "venueId", "writtenAt", "holds", "sha256"]) && raw.format === 1 &&
          raw.kind === "mysenam-edge-holds" && typeof raw.sha256 === "string", "holds-format");
        const { sha256: sum, ...rest } = raw;
        const canonical = JSON.stringify({ format: rest.format, kind: rest.kind, venueId: rest.venueId, writtenAt: rest.writtenAt, holds: rest.holds });
        assert(sum === sha256(canonical), "holds-checksum");
        assert(integer(raw.venueId, 1, 2147483647) && Number.isSafeInteger(raw.writtenAt) && record(raw.holds), "holds-values");
        assert(raw.writtenAt <= now + STATE_CLOCK_SKEW_MS, "holds-future");
        const holds = new Map();
        for (const [id, until] of Object.entries(raw.holds)) {
          assert(typeof id === "string" && id.length <= 200 && Number.isSafeInteger(until) && until > 0 && until <= raw.writtenAt + HOLD_MAX_MS, "holds-entry");
          if (until > now && known.has(id)) holds.set(id, until);
        }
        if (raw.venueId !== venueId) return { status: "foreign", holds: new Map() };
        if (now - raw.writtenAt > HOLD_STATE_MAX_AGE_MS) return { status: "stale", holds: new Map() };
        saved = JSON.stringify([...holds].sort());
        return { status: "loaded", holds };
      } catch { return { status: "untrusted", holds: new Map() }; }
    },
    // Writes only when the holds changed; an untrusted file is kept aside once for inspection.
    async save(holds, now, { keepAside = false } = {}) {
      const key = JSON.stringify([...holds].sort());
      if (key === saved) return false;
      if (keepAside) await rename(path, join(dir, "holds.untrusted.json")).catch(() => {});
      const b = body(now, holds);
      await writeAtomic(dir, "holds.json", JSON.stringify({ ...b, sha256: sha256(JSON.stringify(b)) }) + "\n");
      saved = key;
      return true;
    },
  };
}

export function offlineScheduleConfig(raw, outputs) {
  if (raw === undefined) return undefined;
  assert(record(raw) && Object.keys(raw).every(k => ["enabled", "ordinaryLightingOnly", "maxAgeMinutes", "outputs"].includes(k)), "offline-schedule-fields");
  assert(raw.enabled === true && raw.ordinaryLightingOnly === true, "offline-schedule-commissioning-required");
  const maxAgeMinutes = raw.maxAgeMinutes ?? 240;
  assert(integer(maxAgeMinutes, 15, OFFLINE_MAX_AGE_LIMIT_MINUTES), "offline-schedule-max-age");
  assert(Array.isArray(raw.outputs) && raw.outputs.length > 0 && raw.outputs.length <= 64 && new Set(raw.outputs).size === raw.outputs.length, "offline-schedule-outputs");
  for (const id of raw.outputs) {
    const o = outputs.find(x => x.entity === id);
    // Lighting only: an HVAC demand zone (or anything not a configured output) is never on it.
    assert(o && !o.hvac, "offline-schedule-lighting-only");
  }
  return { maxAgeMs: maxAgeMinutes * 60000, outputs: [...raw.outputs] };
}

export function readBootId(read = () => readFileSync("/proc/sys/kernel/random/boot_id", "utf8")) {
  try {
    const id = read().trim();
    return /^[0-9a-f-]{36}$/.test(id) ? id : null;
  } catch { return null; }
}

// The cached on-only schedule. plan(now) answers whether it may be used now and, if so, which
// approved outputs a cached session asks to be on; anything else (no schedule, too old, another
// venue or mapping, a clock that moved against boot time, another boot) is a reason, and the
// gateway then holds every output as it is.
export function offlineSchedule({ dir, venueId, outputs, settings, key, leadMs = (_o) => 0, bootId = readBootId(),
  uptimeMs = () => osUptime() * 1000 }) {
  assert(typeof key === "string" && key.length > 0, "offline-schedule-key");
  const approved = outputs.filter(o => settings.outputs.includes(o.entity));
  const scope = sha256(JSON.stringify(approved.map(o => [o.entity, [...o.courtIds].sort((a, b) => a - b)]).sort()));
  const sealKey = createHmac("sha256", key).update("mysenam-edge offline schedule v1").digest();
  const seal = text => createHmac("sha256", sealKey).update(text).digest("hex");
  const path = join(dir, "offline-schedule.json");
  let current = null, persisted = null, loaded = false, forgotten = false;
  const canonical = b => JSON.stringify({ format: b.format, kind: b.kind, venueId: b.venueId, scope: b.scope, issuedAt: b.issuedAt,
    validUntil: b.validUntil, boot: { id: b.boot.id, uptimeMs: b.boot.uptimeMs }, windows: b.windows });
  const check = b => {
    assert(exactKeys(b, ["format", "kind", "venueId", "scope", "issuedAt", "validUntil", "boot", "windows", "mac"]) &&
      b.format === 1 && b.kind === "mysenam-edge-offline-schedule" && typeof b.mac === "string" && /^[0-9a-f]{64}$/.test(b.mac), "offline-format");
    assert(exactKeys(b.boot, ["id", "uptimeMs"]), "offline-format");
    assert(timingSafeEqual(Buffer.from(b.mac, "hex"), Buffer.from(seal(canonical(b)), "hex")), "offline-seal");
    assert(b.venueId === venueId && b.scope === scope, "offline-scope");
    assert(Number.isSafeInteger(b.issuedAt) && Number.isSafeInteger(b.validUntil) && b.validUntil > b.issuedAt &&
      b.validUntil - b.issuedAt <= settings.maxAgeMs && Number.isFinite(b.boot.uptimeMs), "offline-time");
    assert(Array.isArray(b.windows) && b.windows.length <= MAX_WINDOWS && b.windows.every(w => Array.isArray(w) && w.length === 3 &&
      settings.outputs.includes(w[0]) && Number.isSafeInteger(w[1]) && Number.isSafeInteger(w[2]) && w[2] > w[1]), "offline-windows");
    return b;
  };
  return {
    approved: new Set(settings.outputs),
    // A fresh authenticated snapshot (sessions as windows by court). Replaces the cache only if newer.
    async remember(windows, issuedAt) {
      if (bootId === null) return false;
      if (current && issuedAt <= current.issuedAt) return false; // monotonic: never an older snapshot
      const validUntil = issuedAt + settings.maxAgeMs;
      const rows = [];
      for (const o of approved) {
        const lead = leadMs(o);
        for (const w of windows) if (o.courtIds.includes(w.courtId) && w.hi > issuedAt && w.lo - lead < validUntil) rows.push([o.entity, w.lo - lead, w.hi]);
      }
      rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1] || a[2] - b[2]));
      assert(rows.length <= MAX_WINDOWS, "offline-too-many-windows");
      const b = { format: 1, kind: "mysenam-edge-offline-schedule", venueId, scope, issuedAt, validUntil, boot: { id: bootId, uptimeMs: uptimeMs() }, windows: rows };
      current = { ...b, mac: seal(canonical(b)) };
      forgotten = false;
      // Persist when the sessions changed, or every few minutes so a restart keeps a recent copy.
      const sameRows = persisted && JSON.stringify(persisted.windows) === JSON.stringify(rows);
      if (sameRows && issuedAt - persisted.issuedAt < PERSIST_EVERY_MS) return false;
      await writeAtomic(dir, "offline-schedule.json", JSON.stringify(current) + "\n");
      persisted = current;
      return true;
    },
    // The key was refused (revoked or rotated): the cache is withdrawn at once.
    async forget() {
      current = null; persisted = null; forgotten = true;
      await rm(path, { force: true });
    },
    async plan(now) {
      if (bootId === null) return { ok: false, reason: "no boot identity on this system" };
      if (!current && !loaded && !forgotten) {
        loaded = true;
        try { current = check(JSON.parse(await readSmall(path))); persisted = current; } catch { current = null; }
      }
      const s = current;
      if (!s) return { ok: false, reason: "no cached schedule" };
      try { check(s); } catch { return { ok: false, reason: "cached schedule failed its integrity check" }; }
      const valid = at => {
        // The clock must have moved as boot time did since the snapshot, in this same boot.
        const wall = at - s.issuedAt, boot = uptimeMs() - s.boot.uptimeMs;
        return s.boot.id === bootId && wall >= 0 && boot >= 0 && Math.abs(wall - boot) <= OFFLINE_CLOCK_DRIFT_MS &&
          at < s.validUntil && wall <= settings.maxAgeMs;
      };
      if (s.boot.id !== bootId) return { ok: false, reason: "cached schedule is from before a restart of the gateway" };
      if (!valid(now)) return { ok: false, reason: now >= s.validUntil ? "cached schedule too old" : "clock moved since the schedule was cached" };
      return { ok: true, issuedAt: s.issuedAt, valid,
        on: (id, at) => valid(at) && s.windows.some(w => w[0] === id && w[1] <= at && at < w[2]) };
    },
  };
}
