import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "crypto";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.sg";
process.env.MYSENAM_COUNTRY = "SG";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { getDb } from "../src/lib/db";
import { registerUser } from "../src/lib/auth";
import { addMonths, createPlan, setPlanBenefits, planById, benefitsOf } from "../src/lib/membership-plans";
import { documentsForUser } from "../src/lib/documents";
import { renewalFor, renewsByItself, savePaymentSettings, startMembershipPayment, stopRenewal, stopRenewalOf } from "../src/lib/payments";
import { createVenue, listMembershipsFor } from "../src/lib/store";
import { renewalsOf } from "../src/lib/membership-renewals";
import { benefitsForRenewal, renewalTermsKey } from "../src/lib/membership-renewal-notice";
import { enqueue } from "../src/lib/outbox";
import { addDays, todayISO } from "../src/lib/time";
import { POST as callback } from "../src/app/api/payments/[provider]/callback/route";

/**
 * A membership that renews itself through the venue's Stripe: the first
 * payment starts a subscription, each later charge makes the next
 * membership run on from the last, and the member or the venue can stop it.
 */

const SECRET = "whsec_testsecret1234567890";
const KEY = "rk_test_abcdefghijklmnop";
let venueId: number;
let planId: number;
let user: { id: number; name: string; email: string };
let n = 0;
let sent: { url: string; method: string; form: URLSearchParams | null }[] = [];

function fakeStripe() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method?: string; body?: string }) => {
      sent.push({ url, method: init.method ?? "GET", form: init.body ? new URLSearchParams(init.body) : null });
      if (init.method === "DELETE") return Response.json({ id: url.split("/").pop(), object: "subscription", status: "canceled" });
      const id = `cs_test_member${++n}`;
      return Response.json({ id, url: `https://checkout.stripe.com/c/pay/${id}` });
    })
  );
}

function signed(body: string) {
  const at = Math.floor(Date.now() / 1000);
  return `t=${at},v1=${crypto.createHmac("sha256", SECRET).update(`${at}.${body}`).digest("hex")}`;
}

const post = (event: object) => {
  const body = JSON.stringify(event);
  return callback(
    new NextRequest("http://localhost/api/payments/stripe/callback", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signed(body) },
      body,
    }),
    { params: Promise.resolve({ provider: "stripe" }) }
  );
};

const completed = (sessionId: string, subscription: string) => ({
  id: `evt_${sessionId}`,
  type: "checkout.session.completed",
  created: Math.floor(Date.now() / 1000),
  data: { object: { id: sessionId, object: "checkout.session", payment_status: "paid", subscription } },
});

const invoicePaid = (invoice: string, subscription: string, reason = "subscription_cycle", amount = 12000) => ({
  id: `evt_${invoice}`,
  type: "invoice.paid",
  created: Math.floor(Date.now() / 1000),
  data: { object: { id: invoice, object: "invoice", billing_reason: reason, amount_paid: amount, parent: { subscription_details: { subscription } } } },
});

beforeAll(async () => {
  const made = await createVenue({ name: "Tanjong Club", area: "Tanjong Pagar", address: "x", phone: "61234000" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const saved = await savePaymentSettings(venueId, { credentials: { secretKey: KEY, webhookSecret: SECRET }, sandbox: true, enabled: true });
  if (!saved.ok) throw new Error(saved.error);
  const plan = await createPlan(venueId, { name: "Quarterly", months: 3, price: 120 });
  if (!plan.ok) throw new Error("plan");
  planId = plan.plan.id;
  const u = await registerUser({ name: "Mei Ling", email: "mei@example.sg", phone: "91230000", password: "a long enough password" });
  if (!u.ok) throw new Error(u.error);
  user = u.user;
});

afterEach(() => {
  vi.unstubAllGlobals();
  sent = [];
});

afterAll(() => {
  delete process.env.MYSENAM_COUNTRY;
});

describe("joining with auto-renewal", () => {
  it("is offered where the venue's gateway can charge each period", async () => {
    expect(await renewsByItself(venueId)).toBe(true);
  });

  it("opens a Stripe subscription for the plan's price every plan period", async () => {
    fakeStripe();
    const started = await startMembershipPayment(user, planId, { autoRenew: true });
    expect(started.ok).toBe(true);
    const form = sent[0].form!;
    expect(form.get("mode")).toBe("subscription");
    expect(form.get("line_items[0][price_data][recurring][interval]")).toBe("month");
    expect(form.get("line_items[0][price_data][recurring][interval_count]")).toBe("3");
    expect(form.get("line_items[0][price_data][unit_amount]")).toBe("12000");
  });

  it("makes the membership and remembers the subscription once the first payment is in", async () => {
    expect((await post(completed("cs_test_member1", "sub_mei"))).status).toBe(200);
    const [first] = await listMembershipsFor(user.id);
    expect(first).toMatchObject({ startsOn: todayISO(), expiresOn: addDays(addMonths(todayISO(), 3), -1) });
    expect(await renewalFor(user.id, venueId)).toMatchObject({ until: first.expiresOn });
  });
});

describe("each later charge", () => {
  it("makes the next membership, run on from the last, with its receipt", async () => {
    const before = (await renewalFor(user.id, venueId))!.until!;
    expect((await post(invoicePaid("in_mei_2", "sub_mei"))).status).toBe(200);
    // Stripe retries: the same charge again changes nothing.
    expect((await post(invoicePaid("in_mei_2", "sub_mei"))).status).toBe(200);
    const memberships = await listMembershipsFor(user.id);
    expect(memberships).toHaveLength(2);
    const next = memberships.find((m) => m.startsOn === addDays(before, 1))!;
    expect(next.expiresOn).toBe(addDays(addMonths(addDays(before, 1), 3), -1));
    expect(await renewalFor(user.id, venueId)).toMatchObject({ until: next.expiresOn });
    const receipts = (await documentsForUser(user.id)).filter((d) => d.lines[0].description.startsWith("Membership"));
    expect(receipts).toHaveLength(2);
    expect(receipts[0]).toMatchObject({ total: 120, paidVia: "Online (Stripe)" });
  });

  it("is not counted for the first invoice, which the checkout already settled", async () => {
    expect((await post(invoicePaid("in_mei_1", "sub_mei", "subscription_create"))).status).toBe(200);
    expect(await listMembershipsFor(user.id)).toHaveLength(2);
  });

  it("is ignored for a subscription that is not a membership's", async () => {
    expect((await post(invoicePaid("in_other", "sub_someone_else"))).status).toBe(200);
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM online_payments WHERE bill_id = 'in_other'").get()) as { n: number }).toEqual({ n: 0 });
  });

  it("must be signed by the venue's Stripe", async () => {
    const body = JSON.stringify(invoicePaid("in_forged", "sub_mei"));
    const res = await callback(
      new NextRequest("http://localhost/api/payments/stripe/callback", {
        method: "POST",
        headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=00" },
        body,
      }),
      { params: Promise.resolve({ provider: "stripe" }) }
    );
    expect(res.status).toBe(400);
    expect(await listMembershipsFor(user.id)).toHaveLength(2);
  });
});

describe("stopping", () => {
  it("the member stops it: Stripe is told, and nothing more is charged", async () => {
    const renewal = (await renewalFor(user.id, venueId))!;
    fakeStripe();
    expect(await stopRenewal(user.id + 1, renewal.id)).toMatchObject({ ok: false }); // not theirs
    expect(await stopRenewal(user.id, renewal.id)).toEqual({ ok: true });
    expect(sent).toEqual([expect.objectContaining({ method: "DELETE", url: "https://api.stripe.com/v1/subscriptions/sub_mei" })]);
    expect(await renewalFor(user.id, venueId)).toBeNull();
    // Why it stopped, for the member's account page (migration 0406; lib/membership-renewals.ts).
    expect(await getDb().prepare("SELECT stopped_why FROM membership_subscriptions WHERE subscription_id = 'sub_mei'").get()).toEqual({ stopped_why: "member" });
    // The memberships already paid for run to their end.
    expect((await listMembershipsFor(user.id)).every((m) => m.status === "active")).toBe(true);
  });

  it("the venue voiding the membership stops it too", async () => {
    const u = await registerUser({ name: "Raj", email: "raj@example.sg", phone: "91230001", password: "a long enough password" });
    if (!u.ok) throw new Error(u.error);
    fakeStripe();
    await startMembershipPayment(u.user, planId, { autoRenew: true });
    const session = sent[0] ? `cs_test_member${n}` : "";
    await post(completed(session, "sub_raj"));
    const [m] = await listMembershipsFor(u.user.id);
    sent = [];
    expect(await stopRenewalOf(m.id)).toBeNull();
    expect(sent).toEqual([expect.objectContaining({ method: "DELETE", url: "https://api.stripe.com/v1/subscriptions/sub_raj" })]);
    expect(await getDb().prepare("SELECT stopped_why FROM membership_subscriptions WHERE subscription_id = 'sub_raj'").get()).toEqual({ stopped_why: "venue" });
  });

  it("Stripe ending it is heard", async () => {
    const u = await registerUser({ name: "Siti", email: "siti@example.sg", phone: "91230002", password: "a long enough password" });
    if (!u.ok) throw new Error(u.error);
    fakeStripe();
    await startMembershipPayment(u.user, planId, { autoRenew: true });
    await post(completed(`cs_test_member${n}`, "sub_siti"));
    expect(await renewalFor(u.user.id, venueId)).not.toBeNull();
    const ended = {
      id: "evt_end", type: "customer.subscription.deleted", created: Math.floor(Date.now() / 1000),
      data: { object: { id: "sub_siti", object: "subscription" } },
    };
    expect((await post(ended)).status).toBe(200);
    expect(await renewalFor(u.user.id, venueId)).toBeNull();
    expect(await getDb().prepare("SELECT stopped_why FROM membership_subscriptions WHERE subscription_id = 'sub_siti'").get()).toEqual({ stopped_why: "gateway" });
    // Stripe ending it on its own once more says nothing new.
    expect((await post({ ...ended, id: "evt_end_again" })).status).toBe(200);
    expect(await getDb().prepare("SELECT stopped_why FROM membership_subscriptions WHERE subscription_id = 'sub_siti'").get()).toEqual({ stopped_why: "gateway" });
  });

  it("Stripe ending it after its payments kept failing is told apart, and the member's account says so", async () => {
    const u = await registerUser({ name: "Wei", email: "wei@example.sg", phone: "91230003", password: "a long enough password" });
    if (!u.ok) throw new Error(u.error);
    fakeStripe();
    await startMembershipPayment(u.user, planId, { autoRenew: true });
    await post(completed(`cs_test_member${n}`, "sub_wei"));
    const [m] = await listMembershipsFor(u.user.id);
    expect((await renewalsOf(u.user.id)).find((r) => r.membershipId === m.id)?.state).toMatchObject({ kind: "scheduled", amount: 120, on: addDays(m.expiresOn, 1), next: null });
    const ended = {
      id: "evt_end_failed", type: "customer.subscription.deleted", created: Math.floor(Date.now() / 1000),
      data: { object: { id: "sub_wei", object: "subscription", cancellation_details: { reason: "payment_failed" } } },
    };
    expect((await post(ended)).status).toBe(200);
    expect(await renewalFor(u.user.id, venueId)).toBeNull();
    expect(await getDb().prepare("SELECT stopped_why FROM membership_subscriptions WHERE subscription_id = 'sub_wei'").get()).toEqual({ stopped_why: "payment_failed" });
    expect((await renewalsOf(u.user.id)).find((r) => r.membershipId === m.id)?.state).toMatchObject({ kind: "failed", renew: `/venue/${venueId}#membership` });
  });
});


describe("changed automatic renewal benefits (B169)", () => {
  it("honours the previous benefits until matching notice has been sent seven days before the actual charge", async () => {
    const plan = await createPlan(venueId, { name: "Notice plan", months: 1, price: 120, ratePercent: 60 });
    if (!plan.ok) throw new Error(plan.error);
    const pId = plan.plan.id;
    const made = await registerUser({ name: "Notice Member", email: "notice-member@example.sg", phone: "91230008", password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    const u = made.user;
    fakeStripe();
    expect((await startMembershipPayment(u, pId, { autoRenew: true })).ok).toBe(true);
    await post(completed(`cs_test_member${n}`, "sub_notice"));
    const [first] = await listMembershipsFor(u.id);
    expect(first.benefits?.ratePercent).toBe(60);
    expect((await setPlanBenefits(venueId, pId, { ratePercent: 80 })).ok).toBe(true);

    const now = Date.now();
    const instant = (daysAgo: number) => new Date(now - daysAgo * 86_400_000).toISOString();
    const invoice = (id: string, paidDaysAgo: number) => {
      const event = invoicePaid(id, "sub_notice");
      return { ...event, data: { object: { ...event.data.object, status_transitions: { paid_at: Math.floor((now - paidDaysAgo * 86_400_000) / 1000) } } } };
    };
    const current = (await planById(pId))!;
    const notice = async (m: typeof first, key: string, sentDaysAgo: number | null) => {
      await enqueue({
        venueId, kind: "customer_notice", channel: "email", recipient: u.email, locale: "en",
        subject: "msg.programmeSubject", body: "msg.programmeBody",
        vars: { subject: "Renewal", text: "Proposed benefits" }, dedupeKey: key,
      });
      if (sentDaysAgo !== null)
        await getDb().prepare("UPDATE messages SET status = 'sent', sent_at = ? WHERE dedupe_key = ?").run(instant(sentDaysAgo), key);
      return m.id;
    };
    const firstKey = renewalTermsKey(first.id, first.expiresOn, benefitsOf(current));
    await notice(first, firstKey, null);
    expect((await benefitsForRenewal("sub_notice", u.id, current, instant(0), addDays(first.expiresOn, 1))).benefits.ratePercent).toBe(60);
    // A notice sent eight days before webhook arrival, but only one day before Stripe actually charged.
    await getDb().prepare("UPDATE messages SET status = 'sent', sent_at = ? WHERE dedupe_key = ?").run(instant(8), firstKey);
    const db = getDb();
    await db.prepare("UPDATE membership_subscriptions SET resumed_at = ?, next_billing_at = ? WHERE subscription_id = ?")
      .run(instant(10), addDays(first.expiresOn, 1), "sub_notice");
    expect((await post(invoice("in_notice_late", 7))).status).toBe(200);
    expect(await db.prepare("SELECT resumed_at, next_billing_at FROM membership_subscriptions WHERE subscription_id = ?")
      .get("sub_notice")).toEqual({ resumed_at: null, next_billing_at: null });
    const second = (await listMembershipsFor(u.id)).find((m) => m.startsOn === addDays(first.expiresOn, 1))!;
    expect(second.benefits?.ratePercent).toBe(60);
    expect(second.benefits?.version).toBe(first.benefits?.version);
    const secondKey = renewalTermsKey(second.id, second.expiresOn, benefitsOf(current));
    await notice(second, secondKey, 9);
    expect((await benefitsForRenewal("sub_notice", u.id, current, null, addDays(second.expiresOn, 1))).benefits.ratePercent).toBe(60);
    expect((await benefitsForRenewal("sub_notice", u.id, current, instant(0), addDays(second.expiresOn, 1))).benefits.ratePercent).toBe(80);
    const conflictingKey = renewalTermsKey(second.id, second.expiresOn, { ...benefitsOf(current), ratePercent: 90 });
    await notice(second, conflictingKey, 8);
    expect((await benefitsForRenewal("sub_notice", u.id, current, instant(0), addDays(second.expiresOn, 1))).benefits.ratePercent).toBe(60);
    await getDb().prepare("UPDATE messages SET sent_at = ? WHERE dedupe_key = ?").run(instant(10), conflictingKey);
    expect((await post(invoice("in_notice_timely", 0))).status).toBe(200);
    const third = (await listMembershipsFor(u.id)).find((m) => m.startsOn === addDays(second.expiresOn, 1))!;
    expect(third.benefits?.ratePercent).toBe(80);
    expect(third.benefits?.version).toBe(current.version);
    expect((await post(invoice("in_notice_timely", 0))).status).toBe(200);
    expect(await listMembershipsFor(u.id)).toHaveLength(3);

    // What decided each renewal is kept with its term (migration 0505), after the outbox forgets the emails.
    const terms = await db
      .prepare("SELECT membership_id, previous_membership_id, applied, reason, plan_version, benefits_version, notice_key, notice_sent_at, paid_at FROM membership_renewal_terms WHERE membership_id IN (?, ?) ORDER BY membership_id")
      .all(second.id, third.id) as { membership_id: number; previous_membership_id: number; applied: string; reason: string; plan_version: number; benefits_version: number; notice_key: string | null; notice_sent_at: Date | string | null; paid_at: Date | string | null }[];
    expect(terms).toHaveLength(2);
    expect(terms[0]).toMatchObject({ membership_id: second.id, previous_membership_id: first.id, applied: "previous", reason: "late_notice", plan_version: current.version, benefits_version: first.benefits?.version, notice_key: firstKey });
    expect(new Date(terms[0].notice_sent_at!).toISOString()).toBe(instant(8));
    expect(new Date(terms[0].paid_at!).getTime()).toBe(Math.floor((now - 7 * 86_400_000) / 1000) * 1000);
    expect(terms[1]).toMatchObject({ membership_id: third.id, previous_membership_id: second.id, applied: "plan", reason: "notice", benefits_version: current.version, notice_key: secondKey });
    expect(new Date(terms[1].notice_sent_at!).toISOString()).toBe(instant(9));
    await db.prepare("DELETE FROM messages WHERE dedupe_key LIKE 'renewing:%'").run();
    expect(((await db.prepare("SELECT COUNT(*)::int AS n FROM membership_renewal_terms WHERE membership_id IN (?, ?)").get(second.id, third.id)) as { n: number }).n).toBe(2);
  });

  it("keeps the previous benefits when the notice came within seven days of the day the new term starts, however late the charge", async () => {
    const plan = await createPlan(venueId, { name: "Late charge plan", months: 1, price: 120, ratePercent: 50 });
    if (!plan.ok) throw new Error(plan.error);
    const made = await registerUser({ name: "Late Charge", email: "late-charge@example.sg", phone: "91230009", password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    fakeStripe();
    expect((await startMembershipPayment(made.user, plan.plan.id, { autoRenew: true })).ok).toBe(true);
    await post(completed(`cs_test_member${n}`, "sub_late_charge"));
    const [term] = await listMembershipsFor(made.user.id);
    expect((await setPlanBenefits(venueId, plan.plan.id, { ratePercent: 70 })).ok).toBe(true);
    const current = (await planById(plan.plan.id))!;
    const key = renewalTermsKey(term.id, term.expiresOn, benefitsOf(current));
    await enqueue({
      venueId, kind: "customer_notice", channel: "email", recipient: made.user.email, locale: "en",
      subject: "msg.programmeSubject", body: "msg.programmeBody", vars: { subject: "Renewal", text: "Changed" }, dedupeKey: key,
    });
    // Sent six days before the new term starts; the provider's charge comes ten days after the sending.
    const startsOn = addDays(term.expiresOn, 1);
    const sentAt = new Date(Date.parse(`${startsOn}T00:00:00+08:00`) - 6 * 86_400_000);
    await getDb().prepare("UPDATE messages SET status = 'sent', sent_at = ? WHERE dedupe_key = ?").run(sentAt.toISOString(), key);
    const late = await benefitsForRenewal("sub_late_charge", made.user.id, current, new Date(sentAt.getTime() + 10 * 86_400_000).toISOString(), startsOn);
    expect(late.benefits.ratePercent).toBe(50);
    expect(late.decision).toMatchObject({ applied: "previous", reason: "late_notice", previousId: term.id });
    // Sent eight days before: it applies.
    await getDb().prepare("UPDATE messages SET sent_at = ? WHERE dedupe_key = ?").run(new Date(sentAt.getTime() - 2 * 86_400_000).toISOString(), key);
    const timely = await benefitsForRenewal("sub_late_charge", made.user.id, current, new Date(sentAt.getTime() + 10 * 86_400_000).toISOString(), startsOn);
    expect(timely.benefits.ratePercent).toBe(70);
    expect(timely.decision).toMatchObject({ applied: "plan", reason: "notice", notice: { key } });
    // No payment time from the provider: no notice.
    expect((await benefitsForRenewal("sub_late_charge", made.user.id, current, null, startsOn)).decision).toMatchObject({ applied: "previous", reason: "no_payment_time" });
  });
});
