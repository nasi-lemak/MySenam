import test from "node:test";
import assert from "node:assert/strict";
import {energyCostReport} from "../src/energy-cost.mjs";
const at=n=>new Date(Date.UTC(2026,11,14,0,n)).toISOString();
const m={id:"shared",scope:"shared",courtIds:[1,2]};
const config={version:1,venueId:1,currency:"MYR",from:at(0),to:at(60),nonOverlappingMetersConfirmed:true,bookingSnapshotComplete:true,meters:[m],tariffs:[{from:at(0),to:at(30),ratePerKWh:.4},{from:at(30),to:at(60),ratePerKWh:.6}],bookings:[{id:"a",courtId:1,from:at(0),to:at(30)},{id:"b",courtId:2,from:at(15),to:at(45)}]};
const row=(from,to,kWh,meter=m)=>({schema:1,venueId:1,meterId:meter.id,scope:meter.scope,courtIds:meter.courtIds,quality:"measured",interval:{from:at(from),to:at(to),kWh}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9);
test("shared zone, tariff changes and idle energy conserve measured totals",()=>{
 const r=energyCostReport(config,[row(0,60,12)]);
 near(r.total.kWh,12); near(r.total.cost,6);
 near(r.bookings[0].kWh,4.5); near(r.bookings[0].cost,1.8);
 near(r.bookings[1].kWh,4.5); near(r.bookings[1].cost,2.4);
 near(r.idle.kWh,3); near(r.idle.cost,1.8);
 near(r.attributed.kWh+r.idle.kWh+r.unallocated.kWh,r.total.kWh);
 assert.equal(r.bookings[0].confidence,"allocated_estimate");
});
test("missing coverage never supplies a full booking cost",()=>{
 const r=energyCostReport(config,[row(0,15,3)]);
 assert.equal(r.bookings[0].completeCost,null);
 assert.equal(r.bookings[0].confidence,"partial");
 assert.equal(r.meters[0].coverage,.25);
 assert.equal(r.bookings[1].completeCost,null);
});
test("missing tariff is not free electricity",()=>{
 const r=energyCostReport({...config,tariffs:config.tariffs.slice(0,1)},[row(0,60,12)]);
 near(r.total.unpricedKWh,6); assert.equal(r.total.completeCost,null);
 assert.equal(r.bookings[1].completeCost,null);
});
test("exact duplicate is idempotent but overlap and conflicting duplicate are refused",()=>{
 const a=row(0,30,6);
 near(energyCostReport(config,[a,a]).total.kWh,6);
 assert.throws(()=>energyCostReport(config,[a,row(0,30,5)]));
 assert.throws(()=>energyCostReport(config,[a,row(15,45,5)]));
});
test("unmapped venue overhead is not distributed to bookings",()=>{
 const meter={id:"overhead",scope:"venue",courtIds:[]};
 const r=energyCostReport({...config,meters:[meter]},[row(0,60,12,meter)]);
 near(r.unallocated.kWh,12); assert.equal(r.bookings[0].confidence,"unmetered");
 assert.equal(r.bookings[0].completeCost,null);
});
test("foreign venue, mapping drift, overlapping bookings and unapproved topology fail closed",()=>{
 const a=row(0,60,12);
 assert.throws(()=>energyCostReport(config,[{...a,venueId:2}]));
 assert.throws(()=>energyCostReport(config,[{...a,courtIds:[1,1]}]));
 assert.throws(()=>energyCostReport({...config,nonOverlappingMetersConfirmed:false},[a]));
 assert.throws(()=>energyCostReport({...config,bookings:[...config.bookings,{id:"c",courtId:1,from:at(15),to:at(45)}]},[a]));
});
test("clipped reporting window does not count outside energy or claim full booking",()=>{
 const r=energyCostReport({...config,from:at(15)},[row(0,60,12)]);
 near(r.total.kWh,9); assert.equal(r.bookings[0].completeCost,null);
});
test("zero energy is valid when coverage exists",()=>{
 const r=energyCostReport(config,[row(0,60,0)]);
 assert.equal(r.bookings[0].completeCost,0);
 assert.equal(r.bookings[0].confidence,"allocated_estimate");
});
