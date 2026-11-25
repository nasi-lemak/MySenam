import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deferDictionaries } from "../src/lib/dictionary-split";
import { DICTIONARIES, LOCALES } from "../src/lib/i18n";
import { dictionaryLoaded, installDictionary } from "../src/lib/i18n-deferred";

/**
 * What a phone downloads before a page works (mobile audit, 25 November 2026,
 * docs/audits/mobile-speed-and-accessibility-2026-11-25.md), held where a
 * test can hold it without building: which modules the customer's pages
 * reach by their static imports, and which requests they make unasked.
 * scripts/mobile-audit.mjs measures the built pages themselves.
 */

const ROOT = path.join(import.meta.dirname, "..");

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

describe("the customer's booking page", () => {
  it("does not carry the staff dashboard's dictionaries: the counter's picker of who takes part is loaded when the counter uses it", () => {
    const modules = [...reached("src/components/BookingBoard.tsx")];
    expect(modules.filter((m) => m.startsWith("src/lib/staff-i18n/") || m === "src/components/admin/StaffLanguage.tsx")).toEqual([]);
    expect(modules).not.toContain("src/components/admin/ParticipantPicker.tsx");
  });
});

describe("the Chinese and Tamil dictionaries", () => {
  it("are reached by every page only through lib/i18n.ts, whose imports of them the browser bundle defers", () => {
    for (const entry of ["src/app/layout.tsx", "src/components/BookingBoard.tsx", "src/app/my-booking/page.tsx", "src/app/admin/page.tsx"]) {
      const modules = reached(entry);
      expect(modules.has("src/lib/i18n-zh.ts")).toBe(true);
      // Only lib/i18n.ts imports them statically, and that is the import next.config.ts points elsewhere in the browser.
      const importers = [...modules].filter((m) => /from\s+["']\.\/i18n-(zh|ta)["']|from\s+["']@\/lib\/i18n-(zh|ta)["']/.test(fs.readFileSync(path.join(ROOT, m), "utf8")));
      expect(importers).toEqual(["src/lib/i18n.ts"]);
    }
  });

  it("are pointed at the deferred stand-in from lib/i18n.ts only, so the stand-in's own fetch reaches the real ones", () => {
    const i18n = path.join(ROOT, "src", "lib", "i18n.ts");
    const ask = (request: string, issuer: string) => {
      const resource = { request, contextInfo: { issuer } };
      deferDictionaries(resource);
      return resource.request;
    };
    expect(ask("./i18n-zh", i18n)).toBe("./i18n-deferred");
    expect(ask("./i18n-ta", i18n)).toBe("./i18n-deferred");
    expect(ask("./i18n-zh", path.join(ROOT, "src", "lib", "i18n-deferred.ts"))).toBe("./i18n-zh");
    expect(ask("./i18n-ms", i18n)).toBe("./i18n-ms");
    expect(ask("./region", i18n)).toBe("./region");
    // And next.config.ts puts it in the browser's build only.
    const config = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
    expect(config).toMatch(/if \(!isServer\) config\.plugins\.push\(new webpack\.NormalModuleReplacementPlugin\(DEFERRED_DICTIONARY, deferDictionaries\)\)/);
  });

  it("are whole on the server and in the tests, and a stand-in is filled in place when one arrives", () => {
    for (const locale of LOCALES) expect(dictionaryLoaded(locale)).toBe(true);
    const phrases: Record<string, string> = {};
    const refusals: Record<string, string> = {};
    installDictionary("zh", DICTIONARIES.zh, { "Court not found.": "找不到场地。" }, { phrases, refusals });
    expect(phrases["nav.signIn"]).toBe(DICTIONARIES.zh["nav.signIn"]);
    expect(refusals["Court not found."]).toBe("找不到场地。");
  });
});

describe("a page's footer", () => {
  it("fetches none of its links' pages ahead: on a short page it is in view at once, on mobile data", () => {
    const layout = fs.readFileSync(path.join(ROOT, "src", "app", "layout.tsx"), "utf8");
    const footer = layout.slice(layout.indexOf("<footer"), layout.indexOf("</footer>"));
    const links = [...footer.matchAll(/<Link\b([^>]*)>/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(3);
    for (const attrs of links) expect(attrs).toContain("prefetch={false}");
  });
});
