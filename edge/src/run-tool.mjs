import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

// Fixed binaries/argv only; no shell, no inherited cloud or hardware credentials,
// no child stderr in logs. Bound output and execution time.
export async function runTool(program, args, { input = "", configDir, timeout = 4000, fresh = () => true } = {}) {
  if (program === "mosquitto_pub" || program === "mosquitto_sub") {
    // Mosquitto config can otherwise introduce retained commands, persistent sessions,
    // extra topics, or remote hosts. Only local ACL credentials are accepted.
    const file = join(configDir, program);
    const info = await stat(file);
    if (!info.isFile() || (info.mode & 0o027) !== 0 || info.size > 4096) throw new Error("mqtt-config-permissions");
    const lines = (await readFile(file, "utf8")).split(/\r?\n/).filter((line) => line.trim() && !line.startsWith("#"));
    if (lines.length !== 2 || !lines.some((line) => /^-u [^\s]+$/.test(line)) || !lines.some((line) => /^-P [^\s]+$/.test(line))) throw new Error("mqtt-config-credentials-only");
  }
  if (!fresh()) throw new Error("stale-snapshot");
  return new Promise((resolve, reject) => {
    const env = { PATH: "/usr/bin:/bin", LANG: "C", HOME: "/nonexistent",
      XDG_CONFIG_HOME: configDir ?? "/nonexistent" };
    const child = spawn(program, args, { env, stdio: ["pipe", "pipe", "ignore"], shell: false });
    let data = Buffer.alloc(0), finished = false;
    const finish = (error, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) { child.kill("SIGKILL"); reject(new Error(error)); }
      else resolve(value);
    };
    const timer = setTimeout(() => finish("local-tool-timeout"), timeout);
    child.on("error", () => finish("local-tool-unavailable"));
    child.stdin.on("error", () => finish("local-tool-input"));
    child.stdout.on("data", (chunk) => {
      if (data.length + chunk.length > 65536) { finish("local-tool-output-limit"); return; }
      data = Buffer.concat([data, chunk]);
    });
    child.on("close", (code) => code === 0 ? finish(null, data.toString("utf8")) : finish("local-tool-failed"));
    child.stdin.end(input);
  });
}
