import { readFile, stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { assert } from "./core.mjs";
import { energyCostReport } from "./energy-cost.mjs";
async function boundedFile(path,limit) {
  const s=await stat(path);
  assert(s.isFile()&&s.size<=limit,"cost-file-size");
  const data=await readFile(path);
  assert(data.length<=limit,"cost-file-size");
  return data.toString("utf8");
}
export async function main(args=process.argv.slice(2)) {
  assert(args.length===2,"usage: node edge/src/energy-cost-cli.mjs REPORT.json READINGS.ndjson");
  const raw=JSON.parse(await boundedFile(args[0],8*1024*1024));
  const observations=(await boundedFile(args[1],128*1024*1024)).split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s));
  process.stdout.write(JSON.stringify(energyCostReport(raw,observations),null,2)+"\n");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{
  console.error("Energy cost report rejected; check meter mapping, booking snapshot, tariffs and input files. No input contents printed.");
  process.exitCode=1;
});
