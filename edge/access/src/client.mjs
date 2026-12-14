// Standalone access decision preview. Never opens a door or records attendance.
const ALLOW = new Set(["membership", "pass", "day_pass", "travel", "booking", "already_in"]);
const DENY = new Set(["unknown_credential", "wrong_door", "nothing_admits", "full", "waiver_needed",
  "sign_off_needed", "induction_needed", "unpaid", "too_early", "over", "cancelled", "blocked",
  "flagged", "membership_lapsed", "not_member", "desk_only", "venue_closed", "refused"]);
const unavailable = () => ({ decision: "unavailable", reason: "check_failed" });
const invalid = () => ({ decision: "denied", reason: "invalid_credential" });
const need = (ok, code) => { if (!ok) throw Error(code); };

export function accessConfig(raw, env) {
  need(raw && raw.version === 1 && typeof raw.mysenamUrl === "string", "access-config");
  const url = new URL(raw.mysenamUrl);
  need(url.protocol === "https:" && (raw.mysenamUrl === url.origin || raw.mysenamUrl === url.origin + "/"), "access-https-origin");
  need(Number.isInteger(raw.door) && raw.door > 0 && raw.door <= 2147483647, "access-fixed-door");
  const timeoutMs = raw.timeoutMs ?? 3000;
  need(Number.isInteger(timeoutMs) && timeoutMs >= 500 && timeoutMs <= 5000, "access-timeout");
  need(typeof env.MYSENAM_ACCESS_KEY === "string" && /^ms_e_[A-Za-z0-9_-]{32}$/.test(env.MYSENAM_ACCESS_KEY), "access-entry-key");
  return { origin: url.origin, door: raw.door, timeoutMs, key: env.MYSENAM_ACCESS_KEY };
}

export function credentialOf(raw, origin) {
  if (typeof raw !== "string" || raw.length > 512) return null;
  const value = raw.trim();
  if (/^mse_[A-Za-z0-9_-]{32}$/.test(value) || /^[a-f0-9]{32}$/.test(value)) return value;
  try {
    const u = new URL(value);
    const m = /^\/checkin\/([a-f0-9]{32})$/.exec(u.pathname);
    // Never navigate to the scanned URL, and only accept canonical same-install QR links.
    return m && u.origin === origin && value === origin + u.pathname ? m[1] : null;
  } catch { return null; }
}

export function interpret(raw, now) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || typeof raw.allow !== "boolean" ||
      Object.hasOwn(raw, "recorded")) return unavailable();
  if (!raw.allow) return DENY.has(raw.reason) ? { decision: "denied", reason: raw.reason } : unavailable();
  if (!ALLOW.has(raw.reason) || typeof raw.until !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(raw.until) ||
      !Number.isFinite(now) || !(Date.parse(raw.until) > now)) return unavailable();
  // No credential, name, expiration, or reusable grant is returned to the reader.
  return { decision: "eligible", reason: raw.reason };
}

async function boundedJson(response) {
  need(response.ok && !response.redirected && response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json", "access-http");
  need(Number(response.headers.get("content-length") ?? 0) <= 4096 && response.body, "access-size");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) throw Error("access-size");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Reader adapters provide a single scanned string. Results are advisory for staff,
 * not an unlock signal. No cache, hardware writer, exit dependency or retry. */
export function createReviewer(raw, env, { fetcher = fetch, clock = Date.now, monotonic = () => performance.now() } = {}) {
  const config = accessConfig(raw, env);
  let busy = false;
  return async scanned => {
    const credential = credentialOf(scanned, config.origin);
    if (!credential) return invalid();
    if (busy) return unavailable();
    busy = true;
    const start = monotonic();
    try {
      const response = await fetcher(config.origin + "/api/v1/entry/check", {
        method: "POST", redirect: "error", cache: "no-store",
        headers: { Authorization: "Bearer " + config.key, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ credential, door: config.door, record: false }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      try {
        const raw = await boundedJson(response);
        const elapsed = monotonic() - start;
        if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > config.timeoutMs) return unavailable();
        return interpret(raw, clock());
      } finally {
        if (response.body && !response.body.locked) await response.body.cancel().catch(() => {});
      }
    } catch { return unavailable(); }
    finally { busy = false; }
  };
}
