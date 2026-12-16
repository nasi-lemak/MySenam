#!/usr/bin/env node
/**
 * Publishes an UNTESTED build of this commit for a staging server to deploy within minutes (ADR 0117).
 *
 *   npm run preview
 *
 * At a clean checkout whose commit is on origin (the server fetches the commit itself): runs `npm run build`, packs
 * `.next` with its manifest marked `kind: "preview"`, pushes it to `claude/preview-<commit>`, deletes the older
 * `claude/preview-…` branches on origin but the newest three, and prints the deploy command. It never writes to
 * `claude/build-…`, which holds only builds a release verification tested, and runs no tests: a preview is not a
 * release check. `mysenam-deploy` uses it only on an install whose settings say `MYSENAM_SYNTHETIC_DATA=on`; production
 * ignores it and builds the commit itself.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "./lib/source.mjs";
import { PREVIEWS_KEPT, buildDigest, commitOnRemote, packBuild, previewBranch, prunePreviews, publishPreview } from "./lib/tested-build.mjs";

const fail = (why) => {
  console.error(`Not published: ${why}.`);
  process.exit(1);
};
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

if (!buildDigest(ROOT)) fail("the tree has uncommitted or untracked changes: a preview is of one commit, so commit first");
const commit = git("rev-parse", "HEAD");
const short = commit.slice(0, 12);
// The URL is used, never printed: it may carry a credential.
const remote = git("remote", "get-url", "origin");
let onOrigin = false;
try {
  onOrigin = commitOnRemote(ROOT, remote, commit);
} catch {
  fail("could not list origin's branches");
}
if (!onOrigin) fail(`${short} is on no branch of origin: push it first, so the server can fetch it`);

console.log(`== Building ${short} (npm run build)`);
const built = spawnSync("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit" });
if (built.status !== 0) fail("the build failed");
if (!buildDigest(ROOT)) fail("the build changed files git tracks or does not ignore, so it is not of the commit");

const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "mysenam-preview-"));
try {
  const nextVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", "next", "package.json"), "utf8")).version;
  const manifest = packBuild(ROOT, packDir, { builtFrom: commit, nextVersion, kind: "preview" });
  const gitConfig = (key) => {
    try {
      return git("config", key);
    } catch {
      return "";
    }
  };
  const identity = { name: gitConfig("user.name") || "MySenam preview", email: gitConfig("user.email") || "preview@mysenam.invalid" };
  const message = `UNTESTED preview build of ${short}, for staging only\n\nsha256 ${manifest.sha256}\nbuild digest ${manifest.buildDigest}\n`;

  let branch = null;
  for (let attempt = 1; attempt <= 4 && !branch; attempt++) {
    try {
      branch = publishPreview({ packDir, commit, remote, identity, message });
    } catch {
      if (attempt === 4) {
        fs.rmSync(packDir, { recursive: true, force: true });
        fail(`the push to ${previewBranch(commit)} failed (git's message is above)`);
      }
      const wait = 2 ** attempt;
      console.log(`  push failed; trying again in ${wait} s`);
      execFileSync("sleep", [String(wait)]);
    }
  }
  console.log(`\nPublished ${branch}: ${(manifest.bytes / 1_048_576).toFixed(1)} MB, sha256 ${manifest.sha256}`);

  try {
    const deleted = prunePreviews({ remote, current: branch });
    console.log(deleted.length ? `Deleted ${deleted.length} older preview(s), keeping the newest ${PREVIEWS_KEPT}: ${deleted.join(", ")}` : "No older previews to delete.");
  } catch {
    console.log(`Could not delete the older previews (this session may not delete branches): delete old claude/preview-… branches on GitHub, keeping the newest ${PREVIEWS_KEPT}.`);
  }
} finally {
  fs.rmSync(packDir, { recursive: true, force: true });
}

console.log(`\nDeploy it (staging only, untested):  mysenam-deploy ${commit}`);
console.log("A server whose settings do not say MYSENAM_SYNTHETIC_DATA=on (production) ignores it and builds the commit itself.");
