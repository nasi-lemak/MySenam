import { describe, expect } from "vitest";
import type { Page } from "playwright-core";
import { answerOnPage, confirmOnPage, dayAhead, fillContact, fitsScreen, gone, openFold, openReportSection, scenario, signInOwner, signUp, url, weekdayDate, type Actor } from "./harness";
import { canReadEmails, emailed } from "./uatc-support";

/**
 * A venue owner's first day, end to end, on the screens a new owner and their
 * people use: the joins between features that each have scenarios of their
 * own. The four scenarios follow one venue, in order (run them as a file):
 *
 * - **First day BB** (docs/product/marketplace.md, docs/features/venue-guide.md#the-checklist-and-the-journey):
 *   a badminton centre owner in Petaling Jaya finds *List your venue* on a
 *   phone, signs up, sets the venue up from the dashboard's checklist on the
 *   phone (two courts and their rates, round-the-clock hours, online payment
 *   through the stand-in, a test booking, and, as it now takes money online,
 *   the cancellation terms reviewed in the guide), asks to go live; the platform owner
 *   approves; the owner clears the test booking and goes through every tab.
 * - **First day BC** (docs/features/discovery.md, docs/features/payments-and-credit.md#paying-online):
 *   the first customer finds it near them on a phone, books the next hour
 *   today, pays online, is emailed the confirmation and opens My Booking from
 *   its link.
 * - **First day BD** (docs/architecture/authentication.md#staff-invitations,
 *   docs/features/venue-operations.md#a-walk-in-from-the-day-list): the owner adds
 *   the front desk, invited by email; the desk person, on a tablet, checks the
 *   customer in and takes a walk-in in cash from the dashboard's own booking
 *   sheet, checked in at once.
 * - **First day BE** (docs/features/reporting.md#reporting, docs/features/payments-and-credit.md#refunds-made-by-hand):
 *   the owner reads the week's money and the day's cash-up on the phone; the
 *   customer books again, pays online and cancels in time; the owner refunds
 *   by hand and marks it, and the customer sees it refunded.
 *
 * The venue is open round the clock, so the next hour today can always be
 * booked and checked in (the desk checks in from an hour before), except from
 * 23:00 Malaysian time, when the next hour is tomorrow: the release profile
 * waits that hour out before the scenarios, and by hand they are started
 * outside it. Only a marketplace takes sign-ups, payment goes through the
 * Billplz stand-in (tests/uat/gateway.ts: not Billplz) and emails are read
 * from the server's log, so against a deployment these are skipped.
 */

const marketplace = (await fetch(`${url}/list-your-venue`)).status !== 404;

/** Where the centre is, in SS2, Petaling Jaya: away from the other scenarios' venues, so the nearest first is this one. */
const AT = { latitude: 3.1186, longitude: 101.6225 };

/** Every tab a manager's dashboard has, as its tab bar names them for a business's manager. */
const MANAGER_TABS = ["Bookings", "Court schedule", "Occupancy", "Reports", "Courts & rates", "Classes", "Tournaments", "Leagues", "Credit & passes", "Branches & staff", "Guide"];

/** What BB sets up and BC to BE use: the venue, its owner, the first customer and what was paid. */
const day: {
  venueId?: number;
  name?: string;
  owner?: { email: string; password: string };
  customer?: { email: string; password: string };
  code?: string;
  paid?: number;
  walkIn?: { code: string; paid: number };
} = {};

/** A tab of the dashboard, from its tab bar (which wraps on a phone), and known to be open. */
async function tab(page: Page, name: string): Promise<void> {
  const button = page.getByRole("navigation", { name: "Dashboard sections" }).getByRole("button", { name, exact: true });
  await button.scrollIntoViewIfNeeded();
  await button.tap();
  await page.waitForFunction((n) => [...document.querySelectorAll("nav button[aria-current=page]")].some((b) => b.textContent?.trim() === n), name);
}

/** A booking on the day list as the screen shows it: a card on a phone or a tablet, a row of the table on a laptop. */
const dayRow = (page: Page, code: string) => page.locator("li, tr").filter({ hasText: code }).filter({ visible: true }).last();

/** The first free hour of a court on the venue page's grid (its cell's title is the time and the price), chosen, and its price. */
async function firstFreeHour(page: Page, court: string): Promise<{ time: string; price: number }> {
  const cell = page.getByRole("row").filter({ hasText: new RegExp(`^${court}`) }).getByTitle(/^\d{1,2}:\d{2} [AP]M · RM\d+$/).first();
  await cell.scrollIntoViewIfNeeded();
  const [time, price] = (await cell.getAttribute("title"))!.split(" · ");
  await cell.tap();
  return { time, price: Number(price.slice(2)) };
}

/** The owner, signed in on their own phone. */
async function ownerSignsIn(a: Actor): Promise<void> {
  await a.page.goto(`${url}/admin`);
  await a.page.getByLabel("Email").fill(day.owner!.email);
  await a.page.getByLabel("Password").fill(day.owner!.password);
  await a.page.getByRole("button", { name: "Sign in" }).tap();
  await a.page.getByRole("button", { name: /sign out/i }).waitFor({ timeout: 15_000 });
}

/** A booking's code from a confirmation on the screen. */
async function codeOn(page: Page): Promise<string> {
  return (await page.getByText(/MS-[A-Z0-9]{4,}/).first().textContent())!.match(/MS-[A-Z0-9]{4,}/)![0];
}

describe.skipIf(!marketplace || !canReadEmails())("a venue owner's first day", () => {
  scenario("First day BB: a badminton centre owner lists the venue on a phone, sets it up from the checklist there, takes payment online, makes a test booking, goes live once the platform owner approves and clears the test", async (s) => {
    const bb = await s.actor("Owner BB", "phone");
    const page = bb.page;
    const venueName = `Pusat Badminton SS2 ${Date.now().toString(36)}`;
    await bb.context.grantPermissions(["geolocation"], { origin: url });
    await bb.context.setGeolocation(AT);

    await s.step(bb, "finds List your venue at the foot of the home page on the phone; the form fits the screen", async () => {
      await page.goto(url);
      const link = page.getByRole("link", { name: "List your venue" }).last();
      await link.scrollIntoViewIfNeeded();
      await link.tap();
      await page.waitForURL(/\/list-your-venue/);
      // The map is drawn in the browser only, so once it is there the form is live.
      await page.getByRole("button", { name: "Zoom in" }).waitFor();
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
    });

    await s.step(bb, "fills in the venue and themselves, pins it from where they stand, and signs up", async () => {
      await page.getByLabel("Venue name").fill(venueName);
      await page.getByLabel("Area").fill("Petaling Jaya");
      await page.getByLabel("Venue phone").fill("03-7877 2211");
      await page.getByLabel("Address", { exact: true }).fill("8 Jalan SS2/24, SS2, Petaling Jaya");
      await page.getByRole("button", { name: "I'm at the venue: use my location" }).tap();
      await page.getByText("Pinned. Drag the pin if it isn't quite right.").waitFor();
      await page.getByLabel("Your name").fill("Bee Bee Tan");
      await page.getByLabel("Your email").fill(bb.email);
      await page.getByLabel("Choose a password").fill(bb.password);
      await page.getByRole("button", { name: "Sign up" }).tap();
      // The acceptance server sends no email of its own, so the account opens at once, as the page says.
      await page.getByText("Your account is ready").waitFor({ timeout: 15_000 });
    });

    const checklist = page.locator("section").filter({ hasText: "Set up your venue" });
    day.venueId = await s.step(bb, "signs in to the dashboard on the phone: a draft, and a checklist that sends them to the tabs their own tab bar has", async () => {
      await page.getByRole("link", { name: "Go to your dashboard" }).tap();
      await page.getByLabel("Email").fill(bb.email);
      await page.getByLabel("Password").fill(bb.password);
      await page.getByRole("button", { name: "Sign in" }).tap();
      await page.getByRole("button", { name: /sign out/i }).waitFor({ timeout: 15_000 });
      await page.getByText("Your venue is a draft: only you and your staff can see it").waitFor();
      await checklist.getByText("3 steps to go").waitFor();
      // The venue's tab is Branches & staff on a business manager's tab bar, and the checklist says so (B92).
      await checklist.getByText(/how late customers may cancel under Branches & staff\./).waitFor();
      expect(await checklist.getByRole("button", { name: "Branches & staff" }).count()).toBe(3);
      expect(await checklist.getByText(/Venue details/).count()).toBe(0);
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
      const href = await page.getByRole("link", { name: "See your page ↗" }).getAttribute("href");
      return Number(/\/venue\/(\d+)/.exec(href ?? "")![1]);
    });
    day.name = venueName;
    day.owner = { email: bb.email, password: bb.password };

    await s.step(bb, "follows the checklist to Courts & rates and adds two badminton courts at RM20 off-peak and RM30 peak", async () => {
      await checklist.getByRole("button", { name: "Courts & rates" }).tap();
      const add = page.locator("section").filter({ hasText: "Add courts, lanes, bays or a facility" });
      await add.locator('option[value="badminton"]').waitFor({ state: "attached" });
      await add.getByLabel("Activity", { exact: true }).selectOption("badminton");
      await add.getByLabel("How many").fill("2");
      await add.getByLabel(/^Off-peak \(/).fill("20");
      await add.getByLabel(/^Peak \(/).fill("30");
      await add.getByRole("button", { name: "Add", exact: true }).tap();
      await page.getByText("Added Court 1, Court 2.").waitFor();
      await checklist.getByText("2 steps to go").waitFor();
    });

    await s.step(bb, "opens the opening hours from the checklist: the centre runs round the clock, so it opens at midnight and closes at the next", async () => {
      await checklist.locator("li").filter({ hasText: "Check your opening hours" }).getByRole("button", { name: "Branches & staff" }).tap();
      const opens = page.getByLabel("Opens", { exact: true });
      const closes = page.getByLabel("Closes", { exact: true });
      await opens.waitFor();
      // New venues open 8 am to 11 pm, as the checklist says.
      expect(await opens.inputValue()).toBe("08:00");
      expect(await closes.inputValue()).toBe("23:00");
      await opens.fill("00:00");
      await closes.fill("00:00");
      await page.locator("div").filter({ has: opens }).last().getByRole("button", { name: "Save", exact: true }).first().tap();
      await page.locator("main").getByText(`Saved ${venueName}.`).waitFor();
      await checklist.getByText("1 step to go").waitFor();
    });

    await s.step(bb, "follows the checklist's online payment step and saves the gateway's sandbox keys (the stand-in, not Billplz)", async () => {
      const { BILLPLZ_STAND_IN } = await import("./gateway");
      await checklist.locator("li").filter({ hasText: "Take payment online" }).getByRole("button", { name: "Branches & staff" }).tap();
      const panel = page.locator("section#online-payments");
      await panel.getByLabel("API secret key").waitFor();
      await panel.getByLabel("API secret key").fill(BILLPLZ_STAND_IN.apiKey);
      await panel.getByLabel("Collection ID").fill(BILLPLZ_STAND_IN.collectionId);
      await panel.getByLabel("X Signature key").fill(BILLPLZ_STAND_IN.xSignatureKey);
      await panel.getByLabel("Customers can pay online").check();
      await panel.getByLabel("Sandbox (test payments, no real money)").check();
      await panel.locator("button[type=submit]", { hasText: /^Save$/ }).tap();
      await panel.getByText("Checked with the gateway and saved. Customers can pay online.").waitFor();
    });

    const testCode = await s.step(bb, "opens the booking page from the checklist on the phone, a preview, and makes a test booking of the next hour today at the counter's form", async () => {
      const [pub] = await Promise.all([bb.context.waitForEvent("page"), checklist.getByRole("link", { name: "Open your booking page ↗" }).tap()]);
      await pub.getByText("Bookings you make here are test bookings.").waitFor();
      await pub.getByText(/^Open 24 hours, every day/).waitFor();
      expect(await fitsScreen(pub)).toBeLessThanOrEqual(1);
      await firstFreeHour(pub, "Court 1");
      await fillContact(pub, { name: "Bee Bee Tan", phone: bb.phone });
      await pub.getByRole("button", { name: /^Book unpaid · RM[1-9]\d*$/ }).tap();
      await pub.getByText("Booking confirmed!").waitFor({ timeout: 15_000 });
      const code = await codeOn(pub);
      await pub.close();
      return code;
    });

    await s.step(bb, "back on the dashboard, taking money online, the checklist has one step left: the cancellation terms, opened in the guide and marked reviewed there (COM-04)", async () => {
      // The checklist reads itself when the dashboard opens or its tab changes, not as bookings arrive.
      await tab(page, "Bookings");
      await checklist.getByText("1 step to go").waitFor();
      await checklist.locator("li").filter({ hasText: "Review your cancellation and refund terms" }).getByRole("button", { name: "Guide" }).tap();
      const card = page.locator('li[data-step="cancellation-terms"]');
      await card.getByRole("button", { name: "I have reviewed this" }).tap();
      await page.locator('li[data-step="cancellation-terms"][data-state="done"]').waitFor();
    });

    await s.step(bb, "back on the dashboard, the checklist is done and gone; they ask to go live", async () => {
      await tab(page, "Bookings");
      await gone(page.getByText("Set up your venue"));
      await page.getByRole("button", { name: "Ask to go live" }).tap();
      await page.getByText("Your venue is waiting to go live").waitFor();
      // The acceptance server only logs its email, so the banner promises none: it says to look here (round 11's follow-ups).
      await page.getByText("We are checking it. This install sends no email, so look here: once it is live, this banner goes.").waitFor();
    });

    const owner = await signInOwner(await s.actor("Platform owner"));
    await s.step(owner, "finds the venue under Venues & staff → Going live, ticks what they checked and approves it", async () => {
      await owner.page.goto(`${url}/admin`);
      await owner.page.getByRole("button", { name: "Venues & staff" }).click();
      await owner.page.getByRole("heading", { name: /^Going live/ }).waitFor();
      const card = owner.page
        .locator("div")
        .filter({ hasText: venueName })
        .filter({ has: owner.page.getByRole("button", { name: "Approve" }) })
        .filter({ has: owner.page.getByRole("checkbox") })
        .last();
      await card.getByText("2 courts").waitFor();
      for (const label of ["The pin is on the venue", "I phoned the venue's number", "The business exists beyond this form", "Any photos show this venue"])
        await card.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)).check();
      await card.getByRole("button", { name: "Approve" }).click();
      await confirmOnPage(owner.page);
      await owner.page.getByText(`${venueName} is live.`).waitFor();
    });

    await s.step(bb, "sees it live, clears the test booking as the checklist said to: told it is cleared, and the day list shows it cancelled at once, nothing outstanding", async () => {
      await page.reload();
      await page.getByRole("button", { name: /sign out/i }).waitFor({ timeout: 15_000 });
      await tab(page, "Bookings");
      expect(await page.getByText("Your venue is waiting to go live").count()).toBe(0);
      const tests = page.locator("section").filter({ hasText: /^1 test booking from setting up/ });
      await dayRow(page, testCode).getByText("Test").waitFor();
      await tests.getByRole("button", { name: "Clear all test bookings" }).tap();
      expect(await confirmOnPage(page)).toContain("Nobody is messaged.");
      // The panel goes with its last test booking; what was done is still said, and the day list reads itself again (B90).
      await page.getByRole("status").filter({ hasText: "1 test booking cleared." }).waitFor();
      await dayRow(page, testCode).getByText("cancelled").waitFor();
      // Nothing outstanding, in Today's day in numbers at the top of the day list.
      await page.getByTestId("today-overview").locator("dt").filter({ hasText: /^Outstanding:$/ }).locator("+ dd").filter({ hasText: /^RM0$/ }).waitFor();
    });

    await s.step(bb, "goes through every tab of the dashboard on the phone: none is wider than the screen", async () => {
      for (const name of MANAGER_TABS) {
        await tab(page, name);
        await page.waitForLoadState("networkidle");
        expect(await fitsScreen(page), name).toBeLessThanOrEqual(1);
      }
      await tab(page, "Bookings");
    });
  });

  scenario("First day BC: the venue's first customer finds it near them on a phone, books the next hour today and pays online, is emailed the confirmation and opens My Booking from its link", async (s) => {
    const bc = await signUp(await s.actor("Customer BC", "phone"));
    const page = bc.page;
    await bc.context.grantPermissions(["geolocation"], { origin: url });
    await bc.context.setGeolocation(AT);
    day.customer = { email: bc.email, password: bc.password };

    await s.step(bc, "opens MySenam on the phone, asks for venues near them and opens the new centre, open 24 hours", async () => {
      await page.goto(url);
      const near = page.getByRole("button", { name: "Near me" }).last();
      await near.scrollIntoViewIfNeeded();
      await near.tap();
      await page.waitForURL(/near=/);
      const card = page.getByRole("link", { name: new RegExp(day.name!) }).first();
      await card.scrollIntoViewIfNeeded();
      await card.tap();
      await page.waitForURL(new RegExp(`/venue/${day.venueId}`));
      // Midnight to midnight is said as round the clock, never "12:00 AM – 12:00 AM" (B93).
      await page.getByText(/^Open 24 hours, every day · free cancellation until 2 hours before your slot/).waitFor();
      expect(await page.getByText("12:00 AM – 12:00 AM").count()).toBe(0);
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
    });

    const booked = await s.step(bc, "picks the next free hour on Court 1 today, reads the terms and books it", async () => {
      const { price } = await firstFreeHour(page, "Court 1");
      await page.getByText("Free cancellation until 2 hours before your slot starts.").waitFor();
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
      await page.getByRole("button", { name: `Book · RM${price}`, exact: true }).tap();
      await page.getByText("Booking confirmed!").waitFor({ timeout: 15_000 });
      return { code: await codeOn(page), price };
    });
    day.code = booked.code;
    day.paid = booked.price;

    await s.step(bc, "pays online from the confirmation, through the gateway (the stand-in, not Billplz), and is told it is received", async () => {
      await page.getByRole("button", { name: `Pay RM${booked.price} online` }).tap();
      await page.getByRole("heading", { name: "Billplz stand-in (acceptance tests only, not Billplz)" }).waitFor({ timeout: 20_000 });
      expect(await page.getByTestId("bill-amount").textContent()).toBe(`RM${booked.price}.00`);
      await page.getByRole("button", { name: "Pay", exact: true }).tap();
      await page.getByText(`Thank you. RM${booked.price} has been paid for ${booked.code}.`).waitFor({ timeout: 20_000 });
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
    });

    await s.step(bc, "is emailed the confirmation, whose link opens My Booking on the phone showing it paid online", async () => {
      const mail = await emailed(bc.email, new RegExp(`^Booking ${booked.code} confirmed — `));
      expect(mail.text).toContain(`Code: ${booked.code}`);
      expect(mail.text).toContain(`Court 1 at ${day.name}`);
      await page.goto(/https?:\/\/\S+\/my-booking\?\S+/.exec(mail.text)![0]);
      await page.locator(".font-mono").filter({ hasText: booked.code }).first().waitFor();
      await page.getByText(`RM${booked.price} ✓ paid · Paid online`).waitFor();
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
    });
  });

  scenario("First day BD: the owner adds a front-desk account; the desk person signs in on a tablet from the emailed invitation, checks today's customer in and takes a walk-in at the counter in cash", async (s) => {
    const bb = await s.actor("Owner BB", "phone");
    const page = bb.page;
    const desk = await s.actor("Desk BD", "tablet");
    const dp = desk.page;

    await s.step(bb, "adds the front-desk person under Branches & staff on the phone: the form starts on the venue's front desk, and an invitation goes by email", async () => {
      await ownerSignsIn(bb);
      await tab(page, "Branches & staff");
      const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add staff" }) });
      await form.scrollIntoViewIfNeeded();
      // A business with one branch starts on that branch's front desk, never on a manager of every branch (B91).
      expect(await form.getByLabel("Venue", { exact: true }).locator("option:checked").textContent()).toBe(day.name);
      expect(await form.getByLabel("Role", { exact: true }).locator("option:checked").textContent()).toBe("Front desk");
      await form.getByLabel("Name", { exact: true }).fill("Dina Desk");
      await form.getByLabel("Email", { exact: true }).fill(desk.email);
      await form.getByRole("button", { name: "Add staff" }).tap();
      await page.getByText(`An invitation went to ${desk.email}.`).first().waitFor();
    });

    await s.step(desk, "follows the emailed invitation on the counter's tablet, chooses a password and is on the dashboard as front desk", async () => {
      // Sent from the outbox, as the scheduler would send it (it is off on the acceptance server); opening the venue's messages sends what is queued.
      const mail = await emailed(desk.email, /you are invited to the staff dashboard/, { nudge: () => bb.api("GET", `/api/admin/messages?venueId=${day.venueId}`) });
      expect(mail.text).toContain(day.name!);
      await dp.goto(/https?:\/\/\S+\/reset-password\?\S+/.exec(mail.text)![0]);
      await dp.getByRole("heading", { name: "Choose your password" }).waitFor();
      await dp.getByLabel("New password").fill(desk.password);
      await dp.getByRole("button", { name: "Set password and sign in" }).tap();
      await dp.getByText("Your password is set and you are signed in.").waitFor();
      await dp.getByRole("link", { name: "Continue" }).tap();
      await dp.getByRole("button", { name: /sign out/i }).waitFor({ timeout: 15_000 });
      await dp.getByText("Front desk", { exact: true }).first().waitFor();
      expect(await dp.getByRole("button", { name: "Reports", exact: true }).count()).toBe(0);
      expect(await fitsScreen(dp)).toBeLessThanOrEqual(1);
    });

    await s.step(desk, "finds today's booking on the day list, paid online, and checks the customer in", async () => {
      const row = dayRow(dp, day.code!);
      await row.getByText("✓ online").waitFor();
      await row.getByRole("button", { name: "check in", exact: true }).tap();
      await row.getByText(/^in \d{1,2}:\d{2} [AP]M$/).waitFor();
    });

    day.walkIn = await s.step(desk, "takes a walk-in from Today without leaving the dashboard: the booking sheet opens in view and focused, the first free hour on Court 2, the number first, paid in cash and checked in at once, and the day list shows it picked out", async () => {
      await dp.getByRole("button", { name: "Book a walk-in", exact: true }).tap();
      const sheet = dp.getByRole("region", { name: "New booking", exact: true });
      await sheet.waitFor();
      // Opened in view on the tablet, with the focus in it (OPS-9, as a booking's own panels: OPS-5).
      expect(await sheet.evaluate((el) => el === document.activeElement)).toBe(true);
      expect(await sheet.evaluate((el) => {
        const top = el.getBoundingClientRect().top;
        return top >= 0 && top < window.innerHeight;
      })).toBe(true);
      await sheet.getByLabel("Court", { exact: true }).selectOption({ label: "Court 2" });
      await sheet.getByRole("group", { name: "Free times on Court 2" }).getByRole("button").first().tap();
      const choice = sheet.getByTestId("walk-in-choice");
      await choice.getByText(/RM\d+/).waitFor();
      const price = Number(/RM(\d+)/.exec(await choice.innerText())![1]);
      await sheet.getByLabel("Phone", { exact: true }).fill("0127788990");
      await sheet.getByLabel("Name", { exact: true }).fill("Wan Walk-in");
      await sheet.getByLabel("Check them in now").check();
      expect(await fitsScreen(dp)).toBeLessThanOrEqual(1);
      await sheet.getByRole("button", { name: "Cash", exact: true }).tap();
      // Still on the dashboard: what was booked is shown above the list (and said to a screen reader: the first of the two), and the day list picks it out.
      const said = dp.getByText(/^Booked MS-[A-Z0-9]+: Court 2 at \d{1,2}:\d{2} [AP]M, paid \(Cash\)\. Checked in\.$/).filter({ visible: true }).first();
      await said.waitFor({ timeout: 15_000 });
      expect(new URL(dp.url()).pathname).toBe("/admin");
      const code = /MS-[A-Z0-9]+/.exec(await said.innerText())![0];
      expect(new URL(dp.url()).searchParams.get("found")).toBe(code);
      const row = dayRow(dp, code);
      await row.getByText("Wan Walk-in").waitFor();
      await row.getByText(/^in \d{1,2}:\d{2} [AP]M$/).waitFor();
      await row.getByText(/cash/i).first().waitFor();
      return { code, paid: price };
    });
  });

  scenario("First day BE: the owner reads the week's money and the day's cash-up on a phone; the customer cancels a later paid booking in time and is refunded by hand, as the venue's terms say", async (s) => {
    const bb = await s.actor("Owner BB", "phone");
    const page = bb.page;
    const online = day.paid!;
    const cash = day.walkIn!.paid;

    await s.step(bb, "opens Reports for this week on the phone: all of it collected, online and in cash apart, nothing still owed, the first customer among the best", async () => {
      await ownerSignsIn(bb);
      await tab(page, "Reports");
      await page.getByRole("button", { name: "This week" }).tap();
      const main = page.locator("main");
      await main.getByText(`of RM${online + cash} booked`).waitFor();
      // How it was paid, and who the best customers are, sit in folds below the headline (docs/features/reporting.md):
      // opened as the owner taps them.
      await openFold(main.locator("details").filter({ has: page.locator("summary", { hasText: "Payment methods and adjustments" }) }));
      await openReportSection(page, "report-customers");
      await main.getByText("Customer BC Tester").first().waitFor();
      const text = await main.innerText();
      expect(text).toMatch(new RegExp(`COLLECTED\\s+RM${online + cash}\\s`, "i"));
      expect(text).toMatch(new RegExp(`Online\\s+RM${online}\\s`));
      expect(text).toMatch(new RegExp(`Cash\\s+RM${cash}\\s`));
      // Two bookings, each paid: nothing still owed, and no count of bookings owing, since none does (only a balance above
      // zero is counted: docs/features/reporting.md#definitions).
      expect(text).toMatch(/STILL OWED\s+RM0\s/i);
      expect(text).not.toMatch(/STILL OWED\s+RM0\s+across/i);
      expect(text).toContain("Customer BC Tester");
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
    });

    await s.step(bb, "reads today's cash-up under Credit & passes on the phone: the walk-in's cash by Dina Desk and the online payment apart, the drawer to hold the cash", async () => {
      await tab(page, "Credit & passes");
      const sheet = page.locator("section").filter({ has: page.getByRole("heading", { name: "Cash-up", exact: true }) });
      const byMethod = sheet.locator("table").first();
      await byMethod.getByRole("row").filter({ hasText: /^Cash/ }).getByText(`RM${cash}`).first().waitFor();
      expect(await byMethod.getByRole("row").filter({ hasText: /^Online/ }).innerText()).toContain(`RM${online}`);
      expect(await sheet.getByRole("row").filter({ hasText: day.walkIn!.code }).innerText()).toContain("Dina Desk");
      expect(await sheet.getByRole("row").filter({ hasText: day.code! }).innerText()).toContain("Online");
      const till = sheet.getByRole("region", { name: "What each till should hold" });
      expect(await till.getByRole("row").filter({ hasText: /^Cash/ }).innerText()).toContain(`RM${cash}`);
      // The till's table is the widest of the day's money: it scrolls inside the screen (B94).
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
    });

    const bc = await s.actor("Customer BC", "phone");
    const cp = bc.page;
    const later = await s.step(bc, "signs in on the phone, books Court 2 at 10 AM in three days and pays online through the stand-in", async () => {
      await cp.goto(`${url}/login`);
      await cp.getByLabel("Email").fill(day.customer!.email);
      await cp.getByLabel("Password").fill(day.customer!.password);
      await cp.locator("form").getByRole("button", { name: "Sign in" }).tap();
      await cp.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15_000 });
      await cp.goto(`${url}/venue/${day.venueId}?date=${dayAhead(3)}&sport=badminton`);
      const cell = cp.getByRole("row").filter({ hasText: /^Court 2/ }).getByTitle(/^10:00 AM · RM\d+$/);
      await cell.scrollIntoViewIfNeeded();
      const price = Number((await cell.getAttribute("title"))!.split(" · RM")[1]);
      await cell.tap();
      await cp.getByRole("button", { name: `Book · RM${price}`, exact: true }).tap();
      await cp.getByText("Booking confirmed!").waitFor({ timeout: 15_000 });
      const code = await codeOn(cp);
      await cp.getByRole("button", { name: `Pay RM${price} online` }).tap();
      await cp.getByRole("heading", { name: "Billplz stand-in (acceptance tests only, not Billplz)" }).waitFor({ timeout: 20_000 });
      await cp.getByRole("button", { name: "Pay", exact: true }).tap();
      await cp.getByText(`Thank you. RM${price} has been paid for ${code}.`).waitFor({ timeout: 20_000 });
      return { code, price };
    });

    await s.step(bc, "cancels it from My Booking three days ahead, inside free cancellation: told the venue itself refunds what she paid online, by a date a week on", async () => {
      await cp.goto(`${url}/my-booking`);
      await cp.getByTestId(`my-booking-${later.code}`).tap();
      await cp.locator(".font-mono").filter({ hasText: later.code }).first().waitFor();
      await cp.getByText("Free cancellation until 2 hours before your slot starts.").waitFor();
      // Asked first, with what comes back, by the figures the cancellation then uses (round 11's follow-ups).
      await cp.getByRole("button", { name: "Cancel booking" }).tap();
      const asked = await confirmOnPage(cp);
      // The venue's refund period is the default seven days: Billplz has no refund API, so the venue refunds by hand.
      await cp.getByText(`The venue will refund the RM${later.price} you paid online by ${weekdayDate(dayAhead(7))}. It makes this refund itself, and may contact you for your bank details.`).waitFor();
      await cp.getByText("Cancelled", { exact: true }).waitFor();
      expect(asked).toContain("Cancel this booking?");
      expect(asked).toContain(`You paid online: RM${later.price} goes back the way you paid, as the venue's terms say.`);
      expect(asked).toContain("Its time is released for somebody else to book.");
      // No longer "✓ paid" as if nothing had happened.
      await cp.getByText(`RM${later.price} paid, refund owed`).waitFor();
      expect(await fitsScreen(cp)).toBeLessThanOrEqual(1);
    });

    await s.step(bb, "finds it under Refunds owed on the phone, refunds it by bank transfer and marks it refunded with the transfer's reference", async () => {
      await tab(page, "Branches & staff");
      const owed = page.locator("div").filter({ has: page.getByRole("heading", { name: "Refunds owed" }) }).last();
      await owed.scrollIntoViewIfNeeded();
      const line = owed.locator("li").filter({ hasText: later.code });
      expect(await line.innerText()).toContain(`RM${later.price} to Customer BC Tester`);
      expect(await line.innerText()).toContain(`due by ${dayAhead(7)}`);
      await line.getByRole("button", { name: "Refunded" }).tap();
      await answerOnPage(page, "DuitNow FT2611280001");
      await page.getByText("Marked refunded.").waitFor();
      await gone(page.locator("li").filter({ hasText: later.code }).filter({ has: page.getByRole("button", { name: "Refunded" }) }));
    });

    await s.step(bc, "opens the booking again and reads that the refund was made today", async () => {
      await cp.reload();
      await cp.getByText(`RM${later.price} refunded on ${weekdayDate(dayAhead(0))}.`).waitFor();
      await cp.getByText(`RM${later.price} paid, refunded`).waitFor();
    });
  });
});
