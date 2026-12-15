#!/usr/bin/env node
/**
 * The staff dashboard's controls as a browser draws them (B97; docs/development/design-system.md#buttons): every
 * visible control a person taps, measured on a phone, two tablets and a desktop with a mouse.
 *
 *   node scripts/mobile-audit.mjs --serve        # a build started and filled with synthetic data; prints its accounts
 *   printf %s "$PASSWORD" | node scripts/measure-staff-targets.mjs --url http://127.0.0.1:3000 --email owner@… --password-stdin
 *   node scripts/measure-staff-targets.mjs --url … --email … --password-stdin --tabs bookings,schedule --json out.json --strict
 *
 * Signs in as the staff account given (`--email`, the password on standard input with `--password-stdin`, else
 * `E2E_OWNER_EMAIL` and `E2E_OWNER_PASSWORD`; an account with a second step, 2FA, cannot be used), then opens each of
 * the dashboard's main tabs (`/admin?tab=…`; `--tabs` chooses) and, on the bookings tab, the walk-in sheet, in each
 * profile (`--profiles` chooses):
 *
 *   - phone: 390 × 844, a touch screen (`hasTouch`, `isMobile`);
 *   - tablet-landscape: 1024 × 768, a touch screen; tablet-portrait: 820 × 1180, a touch screen;
 *   - desktop: 1440 × 900, a mouse.
 *
 * On a touch profile it prints every visible control smaller than 44 × 44 px, its target counted with any invisible
 * area round it (`TAP_HALO`), and any two targets that overlap. On the desktop it prints how many controls are at each
 * height and the ones under 44 px, the staff density a mouse keeps (28 to 36 px), to compare with a run before a
 * change. It says whether each profile's browser matched `(pointer: coarse)`: the rules under test depend on it.
 *
 * A deployment holding synthetic data only, never one with real customers (AGENTS.md). Run by hand; not part of
 * `npm test`, whose tests/measure-staff-targets.test.ts holds this script's own reckoning.
 */
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { withLocalTiles } from "./lib/local-tiles.mjs";

/** The size a thumb needs (WCAG 2.5.5, Apple's and Google's guidance), and WCAG 2.2's minimum (2.5.8). */
export const TOUCH_TARGET = 44;
export const MINIMUM_TARGET = 24;

export const PROFILES = {
  phone: { label: "phone 390×844", touch: true, context: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  "tablet-landscape": { label: "tablet 1024×768", touch: true, context: { viewport: { width: 1024, height: 768 }, hasTouch: true, deviceScaleFactor: 2 } },
  "tablet-portrait": { label: "tablet 820×1180", touch: true, context: { viewport: { width: 820, height: 1180 }, hasTouch: true, deviceScaleFactor: 2 } },
  desktop: { label: "desktop 1440×900, mouse", touch: false, context: { viewport: { width: 1440, height: 900 } } },
};

/** The dashboard's main tabs (src/app/admin/page.tsx `TABS`). */
export const TABS = ["bookings", "schedule", "occupancy", "reports", "courts", "classes", "tournaments", "leagues", "credit", "venues", "guide"];

/** What the command line asks for; the password itself is never here (standard input, or the environment). */
export function parseArgs(argv, env = {}) {
  const value = (name) => {
    const i = argv.indexOf(name);
    if (i === -1) return undefined;
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) throw new Error(`${name} needs a value`);
    return v;
  };
  const list = (name, all) => {
    const v = value(name);
    if (v === undefined) return [...all];
    const asked = v.split(",").map((s) => s.trim()).filter(Boolean);
    const unknown = asked.filter((x) => !all.includes(x));
    if (unknown.length) throw new Error(`${name}: unknown ${unknown.join(", ")} (known: ${all.join(", ")})`);
    return asked;
  };
  if (argv.includes("--password")) throw new Error("--password is not taken: give it on standard input with --password-stdin, or in E2E_OWNER_PASSWORD");
  const url = (value("--url") ?? env.E2E_URL ?? "").replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+/.test(url)) throw new Error("--url (or E2E_URL): the address of a running build, like http://127.0.0.1:3000");
  const email = value("--email") ?? env.E2E_OWNER_EMAIL ?? "";
  if (!email.includes("@")) throw new Error("--email (or E2E_OWNER_EMAIL): a staff account's email");
  return {
    url,
    email,
    passwordStdin: argv.includes("--password-stdin"),
    tabs: list("--tabs", TABS),
    profiles: list("--profiles", Object.keys(PROFILES)),
    json: value("--json") ?? null,
    strict: argv.includes("--strict"),
    sheet: !argv.includes("--no-sheet"),
  };
}

/**
 * A control's target: its box, or the invisible area round it where that is larger (`::after` drawn absolutely, as
 * `.tap-halo` is, centred on the box).
 */
export function targetRect(c) {
  const w = Math.max(c.rect.width, c.halo?.width ?? 0);
  const h = Math.max(c.rect.height, c.halo?.height ?? 0);
  const cx = c.rect.x + c.rect.width / 2;
  const cy = c.rect.y + c.rect.height / 2;
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}

/**
 * Controls that are not judged: a link drawn inline in a line of other text (exempt in WCAG 2.5.8, its size set by the
 * line; counted apart), and a box to tick whose label is the target.
 */
export function judged(c) {
  return !c.inText && !c.labelled;
}

/** On a touch profile, the controls under 44 px either way (and under 24), by their target. */
export function smallTargets(controls) {
  return controls
    .filter(judged)
    .map((c) => ({ ...c, target: targetRect(c) }))
    .filter((c) => c.target.width < TOUCH_TARGET - 0.5 || c.target.height < TOUCH_TARGET - 0.5)
    .map((c) => ({ ...c, under24: c.target.width < MINIMUM_TARGET - 0.5 || c.target.height < MINIMUM_TARGET - 0.5 }));
}

const intersection = (a, b) => {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0.5 && h > 0.5 ? w * h : 0;
};

/**
 * Pairs of controls whose targets overlap, where at least one target reaches past its own box (an invisible area):
 * a tap meant for one could land on the other. Boxes that overlap of themselves (one control inside another) are the
 * page's own layout and not counted.
 */
export function overlappingTargets(controls) {
  const list = controls.filter(judged).map((c) => ({ c, t: targetRect(c), grown: !!c.halo && (c.halo.width > c.rect.width + 0.5 || c.halo.height > c.rect.height + 0.5) }));
  const out = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (!a.grown && !b.grown) continue;
      if (a.c.nested?.includes(b.c.id) || b.c.nested?.includes(a.c.id)) continue;
      if (intersection(a.c.rect, b.c.rect) > 0) continue;
      const area = intersection(a.t, b.t);
      if (area > 0) out.push({ a: a.c, b: b.c, area: Math.round(area) });
    }
  return out;
}

/** How many controls are at each height: under 24, 24–27, 28–36 (the staff density), 37–43, 44 and over. */
export function heightBuckets(controls) {
  const buckets = { "<24": 0, "24-27": 0, "28-36": 0, "37-43": 0, ">=44": 0 };
  for (const c of controls.filter(judged)) {
    const h = Math.round(c.rect.height);
    buckets[h < 24 ? "<24" : h < 28 ? "24-27" : h <= 36 ? "28-36" : h < 44 ? "37-43" : ">=44"]++;
  }
  return buckets;
}

/** The controls under 44 px tall, grouped by height, element and classes, most common first: the staff density as drawn. */
export function compactGroups(controls) {
  const groups = new Map();
  for (const c of controls) {
    const height = Math.round(c.rect.height);
    if (height >= TOUCH_TARGET) continue;
    const key = `${height}|${c.tag}|${c.cls}`;
    const g = groups.get(key) ?? { height, tag: c.tag, cls: c.cls, count: 0, example: c.name, min: Infinity, max: 0 };
    g.count++;
    g.min = Math.min(g.min, Math.round(c.rect.width));
    g.max = Math.max(g.max, Math.round(c.rect.width));
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count || a.height - b.height)
    .map(({ min, max, ...g }) => ({ ...g, widths: min === max ? `${min}` : `${min}–${max}` }));
}

const size = (r) => `${Math.round(r.width)}×${Math.round(r.height)}`;
const describe = (c) => `${c.tag}${c.role ? `[${c.role}]` : ""} "${c.name}"`;

/** One page in one profile, as lines to print. */
export function formatPage({ profile, page, coarse, anyCoarse, controls, error }) {
  const p = PROFILES[profile];
  const head = `${p.label} · ${page}`;
  if (error) return [`${head}: not measured (${error})`];
  const lines = [];
  const media = `pointer:${coarse ? "coarse" : "fine"}${anyCoarse ? ", any-pointer:coarse" : ""}`;
  if (p.touch) {
    const small = smallTargets(controls);
    const overlaps = overlappingTargets(controls);
    lines.push(`${head} (${media}): ${controls.filter(judged).length} controls, ${small.length} under ${TOUCH_TARGET} px (${small.filter((s) => s.under24).length} under ${MINIMUM_TARGET}), ${overlaps.length} overlapping`);
    if (!coarse) lines.push(`  ! this browser did not match (pointer: coarse): the touch sizes were not applied, so this profile measures nothing`);
    for (const s of small) lines.push(`  ${size(s.target)}${s.halo ? ` (drawn ${size(s.rect)})` : ""}  ${describe(s)}  ${s.cls}`);
    for (const o of overlaps) lines.push(`  overlap ${o.area} px²: ${describe(o.a)} and ${describe(o.b)}`);
  } else {
    const all = controls.filter(judged);
    const b = heightBuckets(controls);
    lines.push(`${head} (${media}): ${all.length} controls; heights ${Object.entries(b).map(([k, v]) => `${k}: ${v}`).join(", ")}`);
    for (const g of compactGroups(all)) lines.push(`  ${g.height} px tall ×${g.count} (${g.widths} wide)  ${g.tag} e.g. "${g.example}"  ${g.cls}`);
  }
  const inline = controls.filter((c) => c.inText).length;
  if (inline) lines.push(`  (${inline} links inline in a line of text, not judged)`);
  return lines;
}

/** Runs in the page: every visible control, with its box, any invisible area round it, and what it is. */
export function collectInPage() {
  const SELECTOR =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="link"], label:has(input[type="checkbox"], input[type="radio"])';
  const els = [...document.querySelectorAll(SELECTOR)];
  const ids = new Map(els.map((el, i) => [el, i]));
  const out = [];
  for (const el of els) {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || s.visibility === "hidden" || s.display === "none") continue;
    if (el.closest("[aria-hidden='true'], [inert]")) continue;
    // Visually hidden (sr-only): clipped to nothing.
    if (s.position === "absolute" && r.width <= 1 && r.height <= 1) continue;
    const after = getComputedStyle(el, "::after");
    const halo =
      after.content && after.content !== "none" && after.content !== "normal" && after.position === "absolute"
        ? { width: parseFloat(after.width) || 0, height: parseFloat(after.height) || 0 }
        : null;
    // A link drawn inline among other words (a sentence, or a line like "Name · 012 345 · email"): its line sets its size.
    const parent = el.parentElement;
    const words = (n) => (n.textContent || "").replace(/\s+/g, "");
    const inText =
      el.tagName === "A" &&
      s.display === "inline" &&
      !!parent &&
      ([...parent.childNodes].some((n) => n.nodeType === 3 && words(n)) || (/^(P|LI|SPAN|TD|DD|LABEL|STRONG|EM|SMALL)$/.test(parent.tagName) && words(parent).length > words(el).length));
    // A box to tick inside a label: the label is the target.
    const labelled = el.tagName === "INPUT" && /^(checkbox|radio)$/.test(el.type) && !!el.closest("label");
    const nested = els.filter((o) => o !== el && el.contains(o)).map((o) => ids.get(o));
    out.push({
      id: ids.get(el),
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute("role") || "",
      name: (el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || el.getAttribute("type") || "").trim().replace(/\s+/g, " ").slice(0, 48),
      cls: (el.getAttribute("class") || "").slice(0, 100),
      rect: { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height },
      halo,
      inText,
      labelled,
      nested,
    });
  }
  return { coarse: matchMedia("(pointer: coarse)").matches, anyCoarse: matchMedia("(any-pointer: coarse)").matches, controls: out };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

async function loadPlaywright() {
  for (const name of ["playwright", "playwright-core"]) {
    try {
      return await import(name);
    } catch {
      // the next one
    }
  }
  throw new Error("Playwright is not installed here (neither playwright nor playwright-core)");
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  // The dashboard's panels arrive after its first paint; let them draw.
  await page.waitForTimeout(400);
}

async function measure(page) {
  const { coarse, anyCoarse, controls } = await page.evaluate(collectInPage);
  return { coarse, anyCoarse, controls };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2), process.env);
  const password = opts.passwordStdin ? await readStdin() : (process.env.E2E_OWNER_PASSWORD ?? "");
  if (!password) throw new Error("No password: give it on standard input with --password-stdin, or in E2E_OWNER_PASSWORD");
  const { chromium } = await loadPlaywright();
  // The map's tiles (a venue's pin on its details) are answered locally, never asked of OpenStreetMap (lib/local-tiles.mjs).
  const browser = withLocalTiles(await chromium.launch());
  const results = [];
  let small = 0;
  try {
    for (const profile of opts.profiles) {
      const p = PROFILES[profile];
      const context = await browser.newContext({ ...p.context, locale: "en-GB" });
      try {
        const signIn = await context.request.post(`${opts.url}/api/admin/auth/login`, { data: { email: opts.email, password }, headers: { Origin: opts.url } });
        const body = await signIn.json().catch(() => ({}));
        if (signIn.status() !== 200 || body.twoFactor) {
          results.push({ profile, page: "sign-in", error: body.twoFactor ? "the account asks for a second step (2FA)" : `status ${signIn.status()}` });
          continue;
        }
        const page = await context.newPage();
        if (p.touch) {
          // Touch as Chromium's device mode has it, so (pointer: coarse) matches; reported per page either way.
          const cdp = await context.newCDPSession(page).catch(() => null);
          await cdp?.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }).catch(() => {});
        }
        for (const tab of opts.tabs) {
          const where = `/admin?tab=${tab}`;
          try {
            await page.goto(`${opts.url}${where}`, { waitUntil: "domcontentloaded", timeout: 30000 });
            await settle(page);
            results.push({ profile, page: where, ...(await measure(page)) });
            if (tab === "bookings" && opts.sheet) {
              const walkIn = page.locator('[data-testid="today-walk-in"]').first();
              if (await walkIn.isVisible().catch(() => false)) {
                await walkIn.click();
                await page.waitForTimeout(400);
                results.push({ profile, page: `${where} + walk-in sheet`, ...(await measure(page)) });
                await page.keyboard.press("Escape").catch(() => {});
              }
            }
          } catch (e) {
            results.push({ profile, page: where, error: e instanceof Error ? e.message.split("\n")[0] : String(e) });
          }
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  for (const r of results) {
    for (const line of formatPage(r)) console.log(line);
    if (!r.error && PROFILES[r.profile].touch) small += smallTargets(r.controls).length + overlappingTargets(r.controls).length;
  }
  if (opts.json) fs.writeFileSync(opts.json, JSON.stringify({ measuredAt: new Date().toISOString(), url: opts.url, results }, null, 2));
  if (opts.strict && small > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 2;
  });
