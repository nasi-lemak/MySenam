import { test } from "node:test";
import assert from "node:assert/strict";
import { accessConfig, credentialOf, interpret, createReviewer } from "../src/client.mjs";
const cfg = { version: 1, mysenamUrl: "https://book.example", door: 42, timeoutMs: 1000 };
const env = { MYSENAM_ACCESS_KEY: "ms_e_" + "a".repeat(32) };
const code = "mse_" + "b".repeat(32), booking = "a".repeat(32);
const until = "2027-01-01T00:00:00.000Z", now = Date.parse("2026-12-14T00:00:00Z");
const allowed = { allow: true, reason: "booking", until, name: "Private N." };
const json = v => new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } });
test("fixed door and HTTPS origin, dedicated entry key, strict QR format", () => {
  assert.equal(accessConfig(cfg, env).door, 42);
  for (const raw of [{ door: 0 }, { door: null }, { mysenamUrl: "http://book.example" }, { mysenamUrl: "https://book.example/path" }])
    assert.throws(() => accessConfig({ ...cfg, ...raw }, env));
  assert.throws(() => accessConfig(cfg, { MYSENAM_ACCESS_KEY: "ms_o_" + "a".repeat(32) }));
  assert.equal(credentialOf(code, cfg.mysenamUrl), code);
  assert.equal(credentialOf(cfg.mysenamUrl + "/checkin/" + booking, cfg.mysenamUrl), booking);
  for (const raw of ["ABC123", "https://other.example/checkin/" + booking, cfg.mysenamUrl + "/checkin/" + booking + "?x=1", code + "\n" + code])
    assert.equal(credentialOf(raw, cfg.mysenamUrl), null);
});
test("strict decision interpretation and privacy", () => {
  assert.deepEqual(interpret(allowed, now), { decision: "eligible", reason: "booking" });
  assert.deepEqual(interpret({ allow: false, reason: "unpaid" }, now), { decision: "denied", reason: "unpaid" });
  for (const raw of [{ ...allowed, until: "2020-01-01T00:00:00Z" }, { ...allowed, reason: "unpaid" }, { ...allowed, recorded: false },
    { ...allowed, allow: "true" }, { allow: false, reason: "secret" }, null])
    assert.equal(interpret(raw, now).decision, "unavailable");
});
test("always checks online with fixed door and record false, strips name, never retries", async () => {
  const calls = [];
  const review = createReviewer(cfg, env, { clock: () => now, monotonic: () => 0, fetcher: async (url, init) => {
    calls.push({ url, init }); return json(allowed);
  }});
  assert.equal((await review("ABC123")).decision, "denied");
  assert.equal(calls.length, 0);
  assert.deepEqual(await review(code), { decision: "eligible", reason: "booking" });
  assert.deepEqual(await review(code), { decision: "eligible", reason: "booking" });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, cfg.mysenamUrl + "/api/v1/entry/check");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.headers.Authorization, "Bearer " + env.MYSENAM_ACCESS_KEY);
  assert.deepEqual(JSON.parse(calls[0].init.body), { credential: code, door: 42, record: false });
});
test("offline, revoked, malformed, oversized or late responses never allow", async () => {
  for (const fetcher of [
    async () => { throw Error("private secret"); },
    async () => new Response(null, { status: 401 }),
    async () => new Response(null, { status: 429 }),
    async () => new Response("x".repeat(5000), { headers: { "content-type": "application/json" } }),
    async () => new Response("bad json", { headers: { "content-type": "application/json" } }),
  ]) {
    const review = createReviewer(cfg, env, { fetcher, clock: () => now, monotonic: () => 0 });
    assert.deepEqual(await review(code), { decision: "unavailable", reason: "check_failed" });
  }
  let t = 0;
  const late = createReviewer(cfg, env, { fetcher: async () => { t = 1001; return json(allowed); }, clock: () => now, monotonic: () => t });
  assert.equal((await late(code)).decision, "unavailable");
});
test("concurrent scan does not reuse or queue a decision", async () => {
  let release;
  const review = createReviewer(cfg, env, { fetcher: () => new Promise(r => { release = r; }), clock: () => now, monotonic: () => 0 });
  const first = review(code);
  assert.equal((await review(code)).decision, "unavailable");
  release(json(allowed));
  assert.equal((await first).decision, "eligible");
});
