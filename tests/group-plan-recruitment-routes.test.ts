import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.MYSENAM_DB = ":memory:";

import { registerUser, createSession, SESSION_COOKIE } from "../src/lib/auth";
import { createAdmin, createAdminSession, ADMIN_SESSION_COOKIE } from "../src/lib/admin-auth";
import { createCourt, createVenue } from "../src/lib/store";
import { getDb } from "../src/lib/db";
import { queueRecruitmentNotices, recruitmentNoticeStillAllowed, ownedRecruitmentStatuses } from "../src/lib/group-plan-recruitment-notices";
import { createGroupPlan, pruneGroupPlans } from "../src/lib/group-plans";
import { savePaymentSettings } from "../src/lib/payments";
import { setHoldPolicy } from "../src/lib/holds";
import { phoneNumber } from "../src/lib/phone-check";
import { setVenueRecruitmentHoldPolicy } from "../src/lib/venue-recruitment-hold-policy";
import { requestRecruitmentApproval } from "../src/lib/group-plan-recruitment-approval";
import { recruitmentWorkflowReady } from "../src/lib/recruitment-workflow-ready";
import { storefrontForRequest } from "../src/lib/storefront";
import { addDays, todayISO } from "../src/lib/time";
import * as organiser from "../src/app/api/plans/[id]/recruitment/route";
import * as manager from "../src/app/api/admin/recruitment-requests/route";

// Only the test substitutes the hard rollout gate. All session, scope,
// database, claims and booking operations are real, with synthetic data.
vi.mock("../src/lib/recruitment-workflow-ready", async () => {
  const { recruitmentAdmissionsPaused } = await import("../src/lib/recruitment-operations");
  const ready = vi.fn(() => false);
  return { recruitmentWorkflowReady: ready, recruitmentAcceptingNewRequests: async () => ready() && !(await recruitmentAdmissionsPaused()) };
});
vi.mock("../src/lib/storefront", async (original) => {
  const actual = await original<typeof import("../src/lib/storefront")>();
  return { ...actual, storefrontForRequest: vi.fn(actual.storefrontForRequest) };
});

const db = () => getDb();
let n = 0;
let testAddress = 0;
beforeEach(() => {
  testAddress++;
  vi.mocked(recruitmentWorkflowReady).mockReturnValue(true);
  vi.mocked(storefrontForRequest).mockResolvedValue(null);
});
async function player() {
  const i = ++n;
  const r = await registerUser({ name: "Route host " + i, email: "recruitment-route-host-" + i + "@example.my", phone: "017876" + String(i).padStart(4, "0"), password: "an example password" });
  if (!r.ok) throw new Error(r.error);
  await db().prepare("UPDATE users SET email_confirmed_at = now(), verified_phone = ? WHERE id = ?")
    .run(phoneNumber(r.user.phone), r.user.id);
  return { ...r.user, cookie: SESSION_COOKIE + "=" + (await createSession(r.user.id)).token };
}
async function arena() {
  const i = ++n;
  const v = await createVenue({ name: "Route arena " + i, area: "Petaling Jaya", address: "Synthetic", phone: "0312345678", openHour: 8, closeHour: 23 });
  if (!v.ok) throw new Error(v.error);
  const venueId = v.venue.id;
  const court = await createCourt({ venueId, name: "A", sport: "badminton", offPeakRate: 30, peakRate: 40 });
  if (!court.ok) throw new Error(court.error);
  const m = await createAdmin({ name: "Manager " + i, email: "recruitment-route-manager-" + i + "@example.my", password: "manager-pass-1", venueId });
  const d = await createAdmin({ name: "Desk " + i, email: "recruitment-route-desk-" + i + "@example.my", password: "desk-password-1", venueId, role: "desk" });
  if (!m.ok || !d.ok) throw new Error("Staff");
  const pay = await savePaymentSettings(venueId, { provider: "billplz", apiKey: "api-key-1234", collectionId: "col123", xSignatureKey: "signature-key-123456789", sandbox: true, enabled: true });
  expect(pay.ok).toBe(true);
  expect((await setHoldPolicy(venueId, { on: true })).ok).toBe(true);
  expect(await setVenueRecruitmentHoldPolicy(venueId, { minutes: 60, maxActive: 1, resaleMinutes: 120 })).toBe(true);
  return { venueId, courtId: court.court.id, manager: ADMIN_SESSION_COOKIE + "=" + (await createAdminSession(m.admin.id)).token,
    desk: ADMIN_SESSION_COOKIE + "=" + (await createAdminSession(d.admin.id)).token };
}
async function proposal(host: Awaited<ReturnType<typeof player>>, v: Awaited<ReturnType<typeof arena>>) {
  const date = addDays(todayISO(), 5);
  const planId = await createGroupPlan(host.id, {
    choices: { sport: "badminton", area: "Petaling Jaya", fromHour: 10, toHour: 16, minutes: 60, people: 4 },
    dates: [date, addDays(date, 1)],
  });
  await db().prepare("UPDATE group_plans SET selected_option = 0, closed_at = now(), proposed_venue_id = ?, proposed_court_id = ?, proposed_start_min = 600 WHERE id = ?")
    .run(v.venueId, v.courtId, planId);
  const row = await db().prepare("SELECT recruitment_proposal_generation AS generation FROM group_plans WHERE id = ?").get(planId) as { generation: number };
  return { planId, body: { action: "request", venueId: v.venueId, courtId: v.courtId, date, startMin: 600, endMin: 660, minutes: 30, revision: 0, generation: row.generation } };
}
function req(path: string, cookie?: string, body?: unknown) {
  const headers = { "content-type": "application/json", "x-forwarded-for": `192.0.2.${testAddress}`, ...(cookie ? { cookie } : {}) };
  return new NextRequest("http://localhost" + path, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) });
}
async function hostCall(planId: string, cookie?: string, body?: unknown) {
  const request = req("/api/plans/" + planId + "/recruitment", cookie, body);
  const context = { params: Promise.resolve({ id: planId }) };
  return body === undefined ? organiser.GET(request, context) : organiser.POST(request, context);
}
async function staffCall(venueId: number, cookie?: string, body?: unknown) {
  const request = req("/api/admin/recruitment-requests?venueId=" + venueId, cookie, body === undefined ? undefined : { venueId, ...(body as object) });
  return body === undefined ? manager.GET(request) : manager.POST(request);
}
async function ask(host: Awaited<ReturnType<typeof player>>, p: Awaited<ReturnType<typeof proposal>>) {
  const response = await hostCall(p.planId, host.cookie, p.body);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return (await response.json()).requestId as number;
}

describe("private recruitment endpoints (staged gate)", () => {
  it("hard-disabled even for valid sessions and refuses anonymous users before exposing any state", async () => {
    const actual = await vi.importActual<typeof import("../src/lib/recruitment-workflow-ready")>("../src/lib/recruitment-workflow-ready");
    expect(actual.recruitmentWorkflowReady()).toBe(false);
    vi.mocked(recruitmentWorkflowReady).mockReturnValue(false);
    const host = await player(), v = await arena(), p = await proposal(host, v);
    expect((await hostCall(p.planId)).status).toBe(401);
    expect((await staffCall(v.venueId)).status).toBe(401);
    expect((await hostCall(p.planId, host.cookie)).status).toBe(404);
    expect((await hostCall(p.planId, host.cookie, p.body)).status).toBe(404);
    expect((await staffCall(v.venueId, v.manager)).status).toBe(404);
    expect((await staffCall(v.venueId, v.manager, { action: "approve", requestId: 1 })).status).toBe(404);
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM group_plan_recruitment_requests WHERE plan_id = ?").get(p.planId)).toMatchObject({ n: 0 });
  });

  it("uses the session owner, exact plan and venue scope; manager queue reveals no host or plan credential", async () => {
    const host = await player(), stranger = await player(), v = await arena(), other = await arena(), p = await proposal(host, v);
    const otherPlan = await proposal(host, v);
    expect((await hostCall(p.planId, stranger.cookie)).status).toBe(404);
    expect((await hostCall(p.planId, stranger.cookie, { ...p.body, ownerId: host.id })).status).toBe(404);
    const id = await ask(host, p);
    expect((await hostCall(otherPlan.planId, host.cookie, { action: "withdraw", requestId: id })).status).toBe(404);
    expect((await hostCall(p.planId, stranger.cookie, { action: "withdraw", requestId: id })).status).toBe(404);
    expect((await staffCall(v.venueId, v.desk)).status).toBe(403);
    expect((await staffCall(v.venueId, other.manager)).status).toBe(403);
    expect((await staffCall(v.venueId, v.desk, { action: "approve", requestId: id })).status).toBe(403);
    expect((await staffCall(other.venueId, other.manager, { action: "approve", requestId: id })).status).toBe(404);
    const queue = await (await staffCall(v.venueId, v.manager)).json();
    expect(queue.requests).toMatchObject([{ requestId: id, state: "pending", courtId: v.courtId }]);
    expect(Object.keys(queue.requests[0]).sort()).toEqual(["courtId", "courtName", "date", "endMin", "grantExpiresAtMs", "minutes",
      "requestExpiresAtMs", "requestId", "startMin", "state", "venueId", "venueName"].sort());
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM claims WHERE court_id = ?").get(v.courtId)).toMatchObject({ n: 0 });
    vi.mocked(storefrontForRequest).mockResolvedValue({ id: 1, hostname: "other.example.my", name: "Other", tagline: null, accentColor: null, logoUrl: null, venueIds: [other.venueId] });
    const hidden = await (await hostCall(p.planId, host.cookie)).json();
    expect(hidden).toMatchObject({ request: null, candidate: null, checkout: null, bookingCode: null });
    expect((await hostCall(p.planId, host.cookie, { action: "withdraw", requestId: id })).status).toBe(404);
    expect((await hostCall(otherPlan.planId, host.cookie, p.body)).status).toBe(404);
  });

  it("requires the fresh terms version and explicit acceptance before converting; only the owner receives the code", async () => {
    const host = await player(), stranger = await player(), v = await arena(), p = await proposal(host, v);
    const requestId = await ask(host, p);
    const approved = await staffCall(v.venueId, v.manager, { action: "approve", requestId });
    expect(approved.status).toBe(200);
    // Drain existing approved grants even if the hard admission gates close.
    vi.mocked(recruitmentWorkflowReady).mockReturnValue(false);
    await queueRecruitmentNotices();
    const approvalNotice = `recruitment-notice:${requestId}:held`;
    expect(await recruitmentNoticeStillAllowed(approvalNotice, host.email)).toBe(true);
    const own = await (await hostCall(p.planId, host.cookie)).json();
    expect(own.request.state).toBe("held");
    expect(own.acceptingNewRequests).toBe(false);
    expect(own.candidate).toBeNull();
    expect(own.checkout.totalCents).toBeGreaterThan(0);
    const input = { action: "checkout", requestId, expectedTotalCents: own.checkout.totalCents, expectedTermsVersion: own.checkout.terms.version, acceptTerms: true };
    expect((await hostCall(p.planId, host.cookie, { ...input, acceptTerms: false })).status).toBe(400);
    expect((await hostCall(p.planId, stranger.cookie, input)).status).toBe(404);
    // Change real ordinary venue terms after the organiser received the quote.
    expect((await setHoldPolicy(v.venueId, { on: true, minutes: 20 })).ok).toBe(true);
    const stale = await hostCall(p.planId, host.cookie, input);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ reason: "termsChanged" });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ?").get(v.courtId)).toMatchObject({ n: 0 });
    const fresh = await (await hostCall(p.planId, host.cookie)).json();
    const accepted = { ...input, expectedTermsVersion: fresh.checkout.terms.version, expectedTotalCents: fresh.checkout.totalCents };
    const converted = await hostCall(p.planId, host.cookie, accepted);
    expect(converted.status).toBe(200);
    const result = await converted.json();
    expect(result).toMatchObject({ ok: true, code: expect.any(String), state: "awaitingPayment", replayed: false });
    expect(await recruitmentNoticeStillAllowed(approvalNotice, host.email)).toBe(false);
    expect(result).not.toHaveProperty("bookingId");
    expect(result).not.toHaveProperty("phone");
    expect((await hostCall(p.planId, stranger.cookie)).status).toBe(404);
    expect(await (await hostCall(p.planId, host.cookie)).json()).toMatchObject({ request: { state: "converted" }, bookingCode: result.code, bookingState: "awaitingPayment" });
    expect(await (await hostCall(p.planId, host.cookie, accepted)).json()).toMatchObject({ code: result.code, replayed: true, holdUntil: result.holdUntil });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ?").get(v.courtId)).toMatchObject({ n: 1 });
  });

  it("shares the request throttle across changed proposals but never throttles withdrawal", async () => {
    const host = await player(), v = await arena(), p = await proposal(host, v), other = await proposal(host, v);
    const id = await ask(host, p);
    for (let i = 0; i < 3; i++) expect((await hostCall(other.planId, host.cookie, { ...other.body, startMin: 601 + i })).status).toBe(409);
    expect((await hostCall(p.planId, host.cookie, p.body)).status).toBe(429);
    expect(await (await hostCall(p.planId, host.cookie, { action: "withdraw", requestId: id })).json()).toMatchObject({ ok: true, state: "withdrawn" });
    expect(await (await staffCall(v.venueId, v.manager)).json()).toMatchObject({ requests: [] });
  });

  it("allows only scoped manager decline/release and writes no payment or booking", async () => {
    const host = await player(), v = await arena(), other = await arena(), p = await proposal(host, v);
    const id = await ask(host, p);
    expect((await staffCall(other.venueId, other.manager, { action: "end", requestId: id, expectedState: "pending" })).status).toBe(404);
    expect(await (await staffCall(v.venueId, v.manager, { action: "end", requestId: id, expectedState: "pending" })).json()).toMatchObject({ ok: true, state: "declined" });
    expect(await (await staffCall(v.venueId, v.manager, { action: "end", requestId: id, expectedState: "pending" })).json()).toMatchObject({ ok: true, state: "alreadyEnded" });
    expect((await hostCall(p.planId, host.cookie, p.body)).status).toBe(409);
    const again = await proposal(host, v);
    const granted = await ask(host, again);
    expect((await staffCall(v.venueId, v.manager, { action: "approve", requestId: granted })).status).toBe(200);
    const staleDecline = await staffCall(v.venueId, v.manager, { action: "end", requestId: granted, expectedState: "pending" });
    expect(staleDecline.status).toBe(409);
    expect(await staleDecline.json()).toMatchObject({ reason: "stale" });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM claims WHERE court_id = ? AND active").get(v.courtId)).toMatchObject({ n: 1 });
    expect(await (await staffCall(v.venueId, v.manager, { action: "end", requestId: granted, expectedState: "held" })).json()).toMatchObject({ ok: true, state: "released" });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM claims WHERE court_id = ? AND active").get(v.courtId)).toMatchObject({ n: 0 });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ?").get(v.courtId)).toMatchObject({ n: 0 });
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM online_payments WHERE venue_id = ?").get(v.venueId)).toMatchObject({ n: 0 });
  });
});

describe("private recruitment status notices", () => {
  const key = (id: number, state: string) => `recruitment-notice:${id}:${state}`;
  const message = (id: number, state: string) => db().prepare("SELECT recipient, channel, venue_id, body, params, status FROM messages WHERE dedupe_key = ?").get(key(id, state)) as Promise<{ recipient: string; channel: string; venue_id: number | null; body: string; params: string; status: string } | undefined>;

  it("queues one verified-owner approval, never a booking confirmation or shared token, and suppresses it after release", async () => {
    const host = await player(), stranger = await player(), v = await arena(), p = await proposal(host, v);
    const id = await ask(host, p);
    await queueRecruitmentNotices();
    expect(await message(id, "held")).toBeUndefined();
    expect((await staffCall(v.venueId, v.manager, { action: "approve", requestId: id })).status).toBe(200);
    vi.mocked(recruitmentWorkflowReady).mockReturnValue(false);
    // An admission shutdown must still deliver an already approved hold.
    await queueRecruitmentNotices();
    expect(await message(id, "held")).toMatchObject({ recipient: host.email });
    expect((await ownedRecruitmentStatuses(host.id, [p.planId])).get(p.planId)).toBe("held");
    vi.mocked(recruitmentWorkflowReady).mockReturnValue(true);
    await queueRecruitmentNotices();
    await queueRecruitmentNotices();
    const approval = await message(id, "held");
    expect(approval).toMatchObject({ recipient: host.email, channel: "email", venue_id: null, status: "queued" });
    expect(approval!.body).toContain("/my-plans");
    expect(approval!.body).toContain("not a confirmed booking");
    expect(JSON.stringify(approval)).not.toContain(p.planId);
    expect(await db().prepare("SELECT COUNT(*)::int AS n FROM messages WHERE dedupe_key = ?").get(key(id, "held"))).toMatchObject({ n: 1 });
    expect(await recruitmentNoticeStillAllowed(key(id, "held"), host.email)).toBe(true);
    expect(await recruitmentNoticeStillAllowed(key(id, "held"), stranger.email)).toBe(false);
    expect((await ownedRecruitmentStatuses(host.id, [p.planId])).get(p.planId)).toBe("held");
    expect((await ownedRecruitmentStatuses(stranger.id, [p.planId])).size).toBe(0);
    expect((await staffCall(v.venueId, v.manager, { action: "end", requestId: id, expectedState: "held" })).status).toBe(200);
    expect(await recruitmentNoticeStillAllowed(key(id, "held"), host.email)).toBe(false);
    await queueRecruitmentNotices();
    expect(await message(id, "released")).toMatchObject({ recipient: host.email, channel: "email" });
    expect(await recruitmentNoticeStillAllowed(key(id, "released"), host.email)).toBe(true);
    // No duplicate after outbox retention removes the previous copy.
    await db().prepare("DELETE FROM messages WHERE dedupe_key = ?").run(key(id, "released"));
    await queueRecruitmentNotices();
    expect(await message(id, "released")).toBeUndefined();
  });

  it("notifies on pending expiry without a separate expiry sweep, and cancels retry if the verified address changes", async () => {
    const host = await player(), v = await arena(), p = await proposal(host, v);
    const id = await ask(host, p);
    await db().prepare(`UPDATE group_plan_recruitment_requests SET requested_at = clock_timestamp() - INTERVAL '20 minutes',
      request_expires_at = clock_timestamp() - INTERVAL '1 minute' WHERE id = ?`).run(id);
    await queueRecruitmentNotices();
    expect(await message(id, "expired")).toMatchObject({ recipient: host.email, channel: "email" });
    expect(await recruitmentNoticeStillAllowed(key(id, "expired"), host.email)).toBe(true);
    await db().prepare("UPDATE users SET email = ?, email_confirmed_at = NULL WHERE id = ?").run("changed-" + host.id + "@example.my", host.id);
    expect(await recruitmentNoticeStillAllowed(key(id, "expired"), host.email)).toBe(false);
    vi.mocked(recruitmentWorkflowReady).mockReturnValue(false);
    expect(await recruitmentNoticeStillAllowed(key(id, "expired"), host.email)).toBe(false);
  });

  it("does not queue a declined request for an unverified owner; removes notice copies when the plan expires", async () => {
    const host = await player(), v = await arena(), p = await proposal(host, v);
    const id = await ask(host, p);
    await db().prepare("UPDATE users SET email_confirmed_at = NULL WHERE id = ?").run(host.id);
    expect((await staffCall(v.venueId, v.manager, { action: "end", requestId: id, expectedState: "pending" })).status).toBe(200);
    await queueRecruitmentNotices();
    expect(await message(id, "declined")).toBeUndefined();
    await db().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(host.id);
    await queueRecruitmentNotices();
    expect(await message(id, "declined")).toMatchObject({ recipient: host.email, channel: "email" });
    await db().prepare("UPDATE group_plans SET expires_at = now() - INTERVAL '1 minute' WHERE id = ?").run(p.planId);
    expect(await recruitmentNoticeStillAllowed(key(id, "declined"), host.email)).toBe(false);
    await pruneGroupPlans();
    expect(await message(id, "declined")).toBeUndefined();
  });
});

describe("operational recruitment drain", () => {
  it("atomically closes pending requests and fences new admission while preserving granted capacity and private recovery", async () => {
    const host = await player(), waiting = await player(), other = await player();
    const v = await arena(), w = await arena();
    const active = await proposal(host, v), pending = await proposal(waiting, w), fresh = await proposal(other, w);
    const heldId = await ask(host, active), pendingId = await ask(waiting, pending);
    expect((await staffCall(v.venueId, v.manager, { action: "approve", requestId: heldId })).status).toBe(200);
    const before = await db().prepare("SELECT grant_expires_at, resale_minutes FROM group_plan_recruitment_requests WHERE id = ?").get(heldId);
    await db().prepare("SELECT pause_recruitment_admissions()").get();
    try {
      expect(await db().prepare("SELECT paused FROM recruitment_operations WHERE singleton").get()).toMatchObject({ paused: true });
      expect(await db().prepare("SELECT request_close_reason FROM group_plan_recruitment_requests WHERE id = ?").get(pendingId)).toMatchObject({ request_close_reason: "workflow_paused" });
      expect((await hostCall(pending.planId, waiting.cookie)).status).toBe(200);
      expect(await (await hostCall(pending.planId, waiting.cookie)).json()).toMatchObject({ request: { state: "invalidated" }, candidate: null, acceptingNewRequests: false });
      expect((await hostCall(fresh.planId, other.cookie, fresh.body)).status).toBe(404);
      expect(await requestRecruitmentApproval(other.id, { ...fresh.body, planId: fresh.planId })).toMatchObject({ ok: false, reason: "disabled" });
      expect((await staffCall(w.venueId, w.manager, { action: "approve", requestId: pendingId })).status).toBe(404);
      // Direct lower-level approval is fenced in the database as well.
      await expect(db().prepare("UPDATE group_plan_recruitment_requests SET approved_at = clock_timestamp() WHERE id = ?").run(pendingId)).rejects.toThrow(/admission is paused/i);
      expect(await db().prepare("SELECT grant_expires_at, resale_minutes FROM group_plan_recruitment_requests WHERE id = ?").get(heldId)).toEqual(before);
      expect(await db().prepare("SELECT COUNT(*)::int AS n FROM claims WHERE court_id = ? AND active").get(v.courtId)).toMatchObject({ n: 1 });
      expect(await (await staffCall(v.venueId, v.manager)).json()).toMatchObject({ acceptingNewRequests: false, requests: [{ requestId: heldId, state: "held" }] });
      expect((await staffCall(v.venueId, v.desk)).status).toBe(403);
      expect((await hostCall(active.planId, other.cookie)).status).toBe(404);
      await queueRecruitmentNotices();
      expect(await recruitmentNoticeStillAllowed(`recruitment-notice:${pendingId}:invalidated`, waiting.email)).toBe(true);
      // No extension, refund or payment is made by the pause. The owner can
      // explicitly release; the manager sees the now empty private queue.
      expect(await (await hostCall(active.planId, host.cookie, { action: "withdraw", requestId: heldId })).json()).toMatchObject({ ok: true, state: "released" });
      expect(await db().prepare("SELECT COUNT(*)::int AS n FROM claims WHERE court_id = ? AND active").get(v.courtId)).toMatchObject({ n: 0 });
      expect(await (await staffCall(v.venueId, v.manager)).json()).toMatchObject({ requests: [], acceptingNewRequests: false });
    } finally {
      await db().prepare("SELECT resume_recruitment_admissions()").get();
    }
    expect(await db().prepare("SELECT request_close_reason FROM group_plan_recruitment_requests WHERE id = ?").get(pendingId)).toMatchObject({ request_close_reason: "workflow_paused" });
    expect((await hostCall(fresh.planId, other.cookie, fresh.body)).status).toBe(200);
  });
});
