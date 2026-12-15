import { readFile, stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { assert, controller, jsonClient, CLOUD_CLOCK_SKEW_MS } from "./core.mjs";
import { prepare } from "./config.mjs";
import { checkStateDir, holdStore, offlineSchedule } from "./local-state.mjs";

const VERSION = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;

// The configuration decides which circuits are switched. It must not be writable by anybody but its
// owner, and in apply mode not owned by the account the service runs as (which could then rewrite
// it); apply mode does not run as root.
export async function checkConfigFile(path, { apply, uid = process.getuid?.() } = {}) {
  const info = await stat(path);
  assert(info.isFile() && (info.mode & 0o022) === 0, "config-writable-by-others");
  if (!apply || uid === undefined) return;
  assert(uid !== 0, "apply-as-root-refused");
  assert(info.uid !== uid, "config-writable-by-service");
}

// Local state (ADR 0107): where sessions in progress are remembered across a restart, and the
// optional on-only offline schedule is cached. Apply mode with any automatic off needs it.
export async function localState(config, { apply, uid = process.getuid?.() } = {}) {
  const dir = config.stateDir;
  const needs = apply && config.outputs.some(o => o.autoOff);
  assert(dir !== undefined || (!needs && !config.offlineSchedule), "edge-state-dir-required");
  if (dir === undefined) return { holds: null, offline: null };
  await checkStateDir(dir, uid);
  const holds = holdStore({ dir, venueId: config.venueId, outputs: config.outputs.map(o => o.entity) });
  const offline = config.offlineSchedule ? offlineSchedule({ dir, venueId: config.venueId, outputs: config.outputs,
    settings: config.offlineSchedule, key: config.key, leadMs: () => config.leadMinutes * 60000 }) : null;
  return { holds, offline };
}

// One client per key and job (ADR 0106): occupancy reads with the occupancy key; the heartbeat with the health key
// (the gateway's own, or a registered venue-wide occupancy key: config.mjs cloudKeys). No client sends another's key.
export function cloudClients(config, fetcher = fetch) {
  const cloud = jsonClient(config.cloud, config.key, fetcher, { maxClockSkewMs: CLOUD_CLOCK_SKEW_MS });
  const health = config.healthKey ? jsonClient(config.cloud, config.healthKey, fetcher, { maxClockSkewMs: CLOUD_CLOCK_SKEW_MS }) : null;
  return { cloud, health };
}

export async function main(args = process.argv.slice(2)) {
  assert(args[0] && args.slice(1).every((arg) => ["--apply", "--hvac-apply", "--once"].includes(arg)), "usage: node edge/src/main.mjs CONFIG [--apply [--hvac-apply]] [--once]");
  const dryRun = !args.includes("--apply");
  const hvacApply = args.includes("--hvac-apply");
  assert(!hvacApply || !dryRun, "hvac-requires-apply");
  await checkConfigFile(args[0], { apply: !dryRun });
  const { config, adapter } = prepare(JSON.parse(await readFile(args[0], "utf8")));
  const { cloud, health } = cloudClients(config);
  const { holds, offline } = await localState(config, { apply: !dryRun });
  let report;
  const tick = controller({ config, cloud, adapter, dryRun, hvacApply, holds, offline, onHealth: value => { report = value; } });
  let stop = false;
  const halt = () => { stop = true; };
  process.once("SIGTERM", halt);
  process.once("SIGINT", halt);
  console.log(dryRun ? "MySenam Edge: dry-run (no commands)" : hvacApply ? "MySenam Edge: apply (lights and approved HVAC demand)" : "MySenam Edge: apply (lights; HVAC dry-run)");
  console.log(holds ? "Sessions in progress are remembered across restarts" : "Sessions in progress are remembered in memory only (no state directory)");
  if (offline) console.log("Offline on-only schedule: " + config.offlineSchedule.outputs.length + " approved lighting output(s), cached sessions used for at most " + config.offlineSchedule.maxAgeMs / 60000 + " minutes; never switches off");
  try {
    do {
      const ok = await tick();
      console.log(ok ? "edge cycle completed" : "edge cycle degraded");
      if (health && report) {
        try { await health("/api/v1/edge/heartbeat", { version: VERSION, mode: dryRun ? "dry_run" : "apply", pollSeconds: config.pollSeconds, ...report }); }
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
