import { test } from "node:test";
import assert from "node:assert/strict";
import { restOrigin, restPath, restRead, restOutput, restAdapter } from "../src/adapters/rest.mjs";
import { prepare } from "../src/config.mjs";
const device = { url: "https://192.168.50.20", auth: "bearer", isolatedNetwork: true,
  identityPath: "/identity", identityField: "device.id", deviceId: "relay-123" };
const state = { path: "/relay/1/status", field: "state.actual", on: true, off: false };
const override = { path: "/relay/1/override", field: "manual", on: 1, off: 0 };
const command = { path: "/relay/1/set", method: "PUT", field: "enabled", on: "ON", off: "OFF" };
const output = restOutput({ state, command }, override);
const json = value => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });

test("fixed private origins, paths, fields, auth and values only", () => {
  assert.equal(restOrigin(device.url), device.url);
  for (const bad of ["https://8.8.8.8", "http://localhost", "http://192.168.1.1@8.8.8.8", "http://0xc0a80101", "https://192.168.1.1/x", "https://192.168.1.1?x=1"])
    assert.throws(() => restOrigin(bad));
  for (const bad of ["//other", "/../status", "/a/./b", "/%2e%2e", "/status?token=x", "/a\\b", "/"])
    assert.throws(() => restPath(bad));
  assert.throws(() => restRead({ ...state, field: "a.__proto__" }));
  assert.throws(() => restRead({ ...state, on: 1, off: false }));
  assert.throws(() => restOutput({ state, command: { ...command, method: "GET" } }, override));
  assert.throws(() => restAdapter({ ...device, url: "http://192.168.50.20" }, "secret"));
  assert.throws(() => restAdapter({ ...device, isolatedNetwork: false }, "secret"));
});
test("identity, independent reported state, override and explicit commands; no redirects", async () => {
  let actual = false, manual = 0, id = "relay-123", fresh = true;
  const calls = [];
  const driver = restAdapter(device, "secret", async (url, init) => {
    calls.push({ url, init });
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.Authorization, "Bearer secret");
    if (url.endsWith("/identity")) return json({ device: { id } });
    if (url.endsWith("/status")) return json({ state: { actual } });
    if (url.endsWith("/override")) return json({ manual });
    assert.equal(init.method, "PUT");
    assert.deepEqual(JSON.parse(init.body), { enabled: "ON" });
    actual = true; return new Response(null, { status: 204 });
  });
  assert.equal(await driver.read(output), false);
  await driver.set(output, true);
  assert.equal(await driver.read(output), true);
  assert.equal(calls.filter(c => c.init.method === "PUT").length, 1);
  manual = 1;
  await assert.rejects(driver.set(output, true), /manual-override/);
  assert.equal(await driver.read(output.override), true);
  await assert.rejects(driver.set(output.override, false), /output-only/);
  manual = 0; id = "wrong";
  await assert.rejects(driver.set(output, true), /identity/);
  id = "relay-123";
  await assert.rejects(driver.set(output, true, () => { const was = fresh; fresh = false; return was; }), /stale/);
  assert.equal(calls.filter(c => c.init.method === "PUT").length, 1);
});
test("untrusted, oversized, wrong-type and malformed states fail closed", async () => {
  for (const bad of [
    () => json({ state: { actual: "true" } }),
    () => new Response("not JSON", { headers: { "content-type": "application/json" } }),
    () => new Response("x".repeat(17000), { headers: { "content-type": "application/json" } }),
    () => new Response("true", { headers: { "content-type": "text/plain" } }),
    () => new Response(null, { status: 302, headers: { location: "https://example.com" } }),
  ]) {
    const driver = restAdapter(device, "secret", async url => url.endsWith("/identity") ? json({ device: { id: "relay-123" } }) : bad());
    await assert.rejects(driver.read(output));
  }
});
test("config routes only approved outputs and rejects collisions", async () => {
  const raw = { version: 2, venueId: 1, mysenamUrl: "https://book.example", adapters: [
    { ...device, id: "relay", kind: "http-rest", tokenEnv: "MYSENAM_EDGE_REST" },
  ], outputs: [{ id: "court1", adapter: "relay", courtIds: [1], output: { state, command }, override }] };
  const env = { MYSENAM_IOT_KEY: "ms_o_" + "a".repeat(32), MYSENAM_EDGE_REST: "secret" };
  const { adapter, config } = prepare(raw, env);
  assert.equal(config.outputs[0].autoOff, false);
  await assert.rejects(adapter.set("court1:override", true));
  assert.throws(() => prepare({ ...raw, outputs: [{ ...raw.outputs[0], override: state }] }, env));
  assert.throws(() => prepare({ ...raw, outputs: [{ ...raw.outputs[0], output: { state, command: { ...command, path: state.path } } }] }, env));
  assert.throws(() => prepare({ ...raw, outputs: [...raw.outputs, { ...raw.outputs[0], id: "court2" }] }, env));
  const second = { ...raw.outputs[0], id: "court2", output: { state: { ...state, path: "/relay/2/status" }, command: { ...command, path: "/relay/2/set" } } };
  assert.doesNotThrow(() => prepare({ ...raw, outputs: [...raw.outputs, second] }, env));
  assert.throws(() => prepare({ ...raw, outputs: [...raw.outputs, { ...second, override: { ...override, on: 0, off: 1 } }] }, env));
});
