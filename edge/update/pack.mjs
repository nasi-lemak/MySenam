// Run only in a trusted release build environment. Never on a venue gateway.
import {readFile,readdir,lstat,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {createPrivateKey,sign} from "node:crypto";
import {allowedPath,manifestOf,sha256,MAX_BYTES,MAX_BUNDLE,verifyBundle} from "./verify.mjs";
import {createPublicKey} from "node:crypto";
const [source,keyPath,channel,sequence,expiresAt,output,...extra]=process.argv.slice(2);
if(!source||!keyPath||!output||extra.length)throw Error("usage: node pack.mjs EDGE_DIR PRIVATE_KEY.pem CHANNEL SEQUENCE EXPIRES_ISO_UTC OUTPUT.json");
const files={};const entries=[];let size=0;
async function add(path){
 if(!allowedPath(path))throw Error("release-path");
 const s=await lstat(join(source,path));
 if(!s.isFile()||s.size>MAX_BYTES||entries.length>=128||size+s.size>MAX_BYTES)throw Error("release-file");
 const bytes=await readFile(join(source,path));
 if(bytes.length!==s.size)throw Error("release-changed");
 size+=bytes.length;entries.push({path,size:bytes.length,sha256:sha256(bytes)});files[path]=bytes.toString("base64");
}
async function walk(path){
 if(!(await lstat(join(source,path))).isDirectory())throw Error("release-directory");
 for(const e of await readdir(join(source,path),{withFileTypes:true})){
   const next=path+"/"+e.name;
   if(e.isDirectory())await walk(next);
   else if(e.isFile())await add(next);
   else throw Error("release-special-file");
 }
}
await add("package.json");await add("package-lock.json");await walk("src");await walk("signage");
entries.sort((a,b)=>a.path.localeCompare(b.path,"en"));
const pkg=JSON.parse(Buffer.from(files["package.json"],"base64"));
const now=Date.now(),policy={channel,minimumSequence:1};
const manifest=JSON.stringify({product:"mysenam-edge",format:1,channel,sequence:Number(sequence),version:pkg.version,issuedAt:new Date(now).toISOString(),expiresAt,files:entries});
manifestOf(manifest,policy,now);
const key=createPrivateKey(await readFile(keyPath));
if(key.asymmetricKeyType!=="ed25519")throw Error("release-key");
const bundle={manifest,signature:sign(null,Buffer.from(manifest),key).toString("base64"),files};
verifyBundle(bundle,createPublicKey(key).export({type:"spki",format:"pem"}),policy,now);
const json=JSON.stringify(bundle);
if(Buffer.byteLength(json)>MAX_BUNDLE)throw Error("release-size");
await writeFile(output,json,{flag:"wx",mode:0o644});
