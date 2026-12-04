/**
 * The tested build, shipped as it is (ADR 0094, scripts/lib/tested-build.mjs): with real git and tar, a release's
 * build packed, published to `claude/build-<commit>` of a remote, and fetched into a release folder the way
 * `mysenam-deploy` does it, only when it is of the same code.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUILD_FILE, MANIFEST_FILE, buildBranch, buildDigest, fetchBuild, packBuild, publishBuild, unsafeEntries } from "../scripts/lib/tested-build.mjs";

const run = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
const identity = { name: "Release test", email: "release@test.invalid" };
const commitAll = (repo: string, message: string) => {
  run(repo, "add", "-A");
  run(repo, "-c", `user.name=${identity.name}`, "-c", `user.email=${identity.email}`, "commit", "-q", "-m", message);
  return run(repo, "rev-parse", "HEAD");
};
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

let tmp: string;
let source: string;
let remote: string;
let packDir: string;
let built: string; // the commit the release run built
let record: string; // the release record's commit after it
let manifest: { builtFrom: string; buildDigest: string; sha256: string; bytes: number };

/** A release folder as `mysenam-deploy` makes one: a checkout of one commit, fetched from the remote. */
const releaseAt = (commit: string) => {
  const dir = fs.mkdtempSync(path.join(tmp, "release-"));
  run(dir, "init", "-q");
  run(dir, "remote", "add", "origin", remote);
  run(dir, "fetch", "-q", "--depth", "1", "origin", commit);
  run(dir, "checkout", "-q", "FETCH_HEAD");
  return dir;
};

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tested-build-"));
  source = path.join(tmp, "source");
  remote = path.join(tmp, "remote.git");
  packDir = path.join(tmp, "pack");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  fs.mkdirSync(source);
  run(source, "init", "-q", "-b", "main");
  write(path.join(source, ".gitignore"), ".next/\nnode_modules/\n");
  write(path.join(source, "src", "page.ts"), "export const page = 1;\n");
  write(path.join(source, "docs", "development", "testing.md"), "# Testing\n");
  built = commitAll(source, "the code");
  write(path.join(source, ".next", "BUILD_ID"), "build-1\n");
  write(path.join(source, ".next", "server", "page.js"), "module.exports = 1;\n");
  write(path.join(source, ".next", "cache", "webpack", "big.pack"), "x".repeat(4096));
  manifest = packBuild(source, packDir, { builtFrom: built, nextVersion: "15.5.28" });
  // The release record, committed after the run.
  write(path.join(source, "docs", "development", "testing.md"), "# Testing\n\nA record of the run.\n");
  record = commitAll(source, "Record the release");
  run(source, "push", "-q", remote, "main");
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("what a build is of", () => {
  it("is the commit's code without the release record: the record's commit has the build's digest, other code another", () => {
    expect(manifest.buildDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(buildDigest(releaseAt(record))).toBe(manifest.buildDigest);
    expect(buildDigest(releaseAt(built))).toBe(manifest.buildDigest);
    const other = releaseAt(record);
    write(path.join(other, "src", "page.ts"), "export const page = 2;\n");
    expect(buildDigest(other)).toBeNull(); // a changed checkout has none
    run(other, "-c", `user.name=${identity.name}`, "-c", `user.email=${identity.email}`, "commit", "-qam", "other code");
    expect(buildDigest(other)).not.toBe(manifest.buildDigest);
  });

  it("is packed without the build cache, with a manifest naming it", () => {
    const listing = execFileSync("tar", ["-tzf", path.join(packDir, BUILD_FILE)], { encoding: "utf8" });
    expect(listing).toContain(".next/BUILD_ID");
    expect(listing).toContain(".next/server/page.js");
    expect(listing).not.toContain("cache");
    const onDisk = JSON.parse(fs.readFileSync(path.join(packDir, MANIFEST_FILE), "utf8"));
    expect(onDisk).toMatchObject({ schema: 1, builtFrom: built, sha256: manifest.sha256, next: "15.5.28", node: process.versions.node });
  });

  it("is not packed from a tree with changes", () => {
    write(path.join(source, "src", "draft.ts"), "export {};\n");
    expect(() => packBuild(source, path.join(tmp, "pack-dirty"), { builtFrom: record, nextVersion: null })).toThrow(/uncommitted/);
    fs.rmSync(path.join(source, "src", "draft.ts"));
  });
});

describe("deploying the tested build", () => {
  it("unpacks the build published for the record's commit into its release folder", () => {
    expect(publishBuild({ packDir, commit: record, remote, identity, message: "Build" })).toBe(buildBranch(record));
    expect(run(remote, "ls-tree", "--name-only", buildBranch(record)).split("\n").sort()).toEqual([BUILD_FILE, MANIFEST_FILE].sort());
    const dir = releaseAt(record);
    const got = fetchBuild(dir);
    expect(got).toMatchObject({ status: "used", commit: record, manifest: { builtFrom: built, sha256: manifest.sha256 } });
    expect(fs.readFileSync(path.join(dir, ".next", "BUILD_ID"), "utf8")).toBe("build-1\n");
    expect(fs.existsSync(path.join(dir, ".next", "cache"))).toBe(false);
    // The checkout itself is untouched: still its commit, nothing changed.
    expect(buildDigest(dir)).toBe(manifest.buildDigest);
  });

  it("says when none was published, so the server builds", () => {
    write(path.join(source, "src", "page.ts"), "export const page = 3;\n");
    const later = commitAll(source, "later code");
    run(source, "push", "-q", remote, "main");
    expect(fetchBuild(releaseAt(later))).toEqual({ status: "none", commit: later });
  });

  it("refuses a build of other code, unpacking nothing", () => {
    write(path.join(source, "src", "page.ts"), "export const page = 4;\n");
    const changed = commitAll(source, "changed code");
    run(source, "push", "-q", remote, "main");
    publishBuild({ packDir, commit: changed, remote, identity, message: "Wrong build" });
    const dir = releaseAt(changed);
    expect(() => fetchBuild(dir)).toThrow(/other code/);
    expect(fs.existsSync(path.join(dir, ".next"))).toBe(false);
  });

  it("refuses a package that does not match its checksum", () => {
    write(path.join(source, "src", "page.ts"), "export const page = 5;\n");
    const next = commitAll(source, "code 5");
    run(source, "push", "-q", remote, "main");
    const bad = path.join(tmp, "pack-bad");
    fs.cpSync(packDir, bad, { recursive: true });
    const m = JSON.parse(fs.readFileSync(path.join(bad, MANIFEST_FILE), "utf8"));
    fs.writeFileSync(path.join(bad, MANIFEST_FILE), JSON.stringify({ ...m, sha256: "0".repeat(64) }));
    publishBuild({ packDir: bad, commit: next, remote, identity, message: "Damaged" });
    expect(() => fetchBuild(releaseAt(next))).toThrow(/checksum/);
  });

  it("refuses a release folder that differs from its commit", () => {
    const dir = releaseAt(record);
    write(path.join(dir, "src", "page.ts"), "tampered\n");
    expect(() => fetchBuild(dir)).toThrow(/differs from its commit/);
  });
});

describe("what a package may hold", () => {
  it("only plain files and folders under .next", () => {
    const line = (type: string, name: string) => `${type}rw-r--r-- user/user 10 2026-12-04 10:00 ${name}`;
    expect(unsafeEntries([line("d", ".next/"), line("-", ".next/BUILD_ID"), line("-", ".next/server/app page.js")].join("\n"))).toEqual([]);
    const bad = [line("l", ".next/link -> /etc"), line("-", ".next/../escape"), line("-", "outside.txt"), line("-", "/etc/passwd"), line("h", ".next/hard link to x")];
    expect(unsafeEntries(bad.join("\n"))).toHaveLength(bad.length);
  });
});
