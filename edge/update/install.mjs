import {constants,readFileSync} from "node:fs";
import {lstat,open,mkdir,mkdtemp,readdir,rename,rm} from "node:fs/promises";
import {join,dirname} from "node:path";
import {randomBytes} from "node:crypto";
import {pathToFileURL} from "node:url";
import {MAX_BUNDLE,allowedPath,sha256,verifyBundle,validateState,nextState,rollbackState} from "./verify.mjs";

const ROOT="/opt/mysenam-edge-managed";
// Kept in each release directory: the exact signed manifest and signature it was installed from,
// so the directory can be checked against it before it is reused, activated or rolled back to.
export const RELEASE_MANIFEST="release-manifest.json";
const check=(v,msg,hint)=>{if(!v){const e=Error(msg);if(hint)e.hint=hint;throw e;}};
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const keys=(o,expected)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===[...expected].sort().join(",");
function bootIdOf(){try{return readFileSync("/proc/sys/kernel/random/boot_id","utf8").trim();}catch{return null;}}
function isAlive(pid){try{process.kill(pid,0);return true;}catch(e){return e.code==="EPERM";}}

// root, owner and the hooks are injectable for tests only; the command line always uses the defaults.
export function installer({root=ROOT,owner=0,uid=process.getuid?.(),at=()=>{},bootId=bootIdOf,alive=isAlive,log=console.log}={}){
  async function trusted(path,kind){
    const s=await lstat(path);
    check(s.uid===owner&&(s.mode&0o022)===0&&(kind==="dir"?s.isDirectory():s.isFile()),"update-untrusted-path");
    return s;
  }
  async function bytes(path,max,ownedByRoot=false){
    const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      const s=await f.stat();
      check(s.isFile()&&s.size<=max&&(!ownedByRoot||(s.uid===owner&&(s.mode&0o022)===0)),"update-input");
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
  const exists=async path=>{try{await lstat(path);return true;}catch(e){if(e.code==="ENOENT")return false;throw e;}};
  async function policyOf(){
    await trusted(dirname(root),"dir");await trusted(root,"dir");await trusted(join(root,"releases"),"dir");
    const p=JSON.parse(await bytes(join(root,"policy.json"),4096,true));
    check(p&&Object.keys(p).sort().join(",")==="channel,minimumSequence"&&["pilot","stable"].includes(p.channel)&&Number.isSafeInteger(p.minimumSequence)&&p.minimumSequence>=1,"update-policy");
    return p;
  }
  const statePath=()=>join(root,"state.json");
  const stateOf=async policy=>validateState(JSON.parse(await bytes(statePath(),4096,true)),policy);
  const releasePath=p=>join(root,"releases",p.sequence+"-"+p.digest);
  // A release directory is trusted only if it holds exactly the files of the signed manifest whose
  // digest the state (or the bundle being installed) names, each with its size and SHA-256, owned
  // by root and not writable by others, with no links or extra entries. A directory from before
  // manifests were kept is checked for its structure only (integrity "unrecorded").
  async function verifyRelease(dir,pointer,expected){
    await trusted(dir,"dir");
    if(!expected&&!(await exists(join(dir,RELEASE_MANIFEST)))){
      await trusted(join(dir,"src"),"dir");await trusted(join(dir,"src/main.mjs"),"file");
      return "unrecorded";
    }
    const kept=JSON.parse(await bytes(join(dir,RELEASE_MANIFEST),131072,true));
    check(keys(kept,["manifest","signature"])&&typeof kept.manifest==="string"&&sha256(Buffer.from(kept.manifest,"utf8"))===pointer.digest,"update-release-manifest");
    if(expected)check(kept.manifest===expected.manifest&&kept.signature===expected.signature,"update-release-manifest");
    const m=JSON.parse(kept.manifest);
    check(Array.isArray(m.files)&&m.files.every(f=>keys(f,["path","size","sha256"])&&allowedPath(f.path)&&Number.isSafeInteger(f.size)&&hex(f.sha256)),"update-release-manifest");
    const files=new Map(m.files.map(f=>[f.path,f]));
    const dirs=new Set([""]);
    for(const f of m.files){let d=dirname(f.path);while(d!=="."){dirs.add(d);d=dirname(d);}}
    const seen=new Set();
    async function walk(rel){
      for(const e of await readdir(join(dir,rel),{withFileTypes:true})){
        const path=rel?rel+"/"+e.name:e.name,full=join(dir,path);
        if(path===RELEASE_MANIFEST)continue;
        if(e.isDirectory()){check(dirs.has(path),"update-release-extra-entry");await trusted(full,"dir");await walk(path);continue;}
        const f=files.get(path);
        check(e.isFile()&&f,"update-release-extra-entry");
        await trusted(full,"file");
        const b=await bytes(full,f.size,true);
        check(b.length===f.size&&sha256(b)===f.sha256,"update-release-file-integrity");
        seen.add(path);
      }
    }
    await walk("");
    check(seen.size===files.size,"update-release-missing-file");
    return "verified";
  }
  async function checkPointer(p){
    check(p,"update-no-active-release");
    const dir=releasePath(p);await verifyRelease(dir,p);
    return dir;
  }
  async function replaceState(s){
    const tmp=join(root,".state-"+randomBytes(12).toString("hex"));
    try{
      await writeNew(tmp,JSON.stringify(s)+"\n");
      at("state-temp");
      await rename(tmp,statePath());await syncDir(root);
    }finally{await rm(tmp,{force:true});}
  }
  async function stage(release,signed,pointer){
    const parent=join(root,"releases");
    const tmp=await mkdtemp(join(parent,".stage-"));
    try{
      // mkdtemp may be 0700. Release is executable/readable by the unprivileged service.
      const f=await open(tmp,constants.O_RDONLY|constants.O_DIRECTORY);
      try{await f.chmod(0o755);}finally{await f.close();}
      const dirs=new Set([tmp]);
      let first=true;
      for(const [path,body] of release.files){
        const target=join(tmp,path),dir=dirname(target);
        await mkdir(dir,{recursive:true,mode:0o755});
        let d=dir;while(d!==tmp){dirs.add(d);d=dirname(d);}
        await writeNew(target,body);
        if(first){first=false;at("staging");}
      }
      await writeNew(join(tmp,RELEASE_MANIFEST),JSON.stringify(signed)+"\n");
      for(const dir of [...dirs].sort((a,b)=>b.length-a.length)){
        const handle=await open(dir,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
        try{await handle.chmod(0o755);await handle.sync();}finally{await handle.close();}
      }
      await rename(tmp,releasePath(pointer));await syncDir(parent);
    }finally{await rm(tmp,{recursive:true,force:true});}
  }
  const lockPath=()=>join(root,".update-lock");
  async function withLock(fn){
    const lock=lockPath();
    // Fail closed on contention or after an interrupted update; `recover` clears a dead one.
    try{await mkdir(lock,{mode:0o700});}catch(e){
      check(e.code!=="EEXIST","update-locked","Another update may be running, or one was interrupted. If none is running: install.mjs recover --no-installer-running");
      throw e;
    }
    try{
      await writeNew(join(lock,"owner.json"),JSON.stringify({pid:process.pid,bootId:bootId(),startedAt:new Date().toISOString()})+"\n");
      at("locked");
      return await fn();
    }finally{await rm(lock,{recursive:true,force:true});}
  }
  async function run(args){
    const [action,input,approval]=args;
    check(["init","verify","install","rollback","recover","status","active-path"].includes(action),"update-action");
    const policy=await policyOf();
    if(action==="status"||action==="active-path"){
      check(args.length===1,"update-arguments");
      const s=await stateOf(policy);
      if(action==="status")log(JSON.stringify(s));
      else log(await checkPointer(s.active));
      return;
    }
    check(uid===0||uid===owner&&root!==ROOT,"update-root-required");
    if(action==="init"){
      check(args.length===2&&input==="--new-install","update-init-approval");
      await withLock(async()=>{
        // Never silently reconstruct or reset the high-water mark.
        await writeNew(statePath(),JSON.stringify({format:1,channel:policy.channel,highWater:policy.minimumSequence-1,active:null,previous:null})+"\n");
        await syncDir(root);
      });return;
    }
    if(action==="rollback"){
      check(args.length===2&&input==="--services-stopped","update-stop-approval");
      await withLock(async()=>{
        const next=rollbackState(await stateOf(policy),policy);
        await checkPointer(next.active);await replaceState(next);
      });return;
    }
    if(action==="recover"){
      // The operator states no installer is running; a lock whose installer is still alive in this
      // boot is refused all the same. Only temporary files are removed: release directories that the
      // state does not name are listed for the operator, never deleted.
      check(args.length===2&&input==="--no-installer-running","update-recover-approval");
      const lock=lockPath();
      if(await exists(lock)){
        let holder=null;
        try{holder=JSON.parse(await bytes(join(lock,"owner.json"),1024,true));}catch{holder=null;}
        check(!(holder&&Number.isSafeInteger(holder.pid)&&holder.bootId===bootId()&&alive(holder.pid)),"update-installer-running","The update lock belongs to an installer that is still running; wait for it to finish.");
        await rm(lock,{recursive:true,force:true});
      }
      await withLock(async()=>{
        const removed={staging:0,stateTemp:0};
        for(const e of await readdir(join(root,"releases"),{withFileTypes:true}))
          if(e.name.startsWith(".stage-")){await rm(join(root,"releases",e.name),{recursive:true,force:true});removed.staging++;}
        for(const e of await readdir(root,{withFileTypes:true}))
          if(e.name.startsWith(".state-")&&e.isFile()){await rm(join(root,e.name),{force:true});removed.stateTemp++;}
        await syncDir(join(root,"releases"));await syncDir(root);
        const s=await stateOf(policy);
        const named=new Set([s.active,s.previous].filter(Boolean).map(p=>p.sequence+"-"+p.digest));
        const unreferenced=(await readdir(join(root,"releases"))).filter(n=>!n.startsWith(".")&&!named.has(n)).sort();
        log(JSON.stringify({lockCleared:true,removed,unreferencedReleases:unreferenced}));
      });return;
    }
    check(typeof input==="string"&&(action==="verify"?args.length===2:args.length===3&&approval==="--services-stopped"),"update-arguments");
    const load=async()=>{
      const bundle=JSON.parse(await bytes(input,MAX_BUNDLE));
      const release=verifyBundle(bundle,await bytes(join(root,"release-public.pem"),16384,true),policy);
      return {release,signed:{manifest:bundle.manifest,signature:bundle.signature}};
    };
    if(action==="verify"){
      const {release}=await load();
      nextState(await stateOf(policy),release,policy);
      log(JSON.stringify({sequence:release.manifest.sequence,version:release.manifest.version,channel:release.manifest.channel,digest:release.digest}));return;
    }
    await withLock(async()=>{
      const s=await stateOf(policy),{release,signed}=await load();
      const pointer={sequence:release.manifest.sequence,digest:release.digest};
      // The same release already recorded (an install interrupted after recording): nothing to do.
      if(s.active&&s.active.sequence===pointer.sequence&&s.active.digest===pointer.digest){
        await verifyRelease(releasePath(pointer),pointer,signed);
        log("Release already installed and active; nothing changed.");return;
      }
      const next=nextState(s,release,policy);
      // The active release must still be there; its integrity is checked again before any rollback to it.
      if(s.active)await trusted(releasePath(s.active),"dir");
      const dest=releasePath(next.active);
      if(await exists(dest)){
        // Staged by an install interrupted before recording. Reused only if it is exactly this release.
        try{await verifyRelease(dest,next.active,signed);}catch{
          check(false,"update-staged-release-mismatch","A directory for this release exists but does not match its signed manifest: "+dest+". It is not active or previous (see status); remove it after inspection and install again.");
        }
        log("Reusing the release staged by an interrupted install, verified against the signed manifest.");
      }else await stage(release,signed,next.active);
      at("staged");
      await replaceState(next); // one durable pointer + high-water update
      at("recorded");
      log("Release installed; operator must validate and restart approved services.");
    });
  }
  return {run,verifyRelease,releasePath};
}
export const main=(args=process.argv.slice(2),options)=>installer(options).run(args);
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{
  console.error("MySenam Edge update refused or interrupted"+(typeof e?.message==="string"&&/^update-[a-z-]+$/.test(e.message)?" ("+e.message+")":"")+"; inspect trusted local state before retry. No input contents printed.");
  if(typeof e?.hint==="string")console.error(e.hint);
  process.exitCode=1;
});
