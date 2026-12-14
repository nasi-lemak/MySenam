import { test } from "node:test";
import assert from "node:assert/strict";
import { bacnetEndpoint, bacnetOutput, bacnetAdapter, requestFrame, decodeResponse } from "../src/adapters/bacnet.mjs";
import { prepare } from "../src/config.mjs";
const device = { host: "192.168.50.40", deviceInstance: 100, isolatedNetwork: true, bmsDemandOnly: true };
const output = bacnetOutput({ demandInstance: 1, feedbackInstance: 2 }, 3);
function reply(req, apdu, data) {
  const result = Buffer.concat([Buffer.from([0x81, 0x0a, 0, 0, 1, 0, apdu, req[8], req[9]]), data]);
  result.writeUInt16BE(result.length, 2); return result;
}
const ack = (req, value) => reply(req, 0x30, Buffer.concat([req.subarray(10,17), Buffer.from([0x3e]), Buffer.from(value), Buffer.from([0x3f])]));
const absent = req => reply(req, 0x50, Buffer.from([0x91,2,0x91,32]));
test("unicast endpoint and narrow wire operations", () => {
  assert.equal(bacnetEndpoint(device).port, 47808);
  for (const bad of [{ host: "8.8.8.8" }, { host: "localhost" }, { deviceInstance: 4194303 }, { isolatedNetwork: false }, { bmsDemandOnly: false }])
    assert.throws(() => bacnetEndpoint({ ...device, ...bad }));
  assert.throws(() => requestFrame(1, 4, 1, 85, true)); // Never binary output.
  assert.throws(() => requestFrame(1, 3, 1, 85, true));
  assert.throws(() => requestFrame(1, 5, 1, 111, true));
  assert.throws(() => bacnetOutput({ demandInstance: 1, feedbackInstance: 2 }, 2));
  assert.equal(requestFrame(1, 5, 1, 85).toString("hex"), "810a001101040003010c0c014000011955");
  assert.equal(requestFrame(1, 5, 1, 85, true).toString("hex"), "810a001501040003010f0c0140000119553e91013f");
});
test("strict reply, health flags, identity, and exact absent-priority error", () => {
  const req = requestFrame(1, 5, 1, 85);
  assert.equal(decodeResponse(ack(req,[0x91,1]),req),true);
  const bad = ack(req,[0x91,1]); bad[7]=2;
  assert.throws(() => decodeResponse(bad,req));
  assert.throws(() => decodeResponse(ack(req,[0x91,2]),req));
  const status = requestFrame(1,3,2,111);
  assert.equal(decodeResponse(ack(status,[0x82,4,0]),status),true);
  assert.throws(() => decodeResponse(ack(status,[0x82,4,0x10]),status));
  const identity = requestFrame(1,8,100,75);
  assert.equal(decodeResponse(ack(identity,[0xc4,...identity.subarray(11,15)]),identity),true);
  const priority = requestFrame(1,5,1,87);
  assert.equal(decodeResponse(absent(priority),priority),"absent");
  assert.throws(() => decodeResponse(reply(priority,0x50,Buffer.from([0x91,2,0x91,31])),priority));
  assert.throws(() => decodeResponse(ack(priority,[0x00]),priority));
});
test("demand-only write, override, health, command priority, freshness and actual feedback", async () => {
  let demand=false, feedback=false, manual=false, commandable=false, unhealthy=false, writes=0;
  const driver = bacnetAdapter(device,{ invoke: () => 1, exchange: async (req, fresh) => {
    if (fresh) assert.ok(fresh());
    const type = req.readUInt32BE(11) >>> 22, instance = req.readUInt32BE(11) & 0x3fffff, prop=req[16];
    if (req[9] === 15) { writes++; demand=!!req[19]; return reply(req,0x20,Buffer.alloc(0)); }
    if (prop === 75) return ack(req,[0xc4,...req.subarray(11,15)]);
    if ([87,104].includes(prop)) return commandable ? ack(req,[0x00]) : absent(req);
    if (prop === 111) return ack(req,[0x82,4,unhealthy ? 0x40 : 0]);
    return ack(req,[0x91,Number(type === 5 ? demand : instance === 3 ? manual : feedback)]);
  }});
  assert.equal(await driver.read(output),false);
  await driver.set(output,true);
  assert.equal(writes,1);
  await assert.rejects(driver.read(output),/feedback-mismatch/);
  feedback=true; assert.equal(await driver.read(output),true);
  manual=true; await assert.rejects(driver.set(output,false),/override/);
  manual=false; commandable=true; await assert.rejects(driver.set(output,false));
  commandable=false; unhealthy=true; await assert.rejects(driver.set(output,false));
  unhealthy=false; await assert.rejects(driver.set(output,false,()=>false));
  await assert.rejects(driver.set(output.override,false));
  assert.equal(writes,1);
});
test("mixed configuration refuses physical and feedback aliases", async () => {
  const raw={version:2,venueId:1,mysenamUrl:"https://book.example",adapters:[{...device,id:"bms",kind:"bacnet-ip"}],
    outputs:[{id:"court1",adapter:"bms",courtIds:[1],output:{demandInstance:1,feedbackInstance:2},override:3}]};
  const env={MYSENAM_IOT_KEY:"ms_o_"+"a".repeat(32)};
  const {config,adapter}=prepare(raw,env);
  assert.equal(config.outputs[0].autoOff,false);
  await assert.rejects(adapter.set("court1:override",true));
  assert.throws(()=>prepare({...raw,outputs:[...raw.outputs,{...raw.outputs[0],id:"court2"}]},env));
  assert.throws(()=>prepare({...raw,outputs:[...raw.outputs,{...raw.outputs[0],id:"court2",output:{demandInstance:4,feedbackInstance:3},override:5}]},env));
});
