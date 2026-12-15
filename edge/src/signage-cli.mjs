import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { assert,jsonClient,CLOUD_CLOCK_SKEW_MS } from "./core.mjs";
import { signageConfig,signageSnapshot } from "./signage.mjs";

export async function main(args=process.argv.slice(2)){
  assert(args.length===1,"usage: node edge/src/signage-cli.mjs CONFIG");
  const config=signageConfig(JSON.parse(await readFile(args[0],"utf8")));
  const key=process.env.MYSENAM_IOT_KEY;
  assert(/^ms_o_[A-Za-z0-9_-]{32}$/.test(key??""),"occupancy-key-required");
  // The display reads the time from this host: a drifted clock would show the wrong session as current.
  const cloud=jsonClient(config.cloud,key,fetch,{maxClockSkewMs:CLOUD_CLOCK_SKEW_MS});
  const assets=new Map();
  for(const [route,file,type] of [["/","signage.html","text/html"],["/display.js","display.js","text/javascript"],["/display-model.js","display-model.js","text/javascript"],["/display.css","display.css","text/css"]]){
    assets.set(route,{body:await readFile(new URL("../signage/"+file,import.meta.url)),type});
  }
  let current=null, stopping=false, timer, inflight=false;
  const refresh=async()=>{
    if(stopping||inflight)return;
    inflight=true;
    try {
      const start=Date.now(), value=await signageSnapshot(cloud,config,start);
      current=Date.now()<Date.parse(value.expiresAt)?value:null;
    } catch {current=null;}
    finally {
      inflight=false;
      if(!stopping)timer=setTimeout(refresh,config.pollSeconds*1000);
    }
  };
  const server=createServer((req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy","same-origin");
    res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if(!["127.0.0.1:"+config.port,"localhost:"+config.port].includes(req.headers.host)||req.method!=="GET"){
      res.writeHead(403).end();return;
    }
    if(req.url==="/snapshot"){
      const now=Date.now();
      const fresh=current&&now>=Date.parse(current.fetchedAt)&&now<Date.parse(current.expiresAt);
      res.setHeader("Content-Type","application/json; charset=utf-8");
      res.end(JSON.stringify(fresh?{...current,serverNow:new Date(now).toISOString()}:{schema:1,heading:config.heading,locale:config.locale,offline:true}));
      return;
    }
    const asset=assets.get(req.url);
    if(!asset){res.writeHead(404).end();return;}
    res.setHeader("Content-Type",asset.type+"; charset=utf-8");
    res.end(asset.body);
  });
  server.requestTimeout=10000;server.headersTimeout=5000;server.keepAliveTimeout=2000;
  await new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(config.port,"127.0.0.1",resolve);
  });
  const halt=()=>{
    stopping=true;clearTimeout(timer);server.close();
  };
  process.once("SIGINT",halt);process.once("SIGTERM",halt);
  console.log("MySenam signage listening on http://127.0.0.1:"+config.port);
  void refresh();
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{
  console.error("MySenam signage failed; check local configuration and port. No credentials printed.");
  process.exitCode=1;
});
