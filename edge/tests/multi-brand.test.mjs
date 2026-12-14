import test from "node:test";
import assert from "node:assert/strict";
import {prepare} from "../src/config.mjs";
import {controller,jsonClient} from "../src/core.mjs";
const now=Date.parse("2026-12-14T12:00:00Z");
const booking=courtId=>({courtId,status:"confirmed",test:false,noShow:false,holdUntil:null,startsAt:new Date(now-60000).toISOString(),endsAt:new Date(now+3600000).toISOString()});
function fixture(){
 const cfg={version:2,venueId:1,mysenamUrl:"https://cloud.example",pollSeconds:30,adapters:[
   {id:"ha",kind:"home-assistant",url:"http://127.0.0.1:8123",tokenEnv:"MYSENAM_EDGE_HA_TOKEN"},
   {id:"shelly",kind:"shelly",url:"http://192.168.50.10",deviceId:"shellypro4pm-test",passwordEnv:"MYSENAM_EDGE_SHELLY_PASSWORD"},
   {id:"mqtt",kind:"mqtt",port:1883,configDir:"/etc/mysenam-edge/mqtt"}
 ],outputs:[
   {id:"one",adapter:"ha",output:"light.court1",override:"input_boolean.manual1",courtIds:[1]},
   {id:"two",adapter:"shelly",output:0,override:0,courtIds:[2]},
   {id:"three",adapter:"mqtt",output:{stateTopic:"venue/c3/state",commandTopic:"venue/c3/set"},override:"venue/c3/manual",courtIds:[3]}
 ]};
 const env={MYSENAM_IOT_KEY:"ms_o_"+"a".repeat(32),MYSENAM_EDGE_HA_TOKEN:"ha-test",MYSENAM_EDGE_SHELLY_PASSWORD:"shelly-test"};
 const state={ha:false,shelly:false,mqtt:false,shellyWrong:false,offline:false};
 const writes=[];
 const fetcher=async(url,opts)=>{
   if(url.startsWith("https://cloud.example/")){
     assert.equal(opts.headers.Authorization,"Bearer "+env.MYSENAM_IOT_KEY);
     assert.equal(opts.method,"GET");
     if(state.offline)throw Error("offline");
     if(url.endsWith("/venue"))return {ok:true,json:async()=>({venue:{id:1,timeZone:"Asia/Kuala_Lumpur",courts:[{id:1},{id:2},{id:3}]}})};
     return {ok:true,json:async()=>url.includes("/bookings?")?{bookings:[1,2,3].map(booking),next:null}:{occupancy:[],next:null}};
   }
   assert.equal(opts.headers.Authorization,"Bearer "+env.MYSENAM_EDGE_HA_TOKEN);
   assert.ok(url.startsWith("http://127.0.0.1:8123/"));
   if(url.includes("/services/")){assert.equal(opts.method,"POST");state.ha=url.endsWith("turn_on");writes.push("ha");return {ok:true,json:async()=>[]};}
   const id=url.split("/").at(-1);
   return {ok:true,json:async()=>({entity_id:id,state:id==="light.court1"&&state.ha?"on":"off"})};
 };
 const run=async(program,args,opts)=>{
   if(program==="curl"){
     assert.ok(opts.input.includes(env.MYSENAM_EDGE_SHELLY_PASSWORD));
     assert.equal(args.join(" ").includes(env.MYSENAM_EDGE_SHELLY_PASSWORD),false);
     const method=args.at(-1).split("/").at(-1);
     if(method==="Shelly.GetDeviceInfo")return JSON.stringify({id:state.shellyWrong?"wrong":"shellypro4pm-test",gen:2,auth_en:true});
     if(method==="Input.GetStatus")return JSON.stringify({id:0,state:false});
     if(method==="Switch.GetStatus")return JSON.stringify({id:0,output:state.shelly});
     if(method==="Switch.Set"){const was_on=state.shelly;state.shelly=JSON.parse(args[args.indexOf("--data")+1]).on;writes.push("shelly");return JSON.stringify({was_on});}
     throw Error("unexpected rpc");
   }
   const topic=args[args.indexOf("-t")+1];
   assert.equal(opts.configDir,"/etc/mysenam-edge/mqtt");
   if(program==="mosquitto_sub"){assert.ok(args.includes("-R"));return topic.endsWith("/manual")?"OFF":state.mqtt?"ON":"OFF";}
   assert.equal(program,"mosquitto_pub");assert.equal(topic,"venue/c3/set");assert.equal(args.includes("-r"),false);
   state.mqtt=args[args.indexOf("-m")+1]==="ON";writes.push("mqtt");
 };
 return {cfg,env,state,writes,fetcher,run};
}
function wire(f,dryRun){
 const {config,adapter}=prepare(f.cfg,f.env,{fetcher:f.fetcher,run:f.run});
 return {adapter,tick:controller({config,adapter,cloud:jsonClient(config.cloud,config.key,f.fetcher),dryRun,clock:()=>now,monotonic:()=>0,log:()=>{}})};
}
test("three configured brands share one scheduler and dry-run has no writes",async()=>{
 const f=fixture();assert.equal(await wire(f,true).tick(),true);assert.deepEqual(f.writes,[]);
 assert.equal(await wire(f,false).tick(),true);assert.deepEqual(f.writes,["ha","shelly","mqtt"]);
});
test("wrong Shelly identity isolates that circuit; outage writes nothing",async()=>{
 const f=fixture();f.state.shellyWrong=true;
 assert.equal(await wire(f,false).tick(),false);assert.deepEqual(f.writes,["ha","mqtt"]);
 const offline=fixture();offline.state.offline=true;assert.equal(await wire(offline,false).tick(),false);assert.deepEqual(offline.writes,[]);
});
test("override route cannot write and duplicate physical output is rejected",async()=>{
 const f=fixture();await assert.rejects(()=>wire(f,false).adapter.set("one:override",true));assert.deepEqual(f.writes,[]);
 f.cfg.outputs.push({...f.cfg.outputs[0],id:"duplicate"});
 assert.throws(()=>wire(f,false));
});
