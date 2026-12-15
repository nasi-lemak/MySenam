export const assert = (ok, code) => { if (!ok) throw new Error(code); };
export const entityPattern = /^(light|switch)\.[a-z0-9_]+$/;
export const overridePattern = /^input_boolean\.[a-z0-9_]+$/;
export const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const instant = (v) => {
  assert(typeof v === "string" && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)), "bad-instant");
  return Date.parse(v);
};
export function origin(raw, local = false) {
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

// The largest difference allowed between this host's clock and MySenam's (its HTTP Date header).
// Bookings are compared with the local clock, so a gateway whose clock has drifted would light
// the wrong hour or switch off during play; a cloud reply from such a host is refused instead.
export const CLOUD_CLOCK_SKEW_MS = 120000;
export function jsonClient(base, token, fetcher = fetch, { maxClockSkewMs, now = Date.now } = {}) {
  return async (path, body) => {
    const res = await fetcher(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: "Bearer " + token, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    assert(res.ok, "http-" + res.status);
    if (maxClockSkewMs !== undefined) {
      const server = Date.parse(res.headers.get("date") ?? "");
      assert(Number.isFinite(server) && Math.abs(now() - server) <= maxClockSkewMs, "clock-skew");
    }
    return res.json();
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
      if (output.autoOff || output.hvac) assert((court.sharesFloorWith ?? []).every((linked) => output.courtIds.includes(linked)), "linked-floor-mapping-incomplete");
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
function spansOf(data) {
  const windows = [];
  const add = (courtId, start, end) => {
    assert(integer(courtId, 1, 2147483647), "bad-court");
    const lo = instant(start);
    const hi = instant(end);
    assert(hi > lo, "bad-interval");
    windows.push({ courtId, lo, hi });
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
// HVAC requests demand from a BMS, never compressor power or temperature setpoints.
export function hvacPolicy(raw, kind) {
  assert(kind === "bacnet-ip" && raw && typeof raw === "object" && !Array.isArray(raw) &&
    Object.keys(raw).every(k => ["bmsApproved","preCoolMinutes","postCoolMinutes","minOnMinutes","minOffMinutes"].includes(k)) &&
    raw.bmsApproved === true, "hvac-bms-approval-required");
  const { preCoolMinutes = 30, postCoolMinutes = 10, minOnMinutes = 10, minOffMinutes = 5 } = raw;
  assert(integer(preCoolMinutes, 0, 120) && integer(postCoolMinutes, 0, 60) &&
    integer(minOnMinutes, 5, 120) && integer(minOffMinutes, 5, 120), "hvac-timing");
  return { preCoolMinutes, postCoolMinutes, minOnMinutes, minOffMinutes };
}
function buffers(config, o) {
  return { lead: (o.hvac?.preCoolMinutes ?? config.leadMinutes) * 60000, tail: (o.hvac?.postCoolMinutes ?? config.tailMinutes) * 60000 };
}
function demandAt(windows, config, o, now) {
  const { lead, tail } = buffers(config, o);
  return windows.some(w => o.courtIds.includes(w.courtId) && w.lo - lead <= now && now < w.hi + tail);
}
// When the sessions demanding this output now end (with the tail), or 0 when none does.
function demandUntil(windows, config, o, now) {
  const { lead, tail } = buffers(config, o);
  return windows.filter(w => o.courtIds.includes(w.courtId) && w.lo - lead <= now && now < w.hi + tail)
    .reduce((end, w) => Math.max(end, w.hi + tail), 0);
}
export function desiredLights(data, config, now) {
  const windows = spansOf(data);
  return config.outputs.map(o => ({ ...o, on: demandAt(windows, config, o, now) }));
}
// Dwell is based on uninterrupted observations of accepted demand, not a guessed
// compressor runtime. A restart, fault, override or long observation gap resets it.
export function hvacDwell({ maxGapMs }) {
  const states = new Map();
  return {
    clear() { states.clear(); },
    forget(id) { states.delete(id); },
    observe(id, on, time) {
      assert(typeof on === "boolean" && Number.isFinite(time), "hvac-observation");
      const prev = states.get(id);
      const since = prev && prev.on === on && time >= prev.last && time - prev.last <= maxGapMs ? prev.since : time;
      states.set(id, { on, since, last: time });
    },
    ready(id, current, policy, time) {
      const v = states.get(id);
      const minutes = current ? policy.minOnMinutes : policy.minOffMinutes;
      return !!v && v.on === current && time >= v.last && time - v.last <= maxGapMs && time - v.since >= minutes * 60000;
    },
  };
}
// Why a snapshot failed decides what an offline schedule may do: only an unreachable MySenam (a
// network failure, a timeout, a server error) lets cached sessions switch lighting on. A refused
// key withdraws the cache; a clock fault or a malformed or wrong-venue reply uses nothing. Node's fetch
// reports a network failure as a TypeError "fetch failed"; any other TypeError (reading a null reply,
// say) is a malformed reply, not an unreachable MySenam.
export function snapshotFailure(error) {
  const message = String(error?.message ?? "");
  if (/^http-(401|403)$/.test(message)) return "refused";
  if (/^http-5\d\d$/.test(message) || ["AbortError", "TimeoutError"].includes(error?.name)) return "unreachable";
  if (error?.name === "TypeError" && message === "fetch failed") return "unreachable";
  return "invalid";
}
// The largest read-back settling an adapter may configure (B179): at most three waits, each 100 ms
// to 5 s, 8 s in all. A late read-back is waited for, never answered with another command.
export function readBackDelays(raw, fallback = []) {
  if (raw === undefined) return [...fallback];
  assert(Array.isArray(raw) && raw.length <= 3 && raw.every(ms => integer(ms, 100, 5000)) && raw.reduce((a, b) => a + b, 0) <= 8000, "read-back-delays");
  return [...raw];
}
const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export function controller({ config, cloud, adapter, dryRun = true, hvacApply = false, log = console.log, clock = Date.now,
  monotonic = () => performance.now(), sleep = defaultSleep, holds = null, offline = null, onHealth = () => {} }) {
  const empty = new Map();
  // A session seen in progress keeps its output from being switched off automatically until the end
  // it had when seen (plus the tail), even if it then disappears from the snapshot: a booking
  // cancelled, marked a no-show or moved while people are on court must not cut their lights.
  // With a hold store it is kept on disk too, so a restart remembers it (ADR 0107).
  const inProgress = new Map();
  let holdsLoaded = holds === null;
  const dwell = hvacDwell({ maxGapMs: config.pollSeconds * 1000 + 40000 });
  let offset = 0;
  const maxObservationGap = config.pollSeconds * 1000 + 40000;
  const loadHolds = async () => {
    if (holdsLoaded) return true;
    holdsLoaded = true;
    const now = clock();
    const { status, holds: kept } = await holds.load(now);
    for (const [id, until] of kept) inProgress.set(id, until);
    if (status === "untrusted") {
      // Not known whether a session was in progress: nothing is switched off automatically for a while.
      const holdMs = holds.untrustedHoldMs ?? 4 * 3600000;
      for (const o of config.outputs) inProgress.set(o.entity, now + holdMs);
      log("hold state unreadable or corrupt; automatic off suspended until " + new Date(now + holdMs).toISOString());
      await holds.save(inProgress, now, { keepAside: true }).catch(() => log("hold state not saved; a restart would forget sessions in progress"));
    } else if (status === "loaded" && kept.size) log("sessions in progress remembered from before the restart: " + [...kept.keys()].join(", "));
    return true;
  };
  const saveHolds = async () => {
    if (holds === null) return true;
    const now = clock();
    for (const [id, until] of inProgress) if (until <= now) inProgress.delete(id);
    try { await holds.save(inProgress, now); return true; }
    catch { log("hold state not saved; a restart would forget sessions in progress"); return false; }
  };
  // Switch one output and confirm it: the override is read again just before the command, the command
  // is sent once, and the state is read back, waiting the adapter's bounded settling delays for a slow
  // device. A read-back that stays wrong is a fault; it is never answered by sending the command again.
  const actuate = async (o, on, commandFresh, detail) => {
    const finalOverride = await adapter.read(o.override);
    assert(typeof finalOverride === "boolean", "unknown-override");
    if (finalOverride) return "override";
    assert(commandFresh(), "stale-or-changed-demand");
    const { delaysMs = [], confirmation = "device_state" } = adapter.readBack?.(o.entity) ?? {};
    try {
      const ack = await adapter.set(o.entity, on, commandFresh);
      detail.command = ack === "acknowledged" ? "acknowledged" : "submitted";
    } catch (e) { detail.command = "failed"; throw e; }
    for (let attempt = 0; ; attempt++) {
      if (attempt > 0) {
        await sleep(delaysMs[attempt - 1]);
        // Before concluding after a wait: the cycle is still within its bound and nobody took over.
        if (!commandFresh.inTime()) { detail.confirmation = "unconfirmed"; throw Error("read-back-out-of-time"); }
        const override = await adapter.read(o.override).catch(() => undefined);
        if (override === true) { detail.confirmation = "unconfirmed"; return "override"; }
      }
      let actual;
      try { actual = await adapter.read(o.entity); } catch { actual = undefined; }
      detail.readBacks = attempt + 1;
      if (actual === on) { detail.confirmation = confirmation; return "confirmed"; }
      if (attempt >= delaysMs.length) { detail.confirmation = actual === undefined ? "unknown" : "unconfirmed"; throw Error("unconfirmed-device-state"); }
    }
  };
  const describe = d => d.id + " " + (d.on ? "on" : "off") + ": command " + (d.command === "failed" ? "not acknowledged (it may still have reached the device)" : d.command) +
    (d.confirmation === "none" ? "" : "; " + ({ device_state: "confirmed by the device's reported state",
      independent_feedback: "confirmed by independent feedback", unconfirmed: "not confirmed", unknown: "state unknown" })[d.confirmation]) +
    (d.readBacks ? " after " + d.readBacks + " read" + (d.readBacks === 1 ? "" : "s") : "");
  // MySenam unreachable: approved lighting with a cached session now may be switched on; nothing is
  // switched off; overrides and read-back keep authority; everything else holds as it is.
  const offlineCycle = async (health, details, started) => {
    const plan = await offline.plan(clock());
    if (!plan.ok) { log("snapshot unavailable; offline schedule not used (" + plan.reason + "); no commands sent"); return; }
    const inTime = () => { const e = monotonic() - started; return e >= 0 && e <= 20000; };
    for (const o of config.outputs) {
      if (!offline.approved.has(o.entity) || !plan.on(o.entity, clock())) continue;
      const detail = { id: o.entity, on: true, source: "offline_schedule", command: "none", confirmation: "none", readBacks: 0 };
      details.push(detail);
      try {
        assert(inTime(), "stale-cycle");
        const override = await adapter.read(o.override);
        assert(typeof override === "boolean", "unknown-override");
        if (override) { health.set(o.entity, "override"); log(o.entity + " manual override"); continue; }
        const current = await adapter.read(o.entity);
        assert(typeof current === "boolean", "unknown-device-state");
        health.set(o.entity, "checked");
        if (current) continue;
        if (dryRun) { detail.command = "dry_run"; log(o.entity + " dry-run on (offline schedule)"); continue; }
        const stillOn = () => inTime() && plan.on(o.entity, clock());
        stillOn.inTime = inTime;
        const outcome = await actuate(o, true, stillOn, detail);
        if (outcome === "override") { health.set(o.entity, "override"); log(o.entity + " manual override during the command; nothing more sent"); continue; }
        log(describe(detail) + " (offline schedule, cached at " + new Date(plan.issuedAt).toISOString() + ")");
      } catch {
        health.set(o.entity, "fault");
        log((detail.command === "none" ? o.entity + " device state unknown" : describe(detail)) + "; check locally (offline schedule)");
      }
    }
  };
  return async () => {
    let desired, windows;
    const health = new Map(config.outputs.map(o => [o.entity, "not_checked"]));
    const details = [];
    // The report sent to MySenam keeps its fixed shape; the local detail goes to the log and onHealth's second argument.
    const emit = (snapshot) => onHealth({ snapshot, circuits: snapshot === "ok" ? [...health].map(([id, state]) => ({ id, state })) :
      config.outputs.map(o => ({ id: o.entity, state: "not_checked" })) }, { circuits: [...health].map(([id, state]) => ({ id, state })), details });
    const start = clock(), startedMono = monotonic();
    const fresh = () => {
      const elapsed = monotonic() - startedMono, wall = clock() - start;
      return elapsed >= 0 && elapsed <= 20000 && wall >= 0 && wall <= 20000 && Math.abs(wall - elapsed) <= 2000;
    };
    let ok = true;
    try {
      const data = await snapshot(cloud, config, start);
      const now = clock();
      assert(fresh(), "stale-snapshot");
      windows = spansOf(data);
      desired = config.outputs.map(o => ({ ...o, on: demandAt(windows, config, o, now) }));
    } catch (error) {
      empty.clear(); dwell.clear();
      const why = snapshotFailure(error);
      if (offline && why === "refused") await offline.forget().catch(() => {});
      if (offline && why === "unreachable") await offlineCycle(health, details, startedMono);
      else log("snapshot unavailable; no commands sent");
      emit("unavailable");
      return false;
    }
    // Read only once a snapshot has passed the clock check, so a gateway whose clock is still wrong
    // after a reboot does not judge the file by it.
    try { await loadHolds(); } catch { ok = false; log("hold state could not be read"); }
    if (offline) {
      try { await offline.remember(windows, start); } catch { ok = false; log("offline schedule not cached"); }
    }
    // Rotate the starting circuit so a slow device cannot always starve the last ones.
    const ordered = [...desired.slice(offset), ...desired.slice(0, offset)];
    offset = (offset + 1) % desired.length;
    for (const o of ordered) {
      let detail = null;
      try {
        assert(fresh(), "stale-snapshot");
        const override = await adapter.read(o.override);
        assert(typeof override === "boolean", "unknown-override");
        if (override) { health.set(o.entity, "override"); empty.delete(o.entity); dwell.forget(o.entity); log(o.entity + " manual override"); continue; }
        const current = await adapter.read(o.entity);
        assert(typeof current === "boolean" && fresh(), "unknown-or-stale-device-state");
        health.set(o.entity, "checked");
        const wallNow = clock();
        const on = demandAt(windows, config, o, wallNow);
        if (on) inProgress.set(o.entity, Math.max(inProgress.get(o.entity) ?? 0, demandUntil(windows, config, o, wallNow)));
        else if ((inProgress.get(o.entity) ?? 0) <= wallNow) inProgress.delete(o.entity);
        const held = !on && inProgress.has(o.entity);
        const observed = monotonic(), prior = empty.get(o.entity);
        const count = on ? 0 : (prior && observed >= prior.at && observed - prior.at <= maxObservationGap ? prior.count : 0) + 1;
        empty.set(o.entity, { count, at: observed });
        if (o.hvac) dwell.observe(o.entity, current, monotonic());
        if (current === on || (!on && (!o.autoOff || count < 2))) continue;
        if (held) { log(o.entity + " kept on until the end of the session seen in progress"); continue; }
        if (o.hvac && !dwell.ready(o.entity, current, o.hvac, monotonic())) { log(o.entity + " HVAC demand dwell"); continue; }
        if (dryRun || (o.hvac && !hvacApply)) { details.push({ id: o.entity, on, source: "snapshot", command: "dry_run", confirmation: "none", readBacks: 0 }); log(o.entity + " dry-run " + (on ? "on" : "off")); continue; }
        detail = { id: o.entity, on, source: "snapshot", command: "none", confirmation: "none", readBacks: 0 };
        details.push(detail);
        // Check again immediately before a command. Do not toggle or retry a write blindly.
        const commandFresh = () => fresh() && demandAt(windows, config, o, clock()) === on &&
          (!o.hvac || dwell.ready(o.entity, current, o.hvac, monotonic()));
        commandFresh.inTime = fresh;
        const outcome = await actuate(o, on, commandFresh, detail);
        if (outcome === "override") { health.set(o.entity, "override"); empty.delete(o.entity); dwell.forget(o.entity); if (detail.command !== "none") log(o.entity + " manual override during read-back; nothing more sent"); continue; }
        if (o.hvac) dwell.observe(o.entity, on, monotonic());
        log(describe(detail));
      } catch {
        health.set(o.entity, "fault");
        empty.delete(o.entity); dwell.forget(o.entity);
        ok = false;
        log(detail && detail.command !== "none" ? describe(detail) + "; fault, check locally" : o.entity + " device state/command unconfirmed; check locally");
      }
    }
    if (!(await saveHolds())) ok = false;
    emit("ok");
    return ok;
  };
}
