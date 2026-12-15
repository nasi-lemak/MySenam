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
test("a meter and a meter it includes are never in one report, so nothing is counted twice",()=>{
 const mains={id:"mains",scope:"venue",courtIds:[],includes:["board"]};
 const board={id:"board",scope:"equipment",courtIds:[1,2],includes:["shared"]};
 const a=row(0,60,12);
 // Mains and the shared lighting it feeds: 12 kWh measured once, not 24.
 assert.throws(()=>energyCostReport({...config,meters:[{...mains,includes:["shared"]},m]},[a,row(0,60,20,mains)]),/cost-overlapping-meters/);
 // Through a board in between, the inclusion is followed.
 assert.throws(()=>energyCostReport({...config,meters:[mains,board,m]},[a]),/cost-overlapping-meters/);
 assert.throws(()=>energyCostReport({...config,meters:[mains,board]},[a]),/cost-overlapping-meters/);
 assert.throws(()=>energyCostReport({...config,meters:[{...m,includes:["shared"]}]},[a]),/cost-meter-includes/);
 // Either side alone is a valid report; the declaration of what a meter includes may name meters left out.
 near(energyCostReport({...config,meters:[mains]},[row(0,60,20,mains)]).total.kWh,20);
 near(energyCostReport({...config,meters:[m,{id:"other",scope:"venue",courtIds:[],includes:["elsewhere"]}]},[a]).total.kWh,12);
});
test("court, shared, equipment and venue energy are shown apart, with what is measured and what is estimated",()=>{
 const court1={id:"c1",scope:"court",courtIds:[1]},cooling={id:"cool",scope:"equipment",courtIds:[1,2]},lobby={id:"lobby",scope:"venue",courtIds:[]};
 const r=energyCostReport({...config,meters:[m,court1,cooling,lobby]},[row(0,60,12),row(0,60,6,court1),row(0,60,3,cooling),row(0,60,2,lobby)]);
 near(r.byScope.shared.kWh,12);near(r.byScope.court.kWh,6);near(r.byScope.equipment.kWh,3);near(r.byScope.venue.kWh,2);
 near(r.total.kWh,23);
 near(r.byScope.court.kWh+r.byScope.shared.kWh+r.byScope.equipment.kWh+r.byScope.venue.kWh,r.total.kWh);
 // Booking a (court 1, first half hour): half of court 1's own 6 kWh (idle the other half), its share of the shared and cooling.
 const a=r.bookings.find(b=>b.id==="a");
 near(a.byScope.court.kWh,3);near(a.byScope.shared.kWh,4.5);near(a.byScope.equipment.kWh,1.125);
 near(a.kWh,a.byScope.court.kWh+a.byScope.shared.kWh+a.byScope.equipment.kWh);
 assert.deepEqual(r.basis,{meters:"measured",total:"measured_commissioned_meters_only",bookings:"estimated_allocation",
   idle:"no_booking_active_not_waste",unallocated:"venue_overhead_not_distributed",cost:"estimate_not_a_charge"});
 // A scope with missing readings has no complete cost, while the others keep theirs.
 const gap=energyCostReport({...config,meters:[m,court1]},[row(0,60,12),row(0,30,3,court1)]);
 assert.equal(gap.byScope.court.completeCost,null);
 near(gap.byScope.shared.completeCost,6);
});
