import { createSocket } from "node:dgram";
import { randomInt } from "node:crypto";
import { assert, integer } from "../core.mjs";

// Direct unicast BACnet/IP, no discovery, routers, segmentation or general writes.
// Only a BMS-owned non-commandable binary demand value may be written.
const DEVICE = 8, BI = 3, BV = 5, PRESENT = 85, STATUS = 111, OBJECT_ID = 75, PRIORITY = 87, DEFAULT = 104;
const READ = 12, WRITE = 15;
export function bacnetEndpoint(raw) {
  const host = raw.host;
  assert(typeof host === "string" && /^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(host), "bacnet-private-ip");
  const p = host.split(".").map(Number);
  assert(p.every(n => integer(n, 0, 255)) && (p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168)), "bacnet-private-ip");
  const port = raw.port ?? 47808, timeoutMs = raw.timeoutMs ?? 1000;
  assert(integer(port, 1, 65535) && integer(timeoutMs, 300, 2000) && integer(raw.deviceInstance, 0, 4194302), "bacnet-endpoint");
  assert(raw.isolatedNetwork === true && raw.bmsDemandOnly === true, "bacnet-bms-approval-required");
  return { host, port, timeoutMs, deviceInstance: raw.deviceInstance };
}
export function bacnetInput(instance) {
  assert(integer(instance, 0, 4194302), "bacnet-input-instance");
  return { kind: "input", instance };
}
export function bacnetOutput(raw, override) {
  assert(raw && integer(raw.demandInstance, 0, 4194302), "bacnet-demand-instance");
  const feedback = bacnetInput(raw.feedbackInstance), manual = bacnetInput(override);
  assert(feedback.instance !== manual.instance, "bacnet-feedback-override-collision");
  return { kind: "output", demand: raw.demandInstance, feedback, override: manual };
}
const objectBytes = (type, instance) => {
  assert([DEVICE, BI, BV].includes(type) && integer(instance, 0, 4194302), "bacnet-object");
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(type * 4194304 + instance);
  return bytes;
};
const objectProperty = (type, instance, property) => Buffer.concat([Buffer.from([0x0c]), objectBytes(type, instance), Buffer.from([0x19, property])]);
function wrap(npdu, apdu) {
  const frame = Buffer.concat([Buffer.from([0x81, 0x0a, 0, 0, 1, npdu]), apdu]);
  frame.writeUInt16BE(frame.length, 2);
  return frame;
}
export function requestFrame(invoke, type, instance, property, value) {
  assert(integer(invoke, 0, 255), "bacnet-invoke");
  const writing = value !== undefined;
  assert(writing ? type === BV && property === PRESENT && typeof value === "boolean" :
    (type === DEVICE && property === OBJECT_ID) || ([BI, BV].includes(type) && [PRESENT, STATUS].includes(property)) ||
    (type === BV && [PRIORITY, DEFAULT].includes(property)), "bacnet-operation-refused");
  const body = objectProperty(type, instance, property);
  // No segmentation accepted; maximum APDU 480 bytes.
  return wrap(4, Buffer.concat([Buffer.from([0, 3, invoke, writing ? WRITE : READ]), body,
    ...(writing ? [Buffer.from([0x3e, 0x91, Number(value), 0x3f])] : [])]));
}
export function decodeResponse(frame, request) {
  assert(Buffer.isBuffer(frame) && frame.length >= 9 && frame.length <= 486 &&
    frame[0] === 0x81 && frame[1] === 0x0a && frame.readUInt16BE(2) === frame.length &&
    frame[4] === 1 && frame[5] === 0, "bacnet-invalid-envelope");
  const invoke = request[8], service = request[9], prop = request[16];
  assert(frame[7] === invoke && frame[8] === service, "bacnet-response-mismatch");
  const data = frame.subarray(9);
  // Only the exact property/unknown-property error can demonstrate the absence of
  // priority-array/relinquish-default. Other errors must never authorize a write.
  if (frame[6] === 0x50) {
    if (service === READ && [PRIORITY, DEFAULT].includes(prop) && data.equals(Buffer.from([0x91, 2, 0x91, 32]))) return "absent";
    throw Error("bacnet-device-error");
  }
  if (service === WRITE) {
    assert(frame[6] === 0x20 && data.length === 0, "bacnet-write-ack");
    return true;
  }
  assert(frame[6] === 0x30 && data.length >= 10 && data.subarray(0, 7).equals(request.subarray(10, 17)) &&
    data[7] === 0x3e && data.at(-1) === 0x3f, "bacnet-read-ack");
  const value = data.subarray(8, -1);
  if (prop === OBJECT_ID) {
    assert(value.length === 5 && value[0] === 0xc4 && value.subarray(1).equals(request.subarray(11, 15)), "bacnet-device-id-mismatch");
    return true;
  }
  if (prop === STATUS) {
    assert(value.equals(Buffer.from([0x82, 4, 0])), "bacnet-unhealthy-point");
    return true;
  }
  assert(prop === PRESENT && value.length === 2 && value[0] === 0x91 && [0, 1].includes(value[1]), "bacnet-value-or-commandable-point");
  return Boolean(value[1]);
}
export function udpExchange(endpoint, socketFactory = () => createSocket("udp4")) {
  return (request, fresh = () => true) => new Promise((resolve, reject) => {
    let socket, timer, done = false;
    const finish = (error, response) => {
      if (done) return;
      done = true; clearTimeout(timer);
      try { socket?.close(); } catch { /* not bound */ }
      if (error) reject(Error(error)); else resolve(response);
    };
    try {
      if (!fresh()) return finish("stale-snapshot");
      socket = socketFactory();
      timer = setTimeout(() => finish("bacnet-timeout"), endpoint.timeoutMs);
      socket.once("error", () => finish("bacnet-socket-error"));
      socket.on("message", (msg, peer) => {
        if (peer.address !== endpoint.host || peer.port !== endpoint.port) return;
        finish(null, msg);
      });
      socket.bind(0, () => {
        if (done) return;
        if (!fresh()) return finish("stale-snapshot");
        socket.send(request, endpoint.port, endpoint.host, err => { if (err) finish("bacnet-send-error"); });
      });
    } catch { finish("bacnet-socket-error"); }
  });
}
export function bacnetAdapter(raw, { exchange, invoke = () => randomInt(256) } = {}) {
  const endpoint = bacnetEndpoint(raw);
  const transport = exchange ?? udpExchange(endpoint);
  const call = async (type, instance, property, value, fresh) => {
    const request = requestFrame(invoke(), type, instance, property, value);
    return decodeResponse(await transport(request, fresh), request);
  };
  const identity = () => call(DEVICE, endpoint.deviceInstance, OBJECT_ID);
  const healthy = (type, instance) => call(type, instance, STATUS);
  const readBit = async (type, instance) => {
    await healthy(type, instance);
    return call(type, instance, PRESENT);
  };
  const nonCommandable = async instance => {
    assert(await call(BV, instance, PRIORITY) === "absent" &&
      await call(BV, instance, DEFAULT) === "absent", "bacnet-priority-unsupported");
  };
  return {
    endpoint,
    async read(target) {
      assert(target?.kind === "input" || target?.kind === "output", "bacnet-point");
      await identity();
      if (target.kind === "input") return readBit(BI, target.instance);
      await nonCommandable(target.demand);
      const demand = await readBit(BV, target.demand);
      const feedback = await readBit(BI, target.feedback.instance);
      assert(demand === feedback, "bacnet-demand-feedback-mismatch");
      return feedback;
    },
    async set(target, on, fresh = () => true) {
      assert(target?.kind === "output" && typeof on === "boolean", "bacnet-demand-only");
      assert(fresh(), "stale-snapshot");
      await identity();
      await nonCommandable(target.demand);
      await healthy(BV, target.demand);
      assert(!(await readBit(BI, target.override.instance)), "bacnet-manual-override");
      assert(fresh(), "stale-snapshot");
      await call(BV, target.demand, PRESENT, on, fresh);
      return "acknowledged"; // SimpleACK, not proof of switching
      // Readback of demand and independent feedback is performed by the scheduler.
    },
  };
}
