import test from "node:test";
import assert from "node:assert/strict";
import {projectSignage} from "../src/signage.mjs";
import {statusAt,words} from "../signage/display-model.js";
const now=Date.parse("2026-12-14T11:00:00Z"),time=n=>new Date(now+n*60000).toISOString();
const config={venueId:1,heading:"Venue",locale:"en",pollSeconds:30,announcement:"",courts:[{id:1,label:"Court A"}]};
const venue={id:1,timeZone:"Asia/Kuala_Lumpur",courts:[{id:1,sharesFloorWith:[2]},{id:2,sharesFloorWith:[1]}]};
const booking={courtId:2,status:"confirmed",test:false,noShow:false,holdUntil:null,startsAt:time(-10),endsAt:time(30),name:"Private Name",code:"PRIVATE",ref:"booking-123"};
const project=(bookings=[],occupancy=[],v=venue)=>projectSignage(config,{venue:v,bookings,occupancy},now);
test("linked floor session is shown without personal details or booking identifiers",()=>{
 const s=project([booking]);
 assert.equal(statusAt(s.courts[0].spans,now).kind,"scheduled");
 for(const secret of ["Private Name","PRIVATE","booking-123","courtId"])assert.equal(JSON.stringify(s).includes(secret),false);
 assert.equal(Date.parse(s.expiresAt)-now,60000);
});
test("holds, test and no-show time are generic reservations",()=>{
 for(const b of [{...booking,test:true},{...booking,noShow:true},{...booking,holdUntil:time(10)}])
 assert.equal(statusAt(project([b]).courts[0].spans,now).kind,"reserved");
});
test("blocks and outages take precedence, cancelled records do not",()=>{
 const block={courtId:1,status:"active",kind:"outage",spans:[{occupiedFrom:time(-5),occupiedUntil:time(5)}],reason:"Private reason"};
 const s=project([booking],[block]);
 assert.equal(statusAt(s.courts[0].spans,now).kind,"unavailable");
 assert.equal(JSON.stringify(s).includes("Private reason"),false);
 assert.equal(statusAt(project([{...booking,status:"cancelled"}],[{...block,status:"cancelled"}]).courts[0].spans,now).kind,"empty");
});
test("half-open boundaries and upcoming schedule, not availability",()=>{
 const spans=project([{...booking,startsAt:time(5),endsAt:time(15)}]).courts[0].spans;
 assert.equal(statusAt(spans,now).next,now+5*60000);
 assert.equal(statusAt(spans,now+5*60000).kind,"scheduled");
 assert.equal(statusAt(spans,now+15*60000).kind,"empty");
});
test("invalid mapping, walk-in entry or cross-venue data fails closed",()=>{
 assert.throws(()=>project([],[],{...venue,id:2}));
 assert.throws(()=>project([],[],{...venue,courts:[{id:1,entry:{},sharesFloorWith:[]}]}));
 assert.throws(()=>project([{...booking,courtId:3}]));
});
test("all locales distinguish empty schedule from booking permission",()=>{
 assert.equal(Object.keys(words).length,4);
 for(const w of Object.values(words))assert.ok(w.empty&&w.disclaimer&&w.offline&&w.until);
});
