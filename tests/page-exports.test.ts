import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * `next build` refuses a page or layout that exports anything but its component and the fields Next.js reads
 * ("… is not a valid Page export field"), and `tsc` alone does not notice. This finds it in seconds, not at the build
 * step of a release check: a helper a page uses stays unexported, or moves to a module of its own.
 */

const ALLOWED = new Set([
  "dynamic", "dynamicParams", "revalidate", "fetchCache", "runtime", "preferredRegion", "maxDuration", "experimental_ppr",
  "metadata", "generateMetadata", "viewport", "generateViewport", "generateStaticParams",
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /^(page|layout)\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("pages and layouts", () => {
  it("export only what Next.js accepts", () => {
    const bad: string[] = [];
    for (const file of files("src/app")) {
      const source = readFileSync(file, "utf8");
      for (const m of source.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm))
        if (!ALLOWED.has(m[1])) bad.push(`${file}: ${m[1]}`);
      for (const m of source.matchAll(/^export\s*\{([^}]*)\}/gm))
        for (const name of m[1].split(",").map((x) => x.trim().split(/\s+as\s+/).pop()!).filter(Boolean))
          if (name !== "default" && !ALLOWED.has(name)) bad.push(`${file}: ${name}`);
    }
    expect(bad).toEqual([]);
  });
});
