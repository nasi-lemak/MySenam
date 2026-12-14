import {constants} from "node:fs";
import {lstat,open,mkdir,mkdtemp,rename,rm} from "node:fs/promises";
import {join,dirname} from "node:path";
import {randomBytes} from "node:crypto";
import {pathToFileURL} from "node:url";
import {MAX_BUNDLE,verifyBundle,validateState,nextState,rollbackState} from "./verify.mjs";

const ROOT="/opt/mysenam-edge-managed";
const check=(v,msg)=>{if(!v)throw Error(msg)};
async function trusted(path,kind){
  const s=await lstat(path);
  check(s.uid===0&&(s.mode&0o022)===0&&(kind==="dir"?s.isDirectory():s.isFile()),"update-untrusted-path");
  return s;
}
async function bytes(path,max,rootOwned=false){
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const s=await f.stat();
    check(s.isFile()&&s.size<=max&&(!rootOwned||(s.uid===0&&(s.mode&0o022)===0)),"update-input");
    // Read at most max+1 bytes even if an external writer grows the input.
    const b=Buffer.alloc(s.size+1);let n=0;
    while(n<b.length){const a=await f.read(b,n,b.length-n,null);if(!a.bytesRead)break;n+=a.bytesRead;}
    check(n===s.size,"update-input-changed");
    return b.subarray(0,n);
  }finally{await f.close();}
}
async function syncDir(path){
  const f=await open(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  try{await f.sync();}finally{await f.close();}
}
async function writeNew(path,data){
  const f=await open(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o644);
  try{await f.chmod(0o644);await f.writeFile(data);await f.sync();}finally{await f.close();}
}
async function policyOf(root){
  await trusted("/opt","dir");await trusted(root,"dir");await trusted(join(root,"releases"),"dir");
  const p=JSON.parse(await bytes(join(root,"policy.json"),4096,true));
  check(p&&Object.keys(p).sort().join(",")==="channel,minimumSequence"&&["pilot","stable"].includes(p.channel)&&Number.isSafeInteger(p.minimumSequence)&&p.minimumSequence>=1,"update-policy");
  return p;
}
const statePath=root=>join(root,"state.json");
async function stateOf(root,policy){
  return validateState(JSON.parse(await bytes(statePath(root),4096,true)),policy);
}
const releasePath=(root,p)=>join(root,"releases",p.sequence+"-"+p.digest);
async function checkPointer(root,p){
  check(p,"update-no-active-release");
  const dir=releasePath(root,p);await trusted(dir,"dir");
  await trusted(join(dir,"src"),"dir");await trusted(join(dir,"src/main.mjs"),"file");
  return dir;
}
async function replaceState(root,s){
  const tmp=join(root,".state-"+randomBytes(12).toString("hex"));
  try{
    await writeNew(tmp,JSON.stringify(s)+"\n");
    await rename(tmp,statePath(root));await syncDir(root);
  }finally{await rm(tmp,{force:true});}
}
async function stage(root,release,pointer){
  const parent=join(root,"releases");
  const tmp=await mkdtemp(join(parent,".stage-"));
  try{
    // mkdtemp may be 0700. Release is executable/readable by the unprivileged service.
    const f=await open(tmp,constants.O_RDONLY|constants.O_DIRECTORY);
    try{await f.chmod(0o755);}finally{await f.close();}
    const dirs=new Set([tmp]);
    for(const [path,body] of release.files){
      const target=join(tmp,path),dir=dirname(target);
      await mkdir(dir,{recursive:true,mode:0o755});
      let d=dir;while(d!==tmp){dirs.add(d);d=dirname(d);}
      await writeNew(target,body);
    }
    for(const dir of [...dirs].sort((a,b)=>b.length-a.length)){
      const handle=await open(dir,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
      try{await handle.chmod(0o755);await handle.sync();}finally{await handle.close();}
    }
    const dest=releasePath(root,pointer);
    // No overwrite or reuse of a release directory; orphan recovery is manual.
    try{await lstat(dest);throw Error("update-release-exists");}catch(e){if(e.code!=="ENOENT")throw e;}
    await rename(tmp,dest);await syncDir(parent);
  }finally{await rm(tmp,{recursive:true,force:true});}
}
async function withLock(root,fn){
  const lock=join(root,".update-lock");
  await mkdir(lock,{mode:0o700}); // fail closed on contention or interrupted update
  try{return await fn();}finally{await rm(lock,{recursive:true,force:true});}
}
export async function main(args=process.argv.slice(2)){
  const [action,input,approval]=args;
  check(["init","verify","install","rollback","status","active-path"].includes(action),"update-action");
  const root=ROOT,policy=await policyOf(root);
  if(action==="status"||action==="active-path"){
    check(args.length===1,"update-arguments");
    const s=await stateOf(root,policy);
    if(action==="status")console.log(JSON.stringify(s));
    else console.log(await checkPointer(root,s.active));
    return;
  }
  check(process.getuid?.()===0,"update-root-required");
  if(action==="init"){
    check(args.length===2&&input==="--new-install","update-init-approval");
    await withLock(root,async()=>{
      // Never silently reconstruct or reset the high-water mark.
      await writeNew(statePath(root),JSON.stringify({format:1,channel:policy.channel,highWater:policy.minimumSequence-1,active:null,previous:null})+"\n");
      await syncDir(root);
    });return;
  }
  if(action==="rollback"){
    check(args.length===2&&input==="--services-stopped","update-stop-approval");
    await withLock(root,async()=>{
      const next=rollbackState(await stateOf(root,policy),policy);
      await checkPointer(root,next.active);await replaceState(root,next);
    });return;
  }
  check(typeof input==="string"&&(action==="verify"?args.length===2:args.length===3&&approval==="--services-stopped"),"update-arguments");
  const load=async()=>verifyBundle(JSON.parse(await bytes(input,MAX_BUNDLE)),await bytes(join(root,"release-public.pem"),16384,true),policy);
  if(action==="verify"){
    const release=await load();
    nextState(await stateOf(root,policy),release,policy);
    console.log(JSON.stringify({sequence:release.manifest.sequence,version:release.manifest.version,channel:release.manifest.channel,digest:release.digest}));return;
  }
  await withLock(root,async()=>{
    const s=await stateOf(root,policy),release=await load(),next=nextState(s,release,policy);
    if(s.active)await checkPointer(root,s.active);
    await stage(root,release,next.active);
    await replaceState(root,next); // one durable pointer + high-water update
    console.log("Release installed; operator must validate and restart approved services.");
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{
  console.error("MySenam Edge update refused or interrupted; inspect trusted local state before retry. No input contents printed.");
  process.exitCode=1;
});
