// Separate from lighting. No device output, offline credential store or exit interlock.
const need = (ok, code) => { if (!ok) throw Error(code); };
const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v, keys) => object(v) && Object.keys(v).every(k => keys.includes(k)) && keys.every(k => Object.hasOwn(v,k));
const permits = new Set(["membership","pass","day_pass","travel","booking","already_in"]);
const refusals = new Set(["unknown_credential","wrong_door","nothing_admits","full","waiver_needed","sign_off_needed","induction_needed","unpaid","too_early","over","cancelled","blocked","flagged","membership_lapsed","not_member","desk_only","venue_closed","refused"]);
const unavailable = () => ({ allow: false, reason: "unavailable" });
export function accessConfig(raw, env = process.env) {
  need(exact(raw, ["version","mysenamUrl","door","mode"]) && raw.version === 1, "entry-config");
  const url = new URL(raw.mysenamUrl);
  need(typeof raw.mysenamUrl === "string" && url.protocol === "https:" &&
    (raw.mysenamUrl === url.origin || raw.mysenamUrl === url.origin + "/"), "entry-origin");
  need(Number.isSafeInteger(raw.door) && raw.door > 0 && raw.door <= 2147483647, "entry-door-required");
  need(["observe","admit"].includes(raw.mode), "entry-mode");
  need(/^ms_e_[A-Za-z0-9_-]{32}$/.test(env.MYSENAM_ENTRY_KEY ?? ""), "entry-key-required");
  return { base: url.origin, door: raw.door, mode: raw.mode, key: env.MYSENAM_ENTRY_KEY };
}
export function credentialOf(raw, base) {
  if (typeof raw !== "string" || raw.length > 512) return null;
  const code = raw.trim();
  if (/^mse_[A-Za-z0-9_-]{32}$/.test(code) || /^[a-f0-9]{32}$/.test(code)) return code;
  // A QR URL is parsed locally, never fetched. Only the configured installation.
  const prefix = base + "/checkin/";
  return code.startsWith(prefix) && /^[a-f0-9]{32}$/.test(code.slice(prefix.length)) ? code.slice(prefix.length) : null;
}
async function boundedJson(res) {
  need(res.ok && !res.redirected && res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json", "entry-response");
  need(res.body && Number(res.headers.get("content-length") ?? 0) <= 4096, "entry-response-size");
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      need(size <= 4096, "entry-response-size");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export function accessAuthorizer(config, { fetcher = fetch, clock = Date.now, monotonic = () => performance.now() } = {}) {
  let busy = false;
  const request = async (path, body) => {
    const response = await fetcher(config.base + path, {
      method: "POST", headers: { Authorization: "Bearer " + config.key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), redirect: "error", cache: "no-store", signal: AbortSignal.timeout(3000),
    });
    try { return await boundedJson(response); }
    finally { if (response.body && !response.body.locked) await response.body.cancel().catch(() => {}); }
  };
  return {
    async check(raw) {
      const credential = credentialOf(raw, config.base);
      if (!credential) return { allow: false, reason: "invalid_credential" };
      if (busy) return { allow: false, reason: "busy" };
      busy = true;
      const start = monotonic();
      try {
        const record = config.mode === "admit";
        const answer = await request("/api/v1/entry/check", { credential, door: config.door, record });
        const elapsed = monotonic() - start;
        if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 3000 || !object(answer)) return unavailable();
        if (answer.allow === false && refusals.has(answer.reason)) return { allow: false, reason: answer.reason };
        if (answer.allow !== true || !permits.has(answer.reason) ||
          typeof answer.until !== "string" || !/T\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(answer.until) ||
          (record && typeof answer.recorded !== "boolean")) return unavailable();
        const until = Date.parse(answer.until), now = clock();
        if (!Number.isFinite(until) || !Number.isFinite(now) || until <= now) return { allow: false, reason: "expired" };
        // Observe mode cannot return a grant. A positive decision is not proof of passage.
        if (!record) return { allow: false, wouldAllow: true, reason: "observe" };
        return { allow: true, reason: answer.reason, validUntil: new Date(Math.min(until, now + 2000)).toISOString(), recorded: answer.recorded };
      } catch { return unavailable(); }
      finally { busy = false; }
    },
    // An exit report is telemetry AFTER independent physical egress, never authorization.
    async reportExit(raw) {
      if (config.mode !== "admit") return { reported: false, reason: "observe" };
      const credential = credentialOf(raw, config.base);
      if (!credential) return { reported: false, reason: "invalid_credential" };
      if (busy) return { reported: false, reason: "busy" };
      busy = true;
      try {
        const answer = await request("/api/v1/entry/exit", { credential, door: config.door });
        return answer?.allow === true && ["checked_out","not_in","unknown_credential"].includes(answer.reason)
          ? { reported: true, reason: answer.reason } : { reported: false, reason: "unavailable" };
      } catch { return { reported: false, reason: "unavailable" }; }
      finally { busy = false; }
    },
  };
}
export async function dispatchAccess(authorizer, input) {
  if (!exact(input, ["action","credential"]) || !["check","report_exit"].includes(input.action)) return unavailable();
  return input.action === "check" ? authorizer.check(input.credential) : authorizer.reportExit(input.credential);
}
