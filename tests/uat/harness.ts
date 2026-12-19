import fs from "fs";
import path from "path";
import { afterAll, beforeAll, inject, it } from "vitest";
import { chromium, type APIResponse, type Browser, type BrowserContext, type Page } from "playwright-core";
import { OWNER } from "../e2e/server";
import { BOOKING_PHONE_HEADER } from "../../src/lib/booking-phone";
import { serveTilesLocally } from "../../scripts/lib/local-tiles.mjs";

/**
 * The visual acceptance harness. A scenario is several people, each an
 * *actor* with a browser context of their own (their own cookies, their own
 * address, so rate limits and sessions behave as for different people),
 * acting through the real pages. Every step is logged with who did it and how
 * long it took, and ends with a screenshot of that actor's screen; every
 * actor's context records a video and a Playwright trace. All of it goes to
 * <UAT_ARTIFACTS or artifacts/uat/<time>>/<scenario>/.
 *
 *   UAT_HEADED=1     a visible browser (needs a display: xvfb-run on a server)
 *   UAT_SLOWMO=250   milliseconds between browser actions, to watch it
 *
 * Setup that is not what the scenario is about (accounts, a venue's own
 * settings, a tournament's draw) goes through the app's own API from the
 * actor's context, so it carries their session; what the scenario is about
 * goes through the pages.
 *
 * The map's tiles are answered inside each actor's browser, never asked of
 * OpenStreetMap (scripts/lib/local-tiles.mjs, ADR 0114).
 */

export const url = inject("e2eUrl");
const runDir = inject("uatDir");
/** The app's output, where it writes the emails it sends (MYSENAM_SEND=log), for the links that finish signing up (tests/uat/setup.ts). */
const serverLog = inject("uatSignUpLog");
let browser: Browser;
let ipCounter = 0;
let emailCounter = 0;
const RUN = Date.now().toString(36);

beforeAll(async () => {
  const local = "/opt/pw-browsers/chromium";
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? (fs.existsSync(local) ? local : undefined),
    headless: process.env.UAT_HEADED !== "1",
    slowMo: Number(process.env.UAT_SLOWMO ?? 0),
  });
});
afterAll(async () => {
  await browser?.close();
});

export interface Actor {
  name: string;
  context: BrowserContext;
  page: Page;
  email: string;
  password: string;
  phone: string;
  id?: number;
  /** The output of the server this actor uses, where its emails are, when it is not the acceptance server's (a second server's). */
  serverOutput?: () => string;
  /**
   * A request from this person's browser: their cookies, their address, this site as the origin; `headers` as a page adds
   * them (a booking's phone in `X-Booking-Phone`, never in the address: lib/booking-phone.ts).
   */
  api(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    headers?: Record<string, string>
  ): Promise<{ status: number; body: Record<string, unknown> }>;
}

/** A booking's phone as a page sends it on a read, in its header and never the address (lib/booking-phone.ts): for `api`'s `headers`. */
export const withBookingPhoneHeader = (phone: string): Record<string, string> => ({ [BOOKING_PHONE_HEADER]: encodeURIComponent(phone) });

interface Step {
  n: number;
  actor: string;
  label: string;
  ms: number;
  ok: boolean;
  screenshot?: string;
  error?: string;
}

/**
 * The screens people use: a laptop at the counter, a phone in the hand (390 ×
 * 844, the most common size in Malaysia), a tablet on the desk (820 × 1180).
 * Phones and tablets are touch screens.
 */
export const DEVICES = {
  desktop: { viewport: { width: 1280, height: 860 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
} as const;
export type Device = keyof typeof DEVICES;

/**
 * Nothing on the page is wider than the screen, so nobody has to scroll sideways. Compared with the device's own
 * viewport: a phone's browser widens its window to a page wider than the screen (it zooms the page out to show it all),
 * so the window's width would pass a page that is too wide.
 */
export async function fitsScreen(page: Page): Promise<number> {
  const width = page.viewportSize()?.width;
  return page.evaluate((w) => document.documentElement.scrollWidth - (w ?? window.innerWidth), width);
}

/**
 * A page whose `getByText` finds what a person sees: the site's live region (`#site-announcer`, components/ui/Announcer.tsx)
 * repeats a notice already on the screen for screen readers, outside `main` and drawn nowhere, so a scenario looking for
 * the notice would otherwise find it twice. Scenarios that check the announcement itself read `#site-announcer`.
 */
export function sighted(page: Page): Page {
  const getByText = page.getByText.bind(page);
  page.getByText = (text, options) => getByText(text, options).and(page.locator(":not(#site-announcer)"));
  return page;
}

export class Scenario {
  readonly dir: string;
  readonly actors: Actor[] = [];
  readonly steps: Step[] = [];
  readonly started = Date.now();

  constructor(readonly title: string) {
    this.dir = path.join(runDir, title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
    fs.mkdirSync(this.dir, { recursive: true });
  }

  /** A person in the scenario, with a browser of their own, on a laptop unless a phone or tablet is said. */
  async actor(name: string, device: Device = "desktop"): Promise<Actor> {
    const ip = `10.${(process.pid % 200) + 20}.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;
    const context = await browser.newContext({
      ...DEVICES[device],
      locale: "en-MY",
      extraHTTPHeaders: { "x-forwarded-for": ip },
      recordVideo: { dir: path.join(this.dir, "video", name.toLowerCase()), size: DEVICES[device].viewport },
    });
    await serveTilesLocally(context);
    await context.tracing.start({ screenshots: true, snapshots: true, title: `${this.title}: ${name}` });
    const page = sighted(await context.newPage());
    emailCounter++;
    const actor: Actor = {
      name,
      context,
      page,
      email: `uat-${RUN}-${emailCounter}@uat.mysenam.test`,
      password: "an acceptance-test password",
      phone: `0138${String(process.pid % 100).padStart(2, "0")}${String(emailCounter).padStart(4, "0")}`,
      async api(method, p, body, headers) {
        const res: APIResponse = await context.request.fetch(`${url}${p}`, {
          method,
          headers: { "content-type": "application/json", origin: url, ...headers },
          data: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: res.status(), body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
      },
    };
    this.actors.push(actor);
    return actor;
  }

  /** One thing one person does, logged, timed and photographed. */
  async step<T>(actor: Actor, label: string, fn: () => Promise<T>): Promise<T> {
    const n = this.steps.length + 1;
    const t0 = Date.now();
    const shot = path.join(this.dir, `${String(n).padStart(2, "0")}-${actor.name.toLowerCase()}-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 50)}.png`);
    try {
      const result = await fn();
      await actor.page.screenshot({ path: shot, fullPage: true }).catch(() => undefined);
      this.steps.push({ n, actor: actor.name, label, ms: Date.now() - t0, ok: true, screenshot: path.basename(shot) });
      console.log(`  ✓ ${n}. ${actor.name}: ${label} (${Date.now() - t0} ms)`);
      return result;
    } catch (err) {
      await actor.page.screenshot({ path: shot, fullPage: true }).catch(() => undefined);
      this.steps.push({ n, actor: actor.name, label, ms: Date.now() - t0, ok: false, screenshot: path.basename(shot), error: String(err).slice(0, 2000) });
      console.log(`  ✗ ${n}. ${actor.name}: ${label}`);
      throw err;
    }
  }

  async close(ok: boolean, error?: unknown) {
    for (const a of this.actors) {
      await a.context.tracing.stop({ path: path.join(this.dir, `trace-${a.name.toLowerCase()}.zip`) }).catch(() => undefined);
      await a.context.close().catch(() => undefined);
    }
    fs.writeFileSync(
      path.join(this.dir, "steps.json"),
      JSON.stringify(
        { scenario: this.title, ok, ms: Date.now() - this.started, url, actors: this.actors.map((a) => a.name), steps: this.steps, error: error ? String(error).slice(0, 2000) : undefined },
        null,
        2
      )
    );
  }
}

/** A scenario, run on its own with `-t "<title>"`. */
export function scenario(title: string, fn: (s: Scenario) => Promise<void>) {
  it(title, async () => {
    const s = new Scenario(title);
    try {
      await fn(s);
      await s.close(true);
    } catch (err) {
      await s.close(false, err);
      throw err;
    }
  });
}

/**
 * A new customer account, signed in in this actor's browser; optionally a
 * playing profile and a level. Made as a person makes one: the address asked
 * for, the link emailed to it followed, the rest given there
 * (lib/registration.ts). The email is read from the server's output, so this
 * needs it (a deployment's is followed by scripts/stage.mjs, UAT_SIGNUP_LOG).
 */
export async function signUp(a: Actor, opts: { profile?: Record<string, unknown>; level?: { sport: string; level: string } } = {}): Promise<Actor> {
  const asked = await a.api("POST", "/api/auth/register", { email: a.email });
  if (asked.status !== 202) throw new Error(`register ${a.name}: ${asked.status} ${JSON.stringify(asked.body)}`);
  const token = await signUpToken(a);
  const made = await a.api("POST", "/api/auth/register/complete", { token, name: `${a.name} Tester`, phone: a.phone, password: a.password });
  if (made.status !== 201) throw new Error(`register ${a.name}: ${made.status} ${JSON.stringify(made.body)}`);
  a.id = (made.body.user as { id: number } | undefined)?.id;
  if (opts.profile) {
    const p = await a.api("PUT", "/api/my/profile", opts.profile);
    if (p.status !== 200) throw new Error(`profile ${a.name}: ${JSON.stringify(p.body)}`);
  }
  if (opts.level) await a.api("PUT", "/api/my/levels", opts.level);
  return a;
}

/**
 * Ask the app to work through its outbox, as the platform owner's messages page does when opened.
 * The acceptance server has no scheduler and sends the oldest 25 queued messages a run, so what earlier
 * scenarios left queued (hundreds of notices, in a full run) stands ahead of a new sign-up email. Best
 * effort: against a deployment without these credentials it does nothing.
 */
async function nudgeOutbox(): Promise<void> {
  try {
    const login = await fetch(`${url}/api/admin/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: url }, body: JSON.stringify(OWNER) });
    if (login.status !== 200) return;
    const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    await fetch(`${url}/api/admin/messages?platform=1`, { headers: { cookie } });
  } catch {
    // Nothing to nudge; the wait below simply continues.
  }
}

/** The token in the sign-up link emailed to this actor's address, once it has gone out. */
async function signUpToken(a: Actor, timeout = 20_000): Promise<string> {
  if (!a.serverOutput && !serverLog) throw new Error("Signing up needs the server's output to read the emailed link from (E2E_SERVER_LOG, or UAT_SIGNUP_LOG against a deployment).");
  const output = a.serverOutput ?? (() => (serverLog && fs.existsSync(serverLog) ? fs.readFileSync(serverLog, "utf8") : ""));
  const deadline = Date.now() + timeout;
  let nudged = 0;
  for (;;) {
    const token = output()
      .split("[outbox] ")
      .filter((chunk) => chunk.startsWith(`email → ${a.email}\n`))
      .map((chunk) => /\/register\?token=([A-Za-z0-9_-]+)/.exec(chunk)?.[1])
      .filter(Boolean)
      .at(-1);
    if (token) return token;
    if (Date.now() > deadline) throw new Error(`No sign-up link was emailed to ${a.email}`);
    if (Date.now() - (deadline - timeout) > 2_000 * (nudged + 1)) {
      nudged++;
      await nudgeOutbox();
    }
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** The platform owner, signed in to the dashboard in this actor's browser. */
export async function signInOwner(a: Actor): Promise<Actor> {
  const res = await a.api("POST", "/api/admin/auth/login", OWNER);
  if (res.status !== 200) throw new Error(`owner sign-in: ${res.status}`);
  return a;
}

/** A venue with a court for an activity, from the public list. */
export async function courtFor(sport = "badminton"): Promise<{ venueId: number; courtId: number; venueName: string; area: string; courtIds: number[] }> {
  const { venues } = (await (await fetch(`${url}/api/venues?sport=${sport}`)).json()) as {
    venues: { id: number; name: string; area: string; courts: { id: number; sport: string }[] }[];
  };
  const v = venues.find((x) => x.courts.some((c) => c.sport === sport))!;
  const courts = v.courts.filter((c) => c.sport === sport);
  return { venueId: v.id, courtId: courts[0].id, venueName: v.name, area: v.area, courtIds: courts.map((c) => c.id) };
}

/**
 * A dashboard tab opened, and known to be open: its button is the current one (`aria-current="page"`). The tab bar now sits
 * above the panels that load after "Sign out" is first on the screen, so they no longer move it under the pointer, as they
 * once did and silently lost a click; the click is still repeated until the tab is current, which is the state a person waits
 * for, and is harmless once it is.
 */
export async function openDashboardTab(page: Page, tab: string): Promise<void> {
  // The tab bar's own button: a panel may carry a button of the same name (the checklist's *Guide*).
  const button = page.getByTestId("dashboard-areas").getByRole("button", { name: tab, exact: true });
  for (let attempt = 1; ; attempt++) {
    await button.click();
    const deadline = Date.now() + 2_000;
    while (Date.now() < deadline) {
      if ((await button.getAttribute("aria-current", { timeout: 2_000 })) === "page") return;
      await new Promise((r) => setTimeout(r, 50));
    }
    if (attempt >= 5) throw new Error(`The ${tab} tab was clicked ${attempt} times and is not the open one`);
  }
}

/**
 * A fold opened as a person opens it, by tapping its summary; one already open is left as it is. Its content is then
 * visible, so role queries and `innerText` find it (a closed `<details>` keeps its content in the page, out of sight).
 */
export async function openFold(fold: import("playwright-core").Locator): Promise<void> {
  await fold.waitFor({ state: "attached" });
  if (!(await fold.evaluate((d) => (d as HTMLDetailsElement).open))) await fold.locator(":scope > summary").click();
  await fold.locator(":scope > summary").waitFor();
  if (!(await fold.evaluate((d) => (d as HTMLDetailsElement).open))) throw new Error("The fold did not open");
}

/**
 * One of the Reports tab's sections opened: past the period at a glance each starts folded
 * (components/admin/ReportDisclosure.tsx, docs/features/reporting.md). Named by its id, the same in every language:
 * `report-finance`, `report-capacity`, `report-demand`, `report-programmes`, `report-customers`,
 * `report-administration` (coach pay, accounting, the staff activity log), and for all branches
 * `report-branch-details` and `report-branch-analysis`.
 */
export async function openReportSection(page: Page, id: string): Promise<void> {
  await openFold(page.locator(`details#${id}`));
}

/**
 * The *More settings (n)* fold at the foot of Courts & rates or Venue details, opened: where settings a venue like this
 * one does not usually need are kept (components/admin/MoreSettings.tsx). It opens by itself when a section inside holds
 * something; otherwise it is opened as a person would, by its summary.
 */
export async function openMoreSettings(page: Page): Promise<void> {
  const fold = page.getByTestId("more-settings");
  await fold.waitFor();
  if ((await fold.getAttribute("open")) === null) await fold.locator("summary").first().click();
  await page.locator('[data-testid="more-settings"][open]').waitFor();
}

/** A date `days` ahead in Malaysia. */
export function dayAhead(days: number): string {
  return new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * A date as customers' pages and messages write it, with its weekday:
 * "Sat, 31 Oct", in Malay "Sab, 31 Okt" (lib/region.ts `shortDate`, written
 * out here as a person reads it rather than taken from the app).
 */
export function weekdayDate(date: string, locale: "en" | "ms" = "en"): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(`${locale}-MY`, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** One of a day-list row's actions on a laptop, chosen from the row's *Actions* menu. */
export async function rowAction(row: import("playwright-core").Locator, name: string): Promise<void> {
  await row.locator("summary").filter({ hasText: "Actions" }).click();
  await row.getByRole("button", { name, exact: true }).click();
}

/** A court booked by this actor through the booking API (setup, not the scenario's subject). */
export async function bookCourt(a: Actor, courtId: number, date: string, hour: number, weeks?: number): Promise<{ code: string; totalPrice: number }> {
  const res = await a.api("POST", "/api/bookings", { courtId, date, hours: [hour], name: `${a.name} Tester`, phone: a.phone, ...(weeks ? { weeks } : {}) });
  if (res.status >= 300) throw new Error(`booking for ${a.name}: ${res.status} ${JSON.stringify(res.body)}`);
  const b = (res.body.booking ?? (res.body.bookings as unknown[])?.[0]) as { code: string; totalPrice: number };
  return b;
}

/**
 * One booking opened on My Booking as its customer would: signed in, from the
 * account's list (an earlier one under its fold); signed out, or one the list
 * does not hold, by its code and the number it was booked with.
 */
export async function openOnMyBooking(page: Page, code: string, phone: string): Promise<void> {
  await page.goto(`${url}/my-booking`);
  const list = page.getByTestId("my-bookings");
  await list.or(page.getByTestId("my-bookings-sign-in")).first().waitFor();
  const row = page.getByTestId(`my-booking-${code}`);
  if ((await list.isVisible()) && !(await row.isVisible())) {
    const earlier = list.locator("summary");
    if ((await earlier.count()) > 0) await earlier.click();
  }
  if ((await list.isVisible()) && (await row.isVisible())) {
    await row.click();
    await list.waitFor({ state: "detached" });
  } else {
    // Signed out, or a booking the account's list does not hold (made at the counter on its number): by code.
    if (await list.isVisible()) await page.getByTestId("my-booking-find").click();
    await page.getByLabel("Booking code").fill(code);
    await page.getByLabel("Phone number").fill(phone);
    await page.getByRole("button", { name: "Find my booking" }).click();
  }
  await page.locator(".font-mono").filter({ hasText: code }).first().waitFor();
}

/**
 * A customer form's name, phone and (optionally) email filled in. Signed in
 * with an account that has a name and a phone, the booking, lesson, class and
 * waiting-list forms show *Booking as …* instead of the fields
 * (components/BookingAs.tsx), and only once the account has answered: so this
 * waits for that answer, opens the fields with *Change details* where they are
 * folded away, and fills them. Signed out it fills them straight away.
 */
export async function fillContact(
  scope: Page | import("playwright-core").Locator,
  c: { name: string; phone: string; email?: string; emailLabel?: string }
): Promise<void> {
  const name = scope.getByLabel("Name", { exact: true });
  const change = scope.getByRole("button", { name: "Change details" });
  await name.or(change).first().waitFor();
  // Still asking who is signed in: the fields may yet fold away.
  await gone(scope.locator('[data-contact="asking"]'));
  if (await change.isVisible()) {
    await change.click();
    await name.waitFor();
  }
  await name.fill(c.name);
  await scope.getByLabel("Phone", { exact: true }).fill(c.phone);
  if (c.email !== undefined) await scope.getByLabel(c.emailLabel ?? "Email (to get your booking link back if lost, and for your calendar)").fill(c.email);
}

/** Waits until nothing matches (Playwright's own assertions are not Vitest's). */
export async function gone(locator: import("playwright-core").Locator, timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout;
  while ((await locator.count()) > 0) {
    if (Date.now() > deadline) throw new Error(`Still on the page: ${locator}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * The site's own confirmation (src/components/ui/ConfirmDialog.tsx), in place of the browser's `confirm()`: waits for
 * the dialog, returns what it says (its heading, then the consequence), and answers it: going ahead by default, or
 * keeping things as they are with `{ choose: false }`. The dialog is gone when this returns.
 */
export async function confirmOnPage(page: Page, opts: { choose?: boolean } = {}): Promise<string> {
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const said = ((await dialog.innerText()) ?? "").replace(/\s+/g, " ").trim();
  const buttons = dialog.getByRole("button");
  // The safe choice comes first, the action last (ConfirmDialog's order).
  await (opts.choose === false ? buttons.first() : buttons.last()).click();
  await dialog.waitFor({ state: "detached" });
  return said;
}

/**
 * Answers the site's own text dialog (`useAskText`, in place of `prompt()`): types `text` into its one field and sends
 * it, or closes it unanswered with `{ choose: false }`. Returns what the dialog said, for the scenario to check.
 */
export async function answerOnPage(page: Page, text: string, opts: { choose?: boolean } = {}): Promise<string> {
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const said = ((await dialog.innerText()) ?? "").replace(/\s+/g, " ").trim();
  await dialog.getByRole("textbox").fill(text);
  const buttons = dialog.getByRole("button");
  await (opts.choose === false ? buttons.first() : buttons.last()).click();
  await dialog.waitFor({ state: "detached" });
  return said;
}

/**
 * The booking form's promo code (and pass), folded behind one link until asked for, or open already when the account holds
 * a pass (docs/features/booking.md#on-the-venue-page): opens it if it is folded, and waits for the code's field.
 */
export async function openPromoCode(page: import("playwright-core").Page): Promise<void> {
  const field = page.getByLabel("Promo code?");
  const ask = page.getByTestId("codes-ask");
  await field.or(ask).first().waitFor();
  if ((await field.count()) === 0) await ask.click();
  await field.waitFor();
}

const claimed = new Set<string>();

/**
 * A court, day and hour free right now, from the availability the venue page
 * itself shows: what a person would see and pick. Scenarios run against a
 * fresh database or a seeded staging one, so none may assume an hour is free.
 */
export async function freeSlot(opts: { sport?: string; fromDay?: number; toDay?: number; hours?: number[]; venueId?: number; notVenueId?: number } = {}): Promise<{
  venueId: number;
  courtId: number;
  date: string;
  hour: number;
}> {
  const sport = opts.sport ?? "badminton";
  const hours = opts.hours ?? [13, 14, 15, 16, 17, 18, 19, 20, 21];
  const { venues } = (await (await fetch(`${url}/api/venues?sport=${sport}`)).json()) as { venues: { id: number; courts: { id: number; sport: string }[] }[] };
  const candidates = venues.filter((v) => v.courts.some((c) => c.sport === sport) && (opts.venueId === undefined || v.id === opts.venueId) && v.id !== opts.notVenueId);
  for (let d = opts.fromDay ?? 3; d <= (opts.toDay ?? 13); d++) {
    const date = dayAhead(d);
    for (const v of candidates) {
      const res = await fetch(`${url}/api/availability?venueId=${v.id}&date=${date}&sport=${sport}`);
      if (!res.ok) continue;
      const { availability, closure } = (await res.json()) as { availability: { court: { id: number }; starts: { minute: number; maxLength: number }[] }[]; closure: unknown };
      if (closure) continue;
      for (const c of availability)
        for (const st of c.starts) {
          const hour = st.minute / 60;
          const key = `${c.court.id}:${date}:${hour}`;
          if (!Number.isInteger(hour) || !hours.includes(hour) || st.maxLength < 60 || claimed.has(key)) continue;
          claimed.add(key);
          return { venueId: v.id, courtId: c.court.id, date, hour };
        }
    }
  }
  throw new Error(`No free ${sport} court found between days ${opts.fromDay ?? 3} and ${opts.toDay ?? 13}.`);
}

/**
 * The account hub opened at one of its parts (`money`, `people`, `attendance-12`; docs/features/booking.md, the account
 * as the customer's hub): a part named by the address is drawn at once, where the others wait until scrolled near. The
 * page is loaded afresh even when the browser is on that address already, where going to it again would only move to
 * the anchor and show what was read before. `base` for a scenario on a server of its own.
 */
export async function openAccount(page: Page, part: string, base: string = url): Promise<void> {
  const address = `${base}/account#${part}`;
  if (page.url() === address) await page.reload();
  else await page.goto(address);
  await page.locator(`#${part}`).waitFor();
}

/**
 * The account's *Have a code?* form, folded under its people (src/components/ManagedPeople.tsx), opened: the code from
 * another guardian, a venue, or for one's own login is entered here.
 */
export async function haveACode(page: Page): Promise<import("playwright-core").Locator> {
  const box = page.getByTestId("have-a-code");
  const form = box.locator("form");
  if (!(await form.isVisible())) await box.locator("summary").click();
  await form.getByLabel("Code", { exact: true }).waitFor();
  return form;
}
