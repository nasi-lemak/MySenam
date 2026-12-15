import { assert, integer, origin, configOf, jsonClient, entityPattern, overridePattern, hvacPolicy, readBackDelays } from "./core.mjs";
import { offlineScheduleConfig } from "./local-state.mjs";
import { homeAssistant } from "./adapters/home-assistant.mjs";
import { shelly, shellyOrigin, shellyRequest } from "./adapters/shelly.mjs";
import { mqttAdapter, mqttOutput, topicOf } from "./adapters/mqtt.mjs";
import { modbusAdapter, modbusOutput, bitTarget } from "./adapters/modbus.mjs";
import { restAdapter, restOutput } from "./adapters/rest.mjs";
import { bacnetAdapter, bacnetOutput } from "./adapters/bacnet.mjs";
import { runTool } from "./run-tool.mjs";

const name = /^[a-z][a-z0-9_-]{0,47}$/;
// Read-back settling by adapter (B179). Home Assistant and MQTT report a device's new state a moment
// after the command, so by default they are read again after 1 s and 2 s more; the others answer
// from the device or its independent feedback at once, and settle only if their configuration asks.
const SLOW_READ_BACK = [1000, 2000];
const defaultDelays = kind => (["home-assistant", "mqtt"].includes(kind) ? SLOW_READ_BACK : []);
const confirmationOf = kind => (["modbus-tcp", "bacnet-ip"].includes(kind) ? "independent_feedback" : "device_state");
function stateDirOf(raw, env) {
  const dir = raw?.stateDir ?? env.STATE_DIRECTORY;
  if (dir === undefined) return undefined;
  assert(typeof dir === "string" && /^\/[A-Za-z0-9_./-]{1,200}$/.test(dir) && !dir.split("/").includes(".."), "edge-state-dir");
  return dir;
}
function secret(env, key) {
  assert(typeof key === "string" && /^MYSENAM_EDGE_[A-Z0-9_]+$/.test(key), "edge-secret-env-name");
  const value = env[key];
  assert(typeof value === "string" && value.length > 0 && !/[\x00-\x1f\x7f]/.test(value), "edge-secret-required");
  return value;
}
// Which MySenam keys the service uses (ADR 0106, docs/integrations/external-api.md#gateway-credentials). Both
// forms read occupancy with MYSENAM_IOT_KEY (an ms_o_ key: the gateway's own, for its courts only, or the venue's
// venue-wide one). Health goes with the gateway's own health key (MYSENAM_HEALTH_KEY, ms_h_), which reads nothing;
// without one, with the occupancy key, which MySenam accepts only from a venue-wide key registered for monitoring.
// A gateway's own occupancy key is refused for health, so "gateway" credentials that report health need the
// health key. Each key is sent for its one job only; the entry key is the door client's (access.mjs).
export const CREDENTIALS = ["venue-wide", "gateway"];
export function cloudKeys(raw, env) {
  assert(raw.credentials === undefined || CREDENTIALS.includes(raw.credentials), "edge-credentials");
  const credentials = raw.credentials ?? "venue-wide";
  const occupancy = env.MYSENAM_IOT_KEY ?? "";
  assert(/^ms_o_[A-Za-z0-9_-]{32}$/.test(occupancy), "occupancy-key-required");
  const health = env.MYSENAM_HEALTH_KEY;
  assert(health === undefined || /^ms_h_[A-Za-z0-9_-]{32}$/.test(health), "health-key-format");
  // A health key set where nothing reports would look like monitoring that is not happening.
  assert(health === undefined || raw.reportHealth === true, "health-key-without-report");
  assert(!(credentials === "gateway" && raw.reportHealth === true) || health !== undefined, "health-key-required");
  return { credentials, key: occupancy, healthKey: raw.reportHealth === true ? (health ?? occupancy) : undefined };
}
export function prepare(raw, env = process.env, { fetcher = fetch, run = runTool, modbusConnect } = {}) {
  // Preserve the earlier HA-only config and command during migration.
  if (raw?.version === undefined) {
    const config = configOf(raw, env);
    const ha = homeAssistant(jsonClient(config.ha, config.token, fetcher));
    return { config: { ...config, stateDir: stateDirOf(raw, env) },
      adapter: { ...ha, readBack: () => ({ delaysMs: [...SLOW_READ_BACK], confirmation: "device_state" }) } };
  }
  assert(raw.reportHealth === undefined || typeof raw.reportHealth === "boolean", "edge-health-opt-in");
  assert(raw.version === 2 && integer(raw.venueId, 1, 2147483647), "edge-config-version-or-venue");
  const keys = cloudKeys(raw, env);
  const pollSeconds = raw.pollSeconds ?? 30, leadMinutes = raw.leadMinutes ?? 5, tailMinutes = raw.tailMinutes ?? 10;
  assert(integer(pollSeconds, 15, 300) && integer(leadMinutes, 0, 30) && integer(tailMinutes, 0, 60), "edge-timing");
  assert(Array.isArray(raw.adapters) && raw.adapters.length > 0 && raw.adapters.length <= 32, "edge-adapters-required");
  assert(Array.isArray(raw.outputs) && raw.outputs.length > 0 && raw.outputs.length <= 64, "outputs-required");
  const drivers = new Map(), identities = new Set(), routes = new Map(), endpoints = new Set(), writes = new Set(), reads = new Set();
  const restReadPaths = new Set(), restWritePaths = new Set(), restStates = new Set(), restOverrides = new Map();
  for (const a of raw.adapters) {
    assert(typeof a.id === "string" && name.test(a.id) && !drivers.has(a.id), "duplicate-or-invalid-adapter-id");
    let driver, identity;
    if (a.kind === "home-assistant") {
      const base = origin(a.url, true);
      identity = "ha:" + base;
      driver = homeAssistant(jsonClient(base, secret(env, a.tokenEnv), fetcher));
    } else if (a.kind === "shelly") {
      const base = shellyOrigin(a.url);
      assert(typeof a.deviceId === "string" && /^shelly[a-z0-9-]+$/.test(a.deviceId), "shelly-device-id");
      identity = "shelly:" + base;
      driver = shelly(shellyRequest(base, secret(env, a.passwordEnv), run), a.deviceId);
    } else if (a.kind === "bacnet-ip") {
      driver = bacnetAdapter(a);
      const e = driver.endpoint;
      identity = "bacnet:" + e.host + ":" + e.port;
    } else if (a.kind === "http-rest") {
      driver = restAdapter(a, a.auth === "bearer" ? secret(env, a.tokenEnv) : undefined, fetcher);
      identity = "rest:" + driver.base;
      restReadPaths.add(identity + driver.identityPath.toLowerCase());
    } else if (a.kind === "modbus-tcp") {
      driver = modbusAdapter(a, { connect: modbusConnect });
      const e = driver.endpoint;
      identity = "modbus:" + e.host + ":" + e.port + ":" + e.unitId;
    } else if (a.kind === "mqtt") {
      identity = "mqtt:" + (a.port ?? 1883);
      driver = mqttAdapter(a, run);
    } else throw new Error("unsupported-adapter");
    assert(!identities.has(identity), "duplicate-adapter-endpoint");
    identities.add(identity);
    const readBack = { delaysMs: readBackDelays(a.readBackDelaysMs, defaultDelays(a.kind)), confirmation: confirmationOf(a.kind) };
    drivers.set(a.id, { driver, kind: a.kind, identity, readBack });
  }
  const outputs = raw.outputs.map((o) => {
    assert(typeof o.id === "string" && name.test(o.id) && !routes.has(o.id), "duplicate-or-invalid-output-id");
    assert(Array.isArray(o.courtIds) && o.courtIds.length > 0 && o.courtIds.every((id) => integer(id, 1, 2147483647)), "court-ids-required");
    assert(o.autoOff === undefined || typeof o.autoOff === "boolean", "invalid-auto-off");
    const a = drivers.get(o.adapter);
    assert(a, "missing-adapter");
    const hvac = o.hvac === undefined ? undefined : hvacPolicy(o.hvac, a.kind);
    let target, override, physical, command, state, manual;
    if (a.kind === "home-assistant") {
      assert(entityPattern.test(o.output) && overridePattern.test(o.override), "ha-output-or-override");
      target = o.output; override = o.override; physical = target;
    } else if (a.kind === "shelly") {
      assert(integer(o.output, 0, 31) && integer(o.override, 0, 31), "shelly-channel");
      target = { kind: "switch", channel: o.output }; override = { kind: "input", channel: o.override };
      physical = "switch:" + o.output;
    } else if (a.kind === "bacnet-ip") {
      target = bacnetOutput(o.output, o.override);
      override = target.override;
      physical = "demand:" + target.demand;
      const feedback = a.identity + ":input:" + target.feedback.instance;
      manual = a.identity + ":input:" + override.instance;
      assert(!reads.has(feedback) && !writes.has(feedback) && !writes.has(manual), "bacnet-input-collision");
      writes.add(feedback); reads.add(manual);
    } else if (a.kind === "http-rest") {
      target = restOutput(o.output, o.override);
      override = target.override;
      physical = target.command.path.toLowerCase();
      const commandPath = a.identity + physical;
      const statePath = a.identity + target.state.path.toLowerCase();
      const overridePath = a.identity + override.path.toLowerCase();
      const stateKey = statePath + ":" + target.state.field.toLowerCase();
      const overrideKey = overridePath + ":" + override.field.toLowerCase();
      const identityKey = a.identity + a.driver.identityPath.toLowerCase() + ":" + a.driver.identityField.toLowerCase();
      assert(commandPath !== statePath && commandPath !== overridePath && !restReadPaths.has(commandPath) &&
        !restWritePaths.has(commandPath) && !restWritePaths.has(statePath) && !restWritePaths.has(overridePath) &&
        stateKey !== overrideKey && stateKey !== identityKey && overrideKey !== identityKey &&
        !restStates.has(stateKey) && !restOverrides.has(stateKey) && !restStates.has(overrideKey), "rest-mapping-collision");
      const existingOverride = restOverrides.get(overrideKey);
      assert(!existingOverride || (existingOverride.on === override.on && existingOverride.off === override.off), "rest-override-semantics-conflict");
      restReadPaths.add(statePath); restReadPaths.add(overridePath); restWritePaths.add(commandPath);
      restStates.add(stateKey); restOverrides.set(overrideKey, override);
    } else if (a.kind === "modbus-tcp") {
      target = modbusOutput(o.output);
      override = bitTarget("input", o.override);
      physical = "coil:" + target.address;
      const feedback = a.identity + ":input:" + target.feedbackInput;
      manual = a.identity + ":input:" + override.address;
      assert(feedback !== manual && !reads.has(feedback) && !writes.has(feedback) && !writes.has(manual), "modbus-feedback-override-collision");
      // A feedback channel belongs to one circuit; an override may be shared.
      writes.add(feedback); reads.add(manual);
    } else {
      target = mqttOutput(o.output);
      override = { kind: "override", stateTopic: topicOf(o.override), format: "plain" };
      command = a.identity + ":" + target.commandTopic;
      state = a.identity + ":" + target.stateTopic;
      manual = a.identity + ":" + override.stateTopic;
      assert(state !== manual && command !== manual && !reads.has(command) && !writes.has(state) &&
        !writes.has(manual) && !writes.has(command) && !reads.has(state), "mqtt-topic-collision");
      writes.add(command); reads.add(state); reads.add(manual);
      physical = target.commandTopic;
    }
    const endpoint = a.identity + ":" + physical;
    assert(!endpoints.has(endpoint), "duplicate-physical-output");
    endpoints.add(endpoint);
    // ':' cannot occur in configured IDs, preventing output/override aliasing.
    routes.set(o.id, { driver: a.driver, target, writable: true, readBack: a.readBack });
    routes.set(o.id + ":override", { driver: a.driver, target: override, writable: false });
    return { entity: o.id, override: o.id + ":override", courtIds: [...new Set(o.courtIds)], autoOff: o.autoOff === true, ...(hvac ? { hvac } : {}) };
  });
  const offlineSchedule = offlineScheduleConfig(raw.offlineSchedule, outputs);
  return {
    // The offline schedule is sealed with `key`, the occupancy key, whichever credentials these are (ADR 0107).
    config: { reportHealth: raw.reportHealth === true, venueId: raw.venueId, cloud: origin(raw.mysenamUrl), ...keys,
      pollSeconds, leadMinutes, tailMinutes, outputs, stateDir: stateDirOf(raw, env), ...(offlineSchedule ? { offlineSchedule } : {}) },
    adapter: {
      readBack(id) {
        const r = routes.get(id); assert(r?.writable, "not-a-light-output");
        return { delaysMs: [...r.readBack.delaysMs], confirmation: r.readBack.confirmation };
      },
      async read(id) {
        const r = routes.get(id); assert(r, "unknown-output"); return r.driver.read(r.target);
      },
      async set(id, on, fresh = () => true) {
        const r = routes.get(id); assert(r?.writable && typeof on === "boolean", "not-a-light-output");
        return r.driver.set(r.target, on, fresh);
      },
    },
  };
}
