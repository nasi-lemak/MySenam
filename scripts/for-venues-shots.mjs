#!/usr/bin/env node
/**
 * The screenshots on the sales page of `/for-venues` (docs/features/venue-guide.md#the-screens), taken from the
 * application itself at a demo venue:
 *
 *   node scripts/for-venues-shots.mjs --url http://localhost:3123
 *
 * Point it only at a development or staging install with no real customers. The owner signs in (SHOTS_EMAIL and
 * SHOTS_PASSWORD, else the development defaults) and fills the install with the demo fortnight (lib/demo.ts), which
 * refuses an install that has taken a real booking, so a real venue's day can never end up on the page. Then it takes
 * the screens of the guided walkthrough at 1280 × 800, three or four for each of the three people it follows, and
 * writes them to src/assets/for-venues as WebP, where `src/components/fit/shots.ts` imports them from:
 *
 *   - the customer: the venue's own booking page; the booking sheet of a free hour, with its price; and My Booking,
 *     found by the code and phone number of a booking the demo invented;
 *   - the front desk: the day list; the court schedule; a booking being taken at the counter, with how it was paid;
 *     and the cash-up, after the desk has taken three of today's invented bookings as paid (cash, QR, cash);
 *   - the owner: the courts' off-peak and peak rates; the reports; and, further down them, how full each hour of the
 *     week was and how hard each court worked.
 *
 * It books nothing: the sheet and the counter form are left unsent, since a booking it made would be a real one and
 * would end the demo (`hasRealBookings`). Marking three invented bookings paid writes to the demo only, which the next
 * reload clears. A staff screen is clipped from its own toolbar down, so the install's alerts above it (the platform
 * owner's, not a venue's) stay out of the picture.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { withLocalTiles } from "./lib/local-tiles.mjs";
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
const LOAD = { waitUntil: "load", timeout: 180_000 };

/** Where on the page a screen starts: a little above the element given. */
async function top(page, locator, above = 24) {
  const target = typeof locator === "string" ? page.locator(locator) : locator;
  await target.first().waitFor({ timeout: 60_000 });
  const box = await target.first().boundingBox();
  if (!box) throw new Error(`Not on the page: ${locator}`);
  return Math.max(0, Math.round(box.y) - above);
}

async function save(page, name, y = 0) {
  const png = await page.screenshot({ type: "png", fullPage: y > 0, ...(y > 0 ? { clip: { x: 0, y, ...VIEWPORT } } : {}) });
  const file = path.join(out, `${name}.webp`);
  await sharp(png).webp({ quality: 74, effort: 6 }).toFile(file);
  console.log(`${name}: ${file} (${fs.statSync(file).size} bytes)`);
}

/** The owner's own request, from the signed-in page, as its screens make them. */
const call = (page, method, address, body) =>
  page.evaluate(
    async ([m, a, b]) => {
      const res = await fetch(a, { method: m, headers: { "Content-Type": "application/json" }, body: b === null ? undefined : JSON.stringify(b) });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    },
    [method, address, body ?? null]
  );

// The browser the project's own browser tests use, else Playwright's default (scripts/mobile-audit.mjs does the same).
const local = process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium";
// The map's tiles are answered locally, never asked of OpenStreetMap (lib/local-tiles.mjs).
const browser = withLocalTiles(await chromium.launch({ executablePath: fs.existsSync(local) ? local : undefined, headless: true }));
try {
  const staff = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  await staff.goto(`${url}/admin`, LOAD);
  await staff.fill('input[type="email"]', email);
  await staff.fill('input[type="password"]', password);
  await staff.keyboard.press("Enter");
  await staff.getByRole("navigation", { name: "Dashboard sections" }).waitFor({ timeout: 90_000 });

  // The demo fortnight, or the existing demo moved onto today; refused where anything was sold for real.
  const state = await call(staff, "GET", "/api/admin/demo");
  const seeded = await call(staff, "POST", "/api/admin/demo", state.body.seeded ? { refresh: true } : {});
  if (seeded.status !== 200) throw new Error(`The demo was refused: ${JSON.stringify(seeded.body)}`);
  // The demo fills the first venue (lib/demo.ts): every screen is of that venue.
  const venues = (await call(staff, "GET", "/api/venues")).body.venues ?? [];
  const venue = [...venues].sort((a, b) => a.id - b.id)[0];
  if (!venue) throw new Error("No venue to show.");
  const sport = venue.courts[0].sport;

  fs.mkdirSync(out, { recursive: true });

  // ------------------------------------------------------------------ the front desk

  // The day list, from its search and totals down; its day is the install's today, which every other screen uses.
  await staff.goto(`${url}/admin?tab=bookings`, LOAD);
  await staff.waitForTimeout(4000);
  const today = await staff.locator('main input[type="date"]').first().inputValue();
  await save(staff, "desk", await top(staff, 'input[placeholder^="Find a booking"]'));
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);

  // The court schedule: the venue's day, court by court and hour by hour.
  await staff.goto(`${url}/admin?tab=schedule`, LOAD);
  await staff.waitForTimeout(4000);
  await save(staff, "desk-schedule", await top(staff, 'input[placeholder^="Block reason"]', 20));

  // A booking at the counter: the venue's own page as staff open it from New booking, a free hour chosen, the form
  // filled in and left unsent (a booking made here would be a real one).
  await staff.goto(`${url}/venue/${venue.id}?date=${today}&desk=1&sport=${sport}`, LOAD);
  await staff.waitForTimeout(3000);
  await staff.locator("main table button:not([disabled])").filter({ hasText: /^\d/ }).last().click();
  const counter = staff.getByTestId("booking-form");
  await counter.waitFor({ timeout: 60_000 });
  await counter.getByLabel("Phone", { exact: true }).fill("012-345 6789");
  await counter.getByLabel("Name", { exact: true }).fill("Walk-in");
  await staff.waitForTimeout(1000);
  await save(staff, "desk-counter", await top(staff, "main h1"));

  // The cash-up, once the desk has taken three of today's invented bookings as paid at the counter.
  const day = (await call(staff, "GET", `/api/admin/bookings?date=${today}`)).body.bookings ?? [];
  const unpaid = day.filter((b) => b.venueId === venue.id && b.status === "confirmed" && b.paymentStatus === "unpaid");
  for (const [i, via] of ["cash", "qr", "cash"].entries()) {
    if (!unpaid[i]) break;
    const paid = await call(staff, "POST", "/api/admin/payments", { code: unpaid[i].code, paid: true, via });
    if (paid.status !== 200) throw new Error(`Marking a demo booking paid was refused: ${JSON.stringify(paid.body)}`);
  }
  await staff.goto(`${url}/admin?tab=credit`, LOAD);
  await staff.waitForTimeout(4000);
  await save(staff, "desk-cashup", await top(staff, staff.getByRole("heading", { name: "Cash-up", exact: true })));

  // ------------------------------------------------------------------ the owner

  // The courts' rates: off-peak and peak, by court, from the venue chosen down.
  await staff.goto(`${url}/admin?tab=courts`, LOAD);
  await staff.waitForTimeout(4000);
  await save(staff, "owner-prices", await top(staff, 'th:has-text("Off-peak")', 72));

  // The reports for the demo venue, from the period chosen down.
  await staff.goto(`${url}/admin?tab=reports`, LOAD);
  await staff.waitForTimeout(5000);
  await save(staff, "owner", await top(staff, 'button:has-text("Last 30 days")'));
  // Further down the same reports: how full each hour of the week was, and how hard each court worked.
  await save(staff, "owner-occupancy", await top(staff, staff.getByText("How full each hour of the week was", { exact: true })));

  // ------------------------------------------------------------------ the customer, signed out

  const customer = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  // The venue's own page.
  await customer.goto(`${url}/venue/${venue.id}`, LOAD);
  await customer.waitForTimeout(4000);
  await save(customer, "customer");

  // Tomorrow's free hour chosen: the booking sheet with its price, left unsent.
  await customer.goto(`${url}/venue/${venue.id}?date=${tomorrow}&sport=${sport}`, LOAD);
  await customer.waitForTimeout(3000);
  await customer.locator("main table button:not([disabled])").filter({ hasText: /^\d/ }).nth(8).click();
  await customer.getByTestId("booking-form").waitFor({ timeout: 60_000 });
  await customer.waitForTimeout(1500);
  await save(customer, "customer-sheet");

  // My Booking, found by the code and phone number of a booking the demo invented for tomorrow.
  const ahead = (await call(staff, "GET", `/api/admin/bookings?date=${tomorrow}`)).body.bookings ?? [];
  const mine = ahead.find((b) => b.venueId === venue.id && b.status === "confirmed" && b.phone);
  if (!mine) throw new Error("No invented booking for tomorrow to look up.");
  await customer.goto(`${url}/my-booking`, LOAD);
  await customer.waitForTimeout(2000);
  const find = customer.getByTestId("my-booking-find");
  if (await find.isVisible().catch(() => false)) await find.click();
  await customer.getByPlaceholder("MS-XXXXXX").fill(mine.code);
  await customer.locator('input[type="tel"]').first().fill(mine.phone);
  await customer.locator('form button[type="submit"]').first().click();
  await customer.getByText(mine.code).first().waitFor({ timeout: 60_000 });
  await customer.waitForTimeout(2000);
  await save(customer, "customer-booking");
} finally {
  await browser.close();
}
