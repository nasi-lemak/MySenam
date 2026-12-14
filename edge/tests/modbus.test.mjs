import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, createConnection } from "node:net";
import { modbusEndpoint, modbusAdapter, modbusOutput, bitTarget, requestFrame, responseFrame } from "../src/adapters/modbus.mjs";
import { prepare } from "../src/config.mjs";

const endpoint = { host: "192.168.50.10", port: 502, unitId: 7, isolatedNetwork: true, timeoutMs: 500 };
const output = modbusOutput({ coil: 0, feedbackInput: 1 });
const input = bitTarget("input", 2);
function response(req, value) {
  const reply = Buffer.alloc(10);
  req.copy(reply, 0, 0, 8);
  reply.writeUInt16BE(4, 4);
  reply[8] = 1; reply[9] = Number(value);
  return reply;
}
test("only private IPv4, explicit isolation, unicast unit and bounded addresses", () => {
  assert.equal(modbusEndpoint(endpoint).unitId, 7);
  for (const raw of [{ host: "8.8.8.8" }, { host: "127.0.0.1" }, { host: "plc.local" }, { host: "192.168.1.001" }, { unitId: 0 }, { unitId: 248 }, { isolatedNetwork: false }, { timeoutMs: 20 }])
    assert.throws(() => modbusEndpoint({ ...endpoint, ...raw }));
  assert.throws(() => modbusOutput({ coil: 0 }));
  assert.throws(() => requestFrame(1, 7, 6, 1));
  assert.throws(() => requestFrame(1, 7, 5, 1, 123));
});
test("known MBAP wire vectors, strict length, transaction, unit, function, exceptions and write echo", () => {
  const req = requestFrame(0x1234, 7, 1, 0);
  assert.equal(req.toString("hex"), "123400000006070100000001");
  const on = requestFrame(0x1234, 7, 5, 0, 0xff00);
  assert.equal(on.toString("hex"), "12340000000607050000ff00");
  assert.equal(responseFrame(response(req, true), req), true);
  assert.equal(responseFrame(response(req, false), req), false);
  assert.equal(responseFrame(on, on), true);
  for (const index of [0,2,4,6,7,8,9]) {
    const bad = response(req, true); bad[index] ^= 0x80;
    assert.throws(() => responseFrame(bad, req));
  }
  const exception = Buffer.from("123400000003078102", "hex");
  assert.throws(() => responseFrame(exception, req), /exception/);
  const wrong = Buffer.from(on); wrong[8] = 1;
  assert.throws(() => responseFrame(wrong, on));
});
async function fakeDevice(t, handler) {
  const server = createServer(socket => {
    let buffer = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("data", chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length < 12) return;
      const reply = handler(buffer);
      if (!reply) return;
      // Split TCP response to exercise reassembly.
      socket.write(reply.subarray(0, 5));
      setTimeout(() => { if (!socket.destroyed) socket.write(reply.subarray(5)); }, 5);
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const connect = () => createConnection({ host: "127.0.0.1", port: server.address().port });
  return modbusAdapter(endpoint, { connect, transaction: () => 3 });
}
test("TCP simulator: independent feedback, read-only override, explicit idempotent write and no stale command", async t => {
  let coil = false, feedback = false, override = false, writes = 0, mismatch = false;
  const driver = await fakeDevice(t, req => {
    const address = req.readUInt16BE(8);
    if (req[7] === 1) return response(req, coil);
    if (req[7] === 2) return response(req, address === 2 ? override : feedback);
    writes++; coil = req.readUInt16BE(10) === 0xff00; if (!mismatch) feedback = coil;
    return req;
  });
  assert.equal(await driver.read(output), false);
  assert.equal(await driver.read(input), false);
  await driver.set(output, true);
  assert.equal(await driver.read(output), true);
  override = true; assert.equal(await driver.read(input), true);
  await assert.rejects(driver.set(input, false));
  await assert.rejects(driver.set(output, false, () => false));
  assert.equal(writes, 1);
  mismatch = true;
  await driver.set(output, false);
  await assert.rejects(driver.read(output), /feedback-mismatch/);
  assert.equal(writes, 2);
});
test("TCP simulator: timeouts and malformed headers fail closed", async t => {
  let replies = 0;
  const driver = await fakeDevice(t, req => {
    if (++replies === 1) return null;
    const reply = response(req, true); reply[6] = 99; return reply;
  });
  await assert.rejects(driver.read(input), /timeout/);
  await assert.rejects(driver.read(input), /header/);
});
test("configuration maps multiple units but rejects duplicate endpoints, coils and override/feedback aliases", async () => {
  const raw = { version: 2, venueId: 9, mysenamUrl: "https://book.example",
    adapters: [{ id: "industrial", kind: "modbus-tcp", ...endpoint }],
    outputs: [{ id: "court1", adapter: "industrial", courtIds: [1], output: { coil: 0, feedbackInput: 1 }, override: 2 }] };
  const env = { MYSENAM_IOT_KEY: "ms_o_" + "a".repeat(32) };
  const { config, adapter } = prepare(raw, env);
  assert.equal(config.outputs[0].autoOff, false);
  await assert.rejects(adapter.set("court1:override", true));
  assert.throws(() => prepare({ ...raw, outputs: [{ ...raw.outputs[0], override: 1 }] }, env));
  assert.throws(() => prepare({ ...raw, outputs: [...raw.outputs, { ...raw.outputs[0], id: "court2" }] }, env));
  assert.throws(() => prepare({ ...raw, adapters: [...raw.adapters, { ...raw.adapters[0], id: "duplicate" }] }, env));
  assert.doesNotThrow(() => prepare({ ...raw, adapters: [...raw.adapters, { ...raw.adapters[0], id: "unit2", unitId: 8 }] }, env));
});
