/**
 * The tested build, shipped as it is (ADR 0094, scripts/lib/tested-build.mjs): with real git and tar, a release's
 * build packed, published to `claude/build-<commit>` of a remote, and fetched into a release folder the way
 * `mysenam-deploy` does it, only when it is of the same code. And previews for staging (ADR 0117): an untested build
 * on `claude/preview-<commit>`, used only where the deploy allows previews and no tested build exists, with the same
 * checks, the older ones pruned, and the deploy script's rule for allowing them.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUILD_FILE,
  MANIFEST_FILE,
  PREVIEWS_KEPT,
  buildBranch,
  buildDigest,
  commitOnRemote,
  fetchBuild,
  packBuild,
  previewBranch,
  previewsToPrune,
  prunePreviews,
  publishBuild,
  publishPreview,
  unsafeEntries,
} from "../scripts/lib/tested-build.mjs";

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
const releaseAt = (commit: string, from: string = remote) => {
  const dir = fs.mkdtempSync(path.join(tmp, "release-"));
  run(dir, "init", "-q");
  run(dir, "remote", "add", "origin", from);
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

/** Pushes a package to any branch, as somebody bypassing `publishBuild` and `publishPreview` could. */
const pushRaw = (packDir: string, to: string, branch: string) => {
  const work = fs.mkdtempSync(path.join(tmp, "raw-"));
  run(work, "init", "-q", "-b", "raw");
  for (const f of [BUILD_FILE, MANIFEST_FILE]) fs.copyFileSync(path.join(packDir, f), path.join(work, f));
  commitAll(work, "raw");
  run(work, "push", "-q", to, `HEAD:refs/heads/${branch}`);
};
const branchesOf = (repo: string) => run(repo, "for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads").split("\n").filter(Boolean).sort();
const REPO = path.join(__dirname, "..");

describe("previews for staging (ADR 0117)", () => {
  let src: string;
  let origin: string;
  let n = 0;
  /** A new commit of the code, pushed, with a build of it in .next saying which. */
  const nextCommit = () => {
    n += 1;
    write(path.join(src, "src", "page.ts"), `export const page = ${n};\n`);
    const commit = commitAll(src, `code ${n}`);
    run(src, "push", "-q", origin, "main");
    write(path.join(src, ".next", "BUILD_ID"), `code-${n}\n`);
    return commit;
  };
  const pack = (commit: string, kind?: "preview") => {
    const dir = fs.mkdtempSync(path.join(tmp, "pack-"));
    packBuild(src, dir, { builtFrom: commit, nextVersion: "15.5.28", kind });
    return dir;
  };

  beforeAll(() => {
    src = path.join(tmp, "preview-source");
    origin = path.join(tmp, "preview-remote.git");
    execFileSync("git", ["init", "-q", "--bare", origin]);
    fs.mkdirSync(src);
    run(src, "init", "-q", "-b", "main");
    write(path.join(src, ".gitignore"), ".next/\nnode_modules/\n");
    write(path.join(src, "docs", "development", "testing.md"), "# Testing\n");
    // The release folder runs the commit's own fetch-build, as `mysenam-deploy` does.
    for (const f of ["scripts/fetch-build.mjs", "scripts/lib/source.mjs", "scripts/lib/tested-build.mjs"])
      write(path.join(src, f), fs.readFileSync(path.join(REPO, f), "utf8"));
    write(path.join(src, ".next", "server", "page.js"), "module.exports = 1;\n");
  });

  it("marks a preview's manifest, and never publishes it as a tested build or a release's build as a preview", () => {
    const commit = nextCommit();
    const preview = pack(commit, "preview");
    expect(JSON.parse(fs.readFileSync(path.join(preview, MANIFEST_FILE), "utf8"))).toMatchObject({ schema: 1, kind: "preview", builtFrom: commit });
    expect(JSON.parse(fs.readFileSync(path.join(pack(commit), MANIFEST_FILE), "utf8")).kind).toBeUndefined();
    // @ts-expect-error: a kind the code does not know, as an old or a hand-made caller might pass
    expect(() => packBuild(src, path.join(tmp, "pack-odd"), { builtFrom: commit, nextVersion: null, kind: "tested" })).toThrow(/unknown kind/);
    expect(() => publishBuild({ packDir: preview, commit, remote: origin, identity, message: "x" })).toThrow(/preview/);
    expect(() => publishPreview({ packDir: pack(commit), commit, remote: origin, identity, message: "x" })).toThrow(/preview/);
    expect(branchesOf(origin)).toEqual(["main"]);
  });

  it("is used where previews are allowed and no tested build was published, after the same checks", () => {
    const commit = nextCommit();
    expect(publishPreview({ packDir: pack(commit, "preview"), commit, remote: origin, identity, message: "Preview" })).toBe(previewBranch(commit));
    expect(branchesOf(origin)).toEqual(["main", previewBranch(commit)].sort()); // nothing written to claude/build-…
    const dir = releaseAt(commit, origin);
    expect(fetchBuild(dir, { allowPreview: true })).toMatchObject({ status: "preview", commit, manifest: { kind: "preview", builtFrom: commit } });
    expect(fs.readFileSync(path.join(dir, ".next", "BUILD_ID"), "utf8")).toBe(`code-${n}\n`);
    expect(buildDigest(dir)).not.toBeNull(); // the checkout itself untouched
  });

  it("is ignored where previews are not allowed (production), so the server builds", () => {
    const commit = nextCommit();
    publishPreview({ packDir: pack(commit, "preview"), commit, remote: origin, identity, message: "Preview" });
    for (const opts of [undefined, { allowPreview: false }]) {
      const dir = releaseAt(commit, origin);
      expect(fetchBuild(dir, opts)).toEqual({ status: "none", commit });
      expect(fs.existsSync(path.join(dir, ".next"))).toBe(false);
    }
  });

  it("is used by fetch-build only when the deploy says MYSENAM_PREVIEW_BUILDS=allowed (exit 4), else ignored (exit 3)", () => {
    const commit = nextCommit();
    publishPreview({ packDir: pack(commit, "preview"), commit, remote: origin, identity, message: "Preview" });
    const fetchIn = (dir: string, value?: string) => {
      const env = { ...process.env };
      delete env.MYSENAM_PREVIEW_BUILDS;
      if (value !== undefined) env.MYSENAM_PREVIEW_BUILDS = value;
      return spawnSync(process.execPath, ["scripts/fetch-build.mjs"], { cwd: dir, env, encoding: "utf8" });
    };
    for (const value of [undefined, "refused", "on", "ALLOWED"]) {
      const dir = releaseAt(commit, origin);
      const r = fetchIn(dir, value);
      expect(r.status).toBe(3);
      expect(fs.existsSync(path.join(dir, ".next"))).toBe(false);
    }
    const dir = releaseAt(commit, origin);
    const r = fetchIn(dir, "allowed");
    expect(r.status).toBe(4);
    expect(r.stdout).toContain("UNTESTED preview build");
    expect(fs.readFileSync(path.join(dir, ".next", "BUILD_ID"), "utf8")).toBe(`code-${n}\n`);
  });

  it("gives way to the tested build when both were published", () => {
    const commit = nextCommit();
    const tested = pack(commit);
    write(path.join(src, ".next", "BUILD_ID"), "the-preview\n");
    publishPreview({ packDir: pack(commit, "preview"), commit, remote: origin, identity, message: "Preview" });
    publishBuild({ packDir: tested, commit, remote: origin, identity, message: "Tested" });
    const dir = releaseAt(commit, origin);
    const got = fetchBuild(dir, { allowPreview: true });
    expect(got.status).toBe("used");
    expect(got.manifest?.kind).toBeUndefined();
    expect(fs.readFileSync(path.join(dir, ".next", "BUILD_ID"), "utf8")).toBe(`code-${n}\n`);
  });

  it("refuses a preview's manifest on the tested branch, previews allowed or not, unpacking nothing", () => {
    const commit = nextCommit();
    pushRaw(pack(commit, "preview"), origin, buildBranch(commit));
    for (const allowPreview of [false, true]) {
      const dir = releaseAt(commit, origin);
      expect(() => fetchBuild(dir, { allowPreview })).toThrow(/tested build's branch holds a preview build/);
      expect(fs.existsSync(path.join(dir, ".next"))).toBe(false);
    }
  });

  it("refuses a build on the preview branch whose manifest does not say it is a preview", () => {
    const commit = nextCommit();
    pushRaw(pack(commit), origin, previewBranch(commit));
    const dir = releaseAt(commit, origin);
    expect(() => fetchBuild(dir, { allowPreview: true })).toThrow(/does not say it is a preview/);
    expect(fs.existsSync(path.join(dir, ".next"))).toBe(false);
  });

  it("refuses a preview of other code, a damaged one, or one made with another Node", () => {
    const earlier = nextCommit();
    const preview = pack(earlier, "preview");
    const commit = nextCommit();
    publishPreview({ packDir: preview, commit, remote: origin, identity, message: "Other code" });
    const dir = releaseAt(commit, origin);
    expect(() => fetchBuild(dir, { allowPreview: true })).toThrow(/other code/);
    expect(fs.existsSync(path.join(dir, ".next"))).toBe(false);

    const altered = (change: Record<string, unknown>) => {
      const c = nextCommit();
      const p = pack(c, "preview");
      const m = JSON.parse(fs.readFileSync(path.join(p, MANIFEST_FILE), "utf8"));
      fs.writeFileSync(path.join(p, MANIFEST_FILE), JSON.stringify({ ...m, ...change }));
      publishPreview({ packDir: p, commit: c, remote: origin, identity, message: "Altered" });
      return releaseAt(c, origin);
    };
    expect(() => fetchBuild(altered({ sha256: "0".repeat(64) }), { allowPreview: true })).toThrow(/checksum/);
    expect(() => fetchBuild(altered({ node: "1.0.0" }), { allowPreview: true })).toThrow(/Node 1\.0\.0/);
  });

  it("is published only from a commit on one of the remote's branches, a build or preview branch not counting", () => {
    const pushed = nextCommit();
    expect(commitOnRemote(src, origin, pushed)).toBe(true);
    write(path.join(src, "src", "page.ts"), "export const page = 'local';\n");
    const local = commitAll(src, "not pushed");
    expect(commitOnRemote(src, origin, local)).toBe(false);
    run(src, "push", "-q", origin, `${local}:refs/heads/${previewBranch(local)}`);
    expect(commitOnRemote(src, origin, local)).toBe(false);
    run(src, "push", "-q", origin, "main");
    expect(commitOnRemote(src, origin, local)).toBe(true);
    expect(commitOnRemote(src, origin, pushed)).toBe(true); // an ancestor of a branch's head
    run(origin, "update-ref", "-d", `refs/heads/${previewBranch(local)}`);

    // A working branch whose name only starts like a preview's (claude/preview-drafts) is source, and counts.
    write(path.join(src, "src", "page.ts"), "export const page = 'drafts';\n");
    const drafts = commitAll(src, "on a working branch");
    expect(commitOnRemote(src, origin, drafts)).toBe(false);
    run(src, "push", "-q", origin, `${drafts}:refs/heads/claude/preview-drafts`);
    expect(commitOnRemote(src, origin, drafts)).toBe(true);
    run(origin, "update-ref", "-d", "refs/heads/claude/preview-drafts");
  });
});

describe("pruning previews", () => {
  const sha = (c: string) => c.repeat(40);

  it("keeps the newest three previews, the one just published always among them, and names no other branch", () => {
    const branches = [
      { branch: "main", time: 1 },
      { branch: buildBranch(sha("0")), time: 1 },
      { branch: "claude/preview-builds", time: 1 },
      { branch: "claude/preview-abc123", time: 1 },
      { branch: `claude/preview-${sha("a")}-old`, time: 1 },
      ...["1", "2", "3", "4", "5"].map((c, i) => ({ branch: previewBranch(sha(c)), time: 100 + i })),
    ];
    expect(PREVIEWS_KEPT).toBe(3);
    expect(previewsToPrune(branches).sort()).toEqual([previewBranch(sha("1")), previewBranch(sha("2"))]);
    // The one just published is kept even if its clock says it is the oldest.
    expect(previewsToPrune(branches, { current: previewBranch(sha("1")) }).sort()).toEqual([previewBranch(sha("2")), previewBranch(sha("3"))]);
    expect(previewsToPrune(branches, { keep: 0, current: previewBranch(sha("5")) })).toHaveLength(4);
    expect(previewsToPrune(branches.slice(0, 7))).toEqual([]);
  });

  it("deletes the older previews from a remote and leaves every other branch alone", () => {
    const repo = path.join(tmp, "prune-remote.git");
    execFileSync("git", ["init", "-q", "--bare", repo]);
    run(source, "push", "-q", repo, `main:refs/heads/main`, `main:refs/heads/claude/preview-builds`, `main:refs/heads/${buildBranch(sha("0"))}`);
    const previewPack = fs.mkdtempSync(path.join(tmp, "pack-prune-"));
    write(path.join(source, ".next", "BUILD_ID"), "prune\n");
    packBuild(source, previewPack, { builtFrom: record, nextVersion: null, kind: "preview" });
    const saved = process.env.GIT_COMMITTER_DATE;
    try {
      ["1", "2", "3", "4", "5"].forEach((c, i) => {
        process.env.GIT_COMMITTER_DATE = `${1_800_000_000 + i * 60} +0000`;
        publishPreview({ packDir: previewPack, commit: sha(c), remote: repo, identity, message: `Preview ${c}` });
      });
    } finally {
      if (saved === undefined) delete process.env.GIT_COMMITTER_DATE;
      else process.env.GIT_COMMITTER_DATE = saved;
    }
    const deleted = prunePreviews({ remote: repo, current: previewBranch(sha("5")) });
    expect(deleted.sort()).toEqual([previewBranch(sha("1")), previewBranch(sha("2"))]);
    expect(branchesOf(repo)).toEqual(
      ["main", "claude/preview-builds", buildBranch(sha("0")), ...["3", "4", "5"].map((c) => previewBranch(sha(c)))].sort()
    );
    expect(prunePreviews({ remote: repo, current: previewBranch(sha("5")) })).toEqual([]);
  });
});

describe("the deploy script's rule for allowing previews", () => {
  const DEPLOY = fs.readFileSync(path.join(REPO, "deploy", "digitalocean", "deploy.sh"), "utf8");
  const fn = /^previews_allowed\(\) \{\n[\s\S]*?\n\}\n/m.exec(DEPLOY)?.[0] ?? "";
  const cases: [string, string | null, boolean][] = [
    ["on", "MYSENAM_URL=https://staging.example.my\nMYSENAM_SYNTHETIC_DATA=on\n", true],
    ["upper case, spaces", "MYSENAM_SYNTHETIC_DATA= ON \n", true],
    ["a Windows line end", "MYSENAM_SYNTHETIC_DATA=on\r\n", true],
    ["the last line wins (on)", "MYSENAM_SYNTHETIC_DATA=off\nMYSENAM_SYNTHETIC_DATA=on\n", true],
    ["the last line wins (off)", "MYSENAM_SYNTHETIC_DATA=on\nMYSENAM_SYNTHETIC_DATA=off\n", false],
    ["absent", "MYSENAM_URL=https://book.example.my\n", false],
    ["off", "MYSENAM_SYNTHETIC_DATA=off\n", false],
    ["commented out", "#MYSENAM_SYNTHETIC_DATA=on\n", false],
    ["exported", "export MYSENAM_SYNTHETIC_DATA=on\n", false],
    ["quoted, as systemd reads it", 'MYSENAM_SYNTHETIC_DATA="on"\n', true],
    ["another setting's name", "XMYSENAM_SYNTHETIC_DATA=on\n", false],
    ["no settings file", null, false],
  ];
  const settings = (text: string | null) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deploy-previews-"));
    const file = path.join(dir, "env");
    if (text !== null) fs.writeFileSync(file, text);
    return { dir, file };
  };

  it("allows them only when the settings file says MYSENAM_SYNTHETIC_DATA=on", () => {
    expect(fn).toContain("MYSENAM_SYNTHETIC_DATA");
    for (const [name, text, allowed] of cases) {
      const { dir, file } = settings(text);
      const r = spawnSync("bash", ["-c", `set -euo pipefail\n${fn}\nif previews_allowed "$1"; then echo allowed; else echo refused; fi`, "deploy", file], { encoding: "utf8" });
      fs.rmSync(dir, { recursive: true, force: true });
      expect(`${name}: ${r.stdout.trim()}`).toBe(`${name}: ${allowed ? "allowed" : "refused"}`);
    }
  });

  it.runIf(typeof process.getuid === "function" && process.getuid() === 0)("decides exactly as mysenam-reset-staging decides it is on staging", () => {
    for (const [name, text, allowed] of cases) {
      const { dir, file } = settings(text === null ? null : `${text}DATABASE_URL=postgres://mysenam:pw@127.0.0.1:5432/mysenam\n`);
      const bin = path.join(dir, "bin");
      fs.mkdirSync(bin);
      for (const cmd of ["systemctl", "runuser", "curl"]) fs.writeFileSync(path.join(bin, cmd), "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
      const r = spawnSync("bash", [path.join(REPO, "deploy", "digitalocean", "reset-staging.sh"), "--yes"], {
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MYSENAM_ENV_FILE: file },
      });
      fs.rmSync(dir, { recursive: true, force: true });
      expect(`${name}: ${r.status === 0}`).toBe(`${name}: ${allowed}`);
    }
  });

  it("decides it as root from /etc/mysenam/env, tells fetch-build explicitly, and says plainly when it deploys a preview", () => {
    expect(DEPLOY).toContain("if previews_allowed /etc/mysenam/env; then PREVIEWS=allowed; else PREVIEWS=refused; fi");
    expect(DEPLOY).toContain('build "MYSENAM_PREVIEW_BUILDS=$PREVIEWS node scripts/fetch-build.mjs"');
    expect(DEPLOY).toMatch(/elif \[\[ \$got -eq 4 && \$PREVIEWS == allowed \]\]; then\n\s+echo "== DEPLOYING AN UNTESTED PREVIEW BUILD of \$\{COMMIT:0:12\}: staging only\."/);
    // Exit 4 where previews are refused is a failure like any other: not deployed.
    expect(DEPLOY.indexOf("elif [[ $got -eq 4 && $PREVIEWS == allowed ]]")).toBeLessThan(DEPLOY.indexOf("elif [[ $got -ne 0 ]]"));
  });
});
