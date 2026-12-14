import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {allowedPath,sha256,verifyBundle,nextState,rollbackState,validateState} from "../update/verify.mjs";
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const pem=publicKey.export({type:"spki",format:"pem"});
const policy={channel:"pilot",minimumSequence:10};
const now=Date.parse("2026-12-14T12:00:00.000Z");
const initial={format:1,channel:"pilot",highWater:9,active:null,previous:null};
function signed(sequence=10,override={}){
 const payload={"src/main.mjs":"// edge","package.json":JSON.stringify({name:"@mysenam/edge",type:"module",version:"1.0.0"})};
 const files=Object.fromEntries(Object.entries(payload).map(([k,v])=>[k,Buffer.from(v).toString("base64")]));
 const manifest=JSON.stringify({product:"mysenam-edge",format:1,channel:"pilot",sequence,version:"1.0.0",issuedAt:"2026-12-13T12:00:00.000Z",expiresAt:"2026-12-15T12:00:00.000Z",files:Object.entries(payload).map(([path,v])=>({path,size:Buffer.byteLength(v),sha256:sha256(v)})),...override});
 return {manifest,signature:sign(null,Buffer.from(manifest),privateKey).toString("base64"),files};
}
test("authentic bundle verifies; altered manifest, signature, wrong key and payload fail",()=>{
 const b=signed();assert.equal(verifyBundle(b,pem,policy,now).manifest.sequence,10);
 assert.throws(()=>verifyBundle({...b,manifest:b.manifest+" "},pem,policy,now));
 assert.throws(()=>verifyBundle({...b,signature:Buffer.alloc(64).toString("base64")},pem,policy,now));
 const other=generateKeyPairSync("ed25519").publicKey.export({type:"spki",format:"pem"});
 assert.throws(()=>verifyBundle(b,other,policy,now));
 assert.throws(()=>verifyBundle({...b,files:{...b.files,"src/main.mjs":Buffer.from("// bad!").toString("base64")}},pem,policy,now));
});
test("expiry, future issuance and wrong channel fail",()=>{
 assert.throws(()=>verifyBundle(signed(),pem,policy,now+86400000));
 assert.throws(()=>verifyBundle(signed(),pem,policy,now-2*86400000));
 assert.throws(()=>verifyBundle(signed(10,{channel:"stable"}),pem,policy,now));
});
test("unsafe paths, duplicate files, extra files and missing entrypoint fail",()=>{
 for(const path of ["../x","src/../../etc/passwd","/etc/passwd","src/a\\b.mjs","deploy/root.service","src/.hidden.mjs"])assert.equal(allowedPath(path),false);
 assert.equal(allowedPath("src/adapters/bacnet.mjs"),true);
 const b=signed(),m=JSON.parse(b.manifest);
 for(const files of [[...m.files,m.files[0]],[{...m.files[0],path:"../main.mjs"},m.files[1]],[m.files[1],{...m.files[0],path:"src/other.mjs"}]])assert.throws(()=>verifyBundle(signed(10,{files}),pem,policy,now));
 assert.throws(()=>verifyBundle({...b,files:{...b.files,"src/extra.mjs":""}},pem,policy,now));
});
test("activation and explicit rollback never reset sequence high-water",()=>{
 const a=nextState(initial,verifyBundle(signed(),pem,policy,now),policy);
 const b=nextState(a,verifyBundle(signed(11),pem,policy,now),policy);
 assert.equal(b.previous.sequence,10);
 const rolled=rollbackState(b,policy);
 assert.equal(rolled.active.sequence,10);assert.equal(rolled.highWater,11);assert.equal(rolled.previous,null);
 assert.throws(()=>nextState(rolled,verifyBundle(signed(11),pem,policy,now),policy));
 assert.throws(()=>nextState(rolled,verifyBundle(signed(9),pem,policy,now),policy));
 assert.equal(nextState(rolled,verifyBundle(signed(12),pem,policy,now),policy).active.sequence,12);
 assert.throws(()=>rollbackState(rolled,policy));
});
test("invalid persistent pointers are rejected",()=>{
 assert.throws(()=>validateState({...initial,highWater:8},policy));
 assert.throws(()=>validateState({...initial,active:{sequence:10,digest:"a".repeat(64)}},policy));
 assert.throws(()=>validateState({...initial,active:{sequence:9,digest:"../../bad"}},policy));
});
