import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import fs from "node:fs";
import path from "node:path";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";
process.env.MYSENAM_PAYMENT_PROVIDERS = "billplz,stripe";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { salesJournal, totals } from "../src/lib/accounting";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { cashUp } from "../src/lib/cash-up";
import { getDb } from "../src/lib/db";
import { creditReceipt, documentFor } from "../src/lib/documents";
import { settleEntryFee } from "../src/lib/entry-fee-refunds";
import { addMonths, createPlan } from "../src/lib/membership-plans";
import { membershipRefundQuote, unusedMonths, unusedShare } from "../src/lib/membership-refunds";
import { suspendMembership } from "../src/lib/membership-suspensions";
import { paymentByBill, refundOnline, refundsOwed, savePaymentSettings, startMembershipPayment } from "../src/lib/payments";
import { money } from "../src/lib/region";
import { venueReport } from "../src/lib/reports";
import { createVenue, extendMembership, listMembershipsFor, membershipById, sellMembership, voidMembership } from "../src/lib/store";
import { setVenueTax } from "../src/lib/tax";
import { addDays, todayISO } from "../src/lib/time";
import * as voidRoute from "../src/app/api/admin/memberships/[id]/void/route";
import { POST as callback } from "../src/app/api/payments/[provider]/callback/route";

/**
 * What goes back when a manager cancels a membership (the team's decision of 23 November 2026;
 * docs/features/pricing.md#cancelling-a-membership; lib/membership-refunds.ts): nothing (the default), the unused whole months
 * (months begun kept, rounded down to the sen, a suspension or days given back adding none, never past what was paid less what
 * was refunded), or all of it; a credit note for that much; money taken at the counter owed back there and in the cash-up; money
 * paid online owed back on its payment and refunded through the gateway (a Stripe stand-in) for that part; the holder told.
 */

const STRIPE_SECRET = "whsec_prorata1234567890";
const today = todayISO();
let venueId: number;
let stripeVenue: number;
let manager: { id: number; name: string; cookie: string };
let desk: { cookie: string };
let stripeManager: string;
let n = 0;
const phone = () => `0166${String(++n).padStart(6, "0")}`;
let sent: { url: string; method: string; form: URLSearchParams | null }[] = [];

/** Stripe's API as far as these tests need it: a page opened, a session read, a refund made. */
function fakeStripe() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method?: string; body?: string } = {}) => {
      const form = init.body ? new URLSearchParams(init.body) : null;
      sent.push({ url, method: init.method ?? "GET", form });
      if (url.includes("/refunds?payment_intent=")) return Response.json({ object: "list", data: [] });
      if (url.endsWith("/refunds")) return Response.json({ id: `re_pr${++n}`, status: "succeeded", payment_intent: form?.get("payment_intent") ?? "", metadata: {} });
      if (init.method === "POST") {
        const id = `cs_test_pr${++n}`;
        return Response.json({ id, url: `https://checkout.stripe.com/c/pay/${id}` });
      }
      const id = decodeURIComponent(url.split("/").pop()!);
      return Response.json({ id, payment_status: "paid", status: "complete", payment_intent: `pi_for_${id}` });
    })
  );
}
async function stripePaid(id: string) {
  const body = JSON.stringify({
    id: `evt_${id}_${++n}`,
    type: "checkout.session.completed",
    created: Math.floor(Date.now() / 1000),
    data: { object: { id, object: "checkout.session", payment_status: "paid", status: "complete" } },
  });
  const at = Math.floor(Date.now() / 1000);
  const sig = `t=${at},v1=${crypto.createHmac("sha256", STRIPE_SECRET).update(`${at}.${body}`).digest("hex")}`;
  const res = await callback(
    new NextRequest("http://localhost/api/payments/stripe/callback", { method: "POST", headers: { "content-type": "application/json", "stripe-signature": sig }, body }),
    { params: Promise.resolve({ provider: "stripe" }) }
  );
  expect(res.status).toBe(200);
}

async function staff(venue: number, role: "manager" | "desk") {
  const made = await createAdmin({ name: `${role} ${++n}`, email: `pr-${role}${n}@prorata.test`, password: "a long enough password", venueId: venue, role });
  if (!made.ok) throw new Error(made.error);
  return { id: made.admin.id, name: made.admin.name, cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}` };
}
async function adult(name: string) {
  const k = ++n;
  const made = await registerUser({ name: `${name} ${k}`, email: `prorata${k}@example.my`, phone: `01${String(80000000 + k).padStart(8, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

/** Six months for RM300, sold at the counter, begun 40 days ago: its first two months are begun, four are not. */
const START = addDays(today, -40);
const SOLD_UNTIL = addDays(addMonths(START, 6), -1);
async function sixMonths(opts: { userId?: number; planId?: number } = {}) {
  const m = await sellMembership({
    venueId,
    holderName: "Siti",
    holderPhone: phone(),
    startsOn: START,
    expiresOn: SOLD_UNTIL,
    price: 300,
    ...(opts.userId ? { userId: opts.userId } : {}),
    ...(opts.planId ? { planId: opts.planId, tierId: opts.planId } : {}),
  });
  if (!m.ok) throw new Error(JSON.stringify(m));
  return m.membership;
}
const req = (url: string, method: string, cookie: string, body?: unknown) =>
  new NextRequest(url, { method, headers: { "content-type": "application/json", cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const cancelVia = (cookie: string, id: number, body: unknown) =>
  voidRoute.POST(req(`http://localhost/api/admin/memberships/${id}/void`, "POST", cookie, body), { params: Promise.resolve({ id: String(id) }) });
const quoteVia = (cookie: string, id: number) =>
  voidRoute.GET(req(`http://localhost/api/admin/memberships/${id}/void`, "GET", cookie), { params: Promise.resolve({ id: String(id) }) });
const owedRows = async (membershipId: number) =>
  (await getDb().prepare("SELECT id, amount::float AS amount, cause, settled_at FROM counter_fee_refunds_owed WHERE membership_id = ? ORDER BY id").all(membershipId)) as {
    id: number; amount: number; cause: string; settled_at: string | null;
  }[];
const mailsTo = async (email: string) =>
  (await getDb().prepare("SELECT subject, body, locale FROM messages WHERE recipient = ? ORDER BY id").all(email)) as { subject: string; body: string; locale: string }[];

beforeAll(async () => {
  const v = await createVenue({ name: "Prorata Gym", area: "PJ", address: "1", phone: "0312345678" });
  const s = await createVenue({ name: "Prorata Swim", area: "KL", address: "2", phone: "0312345679" });
  if (!v.ok || !s.ok) throw new Error("venue");
  venueId = v.venue.id;
  stripeVenue = s.venue.id;
  expect((await setVenueTax(venueId, { registered: true, rate: 8, regNo: "SST-1" })).ok).toBe(true);
  const saved = await savePaymentSettings(stripeVenue, { provider: "stripe", credentials: { secretKey: "rk_test_prorata1234567", webhookSecret: STRIPE_SECRET }, sandbox: true, enabled: true });
  if (!saved.ok) throw new Error(saved.error);
  manager = await staff(venueId, "manager");
  desk = await staff(venueId, "desk");
  stripeManager = (await staff(stripeVenue, "manager")).cookie;
});

afterEach(() => {
  vi.unstubAllGlobals();
  sent = [];
});

describe("the unused whole months", () => {
  it("counts the months sold and those not begun on the day; a month begun is kept", () => {
    expect(unusedMonths("2026-01-15", "2026-07-14", "2026-01-14")).toEqual({ months: 6, unused: 6 });
    expect(unusedMonths("2026-01-15", "2026-07-14", "2026-01-15")).toEqual({ months: 6, unused: 5 });
    expect(unusedMonths("2026-01-15", "2026-07-14", "2026-03-14")).toEqual({ months: 6, unused: 4 });
    // The third month begins on 15 March: begun that day, kept.
    expect(unusedMonths("2026-01-15", "2026-07-14", "2026-03-15")).toEqual({ months: 6, unused: 3 });
    expect(unusedMonths("2026-01-15", "2026-07-14", "2026-07-14")).toEqual({ months: 6, unused: 0 });
    // A month starting on the 31st begins on the month's last day where it is shorter, as the sale works the term out.
    expect(unusedMonths("2026-01-31", "2026-04-29", "2026-02-28")).toEqual({ months: 3, unused: 1 });
    // A term of less than a whole month has no whole month to give back; days past the last whole month belong to it.
    expect(unusedMonths("2026-01-15", "2026-02-10", "2026-01-10")).toEqual({ months: 0, unused: 0 });
    expect(unusedMonths("2026-01-15", "2026-03-30", "2026-01-10")).toEqual({ months: 2, unused: 2 });
  });

  it("is the price times the unused share, rounded down to the sen", () => {
    expect(unusedShare(300, 6, 4)).toBe(200);
    expect(unusedShare(100, 3, 2)).toBe(66.66);
    expect(unusedShare(100, 3, 1)).toBe(33.33);
    expect(unusedShare(99.99, 12, 7)).toBe(58.32);
    expect(unusedShare(300, 6, 0)).toBe(0);
    expect(unusedShare(300, 0, 0)).toBe(0);
  });
});

describe("cancelling a membership sold at the counter", () => {
  it("nothing: the default, no credit note, nothing owed", async () => {
    const m = await sixMonths();
    expect(await voidMembership(m.id)).toMatchObject({ ok: true, membership: { status: "void" } });
    expect(await documentFor(`credit:${(await documentFor(`membership:${m.id}`))!.id}`)).toBeNull();
    expect(await documentFor(`credit:${(await documentFor(`membership:${m.id}`))!.id}:unused`)).toBeNull();
    expect(await owedRows(m.id)).toEqual([]);
  });

  it("the unused months: a credit note for that much, owed back at the counter, handed back in the cash-up; the journal keeps the rest sold", async () => {
    const m = await sixMonths();
    expect(await membershipRefundQuote(m.id)).toMatchObject({ paid: 300, refunded: 0, refundable: 300, months: 6, unusedMonths: 4, amounts: { nothing: 0, unused: 200, all: 300 }, way: "counter" });
    expect(await voidMembership(m.id, { giveBack: "unused" })).toMatchObject({ ok: true, refunded: 200, months: 6, unusedMonths: 4 });
    const receipt = (await documentFor(`membership:${m.id}`))!;
    const note = await documentFor(`credit:${receipt.id}:unused`);
    expect(note).toMatchObject({ kind: "credit_note", total: 200, tax: { rate: 8, amount: 14.81 }, note: "receipt.why.voided" });
    expect(note!.lines[0].description).toBe(`Part of ${receipt.number}, 4 of 6 months unused`);
    const [owed] = await owedRows(m.id);
    expect(owed).toMatchObject({ amount: 200, cause: "membership_refunded", settled_at: null });
    // Owed is not paid: the cash-up lists it as still owed until somebody hands it over.
    expect((await cashUp(venueId, today, null)).refunds.owed.some((o) => o.amount === 200)).toBe(true);
    expect(await settleEntryFee(owed.id, { id: manager.id, name: manager.name, role: "manager" })).toMatchObject({ ok: true });
    const day = await cashUp(venueId, today, null);
    expect(day.refunds.handed).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "membership", reference: m.code, amount: 200, creditNote: note!.number })]));
    // The journal and the report: RM300 sold, RM200 of it credited.
    const rows = (await salesJournal(venueId, today, today)).filter((r) => r.number === receipt.number || r.number === note!.number);
    expect(totals(rows).takings).toMatchObject({ gross: 100 });
    const report = (await venueReport(venueId, today, today))!;
    expect(report.revenue.tax?.amount).toBe(totals(await salesJournal(venueId, today, today)).takings.tax);
  });

  it("all of it: as a full refund, the whole receipt credited", async () => {
    const m = await sixMonths();
    expect(await voidMembership(m.id, { giveBack: "all" })).toMatchObject({ ok: true, refunded: 300 });
    const receipt = (await documentFor(`membership:${m.id}`))!;
    expect(await documentFor(`credit:${receipt.id}`)).toMatchObject({ kind: "credit_note", total: 300 });
    expect(await owedRows(m.id)).toMatchObject([{ amount: 300 }]);
    // `refund: true` is still all of it.
    const other = await sixMonths();
    expect(await voidMembership(other.id, { refund: true })).toMatchObject({ ok: true, refunded: 300 });
  });

  it("neither days given back nor a suspension's extension add months", async () => {
    const plan = await createPlan(venueId, { name: "Flexi", months: 6, price: 300, extendOnSuspension: true });
    if (!plan.ok) throw new Error(plan.error);
    const m = await sixMonths({ planId: plan.plan.id });
    expect((await extendMembership(m.id, 60)).ok).toBe(true);
    expect((await suspendMembership({ id: manager.id, name: manager.name }, m.id, { from: today, until: addDays(today, 45), reason: "Injury" })).ok).toBe(true);
    expect((await membershipById(m.id))!.expiresOn > addDays(SOLD_UNTIL, 60)).toBe(true);
    expect(await membershipRefundQuote(m.id)).toMatchObject({ months: 6, unusedMonths: 4, amounts: { unused: 200 } });
  });

  it("never more than was paid less what was already refunded on it", async () => {
    const m = await sixMonths();
    // RM250 of it credited before (by hand, for something else).
    expect(await creditReceipt(`membership:${m.id}`, "receipt.why.adjusted", 1, { key: "earlier", amount: 250 })).toMatchObject({ total: 250 });
    expect(await membershipRefundQuote(m.id)).toMatchObject({ refunded: 250, refundable: 50, amounts: { unused: 50, all: 50 } });
    expect(await voidMembership(m.id, { giveBack: "unused" })).toMatchObject({ ok: true, refunded: 50 });
    const receipt = (await documentFor(`membership:${m.id}`))!;
    const credited = (await getDb().prepare("SELECT SUM(total)::float AS s FROM receipts WHERE credits_id = ?").get(receipt.id)) as { s: number };
    expect(credited.s).toBe(300);
  });

  it("a membership brought across or given free gives nothing back", async () => {
    const free = await sellMembership({ venueId, holderName: "Free", holderPhone: phone(), startsOn: START, expiresOn: SOLD_UNTIL, price: 0 });
    if (!free.ok) throw new Error(JSON.stringify(free));
    expect(await membershipRefundQuote(free.membership.id)).toMatchObject({ paid: 0, amounts: { unused: 0, all: 0 } });
    expect(await voidMembership(free.membership.id, { giveBack: "all" })).toMatchObject({ ok: true, refunded: 0 });
  });

  it("the holder is told what goes back in the cancellation email", async () => {
    const who = await adult("Holder");
    const m = await sixMonths({ userId: who.id });
    expect((await cancelVia(manager.cookie, m.id, { giveBack: "unused" })).status).toBe(200);
    const [mail] = await mailsTo(who.email);
    expect(mail.subject).toBe("Your membership at Prorata Gym is cancelled");
    expect(mail.body).toContain(`has cancelled your membership ${m.code}.`);
    expect(mail.body).toContain(`${money(200)} goes back to you for the 4 of its 6 months not yet begun.`);
    expect(mail.body).toContain("Collect it at the venue's counter.");
    expect(mail.body).toContain("is not taken back");
    const plain = await adult("Plain");
    const p = await sixMonths({ userId: plain.id });
    expect((await cancelVia(manager.cookie, p.id, { giveBack: "nothing" })).status).toBe(200);
    expect((await mailsTo(plain.email))[0].body).toContain("None of what was paid for it goes back.");
  });
});

describe("the route", () => {
  it("shows the manager what each choice gives back, and cancels with the choice; the desk can do neither", async () => {
    const m = await sixMonths();
    const asDesk = await quoteVia(desk.cookie, m.id);
    expect(asDesk.status).toBe(403);
    expect((await cancelVia(desk.cookie, m.id, { giveBack: "unused" })).status).toBe(403);
    const quoted = await quoteVia(manager.cookie, m.id);
    expect(quoted.status).toBe(200);
    expect((await quoted.json()).quote).toMatchObject({ months: 6, unusedMonths: 4, paid: 300, amounts: { nothing: 0, unused: 200, all: 300 } });
    expect((await cancelVia(manager.cookie, m.id, { giveBack: "half" })).status).toBe(400);
    const res = await cancelVia(manager.cookie, m.id, { giveBack: "unused" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ membership: { status: "void" }, refunded: 200 });
    const log = (await getDb().prepare("SELECT detail FROM staff_actions WHERE action = 'membership.voided' ORDER BY id DESC LIMIT 1").get()) as { detail: string };
    expect(log.detail).toContain("for 4 of 6 months unused");
    expect((await cancelVia(manager.cookie, m.id, { giveBack: "all" })).status).toBe(409);
  });
});

describe("a membership bought online", () => {
  it("the unused months are owed back on its payment and refunded through the gateway for that part only", async () => {
    const plan = await createPlan(stripeVenue, { name: "Half year", months: 6, price: 150 });
    if (!plan.ok) throw new Error(plan.error);
    const who = await adult("Online");
    fakeStripe();
    const started = await startMembershipPayment(who, plan.plan.id);
    if (!started.ok) throw new Error(`${started.code}: ${started.error}`);
    const bill = started.url.split("/").pop()!;
    await stripePaid(bill);
    vi.unstubAllGlobals();
    const [m] = await listMembershipsFor(who.id);
    // Begun today: its first month is begun, five are not.
    expect(await membershipRefundQuote(m.id)).toMatchObject({ months: 6, unusedMonths: 5, amounts: { unused: 125 }, way: "online" });
    const res = await cancelVia(stripeManager, m.id, { giveBack: "unused" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ refunded: 125, owedBack: 125 });
    const receipt = (await documentFor(`membership:${m.id}`))!;
    expect(await documentFor(`credit:${receipt.id}:unused`)).toMatchObject({ total: 125 });
    const owed = (await refundsOwed(stripeVenue)).find((p) => p.billId === bill)!;
    expect(owed.refundOwed).toBe(125);
    fakeStripe();
    expect(await refundOnline(owed.id, stripeVenue)).toMatchObject({ ok: true });
    expect(await refundOnline(owed.id, stripeVenue)).toMatchObject({ ok: false });
    const refunds = sent.filter((s) => s.method === "POST" && s.url.endsWith("/refunds"));
    expect(refunds).toHaveLength(1);
    expect(refunds[0].form!.get("amount")).toBe("12500");
    expect(await paymentByBill(bill)).toMatchObject({ refundOwed: 0, refunded: 125 });
    const [mail] = await mailsTo(who.email);
    expect(mail.body).toContain(`${money(125)} goes back to you for the 5 of its 6 months not yet begun.`);
    expect(mail.body).toContain("refunded to the way you paid online");
  });
});

describe("the term as sold, for memberships sold before it was kept (migration 0376)", () => {
  const sql = fs.readFileSync(path.join(__dirname, "../db/migrations/0376_membership_sold_until.sql"), "utf8");

  it("takes the end its receipt names, else its end less its suspensions' extension; a term already kept is left", async () => {
    const plan = await createPlan(venueId, { name: "Flexi again", months: 6, price: 300, extendOnSuspension: true });
    if (!plan.ok) throw new Error(plan.error);
    const fromReceipt = await sixMonths();
    const noReceipt = await sixMonths({ planId: plan.plan.id });
    expect((await suspendMembership({ id: manager.id, name: manager.name }, noReceipt.id, { from: today, until: addDays(today, 9), reason: "Away" })).ok).toBe(true);
    expect((await membershipById(noReceipt.id))!.expiresOn).toBe(addDays(SOLD_UNTIL, 10));
    const kept = await sixMonths();
    const db = getDb();
    await db.prepare("UPDATE memberships SET expires_on = ?, sold_until = NULL WHERE id = ?").run(addDays(SOLD_UNTIL, 30), fromReceipt.id);
    await db.prepare("UPDATE memberships SET sold_until = NULL WHERE id = ?").run(noReceipt.id);
    await db.prepare("DELETE FROM receipts WHERE source = ?").run(`membership:${noReceipt.id}`);
    await db.exec(sql);
    const soldUntil = async (id: number) => ((await db.prepare("SELECT sold_until FROM memberships WHERE id = ?").get(id)) as { sold_until: string }).sold_until;
    expect(await soldUntil(fromReceipt.id)).toBe(SOLD_UNTIL);
    expect(await soldUntil(noReceipt.id)).toBe(SOLD_UNTIL);
    expect(await soldUntil(kept.id)).toBe(SOLD_UNTIL);
  });
});
