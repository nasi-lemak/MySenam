import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { assert, origin, jsonClient, snapshot, desiredLights, CLOUD_CLOCK_SKEW_MS } from "./core.mjs";
import { prepare } from "./config.mjs";
import { wizard, writeNewConfig, commission } from "./commission.mjs";

export async function main(args = process.argv.slice(2)) {
  assert(args.length === 2 && ["init", "check"].includes(args[0]), "usage");
  assert(/^ms_o_[A-Za-z0-9_-]{32}$/.test(process.env.MYSENAM_IOT_KEY ?? ""), "occupancy-key-required");
  const [action, path] = args;
  if (action === "init") {
    assert(process.stdin.isTTY && process.stdout.isTTY, "interactive-terminal-required");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const raw = await wizard({
        ask: prompt => rl.question(prompt),
        show: text => console.log(text),
        normalizeOrigin: raw => origin(raw),
        getVenue: base => jsonClient(base, process.env.MYSENAM_IOT_KEY, fetch, { maxClockSkewMs: CLOUD_CLOCK_SKEW_MS })("/api/v1/venue"),
        validate: raw => prepare(raw),
      });
      await writeNewConfig(path, raw);
      console.log("New private configuration saved. Run check next; no automation enabled.");
    } finally { rl.close(); }
  } else {
    const raw = JSON.parse(await readFile(path, "utf8"));
    const { config, adapter } = prepare(raw);
    const cloud = jsonClient(config.cloud, config.key, fetch, { maxClockSkewMs: CLOUD_CLOCK_SKEW_MS });
    const report = await commission({
      // The checker reports incomplete linked mappings individually; it cannot actuate.
      config, readVenue: () => cloud("/api/v1/venue"), readSnapshot: now => snapshot(cloud, {
        ...config, outputs: config.outputs.map(o => ({ ...o, autoOff: false, hvac: undefined })),
      }, now),
      desiredLights, read: id => adapter.read(id),
    });
    // Only bounded fixed state and configured circuit identifiers, no raw exceptions.
    console.log(JSON.stringify(report, null, 2));
    console.log("Read-only check. No relay commands or heartbeat sent. A passing check is not approval to apply.");
    console.log("On site: verify physical mapping, independent safety controls and manual override in both positions; repeat check, restore override, and observe a full dry-run booking cycle.");
    if (!report.readyForDryRun) process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Setup/check failed or cancelled. Verify the trusted origin, occupancy key, local credential environment, mapping and private destination (init never overwrites). No credentials printed.");
    process.exitCode = 1;
  });
}
