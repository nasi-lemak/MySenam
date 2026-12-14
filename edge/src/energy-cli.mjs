import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { assert, origin, jsonClient } from "./core.mjs";
import { shellyOrigin, shellyRequest } from "./adapters/shelly.mjs";
import { energyConfig, energyTracker, haEnergy, shellyEnergy, energyCycle } from "./energy.mjs";

export function prepareEnergy(raw, env = process.env, {fetcher = fetch, run, now = Date.now} = {}) {
  const config = energyConfig(raw), readers = new Map();
  const maxAge = config.pollSeconds * 3000;
  for (const m of config.meters) {
    const token = env[m.secretEnv];
    assert(typeof token === "string" && token.length > 0 && !/[\x00-\x1f\x7f]/.test(token), "energy-secret-required");
    if (m.kind === "home-assistant") {
      const request = jsonClient(origin(m.url,true),token,fetcher);
      readers.set(m.id,async () => {
        const result = await request("/api/states/" + m.sensor);
        return haEnergy(result,m.sensor,now(),maxAge);
      });
    } else {
      const request = shellyRequest(shellyOrigin(m.url),token,run);
      readers.set(m.id,async () => {
        const info = await request("Shelly.GetDeviceInfo");
        assert(info.id === m.deviceId && Number.isInteger(info.gen) && info.gen >= 2 && info.gen <= 4 && info.auth_en === true,"energy-shelly-identity");
        const result = await request("Switch.GetStatus",{id:m.channel});
        return shellyEnergy(result,m.channel,now());
      });
    }
  }
  return {config,readers};
}
export async function main(args = process.argv.slice(2)) {
  assert(args.length === 1 || (args.length === 2 && args[1] === "--once"),"usage: node edge/src/energy-cli.mjs CONFIG [--once]");
  const {config,readers} = prepareEnergy(JSON.parse(await readFile(args[0],"utf8")));
  const tracker = energyTracker(config.pollSeconds * 3000);
  const controller = new AbortController();
  const halt = () => controller.abort();
  process.once("SIGINT",halt);
  process.once("SIGTERM",halt);
  const emit = row => new Promise((resolve,reject) => process.stdout.write(JSON.stringify(row)+"\n",err => err ? reject(err) : resolve()));
  try {
    do {
      const ok = await energyCycle(config,readers,tracker,emit);
      if (args.includes("--once")) { if (!ok) process.exitCode = 1; break; }
      if (!controller.signal.aborted) await sleep(config.pollSeconds*1000,undefined,{signal:controller.signal}).catch(e => { if (e.name !== "AbortError") throw e; });
    } while (!controller.signal.aborted);
  } finally {
    process.removeListener("SIGINT",halt);
    process.removeListener("SIGTERM",halt);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => {
  console.error("MySenam Edge energy collector failed; check configuration and output sink. No credentials printed.");
  process.exitCode = 1;
});
