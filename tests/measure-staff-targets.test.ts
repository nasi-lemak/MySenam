import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as measure from "../scripts/measure-staff-targets.mjs";

/**
 * scripts/measure-staff-targets.mjs measures the staff dashboard's controls in a browser (B97); the browser run is by
 * hand. Here, its own reckoning: what it is asked, a control's target with any invisible area round it, which are
 * under 44 px, which overlap, and what it prints.
 */

type Rect = { x: number; y: number; width: number; height: number };
type Control = { id: number; tag: string; role: string; name: string; cls: string; rect: Rect; halo: { width: number; height: number } | null; inText: boolean; labelled: boolean; nested: number[] };
const m = measure as {
  TABS: string[];
  PROFILES: Record<string, { touch: boolean; context: { viewport: { width: number; height: number }; hasTouch?: boolean; isMobile?: boolean } }>;
  parseArgs: (argv: string[], env?: Record<string, string>) => Record<string, unknown>;
  targetRect: (c: Control) => Rect;
  smallTargets: (cs: Control[]) => (Control & { target: Rect; under24: boolean })[];
  overlappingTargets: (cs: Control[]) => { a: Control; b: Control; area: number }[];
  heightBuckets: (cs: Control[]) => Record<string, number>;
  compactGroups: (cs: Control[]) => { height: number; count: number; widths: string; tag: string }[];
  formatPage: (r: { profile: string; page: string; coarse?: boolean; anyCoarse?: boolean; controls?: Control[]; error?: string }) => string[];
};

let next = 0;
const control = (rect: Rect, more: Partial<Control> = {}): Control => ({ id: next++, tag: "button", role: "", name: `c${next}`, cls: "", rect, halo: null, inText: false, labelled: false, nested: [], ...more });

describe("what it is asked", () => {
  const env = { E2E_URL: "http://127.0.0.1:3000/", E2E_OWNER_EMAIL: "owner@audit.mysenam.test" };

  it("measures every main tab in every profile by default, from the environment's address and account", () => {
    const o = m.parseArgs([], env);
    expect(o.url).toBe("http://127.0.0.1:3000");
    expect(o.email).toBe("owner@audit.mysenam.test");
    expect(o.tabs).toEqual(m.TABS);
    expect(o.profiles).toEqual(["phone", "tablet-landscape", "tablet-portrait", "desktop"]);
    expect(o.passwordStdin).toBe(false);
    expect(o.strict).toBe(false);
  });

  it("takes the address, account, tabs and profiles from the command line, never a password", () => {
    const o = m.parseArgs(["--url", "https://staging.example.test", "--email", "desk@x.test", "--tabs", "bookings,schedule", "--profiles", "phone,desktop", "--password-stdin", "--json", "out.json", "--strict"]);
    expect(o).toMatchObject({ url: "https://staging.example.test", email: "desk@x.test", tabs: ["bookings", "schedule"], profiles: ["phone", "desktop"], passwordStdin: true, json: "out.json", strict: true });
    expect(() => m.parseArgs(["--url", "http://x.test", "--email", "a@b.test", "--password", "secret"])).toThrow(/standard input/);
    expect(() => m.parseArgs(["--email", "a@b.test"])).toThrow(/--url/);
    expect(() => m.parseArgs(["--url", "http://x.test"])).toThrow(/--email/);
    expect(() => m.parseArgs(["--url", "http://x.test", "--email", "a@b.test", "--tabs", "bookings,nowhere"])).toThrow(/unknown nowhere/);
    expect(() => m.parseArgs(["--url", "--email", "a@b.test"])).toThrow(/--url needs a value/);
  });

  it("knows the dashboard's tabs as the dashboard does, and the phone, tablets and desktop asked for", () => {
    const page = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "app", "admin", "page.tsx"), "utf8");
    const tabs = page.match(/const TABS = \[([^\]]*)\]/)?.[1].match(/"[a-z]+"/g)?.map((s) => s.slice(1, -1));
    expect(m.TABS).toEqual(tabs);
    expect(m.PROFILES.phone.context).toMatchObject({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    expect(m.PROFILES["tablet-landscape"].context).toMatchObject({ viewport: { width: 1024, height: 768 }, hasTouch: true });
    expect(m.PROFILES["tablet-portrait"].context).toMatchObject({ viewport: { width: 820, height: 1180 }, hasTouch: true });
    expect(m.PROFILES.desktop.touch).toBe(false);
    expect(m.PROFILES.desktop.context.hasTouch).toBeUndefined();
  });

  it("loads the browser only when run, so this test needs none", () => {
    const script = fs.readFileSync(path.join(import.meta.dirname, "..", "scripts", "measure-staff-targets.mjs"), "utf8");
    expect(script).not.toMatch(/^import .*playwright/m);
  });
});

describe("its reckoning", () => {
  it("counts a control's target as its box, or the invisible area round it where that is larger, centred", () => {
    expect(m.targetRect(control({ x: 10, y: 10, width: 60, height: 32 }))).toEqual({ x: 10, y: 10, width: 60, height: 32 });
    expect(m.targetRect(control({ x: 100, y: 100, width: 28, height: 28 }, { halo: { width: 44, height: 44 } }))).toEqual({ x: 92, y: 92, width: 44, height: 44 });
  });

  it("finds the controls under 44 px, not a link inline in text nor a box whose label is the target", () => {
    const small = control({ x: 0, y: 0, width: 80, height: 32 });
    const tiny = control({ x: 0, y: 50, width: 20, height: 20 });
    const fine = control({ x: 0, y: 100, width: 80, height: 44 });
    const haloed = control({ x: 200, y: 0, width: 28, height: 28 }, { halo: { width: 44, height: 44 } });
    const inline = control({ x: 0, y: 200, width: 60, height: 18 }, { tag: "a", inText: true });
    const box = control({ x: 0, y: 300, width: 13, height: 13 }, { tag: "input", labelled: true });
    const found = m.smallTargets([small, tiny, fine, haloed, inline, box]);
    expect(found.map((f) => f.id)).toEqual([small.id, tiny.id]);
    expect(found.map((f) => f.under24)).toEqual([false, true]);
  });

  it("finds two targets that overlap only where an invisible area reaches past a box, not a page's own nesting", () => {
    const haloed = control({ x: 100, y: 100, width: 28, height: 28 }, { halo: { width: 44, height: 44 } });
    const near = control({ x: 132, y: 100, width: 60, height: 28 }); // 4 px from the box: inside the halo's 8 px
    const far = control({ x: 150, y: 100, width: 60, height: 28 });
    expect(m.overlappingTargets([haloed, near]).map((o) => [o.a.id, o.b.id])).toEqual([[haloed.id, near.id]]);
    expect(m.overlappingTargets([haloed, far])).toEqual([]);
    // Two plain boxes side by side: no target reaches past its box.
    expect(m.overlappingTargets([near, control({ x: 194, y: 100, width: 40, height: 28 })])).toEqual([]);
    // A control inside another (a button in a summary) is the page's layout.
    const outer = control({ x: 0, y: 0, width: 300, height: 44 }, { halo: { width: 320, height: 60 } });
    const inner = control({ x: 10, y: 10, width: 40, height: 24 });
    outer.nested = [inner.id];
    expect(m.overlappingTargets([outer, inner])).toEqual([]);
  });

  it("counts the desktop's heights, the staff density among them, and groups the compact ones", () => {
    const cs = [20, 26, 28, 32, 32, 36, 40, 44, 48].map((h, i) => control({ x: 0, y: i * 50, width: 60 + i, height: h }, { cls: h === 32 ? "min-h-8" : "" }));
    expect(m.heightBuckets(cs)).toEqual({ "<24": 1, "24-27": 1, "28-36": 4, "37-43": 1, ">=44": 2 });
    const groups = m.compactGroups(cs);
    expect(groups[0]).toMatchObject({ height: 32, count: 2, widths: "63–64", tag: "button" });
    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(7);
  });

  it("prints what it found, and says when a touch profile's browser did not match pointer: coarse", () => {
    const cs = [control({ x: 0, y: 0, width: 80, height: 32 }, { name: "Cancel", cls: "min-h-8" }), control({ x: 0, y: 50, width: 80, height: 44 })];
    const phone = m.formatPage({ profile: "phone", page: "/admin?tab=bookings", coarse: true, anyCoarse: true, controls: cs });
    expect(phone[0]).toBe("phone 390×844 · /admin?tab=bookings (pointer:coarse, any-pointer:coarse): 2 controls, 1 under 44 px (0 under 24), 0 overlapping");
    expect(phone[1]).toContain('80×32  button "Cancel"  min-h-8');
    expect(m.formatPage({ profile: "phone", page: "/admin", coarse: false, controls: cs }).join("\n")).toMatch(/did not match \(pointer: coarse\)/);
    const desktop = m.formatPage({ profile: "desktop", page: "/admin", coarse: false, controls: cs });
    expect(desktop[0]).toMatch(/2 controls; heights <24: 0, 24-27: 0, 28-36: 1, 37-43: 0, >=44: 1/);
    expect(desktop[1]).toMatch(/32 px tall ×1 \(80 wide\)/);
    expect(m.formatPage({ profile: "desktop", page: "sign-in", error: "status 401" })).toEqual(["desktop 1440×900, mouse · sign-in: not measured (status 401)"]);
  });
});
