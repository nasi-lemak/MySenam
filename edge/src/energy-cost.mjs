// Offline operational estimate, never a customer invoice or utility reconciliation.
import { assert, integer } from "./core.mjs";
const finite = (v,min,max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const instant = v => {
  assert(typeof v === "string" && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)), "cost-instant");
  return Date.parse(v);
};
const span = (from,to) => {
  const lo=instant(from),hi=instant(to);
  assert(hi>lo,"cost-span");
  return {lo,hi};
};
const identifier = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v);
const intersect = (a,b) => a.lo < b.hi && b.lo < a.hi;
const noOverlap = rows => {
  rows.sort((a,b)=>a.lo-b.lo);
  assert(rows.every((v,i)=>i===0||rows[i-1].hi<=v.lo),"cost-overlapping-intervals");
  return rows;
};
const bucket = () => ({kWh:0,cost:0,unpricedKWh:0});
function add(b,kWh,rate) {
  b.kWh+=kWh;
  if(rate===undefined)b.unpricedKWh+=kWh;
  else b.cost+=kWh*rate;
}
function reportBucket(b) {
  return {...b,completeCost:b.unpricedKWh===0?b.cost:null};
}
export function energyCostReport(raw, observations) {
  assert(raw?.version===1 && integer(raw.venueId,1,2147483647) && ["MYR","SGD","USD","IDR","PHP"].includes(raw.currency),"cost-config");
  assert(raw.nonOverlappingMetersConfirmed===true && raw.bookingSnapshotComplete===true,"cost-commissioning-and-snapshot-required");
  const window=span(raw.from,raw.to);
  assert(window.hi-window.lo<=31*86400000,"cost-window-limit");
  assert(Array.isArray(raw.meters)&&raw.meters.length>0&&raw.meters.length<=64,"cost-meters");
  const meters=new Map();
  for(const m of raw.meters){
    assert(identifier(m.id)&&!meters.has(m.id)&&["venue","court","shared","equipment"].includes(m.scope),"cost-meter");
    assert(Array.isArray(m.courtIds)&&m.courtIds.length<=64&&m.courtIds.every(n=>integer(n,1,2147483647))&&new Set(m.courtIds).size===m.courtIds.length,"cost-courts");
    assert(m.scope==="venue"?m.courtIds.length===0:m.scope==="court"?m.courtIds.length===1:m.scope==="shared"?m.courtIds.length>=2:true,"cost-scope");
    assert(m.includes===undefined||(Array.isArray(m.includes)&&m.includes.length<=64&&m.includes.every(identifier)&&!m.includes.includes(m.id)),"cost-meter-includes");
    meters.set(m.id,{...m,intervals:[],measuredMs:0,total:bucket()});
  }
  // A meter that measures others too (a main meter and its sub-meters, a distribution board and a
  // circuit on it) would count the same energy twice: a report may hold one or the others, never both.
  const within=new Map([...meters.values()].map(m=>[m.id,new Set(m.includes??[])]));
  for(let grew=true;grew;){grew=false;for(const set of within.values())for(const id of [...set])for(const inner of within.get(id)??[])if(!set.has(inner)){set.add(inner);grew=true;}}
  for(const [id,set] of within)assert(!set.has(id)&&![...set].some(inner=>meters.has(inner)),"cost-overlapping-meters");
  assert(Array.isArray(raw.tariffs)&&raw.tariffs.length<=3000,"cost-tariffs");
  const tariffs=noOverlap(raw.tariffs.map(t=>{
    assert(finite(t.ratePerKWh,0,10000),"cost-tariff");
    return {...span(t.from,t.to),rate:t.ratePerKWh};
  }));
  assert(Array.isArray(raw.bookings)&&raw.bookings.length<=20000,"cost-bookings");
  const bookings=new Map(),byCourt=new Map();
  for(const b of raw.bookings){
    assert(identifier(b.id)&&!bookings.has(b.id)&&integer(b.courtId,1,2147483647),"cost-booking");
    const v={id:b.id,courtId:b.courtId,...span(b.from,b.to),total:bucket(),byScope:{court:bucket(),shared:bucket(),equipment:bucket()},meterCoverage:[]};
    bookings.set(b.id,v);
    if(!byCourt.has(b.courtId))byCourt.set(b.courtId,[]);
    byCourt.get(b.courtId).push(v);
  }
  for(const rows of byCourt.values())noOverlap(rows);
  assert(Array.isArray(observations)&&observations.length<=1000000,"cost-observations");
  const seen=new Map();
  for(const o of observations){
    assert(o?.schema===1&&o.venueId===raw.venueId,"cost-foreign-observation");
    const m=meters.get(o.meterId);
    if(!m)continue; // explicit commissioned subset
    assert(o.scope===m.scope&&Array.isArray(o.courtIds)&&o.courtIds.length===m.courtIds.length&&new Set(o.courtIds).size===m.courtIds.length&&o.courtIds.every(id=>m.courtIds.includes(id)),"cost-meter-mapping-changed");
    if(o.quality!=="measured"){assert(o.interval===null,"cost-invalid-quality");continue;}
    const s=span(o.interval?.from,o.interval?.to);
    assert(s.hi-s.lo<=3600000&&finite(o.interval.kWh,0,1e6),"cost-measurement");
    if(!intersect(s,window))continue;
    const key=m.id+":"+s.lo+":"+s.hi;
    if(seen.has(key)){assert(seen.get(key)===o.interval.kWh,"cost-conflicting-duplicate");continue;}
    seen.set(key,o.interval.kWh);
    m.intervals.push({...s,kWh:o.interval.kWh});
  }
  const total=bucket(),idle=bucket(),unallocated=bucket(),attributed=bucket();
  const byScope={court:bucket(),shared:bucket(),equipment:bucket(),venue:bucket()};
  let splitIntervals=0;
  // Sweep sorted intervals; only intersecting tariffs/bookings contribute boundaries.
  const candidates=(rows,lo,hi)=>{
    let l=0,h=rows.length;
    while(l<h){const mid=(l+h)>>1;if(rows[mid].hi<=lo)l=mid+1;else h=mid;}
    const out=[];
    for(let i=l;i<rows.length&&rows[i].lo<hi;i++)out.push(rows[i]);
    return out;
  };
  for(const m of meters.values()){
    noOverlap(m.intervals);
    const courts=m.courtIds.map(id=>byCourt.get(id)??[]);
    for(const b of courts.flat())if(intersect(b,window))b.meterCoverage.push({meterId:m.id,expectedMs:Math.min(b.hi,window.hi)-Math.max(b.lo,window.lo),measuredMs:0});
    for(const s of m.intervals){
      const lo=Math.max(s.lo,window.lo),hi=Math.min(s.hi,window.hi);
      m.measuredMs+=hi-lo;
      const rates=candidates(tariffs,lo,hi);
      const active=courts.flatMap(rows=>candidates(rows,lo,hi));
      for(const b of active)b.meterCoverage.find(c=>c.meterId===m.id).measuredMs+=Math.min(hi,b.hi)-Math.max(lo,b.lo);
      const cuts=[...new Set([lo,hi,...[...rates,...active].flatMap(v=>[Math.max(lo,v.lo),Math.min(hi,v.hi)])])].sort((a,b)=>a-b);
      if(cuts.length>2||lo!==s.lo||hi!==s.hi)splitIntervals++;
      for(let i=1;i<cuts.length;i++){
        const a=cuts[i-1],z=cuts[i],kWh=s.kWh*(z-a)/(s.hi-s.lo);
        const rate=rates.find(t=>t.lo<=a&&t.hi>=z)?.rate;
        add(total,kWh,rate);add(m.total,kWh,rate);add(byScope[m.scope],kWh,rate);
        const occupants=active.filter(b=>b.lo<=a&&b.hi>=z);
        if(m.courtIds.length===0)add(unallocated,kWh,rate);
        else if(!occupants.length)add(idle,kWh,rate);
        else {
          add(attributed,kWh,rate);
          for(const b of occupants){add(b.total,kWh/occupants.length,rate);add(b.byScope[m.scope],kWh/occupants.length,rate);}
        }
      }
    }
  }
  const fullyCovered=[...meters.values()].every(m=>m.measuredMs===window.hi-window.lo);
  const aggregate=b=>({...reportBucket(b),completeCost:fullyCovered&&b.unpricedKWh===0?b.cost:null});
  const scopeCovered=scope=>[...meters.values()].filter(m=>m.scope===scope).every(m=>m.measuredMs===window.hi-window.lo);
  return {schema:1,venueId:raw.venueId,currency:raw.currency,from:raw.from,to:raw.to,fullyCovered,
    method:"uniform_within_interval_equal_active_courts",splitIntervals,
    // What each figure is: meters' energy is measured; a booking's share is an estimate; no figure is a charge.
    basis:{meters:"measured",total:"measured_commissioned_meters_only",bookings:"estimated_allocation",
      idle:"no_booking_active_not_waste",unallocated:"venue_overhead_not_distributed",cost:"estimate_not_a_charge"},
    total:aggregate(total),attributed:aggregate(attributed),idle:aggregate(idle),unallocated:aggregate(unallocated),
    byScope:Object.fromEntries(Object.entries(byScope).map(([scope,b])=>[scope,{...reportBucket(b),completeCost:scopeCovered(scope)&&b.unpricedKWh===0?b.cost:null}])),
    meters:[...meters.values()].map(m=>({id:m.id,coverage:m.measuredMs/(window.hi-window.lo),...reportBucket(m.total),completeCost:m.measuredMs===window.hi-window.lo&&m.total.unpricedKWh===0?m.total.cost:null})),
    bookings:[...bookings.values()].filter(b=>intersect(b,window)).map(b=>{
      const coverage=b.meterCoverage;
      const complete=coverage.length>0&&coverage.every(c=>c.measuredMs===c.expectedMs)&&b.lo>=window.lo&&b.hi<=window.hi&&b.total.unpricedKWh===0;
      return {id:b.id,courtId:b.courtId,...reportBucket(b.total),completeCost:complete?b.total.cost:null,
        byScope:Object.fromEntries(Object.entries(b.byScope).map(([scope,v])=>[scope,{kWh:v.kWh,cost:v.cost,unpricedKWh:v.unpricedKWh}])),
        confidence:!coverage.length?"unmetered":complete?"allocated_estimate":"partial",meterCoverage:coverage};
    })};
}
