#!/usr/bin/env node
/**
 * Publishes the build a release verification tested, for `mysenam-deploy` to fetch (ADR 0094).
 *
 *   node scripts/publish-build.mjs
 *
 * Run at the release record's commit, once it is pushed. It needs `node scripts/verify.mjs check` to say VERIFIED for
 * this commit, and the report's packed build, unchanged; it pushes that build to `claude/build-<this commit>` and
 * prints the deploy command. It builds nothing and changes nothing else.
 */
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./lib/source.mjs";
import { BUILD_FILE, MANIFEST_FILE, buildBranch, buildDigest, publishBuild } from "./lib/tested-build.mjs";

const fail = (why) => {
  console.error(`Not published: ${why}.`);
  process.exit(1);
};

const check = spawnSync(process.execPath, [path.join(ROOT, "scripts", "verify.mjs"), "check"], { cwd: ROOT, encoding: "utf8" });
process.stdout.write(check.stdout);
if (check.status !== 0) fail("the release verification does not cover this commit");
const reportPath = /^VERIFIED: (\S+)/m.exec(check.stdout)?.[1];
if (!reportPath) fail("could not tell which report verified it");
const report = JSON.parse(fs.readFileSync(path.join(ROOT, reportPath), "utf8"));
const packed = report.build;
if (!packed) fail(`${reportPath} has no packed build (it was made before releases packed theirs: run the release again)`);
const packDir = path.join(ROOT, path.dirname(packed.file));
const data = fs.readFileSync(path.join(ROOT, packed.file));
if (crypto.createHash("sha256").update(data).digest("hex") !== packed.sha256) fail(`${packed.file} has changed since the run packed it`);
const manifest = JSON.parse(fs.readFileSync(path.join(packDir, MANIFEST_FILE), "utf8"));
if (manifest.sha256 !== packed.sha256) fail("the manifest beside the package is not the run's");
if (path.basename(packed.file) !== BUILD_FILE) fail(`unexpected package name ${packed.file}`);
const digest = buildDigest(ROOT);
if (digest !== packed.buildDigest) fail("this commit's code is not the code the run built");

const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const gitConfig = (key) => {
  try {
    return execFileSync("git", ["config", key], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};
const identity = { name: gitConfig("user.name") || "MySenam release", email: gitConfig("user.email") || "release@mysenam.invalid" };
const remote = execFileSync("git", ["remote", "get-url", "origin"], { cwd: ROOT, encoding: "utf8" }).trim();
const message = `Build of ${commit.slice(0, 12)}, tested by the release verification of ${String(report.commit).slice(0, 12)}\n\nsha256 ${packed.sha256}\nbuild digest ${packed.buildDigest}\nreport ${reportPath}\n`;

let branch = null;
for (let attempt = 1; attempt <= 4 && !branch; attempt++) {
  try {
    branch = publishBuild({ packDir, commit, remote, identity, message });
  } catch {
    // Not err.message: it repeats the git command, remote URL and all, which can hold a credential.
    if (attempt === 4) fail(`the push to ${buildBranch(commit)} failed (git's message is above)`);
    const wait = 2 ** attempt;
    console.log(`  push failed; trying again in ${wait} s`);
    execFileSync("sleep", [String(wait)]);
  }
}
console.log(`\nPublished ${branch}: ${(packed.bytes / 1_048_576).toFixed(1)} MB, sha256 ${packed.sha256}`);
console.log(`Deploy with:  mysenam-deploy ${commit}`);
