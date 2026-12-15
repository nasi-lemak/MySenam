import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { accessConfig, credentialOf, interpret, accessAuthorizer, dispatchAccess } from "../src/access.mjs";
import { readRequest } from "../src/access-cli.mjs";
const raw = { version: 1, mysenamUrl: "https://book.example", door: 7, mode: "observe" };
const env = { MYSENAM_ENTRY_KEY: "ms_e_" + "a".repeat(32) };
const token = "mse_" + "b".repeat(32), booking = "a".repeat(32);
const now = Date.parse("2026-12-14T01:00:00Z");
const allowed = { allow: true, reason: "membership", until: "2026-12-14T02:00:00Z", name: "Private Name", recorded: true };
const { recorded: _r, ...previewed } = allowed;
const json = body => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const authorizer = (mode, fetcher, monotonic = () => 0, extra = {}) => accessAuthorizer(accessConfig({ ...raw, mode, ...extra }, env), { fetcher, clock: () => now, monotonic });

test("entry key and fixed door only; strict QR parsing without fetching a URL", () => {
  const c = accessConfig(raw, env);
  assert.equal(c.door, 7);
  assert.equal(c.timeoutMs, 3000);
  assert.equal(accessConfig({ ...raw, timeoutMs: 1000 }, env).timeoutMs, 1000);
  for (const patch of [{ door: 0 }, { door: null }, { door: "7" }, { mode: "apply" }, { mysenamUrl: "http://book.example" }, { mysenamUrl: "https://book.example/path" },
    { mysenamUrl: "https://user:pw@book.example" }, { key: "secret" }, { timeoutMs: 100 }, { timeoutMs: 60000 }, { version: 2 }])
    assert.throws(() => accessConfig({ ...raw, ...patch }, env));
  // An occupancy (lighting) key, or any other key, is refused before anything is asked.
  for (const key of ["ms_o_" + "a".repeat(32), "ms_r_" + "a".repeat(32), "ms_e_short", undefined])
    assert.throws(() => accessConfig(raw, { MYSENAM_ENTRY_KEY: key }));
  assert.throws(() => accessConfig(raw, { MYSENAM_ACCESS_KEY: env.MYSENAM_ENTRY_KEY }));
  assert.equal(credentialOf(token, c.base), token);
  assert.equal(credentialOf(" " + token + "\n", c.base), token);
  assert.equal(credentialOf(booking, c.base), booking);
  assert.equal(credentialOf(c.base + "/checkin/" + booking, c.base), booking);
  for (const code of ["ABC123", "https://evil.example/checkin/" + booking, "https://book.example.evil.example/checkin/" + booking,
    "http://book.example/checkin/" + booking, "http://169.254.169.254/latest/meta-data", c.base + "/checkin/" + booking + "?x=1",
    c.base + "/checkin/" + booking + "/", c.base + "/checkin/../api/v1/entry/exit", token + "\n" + token, "x".repeat(513), null, 42])
    assert.equal(credentialOf(code, c.base), null);
});

test("a scanned address is never followed: only the configured origin's entry endpoint is ever called", async () => {
  const calls = [];
  const a = authorizer("admit", async (url, init) => { calls.push({ url, init }); return json(allowed); });
  for (const scan of ["https://evil.example/checkin/" + booking, "http://10.0.0.1/unlock", "file:///etc/passwd", "javascript:alert(1)"])
    assert.deepEqual(await a.check(scan), { allow: false, reason: "invalid_credential" });
  assert.equal(calls.length, 0);
  await a.check(raw.mysenamUrl + "/checkin/" + booking);
  assert.deepEqual(calls.map(c => c.url), [raw.mysenamUrl + "/api/v1/entry/check"]);
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.headers.Authorization, "Bearer " + env.MYSENAM_ENTRY_KEY);
  assert.deepEqual(JSON.parse(calls[0].init.body), { credential: booking, door: 7, record: true });
});

test("observe never grants; admit explicitly records and returns a short decision without name", async () => {
  const calls = [];
  const fetcher = answer => async (url, init) => { calls.push({ url, init }); return json(answer); };
  assert.deepEqual(await authorizer("observe", fetcher(previewed)).check(token), { allow: false, wouldAllow: true, reason: "observe", basis: "membership" });
  const grant = await authorizer("admit", fetcher(allowed)).check(token);
  assert.deepEqual(grant, { allow: true, reason: "membership", validUntil: "2026-12-14T01:00:02.000Z", recorded: true });
  assert.deepEqual(calls.map(c => JSON.parse(c.init.body)), [{ credential: token, door: 7, record: false }, { credential: token, door: 7, record: true }]);
  assert.ok(calls.every(c => c.url === raw.mysenamUrl + "/api/v1/entry/check" && c.init.redirect === "error"));
  assert.ok(!JSON.stringify(grant).includes("Private"));
  // A duplicate scan while already in is the server's already_in, recorded false: never a second entry on the record.
  assert.deepEqual(await authorizer("admit", fetcher({ ...allowed, reason: "already_in", recorded: false })).check(token),
    { allow: true, reason: "already_in", validUntil: "2026-12-14T01:00:02.000Z", recorded: false });
  // A grant never outlives the entitlement itself.
  assert.equal((await authorizer("admit", fetcher({ ...allowed, until: "2026-12-14T01:00:01.000Z" })).check(token)).validUntil, "2026-12-14T01:00:01.000Z");
  // Each scan asks again: nothing is cached.
  const before = calls.length;
  const a = authorizer("observe", fetcher(previewed));
  await a.check(token); await a.check(token);
  assert.equal(calls.length - before, 2);
});

test("an answer must match what was asked; denial, malformed, expired and stale never grant", () => {
  assert.deepEqual(interpret({ allow: false, reason: "unpaid" }, now, true), { allow: false, reason: "unpaid" });
  assert.deepEqual(interpret({ ...allowed, until: "2026-12-14T00:00:00Z" }, now, true), { allow: false, reason: "expired" });
  for (const [answer, record] of [[{ ...allowed, recorded: undefined }, true], [allowed, false], [{ ...allowed, allow: "true" }, true],
    [{ ...allowed, reason: "unexpected" }, true], [{ ...allowed, reason: "refused" }, true], [{ allow: false, reason: "secret" }, true],
    [{ ...allowed, until: "2026-12-14T10:00:00+08:00" }, true], [{ ...allowed, until: 1 }, true], [[allowed], true], [null, false]])
    assert.equal(interpret(answer, now, record), null);
});

test("offline, revoked, malformed, oversized or late responses never allow; in admit mode a lost answer is outcome_unknown", async () => {
  const failures = [
    async () => { throw Error("private secret"); },
    async () => new Response(null, { status: 500 }),
    async () => new Response("x".repeat(5000), { headers: { "content-type": "application/json" } }),
    async () => new Response("bad json", { headers: { "content-type": "application/json" } }),
    async () => new Response(JSON.stringify(allowed), { headers: { "content-type": "text/html" } }),
    async () => json({ allow: true }),
  ];
  for (const fetcher of failures) {
    assert.deepEqual(await authorizer("observe", fetcher).check(token), { allow: false, reason: "unavailable" });
    // The request may have reached MySenam and recorded an admission: refuse, and staff reconcile.
    assert.deepEqual(await authorizer("admit", fetcher).check(token), { allow: false, reason: "outcome_unknown" });
  }
  // Refused by MySenam before anything is recorded (key revoked, wrong scope, over budget, bad request).
  for (const status of [400, 401, 403, 429])
    assert.deepEqual(await authorizer("admit", async () => new Response(null, { status })).check(token), { allow: false, reason: "unavailable" });
  let n = 0;
  assert.deepEqual(await authorizer("admit", async () => json(allowed), () => (n++ ? 4000 : 0)).check(token), { allow: false, reason: "outcome_unknown" });
  n = 0;
  assert.equal((await authorizer("admit", async () => json(allowed), () => (n++ ? 1200 : 0), { timeoutMs: 1000 }).check(token)).allow, false);
});

test("one concurrent check, no per-request door override, no offline exit gating", async () => {
  let release;
  const a = authorizer("admit", () => new Promise(resolve => { release = resolve; }));
  const first = a.check(token);
  assert.deepEqual(await a.check(token), { allow: false, reason: "busy" });
  for (const input of [{ action: "check", credential: token, door: 8 }, { action: "check", credential: token, mode: "admit" }, { action: "unlock", credential: token }, null])
    assert.equal((await dispatchAccess(a, input)).allow, false);
  release(json(allowed)); assert.equal((await first).allow, true);
  const exit = authorizer("admit", async (url, init) => {
    assert.equal(url, raw.mysenamUrl + "/api/v1/entry/exit");
    assert.deepEqual(JSON.parse(init.body), { credential: token, door: 7 });
    return json({ allow: true, reason: "checked_out" });
  });
  assert.deepEqual(await exit.reportExit(token), { reported: true, reason: "checked_out" });
  assert.deepEqual(await dispatchAccess(exit, { action: "report_exit", credential: token }), { reported: true, reason: "checked_out" });
  assert.deepEqual(await authorizer("observe", async () => { throw Error("must not call"); }).reportExit(token), { reported: false, reason: "observe" });
  assert.deepEqual(await authorizer("admit", async () => { throw Error("offline"); }).reportExit(token), { reported: false, reason: "unavailable" });
});

test("stdin accepts one bounded JSON message and refuses oversized or multiple messages", async () => {
  assert.deepEqual(await readRequest(Readable.from([JSON.stringify({ action: "check", credential: token })])), { action: "check", credential: token });
  await assert.rejects(readRequest(Readable.from(["x".repeat(2049)])));
  await assert.rejects(readRequest(Readable.from(["{}\n{}"])));
});
