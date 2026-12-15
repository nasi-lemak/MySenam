// The one local client of MySenam's entry API (ADR 0090): separate from lighting, with its own entry-scope key.
// No device output, offline credential store, cache, retry or exit interlock. A scan is never fetched: only the
// configured installation's fixed entry endpoints are ever called.
const need = (ok, code) => { if (!ok) throw Error(code); };
const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const only = (v, required, optional = []) => object(v) && required.every(k => Object.hasOwn(v, k)) &&
  Object.keys(v).every(k => required.includes(k) || optional.includes(k));
// The server's reasons (src/lib/entry-devices.ts REASONS): the first six allow, the rest refuse.
const permits = new Set(["membership","pass","day_pass","travel","booking","already_in"]);
const refusals = new Set(["unknown_credential","wrong_door","nothing_admits","full","waiver_needed","sign_off_needed","induction_needed","unpaid","too_early","over","cancelled","blocked","flagged","membership_lapsed","not_member","desk_only","venue_closed","refused"]);
const INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/;
/** A grant is for this moment only: at most this long after the answer, never stored or replayed. */
export const GRANT_MS = 2000;
const unavailable = () => ({ allow: false, reason: "unavailable" });

export function accessConfig(raw, env = process.env) {
  need(only(raw, ["version","mysenamUrl","door","mode"], ["timeoutMs"]) && raw.version === 1 && typeof raw.mysenamUrl === "string", "entry-config");
  const url = new URL(raw.mysenamUrl);
  need(url.protocol === "https:" && !url.username && !url.password &&
    (raw.mysenamUrl === url.origin || raw.mysenamUrl === url.origin + "/"), "entry-origin");
  need(Number.isSafeInteger(raw.door) && raw.door > 0 && raw.door <= 2147483647, "entry-door-required");
  need(["observe","admit"].includes(raw.mode), "entry-mode");
  const timeoutMs = raw.timeoutMs ?? 3000;
  need(Number.isInteger(timeoutMs) && timeoutMs >= 500 && timeoutMs <= 5000, "entry-timeout");
  need(/^ms_e_[A-Za-z0-9_-]{32}$/.test(env.MYSENAM_ENTRY_KEY ?? ""), "entry-key-required");
  return { base: url.origin, door: raw.door, mode: raw.mode, timeoutMs, key: env.MYSENAM_ENTRY_KEY };
}

/** A scan as a credential: a personal entry code, a booking's check-in token, or this installation's own
 * `/checkin/<token>` QR address, parsed locally and never visited. Anything else is refused without a call. */
export function credentialOf(raw, base) {
  if (typeof raw !== "string" || raw.length > 512) return null;
  const code = raw.trim();
  if (/^mse_[A-Za-z0-9_-]{32}$/.test(code) || /^[a-f0-9]{32}$/.test(code)) return code;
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
      const { done, value } = await reader.read();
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

/**
 * The server's answer as a local decision, or null where it is not a well-formed answer to what was asked (a
 * recorded flag exactly when recording was asked). Observe never grants; admit grants for at most GRANT_MS. No
 * name is passed on.
 */
export function interpret(answer, now, record) {
  if (!object(answer) || typeof answer.allow !== "boolean") return null;
  if (answer.allow === false) return refusals.has(answer.reason) ? { allow: false, reason: answer.reason } : null;
  if (!permits.has(answer.reason) || typeof answer.until !== "string" || !INSTANT.test(answer.until)) return null;
  if (record ? typeof answer.recorded !== "boolean" : Object.hasOwn(answer, "recorded")) return null;
  const until = Date.parse(answer.until);
  if (!Number.isFinite(until) || !Number.isFinite(now) || until <= now) return { allow: false, reason: "expired" };
  if (!record) return { allow: false, wouldAllow: true, reason: "observe", basis: answer.reason };
  return { allow: true, reason: answer.reason, validUntil: new Date(Math.min(until, now + GRANT_MS)).toISOString(), recorded: answer.recorded };
}

/** A refusal the server gave before it could record anything (bad request, key, scope or budget). */
class Refused extends Error {}

export function accessAuthorizer(config, { fetcher = fetch, clock = Date.now, monotonic = () => performance.now() } = {}) {
  let busy = false;
  const request = async (path, body) => {
    const response = await fetcher(config.base + path, {
      method: "POST", headers: { Authorization: "Bearer " + config.key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), redirect: "error", cache: "no-store", signal: AbortSignal.timeout(config.timeoutMs),
    });
    try {
      if (response.status >= 400 && response.status < 500) throw new Refused("entry-refused");
      return await boundedJson(response);
    } finally { if (response.body && !response.body.locked) await response.body.cancel().catch(() => {}); }
  };
  return {
    async check(raw) {
      const credential = credentialOf(raw, config.base);
      if (!credential) return { allow: false, reason: "invalid_credential" };
      if (busy) return { allow: false, reason: "busy" };
      busy = true;
      const record = config.mode === "admit";
      // Once a recording request may have reached MySenam, a lost or late answer may still have let somebody in on
      // the record: the controller refuses and staff check *Here now* (docs/features/venue-operations.md#doors-and-turnstiles).
      const lost = () => (record ? { allow: false, reason: "outcome_unknown" } : unavailable());
      const start = monotonic();
      try {
        const answer = await request("/api/v1/entry/check", { credential, door: config.door, record });
        const elapsed = monotonic() - start;
        if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > config.timeoutMs) return lost();
        return interpret(answer, clock(), record) ?? lost();
      } catch (e) { return e instanceof Refused ? unavailable() : lost(); }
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

/** One message from the trusted local integrator: no door, mode or address of its own, only what was scanned. */
export async function dispatchAccess(authorizer, input) {
  if (!only(input, ["action","credential"]) || !["check","report_exit"].includes(input.action)) return unavailable();
  return input.action === "check" ? authorizer.check(input.credential) : authorizer.reportExit(input.credential);
}
