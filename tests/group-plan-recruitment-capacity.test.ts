import { afterEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { createAdmin } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { occupantsOn } from "../src/lib/claims";
import { getDb } from "../src/lib/db";
import { createGroupPlan } from "../src/lib/group-plans";
import { requestRecruitmentApproval, RECRUITMENT_APPROVAL_READY } from "../src/lib/group-plan-recruitment-approval";
import { approveRecruitmentHold } from "../src/lib/group-plan-recruitment-capacity";
import { extendHolds, recruitmentPaymentWindow, releaseExpiredHolds, setHoldPolicy } from "../src/lib/holds";
import { disputesFor, markRefunded, paymentByBill, recordDispute, refundsOwed, savePaymentSettings, settleBill, startBookingPayment } from "../src/lib/payments";
import { documentFor } from "../src/lib/documents";
import { bookingTerms } from "../src/lib/booking-terms";
import { paymentsToCheck, reviewPayment, toMinor } from "../src/lib/payment-settlement";
import { region } from "../src/lib/region";
import { convertRecruitmentHold } from "../src/lib/group-plan-recruitment-checkout";
import { linkGroupBooking } from "../src/lib/group-plan-booking";
import { phoneNumber } from "../src/lib/phone-check";
import { RECRUITMENT_HOLDS_READY } from "../src/lib/recruitment-hold-policy";
import { setVenueRecruitmentHoldPolicy } from "../src/lib/venue-recruitment-hold-policy";
import { cancelBooking, closeVenueDay, createBooking, createCourt, createVenue, joinSlotWaitlist, reopenVenueDay, setPaymentStatus } from "../src/lib/store";
import { declineOrReleaseRecruitmentRequest, passOnRecruitmentReleases, withdrawRecruitmentRequest } from "../src/lib/group-plan-recruitment-release";
import { createOutage } from "../src/lib/outages";
import { setCourtParts } from "../src/lib/court-links";
import { addDays, todayISO } from "../src/lib/time";

let n = 0;
const db = () => getDb();

async function fixture(configured = true) {
  const i = ++n;
  const venue = await createVenue({ name: "Recruitment adapter venue " + i, area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
  if (!venue.ok) throw new Error(venue.error);
  const venueId = venue.venue.id;
  // The approved court is deliberately not the cheapest court.
  const cheap = await createCourt({ venueId, name: "Cheaper", sport: "badminton", offPeakRate: 10, peakRate: 15 });
  const court = await createCourt({ venueId, name: "Exact approved court", sport: "badminton", offPeakRate: 30, peakRate: 40 });
  if (!cheap.ok || !court.ok) throw new Error("courts");
  const user = await registerUser({ name: "Integrated host " + i, email: "capacity-host-" + i + "@example.my", phone: "017888" + String(i).padStart(4, "0"), password: "an example password" });
  if (!user.ok) throw new Error(user.error);
  await db().prepare("UPDATE users SET email_confirmed_at = now(), verified_phone = ? WHERE id = ?").run(phoneNumber(user.user.phone), user.user.id);
  const manager = await createAdmin({ name: "Integrated manager " + i, email: "capacity-manager-" + i + "@example.my", password: "manager-pass-1", venueId });
  if (!manager.ok) throw new Error(manager.error);
  // Synthetic sandbox settings; no gateway test or external call.
  if (configured) {
    const pay = await savePaymentSettings(venueId, { provider: "billplz", apiKey: "api-key-1234", collectionId: "col123",
      xSignatureKey: "signature-key-123456789", sandbox: true, enabled: true });
    expect(pay.ok).toBe(true);
    expect((await setHoldPolicy(venueId, { on: true })).ok).toBe(true);
  }
  expect(await setVenueRecruitmentHoldPolicy(venueId, { minutes: 60, maxActive: 1, resaleMinutes: 120 })).toBe(true);
  const date = addDays(todayISO(), 5);
  const planId = await createGroupPlan(user.user.id, {
    choices: { sport: "badminton", area: "Petaling Jaya", fromHour: 10, toHour: 16, minutes: 60, people: 4 },
    dates: [date, addDays(date, 1)],
  });
  await db().prepare(`UPDATE group_plans SET selected_option = 0, closed_at = now(),
    proposed_venue_id = ?, proposed_court_id = ?, proposed_start_min = 600 WHERE id = ?`).run(venueId, court.court.id, planId);
  const row = await db().prepare("SELECT recruitment_proposal_generation AS generation FROM group_plans WHERE id = ?").get(planId) as { generation: number };
  const q = await requestRecruitmentApproval(user.user.id, { planId, venueId, courtId: court.court.id, date,
    startMin: 600, endMin: 660, revision: 0, generation: row.generation, minutes: 30 });
  if (configured && !q.ok) throw new Error(q.reason);
  if (!configured) expect(q).toMatchObject({ ok: false, reason: "ineligible" });
  const terms = await bookingTerms(venueId, "badminton");
  if (!terms) throw new Error("Missing terms");
  return { venueId, court: court.court, cheap: cheap.court, manager: manager.admin, host: user.user.id, phone: user.user.phone, date, planId, requestId: q.ok ? q.requestId : 0, termsVersion: terms.version };
}
const approve = (f: Awaited<ReturnType<typeof fixture>>) => approveRecruitmentHold(f.manager, f.venueId, f.requestId);
const book = (f: Awaited<ReturnType<typeof fixture>>, courtId = f.court.id) => createBooking({
  courtId, date: f.date, start: 600, end: 660, name: "Other player", phone: "0128881234",
});

describe("integrated staged approval to real capacity", () => {
  it("creates exactly the approved court claim, despite a cheaper court, and no booking", async () => {
    expect(RECRUITMENT_APPROVAL_READY).toBe(false);
    expect(RECRUITMENT_HOLDS_READY).toBe(false);
    const f = await fixture();
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM claims WHERE court_id = ?").get(f.court.id)).toMatchObject({ n: 0 });
    expect(await approve(f)).toMatchObject({ ok: true, requestId: f.requestId });
    const source = await db().prepare("SELECT id, approval_request_id FROM group_plan_recruitment_holds WHERE plan_id = ?").get(f.planId) as { id: number; approval_request_id: number };
    expect(source.approval_request_id).toBe(f.requestId);
    const held = await occupantsOn([f.court, f.cheap], f.date, "Asia/Kuala_Lumpur");
    expect(held.get(f.court.id)).toMatchObject([{ kind: "recruitment", bookingId: null, span: { start: 600, end: 660 } }]);
    expect(held.get(f.cheap.id)).toEqual([]);
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ?").get(f.court.id)).toMatchObject({ n: 0 });
    expect(await book(f)).toMatchObject({ ok: false });
    expect(await book(f, f.cheap.id)).toMatchObject({ ok: true });
    expect(await approve(f)).toMatchObject({ ok: false, reason: "planUsed" });
    await expect(db().prepare("UPDATE group_plan_recruitment_holds SET approval_request_id = ? WHERE id = ?").run(2147483647, source.id))
      .rejects.toMatchObject({ code: "23503" });
  });
  it("refuses an actual competing booking without consuming the approval or cooldown", async () => {
    const f = await fixture();
    expect(await book(f)).toMatchObject({ ok: true });
    expect(await approve(f)).toMatchObject({ ok: false, reason: "ineligible" });
    expect(await db().prepare("SELECT approved_at FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId)).toMatchObject({ approved_at: null });
    expect(await db().prepare("SELECT last_granted_at FROM recruitment_grant_account_fences WHERE owner_id = ?").get(f.host)).toMatchObject({ last_granted_at: null });
    expect(await db().prepare("SELECT id FROM group_plan_recruitment_holds WHERE plan_id = ?").get(f.planId)).toBeUndefined();
  });
  it("never grants a recruitment hold if ordinary online pay-to-hold is unavailable", async () => {
    const f = await fixture(false);
    expect(f.requestId).toBe(0);
    expect(await db().prepare("SELECT id FROM group_plan_recruitment_requests WHERE plan_id = ?").get(f.planId)).toBeUndefined();
    expect(await db().prepare("SELECT id FROM group_plan_recruitment_holds WHERE plan_id = ?").get(f.planId)).toBeUndefined();
  });
  it("plan erasure removes the bound inventory but not the host cooldown", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    await db().prepare("DELETE FROM group_plans WHERE id = ?").run(f.planId);
    expect(await db().prepare("SELECT id FROM group_plan_recruitment_holds WHERE plan_id = ?").get(f.planId)).toBeUndefined();
    expect((await occupantsOn([f.court], f.date, "Asia/Kuala_Lumpur")).get(f.court.id)).toEqual([]);
    expect(await db().prepare("SELECT last_granted_at IS NOT NULL AS cooling FROM recruitment_grant_account_fences WHERE owner_id = ?").get(f.host)).toMatchObject({ cooling: true });
    expect(await book(f)).toMatchObject({ ok: true });
  });
  it("withdraws a private request without inventory or cooldown, and refuses unrelated accounts", async () => {
    const f = await fixture();
    const other = await fixture();
    expect(await withdrawRecruitmentRequest(other.host, f.requestId)).toMatchObject({ ok: false, reason: "notFound" });
    expect(await declineOrReleaseRecruitmentRequest(other.manager, f.venueId, f.requestId)).toMatchObject({ ok: false, reason: "notFound" });
    expect(await withdrawRecruitmentRequest(f.host, f.requestId)).toMatchObject({ ok: true, state: "withdrawn" });
    expect(await withdrawRecruitmentRequest(f.host, f.requestId)).toMatchObject({ ok: true, state: "alreadyEnded" });
    expect(await approve(f)).toMatchObject({ ok: false, reason: "stale" });
    expect(await db().prepare("SELECT request_close_reason, approved_at FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId))
      .toMatchObject({ request_close_reason: "host_withdrew", approved_at: null });
    expect(await db().prepare("SELECT last_granted_at FROM recruitment_grant_account_fences WHERE owner_id = ?").get(f.host)).toMatchObject({ last_granted_at: null });
    expect(await book(f)).toMatchObject({ ok: true });
  });

  it("declines pending requests and releases granted holds with fresh venue scope", async () => {
    const pending = await fixture();
    expect(await declineOrReleaseRecruitmentRequest(pending.manager, pending.venueId, pending.requestId)).toMatchObject({ ok: true, state: "declined" });
    expect(await approve(pending)).toMatchObject({ ok: false, reason: "stale" });
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    expect(await declineOrReleaseRecruitmentRequest(f.manager, f.venueId, f.requestId)).toMatchObject({ ok: true, state: "released" });
    expect(await db().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId)).toMatchObject({ release_reason: "venue_withdrew" });
    expect(await book(f)).toMatchObject({ ok: true });
  });

  it("releases capacity once, retaining the consumed plan and cooldown", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    const before = await db().prepare("SELECT last_granted_at FROM recruitment_grant_account_fences WHERE owner_id = ?").get(f.host);
    expect(await withdrawRecruitmentRequest(f.host, f.requestId)).toMatchObject({ ok: true, state: "released" });
    expect(await withdrawRecruitmentRequest(f.host, f.requestId)).toMatchObject({ ok: true, state: "alreadyEnded" });
    expect(await db().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId)).toMatchObject({ release_reason: "host_withdrew" });
    expect(await db().prepare("SELECT last_granted_at FROM recruitment_grant_account_fences WHERE owner_id = ?").get(f.host)).toEqual(before);
    expect(await approve(f)).toMatchObject({ ok: false, reason: "planUsed" });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM recruitment_freed_court_days WHERE court_id = ? AND slot_date = ?").get(f.court.id, f.date)).toMatchObject({ n: 1 });
    expect((await occupantsOn([f.court], f.date, "Asia/Kuala_Lumpur")).get(f.court.id)).toEqual([]);
    expect(await book(f)).toMatchObject({ ok: true });
  });

  it("hands a freed court to the existing waitlist without duplicating an offer", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    const queued = await joinSlotWaitlist({ courtId: f.court.id, date: f.date, start: 600, end: 660, name: "Waiter", phone: "0173332222" });
    if (!queued.ok) throw new Error("waitlist entry refused");
    expect(await withdrawRecruitmentRequest(f.host, f.requestId)).toMatchObject({ ok: true, state: "released" });
    await passOnRecruitmentReleases();
    const offered = await db().prepare("SELECT status, offer_token FROM waitlist WHERE id = ?").get(queued.entry.id);
    expect(offered).toMatchObject({ status: "offered", offer_token: expect.any(String) });
    await passOnRecruitmentReleases();
    expect(await db().prepare("SELECT status, offer_token FROM waitlist WHERE id = ?").get(queued.entry.id)).toEqual(offered);
    expect(await book(f)).toMatchObject({ ok: false });
  });

  it("a changed proposal releases the grant, including change back to the original time", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    await db().prepare("UPDATE group_plans SET proposed_start_min = 660 WHERE id = ?").run(f.planId);
    await db().prepare("UPDATE group_plans SET proposed_start_min = 600 WHERE id = ?").run(f.planId);
    expect(await db().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId)).toMatchObject({ release_reason: "proposal_changed" });
    expect(await approve(f)).toMatchObject({ ok: false, reason: "stale" });
    expect(await book(f)).toMatchObject({ ok: true });
  });

  it("venue closure or turning off ordinary pay-to-hold ends a grant", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    expect(await closeVenueDay(f.venueId, f.date)).toMatchObject({ ok: true });
    expect(await db().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId)).toMatchObject({ release_reason: "venue_unavailable" });
    expect(await book(f)).toMatchObject({ ok: false });
    expect(await reopenVenueDay(f.venueId, f.date)).toMatchObject({ ok: true });
    expect(await book(f)).toMatchObject({ ok: true });
    const g = await fixture();
    expect(await approve(g)).toMatchObject({ ok: true });
    expect(await setHoldPolicy(g.venueId, { on: false })).toMatchObject({ ok: true });
    expect(await db().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE id = ?").get(g.requestId)).toMatchObject({ release_reason: "venue_unavailable" });
    expect(await book(g)).toMatchObject({ ok: true });
  });

  it("court outage and topology change do not leave a provisional grant in the way", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    expect(await createOutage({ courtId: f.court.id, startsOn: f.date, endsOn: f.date, adminId: f.manager.id })).toMatchObject({ ok: true, cancelled: 0 });
    expect(await db().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId)).toMatchObject({ release_reason: "outage" });
    expect(await book(f)).toMatchObject({ ok: false });
    const g = await fixture();
    expect(await approve(g)).toMatchObject({ ok: true });
    expect(await setCourtParts(g.court.id, [g.cheap.id])).toMatchObject({ ok: true });
    expect(await db().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE id = ?").get(g.requestId)).toMatchObject({ release_reason: "court_changed" });
    expect(await book(g)).toMatchObject({ ok: true });
  });
});

describe("staged recruitment checkout conversion", () => {
  const checkout = (f: Awaited<ReturnType<typeof fixture>>, expectedTotalCents: number, owner = f.host) =>
    convertRecruitmentHold(owner, { planId: f.planId, requestId: f.requestId, expectedTotalCents, expectedTermsVersion: f.termsVersion, locale: "en" });
  // Discover the ordinary server-priced total through an explicit mismatch;
  // it must leave the original grant intact and not make a booking.
  async function acceptedPrice(f: Awaited<ReturnType<typeof fixture>>): Promise<number> {
    const result = await checkout(f, 1);
    if (result.ok || result.reason !== "priceChanged" || !result.currentTotalCents) throw new Error("Expected new price");
    return result.currentTotalCents;
  }

  it("rolls a price refusal back, then atomically swaps to the exact ordinary unpaid hold", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    const before = await db().prepare("SELECT last_granted_at FROM recruitment_grant_account_fences WHERE owner_id = ?").get(f.host);
    const cents = await acceptedPrice(f);
    expect(await db().prepare("SELECT released_at, converted_booking_id FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId))
      .toMatchObject({ released_at: null, converted_booking_id: null });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ?").get(f.court.id)).toMatchObject({ n: 0 });
    expect((await occupantsOn([f.court], f.date, "Asia/Kuala_Lumpur")).get(f.court.id)).toMatchObject([{ kind: "recruitment" }]);

    const result = await checkout(f, cents);
    if (!result.ok) throw new Error(result.reason);
    expect(result).toMatchObject({ state: "awaitingPayment", totalPrice: cents / 100, replayed: false, holdUntil: expect.any(String) });
    expect(await db().prepare("SELECT user_id, court_id, date, start_min, end_min, payment_status, hold_until, shares_paid::float AS shares, deposit_paid::float AS deposit FROM bookings WHERE id = ?").get(result.bookingId))
      .toMatchObject({ user_id: f.host, court_id: f.court.id, start_min: 600, end_min: 660, payment_status: "unpaid", hold_until: result.holdUntil, shares: 0, deposit: 0 });
    expect(await db().prepare("SELECT release_reason, converted_booking_id FROM group_plan_recruitment_requests WHERE id = ?").get(f.requestId))
      .toMatchObject({ release_reason: "converted", converted_booking_id: result.bookingId });
    expect(await db().prepare("SELECT last_granted_at FROM recruitment_grant_account_fences WHERE owner_id = ?").get(f.host)).toEqual(before);
    expect((await occupantsOn([f.court], f.date, "Asia/Kuala_Lumpur")).get(f.court.id)).toMatchObject([{ kind: "booking", bookingId: result.bookingId }]);
    // Neither the waitlist nor the group sees confirmation or a free court.
    expect(await db().prepare("SELECT court_id FROM recruitment_freed_court_days WHERE court_id = ? AND slot_date = ?").get(f.court.id, f.date)).toBeUndefined();
    expect(await db().prepare("SELECT payment_id FROM online_payment_bookings WHERE booking_id = ?").get(result.bookingId)).toBeUndefined();
    expect(await linkGroupBooking(f.planId, f.host)).toBe(false);
    expect(await book(f)).toMatchObject({ ok: false });
    expect(await checkout(f, cents)).toMatchObject({ bookingId: result.bookingId, holdUntil: result.holdUntil, replayed: true });
  });

  it("refuses another account, an unapproved request and a withdrawn grant", async () => {
    const f = await fixture();
    const other = await fixture();
    expect(await checkout(f, 3000, other.host)).toMatchObject({ ok: false, reason: "notFound" });
    expect(await checkout(f, 3000)).toMatchObject({ ok: false, reason: "inactive" });
    expect(await approve(f)).toMatchObject({ ok: true });
    expect(await withdrawRecruitmentRequest(f.host, f.requestId)).toMatchObject({ ok: true, state: "released" });
    expect(await checkout(f, 3000)).toMatchObject({ ok: false, reason: "inactive" });
    expect(await book(f)).toMatchObject({ ok: true });
  });

  it("rechecks the host's ordinary booking requirements without releasing the grant", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    await db().prepare("UPDATE users SET phone = '' WHERE id = ?").run(f.host);
    expect(await checkout(f, 3000)).toMatchObject({ ok: false, reason: "bookingRefused", refusal: { code: "PHONE_NEEDED" } });
    expect((await occupantsOn([f.court], f.date, "Asia/Kuala_Lumpur")).get(f.court.id)).toMatchObject([{ kind: "recruitment" }]);
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ?").get(f.court.id)).toMatchObject({ n: 0 });
  });

  it("two checkout submissions cannot create two bookings or restart the payment clock", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    const cents = await acceptedPrice(f);
    const [a, b] = await Promise.all([checkout(f, cents), checkout(f, cents)]);
    if (!a.ok || !b.ok) throw new Error("Expected original and replay");
    expect(a.bookingId).toBe(b.bookingId);
    expect(a.holdUntil).toBe(b.holdUntil);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ?").get(f.court.id)).toMatchObject({ n: 1 });
  });

  it("a direct terminal update cannot commit a conversion without the booking", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    await expect(db().prepare("UPDATE group_plan_recruitment_requests SET released_at = clock_timestamp(), release_reason = 'converted' WHERE id = ?").run(f.requestId))
      .rejects.toMatchObject({ code: "23514" });
    expect((await occupantsOn([f.court], f.date, "Asia/Kuala_Lumpur")).get(f.court.id)).toMatchObject([{ kind: "recruitment" }]);
    expect(await book(f)).toMatchObject({ ok: false });
  });

  it("retains the resale cutoff on the ordinary booking after plan erasure and caps payment extension", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    const result = await checkout(f, await acceptedPrice(f));
    if (!result.ok) throw new Error(result.reason);
    const before = await db().prepare("SELECT recruitment_resale_deadline FROM bookings WHERE id = ?").get(result.bookingId);
    expect(before).toMatchObject({ recruitment_resale_deadline: expect.any(String) });
    await db().prepare("DELETE FROM group_plans WHERE id = ?").run(f.planId);
    expect(await db().prepare("SELECT recruitment_resale_deadline FROM bookings WHERE id = ?").get(result.bookingId)).toEqual(before);
    // Synthetic near-cutoff clock: the one-time extension is capped even
    // when no recruitment record remains to look up.
    await db().prepare("UPDATE bookings SET recruitment_resale_deadline = datetime('now', '+10 minutes'), hold_until = datetime('now', '+5 minutes') WHERE id = ?").run(result.bookingId);
    await extendHolds([result.bookingId]);
    expect(await db().prepare("SELECT hold_until = recruitment_resale_deadline AS capped, hold_extended FROM bookings WHERE id = ?").get(result.bookingId)).toMatchObject({ capped: true, hold_extended: 1 });
    expect(await recruitmentPaymentWindow([result.bookingId])).toBe("reuseOnly");
    expect(await book(f)).toMatchObject({ ok: false });
  });

  it("ordinary unpaid expiry frees a converted booking without ever renewing the grant", async () => {
    const f = await fixture();
    expect(await approve(f)).toMatchObject({ ok: true });
    const cents = await acceptedPrice(f);
    const r = await checkout(f, cents);
    if (!r.ok) throw new Error(r.reason);
    await db().prepare("UPDATE bookings SET hold_until = datetime('now', '-1 minute') WHERE id = ?").run(r.bookingId);
    expect(await recruitmentPaymentWindow([r.bookingId])).toBe("expired");
    await releaseExpiredHolds();
    expect(await db().prepare("SELECT status, released_unpaid FROM bookings WHERE id = ?").get(r.bookingId)).toMatchObject({ status: "cancelled", released_unpaid: 1 });
    expect(await checkout(f, cents)).toMatchObject({ ok: true, state: "ended", bookingId: r.bookingId, replayed: true });
    expect(await approve(f)).toMatchObject({ ok: false, reason: "planUsed" });
    expect(await book(f)).toMatchObject({ ok: true });
  });
});

describe("staged recruitment payment lifecycle through the ordinary booking pipeline", () => {
  let billNumber = 0;
  afterEach(() => { vi.unstubAllGlobals(); });

  async function converted(depositPercent: number | null = null) {
    const f = await fixture();
    expect((await setHoldPolicy(f.venueId, { on: true, minutes: 60, depositPercent })).ok).toBe(true);
    expect(await approve(f)).toMatchObject({ ok: true });
    const currentTerms = await bookingTerms(f.venueId, "badminton");
    if (!currentTerms) throw new Error("Missing terms");
    const convert = (expectedTotalCents: number) => convertRecruitmentHold(f.host, {
      planId: f.planId, requestId: f.requestId, expectedTotalCents, expectedTermsVersion: currentTerms.version, locale: "en",
    });
    const quote = await convert(1);
    if (quote.ok || quote.reason !== "priceChanged" || !quote.currentTotalCents) throw new Error("Expected quote");
    const r = await convert(quote.currentTotalCents);
    if (!r.ok) throw new Error(r.reason);
    // No live calls; an ordinary synthetic Billplz page is created by the gateway adapter.
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (!String(url).includes("billplz-sandbox.com/api/v3/bills")) throw new Error("Unexpected outbound test call");
      const id = "recruitment-lifecycle-" + ++billNumber;
      return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
    }));
    const open = async (deposit = false) => {
      const page = await startBookingPayment({ codes: [r.code], phone: f.phone, deposit });
      if (!page.ok) throw new Error(page.error);
      const row = await db().prepare("SELECT id, bill_id, recruitment_checkout FROM online_payments WHERE url = ?").get(page.url) as { id: number; bill_id: string; recruitment_checkout: number };
      expect(row.recruitment_checkout).toBe(1);
      const report = { billId: row.bill_id, paid: true, paidAt: null, billedMinor: toMinor(page.amount), receivedMinor: toMinor(page.amount), currency: region().currency.code };
      return { ...page, id: row.id, report };
    };
    const booking = () => db().prepare("SELECT status, payment_status, hold_until, released_unpaid, deposit_paid::float AS deposit_paid, shares_paid::float AS shares_paid FROM bookings WHERE id = ?").get(r.bookingId);
    return { f, r, open, booking, replay: () => convert(Math.round(r.totalPrice * 100)) };
  }

  it("requires verified amounts, settles duplicate concurrent observations once, clears hold and permits plan linkage", async () => {
    const { f, r, open, booking, replay } = await converted();
    const p = await open();
    const before = await booking();
    expect((await settleBill({ billId: p.report.billId, paid: true, paidAt: null }))?.payment.status).toBe("pending");
    expect((await settleBill({ ...p.report, unconfirmed: true }))?.payment.status).toBe("pending");
    expect(await booking()).toEqual(before);
    expect(await linkGroupBooking(f.planId, f.host)).toBe(false);
    const [a, b] = await Promise.all([settleBill(p.report), settleBill(p.report)]);
    expect((a?.newlyPaid.length ?? 0) + (b?.newlyPaid.length ?? 0)).toBe(1);
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
    expect(await replay()).toMatchObject({ ok: true, state: "standing", bookingId: r.bookingId });
    expect(await linkGroupBooking(f.planId, f.host)).toBe(true);
    expect(await refundsOwed(f.venueId)).toEqual([]);
  });

  it("holds mismatched, missing or foreign-currency evidence for review without inventing a refund", async () => {
    const { f, r, open, booking } = await converted();
    const p = await open();
    const before = await booking();
    const invalid = [
      { ...p.report, mismatch: "unverified" as const, billedMinor: null, receivedMinor: null },
      { ...p.report, mismatch: "collection" as const },
      { ...p.report, currency: region().currency.code === "MYR" ? "SGD" : "MYR" },
      { ...p.report, receivedMinor: -1 },
    ];
    for (const report of invalid) {
      expect((await settleBill(report))?.payment).toMatchObject({ status: "pending", refundOwed: 0, amount: p.amount, recruitmentCheckout: true });
      expect(await booking()).toEqual(before);
    }
    expect(await db().prepare("SELECT received_amount, refund_due::float AS refund_due FROM online_payments WHERE id = ?").get(p.id)).toMatchObject({ received_amount: null, refund_due: 0 });
    expect(await refundsOwed(f.venueId)).toEqual([]);
    expect(await paymentsToCheck(f.venueId, id => id)).toMatchObject([{ id: p.id, evidencePending: true, refundOwed: 0 }]);
    expect(await reviewPayment(p.id, f.venueId, f.manager, null)).toMatchObject({ ok: false, status: 409 });
    expect(await startBookingPayment({ codes: [r.code], phone: f.phone })).toMatchObject({ ok: false, status: 409 });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM online_payments WHERE venue_id = ?").get(f.venueId)).toMatchObject({ n: 1 });
    // Reliable later evidence settles exactly once and clears the evidence-only check.
    await settleBill(p.report);
    await settleBill(p.report);
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
    expect(await paymentsToCheck(f.venueId, id => id)).toEqual([]);
    expect(await refundsOwed(f.venueId)).toEqual([]);
    // A later contradictory report never changes recorded funds or booking.
    await settleBill({ ...p.report, receivedMinor: p.report.receivedMinor - 1 });
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
    expect(await refundsOwed(f.venueId)).toEqual([]);
    expect(await paymentsToCheck(f.venueId, id => id)).toMatchObject([{ id: p.id, issue: "short_after_settled", refundOwed: 0 }]);
  });

  it("allows a short gateway-creation retry without renewing a converted hold or exceeding resale cutoff", async () => {
    const { f, r, open } = await converted();
    await db().prepare("UPDATE bookings SET hold_until = datetime('now', '+5 minutes') WHERE id = ?").run(r.bookingId);
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new Error("transient gateway failure"));
    expect(await startBookingPayment({ codes: [r.code], phone: f.phone })).toMatchObject({ ok: false, status: 502 });
    const extended = await db().prepare("SELECT hold_until, hold_extended, hold_until <= recruitment_resale_deadline AS capped FROM bookings WHERE id = ?").get(r.bookingId);
    expect(extended).toMatchObject({ hold_extended: 1, capped: true });
    expect(await recruitmentPaymentWindow([r.bookingId])).toBe("normal");
    const next = await open();
    expect(next.reused).toBe(false);
    expect(await db().prepare("SELECT hold_until, hold_extended, hold_until <= recruitment_resale_deadline AS capped FROM bookings WHERE id = ?").get(r.bookingId)).toEqual(extended);
    expect((await open()).reused).toBe(true);
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM online_payments WHERE venue_id = ?").get(f.venueId)).toMatchObject({ n: 1 });
  });

  it("fences simultaneous full/deposit page openings and reuses only the exact existing converted page", async () => {
    const { f, r, open } = await converted(50);
    const gateway = vi.mocked(globalThis.fetch);
    let enter!: () => void;
    let finish!: (response: Response) => void;
    const started = new Promise<void>(resolve => { enter = resolve; });
    const delayed = new Promise<Response>(resolve => { finish = resolve; });
    gateway.mockImplementationOnce(async () => { enter(); return delayed; });
    const original = startBookingPayment({ codes: [r.code], phone: f.phone, deposit: true });
    await started;
    try {
      expect(await startBookingPayment({ codes: [r.code], phone: f.phone, deposit: true })).toMatchObject({ ok: false, status: 409 });
      expect(await startBookingPayment({ codes: [r.code], phone: f.phone })).toMatchObject({ ok: false, status: 409 });
      expect(gateway).toHaveBeenCalledTimes(1);
    } finally {
      const id = "recruitment-concurrent-" + ++billNumber;
      finish(Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` }));
    }
    const first = await original;
    expect(first).toMatchObject({ ok: true, deposit: true, reused: false });
    const reused = await open(true);
    expect(reused).toMatchObject({ reused: true, deposit: true });
    expect(first.ok && reused.url === first.url).toBe(true);
    expect(await startBookingPayment({ codes: [r.code], phone: f.phone })).toMatchObject({ ok: false, status: 409 });
    expect(gateway).toHaveBeenCalledTimes(1);
    await settleBill(reused.report);
    const balance = await open();
    expect(balance.amount).toBeCloseTo(r.totalPrice - reused.amount, 2);
    expect(gateway).toHaveBeenCalledTimes(2);
  });

  it("records a stale provider-created page without issuing it and refunds it if paid", async () => {
    const { f, r, open, booking } = await converted();
    const gateway = vi.mocked(globalThis.fetch);
    let enter!: () => void;
    let finish!: (response: Response) => void;
    const started = new Promise<void>(resolve => { enter = resolve; });
    const delayed = new Promise<Response>(resolve => { finish = resolve; });
    gateway.mockImplementationOnce(async () => { enter(); return delayed; });
    const original = startBookingPayment({ codes: [r.code], phone: f.phone });
    await started;
    const staleId = "recruitment-fenced-" + ++billNumber;
    let newer: Awaited<ReturnType<typeof open>> | undefined;
    try {
      await db().prepare("UPDATE recruitment_checkout_openings SET lease_until = clock_timestamp() - interval '1 second' WHERE booking_id = ?").run(r.bookingId);
      newer = await open();
    } finally {
      finish(Response.json({ id: staleId, url: `https://www.billplz-sandbox.com/bills/${staleId}` }));
    }
    expect(await original).toMatchObject({ ok: false, status: 409 });
    const stale = await db().prepare("SELECT id, page_closed_at FROM online_payments WHERE bill_id = ?").get(staleId) as { id: number; page_closed_at: string | null };
    expect(stale.page_closed_at).not.toBeNull();
    expect((await open()).id).toBe(newer?.id);
    const before = await booking();
    if (!newer) throw new Error("Replacement page missing");
    await settleBill({ ...newer.report, billId: staleId });
    expect(await booking()).toEqual(before);
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: stale.id, refundOwed: newer.amount }]);
    expect((await settleBill(newer.report))?.newlyPaid.map((b) => b.id)).toEqual([r.bookingId]);
  });

  it("does not open or reveal a converted checkout with another phone or storefront scope", async () => {
    const { f, r, open } = await converted();
    const input = { codes: [r.code], phone: f.phone };
    expect(await startBookingPayment({ ...input, phone: "0128881234" })).toMatchObject({ ok: false, status: 404 });
    expect(await startBookingPayment({ ...input, venueScope: [f.venueId + 100000] })).toMatchObject({ ok: false, status: 404 });
    expect(await startBookingPayment({ ...input, venueScope: [] })).toMatchObject({ ok: false, status: 404 });
    expect(vi.mocked(globalThis.fetch)).not.toHaveBeenCalled();
    const page = await open();
    expect(await startBookingPayment({ ...input, venueScope: [f.venueId + 100000] })).toMatchObject({ ok: false, status: 404 });
    expect(await startBookingPayment({ ...input, venueScope: [f.venueId] })).toMatchObject({ ok: true, reused: true, url: page.url });
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1);
  });

  it("stands a live converted booking at the counter only with the right venue, method and amount", async () => {
    const { f, r, booking, replay } = await converted();
    const cents = toMinor(r.totalPrice);
    const take = (amount = cents, scope = f.venueId) => setPaymentStatus(r.code, true, "cash", "manager", f.manager, scope, amount);
    const before = await booking();
    expect(await take(cents, f.venueId + 100000)).toMatchObject({ ok: false });
    expect(await setPaymentStatus(r.code, true, null, "manager", f.manager, f.venueId, cents)).toMatchObject({ ok: false });
    expect(await setPaymentStatus(r.code, true, "cash", "manager", f.manager, f.venueId)).toMatchObject({ ok: false });
    expect(await take(cents - 1)).toMatchObject({ ok: false });
    expect(await booking()).toEqual(before);
    expect(await take()).toMatchObject({ ok: true, confirmedHoldLocale: "en", counterAmount: r.totalPrice, booking: { paymentStatus: "paid", holdUntil: null, paidVia: "cash" } });
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
    expect(await replay()).toMatchObject({ ok: true, state: "standing" });
    expect(await linkGroupBooking(f.planId, f.host)).toBe(true);
    expect(await take()).toMatchObject({ ok: false });
    expect(await startBookingPayment({ codes: [r.code], phone: f.phone })).toMatchObject({ ok: false, status: 409 });
    expect(await setPaymentStatus(r.code, false, null, "manager", f.manager, f.venueId)).toMatchObject({ ok: false });
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
  });

  it("refuses a counter payment on an expired converted hold before the sweep can release it", async () => {
    const { f, r, booking } = await converted();
    await db().prepare("UPDATE bookings SET hold_until = datetime('now', '-1 minute') WHERE id = ?").run(r.bookingId);
    expect(await setPaymentStatus(r.code, true, "cash", "manager", f.manager, f.venueId, toMinor(r.totalPrice))).toMatchObject({ ok: false });
    expect(await booking()).toMatchObject({ status: "confirmed", payment_status: "unpaid" });
    await releaseExpiredHolds();
    expect(await booking()).toMatchObject({ status: "cancelled", released_unpaid: 1 });
    expect(await book(f)).toMatchObject({ ok: true });
  });

  it("blocks a desk payment while a gateway creation is in flight and records the late unissued response after the desk wins", async () => {
    const { f, r, booking } = await converted();
    let enter!: () => void;
    let finish!: (response: Response) => void;
    const started = new Promise<void>(resolve => { enter = resolve; });
    const delayed = new Promise<Response>(resolve => { finish = resolve; });
    vi.mocked(globalThis.fetch).mockImplementationOnce(async () => { enter(); return delayed; });
    const page = startBookingPayment({ codes: [r.code], phone: f.phone });
    const take = () => setPaymentStatus(r.code, true, "cash", "manager", f.manager, f.venueId, toMinor(r.totalPrice));
    await started;
    const id = "recruitment-counter-winner-" + ++billNumber;
    try {
      expect(await take()).toMatchObject({ ok: false });
      await db().prepare("UPDATE recruitment_checkout_openings SET lease_until = clock_timestamp() - interval '1 second' WHERE booking_id = ?").run(r.bookingId);
      expect(await take()).toMatchObject({ ok: true });
    } finally {
      finish(Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` }));
    }
    expect(await page).toMatchObject({ ok: false, status: 409 });
    await settleBill({ billId: id, paid: true, paidAt: null, billedMinor: toMinor(r.totalPrice), receivedMinor: toMinor(r.totalPrice), currency: region().currency.code });
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null, shares_paid: 0, deposit_paid: 0 });
    expect(await refundsOwed(f.venueId)).toMatchObject([{ billId: id, refundOwed: r.totalPrice }]);
  });

  it("protects desk staff from a deposit changing the balance and never applies a retired online balance page", async () => {
    const { f, r, open, booking } = await converted(50);
    const deposit = await open(true);
    const take = (cents: number) => setPaymentStatus(r.code, true, "cash", "manager", f.manager, f.venueId, cents);
    expect(await take(toMinor(r.totalPrice))).toMatchObject({ ok: false });
    await settleBill(deposit.report);
    // The old, full-price counter intent is now stale even though the booking still says unpaid.
    expect(await take(toMinor(r.totalPrice))).toMatchObject({ ok: false });
    const balance = await open();
    expect(await take(toMinor(balance.amount))).toMatchObject({ ok: false });
    // A known older bill can remain payable in Billplz; retire it locally before the desk takes the correct balance.
    await db().prepare("UPDATE online_payments SET created_at = datetime('now', '-25 hours') WHERE id = ?").run(balance.id);
    expect(await take(toMinor(balance.amount))).toMatchObject({ ok: true, counterAmount: balance.amount });
    expect(await db().prepare("SELECT page_closed_at FROM online_payments WHERE id = ?").get(balance.id)).not.toMatchObject({ page_closed_at: null });
    // A valid deposit still stands the booking, so the ordinary manager correction of the balance is safe.
    expect(await setPaymentStatus(r.code, false, null, "manager", f.manager, f.venueId)).toMatchObject({ ok: true });
    const before = await booking();
    await settleBill(balance.report);
    await settleBill(balance.report);
    expect(await booking()).toEqual(before);
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: balance.id, refundOwed: balance.amount }]);
    expect(await booking()).toMatchObject({ payment_status: "unpaid", hold_until: null, deposit_paid: deposit.amount, shares_paid: deposit.amount });
    const fresh = await open();
    expect(fresh.id).not.toBe(balance.id);
    await settleBill(fresh.report);
    expect(await booking()).toMatchObject({ payment_status: "paid" });
  });

  it("does not collect a counter balance while an old online payment still needs evidence reconciliation", async () => {
    const { f, r, open, booking } = await converted(50);
    const deposit = await open(true);
    await settleBill(deposit.report);
    const balance = await open();
    await settleBill({ ...balance.report, mismatch: "collection" });
    await db().prepare("UPDATE online_payments SET created_at = datetime('now', '-25 hours') WHERE id = ?").run(balance.id);
    const before = await booking();
    expect(await setPaymentStatus(r.code, true, "cash", "manager", f.manager, f.venueId, toMinor(balance.amount))).toMatchObject({ ok: false });
    expect(await booking()).toEqual(before);
  });

  // Synthetic direct service observations: Stripe's signed event adapter supplies
  // the same verified currency and minor units. No actual provider is contacted.
  const dispute = (billId: string, amountMinor: number, outcome: "lost" | "won" | null = "lost", disputeId = "converted-dispute-" + billId) =>
    ({ disputeId, paymentRef: "synthetic-" + billId, amountMinor, currency: region().currency.code,
      reason: "duplicate", status: outcome ?? "needs_response", dueBy: null, outcome });

  it("does not reverse a real online booking on a duplicate-page chargeback, even after conflicting repeats", async () => {
    const { f, open, booking } = await converted();
    const real = await open();
    await db().prepare("UPDATE online_payments SET created_at = datetime('now', '-26 minutes') WHERE id = ?").run(real.id);
    const duplicate = await open();
    await settleBill(real.report);
    await settleBill(duplicate.report);
    const allocation = () => db().prepare("SELECT recruitment_applied_amount::float AS applied FROM online_payments WHERE id = ?").get(duplicate.id);
    expect(await allocation()).toMatchObject({ applied: 0 });
    const before = await booking();
    const opened = dispute(duplicate.report.billId, toMinor(duplicate.amount), null);
    await recordDispute("billplz", duplicate.report.billId, opened);
    expect((await markRefunded(duplicate.id, f.venueId)).ok).toBe(false);
    const closed = { ...opened, outcome: "lost" as const, status: "lost" };
    await Promise.all([recordDispute("billplz", duplicate.report.billId, closed), recordDispute("billplz", duplicate.report.billId, closed)]);
    expect(await booking()).toEqual(before);
    expect(await paymentByBill(duplicate.report.billId)).toMatchObject({ refundOwed: 0, refunded: duplicate.amount });
    expect(await disputesFor(f.venueId)).toMatchObject([{ outcome: "lost", recruitmentReconciledAmount: duplicate.amount, recruitmentAmountVerified: true }]);
    // A stale open event and wrong-payment identity cannot rewrite the decision.
    await recordDispute("billplz", duplicate.report.billId, opened);
    expect(await recordDispute("billplz", real.report.billId, closed)).toBeNull();
    await recordDispute("billplz", duplicate.report.billId, { ...closed, outcome: "won", status: "won" });
    await recordDispute("billplz", duplicate.report.billId, closed);
    expect(await disputesFor(f.venueId)).toMatchObject([{ outcome: "lost", recruitmentReview: true, recruitmentReconciledAmount: duplicate.amount }]);
    expect(await booking()).toEqual(before);
    expect(await paymentByBill(real.report.billId)).toMatchObject({ refundOwed: 0, refunded: 0 });
  });

  it("reconciles a chargeback for only the excess without crediting the actual deposit sale", async () => {
    const { f, open, booking } = await converted(50);
    const p = await open(true);
    const excess = 5;
    await settleBill({ ...p.report, receivedMinor: p.report.receivedMinor + toMinor(excess) });
    const receipt = await documentFor("payment:" + p.id);
    if (!receipt) throw new Error("Missing receipt");
    const before = await booking();
    await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(excess)));
    expect(await booking()).toEqual(before);
    expect(await paymentByBill(p.report.billId)).toMatchObject({ refundOwed: 0, refunded: excess });
    expect(await documentFor("credit:" + receipt.id)).toBeNull();
    expect(await disputesFor(f.venueId)).toMatchObject([{ recruitmentReconciledAmount: excess }]);
  });

  it("reverses only the exact whole online payment, credits its sale and never reinstates the provisional hold", async () => {
    const { f, r, open, booking } = await converted();
    const original = await open();
    await settleBill(original.report);
    expect(await db().prepare("SELECT recruitment_full_payment_id FROM bookings WHERE id = ?").get(r.bookingId)).toMatchObject({ recruitment_full_payment_id: original.id });
    const event = dispute(original.report.billId, toMinor(original.amount));
    await recordDispute("billplz", original.report.billId, event);
    await recordDispute("billplz", original.report.billId, event);
    expect(await booking()).toMatchObject({ status: "confirmed", payment_status: "unpaid", hold_until: null, shares_paid: 0 });
    const receipt = await documentFor(`booking-paid:${r.bookingId}:${original.id}`);
    expect(receipt?.total).toBe(original.amount);
    expect(await documentFor("credit:" + receipt?.id)).toMatchObject({ total: original.amount });
    expect(await paymentByBill(original.report.billId)).toMatchObject({ refundOwed: 0, refunded: original.amount });
    expect(await disputesFor(f.venueId)).toMatchObject([{ recruitmentReconciledAmount: original.amount }]);
    const replacement = await open();
    await settleBill(replacement.report);
    await recordDispute("billplz", original.report.billId, event);
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
  });

  it("reverses an exact lost deposit when no balance or other contribution has been paid", async () => {
    const { r, open, booking } = await converted(50);
    const p = await open(true);
    await settleBill(p.report);
    expect(await db().prepare("SELECT recruitment_deposit_payment_id FROM bookings WHERE id = ?").get(r.bookingId)).toMatchObject({ recruitment_deposit_payment_id: p.id });
    const receipt = await documentFor("payment:" + p.id);
    if (!receipt) throw new Error("Missing deposit receipt");
    await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(p.amount)));
    expect(await booking()).toMatchObject({ status: "confirmed", payment_status: "unpaid", hold_until: null, deposit_paid: 0, shares_paid: 0 });
    expect(await paymentByBill(p.report.billId)).toMatchObject({ refundOwed: 0, refunded: p.amount });
    expect(await documentFor("credit:" + receipt.id)).toMatchObject({ total: p.amount });
  });

  it("holds partial applied or foreign-currency loss for reconciliation rather than collecting or refunding blindly", async () => {
    const { f, r, open, booking } = await converted(50);
    const p = await open(true);
    await settleBill(p.report);
    const before = await booking();
    await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(1)));
    expect(await booking()).toEqual(before);
    expect(await paymentByBill(p.report.billId)).toMatchObject({ refundOwed: 0, refunded: 0, recruitmentDisputeBlocked: true });
    expect(await disputesFor(f.venueId)).toMatchObject([{ outcome: "lost", recruitmentReview: true, recruitmentReconciledAmount: 0 }]);
    expect(await startBookingPayment({ codes: [r.code], phone: f.phone })).toMatchObject({ ok: false, status: 409 });
    expect(await setPaymentStatus(r.code, true, "cash", "manager", f.manager, f.venueId, toMinor(r.totalPrice - p.amount))).toMatchObject({ ok: false });
    const second = dispute(p.report.billId, toMinor(3), "lost", "foreign-" + p.report.billId);
    await recordDispute("billplz", p.report.billId, { ...second, currency: region().currency.code === "MYR" ? "SGD" : "MYR" });
    expect(await disputesFor(f.venueId)).toEqual(expect.arrayContaining([expect.objectContaining({ recruitmentReview: true, recruitmentAmountVerified: false, recruitmentReconciledAmount: 0 })]));
    expect(await booking()).toEqual(before);
  });

  it("does not infer received funds on a lost dispute delivered before payment settlement", async () => {
    const { f, open, booking } = await converted();
    const p = await open();
    const before = await booking();
    await recordDispute("billplz", p.report.billId, dispute(p.report.billId, toMinor(p.amount)));
    expect(await booking()).toEqual(before);
    expect(await paymentByBill(p.report.billId)).toMatchObject({ status: "pending", refundOwed: 0, refunded: 0, recruitmentDisputeBlocked: true });
    await settleBill(p.report);
    expect(await booking()).toEqual(before);
    expect(await paymentByBill(p.report.billId)).toMatchObject({ status: "paid", refundOwed: p.amount, refunded: 0, recruitmentDisputeBlocked: true });
    expect((await markRefunded(p.id, f.venueId)).ok).toBe(false);
    expect(await disputesFor(f.venueId)).toMatchObject([{ recruitmentReview: true }]);
  });

  it("owes a late payment back once and releases the court without reviving the grant", async () => {
    const { f, r, open, booking, replay } = await converted();
    const p = await open();
    await db().prepare("UPDATE bookings SET hold_until = datetime('now', '-1 minute') WHERE id = ?").run(r.bookingId);
    expect((await settleBill(p.report))?.newlyPaid).toEqual([]);
    await settleBill(p.report);
    expect(await booking()).toMatchObject({ status: "cancelled", released_unpaid: 1 });
    expect(await replay()).toMatchObject({ ok: true, state: "ended", bookingId: r.bookingId });
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: p.id, refundOwed: p.amount, settlementIssue: "hold_lapsed" }]);
    expect(await book(f)).toMatchObject({ ok: true });
    expect((await markRefunded(p.id, f.venueId + 100000)).ok).toBe(false);
    expect((await markRefunded(p.id, f.venueId)).ok).toBe(true);
    expect((await markRefunded(p.id, f.venueId)).ok).toBe(false);
    expect(await refundsOwed(f.venueId)).toEqual([]);
  });

  it("honors an on-time gateway timestamp while the booking has not yet been released", async () => {
    const { r, open, booking } = await converted();
    const p = await open();
    await db().prepare("UPDATE online_payments SET created_at = datetime('now', '-20 minutes') WHERE id = ?").run(p.id);
    await db().prepare("UPDATE bookings SET hold_until = datetime('now', '-5 minutes') WHERE id = ?").run(r.bookingId);
    const paidAt = new Date(Date.now() - 10 * 60_000).toISOString();
    expect((await settleBill({ ...p.report, paidAt }))?.newlyPaid).toHaveLength(1);
    expect(await booking()).toMatchObject({ status: "confirmed", payment_status: "paid", hold_until: null });
  });

  it("never revives a released booking even when the provider timestamp was on time", async () => {
    const { f, r, open, booking } = await converted();
    const p = await open();
    await db().prepare("UPDATE online_payments SET created_at = datetime('now', '-20 minutes') WHERE id = ?").run(p.id);
    await db().prepare("UPDATE bookings SET hold_until = datetime('now', '-5 minutes') WHERE id = ?").run(r.bookingId);
    await releaseExpiredHolds();
    expect(await book(f)).toMatchObject({ ok: true });
    const paidAt = new Date(Date.now() - 10 * 60_000).toISOString();
    expect((await settleBill({ ...p.report, paidAt }))?.newlyPaid).toEqual([]);
    expect(await booking()).toMatchObject({ status: "cancelled", released_unpaid: 1 });
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: p.id, refundOwed: p.amount }]);
  });

  it("keeps only the required deposit, records excess atomically and does not credit a valid deposit receipt when excess is refunded", async () => {
    const { f, r, open, booking, replay } = await converted(50);
    const p = await open(true);
    expect(p.deposit).toBe(true);
    expect(p.amount).toBe(Math.round(r.totalPrice * 50) / 100);
    const report = { ...p.report, receivedMinor: p.report.receivedMinor + toMinor(5) };
    await settleBill(report);
    await settleBill(report);
    expect(await booking()).toMatchObject({ status: "confirmed", payment_status: "unpaid", hold_until: null, deposit_paid: p.amount, shares_paid: p.amount });
    expect(await replay()).toMatchObject({ ok: true, state: "standing" });
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: p.id, amount: p.amount + 5, billedAmount: p.amount, refundOwed: 5, settlementIssue: "overpaid" }]);
    const receipt = await documentFor("payment:" + p.id);
    expect(receipt?.total).toBe(p.amount);
    expect((await markRefunded(p.id, f.venueId)).ok).toBe(true);
    expect(await documentFor("credit:" + receipt?.id)).toBeNull();
    expect(await refundsOwed(f.venueId)).toEqual([]);
    const balance = await open();
    expect(balance.amount).toBeCloseTo(r.totalPrice - p.amount, 2);
    await settleBill(balance.report);
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
  });

  it("does not stand a booking on an underpayment and accepts a later correct page without double counting", async () => {
    const { f, open, booking } = await converted();
    const p = await open();
    const short = { ...p.report, receivedMinor: p.report.receivedMinor - toMinor(1) };
    const before = await booking();
    await settleBill(short);
    await settleBill(short);
    expect(await booking()).toEqual(before);
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: p.id, refundOwed: p.amount - 1, settlementIssue: "underpaid" }]);
    const next = await open();
    expect(next.id).not.toBe(p.id);
    await settleBill(next.report);
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
  });

  it("owes a second distinct paid page in full, including an excess, without counting it on the booking", async () => {
    const { f, open, booking } = await converted();
    const a = await open();
    await db().prepare("UPDATE online_payments SET created_at = datetime('now', '-26 minutes') WHERE id = ?").run(a.id);
    const b = await open();
    expect(b.id).not.toBe(a.id);
    await settleBill(a.report);
    expect((await settleBill({ ...b.report, receivedMinor: b.report.receivedMinor + toMinor(3) }))?.newlyPaid).toEqual([]);
    expect(await booking()).toMatchObject({ payment_status: "paid", hold_until: null });
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: b.id, refundOwed: b.amount + 3, recruitmentCheckout: true }]);
  });

  it("keeps an applied deposit refund separate from excess and credits the sale only on ordinary cancellation", async () => {
    const { f, r, open, booking } = await converted(50);
    const p = await open(true);
    await settleBill({ ...p.report, receivedMinor: p.report.receivedMinor + toMinor(5) });
    const receipt = await documentFor("payment:" + p.id);
    if (!receipt) throw new Error("Missing deposit receipt");
    expect((await markRefunded(p.id, f.venueId)).ok).toBe(true);
    expect(await cancelBooking(r.code, f.phone)).toMatchObject({ ok: true });
    expect(await booking()).toMatchObject({ status: "cancelled" });
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: p.id, refundOwed: p.amount }]);
    expect(await db().prepare("SELECT COALESCE(SUM(total), 0)::float AS total FROM receipts WHERE credits_id = ?").get(receipt.id))
      .toMatchObject({ total: p.amount });
    expect((await markRefunded(p.id, f.venueId)).ok).toBe(true);
    expect(await db().prepare("SELECT COALESCE(SUM(total), 0)::float AS total FROM receipts WHERE credits_id = ?").get(receipt.id))
      .toMatchObject({ total: p.amount });
  });

  it("refuses to mix a converted booking with another court in the same payment page", async () => {
    const { f, r } = await converted();
    const other = await createBooking({ courtId: f.cheap.id, date: f.date, start: 600, end: 660, name: "Same host", phone: f.phone });
    if (!other.ok) throw new Error(other.error);
    expect(await startBookingPayment({ codes: [r.code, other.booking.code], phone: f.phone })).toMatchObject({ ok: false, status: 409 });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM online_payments WHERE venue_id = ?").get(f.venueId)).toMatchObject({ n: 0 });
  });

  it("preserves the payment marker when a booking link is erased and owes all money back", async () => {
    const { f, open, booking } = await converted();
    const p = await open();
    await db().prepare("DELETE FROM online_payment_bookings WHERE payment_id = ?").run(p.id);
    const before = await booking();
    expect((await settleBill({ ...p.report, receivedMinor: p.report.receivedMinor + toMinor(2) }))?.newlyPaid).toEqual([]);
    expect(await booking()).toEqual(before);
    expect(await refundsOwed(f.venueId)).toMatchObject([{ id: p.id, refundOwed: p.amount + 2, bookingCodes: [], recruitmentCheckout: true }]);
  });
});
