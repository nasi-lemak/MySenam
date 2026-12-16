import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND } from "../src/lib/brand-colours";

/**
 * The brand's colours (ADR 0081): one place defines them (src/app/globals.css,
 * with src/lib/brand-colours.ts for the few places CSS cannot reach), every
 * pair that carries text or marks a control meets WCAG AA, and no page writes
 * a colour of its own or the old teal.
 */

const css = readFileSync(join(__dirname, "../src/app/globals.css"), "utf8");
const theme = css.slice(css.indexOf("@theme"), css.indexOf("}", css.indexOf("@theme")));
const declared: Record<string, string> = Object.fromEntries([...theme.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/gi)].map((m) => [m[1], m[2].trim().toLowerCase()]));
// A role names a step of a scale (`var(--color-brand-600)`): followed to its hex.
const tok = (name: string): string => {
  const value = declared[name];
  const alias = value?.match(/^var\(--color-([a-z0-9-]+)\)$/);
  if (alias) return tok(alias[1]);
  if (!value || !/^#[0-9a-f]{6}$/.test(value)) throw new Error(`--color-${name} is not a hex value in globals.css`);
  return value;
};
const token = declared;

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

describe("the brand's colours", () => {
  it("say the same thing in the stylesheet and on the server", () => {
    expect(BRAND.field).toBe(tok("brand-400"));
    expect(BRAND.mark).toBe(tok("brand-500"));
    expect(BRAND.primary).toBe(tok("brand-600"));
    expect(BRAND.accent).toBe(tok("accent"));
    expect(BRAND.ink).toBe(tok("fg"));
    expect(BRAND.muted).toBe(tok("fg-muted"));
  });

  // [text or mark, ground, at least]: 4.5 for text, 3 for large text, outlines and the focus ring.
  const pairs: [string, string, string, number][] = [
    ["ink on the page", tok("fg"), tok("canvas"), 4.5],
    ["secondary text on the page", tok("fg-muted"), tok("canvas"), 4.5],
    ["the faintest text, on a card and on the page", tok("fg-subtle"), tok("canvas"), 4.5],
    ["an input's outline", tok("line-strong"), tok("surface"), 3],
    ["white on a button", tok("surface"), tok("primary"), 4.5],
    ["white on a pressed button", tok("surface"), tok("primary-hover"), 4.5],
    ["the wordmark and focus ring on white", tok("brand-500"), tok("surface"), 3],
    ["ink on the sky field", tok("on-field"), tok("field"), 4.5],
    ["ink on lime (Book, Pay, the time picked)", tok("on-accent"), tok("accent"), 4.5],
    ["ink on pressed lime", tok("on-accent"), tok("accent-hover"), 4.5],
    ["lime-family text on white", tok("accent-fg"), tok("surface"), 4.5],
    ["an in-progress status", tok("brand-700"), tok("primary-soft"), 4.5],
    ["a partly free time", tok("brand-800"), tok("brand-50"), 4.5],
    ["paid or done", tok("success"), tok("success-soft"), 4.5],
    ["waiting", tok("warning"), tok("warning-soft"), 4.5],
    ["failed or owed", tok("danger"), tok("danger-soft"), 4.5],
  ];
  it.each(pairs)("%s meets its contrast", (_what, fore, back, least) => {
    expect(contrast(fore, back)).toBeGreaterThanOrEqual(least);
  });

  it("keep sky and lime to the uses that can carry text", () => {
    // Why sky carries ink and lime is never text: white on either fails.
    expect(contrast(tok("surface"), tok("field"))).toBeLessThan(4.5);
    expect(contrast(tok("accent"), tok("surface"))).toBeLessThan(3);
  });

  it("give every glyph tile an ink over 6:1 on its ground", () => {
    const tones = Object.keys(token).filter((k) => k.startsWith("tile-") && !k.endsWith("-ink"));
    expect(tones.length).toBe(8);
    for (const tone of tones) expect(contrast(tok(`${tone}-ink`), tok(tone))).toBeGreaterThan(6);
  });
});

// Colours a page may still write itself, each for its reason: other companies' marks, which their own rules fix, and example codes shown to staff.
const ALLOWED: Record<string, string[]> = {
  "src/components/ChatLink.tsx": ["#25d366"], // WhatsApp's green
  "src/components/VenueDiscovery.tsx": ["#5e5e5e"], // Google's grey for its "Google Maps" attribution
  "src/app/account/phone/page.tsx": ["#25d366"], // WhatsApp's green
  "src/app/login/page.tsx": ["#ffc107", "#ff3d00", "#4caf50", "#1976d2"], // Google's mark
  "src/components/admin/StorefrontsPanel.tsx": ["#1d4ed8"], // an example colour code
  "src/lib/storefront.ts": ["#1d4ed8"], // the same example, in the refusal
  "src/lib/staff-i18n/refusals.ts": ["#1d4ed8"], // as an example in a refusal
  "src/lib/staff-i18n/ms/refusals.ts": ["#1d4ed8"], // and its translations
  "src/lib/staff-i18n/zh/refusals.ts": ["#1d4ed8"],
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx|css)$/.test(name) ? [path] : [];
  });
}

describe("the pages", () => {
  const root = join(__dirname, "..");
  const sources = files(join(root, "src")).map((path) => ({ path: relative(root, path).split("\\").join("/"), text: readFileSync(path, "utf8") }));

  it("use the brand tokens, never the old teal", () => {
    expect(sources.filter((f) => /\bteal-\d{2,3}\b/.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it("write no text in a grey too faint to read", () => {
    expect(sources.filter((f) => /(^|[\s"'`{:])text-slate-400\b/.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it("write no colour of their own outside the brand's files", () => {
    const strays = sources
      .filter((f) => f.path !== "src/app/globals.css" && f.path !== "src/lib/brand-colours.ts")
      .flatMap((f) =>
        [...f.text.matchAll(/#[0-9a-f]{6}\b/gi)]
          .map((m) => m[0].toLowerCase())
          .filter((hex) => !(ALLOWED[f.path] ?? []).includes(hex))
          .map((hex) => `${f.path} ${hex}`)
      );
    expect(strays).toEqual([]);
  });
});
