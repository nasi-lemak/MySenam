import { test } from "node:test";
import assert from "node:assert/strict";
import { hvacPolicy, hvacDwell, desiredLights, controller } from "../src/core.mjs";
const now=Date.parse("2026-12-14T01:00:00Z");
const policy=hvacPolicy({bmsApproved:true},"bacnet-ip");
const zone={entity:"zone",override:"zone:override",courtIds:[1,2],autoOff:true,hvac:policy};
const config={venueId:1,pollSeconds:30,leadMinutes:5,tailMinutes:10,outputs:[zone]};
const booking=(id,start,end,patch={})=>({courtId:id,status:"confirmed",test:false,noShow:false,holdUntil:null,startsAt:new Date(now+start*60000).toISOString(),endsAt:new Date(now+end*60000).toISOString(),...patch});
test("HVAC is opt-in BACnet only, timing bounds",()=>{
  assert.deepEqual(policy,{preCoolMinutes:30,postCoolMinutes:10,minOnMinutes:10,minOffMinutes:5});
  for(const raw of [{},{bmsApproved:true,minOffMinutes:0},{bmsApproved:true,preCoolMinutes:121},{bmsApproved:true,extra:true}]) assert.throws(()=>hvacPolicy(raw,"bacnet-ip"));
  assert.throws(()=>hvacPolicy({bmsApproved:true},"shelly"));
});
test("shared zones precool and postcool independently of lighting; holds and no-shows excluded",()=>{
  const lights={entity:"light",override:"light:override",courtIds:[1],autoOff:false};
  const data={bookings:[booking(2,20,40),booking(1,0,60,{noShow:true}),booking(1,0,60,{holdUntil:"hold"})],occupancy:[]};
  assert.deepEqual(desiredLights(data,{...config,outputs:[zone,lights]},now).map(o=>o.on),[true,false]);
  assert.equal(desiredLights(data,config,now+49*60000)[0].on,true);
  assert.equal(desiredLights(data,config,now+50*60000)[0].on,false);
  assert.equal(desiredLights({bookings:[],occupancy:[{courtId:1,status:"active",kind:"class",spans:[{occupiedFrom:new Date(now+1200000).toISOString(),occupiedUntil:new Date(now+3600000).toISOString()}]}]},config,now)[0].on,true);
});
test("dwell requires continuous observations and resets on gap, changed state and restart",()=>{
  const d=hvacDwell({maxGapMs:70000});
  for(let t=0;t<=300000;t+=30000)d.observe("zone",false,t);
  assert.equal(d.ready("zone",false,policy,300000),true);
  d.observe("zone",true,300001);
  assert.equal(d.ready("zone",true,policy,300001),false);
  d.observe("zone",true,900000);
  assert.equal(d.ready("zone",true,policy,900000),false);
  d.forget("zone"); assert.equal(d.ready("zone",true,policy,900001),false);
  d.observe("zone",false,900001);d.clear();assert.equal(d.ready("zone",false,policy,1200001),false);
});
test("controller requires HVAC apply, waits dwell, resets on outage and override",async()=>{
  let time=now, actual=false, manual=false, offline=false, bookings=[booking(1,0,120)];
  const writes=[];
  const cloud=async path=>{
    if(offline)throw Error("offline");
    if(path==="/api/v1/venue")return {venue:{id:1,timeZone:"Asia/Kuala_Lumpur",courts:[{id:1},{id:2}]}};
    return path.includes("bookings")?{bookings,next:null}:{occupancy:[],next:null};
  };
  const adapter={read:async id=>id==="zone:override"?manual:actual,set:async(_,on,fresh)=>{assert.ok(fresh());writes.push(on);actual=on;}};
  const opts={config,cloud,adapter,dryRun:false,clock:()=>time,monotonic:()=>time-now,log:()=>{}};
  const cycles=async(tick,n)=>{for(let i=0;i<n;i++){await tick();time+=30000;}};
  await cycles(controller(opts),12); assert.deepEqual(writes,[]);
  const tick=controller({...opts,hvacApply:true});
  await cycles(tick,5);offline=true;await tick();offline=false;
  await cycles(tick,5);manual=true;await tick();manual=false;
  await cycles(tick,10);assert.deepEqual(writes,[]);
  await cycles(tick,1);assert.deepEqual(writes,[true]);
  // Cancelled while in progress: demand is kept until the end the session had (plus post-cooling).
  bookings=[];await cycles(tick,20);assert.deepEqual(writes,[true]);
  while(time<now+130*60000)await cycles(tick,1);
  assert.deepEqual(writes,[true]);
  await cycles(tick,1);assert.deepEqual(writes,[true,false]);
});
test("demand boundary is rechecked immediately before writing",async()=>{
  let time=now, calls=0, writes=0;
  const light={entity:"light",override:"light:override",courtIds:[1],autoOff:false};
  const cloud=async path=>path==="/api/v1/venue"?{venue:{id:1,timeZone:"Asia/Kuala_Lumpur",courts:[{id:1}]}}:path.includes("bookings")?{bookings:[booking(1,-1,0.1)],next:null}:{occupancy:[],next:null};
  const tick=controller({config:{...config,leadMinutes:0,tailMinutes:0,outputs:[light]},cloud,dryRun:false,clock:()=>time,log:()=>{},adapter:{read:async()=>{if(++calls===3)time+=7000;return false;},set:async()=>{writes++;throw Error("must not send");}}});
  assert.equal(await tick(),false);assert.equal(calls,3);assert.equal(writes,0);
});
