#!/usr/bin/env node
/**
 * The screenshots on the sales page of `/for-venues` (docs/features/venue-guide.md#the-sales-page), taken from the
 * application itself at a demo venue:
 *
 *   node scripts/for-venues-shots.mjs --url http://localhost:3123
 *
 * Point it only at a development or staging install with no real customers. The owner signs in (SHOTS_EMAIL and
 * SHOTS_PASSWORD, else the development defaults) and fills the install with the demo fortnight (lib/demo.ts), which
 * refuses an install that has taken a real booking, so a real venue's day can never end up on the page. Then it
 * takes three screens at 1280 × 800: a venue's own booking page as a customer sees it, the front desk's day list and
 * the owner's reports; and writes them to src/assets/for-venues as WebP, where the page imports them from.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import sharp from "sharp";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 ? fallback : (args[i + 1] ?? fallback);
};
const url = flag("--url", undefined);
if (!url) {
  console.error("Give --url, the address of a development or staging install.");
  process.exit(2);
}
const email = process.env.SHOTS_EMAIL || "admin@mysenam.my";
const password = process.env.SHOTS_PASSWORD || "mysenam-admin";
const out = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "src", "assets", "for-venues");
const VIEWPORT = { width: 1280, height: 800 };

/** Where on the page a screen starts: a little above the element given. */
async function top(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`Not on the page: ${selector}`);
  return Math.max(0, Math.round(box.y) - 24);
}

async function save(page, name, y = 0) {
  const png = await page.screenshot({ type: "png", fullPage: y > 0, ...(y > 0 ? { clip: { x: 0, y, ...VIEWPORT } } : {}) });
  const file = path.join(out, `${name}.webp`);
  await sharp(png).webp({ quality: 78 }).toFile(file);
  console.log(`${name}: ${file} (${fs.statSync(file).size} bytes)`);
}

// The browser the project's own browser tests use, else Playwright's default (scripts/mobile-audit.mjs does the same).
const local = process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium";
const browser = await chromium.launch({ executablePath: fs.existsSync(local) ? local : undefined, headless: true });
try {
  const staff = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  await staff.goto(`${url}/admin`, { waitUntil: "load", timeout: 180_000 });
  await staff.fill('input[type="email"]', email);
  await staff.fill('input[type="password"]', password);
  await staff.keyboard.press("Enter");
  await staff.getByRole("navigation", { name: "Dashboard sections" }).waitFor({ timeout: 90_000 });

  // The demo fortnight, or the existing demo moved onto today; refused where anything was sold for real.
  const seeded = await staff.evaluate(async () => {
    const state = await (await fetch("/api/admin/demo")).json();
    const res = await fetch("/api/admin/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.seeded ? { refresh: true } : {}),
    });
    return { status: res.status, body: await res.json() };
  });
  if (seeded.status !== 200) throw new Error(`The demo was refused: ${JSON.stringify(seeded.body)}`);
  // The demo fills the first venue (lib/demo.ts): the customer's screen is that venue's own page.
  const venues = await staff.evaluate(async () => (await (await fetch("/api/venues")).json()).venues ?? []);
  const venue = [...venues].sort((a, b) => a.id - b.id)[0];
  if (!venue) throw new Error("No venue to show.");

  fs.mkdirSync(out, { recursive: true });

  // The front desk's day list, from its search and totals down: the install's own alerts above it are the platform
  // owner's, not what a venue sees.
  await staff.goto(`${url}/admin?tab=bookings`, { waitUntil: "load", timeout: 180_000 });
  await staff.waitForTimeout(4000);
  await save(staff, "desk", await top(staff, 'input[placeholder^="Find a booking"]'));

  // The owner's reports for the demo venue, from the period chosen down.
  await staff.goto(`${url}/admin?tab=reports`, { waitUntil: "load", timeout: 180_000 });
  await staff.waitForTimeout(5000);
  await save(staff, "owner", await top(staff, 'button:has-text("Last 30 days")'));

  // A customer on the venue's own page, signed out.
  const customer = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  await customer.goto(`${url}/venue/${venue.id}`, { waitUntil: "load", timeout: 180_000 });
  await customer.waitForTimeout(4000);
  await save(customer, "customer");
} finally {
  await browser.close();
}
