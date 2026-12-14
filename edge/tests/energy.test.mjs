import test from "node:test";
import assert from "node:assert/strict";
import {energyConfig, normalizeEnergy, haEnergy, shellyEnergy, energyTracker, energyCycle} from "../src/energy.mjs";
const m = {id:"court-1",scope:"court",courtIds:[1],maxKw:10,importOnlyConfirmed:true,kind:"home-assistant",url:"http://127.0.0.1:8123",sensor:"sensor.energy",secretEnv:"MYSENAM_EDGE_HA_TOKEN"};
const raw = {version:1,venueId:1,meters:[m]};
const t = 1800000000000;
const sample = (totalKWh,sourceAt=t) => ({totalKWh,sourceAt});
test("normalizes import energy, refuses unknown units and invalid values",()=>{
  assert.equal(normalizeEnergy(1250,"Wh"),1.25);
  assert.equal(normalizeEnergy(1,"MWh"),1000);
  for (const [v,u] of [[1,"W"],[-1,"kWh"],[NaN,"Wh"],["1","Wh"]]) assert.throws(()=>normalizeEnergy(v,u));
});
test("validates scope, explicit import approval, and duplicate sources",()=>{
  assert.equal(energyConfig(raw).pollSeconds,60);
  for (const meters of [[{...m,importOnlyConfirmed:false}],[{...m,scope:"shared"}],[m,{...m,id:"other"}]]) assert.throws(()=>energyConfig({...raw,meters}));
});
test("HA checks identity, freshness, sensor class and rejects unavailable",()=>{
  const reading = {entity_id:m.sensor,state:"1000",last_updated:new Date(t).toISOString(),attributes:{device_class:"energy",state_class:"total_increasing",unit_of_measurement:"Wh"}};
  assert.equal(haEnergy(reading,m.sensor,t,1000).totalKWh,1);
  assert.throws(()=>haEnergy(reading,m.sensor,t+1001,1000));
  assert.throws(()=>haEnergy({...reading,state:"unavailable"},m.sensor,t,1000));
});
test("Shelly verifies channel and reads Wh not instantaneous watts",()=>{
  assert.deepEqual(shellyEnergy({id:0,aenergy:{total:2000},apower:500},0,t),{totalKWh:2,sourceAt:t,powerW:500});
  assert.throws(()=>shellyEnergy({id:0,apower:500},0,t));
  assert.throws(()=>shellyEnergy({id:1,aenergy:{total:2}},0,t));
});
test("counter delta, zero, reset, gap, duplicate and implausible readings",()=>{
  const s = energyTracker(180000);
  assert.equal(s.observe(m,sample(10)).quality,"baseline");
  assert.equal(s.observe(m,sample(10.125,t+60000)).interval.kWh,.125);
  assert.equal(s.observe(m,sample(10.125,t+120000)).interval.kWh,0);
  assert.equal(s.observe(m,sample(10.125,t+120000)).quality,"non_advancing_source");
  assert.equal(s.observe(m,sample(1,t+180000)).quality,"counter_reset");
  assert.equal(s.observe(m,sample(2,t+400000)).quality,"gap");
  assert.equal(s.observe(m,sample(99,t+460000)).quality,"implausible_delta");
  assert.equal(s.observe(m,sample(99,t+520000)).quality,"baseline");
});
test("failed meter does not bridge missing consumption or prevent other readings",async()=>{
  const config = energyConfig({...raw,meters:[m,{...m,id:"court-2",sensor:"sensor.other"}]});
  const tracker = energyTracker(180000), rows=[];
  let n=t, failed=false;
  const readers = new Map([[m.id,async()=>{if(failed)throw Error("secret");return sample(1,n)}],["court-2",async()=>sample(2,n)]]);
  const tick = ()=>energyCycle(config,readers,tracker,row=>rows.push(row),()=>n);
  await tick(); n+=60000; failed=true; assert.equal(await tick(),false);
  assert.equal(rows[2].quality,"unavailable"); assert.equal(rows[3].quality,"measured");
  n+=60000; failed=false; await tick(); assert.equal(rows[4].quality,"baseline");
  assert.equal(JSON.stringify(rows).includes("secret"),false);
});
