import fs from "fs";
import { describe, expect, inject } from "vitest";
import type { Page } from "playwright-core";
import { bookCourt, confirmOnPage, dayAhead, fitsScreen, gone, openAccount, openOnMyBooking, openReportSection, scenario, signInOwner, signUp, url, type Actor } from "./harness";
import { STAFF_PASSWORD, staffApi, staffSignIn } from "./families";
import { longDate } from "../../src/lib/region";

/**
 * Round 10's money workflows as the people involved meet them, each in a
 * browser of their own:
 *
 * - **Import AV** (docs/features/venue-guide.md#bringing-your-customers-across):
 *   a manager moving from a paper book pastes her customers, a member's
 *   membership, a pass balance and a regular's weekly slot, one kind at a
 *   time; the preview shows one row's problem (a court typed wrong), she fixes
 *   it and imports; the desk then finds the regular by his number on the
 *   counter form, and the customer brought across with her note; nobody was
 *   messaged. The desk is not offered the import.
 * - **Renew AW** (docs/features/booking.md#renewing-a-weekly-booking): a
 *   customer's weekly booking near its end; she renews it from My Booking, one
 *   week taken meanwhile by somebody else skipped and named; the desk renews
 *   another customer's weekly booking from *Weekly bookings ending this week
 *   or next*, as that account's own, and the customer is emailed.
 * - **Classes AX** (docs/features/pricing.md#classes-included-in-a-membership):
 *   a manager sets *8 a month* on a plan; a member enrols in a class, told
 *   *You have 8 of 8 classes left*, and pays nothing; the next class says 7;
 *   she cancels before the cutoff and the month's place comes back.
 * - **Freeze AY** (docs/features/pricing.md#a-member-asks-to-freeze-their-membership):
 *   a member asks from her account to freeze her membership; the front desk
 *   sees the request and cannot decide it; a manager approves; the membership
 *   shows suspended to staff and to her.
 * - **Refund AZ** (docs/features/pricing.md#cancelling-a-membership): a
 *   manager cancels a six-month membership sold at the counter today, choosing
 *   *The unused whole months*: 5 of 6, RM250 of RM300, shown before she
 *   confirms; the RM250 is owed back on the day list, on a credit note among
 *   the member's receipts, and handed back from the till into the cash-up.
 * - **Branches BA** (docs/features/reporting.md#all-branches-at-once): a
 *   business manager opens *Reports → All branches of* the business and reads
 *   each branch's figures and their total; a branch's own manager is offered
 *   no such choice.
 *
 * Emails are read from the acceptance server's output (MYSENAM_SEND=log), and
 * checked only where it can be read.
 */

const serverLog = inject("uatServerLog");

interface Mail {
  subject: string;
  text: string;
}

/** The emails the app sent to one address, from its output (`[outbox] email → <to>`, the subject, then the text). */
function emailsTo(address: string): Mail[] {
  if (!serverLog || !fs.existsSync(serverLog)) return [];
  return fs
    .readFileSync(serverLog, "utf8")
    .split("[outbox] ")
    .filter((chunk) => chunk.startsWith(`email → ${address}\n`))
    .map((chunk) => {
      const lines = chunk.split("\n").slice(1);
      const end = lines.findIndex((l, i) => i > 0 && l.startsWith("["));
      const body = (end < 0 ? lines : lines.slice(0, end)).join("\n").trim();
      return { subject: lines[0], text: body.slice(lines[0].length).trim() };
    });
}

/** The one email to this address whose subject matches, once it has gone out. */
async function emailed(address: string, subject: RegExp, timeout = 20_000): Promise<Mail> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const found = emailsTo(address).filter((m) => subject.test(m.subject));
    if (found.length > 1) throw new Error(`${found.length} emails to ${address} match ${subject}`);
    if (found.length === 1) return found[0];
    if (Date.now() > deadline) throw new Error(`No email to ${address} matching ${subject}; sent: ${emailsTo(address).map((m) => m.subject).join(" | ") || "none"}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

const stampOf = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

interface Venue {
  venueId: number;
  name: string;
  courtIds: number[];
  manager: { email: string; name: string; id: number };
  desk: { email: string; name: string; id: number };
}

/**
 * A live venue of a scenario's own, made by the platform's owner, with a
 * manager and a front desk: two tennis courts at `rate` an hour, or a pool
 * sold by the place (for classes).
 */
async function venueOf(owner: Actor, label: string, kind: "tennis" | "pool" = "tennis", rate = 20): Promise<Venue> {
  const stamp = stampOf();
  const name = `${label} ${stamp}`;
  const made = await owner.api("POST", "/api/admin/venues", { name, area: "Subang Jaya", address: "5 Jalan SS 15/4, Subang Jaya", phone: "03-5631 2200" });
  if (made.status !== 201) throw new Error(`venue: ${JSON.stringify(made.body)}`);
  const venueId = (made.body.venue as { id: number }).id;
  const courts =
    kind === "pool"
      ? [{ sport: "swimming", name: "Pool", offPeakRate: 10, peakRate: 10, capacity: 8, maxPlayers: 8, deposit: 0 }]
      : ["Court 1", "Court 2"].map((n) => ({ sport: "tennis", name: n, offPeakRate: rate, peakRate: rate, capacity: 1, deposit: 0 }));
  const courtIds: number[] = [];
  for (const court of courts) {
    const c = await owner.api("POST", "/api/admin/courts", { venueId, ...court });
    if (c.status >= 300) throw new Error(`court: ${JSON.stringify(c.body)}`);
    courtIds.push(((c.body.courts as { id: number }[] | undefined)?.[0] ?? (c.body.court as { id: number })).id);
  }
  const staff = {
    manager: { email: `r10-manager-${stamp}@uat.mysenam.test`, name: `${label} Manager`, id: 0 },
    desk: { email: `r10-desk-${stamp}@uat.mysenam.test`, name: `${label} Desk`, id: 0 },
  };
  for (const role of ["manager", "desk"] as const) {
    const r = await owner.api("POST", "/api/admin/admins", { name: staff[role].name, email: staff[role].email, password: STAFF_PASSWORD, venueId, role });
    if (r.status >= 300) throw new Error(`${role}: ${JSON.stringify(r.body)}`);
    staff[role].id = (r.body.admin as { id: number } | undefined)?.id ?? 0;
  }
  return { venueId, name, courtIds, ...staff };
}

/** A number of the scenario's own, nobody else's: a Malaysian mobile number, written as people write them. */
const numberOf = () => `017-${String(Math.floor(Math.random() * 900) + 100)} ${String(Math.floor(Math.random() * 9000) + 1000)}`;

/** A date as the staff screens write it without a weekday: "10 Dec" (lib/region.ts `shortDate`, written out here). */
const dayMonth = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-MY", { day: "numeric", month: "short", timeZone: "UTC" });

/** The English name of a date's weekday and its month, as a person writes them. */
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
const monthOf = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

/** The venue's grid at one court and hour, for an activity: where a customer books, and the counter too. */
const slotLink = (venueId: number, sport: string, courtId: number, date: string, hour: number) =>
  `${url}/venue/${venueId}?date=${date}&sport=${sport}&court=${courtId}&start=${hour * 60}&minutes=60`;

/** The activity log of a venue, as its manager's API reads it (a check, not the screen). */
async function activity(mgrApi: Actor, venueId: number): Promise<string> {
  return JSON.stringify((await mgrApi.api("GET", `/api/admin/activity?venueId=${venueId}`)).body);
}

/** The outbox's queued messages sent, as staff opening the venue's messages does (the scheduler is off on the acceptance server). */
async function sendQueued(staff: Actor, venueId: number): Promise<{ recipient: string }[]> {
  const res = await staff.api("GET", `/api/admin/messages?venueId=${venueId}`);
  expect(res.status).toBe(200);
  return (res.body.messages as { recipient: string }[]) ?? [];
}

/** A tab of the dashboard, from its navigation. */
async function tab(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name, exact: true }).first().click();
}

/** The membership's row under *Credit & passes*, by its code or holder. */
const membershipRow = (p: Page, text: string) => p.locator("tr").filter({ hasText: text });

// ------------------------------------------------------------------ Import AV

describe("bringing a venue's customers across", () => {
  scenario("Import AV: a manager brings her customers, a membership, a pass balance and a regular's weekly slot across from her old records, fixing the one row the preview shows a problem in; the desk finds the regular by his number at the counter; nobody is messaged", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const club = await venueOf(owner, "Kelab Tenis Subang");
    const mgrApi = await staffApi(await s.actor("Manager API"), club.manager.email);
    // What the venue sells already: a plan and a pass, to bring their holders' balances across onto (setup).
    const plan = await mgrApi.api("POST", "/api/admin/membership-plans", { venueId: club.venueId, name: "Gold", months: 12, price: 300 });
    expect(plan.status, JSON.stringify(plan.body)).toBe(201);
    const pass = await mgrApi.api("POST", "/api/admin/pass-products", { venueId: club.venueId, name: "10-entry pass", entries: 10, price: 150, validDays: 180 });
    expect(pass.status, JSON.stringify(pass.body)).toBeLessThan(300);
    const stamp = stampOf();
    const aisyah = { phone: numberOf(), name: "Aisyah Rahman", email: `aisyah-${stamp}@uat.mysenam.test` };
    const raj = { phone: numberOf(), name: "Raj Kumar", email: `raj-${stamp}@uat.mysenam.test` };
    const weekday = weekdayOf(dayAhead(3));
    const memberFrom = dayAhead(-40);
    const memberTo = dayAhead(300);
    const passUntil = dayAhead(90);
    const manager = await s.actor("Manager");
    const mp = manager.page;
    const box = () => mp.getByTestId("customer-import");
    const preview = () => box().getByTestId("import-preview");
    /** One kind's rows pasted and previewed: what the preview then says. */
    const pasteAndPreview = async (kind: string, rows: string) => {
      await box().getByRole("tab", { name: kind, exact: true }).click();
      await box().getByLabel("Rows", { exact: true }).fill(rows);
      await box().getByRole("button", { name: "Preview", exact: true }).click();
    };
    const lineOf = (n: number) => preview().locator("tbody tr").nth(n - 1);

    const desk = await s.actor("Desk");
    await s.step(desk, "opens Venue details: the front desk is offered no Bring your customers across (a manager's)", async () => {
      await staffSignIn(desk, club.desk.email);
      await tab(desk.page, "Venue details");
      await desk.page.getByRole("button", { name: /^Facilities \(\d+ ticked\)$/ }).waitFor();
      expect(await desk.page.getByRole("button", { name: "Bring your customers across" }).count()).toBe(0);
      const refused = await desk.api("POST", "/api/admin/import", { venueId: club.venueId, kind: "customers", text: `${aisyah.phone}, ${aisyah.name}` });
      expect(refused.status).toBe(403);
    });

    await s.step(manager, "under Venue details, opens Bring your customers across and pastes two customers from her paper book, one with an email and a note; the preview says each is a new customer; she imports them", async () => {
      await staffSignIn(manager, club.manager.email);
      await tab(mp, "Venue details");
      await mp.getByRole("button", { name: "Bring your customers across" }).click();
      await box().getByText("Nobody gets an account or a message, and nobody is signed up for marketing.", { exact: false }).waitFor();
      await pasteAndPreview("Customers", `phone, name, email, note\n${aisyah.phone}, ${aisyah.name}, ${aisyah.email}, Prefers court 2\n${raj.phone}, ${raj.name}`);
      await preview().getByText("2 to bring across, 0 already here, 0 with a problem").waitFor();
      expect(await lineOf(1).textContent()).toContain(`New customer: ${aisyah.name}.`);
      expect(await lineOf(2).textContent()).toContain(`New customer: ${raj.name}.`);
      await box().getByRole("button", { name: "Import 2 rows" }).click();
      await box().getByRole("status").getByText("Brought across: 2 rows. 0 were already here.").waitFor();
    });

    await s.step(manager, "brings Aisyah's Gold membership across (nothing sold) and her pass with 4 entries left (brought forward at no price)", async () => {
      await pasteAndPreview("Members", `${aisyah.phone}, Gold, ${memberFrom}, ${memberTo}`);
      await lineOf(1).getByText(`Gold for ${aisyah.name}, ${memberFrom} to ${memberTo}: brought across, nothing sold.`).waitFor();
      await box().getByRole("button", { name: "Import 1 row", exact: true }).click();
      await box().getByRole("status").getByText("Brought across: 1 row. 0 were already here.").waitFor();
      await box().getByRole("tab", { name: "Pass and credit balances", exact: true }).click();
      await box().getByText("A pass is brought across at no price: a refund gives nothing back here.", { exact: false }).waitFor();
      await pasteAndPreview("Pass and credit balances", `${aisyah.phone}, 10-entry pass, 4, ${passUntil}`);
      await lineOf(1).getByText(`10-entry pass for ${aisyah.name}: 4 entries left, until ${passUntil}. Brought forward, nothing sold.`).waitFor();
      await box().getByRole("button", { name: "Import 1 row", exact: true }).click();
      await box().getByRole("status").waitFor();
    });

    const first = await s.step(manager, `pastes Raj's weekly slot with the court typed wrong: the preview shows that row's problem and offers no import; she fixes it, previews again, and imports four ${weekday}s`, async () => {
      const slot = (court: string) => `${raj.phone}, ${raj.name}, ${court}, ${weekday}, 20:00, 60, ${dayAhead(1)}, 4`;
      await pasteAndPreview("Regulars' weekly slots", slot("Court 9"));
      await preview().getByText("0 to bring across, 0 already here, 1 with a problem").waitFor();
      await preview().getByText("Fix the rows with a problem, or take them out, and preview again: nothing is imported while any row has one.").waitFor();
      expect(await lineOf(1).getAttribute("data-status")).toBe("error");
      await lineOf(1).getByText('No court here is called "Court 9".').waitFor();
      expect(await box().getByRole("button", { name: /^Import \d+ rows?$/ }).isDisabled()).toBe(true);
      await box().getByLabel("Rows", { exact: true }).fill(slot("Court 1"));
      await box().getByText("The rows changed since the preview: preview again before importing.").waitFor();
      expect(await box().getByRole("button", { name: /^Import \d+ rows?$/ }).isDisabled()).toBe(true);
      await box().getByRole("button", { name: "Preview", exact: true }).click();
      await preview().getByText("1 to bring across, 0 already here, 0 with a problem").waitFor();
      const said = (await lineOf(1).locator("td").last().textContent())!;
      expect(said).toMatch(new RegExp(`^Court 1, ${weekday}s at 8:00 PM for 60 minutes, from \\d{4}-\\d{2}-\\d{2}: 4 weeks booked, unpaid \\(pay at the counter\\)\\.$`));
      await box().getByRole("button", { name: "Import 1 row", exact: true }).click();
      await box().getByRole("status").waitFor();
      return /from (\d{4}-\d{2}-\d{2})/.exec(said)![1];
    });

    await s.step(manager, "pastes the customers again by mistake: both are already here and nothing is added twice; the membership is listed under Credit & passes marked Brought across", async () => {
      await pasteAndPreview("Customers", `${aisyah.phone}, ${aisyah.name}, ${aisyah.email}, Prefers court 2\n${raj.phone}, ${raj.name}`);
      await preview().getByText("0 to bring across, 2 already here, 0 with a problem").waitFor();
      expect(await box().getByRole("button", { name: /^Import \d+ rows?$/ }).isDisabled()).toBe(true);
      await tab(mp, "Credit & passes");
      await membershipRow(mp, aisyah.name).filter({ hasText: "Gold" }).getByTestId("brought-across").first().waitFor();
      expect(await activity(mgrApi, club.venueId)).toContain("customers.imported");
    });

    await s.step(desk, "at the counter, types Raj's number on the booking form: the venue knows him, and Use fills his name; Aisyah's number shows her brought across, not booked yet, with the venue's note", async () => {
      const p = desk.page;
      await p.goto(slotLink(club.venueId, "tennis", club.courtIds[1], dayAhead(2), 10));
      await p.getByRole("button", { name: /^Book unpaid · RM/ }).waitFor();
      const known = p.getByTestId("counter-lookup");
      await p.getByLabel("Phone", { exact: true }).fill(raj.phone);
      await known.getByText("Known here").waitFor();
      const rajLine = known.locator("li").filter({ hasText: raj.name });
      await rajLine.waitFor();
      await rajLine.getByRole("button", { name: "Use", exact: true }).click();
      expect(await p.getByLabel("Name", { exact: true }).inputValue()).toBe(raj.name);
      await p.getByLabel("Phone", { exact: true }).fill(aisyah.phone);
      const aisyahLine = known.locator("li").filter({ hasText: aisyah.name });
      await aisyahLine.getByText("brought across from the venue's old records, not booked here yet").waitFor();
      await aisyahLine.getByText("Note: Prefers court 2").waitFor();
    });

    await s.step(desk, `on the day list for ${first}, finds Raj's 8 PM on Court 1, unpaid`, async () => {
      const p = desk.page;
      await p.goto(`${url}/admin`);
      await tab(p, "Bookings");
      await p.getByLabel("Day to show").fill(first);
      await p.locator("tr").filter({ hasText: raj.name }).filter({ hasText: "Court 1" }).getByRole("button", { name: "unpaid" }).waitFor();
    });

    await s.step(manager, "reads the venue's messages: nothing was sent or queued to anybody brought across", async () => {
      const messages = await sendQueued(mgrApi, club.venueId);
      const digits = (v: string) => v.replace(/\D/g, "");
      for (const m of messages) {
        expect(m.recipient).not.toBe(aisyah.email);
        expect(digits(m.recipient ?? "")).not.toContain(digits(raj.phone).slice(1));
        expect(digits(m.recipient ?? "")).not.toContain(digits(aisyah.phone).slice(1));
      }
      expect(emailsTo(aisyah.email)).toEqual([]);
    });
  });
});

// ------------------------------------------------------------------ Renew AW

describe("renewing a weekly booking", () => {
  scenario("Renew AW: a customer renews her weekly booking near its end from My Booking, a week somebody else has taken skipped and named; the desk renews another customer's weekly booking from the day list, as that account's own, and he is emailed", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const club = await venueOf(owner, "Kelab Tenis Puchong");
    const mgrApi = await staffApi(await s.actor("Manager API"), club.manager.email);
    // Customers may book 30 days ahead here, so the weeks after a booking ending in ten days are open to renew (setup).
    const rules = await mgrApi.api("POST", "/api/admin/house-rules", { venueId: club.venueId, aheadDays: 30 });
    expect(rules.status, JSON.stringify(rules.body)).toBe(200);
    const [court1, court2] = club.courtIds;
    const hour = 19;
    const [w1, w2, w3, w4] = [3, 10, 17, 24].map(dayAhead);
    // Two customers' weekly bookings of two weeks each, the last within the fortnight (setup).
    const siti = await signUp(await s.actor("Siti", "phone"));
    const sitis = await bookCourt(siti, court1, w1, hour, 2);
    const hafiz = await signUp(await s.actor("Hafiz"));
    await bookCourt(hafiz, court2, w1, hour, 2);
    // Somebody else takes Siti's court in the second week after her last.
    const other = await signUp(await s.actor("Other"));
    await bookCourt(other, court1, w4, hour);

    await s.step(siti, `on her phone, opens her weekly booking on My Booking: it ends on ${w2}, and renewing would book the same court and time again from ${w3}`, async () => {
      const p = siti.page;
      await openOnMyBooking(p, sitis.code, siti.phone);
      const renew = p.getByTestId("series-renew");
      await renew.getByText(/^Your weekly booking ends on /).waitFor();
      expect(await renew.textContent()).toContain(`Court 1 at ${club.name}`);
      expect(await renew.textContent()).toContain("Renewing books the same court and time again from");
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
    });

    await s.step(siti, "chooses Renew it: two weeks, about RM40 at today's prices; renews, and is told 1 of 2 weeks booked, the week already taken named and skipped", async () => {
      const p = siti.page;
      const renew = p.getByTestId("series-renew");
      await renew.getByRole("button", { name: "Renew it" }).click();
      expect(await renew.getByLabel("Weeks").inputValue()).toBe("2");
      await renew.getByText("About RM40 for 2 weeks at today's prices. A week someone else has taken is skipped and not charged.").waitFor();
      await renew.getByRole("button", { name: "Renew for 2 weeks" }).click();
      const done = p.getByTestId("series-renewed");
      await done.getByText("Weeks booked: 1 of 2.").waitFor();
      await done.getByText(`Already taken, so skipped: ${dayMonth(w4)}.`).waitFor();
      const mine = (await siti.api("GET", "/api/my/bookings")).body.bookings as { date: string; status: string; courtId?: number }[];
      expect(mine.filter((b) => b.status === "confirmed").map((b) => b.date).sort()).toEqual([w1, w2, w3]);
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
    });

    const desk = await s.actor("Desk");
    await s.step(desk, "on the Bookings tab, finds Hafiz's weekly booking among those ending this week or next (emailed), and Siti's renewed one no longer listed", async () => {
      await staffSignIn(desk, club.desk.email);
      await tab(desk.page, "Bookings");
      const panel = desk.page.getByTestId("series-ending");
      const line = panel.locator("li").filter({ hasText: "Hafiz Tester" });
      await line.waitFor();
      expect(await line.textContent()).toContain(`Court 2, ${club.name}`);
      expect(await line.textContent()).toContain(`last week ${dayMonth(w2)}`);
      await line.getByText("· Emailed").waitFor();
      expect(await panel.locator("li").filter({ hasText: "Siti Tester" }).count()).toBe(0);
    });

    await s.step(desk, "renews it for two weeks, not paid yet: both weeks booked; Hafiz's account holds them and he is emailed that the desk renewed it", async () => {
      const panel = desk.page.getByTestId("series-ending");
      const line = panel.locator("li").filter({ hasText: "Hafiz Tester" });
      await line.getByRole("button", { name: "Renew", exact: true }).click();
      expect(await line.getByLabel("Weeks").inputValue()).toBe("2");
      await line.getByRole("button", { name: "Renew for 2 weeks" }).click();
      await panel.getByText("Hafiz Tester: weeks booked 2 of 2.").waitFor();
      const his = (await hafiz.api("GET", "/api/my/bookings")).body.bookings as { date: string; status: string }[];
      expect(his.filter((b) => b.status === "confirmed").map((b) => b.date).sort()).toEqual([w1, w2, w3, w4]);
      expect(await activity(mgrApi, club.venueId)).toContain("booking.series_renewed");
      await sendQueued(mgrApi, club.venueId);
      if (serverLog) {
        const m = await emailed(hafiz.email, new RegExp(`^Your weekly booking at ${club.name} has been renewed$`));
        expect(m.text).toContain("front desk renewed your weekly booking on Court 2: 2 weeks booked");
      }
    });
  });
});

// ------------------------------------------------------------------ Classes AX

describe("classes included in a membership", () => {
  scenario("Classes AX: a manager sets 8 classes a month on a plan; a member enrols in a class, told she has 8 of 8 left, and pays nothing; the next class says 7; she cancels before the cutoff and the class goes back to the month", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const centre = await venueOf(owner, "Pusat Akuatik Puchong", "pool");
    const mgrApi = await staffApi(await s.actor("Manager API"), centre.manager.email);
    const made = await mgrApi.api("POST", "/api/admin/membership-plans", { venueId: centre.venueId, name: "Swim club", months: 3, price: 180 });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const planId = (made.body.plan as { id: number }).id;
    // Two classes on the same day, so in the same month (setup).
    const date = dayAhead(3);
    const month = monthOf(date);
    const stamp = stampOf();
    const classes: { id: number; name: string }[] = [];
    for (const [name, h] of [[`Aqua fit ${stamp}`, 10], [`Lap swim ${stamp}`, 18]] as const) {
      const c = await mgrApi.api("POST", "/api/admin/classes", { courtId: centre.courtIds[0], name, instructor: "Cikgu Lina", date, start: h * 60, end: h * 60 + 60, capacity: 6, price: 25 });
      expect(c.status, JSON.stringify(c.body)).toBeLessThan(300);
      classes.push({ id: ((c.body.classes as { id: number }[] | undefined)?.[0] ?? (c.body.class as { id: number })).id, name });
    }
    const manager = await s.actor("Manager");
    const member = await signUp(await s.actor("Member", "phone"));
    const p = member.page;

    await s.step(manager, "under Credit & passes → Plans and tiers, sets the Swim club plan's classes included to a number a month: 8", async () => {
      const mp = manager.page;
      await staffSignIn(manager, centre.manager.email);
      await tab(mp, "Credit & passes");
      const row = mp.locator("li").filter({ hasText: "Swim club" }).filter({ has: mp.getByTestId("plan-classes") });
      await row.getByLabel("classes included:").selectOption({ label: "a number a month" });
      const perMonth = row.getByLabel("Classes a month");
      await perMonth.waitFor();
      await perMonth.fill("8");
      await perMonth.blur();
      await expect
        .poll(async () => ((await mgrApi.api("GET", `/api/admin/membership-plans?venueId=${centre.venueId}`)).body.plans as { id: number; classesIncluded?: unknown }[]).find((x) => x.id === planId)?.classesIncluded, { timeout: 10_000 })
        .toMatchObject({ kind: "monthly", perMonth: 8 });
      expect(await row.getByLabel("Classes a month").inputValue()).toBe("8");
    });

    // The plan sold to her at the counter, on her account (setup: the sale is not this scenario's subject).
    const sold = await mgrApi.api("POST", "/api/admin/memberships", {
      venueId: centre.venueId,
      holderName: "Member Tester",
      holderPhone: member.phone,
      accountEmail: member.email,
      startsOn: dayAhead(0),
      tierId: planId,
      via: "cash",
    });
    expect(sold.status, JSON.stringify(sold.body)).toBe(201);

    const openClass = async (name: string) => {
      await p.goto(`${url}/classes?date=${date}`);
      await p.locator("li").filter({ hasText: name }).getByRole("button", { name: "Enrol", exact: true }).click();
      return p.getByRole("dialog");
    };

    const code = await s.step(member, `on her phone, opens the ${classes[0].name} class: told she has 8 of 8 classes left in ${month}, the place included; enrols for RM0`, async () => {
      const form = await openClass(classes[0].name);
      await form.getByText(`You have 8 of 8 classes left in ${month}: this place is included in your membership.`).waitFor();
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
      await form.getByRole("button", { name: "Enrol · RM0" }).click();
      await p.getByText("You're enrolled").waitFor({ timeout: 15_000 });
      const mine = (await member.api("GET", "/api/my/bookings")).body.bookings as { code: string; totalPrice: number; status: string; date: string }[];
      const enrolment = mine.find((b) => b.status === "confirmed" && b.date === date)!;
      expect(enrolment.totalPrice).toBe(0);
      return enrolment.code;
    });

    await s.step(member, `opens the ${classes[1].name} class the same day: 7 of 8 left in ${month}`, async () => {
      const form = await openClass(classes[1].name);
      await form.getByText(`You have 7 of 8 classes left in ${month}: this place is included in your membership.`).waitFor();
      await form.getByRole("button", { name: "Enrol · RM0" }).waitFor();
    });

    await s.step(member, "cancels the first class on My Booking, days before it starts: cancelled, nothing to refund", async () => {
      await openOnMyBooking(p, code, member.phone);
      await p.getByRole("button", { name: "Cancel booking" }).click();
      await confirmOnPage(p);
      await p.getByText("Cancelled", { exact: true }).waitFor();
      expect(await p.getByText(/refund(ed)? RM[1-9]/).count()).toBe(0);
    });

    await s.step(member, `opens the ${classes[1].name} class again: 8 of 8 left in ${month}, the cancelled class given back to the month`, async () => {
      const form = await openClass(classes[1].name);
      await form.getByText(`You have 8 of 8 classes left in ${month}: this place is included in your membership.`).waitFor();
    });
  });
});

// ------------------------------------------------------------------ Freeze AY

describe("a member asks to freeze", () => {
  scenario("Freeze AY: a member asks from her account to freeze her membership for two weeks; the front desk sees the request and cannot decide it; a manager approves; the membership shows suspended to staff and to her", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const club = await venueOf(owner, "Gim Kelana Jaya", "pool");
    const mgrApi = await staffApi(await s.actor("Manager API"), club.manager.email);
    const member = await signUp(await s.actor("Member", "phone"));
    const sold = await mgrApi.api("POST", "/api/admin/memberships", {
      venueId: club.venueId,
      holderName: "Member Tester",
      holderPhone: member.phone,
      accountEmail: member.email,
      startsOn: dayAhead(0),
      expiresOn: dayAhead(90),
      price: 120,
      priceReason: "Three months, no plan for it",
      via: "cash",
    });
    expect(sold.status, JSON.stringify(sold.body)).toBe(201);
    const code = (sold.body.membership as { code: string }).code;
    const [from, until] = [dayAhead(7), dayAhead(20)];
    const p = member.page;
    const card = () => p.getByTestId("membership-freeze").locator("li").filter({ hasText: code });

    await s.step(member, "on her account page, on her phone, asks to freeze her membership for two weeks while she works abroad: sent, the venue to decide", async () => {
      await p.goto(`${url}/account#money`);
      await card().getByRole("button", { name: "Ask to freeze" }).click();
      await card().getByText("From 7 to 90 days, starting tomorrow at the earliest. The venue decides; there is no fee.").waitFor();
      await card().getByLabel("First day").fill(from);
      await card().getByLabel("Last day").fill(until);
      await card().getByLabel("Reason (optional)").fill("Working in Penang for two weeks.");
      await card().getByRole("button", { name: "Send the request" }).click();
      await card().getByText("Sent. The venue will tell you its decision by email.").waitFor();
      await card().getByText(`You asked to freeze it from ${from} until ${until}. The venue will tell you its decision.`).waitFor();
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
    });

    const desk = await s.actor("Desk");
    const queueLine = (page: Page) => page.getByTestId("freeze-queue").locator("li").filter({ hasText: code });
    await s.step(desk, "under Credit & passes, reads the request (whose, the days, who asked and why) and is offered no Approve or Decline; asked anyway, the server refuses", async () => {
      await staffSignIn(desk, club.desk.email);
      await tab(desk.page, "Credit & passes");
      const line = queueLine(desk.page);
      await line.getByText(`${code} · Member Tester · ${from} to ${until} (14 days)`).waitFor();
      await line.getByText("asked by Member Tester").waitFor();
      await line.getByText("Their reason: Working in Penang for two weeks.").waitFor();
      expect(await line.getByRole("button", { name: "Approve" }).count()).toBe(0);
      expect(await line.getByRole("button", { name: "Decline" }).count()).toBe(0);
      const queue = await desk.api("GET", `/api/admin/membership-freezes?venueId=${club.venueId}`);
      const id = (queue.body.open as { id: number }[])[0].id;
      const refused = await desk.api("POST", `/api/admin/membership-freezes/${id}`, { decision: "approve" });
      expect(refused.status).toBe(403);
    });

    const manager = await s.actor("Manager");
    await s.step(manager, "approves it, after a confirm that bookings in those days are flagged, never cancelled: suspended from the first day to the last; the membership's row says so", async () => {
      const mp = manager.page;
      await staffSignIn(manager, club.manager.email);
      await tab(mp, "Credit & passes");
      await queueLine(mp).getByRole("button", { name: "Approve" }).click();
      const asked = await confirmOnPage(mp);
      await mp.locator("main").getByText(`Approved: suspended from ${from} until ${until}.`).waitFor();
      expect(asked).toContain(`Suspend ${code} from ${from} until ${until}?`);
      expect(asked).toContain("Bookings already made for those days are flagged for you, never cancelled.");
      await gone(queueLine(mp).getByRole("button", { name: "Approve" }));
      await mp.getByTestId("freeze-queue").getByText("No requests waiting.").waitFor();
      await membershipRow(mp, code).getByText(`Suspended from ${from} until ${until}`).first().waitFor();
      expect(await activity(mgrApi, club.venueId)).toContain("membership.freeze_approved");
    });

    await s.step(member, "on her account page: the request approved, frozen from the first day to the last, her membership shown suspended; emailed the suspension", async () => {
      await openAccount(p, "money");
      await card().getByText(`Approved: frozen from ${from} until ${until}.`).waitFor();
      const mine = p.locator("section").filter({ has: p.getByRole("heading", { name: "Your memberships" }) });
      // The account writes dates in words, with the year (lib/region.ts longDate).
      await mine.getByText(`Suspended from ${longDate(from, "en", false)} until ${longDate(until, "en", false)}`).waitFor();
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
      await sendQueued(mgrApi, club.venueId);
      if (serverLog) {
        const m = await emailed(member.email, new RegExp(`^Your membership at ${club.name} is suspended$`));
        expect(m.text).toContain(`from ${from} until ${until}`);
      }
    });
  });
});

// ------------------------------------------------------------------ Refund AZ

describe("cancelling a membership with the unused months back", () => {
  scenario("Refund AZ: a manager cancels a six-month membership sold at the counter today, giving back the unused months, RM250 of RM300, shown first; owed back on the day list, a credit note on the member's receipts, handed back into the cash-up", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const club = await venueOf(owner, "Kelab Tenis Damansara");
    const mgrApi = await staffApi(await s.actor("Manager API"), club.manager.email);
    const made = await mgrApi.api("POST", "/api/admin/membership-plans", { venueId: club.venueId, name: "Six months", months: 6, price: 300 });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const member = await signUp(await s.actor("Member"));
    // Sold at the counter today, paid in cash, on her account (setup).
    const sold = await mgrApi.api("POST", "/api/admin/memberships", {
      venueId: club.venueId,
      holderName: "Member Tester",
      holderPhone: member.phone,
      accountEmail: member.email,
      startsOn: dayAhead(0),
      tierId: (made.body.plan as { id: number }).id,
      via: "cash",
    });
    expect(sold.status, JSON.stringify(sold.body)).toBe(201);
    const code = (sold.body.membership as { code: string }).code;

    const desk = await s.actor("Desk");
    await s.step(desk, "under Credit & passes, finds the membership and is offered no Cancel (a manager's)", async () => {
      await staffSignIn(desk, club.desk.email);
      await tab(desk.page, "Credit & passes");
      const row = membershipRow(desk.page, code);
      await row.first().waitFor();
      expect(await row.getByRole("button", { name: "Cancel", exact: true }).count()).toBe(0);
    });

    const manager = await s.actor("Manager");
    const mp = manager.page;
    await s.step(manager, "cancels it, choosing what goes back: nothing by default; the unused whole months shows 5 of 6 months unused, RM250 of RM300, owed back at the counter on a credit note", async () => {
      await staffSignIn(manager, club.manager.email);
      await tab(mp, "Credit & passes");
      await membershipRow(mp, code).getByRole("button", { name: "Cancel", exact: true }).click();
      const dialog = mp.getByRole("dialog", { name: "What goes back" });
      await dialog.getByText(`Cancel Member Tester's membership (${code})? Member rates stop for them at once.`).waitFor();
      await dialog.getByText("Nothing goes back: the sale stays sold, with no credit note.").waitFor();
      await dialog.getByLabel("The unused whole months").check();
      await dialog.getByText("5 of 6 months unused: RM250 of RM300").waitFor();
      await dialog.getByText("Paid at the counter: a credit note, and owed back at the counter until somebody hands it over.").waitFor();
      await dialog.getByText("What it already gave (member prices on bookings already made, classes included) is not taken back.").waitFor();
    });

    await s.step(manager, "confirms: cancelled, RM250 given back with a credit note", async () => {
      await mp.getByRole("dialog", { name: "What goes back" }).getByRole("button", { name: "Cancel the membership" }).click();
      await mp.locator("main").getByText(`${code} cancelled. Bookings already made keep the price they were given. RM250 given back, with a credit note.`).waitFor();
      expect(await activity(mgrApi, club.venueId)).toContain("given back for 5 of 6 months unused");
    });

    const note = await s.step(manager, "on the Bookings tab, the RM250 is listed as still to hand back at the counter: whose, the membership, how it was paid and its credit note", async () => {
      await tab(mp, "Bookings");
      const owed = mp.getByTestId("owed-sales");
      const line = owed.locator("li").filter({ hasText: code });
      const text = (await line.textContent())!;
      expect(text).toMatch(new RegExp(`^Member Tester · membership ${code} · RM250 by Cash · credit note \\S+`));
      return /credit note (\S+?)(Handed|$)/.exec(text)![1];
    });

    await s.step(member, "finds among her receipts the credit note for RM250, and is emailed that 5 of its 6 months go back, to collect at the counter", async () => {
      const p = member.page;
      await p.goto(`${url}/account#money`);
      const receipts = p.locator("section").filter({ has: p.getByRole("heading", { name: "Receipts" }) });
      const line = receipts.locator("li").filter({ hasText: note });
      await line.waitFor();
      expect(await line.textContent()).toContain("RM250");
      await sendQueued(mgrApi, club.venueId);
      if (serverLog) {
        const m = await emailed(member.email, new RegExp(`^Your membership at ${club.name} is cancelled$`));
        expect(m.text).toContain("RM250 goes back to you for the 5 of its 6 months not yet begun.");
        expect(m.text).toContain("Collect it at the venue's counter.");
      }
    });

    await s.step(manager, "hands the RM250 back from the till when she comes: it leaves the list and the cash-up counts the credit note under her name", async () => {
      const owed = mp.getByTestId("owed-sales");
      await owed.locator("li").filter({ hasText: code }).getByRole("button", { name: "Handed back RM250" }).click();
      // A payout on the record: asked first, naming the amount and to whom.
      const ask = mp.getByRole("dialog").filter({ hasText: "Hand RM250 back to Member Tester for" });
      await ask.getByRole("button", { name: "Yes, handed back" }).click();
      await mp.getByText("RM250 handed back to Member Tester. It is recorded, with your name.").waitFor();
      await gone(mp.getByTestId("owed-sales").locator("li").filter({ hasText: code }));
      await tab(mp, "Credit & passes");
      const sheet = mp.locator("section").filter({ has: mp.getByRole("heading", { name: "Cash-up", exact: true }) });
      // The cash-up's second table lists each receipt and credit note, with who took or gave it.
      const entry = sheet.locator("table").nth(1).locator("tbody tr").filter({ hasText: note });
      await entry.waitFor();
      expect(await entry.textContent()).toContain(club.manager.name);
      expect(await entry.locator("td").last().textContent()).toBe("−RM250");
    });
  });
});

// ------------------------------------------------------------------ Branches BA

describe("all branches at once", () => {
  scenario("Branches BA: a business manager opens Reports → All branches of the business and reads each branch's money and bookings side by side with their total; a branch's own manager is offered no such choice", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const hall = await venueOf(owner, "Arena Shah Alam Tenis", "tennis", 20);
    const centre = await venueOf(owner, "Arena Klang Tenis", "tennis", 30);
    const stamp = stampOf();
    const businessName = `Arena Sukan ${stamp}`;
    const grouped = await owner.api("POST", "/api/admin/businesses", { name: businessName, venueIds: [hall.venueId, centre.venueId] });
    expect(grouped.status, JSON.stringify(grouped.body)).toBe(201);
    const businessId = grouped.body.businessId as number;
    const boss = { email: `r10-business-${stamp}@uat.mysenam.test`, name: "Arena Business Manager" };
    const added = await owner.api("POST", "/api/admin/admins", { name: boss.name, email: boss.email, password: STAFF_PASSWORD, businessId });
    expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);
    // A customer's hour at each branch, and a second at the second; the desks take cash for all but one (setup).
    const customer = await signUp(await s.actor("Customer"));
    const day = dayAhead(2);
    const atHall = await bookCourt(customer, hall.courtIds[0], day, 10);
    const atCentre = await bookCourt(customer, centre.courtIds[0], day, 10);
    const unpaid = await bookCourt(customer, centre.courtIds[1], day, 11);
    for (const [venue, booking] of [[hall, atHall], [centre, atCentre]] as const) {
      const deskApi = await staffApi(await s.actor(`${venue.name.split(" ")[1]} desk API`), venue.desk.email);
      const paid = await deskApi.api("POST", "/api/admin/payments", { code: booking.code, paid: true, via: "cash" });
      expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    }
    expect(unpaid.totalPrice).toBe(30);
    const [from, to] = [dayAhead(0), dayAhead(6)];

    const branchManager = await s.actor("Branch manager");
    await s.step(branchManager, "a branch's own manager opens Reports: only her own branch, no All branches", async () => {
      await staffSignIn(branchManager, hall.manager.email);
      await tab(branchManager.page, "Reports");
      const pick = branchManager.page.getByLabel("Venue", { exact: true });
      await pick.waitFor();
      const options = await pick.locator("option").allTextContents();
      expect(options).toEqual([hall.name]);
      const refused = await branchManager.api("GET", `/api/admin/reports/branches?businessId=${businessId}&from=${from}&to=${to}`);
      expect(refused.status).toBe(403);
    });

    const manager = await s.actor("Business manager");
    const p = manager.page;
    const table = () => p.getByTestId("all-branches").getByRole("table", { name: "All branches", exact: true });
    /** One figure's row, read as each column's heading → its cell: the branches in whatever order the report puts them. */
    const figure = async (label: string): Promise<Record<string, string>> => {
      const heads = (await table().locator("thead th").allTextContents()).map((h) => h.trim()).slice(1);
      const row = table().locator("tr").filter({ has: p.locator("th", { hasText: new RegExp(`^${label}$`) }) }).first();
      const cells = (await row.locator("td").allTextContents()).map((c) => c.trim());
      return Object.fromEntries(heads.map((h, i) => [h, cells[i]]));
    };
    const byBranch = (hallValue: string, centreValue: string, total: string) => ({ [hall.name]: hallValue, [centre.name]: centreValue, "All branches": total });
    await s.step(manager, `the business manager opens Reports, chooses All branches of ${businessName} for the coming week: a column for each branch and one for all branches`, async () => {
      await staffSignIn(manager, boss.email);
      await tab(p, "Reports");
      const pick = p.getByLabel("Venue", { exact: true });
      await pick.selectOption({ label: `All branches of ${businessName}` });
      await p.getByLabel("From", { exact: true }).fill(from);
      await p.getByLabel("Until", { exact: true }).fill(to);
      const report = p.getByTestId("all-branches");
      await report.getByRole("heading", { name: `${businessName}: all branches, ${from} to ${to}` }).waitFor();
      await report.getByText("Every amount is in", { exact: false }).waitFor();
      await openReportSection(p, "report-branch-details");
      const heads = (await table().locator("thead th").allTextContents()).map((h) => h.trim()).slice(1);
      expect([...heads.slice(0, 2)].sort()).toEqual([hall.name, centre.name].sort());
      expect(heads[2]).toBe("All branches");
    });

    await s.step(manager, "reads the money: booked RM20 and RM60, RM80 in all; collected RM20 and RM30, RM50 in all, all of it cash; RM30 still owed at the second branch; three bookings", async () => {
      expect(await figure("Booked")).toEqual(byBranch("RM20", "RM60", "RM80"));
      expect(await figure("Collected")).toEqual(byBranch("RM20", "RM30", "RM50"));
      expect(await figure("Collected: Cash")).toEqual(byBranch("RM20", "RM30", "RM50"));
      expect(await figure("Still owed")).toEqual(byBranch("RM0", "RM30", "RM30"));
      expect(await figure("Bookings played")).toEqual(byBranch("1", "2", "3"));
      expect(await figure("Hours sold")).toEqual(byBranch("1", "2", "3"));
    });
  });
});
