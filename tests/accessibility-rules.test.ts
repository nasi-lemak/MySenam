import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * What axe-core found on the pages people use most (mobile audit, 25 November
 * 2026, docs/audits/mobile-speed-and-accessibility-2026-11-25.md), held in the
 * source so it does not come back: scripts/mobile-audit.mjs runs axe itself on
 * a built app.
 */

const ROOT = path.join(import.meta.dirname, "..");
function files(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith(".tsx") ? [path.join(dir, e.name)] : []
  );
}
const sources = files("src").map((f) => ({ file: f, text: fs.readFileSync(path.join(ROOT, f), "utf8") }));

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// Tailwind 4's slate as the browser draws it (axe-core read these from the pages).
const SLATE_100 = "#f1f5f9";
const SLATE_500 = "#62748e";
const SLATE_600 = "#45556c";

describe("text on grey chips", () => {
  it("is slate-600, since slate-500 on slate-100 is under the 4.5:1 small text needs", () => {
    expect(contrast(SLATE_500, SLATE_100)).toBeLessThan(4.5);
    expect(contrast(SLATE_600, SLATE_100)).toBeGreaterThanOrEqual(4.5);
    // Both plain (not `hover:` or another state), in the same class list.
    const pale = sources
      .filter(({ text }) => /(?<![\w:-])bg-slate-100[^"`'\n]*(?<![\w:-])text-slate-500\b|(?<![\w:-])text-slate-500[^"`'\n]*(?<![\w:-])bg-slate-100\b/.test(text))
      .map((s) => s.file);
    expect(pale).toEqual([]);
  });
});

describe("links", () => {
  it("carry no aria-pressed, which a link may not have (the home page's filters say aria-current instead)", () => {
    const pressed = sources.filter(({ text }) => /<(Link|a)\s[^>]*aria-pressed/.test(text)).map((s) => s.file);
    expect(pressed).toEqual([]);
  });
});

describe("keyboard focus on a field", () => {
  it("shows a ring in the focus colour, from a rule outside Tailwind's layers so `focus:outline-none` cannot hide it", () => {
    const css = fs.readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
    const rule = css.match(/:where\(input:not\(\[type="hidden"\]\), select, textarea\):focus-visible\s*\{([^}]*)\}/);
    expect(rule?.[1]).toMatch(/outline:\s*2px solid var\(--color-focus\)/);
    // Not inside an @layer block: an unlayered rule outranks every layered one.
    const before = css.slice(0, rule!.index);
    expect((before.match(/@layer[^{]*\{/g) ?? []).length).toBe(0);
  });
});
