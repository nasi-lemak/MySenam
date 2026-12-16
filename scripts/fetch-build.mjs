#!/usr/bin/env node
/**
 * Run by `mysenam-deploy` in the new release folder: unpacks the build the release verification tested, if one was
 * published for this commit (ADR 0094); on staging only, failing that, the commit's untested preview (ADR 0117).
 *
 *   exit 0  the tested build is in .next
 *   exit 3  none was published for this commit (or only a preview, and previews are not allowed here): build here
 *   exit 4  an UNTESTED preview build is in .next: only when MYSENAM_PREVIEW_BUILDS=allowed
 *   exit 1  one was published but is refused (other code, damaged, another Node, a preview on the tested branch):
 *           nothing unpacked, do not deploy
 *
 * Previews are allowed only when the environment says `MYSENAM_PREVIEW_BUILDS=allowed`, which `mysenam-deploy` sets
 * only on an install whose settings say `MYSENAM_SYNTHETIC_DATA=on`. Without it, as from a deploy script installed
 * before previews existed, a preview is ignored.
 */
import { ROOT } from "./lib/source.mjs";
import { fetchBuild } from "./lib/tested-build.mjs";

const allowPreview = process.env.MYSENAM_PREVIEW_BUILDS === "allowed";

try {
  const got = fetchBuild(ROOT, { allowPreview });
  if (got.status === "none") {
    console.log(`   No tested build was published for ${got.commit.slice(0, 12)}${allowPreview ? ", and no preview" : ""}.`);
    process.exit(3);
  }
  const m = got.manifest;
  const what = `made from ${String(m.builtFrom).slice(0, 12)} on ${m.builtAt.slice(0, 10)}, ${(m.bytes / 1_048_576).toFixed(1)} MB, checksum and code checked`;
  if (got.status === "preview") {
    console.log(`   An UNTESTED preview build: ${what}. No release verification covers it.`);
    process.exit(4);
  }
  console.log(`   The tested build: ${what}.`);
} catch (err) {
  console.error(`The published build was refused: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
