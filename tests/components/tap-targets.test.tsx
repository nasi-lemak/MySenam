// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/venue/1", useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));

import SiteNav from "../../src/components/SiteNav";
import BookingBoard from "../../src/components/BookingBoard";
import { SectionHead } from "../../src/components/home/HomeDiscovery";
import { DeskExtras } from "../../src/components/admin/DeskExtras";
import { STAFF_TAP, STAFF_TAP_ICON, TAP_HALO, buttonClass } from "../../src/components/ui/Button";
import { LanguageProvider } from "../../src/components/Language";
import { forgetSignedInUser } from "../../src/components/signed-in";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Controls a thumb uses, 44 pixels tall on a phone and on any touch screen (B97), beside the booking path's
 * (tests/components/booking-grid-access.test.tsx): the header's links and menu, the home page's chips and *All …*
 * links, the booking form's fields and *Sign in to use your credit or passes*, the map's credit and zoom buttons, and on
 * the dashboard's tablet view the boxes to tick, the note, *+ Extras* and their neighbours.
 *
 * Checked by class, not by measuring: jsdom draws no layout, so this holds that each control asks for 44 px (Tailwind's
 * `min-h-11`) on a phone, and that where a wider screen gives it back its own height, a touch screen does not
 * (`pointer-coarse:min-h-11`). The sizes themselves are measured in a browser by `scripts/mobile-audit.mjs`.
 */

const ROOT = path.join(__dirname, "..", "..");
const source = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

/** 44 px on a phone, and on a touch screen whatever its width. */
function tallOnTouch(className: string): boolean {
  const classes = className.split(/\s+/);
  const phone = classes.includes("min-h-11") || classes.includes("h-11");
  // A breakpoint that gives a smaller height back must be undone on a touch screen.
  const givenBack = classes.some((c) => /^(sm|md|lg|xl):min-h-(?!11$)/.test(c));
  return phone && (!givenBack || classes.includes("pointer-coarse:min-h-11"));
}
/** 44 px on a touch screen (the dashboard, staff density with a mouse). */
const tallOnCoarse = (className: string) => className.split(/\s+/).some((c) => c === "pointer-coarse:min-h-11" || c === "pointer-coarse:h-11");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetSignedInUser();
});

describe("the header, on a phone", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ user: null }), text: async () => '{"user":null}' })));
  });

  it("makes its links, signing in, the language and Menu 44 pixels tall; 36 again only with a mouse on a wide screen", async () => {
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <SiteNav listVenue />
        </LanguageProvider>
      )
    );
    const menu = screen.getByRole("button", { name: "Menu" });
    expect(menu.className).toMatch(/\bmin-h-11\b.*\bmin-w-11\b/);
    await act(async () => void fireEvent.click(menu));
    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThan(6);
    for (const link of links) expect(tallOnTouch(link.className), `${link.textContent}: ${link.className}`).toBe(true);
    // The wide screen's row goes back to 36 px only for a mouse.
    expect(screen.getAllByRole("link", { name: "Book" })[0].className).toMatch(/\blg:min-h-9\b/);
    for (const language of within(document.getElementById("site-menu")!).queryAllByRole("button"))
      expect(tallOnTouch(language.className), language.className).toBe(true);
  });
});

describe("the home page, on a phone", () => {
  it("makes a section's All games link 44 pixels tall", async () => {
    await act(async () => void render(<SectionHead id="g" title="Games" all={{ href: "/play", label: "All games" }} />));
    expect(tallOnTouch(screen.getByRole("link", { name: /All games/ }).className)).toBe(true);
  });

  it("makes the area and facility chips 44 pixels tall (a server component: read from its source)", () => {
    const page = source("src/app/page.tsx");
    const chip = page.match(/const chip = \(on: boolean\) =>\s*`([^`$]*)/)?.[1] ?? "";
    expect(tallOnTouch(chip), chip).toBe(true);
    // Both rows of chips use it.
    expect(page.match(/className=\{chip\(/g)).toHaveLength(2);
  });
});

describe("the booking form, on a phone", () => {
  const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
  const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 120, lengths: null, defaultLength: 60, noticeMinutes: 0 };
  const availability = [
    {
      court: COURT,
      grid: 60,
      unit: 1,
      policy: POLICY,
      starts: [{ minute: 480, maxLength: 120 }],
      slots: [{ minute: 480, hour: 8, available: true, rate: 15, booked: 0, capacity: 1, blocked: false, className: null }],
    },
  ];
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = String(url).includes("/api/availability")
          ? { availability, closure: null, memberRates: false }
          : String(url).includes("/api/quote")
            ? { total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }
            : String(url).includes("/api/auth/me")
              ? { user: null }
              : {};
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
  });

  it("makes every field a guest fills in, Sign in to use your credit or passes and to book every week, 44 pixels tall", async () => {
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
        </LanguageProvider>
      )
    );
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    await act(async () => void fireEvent.click(within(screen.getByRole("table")).getAllByRole("button")[0], { detail: 1 }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    const form = screen.getByTestId("booking-form");
    const fields = [...form.querySelectorAll<HTMLElement>("input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select")];
    // Start, length, name, phone and email at least.
    expect(fields.length).toBeGreaterThanOrEqual(5);
    for (const field of fields) expect(tallOnTouch(field.className), `${field.outerHTML}`).toBe(true);
    expect(tallOnTouch(screen.getByTestId("sign-in-for-credit").className)).toBe(true);
    // A weekly booking needs an account: a guest is offered the sign-in, coming back here, not a choice refused after the form.
    expect(form.textContent).not.toMatch(/Weekly/);
    const weekly = within(screen.getByTestId("weekly-sign-in")).getByRole("link", { name: "Sign in to book the same slot every week." });
    // Back to this very choice, as the credit sign-in is.
    expect(weekly.getAttribute("href")).toMatch(/^\/login\?next=/);
    expect(weekly.getAttribute("href")).toBe(screen.getByTestId("sign-in-for-credit").getAttribute("href"));
    expect(tallOnTouch(weekly.className)).toBe(true);
  });
});

describe("the map", () => {
  it("credits OpenStreetMap under the map, 44 pixels tall, and makes its zoom buttons 44 px on a phone or touch screen", () => {
    expect(source("src/components/PinMap.tsx")).toMatch(/attributionControl: false/);
    const css = source("src/app/globals.css");
    const rule = css.match(/@media \(width < 40rem\), \(pointer: coarse\) \{\s*\.pin-map \.leaflet-control-zoom\.leaflet-bar a \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/width: 44px/);
    expect(rule).toMatch(/height: 44px/);
  });
});

describe("the dashboard on a tablet (a touch screen)", () => {
  it("makes + Extras, its chips, steppers and cancel 44 pixels tall", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ offered: [{ id: 1, name: "Racket", kind: "rental", price: 5, left: null }] }), text: async () => "" }))
    );
    await act(async () => void render(<DeskExtras code="MS-ABC123" confirmed purchases={[]} onDone={() => {}} />));
    const add = screen.getByTestId("desk-extras-add-MS-ABC123");
    expect(tallOnCoarse(add.className), add.className).toBe(true);
    await act(async () => void fireEvent.click(add));
    for (const button of screen.getAllByRole("button")) expect(tallOnCoarse(button.className), button.outerHTML).toBe(true);
  });

  it("makes the note, its history and the weekly chip 44 pixels, and the day's filters' labels (read from the source)", () => {
    const tab = source("src/components/admin/BookingsTab.tsx");
    const note = tab.slice(tab.indexOf("function StaffNote("), tab.indexOf("function TestChip("));
    const buttons = [...note.matchAll(/className="([^"]*)"/g)].map((m) => m[1]);
    expect(buttons).toHaveLength(3);
    for (const c of buttons) expect(tallOnCoarse(c), c).toBe(true);
    const series = tab.slice(tab.indexOf("function SeriesChip("), tab.indexOf("function CheckedPhone("));
    expect(tallOnCoarse(series.match(/className="([^"]*)"/)?.[1] ?? "")).toBe(true);
    const filters = tab.slice(tab.indexOf('data-testid="day-filters"'), tab.indexOf("p8a.day.filterVenue"));
    const labels = [...filters.matchAll(/<label className="([^"]*)"/g)].map((m) => m[1]);
    expect(labels).toHaveLength(2);
    for (const c of labels) expect(tallOnCoarse(c), c).toBe(true);
  });

  it("draws every box to tick at least 24 pixels on a touch screen, where the browser's own is 13", () => {
    const css = source("src/app/globals.css");
    const rule = css.match(/@media \(pointer: coarse\) \{\s*:where\(input\[type="checkbox"\], input\[type="radio"\]\) \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/min-width: 1\.5rem/);
    expect(rule).toMatch(/min-height: 1\.5rem/);
  });
});

describe("the staff dashboard on a touch screen (B97)", () => {
  /**
   * Every staff control is 44 px where the primary pointer is coarse (a phone, a tablet at the counter) and keeps the
   * staff density with a mouse: one drawn at a compact height of its own carries `STAFF_TAP` (or `STAFF_TAP_ICON`);
   * one with none takes 44 px from the dashboard's rule in app/globals.css; one drawn small on purpose has an invisible
   * 44 px target round it (`TAP_HALO`). Measured in a browser by scripts/measure-staff-targets.mjs.
   */
  const COMPACT = /(?:^|[\s`"'])(?:min-h|h)-(?:6|7|8|9|10)(?=[\s`"']|$)/;
  const TOUCH = /pointer-coarse:(?:min-)?h-11|\bSTAFF_TAP(?:_ICON)?\b|\bTAP_HALO\b|tap-halo|\bTAP(?:_NAV)?\b/;
  /** Elements nobody taps: a compact height on one of them is drawing, not a target. */
  const PASSIVE = new Set(["span", "div", "p", "li", "ul", "ol", "img", "svg", "h1", "h2", "h3", "h4", "section", "td", "th", "tr", "table", "pre", "code", "strong", "small"]);

  function files(dir: string): string[] {
    return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith(".tsx") ? [path.join(dir, e.name).split(path.sep).join("/")] : []
    );
  }

  /** Class strings with a compact height of their own and nothing for touch, on anything but a passive element. */
  function compactWithoutTouch(file: string, text = source(file)): string[] {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: string[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) {
        const raw = n.getText(sf);
        if (COMPACT.test(raw) && !TOUCH.test(raw)) {
          let p: ts.Node | undefined = n.parent;
          let tag: string | null = null;
          while (p && !ts.isSourceFile(p)) {
            if (ts.isJsxAttribute(p)) {
              tag = (p.parent.parent as ts.JsxOpeningLikeElement).tagName.getText(sf);
              break;
            }
            if (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) break;
            p = p.parent;
          }
          if (!(tag && PASSIVE.has(tag))) found.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${raw.slice(0, 90)}`);
        }
        return;
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
  }

  it("asks for 44 px on a touch screen only, and changes nothing for a mouse", () => {
    // The primary pointer (pointer-coarse), so a touch laptop used with its trackpad keeps the staff density.
    expect(STAFF_TAP).toBe("pointer-coarse:min-h-11");
    expect(STAFF_TAP_ICON.split(" ").sort()).toEqual(["pointer-coarse:min-h-11", "pointer-coarse:min-w-11"]);
    expect(TAP_HALO).toBe("tap-halo");
    // The shared button: 32 and 40 px with a mouse, 44 on touch.
    const sm = buttonClass({ size: "sm" }).split(" ");
    expect(sm).toContain("min-h-8");
    expect(tallOnCoarse(sm.join(" "))).toBe(true);
    const md = buttonClass({ size: "md" }).split(" ");
    expect(md).toContain("min-h-10");
    expect(tallOnCoarse(md.join(" "))).toBe(true);
    expect(buttonClass({ size: "lg" }).split(" ")).toContain("min-h-11");
  });

  it("gives every staff control drawn at a compact height of its own the touch height too (read from the source)", () => {
    const staff = [...files("src/components/admin"), ...files("src/app/admin"), "src/components/CounterDesk.tsx", "src/components/ChangePassword.tsx"];
    expect(staff.length).toBeGreaterThan(150);
    expect(staff.flatMap((f) => compactWithoutTouch(f))).toEqual([]);
    // It would notice one.
    expect(compactWithoutTouch("Example.tsx", 'const x = <button className="min-h-8 px-2">Go</button>;')).toHaveLength(1);
    expect(compactWithoutTouch("Example.tsx", "const x = <button className={`min-h-8 ${STAFF_TAP} px-2`}>Go</button>;")).toEqual([]);
    expect(compactWithoutTouch("Example.tsx", 'const x = <span className="h-6 w-6" />;')).toEqual([]);
  });

  it("gives every customer control drawn at a compact height of its own the touch height too (B267, read from the source)", () => {
    // The same rule on every other page: a phone sweep on 19 December 2026 found customer controls of 28 to 36 px.
    const staff = new Set([...files("src/components/admin"), ...files("src/app/admin"), "src/components/CounterDesk.tsx", "src/components/ChangePassword.tsx"]);
    const customer = [...files("src/app"), ...files("src/components")].filter((f) => !staff.has(f));
    expect(customer.length).toBeGreaterThan(200);
    expect(customer.flatMap((f) => compactWithoutTouch(f))).toEqual([]);
  });

  it("makes the controls B97 named 44 px on touch: the dashboard's tabs, a booking's actions, the day's chips, the walk-in sheet's", () => {
    const page = source("src/app/admin/page.tsx");
    const tabs = page.slice(page.indexOf('data-testid="dashboard-areas"'), page.indexOf("</nav>", page.indexOf('data-testid="dashboard-areas"')));
    expect(tabs).toMatch(/<button[\s\S]*className=\{`inline-flex min-h-9 \$\{STAFF_TAP\}/);
    const tab = source("src/components/admin/BookingsTab.tsx");
    const actions = tab.slice(tab.indexOf("function RowActions("), tab.indexOf("function NewBooking("));
    // Each action button and the menu's summary, drawn 28 or 32 px with a mouse.
    const sized = [...actions.matchAll(/className=\{?[`"]([^`"]*)[`"]/g)].map((m) => m[1]).filter((c) => /\bmin-h-/.test(c));
    expect(sized.length).toBeGreaterThanOrEqual(10);
    for (const c of sized) expect(c, c).toMatch(/\$\{STAFF_TAP\}|pointer-coarse:min-h-11/);
    expect(tab).toMatch(/const CHIP = `inline-flex min-h-8 \$\{STAFF_TAP\}/);
    const sheet = source("src/components/admin/WalkInSheet.tsx");
    expect(sheet).toMatch(/const field =\s*`mt-1 min-h-8 \$\{STAFF_TAP\}/);
    // Its buttons are the shared one at the staff size, 44 px on touch.
    expect(sheet.match(/size="sm"/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("gives every control without a height of its own 44 px on a primary touch screen, the dashboard's dialogs and customer pages included (B97, B267)", () => {
    const css = source("src/app/globals.css");
    const block = css.slice(css.indexOf("Every control on a touch screen (B97"));
    const base = block.match(/@layer base \{\s*@media \(pointer: coarse\) \{([\s\S]*?)\n {2}\}\n\}/)?.[1] ?? "";
    // Not scoped to a surface: every page, so a dialog drawn into the body (a help tip's) and a customer's page count too.
    expect(base).toMatch(/^\s*:where\(button, a\[href\]/);
    expect(base).not.toMatch(/data-staff-surface/);
    for (const control of ["button", "a[href]", "summary", "select", '[role="tab"]', 'label:has(> input[type="checkbox"]']) expect(base).toContain(control);
    expect(base).toMatch(/min-height: 2\.75rem/);
    expect(base).toMatch(/min-width: 2\.75rem/);
    // Never the secondary pointer: a touch laptop with a mouse keeps the staff density.
    expect(base).not.toMatch(/any-pointer/);
  });

  it("draws the help tip's circle at 28 px with a mouse and 44 px on a primary touch screen, with an invisible 44 px target for a hybrid's touch screen", () => {
    const css = source("src/app/globals.css");
    const halo = css.match(/@media \(any-pointer: coarse\) \{\s*\.tap-halo::after \{([^}]*)\}/)?.[1] ?? "";
    expect(halo).toMatch(/position: absolute/);
    expect(halo).toMatch(/width: max\(100%, 2\.75rem\)/);
    expect(halo).toMatch(/height: max\(100%, 2\.75rem\)/);
    expect(halo).toMatch(/translate\(-50%, -50%\)/);
    // Left as drawn by the dashboard's rule, which would otherwise grow it.
    expect(css).toMatch(/:where\(:not\(\.tap-halo\)\)/);
    const tip = source("src/components/admin/guide/HelpTip.tsx");
    expect(tip).toMatch(/className=\{`\$\{TAP_HALO\} inline-flex h-7 w-7 pointer-coarse:h-11 pointer-coarse:w-11 /);
  });

  it("grows what the measurement found under 44 px on touch: a receipt's link in a table, the footer's links, the language buttons, the set-score box", () => {
    // Found by scripts/measure-staff-targets.mjs on a build (B97): a link alone in a table cell is inline, so the dashboard's
    // min-height does not reach it; these have heights of their own, which win over the dashboard's rule.
    for (const f of ["src/components/admin/ReceiptsPanel.tsx", "src/components/admin/CounterSalesPanel.tsx"])
      expect(source(f)).toMatch(/className=\{`inline-flex items-center text-brand-700 (?:hover:)?underline \$\{STAFF_TAP\}`\}/);
    const footer = source("src/app/layout.tsx").match(/className="inline-flex min-h-9[^"]*"/g) ?? [];
    expect(footer.length).toBeGreaterThanOrEqual(6);
    for (const c of footer) expect(tallOnCoarse(c.slice(11, -1))).toBe(true);
    expect(source("src/components/Language.tsx")).toMatch(/min-w-10 pointer-coarse:min-w-11/);
    expect(source("src/components/admin/TournamentsTab.tsx")).toMatch(/<span className="flex items-center gap-1\.5 pointer-coarse:min-h-11">\s*<input\s+type="checkbox"/);
  });
});
