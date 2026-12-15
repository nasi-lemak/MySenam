// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import BottomNav, { bottomNavShown } from "../../src/components/BottomNav";
import { LanguageProvider } from "../../src/components/Language";
import { DICTIONARIES } from "../../src/lib/i18n";

/**
 * The customer's bottom bar on a phone (components/BottomNav.tsx; docs/development/design-system.md#the-bottom-bar-on-a-phone):
 * the header's four destinations, the current one marked, 44 px and more to a thumb, in every customer language; off on
 * staff screens, the pages that pay, sign, sign in or print, and the pages for venue operators; off while a page's own
 * sheet or action bar is at the foot of the screen; and never over the page's last content.
 */

afterEach(() => {
  cleanup();
  pathname = "/";
  vi.unstubAllGlobals();
});

const ROOT = path.join(__dirname, "..", "..");

/** The bar as drawn, once the language's dictionary is in (lib/i18n-deferred.ts); null where it is off. */
async function bar(locale: "en" | "ms" | "zh" | "ta" = "en", classes = true) {
  await act(async () =>
    void render(
      <LanguageProvider locale={locale}>
        <BottomNav classes={classes} />
      </LanguageProvider>
    )
  );
  await act(async () => {});
  return screen.queryByTestId("bottom-nav");
}

describe("the bottom bar", async () => {
  it("offers the header's four destinations, in its order, in every customer language", async () => {
    for (const locale of ["en", "ms", "zh", "ta"] as const) {
      const dict = DICTIONARIES[locale];
      const nav = (await bar(locale))!;
      expect(nav.tagName).toBe("NAV");
      expect(nav.getAttribute("aria-label")).toBe(dict["nav.sections"]);
      const links = within(nav).getAllByRole("link");
      expect(links.map((a) => a.getAttribute("href"))).toEqual(["/search", "/classes", "/play", "/my-booking"]);
      expect(links.map((a) => a.textContent)).toEqual([dict["nav.find"], dict["nav.classes"], dict["nav.play"], dict["nav.myBooking"]]);
      cleanup();
    }
  });

  it("leaves Classes out where the header does (none to find), and keeps the rest", async () => {
    const nav = (await bar("en", false))!;
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Book", "Play", "My Booking"]);
  });

  it("marks the section you are in for a screen reader and underlines it, Play on every page of playing with others", async () => {
    pathname = "/games/groups/7";
    const nav = (await bar())!;
    const current = within(nav).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual(["Play"]);
    expect(current[0].className).toMatch(/\bunderline\b/);
    expect(current[0].className).toMatch(/\bfont-semibold\b/);
    cleanup();
    pathname = "/";
    expect(within((await bar())!).getAllByRole("link").some((a) => a.hasAttribute("aria-current"))).toBe(false);
  });

  it("makes every destination 56 px tall on any screen it is shown on, its words wrapping rather than overflowing", async () => {
    for (const a of within((await bar("ta"))!).getAllByRole("link")) {
      const classes = a.className.split(/\s+/);
      expect(classes, a.textContent ?? "").toContain("min-h-14");
      // No breakpoint gives a smaller height back.
      expect(classes.some((c) => /^(sm|md|lg|xl|pointer-[a-z]+):min-h-/.test(c))).toBe(false);
      expect(classes).toContain("[overflow-wrap:anywhere]");
    }
  });

  it("is fixed at the foot of the screen, above the device's safe area, hidden from 1,024 px up and on paper", async () => {
    const nav = (await bar())!;
    for (const c of ["fixed", "bottom-0", "inset-x-0", "lg:hidden", "print:hidden", "pb-[env(safe-area-inset-bottom)]"]) expect(nav.className.split(/\s+/)).toContain(c);
    // Under the header (z-40) and a dialog (z-50), and under the booking sheet (z-30) where a browser cannot hide it.
    expect(nav.className).toMatch(/\bz-20\b/);
  });

  it("keeps an invisible copy of itself in the page's flow, so the last of the page scrolls clear of it, with nothing to reach in it", async () => {
    await bar("ta");
    const space = document.querySelector('[data-bottom-nav="space"]') as HTMLElement;
    const nav = document.querySelector('[data-bottom-nav="bar"]') as HTMLElement;
    expect(space.getAttribute("aria-hidden")).toBe("true");
    expect(space.className.split(/\s+/)).toEqual(expect.arrayContaining(["invisible", "lg:hidden", "print:hidden", "pb-[env(safe-area-inset-bottom)]"]));
    // The same row and the same words, so the same height at any text size and in any language.
    expect(space.children.length).toBe(nav.children.length);
    expect([...space.children].map((c) => c.textContent)).toEqual([...nav.children].map((c) => c.textContent));
    expect([...space.children].map((c) => c.className)).toEqual([...nav.children].map((c) => c.className.replace(/ hover:\S+/, "").replace(/\s+$/, "")));
    expect(space.querySelectorAll("a, button, [tabindex]")).toHaveLength(0);
    // Before the bar: in the flow at the very end of the page.
    expect(space.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("where the bar is off", async () => {
  it("is off on staff screens, the private links staff, coaches and officials use, and documents to print", async () => {
    for (const p of ["/admin", "/admin/bookings", "/coach/tok", "/coach/tok/guide", "/officials/tok", "/receipt/ABC", "/account-invoice/tok", "/gift/CODE", "/venue/1/poster", "/checkin/entry/3/poster", "/oauth/authorize"])
      expect(bottomNavShown(p), p).toBe(false);
    pathname = "/admin";
    expect(await bar()).toBeNull();
    expect(document.querySelector("[data-bottom-nav]")).toBeNull();
  });

  it("is off on a page whose one job is to pay, agree, book a lesson or sign in, and on the pages for venue operators", async () => {
    for (const p of ["/payments/return", "/split/tok", "/venue/1/gift", "/venue/1/lesson", "/venue/1/waiver", "/login", "/register", "/forgot-password", "/reset-password", "/for-venues", "/for-venues/badminton", "/list-your-venue", "/list-your-venue/confirm", "/pricing"])
      expect(bottomNavShown(p), p).toBe(false);
  });

  it("is on wherever a customer browses or looks after their own bookings", async () => {
    for (const p of ["/", "/search", "/venue/1", "/venue/1/coach/2", "/venue/1/rankings", "/classes", "/play", "/games", "/games/groups/3", "/tournaments/4", "/account", "/account/approvals", "/my-booking", "/messages", "/checkin/tok", "/waitlist/tok", "/coaches", "/paymentsx", "/administrator"])
      expect(bottomNavShown(p), p).toBe(true);
  });

  it("goes while a page shows a sheet or action bar of its own at the foot of the screen, while typing on a touch screen, and on a short screen", async () => {
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8").replace(/\s+/g, " ");
    expect(css).toContain("body:has([data-bottom-action]) [data-bottom-nav] { display: none; }");
    expect(css).toMatch(/@media \(pointer: coarse\) \{ body:has\(:is\(input:not\([^)]*\), textarea, \[contenteditable="true"\]\):focus\) \[data-bottom-nav="bar"\] \{ display: none; \}/);
    expect(css).toContain("@media (max-height: 30rem) { [data-bottom-nav] { display: none; } }");
    // Shown only by rules a browser with :has() but no range queries (Safari 15.4 to 16.3) still reads (B167).
    expect(css).toContain("[data-bottom-nav] { display: none; } @media screen and (max-width: 63.99rem) and (min-height: 30.01rem) { @supports selector(:has(*)) { [data-bottom-nav] { display: grid; } } }");
    for (const range of ["(width < 64rem)", "(height > 30rem)", "(height <= 30rem)"]) expect(css).not.toContain(range);
    // A control given the focus scrolls clear of it (WCAG 2.4.11).
    expect(css).toMatch(/html:has\(\[data-bottom-nav="bar"\]\):not\(:has\(\[data-bottom-action\]\)\) \{ scroll-padding-bottom: calc\(/);
  });

  it("B167: falls back on browsers without :has(), including late and already open actions", async () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const root = document.documentElement;
    const action = document.createElement("div");
    action.setAttribute("data-bottom-action", "");
    document.body.appendChild(action);
    try {
      await bar();
      expect(root.getAttribute("data-bottom-nav-legacy")).toBe("blocked");
      await act(async () => { action.removeAttribute("data-bottom-action"); });
      expect(root.getAttribute("data-bottom-nav-legacy")).toBe("ready");
      await act(async () => { action.setAttribute("data-bottom-action", ""); });
      expect(root.getAttribute("data-bottom-nav-legacy")).toBe("blocked");
      await act(async () => { action.remove(); });
      expect(root.getAttribute("data-bottom-nav-legacy")).toBe("ready");
      cleanup();
      expect(root.hasAttribute("data-bottom-nav-legacy")).toBe(false);
    } finally {
      action.remove();
    }
  });

  it("B167: the legacy fallback tracks editing focus, but not checkbox focus", async () => {
    vi.stubGlobal("CSS", { supports: () => false });
    await bar();
    const input = document.createElement("input");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    document.body.append(input, checkbox);
    try {
      await act(async () => { input.focus(); });
      expect(document.documentElement.getAttribute("data-bottom-nav-legacy")).toBe("typing");
      await act(async () => { checkbox.focus(); });
      expect(document.documentElement.getAttribute("data-bottom-nav-legacy")).toBe("ready");
    } finally {
      input.remove();
      checkbox.remove();
    }
  });

  it("B167: does not add the fallback observer in a browser supporting :has()", async () => {
    vi.stubGlobal("CSS", { supports: () => true });
    await bar();
    expect(document.documentElement.hasAttribute("data-bottom-nav-legacy")).toBe(false);
  });

  it("is told by every customer sheet or bar held at the foot of the screen (`data-bottom-action`)", async () => {
    // Every element outside the staff dashboard drawn `fixed` or `sticky` at `bottom-0` says so, or the bar would cover it.
    const files = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
        const p = path.join(dir, d.name);
        if (d.isDirectory()) return d.name === "admin" ? [] : files(p);
        return p.endsWith(".tsx") ? [p] : [];
      });
    const held: string[] = [];
    const unmarked: string[] = [];
    for (const file of [...files(path.join(ROOT, "src/app")), ...files(path.join(ROOT, "src/components"))]) {
      const text = fs.readFileSync(file, "utf8");
      if (!/bottom-0/.test(text)) continue;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
          const cls = attrs.find((a) => a.name.getText() === "className")?.initializer?.getText() ?? "";
          const words = cls.replace(/[`"'{}$]/g, " ").split(/\s+/);
          if ((words.includes("fixed") || words.includes("sticky")) && words.includes("bottom-0")) {
            const where = `${path.relative(ROOT, file)}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
            held.push(where);
            if (!attrs.some((a) => ["data-bottom-action", "data-bottom-nav"].includes(a.name.getText()))) unmarked.push(where);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    // The booking sheet, its footer, the venue guide's way on, and the bar itself.
    expect(held.length).toBeGreaterThanOrEqual(4);
    expect(unmarked).toEqual([]);
  });
});
