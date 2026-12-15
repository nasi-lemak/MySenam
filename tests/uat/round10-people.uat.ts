import fs from "fs";
import QRCode from "qrcode";
import { describe, expect, inject, vi } from "vitest";
import type { Page } from "playwright-core";
import { OWNER } from "../e2e/server";
import { bookCourt, dayAhead, fitsScreen, freeSlot, gone, openDashboardTab, openMoreSettings, openOnMyBooking, openReportSection, scenario, signInOwner, signUp, url, type Actor, type Device, type Scenario } from "./harness";
import { clockedServer, instantOfDay, rebase, type ClockedServer } from "./day-support";
import { STAFF_PASSWORD, staffApi, staffSignIn } from "./families";
import { longDate } from "../../src/lib/region";
import { addCoach } from "./guide-support";

/**
 * Round 10's workflows about people, as they meet them, each in a browser of their own, on a laptop or a phone:
 *
 * - **Opponent AU** (docs/features/matchmaking.md#finding-an-opponent, ADR 0091): a futsal captain lists her booking
 *   *Looking for an opponent*, the other team paying half the court; another adult captain finds it on Play and asks; she
 *   accepts; he pays the half online (the Billplz stand-in, tests/uat/gateway.ts: not Billplz) to the venue, towards her
 *   booking. A signed-out visitor and a player declared under 18 are shown no listing.
 * - **Door AP** (docs/features/venue-operations.md#doors-and-turnstiles, docs/integrations/external-api.md#for-devices,
 *   ADR 0090): a manager makes a key for a door; a member shows her entry code on her account page; the door asks
 *   `POST /api/v1/entry/check` with the code it scanned (here a `fetch` from the scenario, as a device would) and is
 *   answered allowed with a short name, on the record; the desk sees her in, *came in by the door*; the exit closes it.
 *   Another member's code, his membership ended, is refused. Runs on a second server whose clock moves on two days for
 *   the membership to end (tests/uat/day-support.ts).
 * - **Unstaffed AQ** (venue-operations.md#entry-with-no-set-time): with nobody on the counter now by the venue's staffed
 *   times, a member who was never shown round is refused on the self check-in page, nothing spent; the desk records her
 *   induction; she checks herself in.
 * - **Support AR** (docs/operations/pilot-daily-operations.md#support-cases, #platform-overview): a customer sees the
 *   venue's own number on My Booking, then reports a problem with the booking's code carried in; the platform owner sees
 *   it in the queue and in the venue's open cases on the overview, emails a reply (sent through the outbox) and closes it.
 * - **Emergency AS** (docs/features/programmes.md#an-emergency-contact-for-a-child): a guardian gives one emergency
 *   contact for her daughter; the coach's register at his link shows it on the lesson's day, not the day before nor once
 *   the lesson is over. Clocked server, as Door AP.
 * - **Coach pay AT** (programmes.md#a-coachs-own-past-and-what-they-are-owed): at the coach's link, his past 60 days with
 *   the registers' counts, and the month's amount, equal to his row of the manager's coach report. Clocked server.
 *
 * Emails are read from the acceptance server's output (MYSENAM_SEND=log), and the clocked server is started from the
 * build, so the scenarios that need either are skipped against a deployment, as is Opponent AU, which pays through the
 * gateway stand-in.
 */

vi.setConfig({ testTimeout: 600_000 });

const serverLog = inject("uatServerLog");
const gateway = inject("uatGateway");

const stampOf = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

interface Venue {
  venueId: number;
  name: string;
  courtIds: number[];
  manager: { email: string; name: string };
  desk: { email: string; name: string };
}

interface CourtSpec {
  sport: string;
  name: string;
  rate: number;
  capacity?: number;
}

/** A live venue of a scenario's own, made by the platform's owner through the app (setup), with a manager and a front desk. */
async function venueOf(owner: Actor, label: string, courts: CourtSpec[], extra: Record<string, unknown> = {}): Promise<Venue> {
  const stamp = stampOf();
  const name = `${label} ${stamp}`;
  const made = await owner.api("POST", "/api/admin/venues", { name, area: "Puchong", address: "12 Jalan Puteri 2/4, Bandar Puteri", phone: "03-8060 1234", ...extra });
  if (made.status !== 201) throw new Error(`venue: ${JSON.stringify(made.body)}`);
  const venueId = (made.body.venue as { id: number }).id;
  const courtIds: number[] = [];
  for (const c of courts) {
    const r = await owner.api("POST", "/api/admin/courts", {
      venueId,
      sport: c.sport,
      name: c.name,
      offPeakRate: c.rate,
      peakRate: c.rate,
      capacity: c.capacity ?? 1,
      ...(c.capacity ? { maxPlayers: c.capacity } : {}),
      deposit: 0,
    });
    if (r.status >= 300) throw new Error(`court: ${JSON.stringify(r.body)}`);
    courtIds.push(((r.body.courts as { id: number }[] | undefined)?.[0] ?? (r.body.court as { id: number })).id);
  }
  const staff = {
    manager: { email: `r10p-manager-${stamp}@uat.mysenam.test`, name: `${label} Manager` },
    desk: { email: `r10p-desk-${stamp}@uat.mysenam.test`, name: `${label} Desk` },
  };
  for (const role of ["manager", "desk"] as const) {
    const r = await owner.api("POST", "/api/admin/admins", { name: staff[role].name, email: staff[role].email, password: STAFF_PASSWORD, venueId, role });
    if (r.status >= 300) throw new Error(`${role}: ${JSON.stringify(r.body)}`);
  }
  return { venueId, name, courtIds, ...staff };
}

/** Signed in on the dashboard's own page of a server (the acceptance server unless another is named). */
async function dashboardSignIn(a: Actor, email: string, password = STAFF_PASSWORD, base = url): Promise<void> {
  await a.page.goto(`${base}/admin`);
  await a.page.getByLabel("Email").fill(email);
  await a.page.getByLabel("Password").fill(password);
  await a.page.getByRole("button", { name: "Sign in" }).click();
  await a.page.getByRole("button", { name: /sign out/i }).waitFor({ timeout: 15_000 });
}

/** A customer signed in on a page of their own server (the clocked one): the account made there through the API as setup, then the sign-in page. */
async function customerSignIn(a: Actor, base: string): Promise<void> {
  const res = await a.api("POST", "/api/auth/login", { email: a.email, password: a.password });
  if (res.status !== 200) throw new Error(`sign-in ${a.name}: ${res.status} ${JSON.stringify(res.body)}`);
  await a.page.goto(`${base}/account`);
}

/** The venue open round the clock (setup by the owner), so an entry or a lesson is never refused for the hour this runs at. */
async function openAllDay(owner: Actor, venueId: number, more: Record<string, unknown> = {}): Promise<void> {
  const r = await owner.api("PATCH", `/api/admin/venues/${venueId}`, { openMin: 0, closeMin: 24 * 60, ...more });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}

/** A gym floor taking entries with no set time, self check-in on, and a plan whose members come in without booking (setup by the manager). */
async function gymEntries(mgrApi: Actor, venueId: number, gym: number): Promise<number> {
  const rules = await mgrApi.api("POST", "/api/admin/booking-policies", { venueId, level: "court", courtId: gym, settings: { entryMode: true, entryPrice: 0, entrySelfCheckIn: true } });
  expect(rules.status, JSON.stringify(rules.body)).toBe(200);
  const plan = await mgrApi.api("POST", "/api/admin/membership-plans", { venueId, name: "Gym monthly", months: 1, price: 100, admitsEntry: true });
  expect(plan.status, JSON.stringify(plan.body)).toBeLessThan(300);
  return (plan.body.plan as { id: number }).id;
}

/** A membership on the gym plan sold at the counter to a member's account (setup): from today for the plan's month, or to the end given, a manager's term with its reason. */
async function sellGym(mgrApi: Actor, venueId: number, planId: number, member: Actor, expiresOn?: string): Promise<string> {
  const sold = await mgrApi.api("POST", "/api/admin/memberships", {
    venueId,
    tierId: planId,
    holderName: `${member.name} Tester`,
    holderPhone: member.phone,
    accountEmail: member.email,
    startsOn: dayAhead(0),
    ...(expiresOn ? { expiresOn, price: 10, priceReason: "A two-day trial of the gym" } : {}),
    via: "cash",
  });
  expect(sold.status, JSON.stringify(sold.body)).toBe(201);
  return (sold.body.membership as { code: string }).code;
}

/** The desk's *Entry without booking* on the Bookings tab, and its *In now* list. */
const entryDesk = (p: Page) => p.locator("section").filter({ has: p.getByRole("heading", { name: "Entry without booking" }) });
async function openEntryDesk(desk: Actor): Promise<void> {
  await desk.page.reload();
  await desk.page.getByRole("button", { name: /sign out/i }).waitFor({ timeout: 15_000 });
  await openDashboardTab(desk.page, "Bookings");
  await entryDesk(desk.page).getByRole("heading", { name: "In now" }).waitFor();
}

/** The emails the app sent to one address, from a server's output (`[outbox] email → <to>`, the subject, then the text). */
function emailsTo(output: string, address: string): { subject: string; text: string }[] {
  return output
    .split("[outbox] ")
    .filter((chunk) => chunk.startsWith(`email → ${address}\n`))
    .map((chunk) => {
      const lines = chunk.split("\n").slice(1);
      const end = lines.findIndex((l, i) => i > 0 && l.startsWith("["));
      const body = (end < 0 ? lines : lines.slice(0, end)).join("\n").trim();
      return { subject: lines[0], text: body.slice(lines[0].length).trim() };
    });
}

/** The acceptance server's output, where it writes what it sends. */
const mainOutput = () => (serverLog && fs.existsSync(serverLog) ? fs.readFileSync(serverLog, "utf8") : "");

/** The one email to this address whose text matches, once the outbox has sent it. */
async function emailed(address: string, match: RegExp, timeout = 20_000): Promise<{ subject: string; text: string }> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const found = emailsTo(mainOutput(), address).filter((m) => match.test(`${m.subject}\n${m.text}`));
    if (found.length === 1) return found[0];
    if (found.length > 1) throw new Error(`${found.length} emails to ${address} match ${match}`);
    if (Date.now() > deadline) throw new Error(`No email to ${address} matching ${match}; sent: ${emailsTo(mainOutput(), address).map((m) => m.subject).join(" | ") || "none"}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** The SVG path a QR code draws, whatever its colours: what a scanner reads from the screen. */
const qrPath = (svg: string) => [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]).sort((a, b) => b.length - a.length)[0];

// ------------------------------------------------------------------ Opponent AU

describe.skipIf(gateway === null)("finding an opponent for a booked pitch", () => {
  scenario("Opponent AU: a futsal captain lists her pitch, the other team to pay half; another adult captain finds it on Play and asks; she accepts; he pays his half online; nobody signed out or under 18 sees it", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const arena = await venueOf(owner, "Arena Futsal Puchong", [{ sport: "futsal", name: "Pitch A", rate: 80 }]);
    // The arena takes payment online, through the Billplz stand-in's sandbox keys (setup by the owner).
    const { BILLPLZ_STAND_IN } = await import("./gateway");
    const keys = await owner.api("PUT", `/api/admin/venues/${arena.venueId}/payment-settings`, { provider: "billplz", credentials: { ...BILLPLZ_STAND_IN }, sandbox: true, enabled: true });
    expect(keys.status, JSON.stringify(keys.body)).toBe(200);
    const booker = await signUp(await s.actor("Aina"), { profile: { adult: true } });
    const captain = await signUp(await s.actor("Hafiz", "phone"), { profile: { adult: true } });
    const minor = await signUp(await s.actor("Danial", "phone"), { profile: { adult: false } });
    const visitor = await s.actor("Visitor", "phone");
    const slot = await freeSlot({ sport: "futsal", venueId: arena.venueId, fromDay: 2, toDay: 8, hours: [20, 21] });
    // Aina's pitch, RM80, booked online and to be paid at the venue (setup).
    const { code } = await bookCourt(booker, slot.courtId, slot.date, slot.hour);
    const team = `Harimau ${stampOf().slice(-4)}`;
    const theirs = `Rimau Selatan ${stampOf().slice(-4)}`;
    const panel = (p: Page) => p.getByTestId("opp-panel");

    const listingId = await s.step(booker, "on My Booking, lists her pitch looking for an opponent: her team's name, a level, a note, and the other team paying half the court online; told the booking stays hers", async () => {
      const p = booker.page;
      await openOnMyBooking(p, code, booker.phone);
      await p.getByRole("button", { name: /Look for an opponent/ }).click();
      const form = p.getByTestId("opp-list-form");
      await form.getByText("The booking stays yours whatever happens.").waitFor();
      await form.getByLabel("Your team's name").fill(team);
      await form.getByLabel("Level").selectOption({ label: "Intermediate" });
      await form.getByLabel("Note (optional)").fill("Friendly game, bibs provided");
      await form.getByLabel("They pay half the court (online, to the venue)").check();
      await form.getByRole("button", { name: "List it" }).click();
      await panel(p).getByRole("heading", { name: "Looking for an opponent" }).waitFor();
      expect(await panel(p).getByTestId("opp-money").textContent()).toBe("You pay half the court: RM40, to the venue");
      await panel(p).getByText("No team has asked yet.").waitFor();
      const share = await panel(p).getByRole("link", { name: "Share on WhatsApp" }).getAttribute("href");
      const text = decodeURIComponent(new URL(share!).searchParams.get("text")!);
      expect(text).toContain(`${team} is looking for an opponent: Futsal`);
      return Number(/\/play\?opponent=(\d+)/.exec(text)![1]);
    });

    await s.step(visitor, "signed out, on a phone, opens Play and the shared link: asked to sign in, shown no team", async () => {
      const p = visitor.page;
      await p.goto(`${url}/play`);
      await p.getByTestId("opp-sign-in").getByText("Sign in to see teams looking for an opponent.").waitFor();
      await p.goto(`${url}/play?opponent=${listingId}`);
      await p.getByTestId("opp-sign-in").getByText("A team is looking for an opponent. Sign in to see it.").waitFor();
      expect(await p.getByText(team).count()).toBe(0);
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
      expect((await visitor.api("GET", "/api/opponents")).status).toBe(401);
    });

    await s.step(minor, "signed in, declared under 18, opens the shared link: told finding an opponent is for adults, shown no team and nothing to ask", async () => {
      const p = minor.page;
      await p.goto(`${url}/play?opponent=${listingId}`);
      await p.getByTestId("opp-adults").getByText("Finding an opponent is for players who have said they are 18 or over in their playing profile.").waitFor();
      expect(await p.getByText(team).count()).toBe(0);
      expect(await p.getByRole("button", { name: "Ask to play" }).count()).toBe(0);
      expect((await minor.api("GET", "/api/opponents")).status).toBe(403);
      expect((await minor.api("POST", `/api/opponents/${listingId}`, { teamName: "Budak FC" })).status).toBe(403);
    });

    await s.step(captain, "on his phone, finds her team on Play under Futsal: the team, the level, when and where, that he pays RM40 to the venue; never her name or booking", async () => {
      const p = captain.page;
      await p.goto(`${url}/play`);
      await p.getByTestId("opponent-finder").getByLabel("Activity").selectOption({ label: "Futsal" });
      const card = p.getByTestId(`opp-listing-${listingId}`);
      await card.getByText(team).waitFor();
      expect(await card.textContent()).toContain("Intermediate");
      expect(await card.textContent()).toContain(`Pitch A, ${arena.name}`);
      expect(await card.getByTestId("opp-money").textContent()).toBe("You pay half the court: RM40, to the venue");
      await card.getByText("“Friendly game, bibs provided”").waitFor();
      expect(await card.textContent()).not.toContain("Aina");
      expect(await card.textContent()).not.toContain(code);
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
    });

    await s.step(captain, "asks to play with his own team's name, told he pays RM40 online if they accept and the booking stays theirs; his request waits for their answer", async () => {
      const p = captain.page;
      const card = p.getByTestId(`opp-listing-${listingId}`);
      await card.getByRole("button", { name: "Ask to play" }).tap();
      await card.getByText("If they accept, you pay RM40 online to the venue, towards their booking. The booking stays theirs.").waitFor();
      await card.getByLabel("Your team's name").fill(theirs);
      await card.getByRole("button", { name: "Send" }).tap();
      await card.getByText("Asked: waiting for their answer").waitFor();
    });

    await s.step(booker, "sees his team asking on her booking and accepts it: an opponent found, his team and his first name and initial, their half of RM40 not paid yet", async () => {
      const p = booker.page;
      await p.reload();
      await p.locator(".font-mono").filter({ hasText: code }).first().waitFor();
      const asking = panel(p).locator("li").filter({ hasText: theirs });
      await asking.getByRole("button", { name: "Accept" }).click();
      await panel(p).getByRole("heading", { name: "Opponent found" }).waitFor();
      await panel(p).getByText(`Playing against ${theirs} (captain Hafiz T.)`).waitFor();
      await panel(p).getByText("Their half (RM40) is not paid yet.").waitFor();
      expect(await panel(p).textContent()).not.toContain(captain.phone);
      // Her own split waits: their half is theirs, never offered to her friends (B87).
      await p.getByRole("button", { name: "Pay RM80 online" }).waitFor();
      await gone(p.getByText("Split the cost", { exact: true }));
    });

    await s.step(captain, "sees the match under his requests and opens Pay your half: RM40 for Aina's booking at the arena, paid to the venue itself", async () => {
      const p = captain.page;
      await p.goto(`${url}/play`);
      const mine = p.getByTestId("opponent-finder").locator("li").filter({ hasText: `As ${theirs}` });
      await mine.getByText(`Playing against ${team} (captain Aina T.)`).waitFor();
      await mine.getByRole("link", { name: "Pay your half: RM40" }).tap();
      await p.getByRole("heading", { name: `Aina's booking at ${arena.name}` }).waitFor();
      await p.getByText("Your share: RM40").waitFor();
      await p.getByText(`You pay ${arena.name} directly, through its own payment page, and get a receipt.`, { exact: false }).waitFor();
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
    });

    await s.step(captain, "pays it on the venue's payment page (the Billplz stand-in, not Billplz): RM40.00; Play then says his half is paid to the venue", async () => {
      const p = captain.page;
      await p.getByRole("button", { name: "Pay my share" }).tap();
      await p.getByRole("heading", { name: "Billplz stand-in (acceptance tests only, not Billplz)" }).waitFor({ timeout: 20_000 });
      expect(await p.getByTestId("bill-amount").textContent()).toBe("RM40.00");
      await p.getByRole("button", { name: "Pay", exact: true }).click();
      await p.waitForURL((u) => u.origin === new URL(url).origin, { timeout: 20_000 });
      await p.goto(`${url}/play`);
      await p.getByTestId("opponent-finder").getByText("Your half (RM40) is paid to the venue.").waitFor();
    });

    await s.step(booker, "sees on her booking that their half is paid to the venue: still RM40, her own RM40 left to pay, no link to send friends; the booking still hers", async () => {
      const p = booker.page;
      await p.reload();
      await panel(p).getByText("Their half (RM40) is paid to the venue.").waitFor();
      // The half stays what they paid, never half of what is left (B87: it read RM20).
      expect(await panel(p).getByTestId("opp-money").textContent()).toBe("You pay half the court: RM40, to the venue");
      await p.getByRole("button", { name: "Pay RM40 online" }).waitFor();
      await gone(p.getByText("Split the cost", { exact: true }));
      expect(await p.getByText("Send this link to your friends:").count()).toBe(0);
      const mine = (await booker.api("GET", "/api/my/bookings")).body.bookings as { code: string; status: string; totalPrice: number; sharesPaid?: number; paymentStatus: string }[];
      expect(mine.find((b) => b.code === code)).toMatchObject({ status: "confirmed", totalPrice: 80, sharesPaid: 40, paymentStatus: "unpaid" });
    });
  });
});

// ------------------------------------------------------------------ Door AP

describe.skipIf(!serverLog)("a venue's door asks who may come in", () => {
  scenario("Door AP: a manager makes a door key; a member shows her entry code, the door asks and lets her in on the record, told a short name only; the desk sees her in; the exit closes it; an ended membership is refused", async (s) => {
    const server = await clockedServer(s.dir);
    try {
      await door(s, server);
    } finally {
      await server.stop();
    }
  });
});

async function door(s: Scenario, server: ClockedServer): Promise<void> {
  const base = server.base;
  const actor = async (name: string, device: Device = "desktop") => rebase(await s.actor(name, device), server);
  const owner = await signInOwner(await actor("Owner"));
  const gym = await venueOf(owner, "Iron Den Puchong", [{ sport: "gym", name: "Gym floor", rate: 10, capacity: 20 }]);
  const floor = gym.courtIds[0];
  await openAllDay(owner, gym.venueId);
  const mgrApi = await staffApi(await actor("Manager API"), gym.manager.email);
  const planId = await gymEntries(mgrApi, gym.venueId, floor);
  const nur = await signUp(await actor("Nur", "phone"));
  const amir = await signUp(await actor("Amir", "phone"));
  // Nur a member for the plan's month; Amir on a two-day trial that ends tomorrow (setup at the counter).
  await sellGym(mgrApi, gym.venueId, planId, nur);
  await sellGym(mgrApi, gym.venueId, planId, amir, dayAhead(1));
  const manager = await actor("Manager");
  const desk = await actor("Desk");

  /** What a door asks MySenam, as a device would: the key in the header, what it scanned, the resource it stands at. */
  const ask = async (key: string, path: "check" | "exit", body: Record<string, unknown>) => {
    const res = await fetch(`${base}/api/v1/entry/${path}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Record<string, unknown> };
  };

  const key = await s.step(manager, "under Venue details → API and webhooks, makes a key for a door or turnstile: told it only asks who may come in and sees no customer's details; the key is shown once to copy", async () => {
    const p = manager.page;
    await dashboardSignIn(manager, gym.manager.email, STAFF_PASSWORD, base);
    // A manager's tab (the owner's is *Venues & staff*).
    await p.getByRole("navigation", { name: "Dashboard sections" }).getByRole("button", { name: "Venue details", exact: true }).click();
    // A gym with no key yet: the integrations are folded under More settings, at the foot of the tab.
    await openMoreSettings(p);
    await p.getByRole("heading", { name: "API and webhooks" }).waitFor();
    await p.getByLabel("Key name").fill("Front turnstile");
    await p.getByLabel("Key scope").selectOption({ label: "For a door or turnstile (lets people in: no bookings, no customer details)" });
    await p.getByText("A key for a door or turnstile can only ask whether somebody may come in now and say who went out", { exact: false }).waitFor();
    await p.getByRole("button", { name: "Make a key" }).click();
    await p.getByText('API key "Front turnstile": copy it now, it will not be shown again.').waitFor();
    // The whole key, once (the list beside it shows only its first characters).
    const shown = (await p.getByText(/^ms_e_[\w-]{24,}$/).textContent())!.trim();
    await p.getByRole("button", { name: "Done" }).click();
    await p.locator("li").filter({ hasText: "Front turnstile" }).getByText("for a door or turnstile").waitFor();
    return shown;
  });

  const showCode = async (who: Actor): Promise<string> => {
    const p = who.page;
    await customerSignIn(who, base);
    const pass = p.getByTestId("entry-pass");
    await pass.getByRole("heading", { name: "Your entry code" }).waitFor();
    await pass.getByText(`Show this at the door or turnstile at ${gym.name}.`, { exact: false }).waitFor();
    const answer = p.waitForResponse((r) => r.url().endsWith("/api/my/entry-code") && r.request().method() === "POST");
    await pass.getByRole("button", { name: "Show your entry code" }).tap();
    const { code, qr } = (await (await answer).json()) as { code: string; qr: string };
    const img = pass.getByRole("img", { name: "Your entry code as a QR code" });
    await img.waitFor();
    // The QR on the screen is the code itself, as a scanner reads it; the address never holds it.
    const src = decodeURIComponent((await img.getAttribute("src"))!.replace(/^data:image\/svg\+xml;utf8,/, ""));
    expect(src).toBe(qr);
    expect(qrPath(src)).toBe(qrPath(await QRCode.toString(code, { type: "svg", margin: 1, errorCorrectionLevel: "M" })));
    expect(p.url()).not.toContain(code);
    expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
    return code;
  };

  const nurCode = await s.step(nur, "on her phone, opens her account and shows her entry code: a QR for the door at the gym, hers alone", () => showCode(nur));

  await s.step(nur, "at the turnstile: the door asks with her code and the gym floor, to let her in; allowed on her membership, until when, her first name and initial only, logged and never cached", async () => {
    const r = await ask(key, "check", { credential: nurCode, door: floor, record: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ allow: true, reason: "membership", name: "Nur T.", recorded: true });
    expect(typeof r.body.until).toBe("string");
    expect(JSON.stringify(r.body)).not.toContain(nur.phone);
    expect(JSON.stringify(r.body)).not.toContain(nur.email);
    expect(r.cache).toBe("no-store");
    // Back through the door: still allowed, nothing new recorded.
    const again = await ask(key, "check", { credential: nurCode, door: floor, record: true });
    expect(again.body).toMatchObject({ allow: true, reason: "already_in", recorded: false });
  });

  await s.step(desk, "on Bookings → Entry without booking, sees Nur in now on her membership, came in by the door", async () => {
    await dashboardSignIn(desk, gym.desk.email, STAFF_PASSWORD, base);
    await openEntryDesk(desk);
    const line = entryDesk(desk.page).locator("li").filter({ hasText: "Nur Tester" });
    await line.waitFor();
    expect(await line.textContent()).toMatch(/Gym floor · Membership · came in by the door · until /);
  });

  const amirCode = await s.step(amir, "on his phone, shows his own entry code while his two-day trial runs", () => showCode(amir));

  await s.step(nur, "goes out through the turnstile: the exit closes her entry, and the desk's list then has nobody in", async () => {
    const r = await ask(key, "exit", { credential: nurCode, door: floor });
    expect(r.body).toEqual({ allow: true, reason: "checked_out" });
    await openEntryDesk(desk);
    await entryDesk(desk.page).getByText("Nobody is in on entry.").waitFor();
  });

  // Two days on: Amir's trial ended yesterday.
  server.setNow(instantOfDay(dayAhead(2), 10 * 60));

  await s.step(amir, "two days later, his trial over, scans the code he still has: the door is told no, nothing lets him in, and his account no longer offers the code", async () => {
    const r = await ask(key, "check", { credential: amirCode, door: floor, record: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ allow: false, reason: "nothing_admits" });
    expect(r.body.name).toBeUndefined();
    await amir.page.goto(`${base}/account`);
    await amir.page.getByRole("heading", { name: "Receipts" }).or(amir.page.getByRole("heading", { name: "My bookings" })).first().waitFor();
    await gone(amir.page.getByTestId("entry-pass"));
    await openEntryDesk(desk);
    await entryDesk(desk.page).getByText("Nobody is in on entry.").waitFor();
  });
}

// ------------------------------------------------------------------ Unstaffed AQ

describe("letting yourself in when nobody is on the counter", () => {
  scenario("Unstaffed AQ: with nobody on the counter now, a member never shown round is refused on the self check-in page and nothing is spent; the desk records her induction; she checks herself in", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const gym = await venueOf(owner, "Gim Bandar Puteri", [{ sport: "gym", name: "Gym floor", rate: 10, capacity: 20 }]);
    const floor = gym.courtIds[0];
    // Somebody on the counter only for an hour starting two hours from now (Malaysian time), so now is unstaffed (setup).
    const now = new Date(Date.now() + 8 * 3_600_000);
    const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
    await openAllDay(owner, gym.venueId, { staffedFromMin: (minute + 120) % 1440, staffedToMin: (minute + 180) % 1440 });
    const mgrApi = await staffApi(await s.actor("Manager API"), gym.manager.email);
    const planId = await gymEntries(mgrApi, gym.venueId, floor);
    const siti = await signUp(await s.actor("Siti", "phone"));
    const membership = await sellGym(mgrApi, gym.venueId, planId, siti);
    const desk = await s.actor("Desk");
    const page = siti.page;

    await s.step(siti, "on her phone, opens the gym floor's check-in page and checks in on her membership: refused, nobody is on the counter and she needs a run-through at the desk first", async () => {
      await page.goto(`${url}/checkin/entry/${floor}`);
      await page.getByRole("heading", { name: "Check in: Gym floor" }).waitFor();
      await page.getByRole("button", { name: `Check in: Membership ${membership} (Gym monthly)` }).tap();
      await page
        .getByRole("alert")
        .getByText("Nobody is on the counter now. Before letting yourself in at these hours you need a one-off run-through at the desk: drop in while the counter is open.")
        .waitFor();
      expect(await page.getByText("You're in", { exact: false }).count()).toBe(0);
      expect(await fitsScreen(page)).toBeLessThanOrEqual(1);
    });

    await s.step(desk, "sees nobody in on entry: nothing was let in or spent", async () => {
      await staffSignIn(desk, gym.desk.email);
      await openEntryDesk(desk);
      await entryDesk(desk.page).getByText("Nobody is in on entry.").waitFor();
    });

    await s.step(desk, "under Courts & rates → Cleared for unstaffed hours, records Siti's induction after showing her round: she can now use the venue out of hours", async () => {
      const p = desk.page;
      await openDashboardTab(p, "Courts & rates");
      const panel = p.locator("div.rounded-xl").filter({ has: p.getByText("Cleared for unstaffed hours", { exact: true }) }).last();
      await panel.getByLabel("Name", { exact: true }).fill("Siti Tester");
      await panel.getByLabel("Phone", { exact: true }).fill(siti.phone);
      await panel.getByLabel("IC checked, shown the alarm").fill("Shown the alarm and the way out");
      await panel.getByRole("button", { name: "Record induction" }).click();
      await panel.getByText("Siti Tester can now use this venue out of hours.").waitFor();
    });

    await s.step(siti, "checks in again on her membership: she is in, until when her entry counts", async () => {
      await page.reload();
      await page.getByRole("button", { name: `Check in: Membership ${membership} (Gym monthly)` }).tap();
      await page.getByRole("status").getByText("You're in, Siti.").waitFor();
      await page.getByText(/^Your entry counts until /).waitFor();
    });

    await s.step(desk, "sees Siti in now on her membership, checked herself in", async () => {
      await openEntryDesk(desk);
      const line = entryDesk(desk.page).locator("li").filter({ hasText: "Siti Tester" });
      expect(await line.textContent()).toMatch(/Gym floor · Membership · checked themself in · until /);
    });
  });
});

// ------------------------------------------------------------------ Support AR

describe.skipIf(!serverLog)("a customer's problem reported to the platform", () => {
  scenario("Support AR: a customer finds the venue's number on My Booking, then reports a problem about the booking; the owner sees it in the queue and the venue's open cases, emails a reply through the outbox and closes it", async (s) => {
    const owner = await signInOwner(await s.actor("Owner API"));
    const club = await venueOf(owner, "Kelab Tenis Puteri", [{ sport: "tennis", name: "Court 1", rate: 20 }], { phone: "012-345 6789" });
    const whatsapp = await owner.api("PATCH", `/api/admin/venues/${club.venueId}`, { phoneWhatsapp: true });
    expect(whatsapp.status, JSON.stringify(whatsapp.body)).toBe(200);
    const customer = await signUp(await s.actor("Mei Ling", "phone"));
    const slot = await freeSlot({ sport: "tennis", venueId: club.venueId, fromDay: 2, toDay: 6, hours: [10, 11, 12, 13] });
    const { code } = await bookCourt(customer, slot.courtId, slot.date, slot.hour);
    const operator = await s.actor("Operator");
    const message = `I paid at the counter for ${code} but the app still says unpaid.`;
    const reply = `Thank you, Mei Ling: the venue has recorded the payment for ${code} now.`;

    await s.step(customer, "on her phone, opens the booking on My Booking: Need help with this booking? the venue first, its number to call and its WhatsApp chat, and its cancellation terms", async () => {
      const p = customer.page;
      await openOnMyBooking(p, code, customer.phone);
      const help = p.getByTestId("booking-help");
      await help.getByRole("heading", { name: "Need help with this booking?" }).waitFor();
      await help.getByText(`Most questions are for ${club.name}: a change, a refund, the court or the class. Ask them first.`).waitFor();
      await help.getByRole("link", { name: "012-345 6789" }).waitFor();
      expect(await help.getByRole("link", { name: "Chat on WhatsApp" }).getAttribute("href")).toContain(encodeURIComponent(`Hello, about my booking ${code}: `));
      await help.getByTestId("booking-help-terms").waitFor();
      expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
    });

    const ref = await s.step(customer, "follows Report a problem: the form carries the booking's code and her email; she says what happened and sends it, and is given a case number", async () => {
      const p = customer.page;
      await p.getByTestId("booking-help").getByRole("link", { name: /Report a problem/ }).tap();
      await p.getByRole("heading", { name: /^Report a problem to / }).waitFor();
      expect(await p.getByLabel("Booking code (optional)").inputValue()).toBe(code);
      await expect.poll(() => p.getByLabel("Your email, for our reply").inputValue()).toBe(customer.email);
      await p.getByLabel("What it is about").selectOption({ label: "A payment" });
      await p.getByLabel("What happened").fill(message);
      await p.getByRole("button", { name: "Send" }).tap();
      const sent = p.getByText(/^Thank you\. Your case number is S-\d+\./);
      await sent.waitFor();
      expect(await sent.textContent()).toContain(`We have emailed ${customer.email} to say we got it`);
      return /S-\d+/.exec((await sent.textContent())!)![0];
    });

    await s.step(customer, "is emailed that it was received, with the case number and not what she wrote", async () => {
      const got = await emailed(customer.email, new RegExp(ref));
      expect(got.text).not.toContain(message);
    });

    const caseCard = (p: Page) => p.getByTestId("support-queue").locator("li").filter({ hasText: ref });
    const overviewRow = (p: Page) => p.getByTestId(`overview-${club.venueId}`);
    const cases = async (p: Page) => ((await p.getByTestId(`cases-${club.venueId}`).textContent()) ?? "").trim();

    await s.step(operator, "signs in to the dashboard as the platform owner: Platform overview lists the venue, live, with one open case", async () => {
      const p = operator.page;
      await dashboardSignIn(operator, OWNER.email, OWNER.password);
      await p.getByTestId("platform-overview").locator("summary").click();
      await overviewRow(p).waitFor();
      expect(await overviewRow(p).textContent()).toContain(club.name);
      expect(await cases(p)).toBe("1");
    });

    await s.step(operator, "opens Support cases: the case is open, from a customer signed in, about a payment, replies going to her email, the booking it names at the venue, and her message", async () => {
      const p = operator.page;
      await p.getByTestId("support-queue").locator("summary").click();
      const card = caseCard(p);
      await card.waitFor();
      const text = (await card.textContent())!;
      expect(text).toContain(`${ref} · A payment`);
      expect(text).toContain("Open");
      expect(text).toContain("From a customer, signed in");
      expect(text).toContain(`Replies go to ${customer.email}`);
      expect(text).toContain(`Booking ${code} at ${club.name}, ${slot.date}`);
      expect(text).toContain(message);
      await card.getByRole("link", { name: "Open the booking" }).waitFor();
    });

    await s.step(operator, "emails her a reply: the case waits for her, the reply listed under it by the owner", async () => {
      const p = operator.page;
      const card = caseCard(p);
      await card.getByLabel("Reply or internal note").fill(reply);
      await card.getByRole("button", { name: "Email the reply", exact: true }).click();
      await p.getByTestId("support-queue").getByRole("button", { name: /^Waiting for them/ }).click();
      await caseCard(p).getByText("Waiting for them", { exact: true }).waitFor();
      await caseCard(p).getByText(/^Reply by /).waitFor();
      await caseCard(p).getByText(reply).waitFor();
    });

    await s.step(customer, "receives the reply by email (sent through the outbox), with her case number", async () => {
      // The outbox sends its queue when the owner's messages are opened, as the scheduler does on a live server.
      expect((await owner.api("GET", "/api/admin/messages?platform=1")).status).toBe(200);
      const got = await emailed(customer.email, new RegExp(reply.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      expect(`${got.subject}\n${got.text}`).toContain(ref);
    });

    await s.step(operator, "closes the case: it moves to Closed, and the overview shows the venue with no open case", async () => {
      const p = operator.page;
      await caseCard(p).getByRole("button", { name: "Close", exact: true }).click();
      await p.getByTestId("support-queue").getByRole("button", { name: /^Closed/ }).click();
      await caseCard(p).getByText("Closed", { exact: true }).waitFor();
      await caseCard(p).getByText(/Closed .+/).first().waitFor();
      await p.reload();
      await p.getByTestId("platform-overview").locator("summary").click();
      await overviewRow(p).waitFor();
      expect(await cases(p)).toBe("0");
    });
  });
});

// ------------------------------------------------------------------ Emergency AS and Coach pay AT

/** A coach's register of one lesson on their page, opened by its Roll call. */
async function rollCall(p: Page, date: string, who: string) {
  // Each day's heading is in words, as the page writes it ("Wed, 16 Dec 2026").
  const day = p.locator("section").filter({ has: p.getByRole("heading", { name: longDate(date, "en"), exact: true }) });
  const lesson = day.locator("li").filter({ hasText: who }).first();
  await lesson.getByRole("button", { name: "Roll call" }).click();
  const register = lesson.getByTestId("register");
  await register.waitFor();
  return register;
}

describe.skipIf(!serverLog)("a child's emergency contact on the coach's register", () => {
  scenario("Emergency AS: a guardian gives an emergency contact for her daughter; the coach's register at his link shows it on the lesson's day, not the day before, and not once the lesson is over", async (s) => {
    const server = await clockedServer(s.dir);
    try {
      await emergency(s, server);
    } finally {
      await server.stop();
    }
  });
});

async function emergency(s: Scenario, server: ClockedServer): Promise<void> {
  const base = server.base;
  const actor = async (name: string, device: Device = "desktop") => rebase(await s.actor(name, device), server);
  const owner = await signInOwner(await actor("Owner"));
  const club = await venueOf(owner, "Akademi Tenis Puchong", [{ sport: "tennis", name: "Court 1", rate: 20 }]);
  const mgrApi = await staffApi(await actor("Manager API"), club.manager.email);
  const coach = await addCoach(mgrApi, club.venueId, "Coach Ravi", "tennis");
  const mother = await signUp(await actor("Farah", "phone"));
  const child = "Aisyah Binti Omar";
  const made = await mother.api("POST", "/api/my/people", { displayName: child, birthYear: new Date().getFullYear() - 10, relationship: "parent", authority: true });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const childId = (made.body.person as { id: number }).id;
  // Aisyah's lesson with Coach Ravi the day after tomorrow, 10 to 11 (setup: her mother books it online for her).
  const day = dayAhead(2);
  const lesson = await mother.api("POST", "/api/bookings", {
    venueId: club.venueId,
    sport: "tennis",
    date: day,
    start: 10 * 60,
    end: 11 * 60,
    name: "Farah Tester",
    phone: mother.phone,
    coachId: coach.id,
    participantIds: [childId],
    customerTakesPart: false,
  });
  expect(lesson.status, JSON.stringify(lesson.body)).toBe(201);
  const ravi = await actor("Ravi", "phone");
  const contact = { name: "Siti Aminah", phone: "012-345 6789", relationship: "Aunt" };

  await s.step(mother, "on her account, under the people she manages, reads that medical needs are told to the coach, and gives Aisyah's aunt as her emergency contact", async () => {
    const p = mother.page;
    await customerSignIn(mother, base);
    // Family is drawn when it comes near the screen, as she scrolls down to it.
    await p.locator("#family").scrollIntoViewIfNeeded();
    const panel = p.getByTestId("emergency-contact-panel").filter({ hasText: child });
    await panel.getByText("Tell the coach directly about any medical needs; MySenam does not keep medical details.").waitFor();
    await panel.locator("summary").tap();
    await panel.getByText("No emergency contact given.").waitFor();
    await panel.getByLabel("Their name").fill(contact.name);
    await panel.getByLabel("Phone number").fill(contact.phone);
    await panel.getByLabel("How they are related").fill(contact.relationship);
    await panel.getByText("The venue's staff and the coach see it only on the register of a session they are booked into, on the day, until the session ends.", { exact: false }).waitFor();
    await panel.getByRole("button", { name: "Save" }).tap();
    await panel.getByRole("status").getByText("Saved.").waitFor();
    await panel.getByText(`${contact.name} (${contact.relationship}), ${contact.phone}`).waitFor();
    expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
  });

  // The day before the lesson, at noon.
  server.setNow(instantOfDay(dayAhead(1), 12 * 60));

  await s.step(ravi, "the day before, at his link, opens the lesson's roll call: Aisyah on it, the register opening on the day, and no emergency contact", async () => {
    const p = ravi.page;
    await p.goto(`${base}/coach/${coach.token}`);
    const register = await rollCall(p, day, child);
    await register.getByText("The register opens on the day of the session.", { exact: false }).waitFor();
    await register.getByText(child).waitFor();
    expect(await register.getByTestId("emergency-contact").count()).toBe(0);
    expect(await p.getByText(contact.name).count()).toBe(0);
  });

  // The lesson's day, half an hour before it starts.
  server.setNow(instantOfDay(day, 9 * 60 + 30));

  await s.step(ravi, "on the lesson's day, opens the roll call again: Aisyah's emergency contact on her line, her aunt's name and the number to dial", async () => {
    const p = ravi.page;
    await p.reload();
    const register = await rollCall(p, day, child);
    const line = register.getByTestId("emergency-contact");
    await line.waitFor();
    expect(await line.textContent()).toBe(`Emergency contact: ${contact.name} (${contact.relationship}) ${contact.phone}`);
    expect(await line.getByRole("link", { name: contact.phone }).getAttribute("href")).toBe("tel:0123456789");
    expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
  });

  // The lesson over: half an hour after it ended.
  server.setNow(instantOfDay(day, 11 * 60 + 30));

  await s.step(ravi, "after the lesson, the roll call still lists Aisyah but no longer her emergency contact", async () => {
    const p = ravi.page;
    await p.reload();
    const register = await rollCall(p, day, child);
    await register.getByText(child).waitFor();
    expect(await register.getByTestId("emergency-contact").count()).toBe(0);
  });
}

describe.skipIf(!serverLog)("a coach's own past and what he is owed", () => {
  scenario("Coach pay AT: at the coach's link, his past 60 days with how each register stands, and the month's amount, equal to his row of the manager's coach report", async (s) => {
    const server = await clockedServer(s.dir);
    try {
      await coachPay(s, server);
    } finally {
      await server.stop();
    }
  });
});

const addDaysTo = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function coachPay(s: Scenario, server: ClockedServer): Promise<void> {
  const base = server.base;
  const actor = async (name: string, device: Device = "desktop") => rebase(await s.actor(name, device), server);
  const owner = await signInOwner(await actor("Owner"));
  const club = await venueOf(owner, "Pusat Tenis Kinrara", [{ sport: "tennis", name: "Court 1", rate: 20 }]);
  const mgrApi = await staffApi(await actor("Manager API"), club.manager.email);
  const coach = await addCoach(mgrApi, club.venueId, "Coach Lee", "tennis");
  const student = await signUp(await actor("Kumar"));
  // Three lessons in one month: the first two to have gone ahead when the clock moves on, the third still to come.
  let first = dayAhead(1);
  if (Number(first.slice(8)) > 24) first = `${addDaysTo(first, 10).slice(0, 7)}-01`;
  const dates = [first, addDaysTo(first, 1), addDaysTo(first, 4)];
  const codes: string[] = [];
  for (const date of dates) {
    const r = await student.api("POST", "/api/bookings", { venueId: club.venueId, sport: "tennis", date, start: 10 * 60, end: 11 * 60, name: "Kumar Tester", phone: student.phone, coachId: coach.id });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    codes.push((r.body.booking as { code: string }).code);
  }
  // The first lesson paid at the counter (setup).
  const paid = await mgrApi.api("POST", "/api/admin/payments", { code: codes[0], paid: true, via: "cash" });
  expect(paid.status, JSON.stringify(paid.body)).toBe(200);
  const lee = await actor("Lee", "phone");
  const manager = await actor("Manager");
  const month = first.slice(0, 7);

  // The first lesson's day, during it.
  server.setNow(instantOfDay(dates[0], 10 * 60 + 20));

  await s.step(lee, "during his first lesson, takes the roll call at his link: Kumar present", async () => {
    const p = lee.page;
    await p.goto(`${base}/coach/${coach.token}`);
    const register = await rollCall(p, dates[0], "Kumar Tester");
    await register.getByRole("button", { name: "Kumar Tester: Present" }).tap();
    await expect.poll(() => register.getByRole("button", { name: "Kumar Tester: Present" }).getAttribute("aria-pressed")).toBe("true");
  });

  // The day after the second lesson, at noon: two lessons have gone ahead, one is still to come.
  server.setNow(instantOfDay(addDaysTo(dates[1], 1), 12 * 60));

  const owed = await s.step(lee, "two days later, reads his past 60 days (the first lesson's register 1 of 1 came, the second not taken; no names) and what he is owed this month: two lessons that went ahead, one still to come, each lesson listed", async () => {
    const p = lee.page;
    await p.reload();
    const past = p.locator("section").filter({ has: p.getByRole("heading", { name: "Past 60 days" }) });
    const lines = past.locator("li");
    await expect.poll(() => lines.count()).toBe(2);
    // Newest first.
    expect(await lines.nth(0).textContent()).toMatch(new RegExp(`^${longDate(dates[1], "en")} .* · Lesson · Court 1Register not taken$`));
    expect(await lines.nth(1).textContent()).toMatch(new RegExp(`^${longDate(dates[0], "en")} .* · Lesson · Court 1Register: 1 of 1 came$`));
    expect(await past.textContent()).not.toContain("Kumar");
    const section = p.locator("section").filter({ has: p.getByRole("heading", { name: "What you are owed" }) });
    expect(await section.getByLabel("Month").inputValue()).toBe(month);
    const totals = (await section.locator("ul").first().locator("li").allTextContents()).map((t) => t.trim());
    expect(totals[0]).toBe("Lessons that went ahead: 2 (2 h)");
    const each = section.locator("ul").nth(1).locator("li");
    expect(await each.count()).toBe(3);
    // A coach's page names no booking code (FAM-04): the code is the customer's key to the booking.
    for (const code of codes) expect(await section.textContent()).not.toContain(code);
    expect(await each.nth(0).textContent()).toMatch(/· paid · Went ahead$/);
    expect(await each.nth(1).textContent()).toMatch(/· not paid yet · Went ahead$/);
    expect(await each.nth(2).textContent()).toMatch(/· not paid yet · Still to come$/);
    expect(await section.textContent()).not.toContain("Kumar");
    expect(await section.textContent()).not.toContain(student.phone);
    expect(await fitsScreen(p)).toBeLessThanOrEqual(1);
    const fee = /^(RM\d+)/.exec((await each.nth(0).locator("span").last().textContent())!.trim())![1];
    const total = /: (RM\d+)$/.exec(totals[1])![1];
    const split = /^(RM\d+) on lessons paid for, (RM\d+) on lessons not paid for yet$/.exec(totals[2])!;
    // One lesson, in the singular (B88: it said "1 lessons").
    expect(totals[3]).toMatch(/^Still to come: 1 lesson, RM\d+ in fees, not owed until it happens$/);
    expect(Number(total.slice(2))).toBe(2 * Number(fee.slice(2)));
    return { fee, total, paid: split[1], unpaid: split[2] };
  });

  await s.step(manager, "on Reports for the same month, reads Coaches: lessons and fees: Coach Lee's row says what his link says, 2 lessons, 2 hours, the fees paid and not yet paid, one still to come", async () => {
    const p = manager.page;
    await dashboardSignIn(manager, club.manager.email, STAFF_PASSWORD, base);
    await openDashboardTab(p, "Reports");
    const lastDay = addDaysTo(`${addDaysTo(`${month}-28`, 5).slice(0, 7)}-01`, -1);
    await p.getByLabel("From").fill(`${month}-01`);
    await p.getByLabel("Until").fill(lastDay);
    await openReportSection(p, "report-administration");
    const report = p.locator("section").filter({ has: p.getByRole("heading", { name: "Coaches: lessons and fees" }) });
    const row = report.locator("tbody tr").filter({ hasText: "Coach Lee" });
    await row.waitFor();
    const cells = (await row.locator("td").allTextContents()).map((t) => t.trim());
    expect(cells.slice(1, 5)).toEqual(["2", "2", owed.paid, owed.unpaid]);
    expect(cells[5]).toMatch(/^1\b/);
    expect(cells.slice(6)).toEqual(["0", "0"]);
  });
}
