import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

// The venue-side Edge packages are separate Node programs with their own tests, written for
// Node's test runner rather than vitest. This runs them as the repository's suite runs everything
// else, so `npm test` and the release check cover them: each package must pass in full.
function nodeTests(dir: string) {
  const cwd = path.resolve(import.meta.dirname, "..", dir);
  const files = readdirSync(path.join(cwd, "tests")).filter(f => f.endsWith(".test.mjs")).map(f => path.join("tests", f));
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files], {
    cwd, encoding: "utf8", timeout: 120_000, env: { PATH: process.env.PATH ?? "", LANG: "C" } as unknown as NodeJS.ProcessEnv,
  });
  const count = (name: string) => Number(run.stdout.match(new RegExp(`^# ${name} (\\d+)$`, "m"))?.[1] ?? NaN);
  return { files, status: run.status, pass: count("pass"), fail: count("fail"), skipped: count("skipped"), output: run.stdout.slice(-4000) };
}

describe("the Edge packages' own tests", () => {
  for (const dir of ["edge", "edge/access"])
    it(`${dir} passes every test under node --test`, () => {
      const result = nodeTests(dir);
      expect(result.files.length).toBeGreaterThan(0);
      expect({ status: result.status, fail: result.fail, skipped: result.skipped }, result.output).toEqual({ status: 0, fail: 0, skipped: 0 });
      expect(result.pass).toBeGreaterThan(0);
    });
});
