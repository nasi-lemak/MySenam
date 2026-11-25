import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_MARKETPLACE = "on";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdminSession, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import type { Admin } from "../src/lib/admin-auth";
import { approveApplication, REVIEW_CHECKS, requestGoLive, submitApplication } from "../src/lib/applications";
import { registerUser } from "../src/lib/auth";
import { issueDueInvoices, listInvoices } from "../src/lib/billing";
import { getDb } from "../src/lib/db";
import { errorText, translator } from "../src/lib/i18n";
import { LISTED_PUBLICLY, mayShowVenue, venueIsOpen } from "../src/lib/listing";
import { listActivity } from "../src/lib/activity";
import { ACTION_LABELS } from "../src/lib/activity-labels";
import { policyCheck } from "../src/lib/limits";
import { membershipRefundQuote } from "../src/lib/membership-refunds";
import { startPassPayment, startTopUpPayment } from "../src/lib/payments";
import { eraseCustomer } from "../src/lib/privacy";
import { createBooking, createCourt, findBookingByCode, getPassById, issuePass, membershipById, payBookingFromWallet, sellMembership, topUpWallet } from "../src/lib/store";
import { counterSaleRefusal } from "../src/lib/suspensions";
import { entrantVenueRefusal, selfEntrant } from "../src/lib/competition-entrants";
import { addDays, todayISO } from "../src/lib/time";
import {
  callOffCloseDown,
  closeDownLines,
  closeDownView,
  markClosed,
  markLineSettled,
  recordCreditRefunded,
  settleBookings,
  settleMemberships,
  settlePasses,
  startCloseDown,
  tellClosingCustomers,
} from "../src/lib/venue-closedown";

/**
 * A venue's close-down (ADR 0093, DEC-03 option (a)): started by the platform owner with a closing date; nothing new sold from then;
 * customers told once; what the venue owes listed by type and settled with the existing cancel, void and refund paths; billing stopped
 * at the date; marked closed after it, when a plain "closed" page is all customers see and their erasure is no longer held by credit there.
 */

let n = 0;
let owner: Admin;
let hour = 9;

interface Live {
  venueId: number;
  courtId: number;
  manager: Admin;
  name: string;
}

async function liveVenue(): Promise<Live> {
  n++;
  const name = `Closing Hall ${n}`;
  const applied = await submitApplication({
    businessName: name,
    area: "Ipoh",
    address: `${n} Jalan Tutup`,
    venuePhone: `05000${String(n).padStart(4, "0")}`,
    contactName: "Kay",
    email: `kay${n}@closing.my`,
    password: "a long enough password",
    lat: 4.59 + n * 0.01,
    lng: 101.09,
  });
  if (!applied.ok) throw new Error(applied.error);
  const venueId = applied.application.venueId!;
  const court = await createCourt({ venueId, name: "Court 1", sport: "badminton", offPeakRate: 12, peakRate: 18 });
  if (!court.ok) throw new Error("court");
  const manager = (await authenticateAdmin(`kay${n}@closing.my`, "a long enough password"))!;
  const asked = await requestGoLive(manager, venueId);
  if (!asked.ok) throw new Error(asked.error);
  const approved = await approveApplication(applied.application.id, owner.id, REVIEW_CHECKS.map((c) => c.id));
  if (!approved.ok) throw new Error(approved.error);
  return { venueId, courtId: court.court.id, manager, name };
}

let customers = 0;
async function customer(locale?: string) {
  customers++;
  const made = await registerUser({ name: `Cust ${customers}`, email: `close${customers}@example.my`, phone: `01240${String(customers).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (locale) await getDb().prepare("UPDATE users SET locale = ? WHERE id = ?").run(locale, made.user.id);
  return made.user;
}

const notices = async (email: string) =>
  (await getDb()
    .prepare("SELECT body, subject, locale, params FROM messages WHERE kind = 'venue_closing_notice' AND lower(recipient) = lower(?) ORDER BY id")
    .all(email)) as { body: string; subject: string | null; locale: string; params: string | null }[];

const cookie = async (adminId: number) => `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(adminId)).token}`;

/**
 * As if the closing date had gone by (memberships, passes and credit are settled, and the venue may be marked closed, from the day
 * after): the date moved to yesterday, and the bookings up to it with it, as they would have been played by then.
 */
async function dateGoesBy(venueId: number) {
  const db = getDb();
  const { closed_at: date } = (await db.prepare("SELECT closed_at FROM venues WHERE id = ?").get(venueId)) as { closed_at: string };
  const yesterday = addDays(todayISO(), -1);
  await db
    .prepare("UPDATE bookings SET date = ? WHERE date <= ? AND court_id IN (SELECT id FROM courts WHERE venue_id = ?)")
    .run(yesterday, date, venueId);
  await db.prepare("UPDATE venues SET closed_at = ? WHERE id = ?").run(yesterday, venueId);
}

/** A venue with something of each kind held at it, and its close-down started three days from now. */
async function closingVenue() {
  const live = await liveVenue();
  // A court of its own: the day's hours start again.
  hour = 9;
  const today = todayISO();
  const date = addDays(today, 3);
  const standing = await customer();
  const after = await customer("ms");
  const passHolder = await customer();
  const member = await customer("zh");
  const creditHolder = await customer();
  const before = await createBooking({ courtId: live.courtId, date: addDays(today, 1), hours: [hour++], name: "Stand", phone: standing.phone, email: standing.email, userId: standing.id });
  const later = await createBooking({ courtId: live.courtId, date: addDays(today, 10), hours: [hour++], name: "Later", phone: after.phone, email: after.email, userId: after.id });
  if (!before.ok || !later.ok) throw new Error("booking");
  const pass = await issuePass({ venueId: live.venueId, name: "10 visits", entries: 10, price: 100, holderName: "Pat", holderPhone: passHolder.phone, expiresOn: addDays(today, 90), adminId: live.manager.id, userId: passHolder.id });
  const membership = await sellMembership({ venueId: live.venueId, holderName: "Mem", holderPhone: member.phone, startsOn: today, expiresOn: addDays(today, 120), price: 120, adminId: live.manager.id, userId: member.id });
  if (!pass.ok || !membership.ok) throw new Error("sale");
  expect((await topUpWallet({ userId: creditHolder.id, amount: 50, adminId: live.manager.id, venueId: live.venueId })).ok).toBe(true);
  const started = await startCloseDown(live.venueId, { closedAt: date, reason: "The lease ends" }, owner);
  expect(started.ok, JSON.stringify(started)).toBe(true);
  return { ...live, date, standing, after, passHolder, member, creditHolder, before: before.booking, later: later.booking, pass: pass.pass, membership: membership.membership, started };
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  owner = (await listAdmins()).find((a) => a.venueId === null && a.businessId === null)!;
});

afterEach(() => {
  delete process.env.MYSENAM_VENUE_FEE;
});

describe("starting a close-down", () => {
  it("is the platform owner's, with a closing date not in the past and a reason; a manager asks for it", async () => {
    const live = await liveVenue();
    const request = await import("../src/app/api/admin/close-down/request/route");
    const asked = await request.POST(
      new NextRequest("http://localhost/api/admin/close-down/request", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: await cookie(live.manager.id) },
        body: JSON.stringify({ venueId: live.venueId, note: "We are retiring" }),
      })
    );
    expect(asked.status).toBe(201);
    const route = await import("../src/app/api/admin/close-down/route");
    const asManager = await route.POST(
      new NextRequest("http://localhost/api/admin/close-down", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: await cookie(live.manager.id) },
        body: JSON.stringify({ venueId: live.venueId, action: "start", closedAt: addDays(todayISO(), 5), reason: "mine" }),
      })
    );
    expect(asManager.status).toBe(403);
    const view = await closeDownView(live.venueId, { withHolders: true });
    expect(view?.state.request).toMatchObject({ by: live.manager.name, note: "We are retiring" });
    expect(view?.state.closedAt).toBeNull();

    expect(await startCloseDown(live.venueId, { closedAt: addDays(todayISO(), -1), reason: "late" }, owner)).toMatchObject({ ok: false });
    expect(await startCloseDown(live.venueId, { closedAt: addDays(todayISO(), 5), reason: "" }, owner)).toMatchObject({ ok: false });
    const asOwner = await route.POST(
      new NextRequest("http://localhost/api/admin/close-down", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: await cookie(owner.id) },
        body: JSON.stringify({ venueId: live.venueId, action: "start", closedAt: addDays(todayISO(), 5), reason: "At the venue's request" }),
      })
    );
    expect(asOwner.status).toBe(201);
    expect(await startCloseDown(live.venueId, { closedAt: addDays(todayISO(), 6), reason: "again" }, owner)).toMatchObject({ ok: false, code: "VC_ALREADY" });
    const log = await listActivity([live.venueId]);
    expect(log.map((a) => a.action)).toEqual(expect.arrayContaining(["venue.close_requested", "venue.closing_started"]));
    for (const a of ["venue.close_requested", "venue.closing_started", "venue.closedown_settled", "venue.closedown_marked", "venue.credit_refunded", "venue.closed"])
      expect(ACTION_LABELS[a], a).toBeTruthy();
  });

  it("refuses every new sale with a coded refusal in four languages; bookings up to the date stand and the page says it is closing", async () => {
    const c = await closingVenue();
    for (const path of ["customer", "staff"] as const) {
      const answer = await policyCheck(path, { venueId: c.venueId, phone: "0123999000", dates: [addDays(todayISO(), 1)] });
      expect(answer.refusal, path).toMatchObject({ code: "VC_CLOSING", vars: { date: c.date } });
    }
    expect(await counterSaleRefusal(c.venueId)).toMatchObject({ code: "VC_CLOSING" });
    const buyer = await customer();
    expect(await startPassPayment({ id: buyer.id, name: buyer.name, email: buyer.email }, c.venueId, { productId: 1 } as never)).toMatchObject({ ok: false, status: 409, code: "VC_CLOSING" });
    const topUp = await startTopUpPayment({ id: buyer.id, name: buyer.name, phone: buyer.phone, email: buyer.email }, c.venueId, 30);
    expect(topUp).toMatchObject({ ok: false });
    expect(await entrantVenueRefusal(c.venueId, selfEntrant(buyer), todayISO())).toMatchObject({ code: "VC_CLOSING" });
    for (const locale of ["en", "ms", "zh", "ta"] as const) {
      const said = errorText(translator(locale), "VC_CLOSING", { venue: c.name, date: c.date });
      expect(said, locale).toContain(c.date);
      expect(said, locale).toContain(c.name);
    }
    expect(errorText(translator("ms"), "VC_CLOSING", { venue: "x", date: "y" })).not.toBe(errorText(translator("en"), "VC_CLOSING", { venue: "x", date: "y" }));

    // Still open for what was booked, out of every public list.
    expect((await findBookingByCode(c.before.code))?.status).toBe("confirmed");
    expect(await venueIsOpen(c.venueId)).toBe(true);
    const listed = await getDb().prepare(`SELECT v.id FROM venues v WHERE ${LISTED_PUBLICLY} AND v.id = ?`).get(c.venueId);
    expect(listed).toBeUndefined();
  });

  it("tells each customer once what happens to what they hold, in their language, as a service message", async () => {
    const c = await closingVenue();
    const standing = await notices(c.standing.email);
    expect(standing).toHaveLength(1);
    expect(standing[0].body).toContain(`closing for good on ${c.date}`);
    expect(standing[0].body).toContain("stand: come and play");
    expect(standing[0].body).toContain("not marketing");
    const after = await notices(c.after.email);
    expect(after).toHaveLength(1);
    expect(after[0].locale).toBe("ms");
    expect(after[0].body).toContain("dibayar balik sepenuhnya");
    expect((await notices(c.passHolder.email))[0].body).toContain("price you paid for each");
    expect((await notices(c.member.email))[0].locale).toBe("zh");
    expect((await notices(c.creditHolder.email))[0].body).toContain("refunded to you in money");
    // Once: telling again writes nothing more.
    await tellClosingCustomers(c.venueId);
    expect(await notices(c.standing.email)).toHaveLength(1);
    expect(c.started.ok && c.started.told).toBe(5);
  });
});

describe("the close-down screen", () => {
  it("lists every liability by type with counts and amounts, read from where each is kept; the owner sees who holds credit, a manager reads it", async () => {
    const c = await closingVenue();
    await getDb()
      .prepare("INSERT INTO venue_invoices (venue_id, period, amount, issued_on, due_on) VALUES (?, '2026-01', 99, ?, ?)")
      .run(c.venueId, todayISO(), addDays(todayISO(), 14));
    const lines = Object.fromEntries((await closeDownLines(c.venueId)).map((l) => [l.line, l]));
    expect(lines.bookings).toMatchObject({ count: 1, done: false });
    expect(lines.credit).toMatchObject({ count: 1, amount: 50, credit: "owed", done: false });
    expect(lines.passes).toMatchObject({ count: 1, amount: 100, done: false });
    const quote = await membershipRefundQuote(c.membership.id, c.date);
    expect(lines.memberships).toMatchObject({ count: 1, amount: quote!.amounts.unused, done: false });
    expect(quote!.amounts.unused).toBeGreaterThan(0);
    expect(lines.entries).toMatchObject({ count: 0, done: true });
    expect(lines.refunds).toMatchObject({ count: 0, done: true });
    expect(lines.invoices).toMatchObject({ count: 1, amount: 99, done: false });

    const route = await import("../src/app/api/admin/close-down/route");
    const read = async (adminId: number) =>
      route.GET(new NextRequest(`http://localhost/api/admin/close-down?venueId=${c.venueId}`, { headers: { cookie: await cookie(adminId) } }));
    const asOwner = await (await read(owner.id)).json();
    expect(asOwner.holders).toEqual([expect.objectContaining({ userId: c.creditHolder.id, balance: 50 })]);
    const asManager = await read(c.manager.id);
    expect(asManager.status).toBe(200);
    expect((await asManager.json()).holders).toEqual([]);
    const other = await liveVenue();
    expect((await read(other.manager.id)).status).toBe(403);
  });
});

describe("settling and closing", () => {
  it("settles with the existing paths, closes only when every line is settled after the date, and then shows the venue as closed", async () => {
    const c = await closingVenue();
    // The booking after the date was paid from credit (bought before the close-down began): it goes back the way it was paid.
    await getDb()
      .prepare("INSERT INTO wallet_entries (user_id, amount, reason, venue_id) VALUES (?, 50, 'top-up before closing', ?)")
      .run(c.after.id, c.venueId);
    expect((await payBookingFromWallet(c.later.id)).ok).toBe(true);
    const held = async () => Number(((await getDb().prepare("SELECT SUM(amount)::float AS b FROM wallet_entries WHERE user_id = ?").get(c.after.id)) as { b: number }).b);
    expect(await held()).toBeLessThan(50);
    // Bookings after the date: cancelled by the venue and refunded in full; those up to it stand.
    const bookings = await settleBookings(c.venueId, owner);
    expect(await held()).toBe(50);
    expect(bookings).toMatchObject({ ok: true, settled: 1 });
    expect((await findBookingByCode(c.later.code))?.status).toBe("cancelled");
    expect((await findBookingByCode(c.before.code))?.status).toBe("confirmed");

    // Passes, memberships and credit wait for the day after the closing date: until then they can be used.
    expect(await settlePasses(c.venueId, owner)).toMatchObject({ ok: false, code: "VC_NOT_YET" });
    expect(await settleMemberships(c.venueId, owner)).toMatchObject({ ok: false, code: "VC_NOT_YET" });
    expect(await recordCreditRefunded(c.venueId, c.creditHolder.id, "transfer 123", owner)).toMatchObject({ ok: false, code: "VC_NOT_YET" });
    expect(await markClosed(c.venueId, owner)).toMatchObject({ ok: false });

    await dateGoesBy(c.venueId);
    const passes = await settlePasses(c.venueId, owner);
    expect(passes).toMatchObject({ ok: true, settled: 1 });
    expect((await getPassById(c.pass.id))?.status).toBe("void");
    const memberships = await settleMemberships(c.venueId, owner);
    expect(memberships).toMatchObject({ ok: true, settled: 1 });
    expect((await membershipById(c.membership.id))?.status).toBe("void");
    expect(await recordCreditRefunded(c.venueId, c.creditHolder.id, "", owner)).toMatchObject({ ok: false });
    expect(await recordCreditRefunded(c.venueId, c.creditHolder.id, "Bank transfer ref 4471", owner)).toMatchObject({ ok: true, amount: 50 });
    expect(await recordCreditRefunded(c.venueId, c.after.id, "Cash at the counter, receipt book 12", owner)).toMatchObject({ ok: true, amount: 50 });
    const balance = (await getDb().prepare("SELECT COALESCE(SUM(amount), 0)::float AS b FROM wallet_entries WHERE user_id = ?").get(c.creditHolder.id)) as { b: number };
    expect(Number(balance.b)).toBe(0);

    // What the pass and the membership gave back, sold at the counter, is owed back there: the refunds line waits for it.
    const lines = Object.fromEntries((await closeDownLines(c.venueId)).map((l) => [l.line, l]));
    expect(lines.bookings.done && lines.passes.done && lines.memberships.done && lines.credit.done).toBe(true);
    expect(lines.refunds.count).toBeGreaterThan(0);
    expect(lines.refunds.done).toBe(false);
    const refused = await markClosed(c.venueId, owner);
    expect(refused).toMatchObject({ ok: false, code: "VC_NOT_SETTLED" });
    expect(await markLineSettled(c.venueId, "refunds", "no", owner)).toMatchObject({ ok: false });
    expect(await markLineSettled(c.venueId, "refunds", "Handed back at the counter on the last day, see the cash-up", owner)).toMatchObject({ ok: true });

    const closed = await markClosed(c.venueId, owner);
    expect(closed.ok, JSON.stringify(closed)).toBe(true);
    expect(await venueIsOpen(c.venueId)).toBe(false);
    expect((await mayShowVenue(c.venueId, null)).show).toBe(false);
    const log = (await listActivity([c.venueId])).map((a) => a.action);
    expect(log).toEqual(expect.arrayContaining(["venue.closedown_settled", "venue.credit_refunded", "venue.closedown_marked", "venue.closed", "booking.cancelled", "pass.voided", "membership.voided"]));
  });

  it("releases the erasure block of credit, passes and memberships at a venue marked closed, and not before", async () => {
    const c = await closingVenue();
    await settleBookings(c.venueId, owner);
    await dateGoesBy(c.venueId);
    for (const line of ["credit", "passes", "memberships", "refunds"] as const)
      expect((await markLineSettled(c.venueId, line, "Settled with the customers directly, list kept by the owner", owner)).ok).toBe(true);
    expect(await eraseCustomer(c.creditHolder.id)).toMatchObject({ ok: false });
    expect(await eraseCustomer(c.passHolder.id)).toMatchObject({ ok: false });
    expect((await markClosed(c.venueId, owner)).ok).toBe(true);
    expect(await eraseCustomer(c.creditHolder.id)).toMatchObject({ ok: true });
    expect(await eraseCustomer(c.passHolder.id)).toMatchObject({ ok: true });
    expect(await eraseCustomer(c.member.id)).toMatchObject({ ok: true });
  });
});

describe("calling a close-down off", () => {
  it("clears the closing state, so it sells again and is listed, and tells those told it was closing that it stays open, once", async () => {
    const c = await closingVenue();
    expect(await callOffCloseDown(c.venueId, "")).toMatchObject({ ok: false });
    const route = await import("../src/app/api/admin/close-down/route");
    const asManager = await route.POST(
      new NextRequest("http://localhost/api/admin/close-down", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: await cookie(c.manager.id) },
        body: JSON.stringify({ venueId: c.venueId, action: "callOff", reason: "mine" }),
      })
    );
    expect(asManager.status).toBe(403);
    const res = await route.POST(
      new NextRequest("http://localhost/api/admin/close-down", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: await cookie(owner.id) },
        body: JSON.stringify({ venueId: c.venueId, action: "callOff", reason: "Started by mistake" }),
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, told: 5, renewalsNotRestarted: [] });
    expect(await counterSaleRefusal(c.venueId)).toBeNull();
    expect((await policyCheck("customer", { venueId: c.venueId, phone: "0123999001", dates: [addDays(todayISO(), 1)] })).refusal?.code).not.toBe("VC_CLOSING");
    expect(await getDb().prepare(`SELECT v.id FROM venues v WHERE ${LISTED_PUBLICLY} AND v.id = ?`).get(c.venueId)).toBeTruthy();
    const staying = async (email: string) =>
      (await getDb().prepare("SELECT body, locale FROM messages WHERE kind = 'venue_staying_open_notice' AND lower(recipient) = lower(?)").all(email)) as { body: string; locale: string }[];
    expect(await staying(c.standing.email)).toHaveLength(1);
    expect((await staying(c.standing.email))[0].body).toContain("is staying open");
    expect((await staying(c.after.email))[0]).toMatchObject({ locale: "ms" });
    expect((await staying(c.after.email))[0].body).toContain("terus dibuka");
    expect((await listActivity([c.venueId])).map((a) => a.action)).toContain("venue.closing_called_off");
    // Started again later: a new close-down, told again.
    expect((await startCloseDown(c.venueId, { closedAt: c.date, reason: "Now for real" }, owner)).ok).toBe(true);
    expect(await notices(c.standing.email)).toHaveLength(2);
  });

  it("is refused once anything is settled or marked, or after the closing date, with a coded reason in four languages", async () => {
    const settled = await closingVenue();
    expect((await settleBookings(settled.venueId, owner)).ok).toBe(true);
    expect(await callOffCloseDown(settled.venueId, "Too late")).toMatchObject({ ok: false, code: "VC_CALL_OFF_SETTLED" });
    const marked = await closingVenue();
    expect((await markLineSettled(marked.venueId, "invoices", "Nothing owed to the platform", owner)).ok).toBe(true);
    expect(await callOffCloseDown(marked.venueId, "Too late")).toMatchObject({ ok: false, code: "VC_CALL_OFF_SETTLED" });
    const passed = await closingVenue();
    await dateGoesBy(passed.venueId);
    expect(await callOffCloseDown(passed.venueId, "Too late")).toMatchObject({ ok: false, code: "VC_CALL_OFF_PASSED" });
    for (const code of ["VC_CALL_OFF_SETTLED", "VC_CALL_OFF_PASSED"] as const) {
      const said = (["en", "ms", "zh", "ta"] as const).map((l) => errorText(translator(l), code, { date: "2026-12-10" }));
      expect(new Set(said).size, code).toBe(4);
    }
  });

  it("lets a manager take back a request before a close-down starts, logged", async () => {
    const live = await liveVenue();
    const request = await import("../src/app/api/admin/close-down/request/route");
    const ask = async () =>
      request.POST(
        new NextRequest("http://localhost/api/admin/close-down/request", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: await cookie(live.manager.id) },
          body: JSON.stringify({ venueId: live.venueId, note: "Thinking of it" }),
        })
      );
    const withdraw = async () =>
      request.DELETE(new NextRequest(`http://localhost/api/admin/close-down/request?venueId=${live.venueId}`, { method: "DELETE", headers: { cookie: await cookie(live.manager.id) } }));
    expect((await ask()).status).toBe(201);
    expect((await withdraw()).status).toBe(200);
    expect((await closeDownView(live.venueId, { withHolders: false }))?.state.request).toBeNull();
    expect((await withdraw()).status).toBe(409);
    expect((await listActivity([live.venueId])).map((a) => a.action)).toContain("venue.close_request_withdrawn");
    expect((await ask()).status).toBe(201);
    expect((await startCloseDown(live.venueId, { closedAt: addDays(todayISO(), 4), reason: "As asked" }, owner)).ok).toBe(true);
    expect((await withdraw()).status).toBe(409);
  });
});

describe("billing stops at the closing date", () => {
  it("invoices the month the venue closes in, and no month after it", async () => {
    process.env.MYSENAM_VENUE_FEE = "99";
    const live = await liveVenue();
    await getDb().prepare("UPDATE venues SET billing_starts_on = '2020-01-01' WHERE id = ?").run(live.venueId);
    // Closing on the 10th of next month: next month is invoiced, the month after is not.
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const closedAt = `${next.toISOString().slice(0, 7)}-10`;
    expect((await startCloseDown(live.venueId, { closedAt, reason: "Moving away" }, owner)).ok).toBe(true);
    await issueDueInvoices(new Date(next.getTime() + 12 * 3600 * 1000));
    const after = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 1, 12));
    await issueDueInvoices(after);
    const periods = (await listInvoices(live.venueId)).map((i) => i.period);
    expect(periods).toContain(next.toISOString().slice(0, 7));
    expect(periods).not.toContain(after.toISOString().slice(0, 7));
  });
});
