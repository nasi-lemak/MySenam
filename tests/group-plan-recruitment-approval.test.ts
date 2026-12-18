import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { createAdmin } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { createGroupPlan } from "../src/lib/group-plans";
import { approveRecruitmentRequest, requestRecruitmentApproval, RECRUITMENT_APPROVAL_READY, RECRUITMENT_PENDING_LIMITS, type RecruitmentRequestInput } from "../src/lib/group-plan-recruitment-approval";
import { eligibleRecruitmentSlot, recruitmentApprovalPolicy, recruitmentSlotEligible } from "../src/lib/recruitment-approval-eligibility";
import { createCourt, createVenue, getCourt, courtDay } from "../src/lib/store";
import { claimBuffers } from "../src/lib/booking-rules";
import { withdrawRecruitmentRequest } from "../src/lib/group-plan-recruitment-release";
import { writeRecruitmentCapacity } from "../src/lib/group-plan-recruitment-capacity";
import { addDays, todayISO } from "../src/lib/time";

// Exercise approval and quota races with substitute policy/eligibility,
// but use the actual capacity writer and database constraints.
vi.mock("../src/lib/recruitment-approval-eligibility", () => ({
  recruitmentApprovalPolicy: vi.fn(),
  recruitmentSlotEligible: vi.fn(),
  eligibleRecruitmentSlot: vi.fn(),
}));

let n = 0;
const db = () => getDb();
beforeEach(() => {
  vi.mocked(recruitmentApprovalPolicy).mockResolvedValue({ minutes: 60, maxActive: 1, resaleMinutes: 120 });
  vi.mocked(recruitmentSlotEligible).mockResolvedValue(true);
  vi.mocked(eligibleRecruitmentSlot).mockImplementation(async (slot) => {
    const court = await getCourt(slot.courtId);
    if (!court) return null;
    const day = await courtDay(court, slot.date);
    return { court, zone: day.zone, buffers: claimBuffers(day.policy) };
  });
});
async function owner() {
  const i = ++n;
  const r = await registerUser({ name: "Recruiter " + i, email: "recruiter-approval-" + i + "@example.my", phone: "017887" + String(i).padStart(4, "0"), password: "an example password" });
  if (!r.ok) throw new Error(r.error);
  await db().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(r.user.id);
  return r.user.id;
}
async function venue() {
  const i = ++n;
  const v = await createVenue({ name: "Approval arena " + i, area: "Petaling Jaya", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
  if (!v.ok) throw new Error(v.error);
  const court = await createCourt({ venueId: v.venue.id, name: "Court A", sport: "badminton", offPeakRate: 30, peakRate: 40 });
  if (!court.ok) throw new Error(court.error);
  const mgr = await createAdmin({ name: "Manager " + i, email: "approval-manager-" + i + "@example.my", password: "manager-pass-1", venueId: v.venue.id });
  const desk = await createAdmin({ name: "Desk " + i, email: "approval-desk-" + i + "@example.my", password: "desk-password-1", venueId: v.venue.id, role: "desk" });
  if (!mgr.ok || !desk.ok) throw new Error("staff");
  return { venueId: v.venue.id, courtId: court.court.id, manager: mgr.admin, desk: desk.admin };
}
async function plan(ownerId: number, v: Awaited<ReturnType<typeof venue>>, startMin = 600) {
  const date = addDays(todayISO(), 5);
  const planId = await createGroupPlan(ownerId, {
    choices: { sport: "badminton", area: "Petaling Jaya", fromHour: 10, toHour: 16, minutes: 60, people: 4 },
    dates: [date, addDays(date, 1)],
  });
  await db().prepare(`UPDATE group_plans SET selected_option = 0, closed_at = now(),
    proposed_venue_id = ?, proposed_court_id = ?, proposed_start_min = ? WHERE id = ?`).run(v.venueId, v.courtId, startMin, planId);
  const row = await db().prepare("SELECT recruitment_proposal_generation AS generation FROM group_plans WHERE id = ?").get(planId) as { generation: number };
  const input: RecruitmentRequestInput = { planId, generation: row.generation, revision: 0, venueId: v.venueId, courtId: v.courtId, date, startMin, endMin: startMin + 60, minutes: 30 };
  return input;
}
async function ask(ownerId: number, input: RecruitmentRequestInput) {
  const r = await requestRecruitmentApproval(ownerId, input);
  if (!r.ok) throw new Error(r.reason);
  return r.requestId;
}
const writer = () => vi.fn(writeRecruitmentCapacity);

describe("staged exact-slot recruitment approval and quota fencing", () => {
  it("requires a verified owner and exact proposal; duplicate requests hold no inventory", async () => {
    expect(RECRUITMENT_APPROVAL_READY).toBe(false);
    const host = await owner(), other = await owner(), v = await venue(), p = await plan(host, v);
    expect(await requestRecruitmentApproval(other, p)).toMatchObject({ ok: false, reason: "notFound" });
    expect(await requestRecruitmentApproval(host, { ...p, endMin: p.endMin + 60 })).toMatchObject({ ok: false, reason: "stale" });
    await db().prepare("UPDATE users SET email_confirmed_at = NULL WHERE id = ?").run(host);
    expect(await requestRecruitmentApproval(host, p)).toMatchObject({ ok: false, reason: "notFound" });
    await db().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(host);
    const id = await ask(host, p);
    expect(await ask(host, p)).toBe(id);
    expect(await requestRecruitmentApproval(host, { ...p, minutes: 45 })).toMatchObject({ ok: false, reason: "pending" });
    expect(await db().prepare("SELECT approved_at FROM group_plan_recruitment_requests WHERE id = ?").get(id)).toMatchObject({ approved_at: null });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM claims WHERE court_id = ?").get(v.courtId)).toMatchObject({ n: 0 });
  });
  it("refuses desk staff and a different venue's manager before executing the writer", async () => {
    const host = await owner(), v = await venue(), other = await venue();
    const id = await ask(host, await plan(host, v)), write = writer();
    expect(await approveRecruitmentRequest(v.desk, v.venueId, id, write)).toMatchObject({ ok: false, reason: "notFound" });
    expect(await approveRecruitmentRequest(other.manager, v.venueId, id, write)).toMatchObject({ ok: false, reason: "notFound" });
    expect(await approveRecruitmentRequest(other.manager, other.venueId, id, write)).toMatchObject({ ok: false, reason: "notFound" });
    expect(write).not.toHaveBeenCalled();
  });
  it("invalidates a request even when the changed proposal is changed back", async () => {
    const host = await owner(), v = await venue(), p = await plan(host, v), id = await ask(host, p);
    await db().prepare("UPDATE group_plans SET proposed_start_min = ? WHERE id = ?").run(p.startMin + 60, p.planId);
    await db().prepare("UPDATE group_plans SET proposed_start_min = ? WHERE id = ?").run(p.startMin, p.planId);
    const write = writer();
    expect(await approveRecruitmentRequest(v.manager, v.venueId, id, write)).toMatchObject({ ok: false, reason: "stale" });
    expect(write).not.toHaveBeenCalled();
  });
  it("expires an unanswered request and never approves it in place of the new request", async () => {
    const host = await owner(), v = await venue(), p = await plan(host, v), id = await ask(host, p);
    await db().prepare("UPDATE group_plan_recruitment_requests SET requested_at = now() - INTERVAL '40 minutes', request_expires_at = now() - INTERVAL '10 minutes' WHERE id = ?").run(id);
    expect(await ask(host, p)).not.toBe(id);
    expect(await approveRecruitmentRequest(v.manager, v.venueId, id, writer())).toMatchObject({ ok: false, reason: "stale" });
  });
  it("revalidates opt-in, limits and availability at approval", async () => {
    const host = await owner(), v = await venue(), id = await ask(host, await plan(host, v)), write = writer();
    vi.mocked(recruitmentApprovalPolicy).mockResolvedValueOnce(null);
    expect(await approveRecruitmentRequest(v.manager, v.venueId, id, write)).toMatchObject({ ok: false, reason: "disabled" });
    vi.mocked(recruitmentApprovalPolicy).mockResolvedValueOnce({ minutes: 15, maxActive: 1, resaleMinutes: 120 });
    expect(await approveRecruitmentRequest(v.manager, v.venueId, id, write)).toMatchObject({ ok: false, reason: "invalid" });
    vi.mocked(recruitmentSlotEligible).mockResolvedValueOnce(false);
    expect(await approveRecruitmentRequest(v.manager, v.venueId, id, write)).toMatchObject({ ok: false, reason: "ineligible" });
    expect(write).not.toHaveBeenCalled();
  });
  it("rolls back approval and cooldown if the capacity adapter fails", async () => {
    const host = await owner(), v = await venue(), id = await ask(host, await plan(host, v));
    await expect(approveRecruitmentRequest(v.manager, v.venueId, id, async () => false)).rejects.toThrow("capacity was not written");
    expect(await db().prepare("SELECT approved_at FROM group_plan_recruitment_requests WHERE id = ?").get(id)).toMatchObject({ approved_at: null });
    expect(await db().prepare("SELECT last_granted_at FROM recruitment_grant_account_fences WHERE owner_id = ?").get(host)).toMatchObject({ last_granted_at: null });
    // Claim success cannot be asserted by returning true without a real claim.
    await expect(approveRecruitmentRequest(v.manager, v.venueId, id, async () => true)).rejects.toThrow("capacity was not written");
    expect(await db().prepare("SELECT approved_at FROM group_plan_recruitment_requests WHERE id = ?").get(id)).toMatchObject({ approved_at: null });
    const write = writer();
    expect(await approveRecruitmentRequest(v.manager, v.venueId, id, write)).toMatchObject({ ok: true, requestId: id });
    expect(await approveRecruitmentRequest(v.manager, v.venueId, id, write)).toMatchObject({ ok: false, reason: "planUsed" });
    expect(write).toHaveBeenCalledTimes(1);
  });
  it("caps pending requests across plans and venues atomically while allowing duplicate retries and withdrawal", async () => {
    const host = await owner(), a = await venue(), b = await venue();
    const inputs = await Promise.all([plan(host, a, 600), plan(host, b, 660), plan(host, a, 720), plan(host, b, 780)]);
    const results = await Promise.all(inputs.map(input => requestRecruitmentApproval(host, input)));
    expect(results.filter(r => r.ok)).toHaveLength(RECRUITMENT_PENDING_LIMITS.account);
    expect(results.find(r => !r.ok)).toMatchObject({ ok: false, reason: "accountPending" });
    const i = results.findIndex(r => r.ok), j = results.findIndex(r => !r.ok);
    const first = results[i];
    if (!first.ok) throw new Error("No pending request");
    expect(await requestRecruitmentApproval(host, inputs[i])).toMatchObject({ ok: true, requestId: first.requestId });
    expect(await withdrawRecruitmentRequest(host, first.requestId)).toMatchObject({ ok: true, state: "withdrawn" });
    expect(await requestRecruitmentApproval(host, inputs[j])).toMatchObject({ ok: true });
  });

  it("caps the venue's pending queue independently of per-account allowances", async () => {
    const v = await venue();
    for (let i = 0; i < RECRUITMENT_PENDING_LIMITS.venue / RECRUITMENT_PENDING_LIMITS.account; i++) {
      const host = await owner();
      for (let j = 0; j < RECRUITMENT_PENDING_LIMITS.account; j++)
        await ask(host, await plan(host, v));
    }
    const next = await owner();
    expect(await requestRecruitmentApproval(next, await plan(next, v))).toMatchObject({ ok: false, reason: "queueFull" });
    // A venue's queue cap is not a global cap for the new organiser.
    expect(await requestRecruitmentApproval(next, await plan(next, await venue()))).toMatchObject({ ok: true });
  }, 60_000);

  it("fences simultaneous venue approvals across different hosts", async () => {
    const v = await venue(), a = await owner(), b = await owner();
    const ra = await ask(a, await plan(a, v)), rb = await ask(b, await plan(b, v, 720)), write = writer();
    const results = await Promise.all([
      approveRecruitmentRequest(v.manager, v.venueId, ra, write),
      approveRecruitmentRequest(v.manager, v.venueId, rb, write),
    ]);
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(results.find(r => !r.ok)).toMatchObject({ ok: false, reason: "venueLimit" });
  });
  it("enforces the host's cross-venue limit and cooldown even after the original plan is deleted", async () => {
    const host = await owner(), a = await venue(), b = await venue();
    const pa = await plan(host, a), pb = await plan(host, b), ra = await ask(host, pa), rb = await ask(host, pb);
    expect(await approveRecruitmentRequest(a.manager, a.venueId, ra, writer())).toMatchObject({ ok: true });
    expect(await approveRecruitmentRequest(b.manager, b.venueId, rb, writer())).toMatchObject({ ok: false, reason: "accountLimit" });
    await db().prepare("DELETE FROM group_plans WHERE id = ?").run(pa.planId);
    expect(await approveRecruitmentRequest(b.manager, b.venueId, rb, writer())).toMatchObject({ ok: false, reason: "cooldown" });
  });
});
