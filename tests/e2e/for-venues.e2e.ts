import fs from "fs";
import path from "path";
import type { ChildProcess } from "child_process";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { Browser, BrowserContextOptions } from "playwright-core";
import { launch } from "./browser";
import { startApp } from "./server";

/**
 * The marketplace's page for venues (docs/features/venue-guide.md#the-sales-page) on the production build, checked
 * by axe-core: the page, a choice of two kinds of business and one kind's own page, on a phone and on a laptop, with
 * no serious or critical violation of WCAG 2.0 and 2.1 A and AA; and the guided walkthrough worked by keyboard.
 *
 * Only a marketplace has these pages, and the end-to-end server is not one: where the app under test answers 404,
 * this file starts its own copy of the build as a marketplace (`startApp`) and stops it after.
 */

const AXE = path.join(import.meta.dirname, "..", "..", "node_modules", "axe-core", "axe.min.js");
const PAGES = ["/for-venues", "/for-venues?types=badminton-and-pickleball,gym-and-fitness", "/for-venues/badminton-and-pickleball"];
const DEVICES: Record<string, BrowserContextOptions> = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  laptop: { viewport: { width: 1280, height: 860 } },
};

let browser: Browser;
let url = inject("e2eUrl");
let own: ChildProcess | undefined;

beforeAll(async () => {
  if ((await fetch(`${url}/for-venues`)).status === 404) {
    const app = await startApp({ MYSENAM_MARKETPLACE: "on" });
    own = app.server;
    url = app.url;
  }
  browser = await launch();
});
afterAll(async () => {
  await browser?.close();
  own?.kill("SIGTERM");
});

interface Violation {
  id: string;
  impact: string | null;
  help: string;
  nodes: string[];
}

/** axe-core's WCAG 2.0 and 2.1 A and AA rules on the page as it stands. */
async function axeOn(address: string, device: BrowserContextOptions, then?: (page: import("playwright-core").Page) => Promise<void>): Promise<Violation[]> {
  // The script is put in through the protocol, which the page's content security policy would otherwise refuse.
  const context = await browser.newContext({ ...device, bypassCSP: true });
  const page = await context.newPage();
  try {
    const res = await page.goto(`${url}${address}`, { waitUntil: "load" });
    expect(res?.status(), address).toBe(200);
    // Hydrated: the walkthrough's tabs are there once the page's script has run.
    await page.getByRole("tab").first().waitFor({ timeout: 30_000 });
    if (then) await then(page);
    await page.evaluate(fs.readFileSync(AXE, "utf8"));
    return await page.evaluate(async () => {
      const r = await (window as unknown as { axe: { run: (d: Document, o: object) => Promise<{ violations: { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }[] }> } }).axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")) }));
    });
  } finally {
    await context.close();
  }
}

const serious = (vs: Violation[]) => vs.filter((v) => v.impact === "serious" || v.impact === "critical");

describe("the pages for venues, checked by axe-core", () => {
  for (const address of PAGES)
    for (const [name, device] of Object.entries(DEVICES))
      it(`${address} on a ${name}: no serious or critical violation`, async () => {
        const found = await axeOn(address, device);
        expect(serious(found), JSON.stringify(found, null, 2)).toEqual([]);
      });

  it("the walkthrough on another person's tab and step: still none", async () => {
    const found = await axeOn("/for-venues", DEVICES.laptop, async (page) => {
      await page.getByRole("tab", { name: /Manage today/ }).click();
      await page.getByRole("button", { name: "Next", exact: true }).click();
    });
    expect(serious(found), JSON.stringify(found, null, 2)).toEqual([]);
  });
});

describe("the guided walkthrough", () => {
  it("is worked by keyboard: arrow keys between the people, Next to the following step, and a real screen loads", async () => {
    const context = await browser.newContext(DEVICES.laptop);
    const page = await context.newPage();
    try {
      await page.goto(`${url}/for-venues#see-it`, { waitUntil: "load" });
      const first = page.getByRole("tab", { name: /Try booking/ });
      await first.waitFor({ timeout: 30_000 });
      await first.focus();
      await page.keyboard.press("ArrowRight");
      const desk = page.getByRole("tab", { name: /Manage today/ });
      expect(await desk.getAttribute("aria-selected")).toBe("true");
      expect(await desk.evaluate((el) => el === document.activeElement)).toBe(true);
      const panel = page.getByRole("tabpanel");
      await panel.getByRole("button", { name: "Next", exact: true }).press("Enter");
      await expect.poll(() => panel.getByText(/^Step 2 of 4$/).count()).toBe(1);
      const img = panel.getByRole("img");
      await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth)).toBe(1280);
      expect((await img.getAttribute("alt"))!.length).toBeGreaterThan(40);
    } finally {
      await context.close();
    }
  });
});
