import { createConnection } from "node:net";
import { randomInt } from "node:crypto";
import { assert, integer } from "../core.mjs";

// Ordinary lighting only. No general register, diagnostic, discovery or broadcast API.
export function modbusEndpoint(raw) {
  const host = raw.host;
  assert(typeof host === "string" && /^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(host), "modbus-private-ip-required");
  const p = host.split(".").map(Number);
  assert(p.every(n => integer(n, 0, 255)) &&
    (p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168)), "modbus-private-ip-required");
  const port = raw.port ?? 502, unitId = raw.unitId;
  const timeoutMs = raw.timeoutMs ?? 1500;
  assert(integer(port, 1, 65535) && (integer(unitId, 1, 247) || unitId === 255) &&
    integer(timeoutMs, 500, 3000), "modbus-port-unit-timeout");
  // Traditional Modbus TCP is not authenticated or encrypted.
  assert(raw.isolatedNetwork === true, "modbus-isolation-acknowledgement-required");
  return { host, port, unitId, timeoutMs };
}
export function bitTarget(kind, address) {
  assert(["coil", "input"].includes(kind) && integer(address, 0, 65535), "modbus-bit-address");
  return { kind, address };
}
export function modbusOutput(raw) {
  assert(raw && integer(raw.coil, 0, 65535) && integer(raw.feedbackInput, 0, 65535), "modbus-output-feedback-required");
  return { ...bitTarget("coil", raw.coil), feedbackInput: raw.feedbackInput };
}

// MBAP header: transaction id, protocol id (0), length (unit id + PDU), unit id.
export function requestFrame(transaction, unitId, fn, address, value = 1) {
  assert(integer(transaction, 0, 65535) && (integer(unitId, 1, 247) || unitId === 255) &&
    [1, 2, 5].includes(fn) && integer(address, 0, 65535), "modbus-invalid-request");
  assert(fn === 5 ? value === 0 || value === 0xff00 : value === 1, "modbus-invalid-value");
  const frame = Buffer.alloc(12);
  frame.writeUInt16BE(transaction, 0);
  frame.writeUInt16BE(6, 4);
  frame[6] = unitId; frame[7] = fn;
  frame.writeUInt16BE(address, 8);
  frame.writeUInt16BE(value, 10);
  return frame;
}
export function responseFrame(frame, request) {
  assert(Buffer.isBuffer(frame) && frame.length >= 9 && frame.length <= 260, "modbus-invalid-frame");
  assert(frame.readUInt16BE(0) === request.readUInt16BE(0) && frame.readUInt16BE(2) === 0 &&
    frame.readUInt16BE(4) === frame.length - 6 && frame[6] === request[6], "modbus-response-mismatch");
  const fn = request[7];
  if (frame[7] === (fn | 0x80)) throw new Error("modbus-device-exception");
  assert(frame[7] === fn, "modbus-function-mismatch");
  if (fn === 5) {
    assert(frame.equals(request), "modbus-write-echo-mismatch");
    return true; // Echo only, not proof that the output changed.
  }
  assert((fn === 1 || fn === 2) && frame.length === 10 && frame[8] === 1 &&
    (frame[9] & 0xfe) === 0, "modbus-invalid-bit-response");
  return Boolean(frame[9] & 1);
}

// One connection, one bounded transaction, no automatic retries or pipelining.
// Freshness is checked immediately before sending bytes, including after connect.
export function tcpExchange(endpoint, connect = createConnection) {
  return (request, fresh = () => true) => new Promise((resolve, reject) => {
    let socket, timer, done = false, buffer = Buffer.alloc(0);
    const finish = (err, response) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket?.destroy();
      if (err) reject(err); else resolve(response);
    };
    const fail = code => finish(new Error(code));
    try {
      if (!fresh()) return fail("stale-snapshot");
      socket = connect({ host: endpoint.host, port: endpoint.port, family: 4 });
      timer = setTimeout(() => fail("modbus-timeout"), endpoint.timeoutMs);
      socket.once("error", () => fail("modbus-socket-error"));
      socket.once("end", () => fail("modbus-incomplete-response"));
      socket.once("close", () => fail("modbus-incomplete-response"));
      socket.once("connect", () => {
        if (!fresh()) return fail("stale-snapshot");
        socket.write(request);
      });
      socket.on("data", chunk => {
        if (done) return;
        if (buffer.length + chunk.length > 260) return fail("modbus-response-too-large");
        buffer = Buffer.concat([buffer, chunk]);
        if (buffer.length < 7) return;
        const length = buffer.readUInt16BE(4);
        if (length < 3 || length > 254 || buffer.readUInt16BE(0) !== request.readUInt16BE(0) ||
          buffer.readUInt16BE(2) !== 0 || buffer[6] !== request[6]) return fail("modbus-invalid-header");
        const total = length + 6;
        if (buffer.length > total) return fail("modbus-extra-data");
        if (buffer.length === total) finish(null, buffer);
      });
    } catch { fail("modbus-socket-error"); }
  });
}
export function modbusAdapter(raw, { connect, transaction = () => randomInt(65536) } = {}) {
  const endpoint = modbusEndpoint(raw);
  const exchange = tcpExchange(endpoint, connect);
  const call = async (fn, address, value = 1, fresh = () => true) => {
    const frame = requestFrame(transaction(), endpoint.unitId, fn, address, value);
    return responseFrame(await exchange(frame, fresh), frame);
  };
  return {
    endpoint,
    async read(target) {
      bitTarget(target?.kind, target?.address);
      if (target.kind === "input") return call(2, target.address);
      assert(integer(target.feedbackInput, 0, 65535), "modbus-feedback-required");
      const coil = await call(1, target.address);
      const feedback = await call(2, target.feedbackInput);
      assert(coil === feedback, "modbus-coil-feedback-mismatch");
      return feedback;
    },
    async set(target, on, fresh = () => true) {
      assert(target?.kind === "coil" && integer(target.address, 0, 65535) &&
        integer(target.feedbackInput, 0, 65535) && typeof on === "boolean", "modbus-coil-write-only");
      assert(fresh(), "stale-snapshot");
      await call(5, target.address, on ? 0xff00 : 0, fresh);
      return "acknowledged"; // the write echo, not proof the contactor moved
      // Controller reads coil and independent feedback separately after the command.
    },
  };
}
