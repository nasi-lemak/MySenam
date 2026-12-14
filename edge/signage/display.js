import {statusAt,words} from "/display-model.js";
const el=id=>document.getElementById(id);
let snapshot=null, received=0, wallReceived=0, lease=0, locale="en", busy=false;
function offline(){
  snapshot=null;document.body.classList.add("offline");
  el("courts").replaceChildren();el("clock").textContent="";
  el("announcement").hidden=true;el("announcement").textContent="";
  el("notice").textContent=words[locale].offline;el("foot").textContent=words[locale].disclaimer;
}
function draw(){
  if(!snapshot||performance.now()-received>=lease||Date.now()<wallReceived||Date.now()-wallReceived>=lease){offline();return;}
  const now=Date.parse(snapshot.serverNow)+performance.now()-received;
  const w=words[locale], fmt=new Intl.DateTimeFormat(locale,{timeZone:snapshot.timeZone,hour:"numeric",minute:"2-digit"});
  const time=t=>fmt.format(new Date(t));
  document.body.classList.remove("offline");
  el("clock").textContent=time(now);el("notice").textContent=w.live;
  const cards=snapshot.courts.map(c=>{
    const s=statusAt(c.spans,now);
    const card=document.createElement("article");card.className="court "+s.kind;
    const h=document.createElement("h2");h.textContent=c.label;
    const p=document.createElement("p");p.className="state";p.textContent=w[s.kind];
    const detail=document.createElement("p");detail.className="detail";
    if(s.until!==null)detail.textContent=w.until+" "+time(s.until)+" · "+Math.max(1,Math.ceil((s.until-now)/60000))+" "+w.minutes;
    else if(s.next!==null)detail.textContent=w.next+" "+time(s.next);
    card.append(h,p,detail);return card;
  });
  el("courts").replaceChildren(...cards);
  el("announcement").textContent=snapshot.announcement;el("announcement").hidden=!snapshot.announcement;
  el("foot").textContent=w.disclaimer;
}
async function refresh(){
  if(busy)return;busy=true;
  const start=performance.now(),controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),4000);
  try{
    const res=await fetch("/snapshot",{cache:"no-store",signal:controller.signal});
    if(!res.ok)throw Error("snapshot");
    const data=await res.json();
    if(data.schema!==1||!Object.hasOwn(words,data.locale))throw Error("schema");
    locale=data.locale;document.documentElement.lang=locale;
    el("heading").textContent=data.heading;
    if(data.offline){offline();return;}
    const remaining=Date.parse(data.expiresAt)-Date.parse(data.serverNow)-(performance.now()-start);
    if(!Number.isFinite(remaining)||remaining<=0||!Array.isArray(data.courts))throw Error("stale");
    snapshot=data;received=performance.now();wallReceived=Date.now();lease=Math.min(remaining,10000);
    draw();
  }catch{offline();}
  finally{clearTimeout(timeout);busy=false;}
}
setInterval(draw,1000);setInterval(refresh,5000);void refresh();
