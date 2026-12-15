import { assert } from "../core.mjs";

// Narrow local JSON lighting contract, not a generic request executor.
const record = v => v !== null && typeof v === "object" && !Array.isArray(v);
const safeKey = k => typeof k === "string" && /^[A-Za-z_][A-Za-z0-9_-]{0,47}$/.test(k) && !["__proto__", "constructor", "prototype"].includes(k);
const scalar = v => typeof v === "boolean" || v === 0 || v === 1 || (typeof v === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(v));
export function restPath(path) {
  assert(typeof path === "string" && path.length <= 200 && /^\/[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(path) &&
    path.split("/").every(p => p !== "." && p !== ".."), "rest-fixed-path-required");
  return path;
}
function fields(field) {
  assert(typeof field === "string" && field.length <= 160, "rest-field");
  const keys = field.split(".");
  assert(keys.length <= 6 && keys.every(safeKey), "rest-field");
  return keys;
}
function select(raw, field) {
  let value = raw;
  for (const key of fields(field)) {
    assert(record(value) && Object.hasOwn(value, key), "rest-field-missing");
    value = value[key];
  }
  return value;
}
function values(raw) {
  assert(scalar(raw.on) && scalar(raw.off) && typeof raw.on === typeof raw.off && raw.on !== raw.off, "rest-distinct-state-values");
  return { on: raw.on, off: raw.off };
}
export function restOrigin(raw) {
  assert(typeof raw === "string", "rest-private-origin");
  const u = new URL(raw);
  assert(raw === u.origin || raw === u.origin + "/", "rest-canonical-origin");
  const host = u.hostname, p = host.split(".").map(Number);
  assert(/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(host) && p.every(n => Number.isInteger(n) && n >= 0 && n <= 255) &&
    (p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168)) &&
    ["https:", "http:"].includes(u.protocol), "rest-private-origin");
  return u.origin;
}
export function restRead(raw) {
  assert(record(raw), "rest-read-mapping");
  fields(raw.field);
  return { kind: "read", path: restPath(raw.path), field: raw.field, ...values(raw) };
}
export function restOutput(raw, override) {
  assert(record(raw) && record(raw.command), "rest-output-mapping");
  const state = restRead(raw.state), command = raw.command;
  assert(["PUT", "POST"].includes(command.method) && safeKey(command.field), "rest-command-mapping");
  return { kind: "output", state, override: restRead(override),
    command: { path: restPath(command.path), method: command.method, field: command.field, ...values(command) } };
}
async function readJson(response) {
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  assert(type === "application/json", "rest-json-required");
  assert(Number(response.headers.get("content-length") ?? 0) <= 16384 && response.body, "rest-response-size");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) { await reader.cancel(); throw Error("rest-response-size"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export function restAdapter(raw, token, fetcher = fetch) {
  const base = restOrigin(raw.url);
  assert(raw.isolatedNetwork === true, "rest-isolation-acknowledgement");
  assert(raw.auth === "none" || raw.auth === "bearer", "rest-auth-mode");
  assert(raw.auth === "none" ? token === undefined && raw.tokenEnv === undefined :
    base.startsWith("https:") && typeof token === "string" && /^[\x21-\x7e]{1,1024}$/.test(token), "rest-auth-https");
  const identityPath = restPath(raw.identityPath);
  fields(raw.identityField);
  assert(typeof raw.deviceId === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(raw.deviceId), "rest-device-id");
  const timeoutMs = raw.timeoutMs ?? 2000;
  assert(Number.isInteger(timeoutMs) && timeoutMs >= 500 && timeoutMs <= 3000, "rest-timeout");
  const request = async (path, method = "GET", body, fresh = () => true) => {
    const url = base + restPath(path);
    assert(fresh(), "stale-snapshot");
    const response = await fetcher(url, {
      method, headers: { Accept: "application/json", "Cache-Control": "no-store",
        ...(token === undefined ? {} : { Authorization: "Bearer " + token }),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
    });
    try {
      assert(response.ok && !response.redirected, "rest-http-failure");
      if (method === "GET") return await readJson(response);
      // A 2xx is only an acknowledgement; the controller subsequently reads actual state.
    } finally {
      if (response.body && !response.body.locked) await response.body.cancel().catch(() => {});
    }
  };
  const identity = async () => {
    assert(select(await request(identityPath), raw.identityField) === raw.deviceId, "rest-identity-mismatch");
  };
  const readState = async mapping => {
    const v = select(await request(mapping.path), mapping.field);
    assert(v === mapping.on || v === mapping.off, "rest-unknown-state");
    return v === mapping.on;
  };
  return {
    base, identityPath, identityField: raw.identityField,
    async read(target) {
      assert(target?.kind === "read" || target?.kind === "output", "rest-read-only-target");
      await identity();
      return readState(target.kind === "output" ? target.state : target);
    },
    async set(target, on, fresh = () => true) {
      assert(target?.kind === "output" && typeof on === "boolean", "rest-output-only");
      assert(fresh(), "stale-snapshot");
      await identity();
      assert(!(await readState(target.override)), "rest-manual-override");
      const c = target.command;
      await request(c.path, c.method, { [c.field]: on ? c.on : c.off }, fresh);
      return "acknowledged"; // a 2xx reply
    },
  };
}
