import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The staff dashboard loads each screen when it is first shown (SYS-P1, B95): the page reaches none of its tabs'
 * components, nor the platform owner's own panels, by a static import, so the day list does not wait for the script of
 * the ten other screens. Held here without building, as tests/page-weight.test.ts holds the customer's pages; the built
 * page is measured by scripts/mobile-audit.mjs.
 */

const ROOT = path.join(__dirname, "..");

/** Every module reached from `entry` by static imports (type-only imports and `import()` are not followed). */
function reached(entry: string): Set<string> {
  const resolve = (from: string, spec: string): string | null => {
    const base = spec.startsWith("@/") ? path.join(ROOT, "src", spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
    if (!base) return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")])
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    return null;
  };
  const seen = new Set<string>();
  const queue = [path.join(ROOT, entry)];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(file, "utf8");
    for (const m of source.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gms)) {
      const next = resolve(file, m[1]);
      if (next) queue.push(next);
    }
  }
  return new Set([...seen].map((f) => path.relative(ROOT, f).split(path.sep).join("/")));
}

const LAZY = [
  "BookingsTab",
  "ScheduleTab",
  "OccupancyTab",
  "ReportsTab",
  "CourtsTab",
  "ClassesTab",
  "TournamentsTab",
  "LeaguesTab",
  "CreditTab",
  "VenuesTab",
  "guide/GuideTab",
  "PlatformOverview",
  "SupportQueue",
  "PlayerReportsPanel",
  "SystemHealth",
  "ErrorsPanel",
  "VenueSalesCounts",
];

describe("the staff dashboard's first load", () => {
  it("reaches no tab's screen by a static import: each is loaded when first shown", () => {
    const modules = reached("src/app/admin/page.tsx");
    for (const name of LAZY) expect(modules.has(`src/components/admin/${name}.tsx`), name).toBe(false);
    // And the page does load each when asked.
    const page = fs.readFileSync(path.join(ROOT, "src/app/admin/page.tsx"), "utf8");
    for (const name of LAZY) expect(page, name).toContain(`import("@/components/admin/${name}")`);
  });
});
