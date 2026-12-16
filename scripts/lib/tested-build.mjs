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
 *
 * A preview (ADR 0117) is an untested build of a pushed commit, for a staging server to deploy within minutes:
 * `scripts/publish-preview.mjs` packs it with `kind: "preview"` in its manifest and pushes it to `claude/preview-<commit>`,
 * never to `claude/build-<commit>`. `fetchBuild` looks for one only when the tested branch has none and its caller allows
 * previews, which `mysenam-deploy` does only on an install holding synthetic data; it checks it as it checks a tested build.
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
export const PREVIEW_PREFIX = "claude/preview-";
export const previewBranch = (commit) => `${PREVIEW_PREFIX}${commit}`;
/** How many previews stay on the remote: the one just published and the two before it. */
export const PREVIEWS_KEPT = 3;
/** A preview branch's name, and nothing else: `claude/preview-` and a whole commit id. */
const PREVIEW_NAME = /^claude\/preview-[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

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

/**
 * Packs `<root>/.next` (not its cache) into `outDir`, with its manifest; returns the manifest. A release's build has no
 * `kind`; `kind: "preview"` marks an untested one (ADR 0117), which only a preview branch may hold.
 *
 * @param {string} root
 * @param {string} outDir
 * @param {{ builtFrom: string, nextVersion?: string | null, kind?: "preview" }} opts
 */
export function packBuild(root, outDir, { builtFrom, nextVersion, kind }) {
  if (kind !== undefined && kind !== "preview") throw new Error(`unknown kind of build: ${kind}`);
  const digest = buildDigest(root);
  if (!digest) throw new Error("the tree has uncommitted changes: a build is packed only from a commit");
  if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) throw new Error("there is no build in .next");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, BUILD_FILE);
  execFileSync("tar", ["-czf", file, "-C", root, "--exclude=.next/cache", ".next"]);
  const data = fs.readFileSync(file);
  const manifest = {
    schema: 1,
    ...(kind ? { kind } : {}),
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

/** Pushes the package in `packDir` and its manifest to `branch` of `remote`, as one commit with no history. */
function pushPackage({ packDir, branch, remote, identity, message }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "mysenam-build-"));
  try {
    git(work, ["init", "-q", "-b", "build"]);
    for (const f of [BUILD_FILE, MANIFEST_FILE]) fs.copyFileSync(path.join(packDir, f), path.join(work, f));
    git(work, ["add", BUILD_FILE, MANIFEST_FILE]);
    git(work, ["-c", `user.name=${identity.name}`, "-c", `user.email=${identity.email}`, "commit", "-q", "-m", message]);
    git(work, ["push", "-q", remote, `HEAD:refs/heads/${branch}`], { stdio: ["ignore", "inherit", "inherit"] });
    return branch;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const packedKind = (packDir) => JSON.parse(fs.readFileSync(path.join(packDir, MANIFEST_FILE), "utf8")).kind;

/**
 * Pushes a packed build to `claude/build-<commit>` of `remote`: one commit holding the package and its manifest, with
 * no history, so fetching it brings nothing else. `identity` is the commit's author. A preview is never pushed there.
 */
export function publishBuild({ packDir, commit, remote, identity, message }) {
  if (packedKind(packDir) !== undefined) throw new Error("a preview build is never published as a tested one");
  return pushPackage({ packDir, branch: buildBranch(commit), remote, identity, message });
}

/** Pushes a packed preview to `claude/preview-<commit>` of `remote`, the same way; refuses any other package. */
export function publishPreview({ packDir, commit, remote, identity, message }) {
  if (packedKind(packDir) !== "preview") throw new Error("only a package marked as a preview is published as one");
  const branch = previewBranch(commit);
  if (!PREVIEW_NAME.test(branch)) throw new Error(`not a whole commit id: ${commit}`);
  return pushPackage({ packDir, branch, remote, identity, message });
}

/**
 * Which previews to delete, given the remote's branches as `{ branch, time }` (seconds): every `claude/preview-<commit>`
 * but the newest `keep`, `current` (the one just published) always among those kept. Any other branch is never named.
 *
 * @param {{ branch: string, time: number }[]} branches
 * @param {{ keep?: number, current?: string }} [opts]
 * @returns {string[]}
 */
export function previewsToPrune(branches, { keep = PREVIEWS_KEPT, current } = {}) {
  const previews = branches.filter((b) => PREVIEW_NAME.test(b.branch));
  previews.sort((a, b) => (b.branch === current) - (a.branch === current) || b.time - a.time || a.branch.localeCompare(b.branch));
  return previews.slice(Math.max(keep, current ? 1 : 0)).map((b) => b.branch);
}

/**
 * The remote's preview branches with when each was published (its commit's time), read into the scratch repository
 * `work` without the packages themselves where the remote allows it.
 */
function listPreviews(work) {
  // Only packages (`claude/preview-<whole commit id>`): a working branch whose name merely starts the same way is no preview.
  const listed = git(work, ["ls-remote", "--heads", "origin", `refs/heads/${PREVIEW_PREFIX}*`], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.split("\t")[1]?.replace(/^refs\/heads\//, ""))
    .filter((branch) => branch && PREVIEW_NAME.test(branch));
  if (listed.length === 0) return [];
  git(work, ["fetch", "-q", "--no-tags", "--filter=blob:none", "origin", ...listed.map((b) => `+refs/heads/${b}:refs/heads/${b}`)], {
    stdio: ["ignore", "ignore", "ignore"],
  });
  return git(work, ["for-each-ref", "--format=%(refname:lstrip=2) %(committerdate:unix)", `refs/heads/${PREVIEW_PREFIX}*`], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [branch, time] = line.split(" ");
      return { branch, time: Number(time) };
    });
}

/**
 * Deletes all but the newest `keep` previews from `remote`, `current` always kept; returns the branches deleted. It
 * names only branches `previewsToPrune` chose, so no other branch is ever touched.
 *
 * @param {{ remote: string, current: string, keep?: number }} opts
 * @returns {string[]}
 */
export function prunePreviews({ remote, current, keep = PREVIEWS_KEPT }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "mysenam-previews-"));
  try {
    git(work, ["init", "-q", "--bare"]);
    git(work, ["remote", "add", "origin", remote]);
    const doomed = previewsToPrune(listPreviews(work), { keep, current });
    if (doomed.some((b) => !PREVIEW_NAME.test(b) || b === current)) throw new Error("refusing to delete a branch that is not an older preview");
    if (doomed.length) git(work, ["push", "-q", "origin", ...doomed.map((b) => `:refs/heads/${b}`)], { stdio: ["ignore", "ignore", "inherit"] });
    return doomed;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Whether `commit` is on one of `remote`'s branches (a build or preview branch does not count), so a server can fetch
 * it: a branch's head, or an ancestor of a head this checkout has.
 */
export function commitOnRemote(root, remote, commit) {
  const heads = git(root, ["ls-remote", "--heads", remote], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"))
    // Not the packages (a build or preview package holds no source); any other branch, `claude/preview-drafts` included, counts.
    .filter(([, ref]) => !ref.startsWith("refs/heads/claude/build-") && !PREVIEW_NAME.test(ref.replace(/^refs\/heads\//, "")));
  for (const [sha] of heads) {
    if (sha === commit) return true;
    try {
      git(root, ["merge-base", "--is-ancestor", commit, sha], { stdio: "ignore" });
      return true;
    } catch {
      // not an ancestor, or a head this checkout does not have
    }
  }
  return false;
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
 * and unpacks it as `.next`. Returns { status: "none" } when none was published, { status: "used", manifest } when the
 * tested build was unpacked, and throws, unpacking nothing, when one was published but is not this code's, is damaged
 * or is a preview. Only with no tested build, and only when `allowPreview` (staging, ADR 0117), it looks for the
 * commit's preview and returns { status: "preview", manifest } once it has passed the same checks; otherwise a preview
 * is ignored and the status is "none".
 */
export function fetchBuild(dir, { remote = "origin", allowPreview = false } = {}) {
  const commit = git(dir, ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const digest = buildDigest(dir);
  if (!digest) throw new Error("the release folder differs from its commit");
  const published = (branch) => Boolean(git(dir, ["ls-remote", remote, `refs/heads/${branch}`], { encoding: "utf8" }).trim());
  if (published(buildBranch(commit))) {
    const manifest = unpackChecked(dir, { remote, branch: buildBranch(commit), digest, preview: false });
    return { status: "used", commit, manifest };
  }
  if (!allowPreview || !published(previewBranch(commit))) return { status: "none", commit };
  const manifest = unpackChecked(dir, { remote, branch: previewBranch(commit), digest, preview: true });
  return { status: "preview", commit, manifest };
}

/** Fetches `branch`, checks its package is what its manifest says and of this code, and unpacks it as `.next`. */
function unpackChecked(dir, { remote, branch, digest, preview }) {
  git(dir, ["fetch", "-q", "--depth", "1", remote, `refs/heads/${branch}`]);
  const manifest = JSON.parse(git(dir, ["show", `FETCH_HEAD:${MANIFEST_FILE}`], { encoding: "utf8" }));
  const data = git(dir, ["cat-file", "blob", `FETCH_HEAD:${BUILD_FILE}`]);
  if (manifest.schema !== 1) throw new Error(`the build's manifest is of an unknown kind (${manifest.schema})`);
  if (!preview && manifest.kind !== undefined)
    throw new Error(`the tested build's branch holds a ${manifest.kind === "preview" ? "preview" : `"${manifest.kind}"`} build, never deployed as a tested one`);
  if (preview && manifest.kind !== "preview") throw new Error("the preview branch holds a build whose manifest does not say it is a preview");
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
  return manifest;
}
