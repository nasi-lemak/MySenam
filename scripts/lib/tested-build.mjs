/**
 * The build a release verification tested, shipped as it is (ADR 0094).
 *
 * A release run packs its `.next` right after building it, before the browser tests and the acceptance scenarios run
 * against it, and its report names the package and its checksum. `scripts/publish-build.mjs` pushes that package to
 * the branch `claude/build-<commit>` of the deploy commit, beside a manifest. `mysenam-deploy` fetches that branch with
 * the server's deploy key and unpacks the build only if it is of the same code as the commit it is deploying
 * (`fetchBuild`); with none published it builds on the server, as before.
 *
 * "The same code" is the build digest: the commit's tree, file by file, without the release record, so the record's
 * own commit, made after the run, deploys the build the run tested. A checkout with uncommitted changes has none.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** The only files a commit may change after a release was verified: the record of the verification itself. */
export const RECORD_FILES = ["docs/development/testing.md"];
export const BUILD_FILE = "mysenam-build.tar.gz";
export const MANIFEST_FILE = "mysenam-build.json";
export const buildBranch = (commit) => `claude/build-${commit}`;

const git = (root, args, opts = {}) => execFileSync("git", ["-C", root, ...args], { maxBuffer: 512 * 1024 * 1024, ...opts });
const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");

/** The commit's code without the release record, or null when the checkout differs from its commit. */
export function buildDigest(root) {
  const status = git(root, ["status", "--porcelain", "--untracked-files=normal"], { encoding: "utf8" });
  if (status.trim()) return null;
  const entries = git(root, ["ls-tree", "-r", "--full-tree", "-z", "HEAD"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .filter((line) => !RECORD_FILES.includes(line.slice(line.indexOf("\t") + 1)))
    .sort();
  return sha256(entries.join("\0"));
}

/** Packs `<root>/.next` (not its cache) into `outDir`, with its manifest; returns the manifest. */
export function packBuild(root, outDir, { builtFrom, nextVersion }) {
  const digest = buildDigest(root);
  if (!digest) throw new Error("the tree has uncommitted changes: a build is packed only from a commit");
  if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) throw new Error("there is no build in .next");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, BUILD_FILE);
  execFileSync("tar", ["-czf", file, "-C", root, "--exclude=.next/cache", ".next"]);
  const data = fs.readFileSync(file);
  const manifest = {
    schema: 1,
    builtFrom,
    buildDigest: digest,
    node: process.versions.node,
    next: nextVersion ?? null,
    builtAt: new Date().toISOString(),
    sha256: sha256(data),
    bytes: data.length,
  };
  fs.writeFileSync(path.join(outDir, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

/**
 * Pushes a packed build to `claude/build-<commit>` of `remote`: one commit holding the package and its manifest, with
 * no history, so fetching it brings nothing else. `identity` is the commit's author.
 */
export function publishBuild({ packDir, commit, remote, identity, message }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "mysenam-build-"));
  try {
    git(work, ["init", "-q", "-b", "build"]);
    for (const f of [BUILD_FILE, MANIFEST_FILE]) fs.copyFileSync(path.join(packDir, f), path.join(work, f));
    git(work, ["add", BUILD_FILE, MANIFEST_FILE]);
    git(work, ["-c", `user.name=${identity.name}`, "-c", `user.email=${identity.email}`, "commit", "-q", "-m", message]);
    git(work, ["push", "-q", remote, `HEAD:refs/heads/${buildBranch(commit)}`], { stdio: ["ignore", "inherit", "inherit"] });
    return buildBranch(commit);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** Entries of a package that may be unpacked: plain files and folders under `.next/`, nothing else. */
export function unsafeEntries(listing) {
  return listing
    .split("\n")
    .filter(Boolean)
    .filter((line) => {
      const type = line[0];
      const name = line.split(/\s+/).slice(5).join(" ");
      const parts = name.replace(/\/$/, "").split("/");
      return !(type === "-" || type === "d") || parts[0] !== ".next" || parts.includes("..") || name.startsWith("/");
    });
}

/**
 * On the server, in a release folder checked out at the commit being deployed: fetches that commit's published build
 * and unpacks it as `.next`. Returns { status: "none" } when none was published, { status: "used", manifest } when it
 * was unpacked, and throws, unpacking nothing, when one was published but is not this code's or is damaged.
 */
export function fetchBuild(dir, { remote = "origin" } = {}) {
  const commit = git(dir, ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const digest = buildDigest(dir);
  if (!digest) throw new Error("the release folder differs from its commit");
  const ref = `refs/heads/${buildBranch(commit)}`;
  const listed = git(dir, ["ls-remote", remote, ref], { encoding: "utf8" }).trim();
  if (!listed) return { status: "none", commit };
  git(dir, ["fetch", "-q", "--depth", "1", remote, ref]);
  const manifest = JSON.parse(git(dir, ["show", `FETCH_HEAD:${MANIFEST_FILE}`], { encoding: "utf8" }));
  const data = git(dir, ["cat-file", "blob", `FETCH_HEAD:${BUILD_FILE}`]);
  if (manifest.schema !== 1) throw new Error(`the build's manifest is of an unknown kind (${manifest.schema})`);
  if (sha256(data) !== manifest.sha256) throw new Error("the build's package does not match its checksum");
  if (manifest.buildDigest !== digest)
    throw new Error(`the build is of other code (built from ${String(manifest.builtFrom).slice(0, 12)}; the code differs beyond the release record)`);
  const major = (v) => String(v).split(".")[0];
  if (major(manifest.node) !== major(process.versions.node))
    throw new Error(`the build was made with Node ${manifest.node}, this server runs ${process.versions.node}`);
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mysenam-build-")), BUILD_FILE);
  try {
    fs.writeFileSync(tmp, data);
    const bad = unsafeEntries(execFileSync("tar", ["-tvzf", tmp], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
    if (bad.length) throw new Error(`the build's package holds entries outside .next or that are not plain files: ${bad.slice(0, 3).join("; ")}`);
    fs.rmSync(path.join(dir, ".next"), { recursive: true, force: true });
    execFileSync("tar", ["-xzf", tmp, "-C", dir, "--no-same-owner"]);
  } finally {
    fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  }
  return { status: "used", commit, manifest };
}
