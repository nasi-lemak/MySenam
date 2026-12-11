// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/venue/1", useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));

import SiteNav from "../../src/components/SiteNav";
import BookingBoard from "../../src/components/BookingBoard";
import { SectionHead } from "../../src/components/home/HomeDiscovery";
import { DeskExtras } from "../../src/components/admin/DeskExtras";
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

  it("makes every field a guest fills in, and Sign in to use your credit or passes, 44 pixels tall", async () => {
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
    // Start, length, name, phone, email and repeat at least.
    expect(fields.length).toBeGreaterThanOrEqual(6);
    for (const field of fields) expect(tallOnTouch(field.className), `${field.outerHTML}`).toBe(true);
    expect(tallOnTouch(screen.getByTestId("sign-in-for-credit").className)).toBe(true);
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
