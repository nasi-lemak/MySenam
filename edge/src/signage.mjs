// Public-facing schedule projection; deliberately not a bookability oracle.
import { assert, integer, origin, readAll } from "./core.mjs";
const label = (v,n=80) => typeof v==="string" && v.length>0 && v.length<=n && !/[\p{Cc}\p{Cf}]/u.test(v);
const at = v => {
  assert(typeof v==="string" && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)),"signage-time");
  return Date.parse(v);
};
export function signageConfig(raw) {
  assert(raw?.version===1 && integer(raw.venueId,1,2147483647) && raw.publicScheduleApproved===true,"signage-approval");
  assert(label(raw.heading) && ["en","ms","zh","ta"].includes(raw.locale??"en"),"signage-label");
  const pollSeconds=raw.pollSeconds??30, port=raw.port??8787;
  assert(integer(pollSeconds,15,120)&&integer(port,1024,65535),"signage-settings");
  assert(Array.isArray(raw.courts)&&raw.courts.length>0&&raw.courts.length<=32,"signage-courts");
  const ids=new Set();
  const courts=raw.courts.map(c=>{
    assert(integer(c.id,1,2147483647)&&!ids.has(c.id)&&label(c.label)&&c.fixedAssignmentApproved===true,"signage-court");
    ids.add(c.id); return {id:c.id,label:c.label};
  });
  assert(raw.announcement===undefined||label(raw.announcement,240),"signage-announcement");
  return {venueId:raw.venueId,cloud:origin(raw.mysenamUrl),heading:raw.heading,locale:raw.locale??"en",pollSeconds,port,courts,announcement:raw.announcement??""};
}
const dayAt=(now,zone)=>{
  const p=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  return ["year","month","day"].map(k=>p.find(v=>v.type===k).value).join("-");
};
const shift=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
export async function signageSnapshot(request,config,now) {
  const {venue}=await request("/api/v1/venue");
  assert(venue?.id===config.venueId&&Array.isArray(venue.courts)&&typeof venue.timeZone==="string","signage-venue");
  const day=dayAt(now,venue.timeZone);
  const query={from:shift(day,-1),to:shift(day,1)};
  const [bookings,occupancy]=await Promise.all([
    readAll(request,"/api/v1/bookings","bookings",query),
    readAll(request,"/api/v1/occupancy","occupancy",query)
  ]);
  return projectSignage(config,{venue,bookings,occupancy},now);
}
export function projectSignage(config,{venue,bookings,occupancy},now) {
  assert(venue.id===config.venueId&&Array.isArray(venue.courts)&&Array.isArray(bookings)&&Array.isArray(occupancy),"signage-snapshot");
  // Validate the zone even if called directly. Never expose full API objects.
  dayAt(now,venue.timeZone);
  const known=new Map(venue.courts.map(c=>[c.id,c]));
  const byCourt=new Map();
  const add=(id,from,to,kind)=>{
    assert(known.has(id),"signage-unknown-court");
    const lo=at(from),hi=at(to);
    assert(hi>lo,"signage-interval");
    if(!byCourt.has(id))byCourt.set(id,[]);
    byCourt.get(id).push({lo,hi,kind});
  };
  for(const b of bookings){
    assert(["confirmed","cancelled"].includes(b.status)&&typeof b.test==="boolean"&&
      (typeof b.noShow==="boolean"||b.noShow===0||b.noShow===1)&&
      (b.holdUntil===null||typeof b.holdUntil==="string"),"signage-booking");
    if(b.status==="confirmed"){
      // Holds, test and no-show bookings can still reserve time. Do not reveal their type.
      add(b.courtId,b.startsAt,b.endsAt,b.holdUntil!==null||b.test||b.noShow?"reserved":"scheduled");
    }
  }
  for(const o of occupancy){
    assert(["active","cancelled"].includes(o.status)&&["class","competition","block","outage"].includes(o.kind),"signage-occupancy");
    if(o.status==="cancelled")continue;
    assert(Array.isArray(o.spans)&&o.spans.length>0,"signage-spans");
    for(const s of o.spans)add(o.courtId,s.occupiedFrom,s.occupiedUntil,["block","outage"].includes(o.kind)?"unavailable":"scheduled");
  }
  const horizon=now+24*3600000;
  const courts=config.courts.map(c=>{
    const actual=known.get(c.id);
    assert(actual&&!actual.entry&&Array.isArray(actual.sharesFloorWith)&&actual.sharesFloorWith.every(id=>known.has(id)),"signage-court-mapping");
    const spans=[...new Set([c.id,...actual.sharesFloorWith])].flatMap(id=>byCourt.get(id)??[]);
    const own=spans.filter(s=>s.hi>now&&s.lo<horizon).map(s=>({from:new Date(s.lo).toISOString(),to:new Date(s.hi).toISOString(),kind:s.kind}));
    // No booking identifiers, names, sports, arrival state, codes, or staff notes.
    return {label:c.label,spans:own};
  });
  return {schema:1,heading:config.heading,locale:config.locale,announcement:config.announcement,timeZone:venue.timeZone,
    fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+config.pollSeconds*2000).toISOString(),courts};
}
