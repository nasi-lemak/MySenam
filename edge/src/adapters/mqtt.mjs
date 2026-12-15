import { assert, integer } from "../core.mjs";
import { runTool } from "../run-tool.mjs";

export function topicOf(value) {
  assert(typeof value === "string" && value.length <= 200 && /^[A-Za-z0-9_/-]+$/.test(value) &&
    !value.startsWith("/") && !value.endsWith("/") && !value.includes("//"), "mqtt-exact-topic-required");
  return value;
}
export function mqttOutput(raw) {
  assert(raw && ["plain", "json-state"].includes(raw.format ?? "plain"), "mqtt-payload-format");
  const stateTopic = topicOf(raw.stateTopic), commandTopic = topicOf(raw.commandTopic);
  assert(stateTopic !== commandTopic, "mqtt-state-command-must-differ");
  return { kind: "output", stateTopic, commandTopic, format: raw.format ?? "plain" };
}
export function mqttAdapter({ port = 1883, configDir }, run = runTool) {
  assert(integer(port, 1, 65535) && typeof configDir === "string" &&
    /^\/[A-Za-z0-9_./-]+$/.test(configDir) && !configDir.split("/").includes(".."), "mqtt-local-config-required");
  const args = ["-h", "127.0.0.1", "-p", String(port), "-V", "mqttv5", "-q", "1", "-x", "0"];
  return {
    async read(target) {
      const topic = topicOf(target.stateTopic);
      // Ignore old retained state, including retained publications while subscribed.
      // Requires a live periodic non-retained state feed; silence means unknown.
      const raw = await run("mosquitto_sub", [...args, "-t", topic, "-R",
        "--retain-as-published", "-C", "1", "-W", "2"],
      { configDir, timeout: 3000 });
      const value = target.format === "json-state" ? JSON.parse(raw).state : raw.trim();
      assert(value === "ON" || value === "OFF", "mqtt-unknown-state");
      return value === "ON";
    },
    async set(target, on, fresh = () => true) {
      assert(target.kind === "output" && typeof on === "boolean", "mqtt-invalid-command");
      const value = on ? "ON" : "OFF";
      const payload = target.format === "json-state" ? JSON.stringify({ state: value }) : value;
      // QoS 1 acknowledges the broker only; core separately reads live state.
      // No retained command, clean session, short MQTT 5 expiry.
      assert(fresh(), "stale-snapshot");
      await run("mosquitto_pub", [...args, "-t", topicOf(target.commandTopic), "-m", payload,
        "-D", "publish", "message-expiry-interval", "3"], { configDir, timeout: 3500, fresh });
      return "acknowledged"; // by the broker (QoS 1), not by the device
    },
  };
}
