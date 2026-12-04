#!/usr/bin/env node
/**
 * Run by `mysenam-deploy` in the new release folder: unpacks the build the release verification tested, if one was
 * published for this commit (ADR 0094).
 *
 *   exit 0  the tested build is in .next
 *   exit 3  none was published for this commit: build here
 *   exit 1  one was published but is refused (other code, damaged, another Node): nothing unpacked, do not deploy
 */
import { ROOT } from "./lib/source.mjs";
import { fetchBuild } from "./lib/tested-build.mjs";

try {
  const got = fetchBuild(ROOT);
  if (got.status === "none") {
    console.log(`   No tested build was published for ${got.commit.slice(0, 12)}.`);
    process.exit(3);
  }
  const m = got.manifest;
  console.log(`   The tested build: made from ${String(m.builtFrom).slice(0, 12)} on ${m.builtAt.slice(0, 10)}, ${(m.bytes / 1_048_576).toFixed(1)} MB, checksum and code checked.`);
} catch (err) {
  console.error(`The published build was refused: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
