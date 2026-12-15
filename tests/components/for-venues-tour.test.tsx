// @vitest-environment jsdom
import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";

import ProductTour, { TOUR } from "../../src/components/fit/ProductTour";
import Walkthrough, { type WalkthroughText } from "../../src/components/fit/Walkthrough";
import { SHOTS } from "../../src/components/fit/shots";
import { LOCALES, translator } from "../../src/lib/i18n";
import { REAL_SCREENS, realAltKey, realTextKey, realTitleKey } from "../../src/lib/guide/public/model";
import { presentWorkflows } from "../../src/lib/guide/public/present";
import { fitView } from "../../src/lib/guide/public/view";
import { STEP_LIST } from "../../src/lib/guide/public/steps";

/**
 * The sales page's real screens (docs/features/venue-guide.md#the-screens): the guided walkthrough of three people's
 * steps, every one a screenshot at the demo venue that exists, said in every language, listed in full without script
 * and a set of tabs and steps with it; and the journey steps that show the real screen of themselves.
 */

afterEach(cleanup);
const t = translator("en");
const ASSETS = path.join(import.meta.dirname, "..", "..", "src", "assets", "for-venues");

describe("the real screens", () => {
  it("each has its picture, at most 70 KB, 1280 × 800, and its words in all four languages", () => {
    expect(Object.keys(SHOTS).sort()).toEqual([...REAL_SCREENS].sort());
    for (const name of REAL_SCREENS) {
      const file = path.join(ASSETS, `${name}.webp`);
      expect(fs.existsSync(file), name).toBe(true);
      expect(fs.statSync(file).size, name).toBeLessThanOrEqual(70 * 1024);
      expect(SHOTS[name]).toMatchObject({ width: 1280, height: 800 });
      for (const locale of LOCALES) {
        const tl = translator(locale);
        for (const key of [realTitleKey(name), realTextKey(name), realAltKey(name)]) {
          const said = tl(key);
          expect(said, `${locale} ${key}`).not.toBe(key);
          expect(said.length, `${locale} ${key}`).toBeGreaterThan(3);
        }
      }
    }
  });

  it("the walkthrough uses every screen once, three or four for each of the three people", () => {
    expect(TOUR.map((r) => r.id)).toEqual(["customer", "desk", "owner"]);
    for (const r of TOUR) expect(r.steps.length).toBeGreaterThanOrEqual(3);
    for (const r of TOUR) expect(r.steps.length).toBeLessThanOrEqual(4);
    expect(TOUR.flatMap((r) => r.steps).sort()).toEqual([...REAL_SCREENS].sort());
  });

  it("every journey step that names a real screen names one that exists", () => {
    const withScreen = STEP_LIST.filter((s) => s.real);
    expect(withScreen.map((s) => s.id).sort()).toEqual(["cash-up", "choose", "counter-start", "day-list", "price", "reports"]);
    for (const s of withScreen) expect(SHOTS[s.real!], s.id).toBeDefined();
  });
});

describe("the guided walkthrough", () => {
  it("without script lists every person's every step: a picture with its alt text, size and lazy loading, and its words", () => {
    const markup = renderToString(<ProductTour t={t} />);
    const doc = new DOMParser().parseFromString(markup, "text/html");
    const imgs = [...doc.querySelectorAll("img")];
    expect(imgs.length).toBe(REAL_SCREENS.length);
    for (const img of imgs) {
      expect(img.getAttribute("alt")!.length).toBeGreaterThan(40);
      expect(img.getAttribute("width")).toBe("1280");
      expect(img.getAttribute("height")).toBe("800");
      expect(img.getAttribute("loading")).toBe("lazy");
    }
    expect(doc.querySelectorAll("button").length).toBe(0);
    expect(doc.querySelectorAll("[hidden]").length).toBe(0);
    const words = doc.body.textContent!;
    for (const label of ["Try booking", "Manage today", "Run the business"]) expect(words).toContain(label);
    for (const name of REAL_SCREENS) expect(words).toContain(t(realTextKey(name)));
    expect(words).toContain("There is no live copy of the application to click through");
    expect(words).toContain("set up a draft venue");
    expect(words).toContain("the customers, numbers and bookings are invented");
  });

  it("with script is three tabs, one step at a time, Previous and Next, arrow keys between the tabs", () => {
    render(<ProductTour t={t} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((b) => b.textContent)).toEqual(["Try bookingYour customers", "Manage todayThe front desk", "Run the businessOwners and managers"]);
    expect(tabs.map((b) => b.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(screen.getAllByRole("img").length).toBe(1);
    expect(screen.getByRole("img").getAttribute("alt")).toBe(t(realAltKey("customer")));
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("img").getAttribute("alt")).toBe(t(realAltKey("customer-sheet")));
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    // A step chosen from the list.
    fireEvent.click(screen.getByRole("button", { name: /Find the booking again/ }));
    expect(screen.getByRole("img").getAttribute("alt")).toBe(t(realAltKey("customer-booking")));
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    // The arrow key moves to the front desk's tab, its panel shown and focus on it.
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[1]);
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(tabs[1].id);
    expect(screen.getByRole("img").getAttribute("alt")).toBe(t(realAltKey("desk")));
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(screen.getByRole("img").getAttribute("alt")).toBe(t(realAltKey("owner-prices")));
  });
});

describe("a journey step with a real screen", () => {
  const TEXT: WalkthroughText = {
    stepN: t("fit.step.n"),
    previous: t("fit.step.prev"),
    next: t("fit.step.next"),
    sees: t("fit.label.sees"),
    checks: t("fit.label.checks"),
    relies: t("fit.label.relies"),
    notSupported: t("fit.label.notSupported"),
    instead: t("fit.label.instead"),
    illustration: t("fit.illustration"),
    screenOf: t("fit.screen.of"),
    realScreen: t("fv.shot.real"),
  };
  const booking = presentWorkflows(fitView({ types: ["badminton-and-pickleball"], activities: [] }), t).find((w) => w.id === "court-booking")!;

  it("shows that screen, labelled as a real screen at a demo venue, and the illustration where there is none", () => {
    const markup = renderToString(<Walkthrough steps={booking.steps} text={TEXT} />);
    const doc = new DOMParser().parseFromString(markup, "text/html");
    const items = [...doc.querySelectorAll("ol > li")];
    booking.steps.forEach((s, i) => {
      const img = items[i].querySelector("img");
      if (s.real) {
        expect(img, s.id).not.toBeNull();
        expect(img!.getAttribute("alt")).toBe(t(realAltKey(s.real.name)));
        expect(img!.getAttribute("src")).toBe(SHOTS[s.real.name].src);
        expect(items[i].textContent).toContain("Real screen at a demo venue");
        expect(items[i].querySelector('figure[aria-label^="Illustrated screen"]')).toBeNull();
      } else {
        expect(img, s.id).toBeNull();
        expect(items[i].querySelector('figure[aria-label^="Illustrated screen"]')).not.toBeNull();
      }
    });
    expect(booking.steps.filter((s) => s.real).map((s) => s.id)).toEqual(expect.arrayContaining(["choose", "price", "day-list"]));
  });
});
