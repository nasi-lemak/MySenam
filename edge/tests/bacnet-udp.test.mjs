import { test } from "node:test";
import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { udpExchange, requestFrame, decodeResponse } from "../src/adapters/bacnet.mjs";

test("loopback UDP: exact peer, response decoding, stale refusal and timeout", async () => {
  const server = createSocket("udp4"), other = createSocket("udp4");
  const bind = socket => new Promise(resolve => socket.bind(0, "127.0.0.1", resolve));
  await bind(server); await bind(other);
  try {
    const exchange = udpExchange({ host: "127.0.0.1", port: server.address().port, timeoutMs: 300 });
    const request = requestFrame(5, 3, 2, 85);
    let received = 0;
    server.on("message", (packet, peer) => {
      received++;
      if (received > 1) return; // Simulate a lost response.
      assert.deepEqual(packet, request);
      const response = Buffer.from("810a0014010030050c0c00c0000219553e91013f", "hex");
      // A spoofed source on the same IP but a different UDP port is ignored.
      other.send(Buffer.from([0]), peer.port, peer.address);
      setTimeout(() => server.send(response, peer.port, peer.address), 15);
    });
    assert.equal(decodeResponse(await exchange(request), request), true);
    await assert.rejects(exchange(request, () => false), /stale/);
    assert.equal(received, 1);
    await assert.rejects(exchange(request), /timeout/);
    assert.equal(received, 2);
  } finally { server.close(); other.close(); }
});
