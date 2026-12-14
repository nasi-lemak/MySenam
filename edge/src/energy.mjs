// Metering is observational. No control methods, inferred runtime, or billing.
import { assert, integer } from "./core.mjs";
const idPattern = /^[a-z][a-z0-9_-]{0,47}$/;
const sensorPattern = /^sensor\.[a-z0-9_]{1,80}$/;
const finite = (v, min, max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const record = v => v && typeof v === "object" && !Array.isArray(v);
export function energyConfig(raw) {
  assert(record(raw) && raw.version === 1 && integer(raw.venueId,1,2147483647), "energy-config");
  const pollSeconds = raw.pollSeconds ?? 60;
  assert(integer(pollSeconds,30,300) && Array.isArray(raw.meters) && raw.meters.length > 0 && raw.meters.length <= 16, "energy-poll-or-meters");
  const ids = new Set(), physical = new Set();
  const meters = raw.meters.map(m => {
    assert(record(m) && typeof m.id === "string" && idPattern.test(m.id) && !ids.has(m.id), "energy-meter-id");
    ids.add(m.id);
    assert(["venue","court","shared","equipment"].includes(m.scope) && finite(m.maxKw,0.01,10000), "energy-scope-or-capacity");
    assert(Array.isArray(m.courtIds) && m.courtIds.length <= 64 && m.courtIds.every(n => integer(n,1,2147483647)) && new Set(m.courtIds).size === m.courtIds.length, "energy-court-ids");
    assert(m.scope === "venue" ? m.courtIds.length === 0 : m.scope === "court" ? m.courtIds.length === 1 : m.scope === "shared" ? m.courtIds.length >= 2 : true, "energy-scope-mapping");
    assert(m.importOnlyConfirmed === true, "energy-import-counter-approval");
    assert(typeof m.url === "string" && typeof m.secretEnv === "string" && /^MYSENAM_EDGE_[A-Z0-9_]+$/.test(m.secretEnv), "energy-endpoint");
    const u = new URL(m.url);
    let key;
    if (m.kind === "home-assistant") {
      assert(typeof m.sensor === "string" && sensorPattern.test(m.sensor), "energy-ha-sensor");
      key = "ha:" + u.origin + ":" + m.sensor;
    } else if (m.kind === "shelly-switch") {
      assert(typeof m.deviceId === "string" && /^shelly[a-z0-9-]+$/.test(m.deviceId) && integer(m.channel,0,31), "energy-shelly-channel");
      key = "shelly:" + u.hostname + ":" + m.channel;
    } else throw Error("energy-kind");
    assert(!physical.has(key), "duplicate-energy-source");
    physical.add(key);
    return { ...m, courtIds: [...m.courtIds] };
  });
  return { venueId:raw.venueId, pollSeconds, meters };
}
export function normalizeEnergy(value, unit) {
  assert(["Wh","kWh","MWh"].includes(unit) && finite(value,0,1e15), "energy-unit-or-value");
  const kWh = value * ({Wh:0.001,kWh:1,MWh:1000}[unit]);
  assert(finite(kWh,0,1e12), "energy-range");
  return kWh;
}
export function haEnergy(value, sensor, now, maxAgeMs) {
  assert(value?.entity_id === sensor && value.attributes?.device_class === "energy" &&
    ["total","total_increasing"].includes(value.attributes.state_class) &&
    typeof value.state === "string" && /^\d+(?:\.\d+)?$/.test(value.state), "energy-ha-invalid");
  const at = Date.parse(value.last_reported ?? value.last_updated);
  assert(Number.isFinite(at) && at <= now && now-at <= maxAgeMs, "energy-ha-stale");
  return { totalKWh:normalizeEnergy(Number(value.state),value.attributes.unit_of_measurement), sourceAt:at };
}
export function shellyEnergy(value, channel, now) {
  assert(value?.id === channel && (!value.errors || (Array.isArray(value.errors) && value.errors.length === 0)), "energy-shelly-invalid");
  const totalKWh = normalizeEnergy(value.aenergy?.total,"Wh");
  return { totalKWh, sourceAt:now, ...(finite(value.apower,0,1e7) ? { powerW:value.apower } : {}) };
}
// Samples are never interpolated across restart, errors, counter resets or gaps.
// Zero is a valid measured increment; null denotes no usable interval.
export function energyTracker(maxGapMs) {
  assert(finite(maxGapMs,1000,3600000),"energy-gap");
  const prior = new Map();
  return {
    fail(id) { prior.delete(id); },
    observe(m, reading) {
      const {totalKWh,sourceAt,powerW} = reading;
      assert(finite(totalKWh,0,1e12) && finite(sourceAt,0,8.64e15), "energy-reading");
      const previous = prior.get(m.id);
      const base = { totalKWh, ...(finite(powerW,0,1e7) ? {powerW} : {}), sourceAt:new Date(sourceAt).toISOString(), interval:null };
      if (previous && sourceAt <= previous.sourceAt) {
        // Do not advance baseline on duplicate or backwards source timestamp.
        if (sourceAt < previous.sourceAt || totalKWh !== previous.totalKWh) prior.delete(m.id);
        return {...base,quality:"non_advancing_source"};
      }
      prior.set(m.id,{totalKWh,sourceAt});
      if (!previous) return {...base,quality:"baseline"};
      const elapsed = sourceAt-previous.sourceAt;
      if (elapsed > maxGapMs) return {...base,quality:"gap"};
      const delta = totalKWh-previous.totalKWh;
      if (delta < 0) return {...base,quality:"counter_reset"};
      // Small tolerance for register resolution; not a tariff or revenue-grade check.
      if (delta > m.maxKw * elapsed / 3600000 * 1.1 + 0.001) {
        prior.delete(m.id);
        return {...base,quality:"implausible_delta"};
      }
      return {...base,quality:"measured",interval:{from:new Date(previous.sourceAt).toISOString(),to:base.sourceAt,kWh:delta}};
    }
  };
}
export async function energyCycle(config, readers, tracker, emit, now = Date.now) {
  let ok = true;
  for (const m of config.meters) {
    const envelope = {schema:1,venueId:config.venueId,meterId:m.id,scope:m.scope,courtIds:m.courtIds};
    let result;
    try {
      const reading = await readers.get(m.id)();
      result = tracker.observe(m,reading);
    } catch {
      tracker.fail(m.id);
      result = {quality:"unavailable",interval:null};
      ok = false;
    }
    await emit({...envelope,observedAt:new Date(now()).toISOString(),...result});
  }
  return ok;
}
