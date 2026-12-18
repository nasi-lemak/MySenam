import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { createAdmin } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { occupantsOn } from "../src/lib/claims";
import { getDb } from "../src/lib/db";
import { createGroupPlan } from "../src/lib/group-plans";
import { requestRecruitmentApproval, RECRUITMENT_APPROVAL_READY } from "../src/lib/group-plan-recruitment-approval";
import { approveRecruitmentHold } from "../src/lib/group-plan-recruitment-capacity";
import { setHoldPolicy } from "../src/lib/holds";
import { savePaymentSettings } from "../src/lib/payments";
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
  await db().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(user.user.id);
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
