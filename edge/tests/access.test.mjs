import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { accessConfig, credentialOf, accessAuthorizer, dispatchAccess } from "../src/access.mjs";
import { readRequest } from "../src/access-cli.mjs";
const raw = { version: 1, mysenamUrl: "https://book.example", door: 7, mode: "observe" };
const env = { MYSENAM_ENTRY_KEY: "ms_e_" + "a".repeat(32) };
const token = "mse_" + "b".repeat(32), booking = "a".repeat(32);
const now = Date.parse("2026-12-14T01:00:00Z");
const allowed = { allow: true, reason: "membership", until: "2026-12-14T02:00:00Z", name: "Private Name", recorded: true };
const json = body => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const authorizer = (mode, fetcher, monotonic = () => 0) => accessAuthorizer(accessConfig({...raw,mode},env),{fetcher,clock:()=>now,monotonic});
test("entry key and fixed door only; strict QR parsing without fetching a URL", () => {
  const c = accessConfig(raw,env);
  assert.equal(c.door,7);
  for (const patch of [{door:0},{mode:"apply"},{mysenamUrl:"http://book.example"},{mysenamUrl:"https://book.example/path"},{key:"secret"}])
    assert.throws(()=>accessConfig({...raw,...patch},env));
  assert.throws(()=>accessConfig(raw,{MYSENAM_ENTRY_KEY:"ms_o_"+"a".repeat(32)}));
  assert.equal(credentialOf(token,c.base),token);
  assert.equal(credentialOf(c.base+"/checkin/"+booking,c.base),booking);
  for (const code of ["ABC123","https://evil.example/checkin/"+booking,c.base+"/checkin/"+booking+"?x=1","x".repeat(513)])
    assert.equal(credentialOf(code,c.base),null);
});
test("observe never grants; admit explicitly records and returns a short decision without name", async () => {
  const calls=[];
  const fetcher=async(url,init)=>{calls.push({url,init});return json(allowed)};
  assert.deepEqual(await authorizer("observe",fetcher).check(token),{allow:false,wouldAllow:true,reason:"observe"});
  const grant=await authorizer("admit",fetcher).check(token);
  assert.deepEqual(grant,{allow:true,reason:"membership",validUntil:"2026-12-14T01:00:02.000Z",recorded:true});
  assert.deepEqual(calls.map(c=>JSON.parse(c.init.body)),[{credential:token,door:7,record:false},{credential:token,door:7,record:true}]);
  assert.ok(calls.every(c=>c.url===raw.mysenamUrl+"/api/v1/entry/check" && c.init.redirect==="error"));
  assert.ok(!JSON.stringify(grant).includes("Private"));
});
test("denial, malformed, expired, stale, HTTP errors and offline never grant", async () => {
  for (const answer of [{allow:false,reason:"full"},{...allowed,allow:"true"},{...allowed,reason:"unexpected"},{...allowed,until:"2026-12-14T00:00:00Z"},{...allowed,recorded:undefined}])
    assert.equal((await authorizer("admit",async()=>json(answer)).check(token)).allow,false);
  for (const fetcher of [async()=>{throw Error("secret")},async()=>new Response(null,{status:401}),async()=>new Response("x".repeat(5000),{headers:{"content-type":"application/json"}})])
    assert.deepEqual(await authorizer("admit",fetcher).check(token),{allow:false,reason:"unavailable"});
  let n=0;
  assert.equal((await authorizer("admit",async()=>json(allowed),()=>n++?4000:0).check(token)).allow,false);
});
test("one concurrent check, no per-request door override, no offline exit gating", async () => {
  let release;
  const a=authorizer("admit",()=>new Promise(resolve=>{release=resolve}));
  const first=a.check(token);
  assert.deepEqual(await a.check(token),{allow:false,reason:"busy"});
  assert.equal((await dispatchAccess(a,{action:"check",credential:token,door:8})).allow,false);
  release(json(allowed)); assert.equal((await first).allow,true);
  const exit=authorizer("admit",async(url,init)=>{
    assert.equal(url,raw.mysenamUrl+"/api/v1/entry/exit");
    assert.deepEqual(JSON.parse(init.body),{credential:token,door:7});
    return json({allow:true,reason:"checked_out"});
  });
  assert.deepEqual(await exit.reportExit(token),{reported:true,reason:"checked_out"});
  assert.deepEqual(await authorizer("observe",async()=>{throw Error("must not call")}).reportExit(token),{reported:false,reason:"observe"});
  assert.deepEqual(await authorizer("admit",async()=>{throw Error("offline")}).reportExit(token),{reported:false,reason:"unavailable"});
});
test("stdin accepts one bounded JSON message and refuses oversized or multiple messages", async()=>{
  assert.deepEqual(await readRequest(Readable.from([JSON.stringify({action:"check",credential:token})])),{action:"check",credential:token});
  await assert.rejects(readRequest(Readable.from(["x".repeat(2049)])));
  await assert.rejects(readRequest(Readable.from(['{}\\n{}'])));
});
