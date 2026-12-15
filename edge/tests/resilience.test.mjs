import test from "node:test";
import assert from "node:assert/strict";
import {controller,readAll,jsonClient,CLOUD_CLOCK_SKEW_MS} from "../src/core.mjs";
const epoch=Date.parse("2026-12-14T15:55:00Z"); // local 23:55
const iso=(m)=>new Date(epoch+m*60000).toISOString();
const booking=(id,lo=-20,hi=30)=>({courtId:id,status:"confirmed",test:false,noShow:false,holdUntil:null,startsAt:iso(lo),endsAt:iso(hi)});
function rig({initial=false,autoOff=true,dryRun=false}={}){
 let wall=epoch,mono=0;
 const data={offline:false,venueId:1,bookings:[],occupancy:[],badPage:false,overrideAfterRead:false,failed:new Set(),unconfirmed:new Set()};
 const outputs=[1,2,3].map(id=>({entity:"light"+id,override:"manual"+id,courtIds:[id],autoOff}));
 const states=new Map(outputs.map(o=>[o.entity,initial]));
 const overrides=new Map(outputs.map(o=>[o.override,false]));
 const writes=[],health=[],queries=[];
 let reads=0;
 const cloud=async path=>{
   queries.push(path);
   if(data.offline)throw Error("offline");
   if(path==="/api/v1/venue")return {venue:{id:data.venueId,timeZone:"Asia/Kuala_Lumpur",courts:[{id:1},{id:2},{id:3}]}};
   if(data.badPage)return {bookings:[],occupancy:[],next:"same"};
   return path.includes("/bookings")?{bookings:data.bookings,next:null}:{occupancy:data.occupancy,next:null};
 };
 const adapter={
   async read(id){
     reads++;
     if(data.failed.has(id))throw Error("device");
     if(data.overrideAfterRead&&id==="manual1"&&reads===3)return true;
     if(overrides.has(id))return overrides.get(id);
     return states.get(id);
   },
   async set(id,on,fresh){
     assert.ok(fresh());
     writes.push([id,on]);
     if(!data.unconfirmed.has(id))states.set(id,on);
   }
 };
 const opts={config:{venueId:1,pollSeconds:30,leadMinutes:0,tailMinutes:0,outputs},cloud,adapter,dryRun,clock:()=>wall,monotonic:()=>mono,log:()=>{},onHealth:r=>health.push(r)};
 let tick=controller(opts);
 return {data,states,overrides,writes,health,queries,opts,cycle:()=>tick(),advance(ms,wallMs=ms){mono+=ms;wall+=wallMs;},restart(){tick=controller(opts);},reads:()=>reads};
}
test("mixed circuits: failure does not stop healthy output, dry-run never writes",async()=>{
 const r=rig();r.data.bookings=[booking(1),booking(2),booking(3)];r.data.failed.add("light2");
 assert.equal(await r.cycle(),false);
 assert.deepEqual(r.writes,[["light1",true],["light3",true]]);
 assert.equal(r.health.at(-1).circuits.find(c=>c.id==="light2").state,"fault");
 const dry=rig({dryRun:true});dry.data.bookings=[booking(1)];assert.equal(await dry.cycle(),true);assert.deepEqual(dry.writes,[]);
});
test("outage, malformed pagination and wrong venue never cause output reads or writes",async()=>{
 const r=rig({initial:true});await r.cycle();const before=r.reads();
 r.data.offline=true;assert.equal(await r.cycle(),false);r.data.offline=false;
 r.data.badPage=true;assert.equal(await r.cycle(),false);r.data.badPage=false;
 r.data.venueId=2;assert.equal(await r.cycle(),false);r.data.venueId=1;
 assert.equal(r.reads(),before);assert.deepEqual(r.writes,[]);
 await r.cycle();assert.deepEqual(r.writes,[]);r.advance(30000);await r.cycle();assert.equal(r.writes.length,3);
});
test("restart or long observation gap requires two new empty observations",async()=>{
 const r=rig({initial:true});await r.cycle();r.advance(3600000);await r.cycle();assert.deepEqual(r.writes,[]);
 r.restart();r.advance(30000);await r.cycle();assert.deepEqual(r.writes,[]);
 r.advance(30000);await r.cycle();assert.equal(r.writes.length,3);
});
test("override changing before write prevents command; unconfirmed write is fault",async()=>{
 const r=rig();r.data.bookings=[booking(1),booking(2)];r.data.overrideAfterRead=true;r.data.unconfirmed.add("light2");
 assert.equal(await r.cycle(),false);assert.deepEqual(r.writes,[["light2",true]]);
 assert.equal(r.health.at(-1).circuits[0].state,"override");assert.equal(r.health.at(-1).circuits[1].state,"fault");
});
test("wall-clock discontinuity and stale monotonic snapshot prevent writes",async()=>{
 for(const [mono,wall] of [[21000,1000],[1000,10000],[1000,-1000]]){
   const r=rig();r.data.bookings=[booking(1)];
   const cloud=r.opts.cloud;
   const tick=controller({...r.opts,cloud:async path=>{const x=await cloud(path);if(path==="/api/v1/venue")r.advance(mono,wall);return x;}});
   assert.equal(await tick(),false);assert.deepEqual(r.writes,[]);assert.equal(r.reads(),0);
 }
});
test("adjacent venue business days and complete pagination",async()=>{
 const r=rig();await r.cycle();
 assert.ok(r.queries.some(p=>p.includes("from=2026-12-13")&&p.includes("to=2026-12-15")));
 let n=0;
 const rows=await readAll(async()=>{n++;return n===1?{items:[1],next:"opaque"}:{items:[2],next:null};},"/items","items",{});
 assert.deepEqual(rows,[1,2]);
 await assert.rejects(()=>readAll(async()=>({items:[],next:"repeat"}),"/items","items",{}));
});
test("a session cancelled, marked a no-show or moved while in progress keeps its lights until its end",async()=>{
 // Booking -20..30 minutes around the start; tail 0. Cancelled mid-session at +5 minutes.
 const r=rig();r.data.bookings=[booking(1)];
 await r.cycle();assert.deepEqual(r.writes,[["light1",true]]);
 r.advance(300000);r.data.bookings=[];
 for(let i=0;i<40;i++){await r.cycle();r.advance(30000);} // until +25 minutes: still before its end
 assert.deepEqual(r.writes,[["light1",true]]);
 while(r.opts.clock()<epoch+30*60000){await r.cycle();r.advance(30000);}
 assert.deepEqual(r.writes,[["light1",true]]);
 await r.cycle();assert.deepEqual(r.writes,[["light1",true],["light1",false]]);
});
test("a booking cancelled before it started never holds lights, and a restart forgets a hold",async()=>{
 const r=rig({initial:true});r.data.bookings=[];
 await r.cycle();r.advance(30000);await r.cycle();
 assert.equal(r.writes.length,3); // already on with nothing booked: off after two empty observations
 const s=rig();s.data.bookings=[booking(1)];await s.cycle();s.data.bookings=[];
 s.restart();s.advance(30000);await s.cycle();s.advance(30000);await s.cycle();
 assert.deepEqual(s.writes,[["light1",true],["light1",false]]);
});
test("a cloud reply from a host whose clock is off by more than two minutes is refused",async()=>{
 const at=Date.parse("2026-12-14T10:00:00Z");
 const reply=date=>async()=>new Response("{}",{headers:{"content-type":"application/json",...(date?{date}:{})}});
 const client=(date,now)=>jsonClient("https://booking.example","k",reply(date),{maxClockSkewMs:CLOUD_CLOCK_SKEW_MS,now:()=>now});
 assert.deepEqual(await client(new Date(at).toUTCString(),at+CLOUD_CLOCK_SKEW_MS)("/api/v1/venue"),{});
 await assert.rejects(client(new Date(at).toUTCString(),at+CLOUD_CLOCK_SKEW_MS+1000)("/api/v1/venue"),/clock-skew/);
 await assert.rejects(client(new Date(at).toUTCString(),at-CLOUD_CLOCK_SKEW_MS-1000)("/api/v1/venue"),/clock-skew/);
 await assert.rejects(client(undefined,at)("/api/v1/venue"),/clock-skew/);
 // Without the option (a local Home Assistant), no Date header is needed.
 assert.deepEqual(await jsonClient("http://127.0.0.1:8123","t",reply(undefined))("/api/states/x"),{});
});
test("the configuration must not be writable by others, nor in apply mode by the service account",async()=>{
 const {mkdtemp,writeFile,chmod,rm}=await import("node:fs/promises");
 const {join}=await import("node:path");const {tmpdir}=await import("node:os");
 const {checkConfigFile}=await import("../src/main.mjs");
 const dir=await mkdtemp(join(tmpdir(),"edge-config-"));const file=join(dir,"config.json");
 try{
   await writeFile(file,"{}",{mode:0o600});
   const owner=(await import("node:fs")).statSync(file).uid;
   await checkConfigFile(file,{apply:false,uid:owner});
   await assert.rejects(checkConfigFile(file,{apply:true,uid:owner}),/config-writable-by-service|apply-as-root-refused/);
   await assert.rejects(checkConfigFile(file,{apply:true,uid:0}),/apply-as-root-refused/);
   await checkConfigFile(file,{apply:true,uid:owner+1});
   await chmod(file,0o664);
   await assert.rejects(checkConfigFile(file,{apply:false,uid:owner+1}),/config-writable-by-others/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
