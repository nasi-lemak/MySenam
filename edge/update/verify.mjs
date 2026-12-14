// Trusted installer helpers: keep this module outside the replaceable release.
import { createHash, createPublicKey, verify } from "node:crypto";
const check=(v,msg)=>{if(!v)throw Error(msg)};
const seq=v=>Number.isSafeInteger(v)&&v>=1;
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const stamp=v=>{
  check(typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v),"update-time");
  const n=Date.parse(v);check(Number.isFinite(n)&&new Date(n).toISOString()===v,"update-time");return n;
};
const keys=(o,expected)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===expected.split(",").sort().join(",");
export const MAX_BYTES=16*1024*1024;
export const MAX_BUNDLE=24*1024*1024;
export function allowedPath(p){
  return typeof p==="string"&&p.length<=160&&(
    p==="package.json"||p==="package-lock.json"||
    /^src\/(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*\.mjs$/.test(p)||
    /^signage\/[a-z0-9][a-z0-9_-]*\.(?:html|css|js)$/.test(p));
}
export function sha256(bytes){return createHash("sha256").update(bytes).digest("hex")}
function decode(v,max){
  check(typeof v==="string"&&v.length<=Math.ceil(max/3)*4&&/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(v),"update-base64");
  const b=Buffer.from(v,"base64");check(b.length<=max&&b.toString("base64")===v,"update-base64");return b;
}
export function manifestOf(text,policy,now){
  check(typeof text==="string"&&Buffer.byteLength(text)<=65536,"update-manifest-size");
  const m=JSON.parse(text);
  check(keys(m,"product,format,channel,sequence,version,issuedAt,expiresAt,files")&&m.product==="mysenam-edge"&&m.format===1,"update-manifest");
  check(["pilot","stable"].includes(policy.channel)&&m.channel===policy.channel&&seq(m.sequence)&&typeof m.version==="string"&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(m.version),"update-release");
  const issued=stamp(m.issuedAt),expires=stamp(m.expiresAt);
  check(Number.isFinite(now)&&issued<=now&&now<expires&&expires-issued<=30*86400000,"update-expired-or-future");
  check(Array.isArray(m.files)&&m.files.length>=2&&m.files.length<=128,"update-files");
  const paths=new Set();let total=0;
  for(const f of m.files){
    check(keys(f,"path,size,sha256")&&allowedPath(f.path)&&!paths.has(f.path)&&Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=MAX_BYTES&&hex(f.sha256),"update-file");
    paths.add(f.path);total+=f.size;check(total<=MAX_BYTES,"update-size");
  }
  check(paths.has("src/main.mjs")&&paths.has("package.json"),"update-required-files");
  return m;
}
export function verifyBundle(bundle,publicPem,policy,now=Date.now()){
  check(keys(bundle,"manifest,signature,files")&&typeof bundle.manifest==="string"&&Buffer.byteLength(bundle.manifest)<=65536,"update-bundle");
  const key=createPublicKey(publicPem);
  check(key.asymmetricKeyType==="ed25519","update-key-type");
  const sig=decode(bundle.signature,64);
  check(sig.length===64&&verify(null,Buffer.from(bundle.manifest,"utf8"),key,sig),"update-signature");
  const manifest=manifestOf(bundle.manifest,policy,now);
  check(bundle.files&&typeof bundle.files==="object"&&!Array.isArray(bundle.files)&&Object.keys(bundle.files).length===manifest.files.length,"update-file-set");
  const files=new Map();
  for(const f of manifest.files){
    check(Object.hasOwn(bundle.files,f.path),"update-missing-file");
    const b=decode(bundle.files[f.path],f.size);
    check(b.length===f.size&&sha256(b)===f.sha256,"update-file-integrity");
    files.set(f.path,b);
  }
  const pkg=JSON.parse(files.get("package.json").toString("utf8"));
  check(pkg.name==="@mysenam/edge"&&pkg.type==="module"&&pkg.version===manifest.version&&!pkg.dependencies&&!pkg.optionalDependencies,"update-package");
  return {manifest,files,digest:sha256(Buffer.from(bundle.manifest,"utf8"))};
}
export function validateState(s,policy){
  check(keys(s,"format,channel,highWater,active,previous")&&s.format===1&&s.channel===policy.channel&&Number.isSafeInteger(s.highWater)&&s.highWater>=policy.minimumSequence-1,"update-state");
  const pointer=p=>p===null||(keys(p,"sequence,digest")&&seq(p.sequence)&&p.sequence<=s.highWater&&hex(p.digest));
  check(pointer(s.active)&&pointer(s.previous)&&(!s.previous||s.active)&&(!s.previous||s.previous.sequence!==s.active.sequence),"update-pointer");
  return s;
}
export function nextState(s,release,policy){
  validateState(s,policy);
  const n=release.manifest.sequence;
  check(seq(n)&&n>=policy.minimumSequence&&n>s.highWater&&hex(release.digest)&&release.manifest.channel===policy.channel,"update-downgrade-or-replay");
  return {format:1,channel:s.channel,highWater:n,active:{sequence:n,digest:release.digest},previous:s.active};
}
export function rollbackState(s,policy){
  validateState(s,policy);check(s.previous,"update-no-rollback");
  return {...s,active:s.previous,previous:null}; // high-water never goes backwards
}
