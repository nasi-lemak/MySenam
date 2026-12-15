import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deferDictionaries } from "../src/lib/dictionary-split";
import { DICTIONARIES, EN_PARTS } from "../src/lib/i18n";
import { PROBE } from "../src/lib/i18n-deferred";
import { ENGLISH } from "../src/lib/phrases/english";

/**
 * The English customer phrases are in parts (lib/phrases/<part>.ts, ADR 0116),
 * and in the browser a page carries only lib/phrases/common.ts and the parts
 * its client modules import. A phrase said by a client module whose part that
 * module does not import would be missing in the browser: the page would show
 * its name, and differ from what the server rendered. These tests refuse it,
 * and keep what only the server says out of every browser bundle.
 */

const ROOT = path.join(import.meta.dirname, "..");
const PHRASES = path.join(ROOT, "src", "lib", "phrases");
const LANGUAGES = ["ms", "zh", "ta"] as const;

/** A part's file name from its name in `EN_PARTS` (`forVenues` is for-venues.ts). */
const fileOf = (part: string) => part.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const PARTS = Object.keys(EN_PARTS).map(fileOf);
const partKeys = Object.fromEntries(Object.entries(EN_PARTS).map(([name, phrases]) => [fileOf(name), Object.keys(phrases)])) as Record<string, string[]>;
const KEYS = Object.keys(DICTIONARIES.en);
const KEY_SET = new Set(KEYS);
const PART_OF = new Map(Object.entries(partKeys).flatMap(([part, keys]) => keys.map((k) => [k, part] as const)));

const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join("/");
const read = (file: string) => fs.readFileSync(file, "utf8");
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^;]*?from\s+)?["']([^"']+)["']/gms;
const DYNAMIC = /\bimport\(\s*["']([^"']+)["']\s*\)/g;

/** Where a module's import lands in the browser's build (lib/dictionary-split.ts), or null for a package. */
function resolve(from: string, written: string): string | null {
  const asked = { request: written, contextInfo: { issuer: from } };
  deferDictionaries(asked);
  const spec = asked.request;
  const base = spec.startsWith("@/") ? path.join(ROOT, "src", spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")])
    if (fs.existsSync(c) && fs.statSync(c).isFile() && /\.tsx?$/.test(c)) return c;
  return null;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

const directive = (source: string) => /^\s*["']use client["']/.test(source.replace(/^(\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/)*/, ""));

/**
 * Every module that can run in the browser: each "use client" module and all
 * it reaches, by static imports and by `import()` (a tab or a language loaded
 * when used is in the browser too), as the browser's build resolves them.
 */
function browserModules(): Set<string> {
  const seen = new Set<string>();
  const queue = walk(path.join(ROOT, "src")).filter((f) => directive(read(f)));
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = read(file);
    for (const re of [IMPORT, DYNAMIC])
      for (const m of source.matchAll(re)) {
        const next = resolve(file, m[1]);
        if (next) queue.push(next);
      }
  }
  return seen;
}
const BROWSER = browserModules();

/**
 * The phrases a module names, as the dictionaries' keys: a string that is a
 * key, a counted phrase's stem (`t.plural("x.items", n)` says `x.items_one`
 * or `x.items_other`), and every key a template or a sum begins
 * (`` t(`games.level.${level}`) ``, `"fac." + key`).
 */
function named(source: string): Set<string> {
  const found = new Set<string>();
  for (const m of source.matchAll(/["'`]([\w.-]+)["'`]/g)) {
    if (KEY_SET.has(m[1])) found.add(m[1]);
    if (KEY_SET.has(`${m[1]}_one`)) found.add(`${m[1]}_one`).add(`${m[1]}_other`);
  }
  for (const m of [...source.matchAll(/`([\w-]+\.[\w.-]*)\$\{/g), ...source.matchAll(/["']([\w-]+\.[\w.-]*\.)["']\s*\+/g)])
    for (const k of KEYS) if (k.startsWith(m[1])) found.add(k);
  return found;
}

/** The parts a module imports itself (`import "@/lib/phrases/venue";`). */
function importedParts(file: string, source: string): Set<string> {
  const parts = new Set<string>();
  for (const m of source.matchAll(IMPORT)) {
    const spec = m[1].startsWith("@/") ? path.join(ROOT, "src", m[1].slice(2)) : m[1].startsWith(".") ? path.resolve(path.dirname(file), m[1]) : "";
    if (path.dirname(spec) === PHRASES) parts.add(path.basename(spec));
  }
  return parts;
}

/** The dictionaries themselves, which name every key; the staff dictionaries, whose keys are their own. */
const DICTIONARY = /^src\/lib\/(i18n(-ms|-zh|-ta|-deferred)?\.ts|phrases\/|staff-i18n\/)/;

describe("the English parts", () => {
  it("hold every phrase once, all imported by lib/i18n.ts, one file each in lib/phrases/", () => {
    const files = fs.readdirSync(PHRASES).filter((f) => f.endsWith(".ts") && !["english.ts", "stand-in.ts"].includes(f)).map((f) => f.slice(0, -3));
    expect(files.sort()).toEqual([...PARTS].sort());
    const all = Object.values(partKeys).flat();
    expect(all.length).toBe(new Set(all).size);
    expect(new Set(all)).toEqual(KEY_SET);
    // What the server and the tests read is the parts, filled in as they were imported.
    expect(DICTIONARIES.en).toBe(ENGLISH);
    expect(KEYS.length).toBeGreaterThan(7000);
  });

  it("are each said in Malay, Chinese and Tamil by a file of the same name with the same keys", async () => {
    for (const lang of LANGUAGES)
      for (const part of PARTS) {
        const said = (await import(`../src/lib/phrases/${lang}/${part}.ts`)).default as Record<string, string>;
        expect(Object.keys(said).sort(), `${lang}/${part}`).toEqual([...partKeys[part]].sort());
      }
  });

  it("are pointed at the stand-in in the browser, from lib/i18n.ts only, all but common.ts", () => {
    const i18n = path.join(ROOT, "src", "lib", "i18n.ts");
    const ask = (request: string, issuer: string) => {
      const resource = { request, contextInfo: { issuer } };
      deferDictionaries(resource);
      return resource.request;
    };
    for (const part of PARTS) expect(ask(`./phrases/${part}`, i18n)).toBe(part === "common" ? "./phrases/common" : "./phrases/stand-in");
    expect(ask("./phrases/english", i18n)).toBe("./phrases/english");
    // A client module's own import of a part, and a language's chunk, reach the real files.
    expect(ask("@/lib/phrases/venue", path.join(ROOT, "src", "components", "BookingBoard.tsx"))).toBe("@/lib/phrases/venue");
    expect(ask("./phrases/competitions", path.join(ROOT, "src", "lib", "result-text.ts"))).toBe("./phrases/competitions");
    expect(ask("./server", path.join(PHRASES, "ms", "index.ts"))).toBe("./server");
    const source = read(i18n);
    for (const part of PARTS) expect(source, part).toContain(`from "./phrases/${part}"`);
  });

  it("keep the phrase that tells a language's chunk has arrived in common.ts, which every page carries", () => {
    expect(partKeys.common).toContain(PROBE);
  });
});

describe("a client module", () => {
  it("says only phrases of common.ts and of the parts it imports", () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const file of BROWSER) {
      const m = rel(file);
      if (DICTIONARY.test(m)) continue;
      const source = read(file);
      const parts = importedParts(file, source);
      for (const key of named(source)) {
        checked++;
        const part = PART_OF.get(key)!;
        if (part !== "common" && !parts.has(part)) wrong.push(`${m}: "${key}" is in lib/phrases/${part}.ts, which it does not import`);
      }
    }
    expect(checked).toBeGreaterThan(3000);
    expect(wrong).toEqual([]);
  });

  it("that says a refusal by its code (errorText) imports errors.ts, where the refusals are", () => {
    const wrong = [...BROWSER]
      .filter((file) => !DICTIONARY.test(rel(file)))
      .filter((file) => /\berrorText\(/.test(read(file)) && !/function errorText\(/.test(read(file)))
      .filter((file) => !importedParts(file, read(file)).has("errors"))
      .map(rel);
    expect(wrong).toEqual([]);
  });

  it("imports no part of another language, nor the server's: the browser reaches neither but by a language's own chunk", () => {
    const wrong: string[] = [];
    for (const file of BROWSER) {
      const m = rel(file);
      if (DICTIONARY.test(m)) continue;
      for (const spec of [...read(file).matchAll(IMPORT)].map((x) => x[1]))
        if (/(^|\/)phrases\/(server|ms|zh|ta)(\/|$)/.test(spec) || /(^|\/)i18n-(ms|zh|ta)$/.test(spec)) wrong.push(`${m}: ${spec}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe("what only the server says", () => {
  it("is in no browser bundle, in any language: no module the browser can load reaches a server part", () => {
    const server = [...BROWSER].map(rel).filter((m) => /^src\/lib\/phrases\/((ms|zh|ta)\/)?server\.ts$/.test(m) || /^src\/lib\/i18n-(ms|zh|ta)\.ts$/.test(m));
    expect(server).toEqual([]);
    // The languages' chunks are in the browser (fetched when a page is in one), and hold every part but the server's.
    for (const lang of LANGUAGES) {
      expect(BROWSER.has(path.join(PHRASES, lang, "index.ts")), lang).toBe(true);
      expect(BROWSER.has(path.join(PHRASES, lang, "venue.ts")), lang).toBe(true);
    }
  });

  it("is said by no client module", () => {
    const server = new Set(partKeys.server);
    const said = [...BROWSER].filter((f) => !DICTIONARY.test(rel(f))).flatMap((f) => [...named(read(f))].filter((k) => server.has(k)).map((k) => `${rel(f)}: ${k}`));
    expect(said).toEqual([]);
    expect(server.size).toBeGreaterThan(1000);
  });

  it("is whole on the server and in the tests, in every language", () => {
    for (const lang of LANGUAGES) for (const key of partKeys.server) expect(DICTIONARIES[lang][key as keyof (typeof DICTIONARIES)["en"]], `${lang} ${key}`).toBeTruthy();
  });
});

describe("a language's chunk", () => {
  it("is every part but the server's, with the refusals keyed on their English", async () => {
    const browserKeys = KEYS.filter((k) => PART_OF.get(k) !== "server").sort();
    const chunks = {
      ms: (await import("../src/lib/phrases/ms")) as Record<string, unknown>,
      zh: (await import("../src/lib/phrases/zh")) as Record<string, unknown>,
      ta: (await import("../src/lib/phrases/ta")) as Record<string, unknown>,
    };
    for (const lang of LANGUAGES) {
      const chunk = chunks[lang];
      expect(Object.keys(chunk[`${lang.toUpperCase()}_PAGES`] as object).sort(), lang).toEqual(browserKeys);
      expect(Object.keys(chunk[`CUSTOMER_ERRORS_${lang.toUpperCase()}`] as object).length, lang).toBeGreaterThan(10);
    }
  });
});
