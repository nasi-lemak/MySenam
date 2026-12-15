import { assert, entityPattern, overridePattern } from "../core.mjs";

export function homeAssistant(request) {
  return {
    async read(entity) {
      assert(entityPattern.test(entity) || overridePattern.test(entity), "invalid-entity");
      const result = await request("/api/states/" + entity);
      assert(result?.entity_id === entity && ["on", "off"].includes(result.state), "unknown-device-state");
      return result.state === "on";
    },
    async set(entity, on, fresh = () => true) {
      assert(entityPattern.test(entity) && typeof on === "boolean", "invalid-light-command");
      assert(fresh(), "stale-snapshot");
      await request("/api/services/" + entity.split(".")[0] + "/turn_" + (on ? "on" : "off"), { entity_id: entity });
      return "acknowledged"; // Home Assistant accepted the service call; the scheduler reads state back
    },
  };
}
