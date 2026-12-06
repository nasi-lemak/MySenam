import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * deploy/digitalocean/reset-staging.sh (docs/operations/deployment.md#staging-before-a-release): it wipes only an
 * install that says it holds invented data, and never prints the database password. The system commands it runs are
 * stand-ins that write down how they were called.
 */
const SCRIPT = path.join(__dirname, "..", "deploy", "digitalocean", "reset-staging.sh");
const PASSWORD = "s3cret-db-password-not-to-print";

function run(env: string, args: string[] = ["--yes"], input = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reset-staging-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const log = path.join(dir, "calls.log");
  for (const name of ["systemctl", "runuser", "curl"]) {
    fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\nexit 0\n`, { mode: 0o755 });
  }
  const envFile = path.join(dir, "env");
  fs.writeFileSync(envFile, env);
  const res = spawnSync("bash", [SCRIPT, ...args], {
    input,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MYSENAM_ENV_FILE: envFile },
  });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : [];
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...res, calls };
}

const STAGING = `MYSENAM_URL=https://staging.example.my\nDATABASE_URL=postgres://mysenam:${PASSWORD}@127.0.0.1:5432/mysenam\nMYSENAM_SYNTHETIC_DATA=on\n`;
const asRoot = typeof process.getuid === "function" && process.getuid() === 0;

describe.runIf(asRoot)("mysenam-reset-staging", () => {
  it("refuses an install that does not say it holds invented data, touching nothing", () => {
    for (const env of [STAGING.replace("MYSENAM_SYNTHETIC_DATA=on\n", ""), STAGING.replace("=on", "=off"), STAGING.replace("MYSENAM_SYNTHETIC_DATA=on", "#MYSENAM_SYNTHETIC_DATA=on")]) {
      const r = run(env);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("Refused");
      expect(r.calls).toEqual([]);
    }
  });

  it("on a staging install stops the app, makes the database again empty for its owner, and starts it", () => {
    const r = run(STAGING);
    expect(r.status).toBe(0);
    expect(r.calls).toEqual([
      "systemctl stop mysenam",
      "runuser -u postgres -- dropdb --if-exists --force mysenam",
      "runuser -u postgres -- createdb -O mysenam mysenam",
      "systemctl start mysenam",
      "curl -fsS -o /dev/null http://127.0.0.1:3000/api/health",
    ]);
    expect(r.stdout + r.stderr).not.toContain(PASSWORD);
  });

  it("without --yes, goes on only when the site's address is typed", () => {
    const wrong = run(STAGING, [], "book.example.my\n");
    expect(wrong.status).toBe(1);
    expect(wrong.calls).toEqual([]);
    const right = run(STAGING, [], "staging.example.my\n");
    expect(right.status).toBe(0);
    expect(right.calls[0]).toBe("systemctl stop mysenam");
    expect(right.stdout + right.stderr).not.toContain(PASSWORD);
  });
});
