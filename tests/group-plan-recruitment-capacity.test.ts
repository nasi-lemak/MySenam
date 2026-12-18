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
import { createBooking, createCourt, createVenue } from "../src/lib/store";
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
});
