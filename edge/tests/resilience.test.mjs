import test from "node:test";
import assert from "node:assert/strict";
import {controller,readAll} from "../src/core.mjs";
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
 const rows=await readAll(async p=>{n++;return n===1?{items:[1],next:"opaque"}:{items:[2],next:null};},"/items","items",{});
 assert.deepEqual(rows,[1,2]);
 await assert.rejects(()=>readAll(async()=>({items:[],next:"repeat"}),"/items","items",{}));
});
