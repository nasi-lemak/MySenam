#!/usr/bin/env node
/**
 * Frees disk on the verification machine without losing what a release record or an investigation needs.
 *
 *   node scripts/prune-evidence.mjs            # says what it would remove, removes nothing
 *   node scripts/prune-evidence.mjs --apply    # removes it
 *   node scripts/prune-evidence.mjs --keep 3   # keep the media of the last three passing releases (default 2)
 *
 * The rule (docs/development/testing.md#evidence-retention):
 * - `artifacts/verify/` is never touched: every report, its logs, its JSON results and its packed build stay.
 * - In `artifacts/uat/`, only videos, traces and screenshots (`.webm`, `.zip`, `.png`) are removed, and only from
 *   folders that belong to neither the last `--keep` passing release reports nor anything newer than the newest
 *   report (a run in progress, or one run by hand since). Every folder's results, logs and text stay.
 * - Nothing outside `artifacts/uat/` is removed; nothing is removed by age alone.
 */
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./lib/source.mjs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const keepAt = args.indexOf("--keep");
const keep = keepAt >= 0 ? Number(args[keepAt + 1]) : 2;
if (!Number.isInteger(keep) || keep < 1) {
  console.error("--keep takes a whole number of at least 1.");
  process.exit(1);
}

const MEDIA = new Set([".webm", ".zip", ".png"]);
const verifyDir = path.join(ROOT, "artifacts", "verify");
const uatDir = path.join(ROOT, "artifacts", "uat");

/** A UAT folder's start, from its name (`YYYYMMDD-HHMMSS`, UTC as the runner writes it). */
function folderTime(name) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(name);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

const reports = (fs.existsSync(verifyDir) ? fs.readdirSync(verifyDir) : [])
  .filter((f) => f.endsWith(".json"))
  .map((f) => {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(verifyDir, f), "utf8"));
      return { file: f, verdict: r.verdict, profile: r.profile, at: Date.parse(r.at), end: Date.parse(r.finishedAt ?? r.at) };
    } catch {
      return null;
    }
  })
  .filter((r) => r && Number.isFinite(r.at))
  .sort((a, b) => b.at - a.at);

const kept = reports.filter((r) => r.verdict === "PASS" && r.profile === "release").slice(0, keep);
const newest = reports[0]?.at ?? Infinity;

const folders = (fs.existsSync(uatDir) ? fs.readdirSync(uatDir, { withFileTypes: true }) : []).filter((d) => d.isDirectory()).map((d) => d.name);

function mediaIn(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...mediaIn(p));
    else if (e.isFile() && MEDIA.has(path.extname(e.name))) out.push(p);
  }
  return out;
}

let bytes = 0;
let files = 0;
for (const name of folders.sort()) {
  const t = folderTime(name);
  const owner = t === null ? null : kept.find((r) => t >= r.at && t <= r.end);
  if (t === null) {
    console.log(`keep   ${name} (not a run folder)`);
    continue;
  }
  if (owner) {
    console.log(`keep   ${name} (evidence of passing release ${owner.file})`);
    continue;
  }
  if (t > newest) {
    console.log(`keep   ${name} (newer than the newest report)`);
    continue;
  }
  const media = mediaIn(path.join(uatDir, name));
  if (media.length === 0) continue;
  const size = media.reduce((s, p) => s + fs.statSync(p).size, 0);
  bytes += size;
  files += media.length;
  console.log(`${apply ? "strip " : "would strip"} ${name}: ${media.length} media files, ${(size / 1e9).toFixed(2)} GB (results and logs kept)`);
  if (apply) for (const p of media) fs.rmSync(p);
}
console.log(`${apply ? "Removed" : "Would remove"} ${files} files, ${(bytes / 1e9).toFixed(2)} GB. artifacts/verify untouched.`);
