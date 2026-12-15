import { assert, integer } from "../core.mjs";
import { runTool } from "../run-tool.mjs";

export function shellyOrigin(raw) {
  const u = new URL(raw);
  const p = u.hostname.split(".").map(Number);
  const privateIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname) && p.every((n) => integer(n, 0, 255)) &&
    (p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168));
  assert(privateIp && ["http:", "https:"].includes(u.protocol) && !u.username && !u.password &&
    !u.search && !u.hash && u.pathname === "/", "shelly-private-origin-required");
  return u.origin;
}
export function shellyRequest(base, password, run = runTool) {
  assert(typeof password === "string" && password.length > 0 && password.length <= 256 &&
    !/[\x00-\x1f\x7f]/.test(password), "shelly-password-required");
  return async (method, params = {}) => {
    assert(["Shelly.GetDeviceInfo", "Switch.GetStatus", "Switch.Set", "Input.GetStatus"].includes(method), "shelly-method-refused");
    // Curl handles RFC7616 SHA-256 Digest; the password travels via stdin, never argv.
    const input = "user = " + JSON.stringify("admin:" + password) + "\n";
    const raw = await run("curl", ["--disable", "--config", "-", "--digest", "--silent",
      "--fail", "--noproxy", "*", "--proto", "=http,https", "--connect-timeout", "2",
      "--max-time", "4", "--header", "Content-Type: application/json",
      "--data", JSON.stringify(params), base + "/rpc/" + method], { input, timeout: 4500 });
    const value = JSON.parse(raw);
    assert(value && typeof value === "object" && !Array.isArray(value), "shelly-invalid-response");
    return value;
  };
}
export function shelly(request, deviceId) {
  async function identity() {
    const info = await request("Shelly.GetDeviceInfo");
    assert(info.id === deviceId && integer(info.gen, 2, 4) && info.auth_en === true, "shelly-identity-or-auth");
  }
  return {
    async read(target) {
      assert(target && ["switch", "input"].includes(target.kind) && integer(target.channel, 0, 31), "shelly-channel");
      await identity();
      const result = await request(target.kind === "switch" ? "Switch.GetStatus" : "Input.GetStatus", { id: target.channel });
      const state = target.kind === "switch" ? result.output : result.state;
      assert(result.id === target.channel && typeof state === "boolean", "shelly-unknown-state");
      return state;
    },
    async set(target, on, fresh = () => true) {
      assert(target?.kind === "switch" && integer(target.channel, 0, 31) && typeof on === "boolean", "shelly-invalid-command");
      // Recheck identity before any write, including direct adapter calls.
      await identity();
      assert(fresh(), "stale-snapshot");
      const result = await request("Switch.Set", { id: target.channel, on });
      assert(typeof result.was_on === "boolean", "shelly-unconfirmed-command");
      return "acknowledged";
    },
  };
}
