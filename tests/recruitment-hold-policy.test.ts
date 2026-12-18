import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.MYSENAM_DB = ":memory:";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import {
  DEFAULT_RECRUITMENT_HOLD_POLICY, RECRUITMENT_HOLDS_READY,
  previewRecruitmentHold, readRecruitmentHoldPolicy, type RecruitmentHoldFacts,
} from "../src/lib/recruitment-hold-policy";
import { venueRecruitmentHoldPolicy } from "../src/lib/venue-recruitment-hold-policy";
import { GET, POST } from "../src/app/api/admin/recruitment-hold-policy/route";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { createVenue } from "../src/lib/store";
import { getDb } from "../src/lib/db";

const minute = 60_000;
const now = Date.parse("2027-01-01T08:00:00Z");
const policy = { minutes: 120, maxActive: 2, resaleMinutes: 120 };
const facts: RecruitmentHoldFacts = {
  ownerVerified: true, currentUnbookedProposal: true, managerApprovedExactProposal: true,
  ordinaryPaidWholeCourt: true, liveAvailable: true, onlinePaymentRequired: true,
  planAlreadyUsedHold: false, activeForAccount: 0, activeForVenue: 0, lastAccountHoldAtMs: null,
  sessionStartsAtMs: now + 480 * minute, planExpiresAtMs: now + 1000 * minute,
};
const preview = (over: Partial<RecruitmentHoldFacts> = {}, requested = 120) =>
  previewRecruitmentHold(policy, { ...facts, ...over }, requested, now);

describe("proposed recruitment hold rules, not activation", () => {
  it("is off by default and parses only strictly bounded whole minutes and counts", () => {
    expect(RECRUITMENT_HOLDS_READY).toBe(false);
    expect(readRecruitmentHoldPolicy({ ...DEFAULT_RECRUITMENT_HOLD_POLICY })).toEqual(DEFAULT_RECRUITMENT_HOLD_POLICY);
    expect(readRecruitmentHoldPolicy(policy)).toEqual(policy);
    for (const bad of [
      { minutes: 14 }, { minutes: 121 }, { minutes: 15.5 }, { minutes: "60" }, { minutes: true },
      { maxActive: 0 }, { maxActive: 4 }, { maxActive: "2" },
      { resaleMinutes: 119 }, { resaleMinutes: 1441 }, { resaleMinutes: 120.5 },
    ]) expect(readRecruitmentHoldPolicy({ ...policy, ...bad })).toBeNull();
    expect(previewRecruitmentHold(DEFAULT_RECRUITMENT_HOLD_POLICY, facts, 60, now)).toEqual({ ok: false, reason: "disabled" });
    expect(preview({}, 121)).toEqual({ ok: false, reason: "invalid" });
    expect(previewRecruitmentHold({ ...policy, minutes: 60 }, facts, 90, now)).toEqual({ ok: false, reason: "invalid" });
    expect(preview({ activeForVenue: -1 })).toEqual({ ok: false, reason: "invalid" });
    expect(preview({ lastAccountHoldAtMs: now + 1 })).toEqual({ ok: false, reason: "invalid" });
  });

  it("requires an eligible verified organiser, exact manager approval, fresh ordinary paid capacity and online checkout", () => {
    for (const change of [
      { ownerVerified: false }, { currentUnbookedProposal: false }, { ordinaryPaidWholeCourt: false },
      { liveAvailable: false }, { onlinePaymentRequired: false },
    ]) expect(preview(change)).toEqual({ ok: false, reason: "ineligible" });
    expect(preview({ managerApprovedExactProposal: false })).toEqual({ ok: false, reason: "approvalRequired" });
  });

  it("limits capacity and prevents plan reuse, account overlap and consecutive holds within 24 hours", () => {
    expect(preview({ planAlreadyUsedHold: true })).toEqual({ ok: false, reason: "planUsed" });
    expect(preview({ activeForAccount: 1 })).toEqual({ ok: false, reason: "accountLimit" });
    expect(preview({ activeForVenue: 2 })).toEqual({ ok: false, reason: "venueLimit" });
    expect(preview({ lastAccountHoldAtMs: now - 1440 * minute + 1 })).toEqual({ ok: false, reason: "cooldown" });
    expect(preview({ activeForVenue: 1, lastAccountHoldAtMs: now - 1440 * minute })).toEqual({
      ok: true, minutes: 120, expiresAtMs: now + 120 * minute,
    });
  });

  it("clips expiry to the resale window and plan expiry and refuses a period below 15 minutes", () => {
    expect(preview()).toEqual({ ok: true, minutes: 120, expiresAtMs: now + 120 * minute });
    expect(preview({ sessionStartsAtMs: now + 170 * minute + 2345 })).toEqual({
      ok: true, minutes: 50, expiresAtMs: now + 50 * minute,
    });
    expect(preview({ planExpiresAtMs: now + 20 * minute })).toEqual({ ok: true, minutes: 20, expiresAtMs: now + 20 * minute });
    expect(preview({ sessionStartsAtMs: now + 135 * minute })).toEqual({ ok: true, minutes: 15, expiresAtMs: now + 15 * minute });
    expect(preview({ sessionStartsAtMs: now + 135 * minute - 1 })).toEqual({ ok: false, reason: "tooLate" });
    expect(preview({ planExpiresAtMs: now })).toEqual({ ok: false, reason: "tooLate" });
  });
});

describe("manager-only inactive recruitment hold preferences", () => {
  let venueId: number;
  let otherId: number;
  let manager: string;
  let desk: string;
  async function staff(email: string, role: "manager" | "desk") {
    const made = await createAdmin({ email, name: role, password: "a long example password", venueId, role });
    if (!made.ok) throw new Error(made.error);
    return `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}`;
  }

  beforeAll(async () => {
    await ensureBootstrapAdmin();
    const v = await createVenue({ name: "Recruitment venue", area: "PJ", address: "Test", phone: "0312345678" });
    const other = await createVenue({ name: "Another recruitment venue", area: "PJ", address: "Test", phone: "0312345679" });
    if (!v.ok || !other.ok) throw new Error("venue");
    venueId = v.venue.id; otherId = other.venue.id;
    manager = await staff("recruitment-manager@example.my", "manager");
    desk = await staff("recruitment-desk@example.my", "desk");
  });

  function get(id: number, cookie?: string) {
    return GET(new NextRequest(`http://localhost/api/admin/recruitment-hold-policy?venueId=${id}`, { headers: cookie ? { cookie } : {} }));
  }

  function post(id: number, cookie: string, fields: Record<string, unknown> = policy) {
    return POST(new NextRequest("http://localhost/api/admin/recruitment-hold-policy", {
      method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ venueId: id, ...fields }),
    }));
  }

  it("only lets the venue's manager change a proposed policy and leaves booking/claim/payment rows alone", async () => {
    expect((await get(venueId)).status).toBe(401);
    expect((await get(venueId, desk)).status).toBe(403);
    expect((await post(venueId, desk)).status).toBe(403);
    expect((await get(otherId, manager)).status).toBe(403);
    expect((await post(otherId, manager)).status).toBe(403);
    expect(await venueRecruitmentHoldPolicy(venueId)).toEqual(DEFAULT_RECRUITMENT_HOLD_POLICY);
    expect((await post(venueId, manager, { ...policy, minutes: "120" })).status).toBe(400);
    const db = getDb();
    const ledger = async () => db.prepare(`SELECT (SELECT COUNT(*)::int FROM bookings) AS bookings,
      (SELECT COUNT(*)::int FROM claims) AS claims, (SELECT COUNT(*)::int FROM online_payments) AS payments,
      pay_to_hold, hold_minutes FROM venues WHERE id = ?`).get(venueId);
    const before = await ledger();
    const saved = await post(venueId, manager, { ...policy, ready: true });
    expect(saved.status).toBe(200);
    expect(saved.headers.get("cache-control")).toContain("no-store");
    expect(await saved.json()).toEqual({ policy, ready: false });
    expect(await (await get(venueId, manager)).json()).toEqual({ policy, ready: false });
    expect(await venueRecruitmentHoldPolicy(otherId)).toEqual(DEFAULT_RECRUITMENT_HOLD_POLICY);
    expect(await ledger()).toEqual(before);
    expect((await post(venueId, manager, { ...DEFAULT_RECRUITMENT_HOLD_POLICY })).status).toBe(200);
    expect(await venueRecruitmentHoldPolicy(venueId)).toEqual(DEFAULT_RECRUITMENT_HOLD_POLICY);
    expect(await ledger()).toEqual(before);
  });
});
