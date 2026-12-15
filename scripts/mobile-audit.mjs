#!/usr/bin/env node
/**
 * Speed and accessibility of the pages people use most, measured on a
 * production build in a throttled Chromium, as a mid-range phone on Malaysian
 * mobile data would load them. A lab measurement on this machine: not a real
 * phone and not a real network.
 *
 *   npm run build
 *   node scripts/mobile-audit.mjs [--runs 3] [--out artifacts/mobile-audit/<time>] [--only perf,axe,keys,taps,lang]
 *   node scripts/mobile-audit.mjs --url http://127.0.0.1:3000 --owner-email … --owner-password …
 *   node scripts/mobile-audit.mjs --only perf --lang zh   # the pages' speed in Chinese (or ms, ta)
 *   node scripts/mobile-audit.mjs --serve      # start and fill the app, print its address and accounts, and wait
 *   node scripts/mobile-audit.mjs --only perf --pages forVenues   # one page's speed (keys as in `pages` below)
 *
 * With no `--url` it starts the build (`next start`) itself on a free port, as
 * the end-to-end tests do (tests/e2e/server.ts): an in-memory database with
 * the starter venues, synthetic data only, the scheduler off and emails written
 * to its output. It then fills the venues with the demo fortnight
 * (`POST /api/admin/demo`, src/lib/demo.ts), books one court as a guest (for
 * My Booking from its link) and signs a customer up and books for them (for
 * My Booking signed in; only when it started the server, since the sign-up
 * link is read from the server's output). With `--url` it drives a running
 * deployment holding synthetic data only, never one with real customers.
 *
 * The pages: the home page, the venue with the most courts (its booking grid
 * for tomorrow, then a slot chosen, the contact details given and Book
 * pressed: the step where a customer pays, or is told to pay at the counter),
 * My Booking from the booking's link and signed in, the staff dashboard's
 * day list for today on a tablet (820 × 1180), and the marketplace's sales
 * page for venues (`/for-venues`), whose screenshots are its largest images.
 *
 * The profile (`--cpu`, `--rtt`, `--down`, `--up` change it): a 390 × 844
 * phone screen at 2× (the most common size in Malaysia, tests/uat/harness.ts),
 * CPU slowed 4× through the DevTools protocol (`Emulation.setCPUThrottlingRate`),
 * and the network as DevTools' request-level throttling
 * (`Network.emulateNetworkConditions`): 400 ms added to each request, 1.6 Mbit/s
 * down and 750 kbit/s up, the cache disabled (a first visit).
 *
 * What it measures, per page (the median of `--runs` cold loads):
 *   - JavaScript transferred (compressed, as sent) and its decoded size (what
 *     the phone parses), and every request by type;
 *   - LCP (largest contentful paint), from the browser's own entries;
 *   - CLS (cumulative layout shift): the layout shifts not caused by input,
 *     added up until the page settled;
 *   - long tasks (over 50 ms) and total blocking time, from first paint to
 *     the moment the page answers a tap;
 *   - *ready*: when the page's first real action has its handler attached
 *     (the venue grid's first free slot; elsewhere its first button), i.e.
 *     a tap would do something: a stand-in for time to interactive;
 *   - the API calls made on load, when each started and ended, and the
 *     longest chain of calls that waited on each other (a waterfall);
 *   - route prefetches (`_rsc`) made on load without being asked for.
 *
 * Then, without throttling: axe-core (WCAG 2.0 and 2.1, A and AA) on each
 * page and on the booking form and its confirmation; the controls on the phone
 * smaller than 44 × 44 pixels (and than 24 × 24, WCAG 2.2's minimum);
 * booking a slot with the keyboard alone, with whether each focused control
 * shows that it has focus; and the page's `lang` in each language.
 *
 * Writes report.json to the output folder and prints a summary.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { chromium } from "playwright-core";
import { withLocalTiles } from "./lib/local-tiles.mjs";

const ROOT = path.join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 ? fallback : (args[i + 1] ?? fallback);
};
const RUNS = Math.max(1, Number(flag("--runs", 3)));
/** The speed measurement in another language (the `ms_lang` cookie): `ms`, `zh` or `ta`. The booking itself is walked in English only. */
const LANG = flag("--lang", "");
const ONLY = new Set(flag("--only", "perf,axe,keys,taps,lang").split(","));
/** Only these pages' speed (their keys in `pages`); every page when not given. */
const PAGES = flag("--pages", "") ? new Set(flag("--pages", "").split(",")) : null;
const PROFILE = {
  cpu: Number(flag("--cpu", 4)),
  rttMs: Number(flag("--rtt", 400)),
  downKbps: Number(flag("--down", 1600)),
  upKbps: Number(flag("--up", 750)),
};
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const OUT = path.resolve(flag("--out", path.join(ROOT, "artifacts", "mobile-audit", stamp)));
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const TABLET = { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESKTOP = { viewport: { width: 1280, height: 860 } };
const AXE = path.join(ROOT, "node_modules", "axe-core", "axe.min.js");

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
const dayAhead = (n) => {
  // The venue's day in Malaysia (UTC+8), as the app counts it.
  const d = new Date(Date.now() + 8 * 3600e3 + n * 864e5);
  return d.toISOString().slice(0, 10);
};
const median = (xs) => {
  const s = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (s.length === 0) return null;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// ------------------------------------------------------------------ the app

let server;
let serverLog = "";
let url = flag("--url", "");
const owner = {
  email: flag("--owner-email", "owner@audit.mysenam.test"),
  password: flag("--owner-password", crypto.randomBytes(12).toString("base64url")),
};

async function startServer() {
  if (!fs.existsSync(path.join(ROOT, ".next", "BUILD_ID"))) throw new Error("Build the app first: npm run build");
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  const env = { ...process.env };
  // Only synthetic data: never a configured database, gateway or sender.
  for (const k of Object.keys(env)) if (/^(DATABASE_URL|STRIPE_|BILLPLZ_|WHATSAPP_|SMTP_|SES_|TWILIO_|GOOGLE_|MYINVOIS_|B2_|S3_|XERO_)/.test(k)) delete env[k];
  server = spawn(path.join(ROOT, "node_modules", ".bin", "next"), ["start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: ROOT,
    env: {
      ...env,
      NODE_ENV: "production",
      MYSENAM_DB: ":memory:",
      DATABASE_URL: "",
      MYSENAM_COUNTRY: "MY",
      MYSENAM_MARKETPLACE: "on",
      MYSENAM_SCHEDULER: "off",
      MYSENAM_SEND: "log",
      MYSENAM_GEOCODER: "off",
      MYSENAM_URL: url,
      ADMIN_EMAIL: owner.email,
      ADMIN_PASSWORD: owner.password,
      MYSENAM_STAFF_2FA: "off",
      MYSENAM_SYNTHETIC_DATA: "on",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (d) => (serverLog += d));
  server.stderr.on("data", (d) => (serverLog += d));
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      if ((await fetch(`${url}/api/health`)).ok) return;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline || server.exitCode !== null) throw new Error(`The app did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function call(method, p, body, cookie = "", from = "10.88.0.1") {
  const res = await fetch(`${url}${p}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: url, "X-Forwarded-For": from, ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  const set = res.headers.getSetCookie?.() ?? [];
  return { status: res.status, body: json, cookie: set.map((c) => c.split(";")[0]).join("; ") };
}

/** The data the pages are measured on, all synthetic. */
async function seed() {
  const login = await call("POST", "/api/admin/auth/login", owner);
  if (login.status !== 200) throw new Error(`Owner sign-in failed (${login.status}).`);
  const demo = await call("POST", "/api/admin/demo", {}, login.cookie);
  const { venues } = (await call("GET", "/api/venues")).body;
  const venue = [...venues].sort((a, b) => b.courts.length - a.courts.length)[0];
  const sport = venue.courts[0].sport;
  const tomorrow = dayAhead(1);
  // A guest's booking, a few days ahead, for My Booking from its link.
  const free = async (date, from = 9) => {
    const { availability } = (await call("GET", `/api/availability?venueId=${venue.id}&date=${date}&sport=${sport}`)).body;
    for (const c of availability ?? [])
      for (const st of c.starts) if (st.minute >= from * 60 && st.minute % 60 === 0 && st.maxLength >= 60) return { courtId: c.court.id, hour: st.minute / 60 };
    return null;
  };
  const guestDate = dayAhead(3);
  const g = await free(guestDate);
  const guest = await call("POST", "/api/bookings", { courtId: g.courtId, date: guestDate, hours: [g.hour], name: "Audit Guest", phone: "0123000001" }, "", "10.88.0.2");
  if (guest.status >= 300) throw new Error(`Guest booking: ${guest.status} ${JSON.stringify(guest.body)}`);
  // A customer with an account (only when this script started the server and can read the emailed link).
  let customer = null;
  if (server) {
    const email = `audit-${stamp.toLowerCase()}@audit.mysenam.test`;
    const password = crypto.randomBytes(12).toString("base64url");
    const asked = await call("POST", "/api/auth/register", { email }, "", "10.88.0.3");
    let token = null;
    for (let i = 0; i < 80 && !token && asked.status === 202; i++) {
      token = serverLog
        .split("[outbox] ")
        .filter((chunk) => chunk.startsWith(`email → ${email}\n`))
        .map((chunk) => /\/register\?token=([A-Za-z0-9_-]+)/.exec(chunk)?.[1])
        .find(Boolean);
      if (!token) {
        await call("GET", "/api/admin/messages?platform=1", undefined, login.cookie);
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    if (token) {
      const made = await call("POST", "/api/auth/register/complete", { token, name: "Audit Customer", phone: "0123000002", password }, "", "10.88.0.3");
      if (made.status === 201) {
        const signIn = made.cookie || (await call("POST", "/api/auth/login", { email, password }, "", "10.88.0.3")).cookie;
        const d = dayAhead(4);
        const s = await free(d);
        const mine = await call("POST", "/api/bookings", { courtId: s.courtId, date: d, hours: [s.hour], name: "Audit Customer", phone: "0123000002" }, signIn, "10.88.0.3");
        customer = { email, password, booking: mine.body.booking?.code ?? mine.body.bookings?.[0]?.code ?? null };
      }
    }
  }
  // A front-desk member of staff at the venue, for the dashboard as the desk sees it (not the platform owner's view).
  const desk = { email: `desk-${stamp.toLowerCase()}@audit.mysenam.test`, password: crypto.randomBytes(12).toString("base64url") };
  const madeDesk = await call("POST", "/api/admin/admins", { name: "Audit Desk", email: desk.email, password: desk.password, venueId: venue.id, role: "desk" }, login.cookie);
  if (madeDesk.status >= 300) throw new Error(`Desk account: ${madeDesk.status} ${JSON.stringify(madeDesk.body)}`);
  return {
    desk,
    demo: demo.status === 200 ? "filled" : `not filled (${demo.status})`,
    venue: { id: venue.id, name: venue.name, courts: venue.courts.length, sport },
    tomorrow,
    guest: { code: guest.body.booking?.code ?? guest.body.bookings?.[0]?.code, link: guest.body.link },
    customer,
  };
}

// --------------------------------------------------------------- the pages

/**
 * Each page: where it is, the screen, how to sign in first, and when it is
 * ready: the element a person would tap first, once React has attached its
 * handler (a tap before then does nothing).
 */
function pages(data) {
  const list = [
    { key: "home", label: "Home page", device: PHONE, path: "/", ready: { sel: "main button" } },
    {
      key: "venue",
      label: `Venue booking page (${data.venue.name}, ${data.venue.courts} courts, tomorrow)`,
      device: PHONE,
      path: `/venue/${data.venue.id}?sport=${data.venue.sport}&date=${data.tomorrow}`,
      ready: { sel: "main table button" },
    },
    { key: "myBookingLink", label: "My Booking from its link", device: PHONE, path: data.guest.link, ready: { sel: "main button", includes: data.guest.code } },
  ];
  if (data.customer)
    list.push({
      key: "myBookingSignedIn",
      label: "My Booking, signed in",
      device: PHONE,
      path: "/my-booking",
      signIn: "customer",
      ready: { sel: "main button", exists: '[data-testid^="my-booking-MS"]' },
    });
  list.push({
    key: "desk",
    label: "Staff dashboard, today's day list (tablet)",
    device: TABLET,
    path: "/admin",
    signIn: "desk",
    ready: { sel: "main button", matches: "MS-[A-Z0-9]{4,}" },
  });
  list.push({ key: "forVenues", label: "For venues, the sales page", device: PHONE, path: "/for-venues", ready: { sel: "main button" } });
  return PAGES ? list.filter((p) => PAGES.has(p.key)) : list;
}

/**
 * In the page: the time it became ready, or false. A function, not a string: the
 * app's content security policy forbids evaluating strings.
 */
const readyIn = (s) => {
  const text = document.querySelector("main")?.textContent || "";
  if (s.includes && !text.includes(s.includes)) return false;
  if (s.exists && !document.querySelector(s.exists)) return false;
  if (s.matches && !new RegExp(s.matches).test(text)) return false;
  const handled = [...document.querySelectorAll(s.sel)].some(
    (e) => !e.disabled && Object.keys(e).some((k) => k.startsWith("__reactProps") && e[k] && typeof e[k].onClick === "function")
  );
  return handled ? performance.now() : false;
};

async function signIn(context, who, data) {
  const req = context.request;
  if (who === "owner" || who === "desk") {
    const r = await req.post(`${url}/api/admin/auth/login`, { data: who === "owner" ? owner : data.desk, headers: { Origin: url } });
    if (r.status() !== 200) throw new Error(`${who} sign-in ${r.status()}`);
  } else if (who === "customer") {
    const r = await req.post(`${url}/api/auth/login`, { data: { email: data.customer.email, password: data.customer.password }, headers: { Origin: url, "X-Forwarded-For": "10.88.0.3" } });
    if (r.status() !== 200) throw new Error(`customer sign-in ${r.status()}`);
  }
}

const INIT = `
  window.__perf = { lcp: null, fcp: null, cls: 0, longtasks: [] };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.longtasks.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "first-contentful-paint") window.__perf.fcp = e.startTime; }).observe({ type: "paint", buffered: true });
  } catch {}
`;

async function throttle(page, context) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: PROFILE.rttMs,
    downloadThroughput: (PROFILE.downKbps * 1000) / 8,
    uploadThroughput: (PROFILE.upKbps * 1000) / 8,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: PROFILE.cpu });
  return cdp;
}

/** Every request the page makes, from the protocol's own events (sizes as sent and as decoded). */
function recordRequests(cdp) {
  const reqs = new Map();
  let t0 = null;
  cdp.on("Network.requestWillBeSent", (e) => {
    if (t0 === null) t0 = e.timestamp;
    reqs.set(e.requestId, { url: e.request.url, method: e.request.method, type: e.type ?? "Other", start: (e.timestamp - t0) * 1000, end: null, encoded: 0, decoded: 0, status: null, initiator: e.initiator?.type });
  });
  cdp.on("Network.responseReceived", (e) => {
    const r = reqs.get(e.requestId);
    if (r) {
      r.status = e.response.status;
      r.type = e.type ?? r.type;
    }
  });
  cdp.on("Network.dataReceived", (e) => {
    const r = reqs.get(e.requestId);
    if (r) r.decoded += e.dataLength;
  });
  cdp.on("Network.loadingFinished", (e) => {
    const r = reqs.get(e.requestId);
    if (r) {
      r.encoded = e.encodedDataLength;
      r.end = (e.timestamp - t0) * 1000;
    }
  });
  cdp.on("Network.loadingFailed", (e) => {
    const r = reqs.get(e.requestId);
    if (r) {
      r.end = (e.timestamp - t0) * 1000;
      r.failed = e.errorText;
    }
  });
  return { list: () => [...reqs.values()], since: (ms) => [...reqs.values()].filter((r) => r.start >= ms) };
}

/** Quiet: no request in flight for `quiet` ms, or `max` ms gone. */
async function settle(recorder, quiet = 1500, max = 20_000) {
  const start = Date.now();
  let last = Date.now();
  let count = -1;
  while (Date.now() - start < max) {
    const list = recorder.list();
    const open = list.filter((r) => r.end === null).length;
    if (list.length !== count || open > 0) {
      count = list.length;
      last = Date.now();
    }
    if (Date.now() - last >= quiet) return;
    await new Promise((r) => setTimeout(r, 100));
  }
}

const isApi = (r) => /\/api\//.test(r.url);
const isPrefetch = (r) => /[?&]_rsc=/.test(r.url);

/** The longest chain of API calls each started only after the one before had finished. */
function apiChain(api) {
  const sorted = [...api].sort((a, b) => a.start - b.start);
  const depth = new Map();
  for (const r of sorted) {
    let d = 1;
    for (const q of sorted) if (q !== r && q.end !== null && q.end <= r.start + 5) d = Math.max(d, (depth.get(q) ?? 1) + 1);
    depth.set(r, d);
  }
  return Math.max(0, ...depth.values());
}

function summarise(reqs, perf, ready) {
  const scripts = reqs.filter((r) => r.type === "Script");
  const api = reqs.filter(isApi);
  const prefetch = reqs.filter(isPrefetch);
  const fcp = perf.fcp ?? 0;
  const until = ready ?? Infinity;
  const tbt = perf.longtasks.filter(([s]) => s >= fcp && s < until).reduce((n, [, d]) => n + Math.max(0, d - 50), 0);
  return {
    requests: reqs.length,
    jsFiles: scripts.length,
    jsKB: Math.round(scripts.reduce((n, r) => n + r.encoded, 0) / 1024),
    jsDecodedKB: Math.round(scripts.reduce((n, r) => n + r.decoded, 0) / 1024),
    totalKB: Math.round(reqs.reduce((n, r) => n + r.encoded, 0) / 1024),
    docKB: Math.round(reqs.filter((r) => r.type === "Document").reduce((n, r) => n + r.encoded, 0) / 1024),
    cssKB: Math.round(reqs.filter((r) => r.type === "Stylesheet").reduce((n, r) => n + r.encoded, 0) / 1024),
    imgKB: Math.round(reqs.filter((r) => r.type === "Image").reduce((n, r) => n + r.encoded, 0) / 1024),
    fcp: perf.fcp === null ? null : Math.round(perf.fcp),
    lcp: perf.lcp === null ? null : Math.round(perf.lcp),
    cls: Math.round((perf.cls ?? 0) * 1000) / 1000,
    ready: ready === null ? null : Math.round(ready),
    longTasks: perf.longtasks.length,
    longTaskMs: Math.round(perf.longtasks.reduce((n, [, d]) => n + d, 0)),
    tbt: Math.round(tbt),
    apiCalls: api.length,
    apiChain: apiChain(api),
    prefetches: prefetch.length,
    api: api.map((r) => ({ url: r.url.replace(url, ""), method: r.method, start: Math.round(r.start), end: r.end === null ? null : Math.round(r.end), status: r.status })),
    prefetched: prefetch.map((r) => r.url.replace(url, "").replace(/[?&]_rsc=[^&]+/, "")),
    largestScripts: scripts
      .sort((a, b) => b.encoded - a.encoded)
      .slice(0, 6)
      .map((r) => ({ file: r.url.replace(url, ""), kB: Math.round(r.encoded / 1024), decodedKB: Math.round(r.decoded / 1024) })),
  };
}

async function measure(browser, page0, data) {
  const context = await browser.newContext({ ...page0.device });
  if (LANG) await context.addCookies([{ name: "ms_lang", value: LANG, url }]);
  if (page0.signIn) await signIn(context, page0.signIn, data);
  const page = await context.newPage();
  await page.addInitScript(INIT);
  const cdp = await throttle(page, context);
  const rec = recordRequests(cdp);
  await page.goto(`${url}${page0.path}`, { waitUntil: "commit", timeout: 120_000 });
  let ready = null;
  try {
    const handle = await page.waitForFunction(readyIn, page0.ready, { polling: 100, timeout: 90_000 });
    ready = await handle.jsonValue();
  } catch {
    ready = null;
  }
  await settle(rec);
  const perf = await page.evaluate(() => window.__perf);
  const result = summarise(rec.list(), perf, ready);
  // The booking itself, on the venue page: a slot tapped, the details given, Book pressed.
  if (page0.key === "venue" && ready !== null && !LANG) result.flow = await bookingFlow(page, rec);
  await context.close();
  return result;
}

/** On the venue page: from tapping a free slot to the form, and from Book to the confirmation (the pay step). */
async function bookingFlow(page, rec) {
  const flow = {};
  const now = () => page.evaluate(() => performance.now());
  const slot = page.locator("main table button:not([disabled])").filter({ hasText: /^\d/ }).first();
  const t0 = await now();
  const before = rec.list().length;
  const nav = page.getByTestId("bottom-nav");
  flow.bottomNavBeforeSlot = await nav.isVisible();
  await slot.tap();
  await page.getByTestId("booking-form").waitFor({ timeout: 60_000 });
  flow.formMs = Math.round((await now()) - t0);
  // The page's own booking controls must take precedence over the customer bar.
  await nav.waitFor({ state: "hidden", timeout: 5_000 });
  flow.bottomNavHiddenWithSlot = true;
  const name = page.getByLabel("Name", { exact: true });
  const change = page.getByRole("button", { name: "Change details" });
  await name.or(change).first().waitFor({ timeout: 60_000 });
  if (await change.isVisible()) await change.click();
  await name.fill("Audit Phone");
  await page.getByLabel("Phone", { exact: true }).fill(`012${String(Date.now()).slice(-7)}`);
  const book = page.getByRole("button", { name: /^Book · RM/ });
  await book.waitFor({ timeout: 60_000 });
  const t1 = await now();
  await book.click();
  await page.getByText(/Booking confirmed|Pay /).first().waitFor({ timeout: 90_000 });
  flow.bookMs = Math.round((await now()) - t1);
  await settle(rec, 1000, 15_000);
  const during = rec.list().slice(before);
  flow.requests = during.length;
  flow.api = during.filter(isApi).map((r) => ({ url: r.url.replace(url, ""), method: r.method, start: Math.round(r.start), end: r.end === null ? null : Math.round(r.end) }));
  return flow;
}

// ------------------------------------------------------------ accessibility

async function axeOn(page) {
  await page.evaluate(fs.readFileSync(AXE, "utf8"));
  return page.evaluate(async () => {
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, resultTypes: ["violations", "incomplete"] });
    const short = (v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, examples: v.nodes.slice(0, 4).map((n) => ({ target: n.target.join(" "), html: n.html.slice(0, 160), why: (n.failureSummary || "").split("\n").slice(1, 3).join(" ").slice(0, 200) })) });
    return { violations: r.violations.map(short), incomplete: r.incomplete.filter((v) => v.id === "color-contrast").map((v) => ({ id: v.id, nodes: v.nodes.length })) };
  });
}

/** Controls on the screen smaller than 44 × 44 (and than 24 × 24), visible ones only. */
async function tapTargets(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll("main a[href], main button, main input:not([type=hidden]), main select, main textarea, main summary, main [role=button], header a[href], header button")];
    const out = [];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || s.visibility === "hidden") continue;
      // A link inside a sentence is exempt (WCAG 2.5.8): only links standing alone count.
      if (el.tagName === "A" && el.parentElement && /^(P|LI|SPAN)$/.test(el.parentElement.tagName) && (el.parentElement.textContent || "").trim().length > (el.textContent || "").trim().length + 20) continue;
      if (r.width < 44 || r.height < 44)
        out.push({ tag: el.tagName.toLowerCase(), text: (el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || "").trim().replace(/\s+/g, " ").slice(0, 40), w: Math.round(r.width), h: Math.round(r.height), under24: r.width < 24 || r.height < 24, cls: (el.getAttribute("class") || "").slice(0, 80) });
    }
    return { controls: els.length, under44: out.length, under24: out.filter((o) => o.under24).length, examples: out };
  });
}

async function accessibility(browser, data) {
  const out = {};
  const ready = Object.fromEntries(pages(data).map((p) => [p.key, p.ready]));
  const visit = async (key, device, p, who, more) => {
    const context = await browser.newContext({ ...device });
    if (who) await signIn(context, who, data);
    const page = await context.newPage();
    await page.goto(`${url}${p}`, { waitUntil: "networkidle", timeout: 60_000 }).catch(() => undefined);
    // As the speed measurement waits for it: the page's first action ready, its list loaded.
    if (ready[key]) await page.waitForFunction(readyIn, ready[key], { polling: 100, timeout: 30_000 }).catch(() => undefined);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1500);
    out[key] = { axe: ONLY.has("axe") ? await axeOn(page) : null, taps: ONLY.has("taps") ? await tapTargets(page) : null };
    if (more) await more(page);
    await context.close();
  };
  await visit("home", PHONE, "/");
  await visit("venue", PHONE, `/venue/${data.venue.id}?sport=${data.venue.sport}&date=${data.tomorrow}`, null, async (page) => {
    // The form, open, with its details given; then the confirmation.
    await page.locator("main table button:not([disabled])").filter({ hasText: /^\d/ }).first().tap();
    await page.getByTestId("booking-form").waitFor();
    await page.waitForTimeout(800);
    out.bookingForm = { axe: ONLY.has("axe") ? await axeOn(page) : null, taps: ONLY.has("taps") ? await tapTargets(page) : null };
    const name = page.getByLabel("Name", { exact: true });
    await name.fill("Audit Axe");
    await page.getByLabel("Phone", { exact: true }).fill(`013${String(Date.now()).slice(-7)}`);
    await page.getByRole("button", { name: /^Book · RM/ }).click();
    await page.getByText(/Booking confirmed|Pay /).first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    out.confirmation = { axe: ONLY.has("axe") ? await axeOn(page) : null, taps: ONLY.has("taps") ? await tapTargets(page) : null };
  });
  await visit("myBookingLink", PHONE, data.guest.link);
  if (data.customer) await visit("myBookingSignedIn", PHONE, "/my-booking", "customer");
  await visit("desk", TABLET, "/admin", "desk");
  await visit("forVenues", PHONE, "/for-venues");
  return out;
}

/**
 * Booking a slot with the keyboard alone, on a laptop screen: Tab from the top
 * of the venue page to the first free slot, Enter, then Tab on to the form
 * (counted: the slots after the chosen one come first if focus is left in the
 * grid), the name and phone typed, Tab to Book. Each control reached says
 * whether it shows its focus.
 */
async function keyboard(browser, data) {
  const context = await browser.newContext({ ...DESKTOP });
  const page = await context.newPage();
  await page.goto(`${url}/venue/${data.venue.id}?sport=${data.venue.sport}&date=${data.tomorrow}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== "none");
      return { tag: el.tagName.toLowerCase(), text: (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40), shows: (el.textContent || "").trim().slice(0, 40), inGrid: !!el.closest("table"), inForm: !!el.closest('[data-testid="booking-form"]'), visible: !!ring };
    });
  const path_ = [];
  let toSlot = null;
  for (let i = 1; i <= 150; i++) {
    await page.keyboard.press("Tab");
    const f = await focused();
    path_.push(f);
    if (f?.inGrid && /^\d/.test(f.shows)) {
      toSlot = i;
      break;
    }
  }
  const result = { tabsToFirstSlot: toSlot, noVisibleFocus: path_.filter((f) => f && !f.visible).map((f) => `${f.tag} "${f.text}"`), reached: [] };
  if (toSlot) {
    await page.keyboard.press("Enter");
    const opened = await page.getByTestId("booking-form").waitFor({ timeout: 10_000 }).then(() => true, () => false);
    result.formOpensOnEnter = opened;
    if (opened) {
      // Where focus went when the form opened, then on to Book, once its price is in (Book is disabled until then,
      // and a person takes longer than that to reach it).
      result.focusAfterOpen = await focused();
      await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="booking-form"] button')].some((b) => /^Book · /.test(b.textContent || "") && !b.disabled), null, { polling: 100, timeout: 20_000 }).catch(() => undefined);
      let typedName = false;
      let typedPhone = false;
      for (let i = 1; i <= 250; i++) {
        const f = await focused();
        if (f?.inForm && result.tabsToForm === undefined) result.tabsToForm = i - 1;
        const label = await page.evaluate(() => {
          const el = document.activeElement;
          return el && "labels" in el && el.labels?.length ? el.labels[0].textContent.trim() : (el?.getAttribute("aria-label") ?? "");
        });
        if (f?.inForm) result.reached.push(`${f.tag}${label ? ` [${label.slice(0, 30)}]` : ""} "${f.text}"${f.visible ? "" : " (no visible focus)"}`);
        if (!typedName && /^Name$/.test(label)) {
          await page.keyboard.type("Keyboard Only");
          typedName = true;
        } else if (!typedPhone && /^Phone$/.test(label)) {
          await page.keyboard.type(`014${String(Date.now()).slice(-7)}`);
          typedPhone = true;
        } else if (f?.tag === "button" && /^Book · /.test(f.shows)) {
          result.tabsToBook = i - 1;
          await page.keyboard.press("Enter");
          result.booked = await page.getByText(/Booking confirmed|Pay /).first().waitFor({ timeout: 20_000 }).then(() => true, () => false);
          break;
        }
        await page.keyboard.press("Tab");
      }
      result.formNoVisibleFocus = result.reached.filter((r) => r.endsWith("(no visible focus)")).length;
      if (result.booked) {
        // In the confirmation: is focus inside the dialog, and does Escape close it?
        result.focusInDialog = await page.evaluate(() => !!document.activeElement?.closest("dialog,[role=dialog]"));
      }
    }
  }
  await context.close();
  return result;
}

async function languages(browser) {
  const out = {};
  for (const lang of ["en", "ms", "zh", "ta"]) {
    const context = await browser.newContext({ ...PHONE });
    await context.addCookies([{ name: "ms_lang", value: lang, url }]);
    const page = await context.newPage();
    await page.goto(`${url}/`, { waitUntil: "domcontentloaded" });
    out[lang] = await page.evaluate(() => document.documentElement.lang);
    await context.close();
  }
  return out;
}

// --------------------------------------------------------------------- run

const kb = (n) => (n === null ? "–" : `${n}`);
const ms = (n) => (n === null ? "–" : `${(n / 1000).toFixed(1)} s`);

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (!url) await startServer();
  const data = await seed();
  if (args.includes("--serve")) {
    // Started and filled, for looking at by hand: stops on Ctrl-C.
    console.log(JSON.stringify({ url, owner, ...data }, null, 2));
    await new Promise(() => {});
  }
  const local = "/opt/pw-browsers/chromium";
  // The map's tiles are answered locally, never asked of OpenStreetMap (lib/local-tiles.mjs): not measured, and not its load.
  const browser = withLocalTiles(await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? (fs.existsSync(local) ? local : undefined), headless: true }));
  const report = { when: new Date().toISOString(), url: server ? "(started by this script)" : url, profile: { ...PROFILE, lang: LANG || "en", phone: PHONE.viewport, tablet: TABLET.viewport, runs: RUNS }, data: { ...data, desk: undefined, customer: data.customer ? { booking: data.customer.booking } : null }, perf: {}, a11y: null, keyboard: null, lang: null };
  try {
    if (ONLY.has("perf")) {
      // A first load to warm the server (compiled routes, database pages), not counted.
      for (const p of pages(data)) {
        const c = await browser.newContext({ ...p.device });
        if (p.signIn) await signIn(c, p.signIn, data);
        const pg = await c.newPage();
        await pg.goto(`${url}${p.path}`, { waitUntil: "networkidle" }).catch(() => undefined);
        await c.close();
      }
      for (const p of pages(data)) {
        const runs = [];
        for (let i = 0; i < RUNS; i++) runs.push(await measure(browser, p, data));
        const pick = (k) => median(runs.map((r) => r[k]));
        report.perf[p.key] = {
          label: p.label,
          median: Object.fromEntries(["requests", "jsFiles", "jsKB", "jsDecodedKB", "totalKB", "docKB", "cssKB", "imgKB", "fcp", "lcp", "cls", "ready", "longTasks", "longTaskMs", "tbt", "apiCalls", "apiChain", "prefetches"].map((k) => [k, pick(k)])),
          flow: p.key === "venue" ? { formMs: median(runs.map((r) => r.flow?.formMs)), bookMs: median(runs.map((r) => r.flow?.bookMs)), requests: median(runs.map((r) => r.flow?.requests)), api: runs.at(-1).flow?.api } : undefined,
          last: runs.at(-1),
        };
        const m = report.perf[p.key].median;
        console.log(`${p.label}: JS ${kb(m.jsKB)} kB sent / ${kb(m.jsDecodedKB)} kB parsed, FCP ${ms(m.fcp)}, LCP ${ms(m.lcp)}, CLS ${m.cls}, ${kb(m.totalKB)} kB in all (images ${kb(m.imgKB)} kB), ready ${ms(m.ready)}, TBT ${m.tbt} ms, ${m.requests} requests (${m.apiCalls} API, chain ${m.apiChain}, ${m.prefetches} prefetches)`);
      }
    }
    if (ONLY.has("axe") || ONLY.has("taps")) report.a11y = await accessibility(browser, data);
    if (ONLY.has("keys")) report.keyboard = await keyboard(browser, data);
    if (ONLY.has("lang")) report.lang = await languages(browser);
  } finally {
    await browser.close();
    server?.kill("SIGTERM");
  }
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
  if (report.a11y)
    for (const [k, v] of Object.entries(report.a11y))
      console.log(`${k}: axe ${v.axe ? v.axe.violations.map((x) => `${x.id}×${x.nodes}`).join(", ") || "none" : "–"}; under 44 px ${v.taps?.under44 ?? "–"} of ${v.taps?.controls ?? "–"} (under 24 px ${v.taps?.under24 ?? "–"})`);
  if (report.keyboard) console.log(`keyboard: ${JSON.stringify({ ...report.keyboard, reached: undefined })}`);
  if (report.lang) console.log(`lang: ${JSON.stringify(report.lang)}`);
  console.log(`Report: ${path.join(OUT, "report.json")}`);
}

main().catch((e) => {
  server?.kill("SIGTERM");
  console.error(e);
  process.exit(1);
});
