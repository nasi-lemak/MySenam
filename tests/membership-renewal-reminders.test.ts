import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.sg";
process.env.MYSENAM_COUNTRY = "SG";

import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { benefitsOf, createPlan, planById, setPlanBenefits } from "../src/lib/membership-plans";
import { renewalsOf, RENEWAL_LATE_DAYS } from "../src/lib/membership-renewals";
import { createPassProduct } from "../src/lib/pass-products";
import { buyAgainPaths } from "../src/lib/pass-purchases";
import { savePaymentSettings } from "../src/lib/payments";
import { tellExpiring } from "../src/lib/standing-notices";
import { createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Membership and pass renewal reminders (the owner's brief of 12 December 2026, item 13): where each membership stands on
 * renewing (lib/membership-renewals.ts), and the reminders written once for each (lib/standing-notices.ts): before a
 * membership renews by itself, with the date, the amount and what changed; when its renewal is not paid; when it failed;
 * and, for one that does not renew by itself or a pass, where to renew or buy another online. Never a manual renewal for
 * one that renews by itself.
 */

const today = todayISO();
let venueId: number;
let counterVenueId: number;
let planId: number;
let n = 0;

async function user(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name: `${name} Tan`, email: `rn${n}@renew.sg`, phone: `9123${String(n).padStart(4, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

/** A membership on the plan, as sold (its snapshot at the plan's version then), ending in so many days. */
async function membership(userId: number, endsInDays: number, over: { venue?: number; ageDays?: number; phone?: string; startsInDays?: number } = {}): Promise<number> {
  n++;
  const plan = (await planById(planId, { retired: true }))!;
  return ((await getDb()
    .prepare(
      `INSERT INTO memberships (code, venue_id, holder_name, holder_phone, user_id, starts_on, expires_on, price, status, tier_id, plan_id, benefits, benefits_version, benefits_source, created_at)
       VALUES (?, ?, 'Mei Tan', ?, ?, ?, ?, 120, 'active', ?, ?, ?, ?, 'sold', datetime('now', ?)) RETURNING id`
    )
    .get(`MB${n}R`, over.venue ?? venueId, over.phone ?? `8${String(n).padStart(7, "0")}`, userId, addDays(today, over.startsInDays ?? -80), addDays(today, endsInDays), planId, planId,
      JSON.stringify(benefitsOf(plan)), plan.version, `-${over.ageDays ?? 80} days`)) as { id: number }).id;
}

async function subscription(membershipId: number, userId: number, over: { status?: "active" | "stopped"; paused?: boolean; why?: string; stoppedDaysAgo?: number } = {}): Promise<number> {
  n++;
  return ((await getDb()
    .prepare(
      `INSERT INTO membership_subscriptions (venue_id, user_id, plan_id, provider, subscription_id, membership_id, status, paused_at, stopped_why, stopped_at)
       VALUES (?, ?, ?, 'stripe', ?, ?, ?, ${over.paused ? "datetime('now')" : "NULL"}, ?, ${over.status === "stopped" ? `datetime('now', '-${over.stoppedDaysAgo ?? 1} days')` : "NULL"}) RETURNING id`
    )
    .get(venueId, userId, planId, `sub_rn_${n}`, membershipId, over.status ?? "active", over.why ?? null)) as { id: number }).id;
}

const mails = async (email: string) =>
  (await getDb().prepare("SELECT subject, body, dedupe_key FROM messages WHERE recipient = ? ORDER BY id").all(email)) as { subject: string; body: string; dedupe_key: string }[];

beforeAll(async () => {
  const made = await createVenue({ name: "Tiong Club", area: "Tiong Bahru", address: "x", phone: "61234111" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const saved = await savePaymentSettings(venueId, { credentials: { secretKey: "rk_test_abcdefghijklmnop", webhookSecret: "whsec_testsecret1234567890" }, sandbox: true, enabled: true });
  if (!saved.ok) throw new Error(saved.error);
  const plan = await createPlan(venueId, { name: "Quarterly", months: 3, price: 120 });
  if (!plan.ok) throw new Error("plan");
  planId = plan.plan.id;
  // A venue that takes no payment online: renewed at the counter.
  const counter = await createVenue({ name: "Counter Club", area: "Bedok", address: "y", phone: "61234112" });
  if (!counter.ok) throw new Error("venue");
  counterVenueId = counter.venue.id;
});

afterAll(() => {
  delete process.env.MYSENAM_COUNTRY;
});

describe("where a membership stands on renewing", () => {
  it("tells apart scheduled, paused, not paid, failed, stopped, renewed by hand and already renewed", async () => {
    const u = await user("Standing");
    const scheduled = await membership(u.id, 10);
    await subscription(scheduled, u.id);
    const paused = await membership(u.id, 20);
    await subscription(paused, u.id, { paused: true });
    const justEnded = await membership(u.id, -1);
    await subscription(justEnded, u.id);
    const due = await membership(u.id, -RENEWAL_LATE_DAYS - 1);
    await subscription(due, u.id);
    const failed = await membership(u.id, -5);
    await subscription(failed, u.id, { status: "stopped", why: "payment_failed" });
    const stoppedByMe = await membership(u.id, 30);
    await subscription(stoppedByMe, u.id, { status: "stopped", why: "member" });
    const stoppedByVenue = await membership(u.id, 30);
    await subscription(stoppedByVenue, u.id, { status: "stopped", why: "venue" });
    const manual = await membership(u.id, 60);
    const atCounter = await membership(u.id, 60, { venue: counterVenueId });
    const renewed = await membership(u.id, 5, { phone: "88880001" });
    await membership(u.id, 95, { phone: "88880001", startsInDays: 6 });
    const endedLongAgo = await membership(u.id, -10);

    const states = new Map((await renewalsOf(u.id)).map((r) => [r.membershipId, r.state]));
    expect(states.get(scheduled)).toEqual({ kind: "scheduled", on: addDays(today, 11), amount: 120, next: null });
    expect(states.get(paused)).toEqual({ kind: "paused" });
    // A day after it ended the charge may still be on its way; after that it is not received.
    expect(states.get(justEnded)).toMatchObject({ kind: "scheduled", on: today });
    expect(states.get(due)).toEqual({ kind: "due", endedOn: addDays(today, -RENEWAL_LATE_DAYS - 1) });
    expect(states.get(failed)).toEqual({ kind: "failed", renew: `/venue/${venueId}#membership` });
    expect(states.get(stoppedByMe)).toEqual({ kind: "stopped", by: "you", renew: `/venue/${venueId}#membership`, from: addDays(today, 30 - 45) });
    expect(states.get(stoppedByVenue)).toMatchObject({ kind: "stopped", by: "other" });
    expect(states.get(manual)).toEqual({ kind: "manual", renew: `/venue/${venueId}#membership`, from: addDays(today, 60 - 45) });
    expect(states.get(atCounter)).toMatchObject({ kind: "manual", renew: "" });
    expect(states.get(renewed)).toEqual({ kind: "renewed", nextFrom: addDays(today, 6) });
    // An ended term that neither awaits nor failed its renewal is not shown.
    expect(states.has(endedLongAgo)).toBe(false);
  });

  it("does not infer an unpaid renewal before the resumed billing date, or when that date is unknown (B168)", async () => {
    const u = await user("Resumed");
    const m = await membership(u.id, -5);
    const sub = await subscription(m, u.id);
    const next = addDays(today, 6);
    const db = getDb();
    await db.prepare("UPDATE membership_subscriptions SET resumed_at = datetime('now'), next_billing_at = ?::timestamptz WHERE id = ?").run(`${next}T04:00:00Z`, sub);
    const state = async (on = today) => (await renewalsOf(u.id, on)).find(r => r.membershipId === m)?.state;
    expect(await state()).toEqual({ kind: "billing_wait", on: next });
    expect(await state(next)).toMatchObject({ kind: "billing_wait" });
    expect(await state(addDays(next, 2))).toMatchObject({ kind: "due" });
    await tellExpiring(new Date(), true);
    expect((await mails(u.email)).some(mail => mail.dedupe_key.startsWith(`renewal-due:${m}:`))).toBe(false);
    await db.prepare("UPDATE membership_subscriptions SET next_billing_at = NULL WHERE id = ?").run(sub);
    expect(await state()).toEqual({ kind: "billing_wait", on: null });
    await tellExpiring(new Date(), true);
    expect((await mails(u.email)).some(mail => mail.dedupe_key.startsWith(`renewal-due:${m}:`))).toBe(false);
  });

  it("says what the next term gives where the plan has changed since this term was sold, and nothing where it changed back", async () => {
    const u = await user("Changed");
    const m = await membership(u.id, 10);
    await subscription(m, u.id);
    const changed = await setPlanBenefits(venueId, planId, { ratePercent: 80 });
    if (!changed.ok) throw new Error(changed.error);
    const [r] = (await renewalsOf(u.id)).filter((x) => x.membershipId === m);
    expect(r.state).toMatchObject({ kind: "scheduled", amount: 120, next: { ratePercent: 80 } });
    // The term itself keeps what it was sold with (ADR 0071): nothing here changes it.
    expect(await getDb().prepare("SELECT benefits->>'ratePercent' AS rate FROM memberships WHERE id = ?").get(m)).toEqual({ rate: null });
    const back = await setPlanBenefits(venueId, planId, { ratePercent: null });
    if (!back.ok) throw new Error(back.error);
    expect((await renewalsOf(u.id)).find((x) => x.membershipId === m)?.state).toMatchObject({ kind: "scheduled", next: null });
  });
});

describe("the reminders", () => {
  it("are written once each: before a renewal, when it is not paid, when it failed, and with where to renew by hand", async () => {
    await getDb().prepare("UPDATE memberships SET status = 'void' WHERE status = 'active'").run();
    const u = await user("Reminded");
    const renewing = await membership(u.id, 10);
    await subscription(renewing, u.id);
    const young = await membership(u.id, 10, { ageDays: 2 });
    await subscription(young, u.id);
    const due = await membership(u.id, -3);
    await subscription(due, u.id);
    const failed = await membership(u.id, -5);
    const failedSub = await subscription(failed, u.id, { status: "stopped", why: "payment_failed", stoppedDaysAgo: 2 });
    const oldFailure = await membership(u.id, -20);
    await subscription(oldFailure, u.id, { status: "stopped", why: "payment_failed", stoppedDaysAgo: 20 });
    const manual = await membership(u.id, 8);
    const atCounter = await membership(u.id, 8, { venue: counterVenueId });

    await tellExpiring(new Date(), true);
    const sent = await mails(u.email);
    const keys = sent.map((m) => m.dedupe_key);
    expect(keys.filter((k) => k.startsWith(`renewing:${renewing}:`))).toHaveLength(1);
    expect(keys.some((k) => k.startsWith(`renewing:${young}:`))).toBe(false);
    expect(keys).toContain(`renewal-due:${due}:${addDays(today, -3)}`);
    expect(keys).toContain(`renewal-failed:${failedSub}`);
    expect(keys.some((k) => k.includes(`:${oldFailure}:`))).toBe(false);
    expect(keys).toContain(`expiring:membership:${manual}:${addDays(today, 8)}`);
    expect(keys).toContain(`expiring:membership:${atCounter}:${addDays(today, 8)}`);

    const before = sent.find((m) => m.dedupe_key.startsWith(`renewing:${renewing}:`))!;
    expect(before.body).toContain("renews by itself");
    expect(before.body).toContain("120");
    expect(before.body).toContain("You do not need to do anything");
    expect(before.body).toContain(`/venue/${venueId}?lang=en#membership`);
    // Never a manual renewal for one that renews by itself.
    expect(before.body).not.toMatch(/ask .* about renewing|renew it on the venue's page/);
    expect(before.body).not.toContain("changed this plan");
    expect(sent.find((m) => m.dedupe_key.startsWith("renewal-due:"))!.body).toContain("has not come through");
    expect(sent.find((m) => m.dedupe_key.startsWith("renewal-failed:"))!.body).toContain("kept failing");
    expect(sent.find((m) => m.dedupe_key.startsWith(`expiring:membership:${manual}:`))!.body).toContain(`/venue/${venueId}?lang=en#membership`);
    expect(sent.find((m) => m.dedupe_key.startsWith(`expiring:membership:${atCounter}:`))!.body).toContain("ask Counter Club");
    expect(sent.every((m) => !/\b(rn|ppl)\.mail\./.test(m.body))).toBe(true);

    // A second look writes nothing more.
    await tellExpiring(new Date(), true);
    expect(await mails(u.email)).toHaveLength(sent.length);

    // The venue changes the plan before it renews: one more, saying what the next term gives; and only once.
    const changed = await setPlanBenefits(venueId, planId, { ratePercent: 75 });
    if (!changed.ok) throw new Error(changed.error);
    await tellExpiring(new Date(), true);
    await tellExpiring(new Date(), true);
    const after = (await mails(u.email)).filter((m) => m.dedupe_key.startsWith(`renewing:${renewing}:`));
    expect(after).toHaveLength(2);
    expect(after[1].body).toContain("changed this plan");
    expect(after[1].body).toContain("25% off");
    await setPlanBenefits(venueId, planId, { ratePercent: null });
  });

  it("name where to buy another pass online, where the venue still sells it so", async () => {
    const u = await user("Passholder");
    const online = await createPassProduct(venueId, { name: "10 climbs", kind: "session", entries: 10, price: 90, validDays: 60, soldOnline: true }, null);
    if (!online.ok) throw new Error(online.error);
    const counterOnly = await createPassProduct(venueId, { name: "5 climbs", kind: "session", entries: 5, price: 50, validDays: 60 }, null);
    if (!counterOnly.ok) throw new Error(counterOnly.error);
    const pass = async (productId: number, name: string) =>
      ((await getDb()
        .prepare(
          `INSERT INTO passes (code, venue_id, name, entries, price, holder_name, holder_phone, user_id, expires_on, status, product_id, created_at)
           VALUES (?, ?, ?, 10, 90, 'Pass Tan', '91239999', ?, ?, 'active', ?, datetime('now', '-30 days')) RETURNING id`
        )
        .get(`PS${++n}R`, venueId, name, u.id, addDays(today, 6), productId)) as { id: number }).id;
    const again = await pass(online.product.id, "10 climbs");
    const notAgain = await pass(counterOnly.product.id, "5 climbs");
    const paths = await buyAgainPaths(u.id, [
      { id: again, venueId, productId: online.product.id },
      { id: notAgain, venueId, productId: counterOnly.product.id },
    ]);
    expect(Object.fromEntries(paths)).toEqual({ [again]: `/venue/${venueId}#passes` });

    await tellExpiring(new Date(), true);
    const sent = await mails(u.email);
    expect(sent.find((m) => m.dedupe_key === `expiring:pass:${again}:${addDays(today, 6)}`)!.body).toContain(`/venue/${venueId}?lang=en#passes`);
    expect(sent.find((m) => m.dedupe_key === `expiring:pass:${notAgain}:${addDays(today, 6)}`)!.body).not.toContain("#passes");
  });
});

describe("a renewal email about changed benefits, and the record of it (ADR 0115)", () => {
  it("says the change applies where it is written seven days or more before the renewal, and that the next term keeps the old benefits where not", async () => {
    const plan = await createPlan(venueId, { name: "Notice wording", months: 3, price: 150, ratePercent: 60 });
    if (!plan.ok) throw new Error(plan.error);
    const sold = (await planById(plan.plan.id))!;
    const u = await user("Wording");
    const term = async (endsInDays: number) => {
      n++;
      const id = ((await getDb()
        .prepare(
          `INSERT INTO memberships (code, venue_id, holder_name, holder_phone, user_id, starts_on, expires_on, price, status, tier_id, plan_id, benefits, benefits_version, benefits_source, created_at)
           VALUES (?, ?, 'Mei Tan', ?, ?, ?, ?, 150, 'active', ?, ?, ?, ?, 'sold', datetime('now', '-80 days')) RETURNING id`
        )
        .get(`MB${n}W`, venueId, `7${String(n).padStart(7, "0")}`, u.id, addDays(today, -80), addDays(today, endsInDays), sold.id, sold.id, JSON.stringify(benefitsOf(sold)), sold.version)) as { id: number }).id;
      await getDb()
        .prepare("INSERT INTO membership_subscriptions (venue_id, user_id, plan_id, provider, subscription_id, membership_id, status) VALUES (?, ?, ?, 'stripe', ?, ?, 'active')")
        .run(venueId, u.id, sold.id, `sub_wd_${n}`, id);
      return id;
    };
    const early = await term(10);
    const late = await term(3);
    expect((await setPlanBenefits(venueId, sold.id, { ratePercent: 80 })).ok).toBe(true);
    const changed = (await planById(sold.id))!;

    // On the account page before anything is sent: both outcomes said, by the deadline.
    const outlook = async (id: number) => (await renewalsOf(u.id)).find((r) => r.membershipId === id)?.state;
    expect(await outlook(early)).toMatchObject({ kind: "scheduled", next: { ratePercent: 80 }, change: { outlook: "pending", sentOn: null } });
    expect(await outlook(late)).toMatchObject({ kind: "scheduled", next: { ratePercent: 80 }, change: { outlook: "kept", sentOn: null } });

    await tellExpiring(new Date(), true);
    const sent = await mails(u.email);
    const earlyMail = sent.find((m) => m.dedupe_key.startsWith(`renewing:${early}:`))!;
    const lateMail = sent.find((m) => m.dedupe_key.startsWith(`renewing:${late}:`))!;
    expect(earlyMail.body).toContain("What changes: the venue has changed this plan since your current term was sold.");
    expect(earlyMail.body).toMatch(/From [^,]+, your next term gives: 20% off courts\. This email is your notice of it, seven days or more before it applies; until then you keep what you have now\./);
    expect(earlyMail.body).toMatch(/If you do not want it to renew, press Stop renewing on the venue's page before [^:]+: https:\/\/book\.example\.sg\/venue\//);
    expect(earlyMail.body).toContain("Questions about your membership or a change to it: ask Tiong Club on 61234111.");
    expect(lateMail.body).toMatch(/changed this plan since your current term was sold \(20% off courts\), but less than seven days before your renewal, so the change does not apply to it: your next term from .+ keeps the benefits you have now\./);
    expect(lateMail.body).not.toContain("This email is your notice");
    expect(sent.every((m) => !/\b(rn|ppl)\.mail\./.test(m.body))).toBe(true);

    // What each said is recorded under its own key, beside the outbox's message, and outlives it.
    type Notice = { membership_id: number; renews_on: string; plan_id: number; plan_version: number; benefits: { ratePercent: number } | null; applies: boolean | null; terms_key: string; message_id: number | null; status: string; sent_at: Date | string | null; user_id: number };
    const notices = async () =>
      (await getDb().prepare("SELECT * FROM membership_renewal_notices WHERE membership_id IN (?, ?) ORDER BY membership_id").all(early, late)) as Notice[];
    const [ne, nl] = await notices();
    expect(ne).toMatchObject({ membership_id: early, renews_on: addDays(today, 11), plan_id: sold.id, plan_version: changed.version, benefits: { ratePercent: 80 }, applies: true, terms_key: earlyMail.dedupe_key, status: "queued", sent_at: null, user_id: u.id });
    expect(nl).toMatchObject({ membership_id: late, renews_on: addDays(today, 4), benefits: { ratePercent: 80 }, applies: false, terms_key: lateMail.dedupe_key, status: "queued" });
    expect(ne.message_id).toBe(((await getDb().prepare("SELECT id FROM messages WHERE dedupe_key = ?").get(earlyMail.dedupe_key)) as { id: number }).id);
    // No address or name in the record: the account is its id.
    expect(JSON.stringify([ne, nl])).not.toContain(u.email);

    // The outbox sends the early one and gives up on the late one; the next look copies that, and the account says the change applies.
    await getDb().prepare("UPDATE messages SET status = 'sent', sent_at = datetime('now') WHERE dedupe_key = ?").run(earlyMail.dedupe_key);
    await getDb().prepare("UPDATE messages SET status = 'abandoned' WHERE dedupe_key = ?").run(lateMail.dedupe_key);
    await tellExpiring(new Date(), true);
    const [se, sl] = await notices();
    expect(se.status).toBe("sent");
    expect(se.sent_at).not.toBeNull();
    expect(sl).toMatchObject({ status: "not_sent", sent_at: null });
    expect(await outlook(early)).toMatchObject({ change: { outlook: "applies", sentOn: today } });
    expect(await outlook(late)).toMatchObject({ change: { outlook: "kept" } });
    // The second look wrote no more emails for the same terms.
    expect((await mails(u.email)).filter((m) => m.dedupe_key.startsWith("renewing:"))).toHaveLength(2);
    // The outbox forgets its emails after 90 days; the record stays.
    await getDb().prepare("DELETE FROM messages WHERE dedupe_key IN (?, ?)").run(earlyMail.dedupe_key, lateMail.dedupe_key);
    expect((await notices()).map((x) => [x.status, x.message_id, x.applies])).toEqual([["sent", null, true], ["not_sent", null, false]]);
  });

  it("records an email that says the plan is unchanged with no benefits and no outcome", async () => {
    const plan = await createPlan(venueId, { name: "Unchanged", months: 3, price: 130 });
    if (!plan.ok) throw new Error(plan.error);
    const p = (await planById(plan.plan.id))!;
    const u = await user("Unchanged");
    n++;
    const id = ((await getDb()
      .prepare(
        `INSERT INTO memberships (code, venue_id, holder_name, holder_phone, user_id, starts_on, expires_on, price, status, tier_id, plan_id, benefits, benefits_version, benefits_source, created_at)
         VALUES (?, ?, 'Mei Tan', ?, ?, ?, ?, 130, 'active', ?, ?, ?, ?, 'sold', datetime('now', '-80 days')) RETURNING id`
      )
      .get(`MB${n}U`, venueId, `6${String(n).padStart(7, "0")}`, u.id, addDays(today, -80), addDays(today, 9), p.id, p.id, JSON.stringify(benefitsOf(p)), p.version)) as { id: number }).id;
    await getDb()
      .prepare("INSERT INTO membership_subscriptions (venue_id, user_id, plan_id, provider, subscription_id, membership_id, status) VALUES (?, ?, ?, 'stripe', ?, ?, 'active')")
      .run(venueId, u.id, p.id, `sub_un_${n}`, id);
    await tellExpiring(new Date(), true);
    expect(await getDb().prepare("SELECT benefits, applies, terms_key FROM membership_renewal_notices WHERE membership_id = ?").get(id)).toEqual({
      benefits: null, applies: null, terms_key: `renewing:${id}:${addDays(today, 9)}:same`,
    });
  });
});
