#!/usr/bin/env node
// Standalone venue-side process. No dependency on the app, DB, or inbound server.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const assert = (ok, code) => { if (!ok) throw new Error(code); };
const entityPattern = /^(light|switch)\.[a-z0-9_]+$/;
const overridePattern = /^input_boolean\.[a-z0-9_]+$/;
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const instant = (v) => {
  assert(typeof v === "string" && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)), "bad-instant");
  return Date.parse(v);
};
function origin(raw, local = false) {
  const u = new URL(raw);
  assert(!u.username && !u.password && !u.search && !u.hash && u.pathname === "/", "origin-only");
  assert(u.protocol === "https:" || (local && u.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(u.hostname)), "https-required");
  return u.origin;
}
export function configOf(raw, env = process.env) {
  assert(raw && integer(raw.venueId, 1, 2147483647), "venue-id-required");
  assert(/^ms_o_[A-Za-z0-9_-]{32}$/.test(env.MYSENAM_IOT_KEY ?? ""), "occupancy-key-required");
  assert(typeof env.MYSENAM_HA_TOKEN === "string" && env.MYSENAM_HA_TOKEN.length > 0 && !/\s/.test(env.MYSENAM_HA_TOKEN), "ha-token-required");
  const pollSeconds = raw.pollSeconds ?? 30;
  assert(integer(pollSeconds, 15, 300), "poll-seconds");
  assert(Array.isArray(raw.outputs) && raw.outputs.length > 0 && raw.outputs.length <= 64, "outputs-required");
  const used = new Set();
  const outputs = raw.outputs.map((o) => {
    assert(entityPattern.test(o.entity) && !used.has(o.entity), "duplicate-or-invalid-light-entity");
    used.add(o.entity);
    assert(Array.isArray(o.courtIds) && o.courtIds.length > 0 && o.courtIds.every((id) => integer(id, 1, 2147483647)), "court-ids-required");
    assert(overridePattern.test(o.override), "manual-override-required");
    assert(o.autoOff === undefined || typeof o.autoOff === "boolean", "invalid-auto-off");
    return { entity: o.entity, courtIds: [...new Set(o.courtIds)], override: o.override, autoOff: o.autoOff === true };
  });
  const leadMinutes = raw.leadMinutes ?? 5;
  const tailMinutes = raw.tailMinutes ?? 10;
  assert(integer(leadMinutes, 0, 30) && integer(tailMinutes, 0, 60), "buffer-minutes");
  return { venueId: raw.venueId, cloud: origin(raw.mysenamUrl), ha: origin(raw.homeAssistantUrl, true),
    key: env.MYSENAM_IOT_KEY, token: env.MYSENAM_HA_TOKEN, pollSeconds, leadMinutes, tailMinutes, outputs };
}

export function jsonClient(base, token, fetcher = fetch) {
  return async (path, body) => {
    const res = await fetcher(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: "Bearer " + token, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    assert(res.ok, "http-" + res.status);
    return res.json();
  };
}
export function homeAssistant(request) {
  return {
    async read(entity) {
      assert(entityPattern.test(entity) || overridePattern.test(entity), "invalid-entity");
      const result = await request("/api/states/" + entity);
      assert(result?.entity_id === entity && ["on", "off"].includes(result.state), "unknown-device-state");
      return result.state === "on";
    },
    async set(entity, on) {
      assert(entityPattern.test(entity) && typeof on === "boolean", "invalid-light-command");
      await request("/api/services/" + entity.split(".")[0] + "/turn_" + (on ? "on" : "off"), { entity_id: entity });
    },
  };
}
const dayAt = (now, zone) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return get("year") + "-" + get("month") + "-" + get("day");
};
const offsetDay = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

export async function readAll(request, path, field, query) {
  const rows = [];
  const seen = new Set();
  let next = null;
  for (let page = 0; page < 10; page++) {
    const q = new URLSearchParams({ ...query, limit: "1000" });
    if (next !== null) q.set("after", next);
    const response = await request(path + "?" + q);
    assert(Array.isArray(response?.[field]) && (response.next === null || typeof response.next === "string"), "invalid-page");
    rows.push(...response[field]);
    if (response.next === null) return rows;
    assert(response.next.length > 0 && !seen.has(response.next), "repeated-cursor");
    seen.add(response.next);
    next = response.next;
  }
  throw new Error("incomplete-pagination");
}
export async function snapshot(request, config, now) {
  const { venue } = await request("/api/v1/venue");
  assert(venue?.id === config.venueId && Array.isArray(venue.courts), "wrong-venue");
  // Shared floors must be explicitly mapped to their physical lighting circuits.
  for (const output of config.outputs) {
    for (const id of output.courtIds) {
      const court = venue.courts.find((c) => c.id === id);
      assert(court && !court.entry, "unsupported-or-missing-court");
      if (output.autoOff) assert((court.sharesFloorWith ?? []).every((linked) => output.courtIds.includes(linked)), "linked-floor-mapping-incomplete");
    }
  }
  const day = dayAt(now, venue.timeZone);
  // Business dates may cross midnight; include adjacent days for pre/post buffers.
  const query = { from: offsetDay(day, -1), to: offsetDay(day, 1) };
  const [bookings, occupancy] = await Promise.all([
    readAll(request, "/api/v1/bookings", "bookings", query),
    readAll(request, "/api/v1/occupancy", "occupancy", query),
  ]);
  return { bookings, occupancy };
}
function spansOf(data, config) {
  const windows = [];
  const add = (courtId, start, end) => {
    assert(integer(courtId, 1, 2147483647), "bad-court");
    const lo = instant(start);
    const hi = instant(end);
    assert(hi > lo, "bad-interval");
    windows.push({ courtId, lo: lo - config.leadMinutes * 60000, hi: hi + config.tailMinutes * 60000 });
  };
  for (const b of data.bookings) {
    assert(["confirmed", "cancelled"].includes(b.status) && typeof b.test === "boolean" && (typeof b.noShow === "boolean" || b.noShow === 0 || b.noShow === 1) && (b.holdUntil === null || typeof b.holdUntil === "string"), "invalid-booking");
    if (b.status === "confirmed" && !b.test && !b.noShow && b.holdUntil === null)
      add(b.courtId, b.startsAt, b.endsAt);
  }
  for (const o of data.occupancy) {
    assert(["active", "cancelled"].includes(o.status) && ["class", "competition", "block", "outage"].includes(o.kind), "invalid-occupancy");
    // Ordinary blocks/outages reserve time without implying that someone is playing.
    if (o.status !== "active" || !["class", "competition"].includes(o.kind)) continue;
    assert(Array.isArray(o.spans) && o.spans.length > 0, "missing-spans");
    for (const s of o.spans) add(o.courtId, s.occupiedFrom, s.occupiedUntil);
  }
  return windows;
}
export function desiredLights(data, config, now) {
  const windows = spansOf(data, config);
  return config.outputs.map((o) => ({
    ...o, on: windows.some((w) => o.courtIds.includes(w.courtId) && w.lo <= now && now < w.hi),
  }));
}
export function controller({ config, cloud, adapter, dryRun = true, log = console.log, clock = Date.now }) {
  const empty = new Map();
  return async () => {
    let desired;
    const start = clock();
    const fresh = () => clock() >= start && clock() - start <= 20000;
    try {
      const data = await snapshot(cloud, config, start);
      const now = clock();
      assert(fresh(), "stale-snapshot");
      desired = desiredLights(data, config, now);
    } catch {
      empty.clear();
      log("snapshot unavailable; no commands sent");
      return false;
    }
    let ok = true;
    for (const o of desired) {
      try {
        assert(fresh(), "stale-snapshot");
        const override = await adapter.read(o.override);
        if (override) { empty.delete(o.entity); log(o.entity + " manual override"); continue; }
        const current = await adapter.read(o.entity);
        const count = o.on ? 0 : (empty.get(o.entity) ?? 0) + 1;
        empty.set(o.entity, count);
        if (current === o.on || (!o.on && (!o.autoOff || count < 2))) continue;
        if (dryRun) { log(o.entity + " dry-run " + (o.on ? "on" : "off")); continue; }
        // Check again immediately before a command. Do not toggle or retry a write blindly.
        if (await adapter.read(o.override)) { empty.delete(o.entity); continue; }
        assert(fresh(), "stale-snapshot");
        await adapter.set(o.entity, o.on);
        const actual = await adapter.read(o.entity);
        assert(actual === o.on, "unconfirmed-device-state");
        log(o.entity + " reported " + (actual ? "on" : "off"));
      } catch {
        empty.delete(o.entity);
        ok = false;
        log(o.entity + " device state/command unconfirmed; check locally");
      }
    }
    return ok;
  };
}

async function main() {
  const args = process.argv.slice(2);
  assert(args[0] && args.slice(1).every((arg) => ["--apply", "--once"].includes(arg)), "usage: node scripts/iot-bridge.mjs CONFIG [--apply] [--once]");
  const config = configOf(JSON.parse(await readFile(args[0], "utf8")));
  const cloud = jsonClient(config.cloud, config.key);
  const adapter = homeAssistant(jsonClient(config.ha, config.token));
  const dryRun = !args.includes("--apply");
  const tick = controller({ config, cloud, adapter, dryRun });
  let stop = false;
  process.once("SIGTERM", () => { stop = true; });
  process.once("SIGINT", () => { stop = true; });
  console.log(dryRun ? "MySenam lighting bridge: dry-run (no commands)" : "MySenam lighting bridge: apply (ordinary lights only)");
  do {
    const ok = await tick();
    if (args.includes("--once")) { if (!ok) process.exitCode = 1; break; }
    if (!stop) await sleep(config.pollSeconds * 1000);
  } while (!stop);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error("IoT bridge configuration or startup failed; check the documented requirements. No credentials printed."); process.exitCode = 1; });
}
