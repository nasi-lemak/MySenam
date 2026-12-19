import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deferDictionaries } from "../src/lib/dictionary-split";
import { DICTIONARIES, LOCALES } from "../src/lib/i18n";
import { dictionaryLoaded, installDictionary } from "../src/lib/i18n-deferred";
import { STAFF_LOCALES } from "../src/lib/staff-locales";
import { STAFF_DICTIONARIES } from "../src/lib/staff-i18n";
import { installStaffDictionary, staffDictionaryLoaded } from "../src/lib/staff-i18n/load";

/**
 * What a phone downloads before a page works (mobile audit, 25 November 2026,
 * docs/audits/mobile-speed-and-accessibility-2026-11-25.md), held where a
 * test can hold it without building: which modules the customer's pages
 * reach by their static imports, and which requests they make unasked.
 * scripts/mobile-audit.mjs measures the built pages themselves.
 */

const ROOT = path.join(import.meta.dirname, "..");

/** A module's imports, `import "x";` among them (a part of the English phrases, lib/phrases/english.ts); not type-only ones. */
const IMPORTS = /^\s*(?:import|export)\s+(?!type\b)(?:[^;]*?from\s+)?["']([^"']+)["']/gms;

/** Every module reached from `entry` by static imports, as the server resolves them (type-only imports and `import()` are not followed). */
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
    for (const m of source.matchAll(IMPORTS)) {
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

describe("the Malay, Chinese and Tamil dictionaries", () => {
  it("are reached by every page only through lib/i18n.ts, whose imports of them the browser bundle defers", () => {
    for (const entry of ["src/app/layout.tsx", "src/components/BookingBoard.tsx", "src/app/my-booking/page.tsx", "src/app/admin/page.tsx"]) {
      const modules = reached(entry);
      expect(modules.has("src/lib/i18n-zh.ts")).toBe(true);
      // Only lib/i18n.ts imports them statically, and that is the import next.config.ts points elsewhere in the browser.
      const importers = [...modules].filter((m) => /from\s+["']\.\/i18n-(ms|zh|ta)["']|from\s+["']@\/lib\/i18n-(ms|zh|ta)["']/.test(fs.readFileSync(path.join(ROOT, m), "utf8")));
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
    expect(ask("./i18n-ms", i18n)).toBe("./i18n-deferred");
    expect(ask("./i18n-ms", path.join(ROOT, "src", "lib", "i18n-deferred.ts"))).toBe("./i18n-ms");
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

/**
 * The modules a route's browser bundle carries before the page works, as the
 * browser's build resolves them: from the root layout, the route's own
 * layouts and its page, every module at or below a "use client" boundary
 * that is reached by a static import, with the dictionaries pointed where
 * next.config.ts points them in the browser (lib/dictionary-split.ts).
 * `import()` is not followed: what a page loads when it is used (a tab, a
 * language) is not part of its first load. Packages (React, Next and the
 * rest of node_modules) are not followed either: this is the application's
 * own code.
 */
function clientGraph(entries: string[]): string[] {
  const resolve = (from: string, written: string): string | null => {
    const asked = { request: written, contextInfo: { issuer: from } };
    deferDictionaries(asked);
    const spec = asked.request;
    const base = spec.startsWith("@/") ? path.join(ROOT, "src", spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
    if (!base) return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")])
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    return null;
  };
  const client = new Set<string>();
  const server = new Set<string>();
  const queue: [string, boolean][] = entries.map((e) => [path.join(ROOT, e), false]);
  while (queue.length) {
    const [file, below] = queue.shift()!;
    const source = fs.readFileSync(file, "utf8");
    // The directive comes first, after any comments.
    const inClient = below || /^\s*["']use client["']/.test(source.replace(/^(\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/)*/, ""));
    const seen = inClient ? client : server;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const m of source.matchAll(IMPORTS)) {
      const next = resolve(file, m[1]);
      if (next) queue.push([next, inClient]);
    }
  }
  return [...client].map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
}

/** The source bytes, in thousands, of the application's own modules a route's browser bundle carries on first load. */
const kilobytes = (modules: string[]) => Math.round(modules.reduce((sum, m) => sum + fs.statSync(path.join(ROOT, m)).size, 0) / 1000);

/**
 * The script budget of the main routes (SYS-P1, product redesign audit of
 * 10 December 2026): the most of the application's own source, in thousands
 * of bytes, that each route's first load may carry, about a tenth above what
 * it carried when the budget was set (11 December 2026; set again when the
 * English dictionary was split by page, 15 December 2026). It is source before
 * minifying and compressing, so it is not what a phone downloads (which
 * scripts/mobile-audit.mjs measures from a build); it is what grows when a
 * page starts carrying more. A route over its budget loads something later
 * (`import()`, as the dashboard's tabs and the dictionaries are), or the
 * budget is raised here with the reason in the same change.
 */
const ROUTES: { route: string; entries: string[]; budget: number }[] = [
  // Lowered on 15 December 2026 when the English dictionary was split by page (B181, ADR 0116): a page carries
  // lib/phrases/common.ts (64 kB) and the parts its client components import, not all 570 kB. Each budget is about a tenth
  // above what the route carried then, measured: / 330 kB (from 837), /venue/[id] 889 (from 1268; it also carries the
  // refusals, errors.ts, for the pass picker's explanations), /my-booking 559 (from 1057), /login 181 (from 686), /play 353
  // (from 823), /classes 531 (from 1029), /tournaments/[id] 500 (from 963), /admin 1444 (from 1923).
  { route: "/", entries: ["src/app/page.tsx"], budget: 365 },
  // Raised on 19 December 2026 from 980: the journey-walk fixes (B284 the guest's weekly sign-in link, B285 the booking's
  // own refusal kept apart from the venue's contact) made /venue/[id] 997 kB.
  { route: "/venue/[id]", entries: ["src/app/venue/[id]/page.tsx"], budget: 1040 },
  // Raised on 19 December 2026 from 615: claiming a booking by its link and the series' week n of m (B302–B311) made
  // /my-booking 617 kB.
  { route: "/my-booking", entries: ["src/app/my-booking/page.tsx"], budget: 650 },
  // Raised on 19 December 2026 from 200: the password field's Show button (ui/PasswordInput.tsx) and its phrases made
  // /login 204 kB.
  { route: "/login", entries: ["src/app/login/page.tsx"], budget: 225 },
  // Raised on 19 December 2026 from 390: the host's plain money summary and Take players again (B286–B292) made /play
  // 391 kB.
  { route: "/play", entries: ["src/app/play/page.tsx"], budget: 420 },
  // Raised on 19 December 2026 from 585: *Copy message* beside each WhatsApp share (ui/CopyButton.tsx) made /classes 587 kB.
  { route: "/classes", entries: ["src/app/classes/page.tsx"], budget: 645 },
  // Raised on 19 December 2026 from 550: a player's result refusals shown beside the result form (refusalText, which
  // carries the refusals in errors.ts) and confirming a walkover (B322–B333) made /tournaments/[id] 629 kB.
  { route: "/tournaments/[id]", entries: ["src/app/tournaments/[id]/layout.tsx", "src/app/tournaments/[id]/page.tsx"], budget: 690 },
  { route: "/admin", entries: ["src/app/admin/layout.tsx", "src/app/admin/page.tsx"], budget: 1590 },
];

describe("each main route's first load", () => {
  for (const { route, entries, budget } of ROUTES)
    it(`${route} stays within its script budget of ${budget} kB of the application's own source`, () => {
      const modules = clientGraph(["src/app/layout.tsx", ...entries]);
      expect(modules.length).toBeGreaterThan(10);
      expect(kilobytes(modules), `${route}: ${modules.length} modules`).toBeLessThanOrEqual(budget);
    });

  it("carries no dictionary but English, and of the English only its own parts: every other language is fetched when a page is in it", () => {
    for (const { route, entries } of ROUTES) {
      const modules = clientGraph(["src/app/layout.tsx", ...entries]);
      expect(modules, route).toContain("src/lib/i18n-deferred.ts");
      const others = modules.filter((m) => /^src\/lib\/i18n-(ms|zh|ta)\.ts$/.test(m) || /^src\/lib\/(staff-i18n\/(ms|zh)|phrases\/(ms|zh|ta))\//.test(m));
      expect(others, route).toEqual([]);
      // Nor what only the server says; and of the English, common.ts and the parts its client components import (B181).
      expect(modules.filter((m) => m === "src/lib/phrases/server.ts"), route).toEqual([]);
      expect(modules, route).toContain("src/lib/phrases/common.ts");
    }
  });
});

describe("the staff dashboard's Malay and Chinese (B95)", () => {
  it("are not in the dashboard's first load: it carries the English and the stand-ins, and the refusals come with a language", () => {
    const modules = clientGraph(["src/app/layout.tsx", "src/app/admin/layout.tsx", "src/app/admin/page.tsx"]);
    expect(modules).toContain("src/lib/staff-i18n/index.ts");
    expect(modules).toContain("src/lib/staff-i18n/bookings.ts");
    expect(modules).toContain("src/lib/staff-i18n/deferred.ts");
    expect(modules).toContain("src/lib/staff-i18n/load.ts");
    const staff = modules.filter((m) => m.startsWith("src/lib/staff-i18n/"));
    expect(staff.filter((m) => /\/(ms|zh)\/|\/all\.ts$|\/refusals\.ts$/.test(m))).toEqual([]);
  });

  it("each come as a chunk of that language alone: its phrases and its own refusals, never the other's nor the English list", () => {
    for (const [locale, other] of [
      ["ms", "zh"],
      ["zh", "ms"],
    ] as const) {
      // What load.ts's import() of the language reaches.
      const chunk = [...reached(`src/lib/staff-i18n/${locale}/index.ts`)];
      expect(chunk).toContain(`src/lib/staff-i18n/${locale}/refusals.ts`);
      expect(chunk.filter((m) => m.startsWith(`src/lib/staff-i18n/${other}/`) || m === "src/lib/staff-i18n/refusals.ts" || m === "src/lib/staff-i18n/all.ts"), locale).toEqual([]);
    }
  });

  it("are pointed at the stand-in from lib/staff-i18n/index.ts only, so the loader's own fetch, and the tests, reach the real ones", () => {
    const staff = (file: string) => path.join(ROOT, "src", "lib", "staff-i18n", file);
    const ask = (request: string, issuer: string) => {
      const resource = { request, contextInfo: { issuer } };
      deferDictionaries(resource);
      return resource.request;
    };
    expect(ask("./ms", staff("index.ts"))).toBe("./deferred");
    expect(ask("./zh", staff("index.ts"))).toBe("./deferred");
    expect(ask("./money", staff("index.ts"))).toBe("./money");
    expect(ask("./ms", staff("load.ts"))).toBe("./ms");
    expect(ask("./zh", staff("all.ts"))).toBe("./zh");
    expect(ask("./ms", path.join(ROOT, "src", "lib", "i18n.ts"))).toBe("./ms");
    // Every client module that names them names them through index.ts, or fetches them with import() (load.ts).
    const sources = clientGraph(["src/app/layout.tsx", "src/app/admin/layout.tsx", "src/app/admin/page.tsx"]).map((m) => [m, fs.readFileSync(path.join(ROOT, m), "utf8")] as const);
    const naming = sources.filter(([, text]) => /from\s+["'](\.\/|@\/lib\/staff-i18n\/)(ms|zh)["']/.test(text)).map(([m]) => m);
    expect(naming).toEqual(["src/lib/staff-i18n/index.ts"]);
  });

  it("are whole on the server and in the tests, and a stand-in is filled in place when one arrives", () => {
    for (const locale of STAFF_LOCALES) expect(staffDictionaryLoaded(locale)).toBe(true);
    expect(STAFF_DICTIONARIES.ms["c.save"]).toBe("Simpan");
    const phrases: Record<string, string> = {};
    const refusals: Record<string, string> = {};
    installStaffDictionary("zh", STAFF_DICTIONARIES.zh, { "Court not found.": "找不到场地。" }, { phrases, refusals });
    expect(phrases["c.save"]).toBe("保存");
    expect(refusals["Court not found."]).toBe("找不到场地。");
  });
});
