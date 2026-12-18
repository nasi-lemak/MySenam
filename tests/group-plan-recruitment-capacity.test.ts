import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { createAdmin } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { occupantsOn } from "../src/lib/claims";
import { getDb } from "../src/lib/db";
import { createGroupPlan } from "../src/lib/group-plans";
import { requestRecruitmentApproval, RECRUITMENT_APPROVAL_READY } from "../src/lib/group-plan-recruitment-approval";
import { approveRecruitmentHold } from "../src/lib/group-plan-recruitment-capacity";
import { extendHolds, recruitmentPaymentWindow, releaseExpiredHolds, setHoldPolicy } from "../src/lib/holds";
import { savePaymentSettings } from "../src/lib/payments";
import { convertRecruitmentHold } from "../src/lib/group-plan-recruitment-checkout";
import { linkGroupBooking } from "../src/lib/group-plan-booking";
import { phoneNumber } from "../src/lib/phone-check";
import { RECRUITMENT_HOLDS_READY } from "../src/lib/recruitment-hold-policy";
import { setVenueRecruitmentHoldPolicy } from "../src/lib/venue-recruitment-hold-policy";
import { closeVenueDay, createBooking, createCourt, createVenue, joinSlotWaitlist, reopenVenueDay } from "../src/lib/store";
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
  if (!q.ok) throw new Error(q.reason);
  return { venueId, court: court.court, cheap: cheap.court, manager: manager.admin, host: user.user.id, date, planId, requestId: q.requestId };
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
    expect(await approve(f)).toMatchObject({ ok: false, reason: "ineligible" });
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
    convertRecruitmentHold(owner, { planId: f.planId, requestId: f.requestId, expectedTotalCents, locale: "en" });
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
