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

// Staff screens: the source of the dashboard, its own pages included.
const staff = sources.filter(({ file }) => file.startsWith(path.join("src", "components", "admin")) || file.startsWith(path.join("src", "app", "admin")));

describe("boxes that scroll (B187)", () => {
  // An overflow that scrolls on both axes or sideways; `overflow-y-auto` (a dialog's body, a list held to a height in a
  // sheet that takes the focus) is not this rule's.
  const SCROLLS = /(?<![\w:/-])overflow-(?:x-)?(?:auto|scroll)\b/g;
  /** The tag a class sits in: from the last `<` before it. */
  const tagAt = (text: string, at: number) => text.slice(text.lastIndexOf("<", at), at);

  it("are ScrollRegion on staff screens, so a keyboard reaches a wide table and a screen reader hears its name", () => {
    const raw = staff
      .filter(({ file }) => !file.endsWith(path.join("ui", "ScrollRegion.tsx")))
      .flatMap(({ file, text }) => [...text.matchAll(SCROLLS)].filter((m) => !tagAt(text, m.index!).startsWith("<ScrollRegion")).map((m) => `${file}:${text.slice(0, m.index).split("\n").length}`));
    expect(raw).toEqual([]);
  });

  // A table whose every cell is a button the keyboard reaches, so a keyboard scrolls it by moving through the cells.
  const KEYED_GRIDS = [path.join("src", "components", "BookingBoard.tsx")]; // the availability grid (B99): cells are buttons, the box takes the focus itself after a change of day

  it("are ScrollRegion around every table on customers' pages too", () => {
    const raw = sources.filter(({ file }) => !KEYED_GRIDS.includes(file)).flatMap(({ file, text }) =>
      [...text.matchAll(SCROLLS)]
        .filter((m) => !tagAt(text, m.index!).startsWith("<ScrollRegion"))
        .filter((m) => {
          // What the box opens with, past its own tag and any comment: a table is what B187 is about.
          const rest = text.slice(text.indexOf(">", m.index!) + 1).replace(/^(\s|\{\/\*[\s\S]*?\*\/\})*/, "");
          return rest.startsWith("<table");
        })
        .map((m) => `${file}:${text.slice(0, m.index).split("\n").length}`)
    );
    expect(raw).toEqual([]);
  });

  it("are each named, from the table's caption or heading", () => {
    const unnamed = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/<ScrollRegion\b(?![\w.])/g)].filter((m) => !/^<ScrollRegion\s[^>]*?\blabel=/.test(text.slice(m.index))).map(() => file)
    );
    expect(unnamed).toEqual([]);
    expect(sources.filter(({ text }) => text.includes("<ScrollRegion")).length).toBeGreaterThan(40);
  });
});

/** Tailwind 4's palette as the browser draws it: oklch in its theme, to sRGB's linear light (CSS Color 4's matrices). */
const theme = fs.readFileSync(path.join(ROOT, "node_modules", "tailwindcss", "theme.css"), "utf8");
const globals = fs.readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
function linearOf(colour: string): [number, number, number] {
  const tw = theme.match(new RegExp(`--color-${colour}:\\s*oklch\\(([\\d.]+)%\\s+([\\d.]+)\\s+([\\d.]+)\\)`));
  if (tw) {
    const [L, C, H] = [Number(tw[1]) / 100, Number(tw[2]), (Number(tw[3]) * Math.PI) / 180];
    const [a, b] = [C * Math.cos(H), C * Math.sin(H)];
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return [clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
  }
  // The brand's own colours and roles, as hex in globals.css (a role names a step: followed).
  let hex = colour === "white" ? "#ffffff" : globals.match(new RegExp(`--color-${colour}:\\s*([^;]+);`))?.[1].trim();
  for (let i = 0; hex?.startsWith("var(") && i < 3; i++) hex = globals.match(new RegExp(`--color-${hex.slice(12, -1)}:\\s*([^;]+);`))?.[1].trim();
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`no colour for ${colour}`);
  const ch = (i: number) => {
    const c = parseInt(hex!.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [ch(0), ch(1), ch(2)];
}
const ratio = (fore: string, back: string) => {
  const y = (c: [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const [hi, lo] = [y(linearOf(fore)), y(linearOf(back))].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};

describe("field labels on staff screens (B189)", () => {
  // Every pale ground a staff screen draws: white, the role tokens' grounds, and any hue's 50 to 200.
  const grounds = [
    ...new Set(staff.flatMap(({ text }) => [...text.matchAll(/(?<![\w:/-])bg-((?:[a-z]+-(?:50|100|200))|canvas|surface|white|[a-z]+-soft)\b/g)].map((m) => m[1]))),
  ].sort();

  it("are in the muted ink (fg-muted), which reads at 4.5:1 or more on every pale ground a staff form sits on", () => {
    expect(grounds.length).toBeGreaterThan(15);
    expect(grounds).toEqual(expect.arrayContaining(["white", "slate-50", "slate-100", "amber-50", "brand-50", "brand-100", "red-50", "emerald-50"]));
    const short = grounds.filter((g) => ratio("fg-muted", g) < 4.5).map((g) => `${g} ${ratio("fg-muted", g).toFixed(2)}`);
    expect(short).toEqual([]);
  });

  it("would not be in slate-500, which falls under 4.5:1 on the grey and blue tints", () => {
    for (const g of ["slate-100", "slate-200", "brand-100", "red-50"]) expect(ratio("slate-500", g)).toBeLessThan(4.5);
    expect(ratio("slate-500", "white")).toBeGreaterThanOrEqual(4.5);
  });

  it("write no faint grey on a label or a fieldset's legend", () => {
    const faint = staff.flatMap(({ file, text }) =>
      [...text.matchAll(/<(label|legend)\b/g)]
        .map((m) => ({ at: m.index!, tag: openingTag(text, m.index!) }))
        .filter(({ tag }) => /(?<![\w:/-])text-(slate-500|fg-subtle)\b/.test(tag))
        .map(({ at }) => `${file}:${text.slice(0, at).split("\n").length}`)
    );
    expect(faint).toEqual([]);
  });
});

/** A JSX opening tag from its `<` to its `>`, past any `>` inside braces or strings. */
function openingTag(text: string, from: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = from + 1; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return text.slice(from, i + 1);
  }
  return text.slice(from);
}
