import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { assert, controller, jsonClient } from "./core.mjs";
import { prepare } from "./config.mjs";

export async function main(args = process.argv.slice(2)) {
  assert(args[0] && args.slice(1).every((arg) => ["--apply", "--hvac-apply", "--once"].includes(arg)), "usage: node edge/src/main.mjs CONFIG [--apply [--hvac-apply]] [--once]");
  const { config, adapter } = prepare(JSON.parse(await readFile(args[0], "utf8")));
  const dryRun = !args.includes("--apply");
  const hvacApply = args.includes("--hvac-apply");
  assert(!hvacApply || !dryRun, "hvac-requires-apply");
  const cloud = jsonClient(config.cloud, config.key);
  let report;
  const tick = controller({ config, cloud, adapter, dryRun, hvacApply, onHealth: value => { report = value; } });
  let stop = false;
  const halt = () => { stop = true; };
  process.once("SIGTERM", halt);
  process.once("SIGINT", halt);
  console.log(dryRun ? "MySenam Edge: dry-run (no commands)" : hvacApply ? "MySenam Edge: apply (lights and approved HVAC demand)" : "MySenam Edge: apply (lights; HVAC dry-run)");
  try {
    do {
      const ok = await tick();
      console.log(ok ? "edge cycle completed" : "edge cycle degraded");
      if (config.reportHealth && report) {
        try { await cloud("/api/v1/edge/heartbeat", { version: "0.8.0", mode: dryRun ? "dry_run" : "apply", pollSeconds: config.pollSeconds, ...report }); }
        catch { console.log("edge health report not accepted; check registration/network"); }
      }
      if (args.includes("--once")) { if (!ok) process.exitCode = 1; break; }
      if (!stop) await sleep(config.pollSeconds * 1000);
    } while (!stop);
  } finally {
    process.removeListener("SIGTERM", halt);
    process.removeListener("SIGINT", halt);
  }
}
export function reportFailure() {
  console.error("MySenam Edge configuration or startup failed; check the documented requirements. No credentials printed.");
  process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(reportFailure);
