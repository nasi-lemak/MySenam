import { writeFile } from "node:fs/promises";

const validId = id => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const need = (ok, message) => { if (!ok) throw new Error(message); };
const name = /^[a-z][a-z0-9_-]{0,47}$/;
const envName = /^MYSENAM_EDGE_[A-Z0-9_]+$/;
const plain = text => String(text ?? "").replace(/[\p{C}]/gu, "").slice(0, 100);

export function venueOf(response, expectedId) {
  const venue = response?.venue;
  need(validId(expectedId) && venue?.id === expectedId && Array.isArray(venue.courts), "venue-mismatch");
  const seen = new Set();
  for (const court of venue.courts) {
    need(validId(court?.id) && !seen.has(court.id) && Array.isArray(court.sharesFloorWith) &&
      court.sharesFloorWith.every(validId), "invalid-court-list");
    seen.add(court.id);
  }
  return venue;
}

export function courtSelection(venue, input) {
  const ids = input.split(",").map(x => x.trim());
  need(ids.length > 0 && ids.every(x => /^[1-9]\d*$/.test(x)), "court-ids-required");
  const result = [...new Set(ids.map(Number))];
  need(result.every(id => validId(id) && venue.courts.some(c => c.id === id && !c.entry)), "court-not-eligible");
  return result;
}

export function missingLinks(venue, ids) {
  return [...new Set(venue.courts.filter(c => ids.includes(c.id)).flatMap(c => c.sharesFloorWith))]
    .filter(id => !ids.includes(id)).sort((a, b) => a - b);
}

export async function wizard({ ask, show, getVenue, normalizeOrigin, validate }) {
  const answer = async (label, fallback) => {
    const value = (await ask(label + (fallback === undefined ? "" : " [" + fallback + "]") + ": ")).trim();
    return value || (fallback ?? "");
  };
  const choice = async (label, values, fallback) => {
    const value = await answer(label, fallback);
    need(values.includes(value), "invalid-choice");
    return value;
  };
  const numeric = async (label, min, max, fallback) => {
    const value = await answer(label, fallback === undefined ? undefined : String(fallback));
    need(/^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= min && Number(value) <= max, "invalid-number");
    return Number(value);
  };
  const identifier = async (label, fallback) => {
    const value = await answer(label, fallback);
    need(name.test(value), "invalid-identifier");
    return value;
  };
  const secretRef = async (fallback) => {
    const value = await answer("Environment variable NAME (not its value)", fallback);
    need(envName.test(value), "invalid-secret-reference");
    return value;
  };

  const mappingValues = async () => {
    const kind = await choice("JSON value type (boolean/bit/text)", ["boolean", "bit", "text"], "boolean");
    if (kind === "boolean") {
      const on = await choice("On value (true/false)", ["true", "false"], "true") === "true";
      return { on, off: !on };
    }
    if (kind === "bit") {
      const on = await numeric("On value (0/1)", 0, 1, 1);
      return { on, off: 1 - on };
    }
    return { on: await answer("Exact on string"), off: await answer("Exact off string") };
  };
  const readMapping = async label => ({
    path: await answer(label + " GET path"), field: await answer(label + " JSON field (dot-separated if nested)"),
    ...await mappingValues(),
  });

  show("Setup is local and read-only. Do not enter passwords or API keys at these prompts.");
  const mysenamUrl = normalizeOrigin(await answer("Trusted MySenam HTTPS origin"));
  show("The occupancy key will be sent to " + mysenamUrl + " only.");
  need(await choice("Confirm this is your trusted installation (yes/no)", ["yes", "no"], "no") === "yes", "cancelled");
  const venueId = await numeric("Expected venue ID", 1, 2147483647);
  const venue = venueOf(await getVenue(mysenamUrl), venueId);
  show("Verified venue: " + plain(venue.name) + " (#" + venueId + ")");
  for (const c of venue.courts) {
    show("#" + c.id + " " + plain(c.name) + (c.entry ? " (walk-in, unsupported)" : "") +
      (c.sharesFloorWith.length ? " linked: " + c.sharesFloorWith.join(",") : ""));
  }
  const adapters = [], outputs = [];
  do {
    need(adapters.length < 32, "too-many-adapters");
    const kind = await choice("Adapter (shelly/mqtt/modbus-tcp/http-rest/bacnet-ip/home-assistant)", ["shelly", "mqtt", "modbus-tcp", "http-rest", "bacnet-ip", "home-assistant"]);
    const id = await identifier("Adapter ID", "adapter-" + (adapters.length + 1));
    need(!adapters.some(a => a.id === id), "duplicate-adapter");
    let adapter;
    if (kind === "shelly") {
      adapter = { id, kind, url: await answer("Known private Shelly origin"), deviceId: await answer("Expected Shelly device ID from its label or trusted local UI"),
        passwordEnv: await secretRef("MYSENAM_EDGE_SHELLY_" + (adapters.length + 1)) };
    } else if (kind === "bacnet-ip") {
      show("BACnet/IP is unauthenticated. Only BMS-owned non-commandable demand values, not direct equipment outputs, are supported.");
      need(await choice("Confirm isolated network and BMS engineer-approved demand mapping (yes/no)", ["yes", "no"], "no") === "yes", "cancelled");
      adapter = { id, kind, host: await answer("Known private IPv4 address"), port: await numeric("BACnet UDP port", 1, 65535, 47808),
        deviceInstance: await numeric("Expected BACnet device instance", 0, 4194302), isolatedNetwork: true, bmsDemandOnly: true, timeoutMs: 1000 };
    } else if (kind === "http-rest") {
      need(await choice("Confirm approved isolated lighting API (yes/no)", ["yes", "no"], "no") === "yes", "cancelled");
      const url = await answer("Known private IPv4 HTTP(S) origin");
      const auth = await choice("Authentication (bearer/none; bearer requires trusted HTTPS)", ["bearer", "none"], "bearer");
      adapter = { id, kind, url, auth, isolatedNetwork: true, identityPath: await answer("Device identity GET path"),
        identityField: await answer("Device ID JSON field"), deviceId: await answer("Expected device ID"), timeoutMs: 2000 };
      if (auth === "bearer") adapter.tokenEnv = await secretRef("MYSENAM_EDGE_REST_" + (adapters.length + 1));
    } else if (kind === "modbus-tcp") {
      show("Traditional Modbus TCP has no authentication or encryption. Use a dedicated isolated IoT network and an approved controller.");
      need(await choice("Confirm this is an isolated authorised lighting network (yes/no)", ["yes", "no"], "no") === "yes", "cancelled");
      adapter = { id, kind, host: await answer("Known private IPv4 address"), port: await numeric("TCP port", 1, 65535, 502),
        unitId: await numeric("Unit ID (1–247 or 255)", 1, 255), isolatedNetwork: true, timeoutMs: 1500 };
    } else if (kind === "mqtt") {
      adapter = { id, kind, port: await numeric("Loopback broker port", 1, 65535, 1883),
        configDir: await answer("Protected Mosquitto client config directory", "/etc/mysenam-edge/mqtt") };
    } else {
      adapter = { id, kind, url: await answer("Known Home Assistant origin", "http://127.0.0.1:8123"),
        tokenEnv: await secretRef("MYSENAM_EDGE_HA_" + (adapters.length + 1)) };
    }
    adapters.push(adapter);
    do {
      need(outputs.length < 64, "too-many-outputs");
      const outputId = await identifier("Opaque circuit or cooling zone ID", "circuit-" + (outputs.length + 1));
      need(!outputs.some(o => o.id === outputId), "duplicate-circuit");
      const courtIds = courtSelection(venue, await answer("Court IDs served by this physical circuit (comma separated)"));
      const links = missingLinks(venue, courtIds);
      if (links.length) {
        show("Review additional linked court IDs: " + links.join(",") + ". They are not automatically mapped.");
        need(await choice("Have you reviewed this physical mapping (yes/no)", ["yes", "no"], "no") === "yes", "cancelled");
      }
      let output, override, hvac;
      if (kind === "shelly") {
        output = await numeric("Switch channel", 0, 31);
        override = await numeric("Independent maintained override input channel", 0, 31);
      } else if (kind === "bacnet-ip") {
        const service = await choice("BMS demand use (lighting/hvac)", ["lighting", "hvac"], "lighting");
        if (service === "hvac") {
          need(await choice("BMS engineer approves dedicated cooling demand, protection and loss-of-supervision policy (yes/no)", ["yes", "no"], "no") === "yes", "cancelled");
          hvac = { bmsApproved: true, preCoolMinutes: await numeric("Pre-cool minutes", 0, 120, 30),
            postCoolMinutes: await numeric("Post-cool minutes", 0, 60, 10), minOnMinutes: await numeric("Minimum accepted demand on minutes", 5, 120, 10),
            minOffMinutes: await numeric("Minimum accepted demand off minutes", 5, 120, 5) };
        }
        output = { demandInstance: await numeric("Non-commandable " + service + " demand Binary Value instance", 0, 4194302),
          feedbackInstance: await numeric(service === "hvac" ? "Independent BMS accepted-demand Binary Input instance (not compressor state)" : "Independent actual-state Binary Input instance", 0, 4194302) };
        override = await numeric("Maintained override Binary Input instance", 0, 4194302);
      } else if (kind === "http-rest") {
        output = { state: await readMapping("Actual lighting state"), command: {
          path: await answer("Explicit lighting command path"), method: await choice("Command method (PUT/POST)", ["PUT", "POST"], "PUT"),
          field: await answer("Top-level command JSON field"), ...await mappingValues(),
        } };
        override = await readMapping("Independent maintained override");
      } else if (kind === "modbus-tcp") {
        output = { coil: await numeric("Zero-based lighting coil address", 0, 65535),
          feedbackInput: await numeric("Zero-based independent feedback discrete input", 0, 65535) };
        override = await numeric("Zero-based maintained override discrete input", 0, 65535);
      } else if (kind === "mqtt") {
        output = { stateTopic: await answer("Live actual state topic"), commandTopic: await answer("Explicit command topic"),
          format: await choice("Payload (plain/json-state)", ["plain", "json-state"], "plain") };
        override = await answer("Live manual override topic (plain ON/OFF)");
      } else {
        output = await answer("Ordinary light/switch entity");
        override = await answer("Manual override input_boolean entity");
      }
      outputs.push({ id: outputId, adapter: id, output, override, courtIds, autoOff: false, ...(hvac ? { hvac } : {}) });
    } while (outputs.length < 64 && await choice("Add another circuit on this adapter (yes/no)", ["yes", "no"], "no") === "yes");
  } while (adapters.length < 32 && outputs.length < 64 && await choice("Add another adapter (yes/no)", ["yes", "no"], "no") === "yes");
  // ADR 0106: a gateway made under Gateways has a key per job; a venue-wide occupancy key is the older, broad form.
  const credentials = await choice("MySenam keys: this gateway's own, made under Gateways, or the venue's venue-wide occupancy key (gateway/venue-wide)",
    ["gateway", "venue-wide"], "gateway");
  const reportHealth = await choice(credentials === "gateway"
    ? "Enable optional monitoring (needs the gateway's health key in MYSENAM_HEALTH_KEY) (yes/no)"
    : "Enable optional monitoring (the occupancy key must be registered in MySenam, or a gateway's health key in MYSENAM_HEALTH_KEY) (yes/no)",
  ["yes", "no"], "no") === "yes";
  const config = { version: 2, venueId, mysenamUrl, credentials, reportHealth, pollSeconds: 30, leadMinutes: 5, tailMinutes: 10, adapters, outputs };
  validate(config); // Same validation as the service; no hardware writes.
  show("All automatic-off flags are disabled. No service will be started.");
  need(await choice("Save approved lighting/HVAC demand configuration (yes/no)", ["yes", "no"], "no") === "yes", "cancelled");
  return config;
}

// Exclusive create; neither a previous configuration nor a symlink can be overwritten.
export async function writeNewConfig(path, config) {
  await writeFile(path, JSON.stringify(config, null, 2) + "\n", { flag: "wx", mode: 0o600 });
}

// A separate read-only check; never uses an adapter's set function, never sends heartbeat.
export async function commission({ config, readVenue, readSnapshot, desiredLights, read, clock = Date.now }) {
  const report = { snapshot: "unavailable", circuits: [], readyForDryRun: false };
  let venue, desired;
  try {
    venue = venueOf(await readVenue(), config.venueId);
    const started = clock();
    const snapshot = await readSnapshot(started);
    const now = clock();
    need(now >= started && now - started <= 20000, "stale-snapshot");
    desired = desiredLights(snapshot, config, now);
    report.snapshot = "ok";
  } catch { return report; }
  for (const o of desired) {
    const result = { id: o.entity, demand: o.on, actual: null, override: null, missingLinkedCourts: [], status: "fault" };
    try {
      need(o.courtIds.every(id => venue.courts.some(c => c.id === id && !c.entry)), "court-not-eligible");
      result.missingLinkedCourts = missingLinks(venue, o.courtIds);
      // Read both, even when override is on; do not exercise actuators.
      const override = await read(o.override);
      const actual = await read(o.entity);
      need(typeof actual === "boolean" && typeof override === "boolean", "unknown-state");
      result.override = override;
      result.actual = actual;
      result.status = (o.autoOff || o.hvac) && result.missingLinkedCourts.length ? "fault" : "checked";
    } catch { /* Only fixed state is reported; raw exception may contain credentials. */ }
    report.circuits.push(result);
  }
  report.readyForDryRun = report.circuits.length > 0 && report.circuits.every(c => c.status === "checked");
  return report;
}
