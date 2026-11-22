import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { askToFreeze, decideFreeze, freezableFor, freezeQueue, withdrawFreeze } from "../src/lib/membership-freezes";
import { createPlan } from "../src/lib/membership-plans";
import { suspendMembership, suspensionOn } from "../src/lib/membership-suspensions";
import { setBookingAlerts, setChangeAlerts } from "../src/lib/notify";
import { acceptInvite, createInvite } from "../src/lib/participants";
import { eraseCustomer, exportCustomerData, pruneOldData } from "../src/lib/privacy";
import { managerOnly } from "../src/lib/roles";
import { createVenue, sellMembership } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import * as myRoute from "../src/app/api/my/membership/freeze/route";
import * as queueRoute from "../src/app/api/admin/membership-freezes/route";
import * as decideRoute from "../src/app/api/admin/membership-freezes/[id]/route";

/**
 * A member asks to freeze their membership (lib/membership-freezes.ts; docs/features/pricing.md#a-member-asks-to-freeze-their-membership;
 * the team's decisions of 22 November 2026): from the account, dates in the future of 7 to 90 days or the plan's limits, an
 * optional reason; one open request per membership, withdrawn while open; a manager approves (the existing suspension applied)
 * or declines with a reason, the member told either way; the desk and another venue refused; a guardian for a child's own.
 */

const ZONE = "Asia/Kuala_Lumpur";
const today = () => todayISO(ZONE);
const day = (k: number) => addDays(today(), k);
let n = 0;
let venueId: number;
let otherVenueId: number;
let manager: { id: number; name: string; cookie: string };
let desk: { id: number; name: string; cookie: string };
let outsider: { id: number; name: string; cookie: string };
const phone = () => `0176${String(++n).padStart(6, "0")}`;

async function adult(name = "Member") {
  const made = await registerUser({ name: `${name} ${++n}`, email: `frz${n}@frz.test`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
type Adult = Awaited<ReturnType<typeof adult>>;

async function staff(v: number, role: "manager" | "desk") {
  const made = await createAdmin({ name: `${role} ${++n}`, email: `frz-${role}${n}@frz.test`, password: "a long enough password", venueId: v, role });
  if (!made.ok) throw new Error(made.error);
  return { id: made.admin.id, name: `${role} ${n}`, cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}` };
}

async function member(holder: Adult | { name: string; phone: string }, opts: { participantId?: number; until?: string; planId?: number; userId?: number | null } = {}) {
  const made = await sellMembership({
    venueId,
    holderName: holder.name,
    holderPhone: holder.phone,
    ...(opts.userId !== null && "id" in holder ? { userId: opts.userId ?? holder.id } : {}),
    startsOn: today(),
    expiresOn: opts.until ?? day(200),
    price: 300,
    ...(opts.planId ? { tierId: opts.planId } : {}),
    ...(opts.participantId ? { holderParticipantId: opts.participantId } : {}),
  });
  if (!made.ok) throw new Error(made.error);
  return made.membership;
}

const mgr = () => ({ id: manager.id, name: manager.name });
const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  new NextRequest(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.66.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const decideVia = (who: { cookie: string }, id: number, body: unknown) =>
  decideRoute.POST(req(`http://localhost/api/admin/membership-freezes/${id}`, "POST", who.cookie, body), { params: Promise.resolve({ id: String(id) }) });
const mailsTo = async (to: string) =>
  (await getDb().prepare("SELECT kind, subject, body FROM messages WHERE recipient = ? ORDER BY id").all(to)) as { kind: string; subject: string; body: string }[];

beforeAll(async () => {
  const made = await createVenue({ name: "Freeze Gym", area: "Ampang", address: "3 Jalan Sejuk", phone: "0322226666" });
  const other = await createVenue({ name: "Other Gym", area: "Klang", address: "4 Jalan Lain", phone: "0322227777" });
  if (!made.ok || !other.ok) throw new Error("venue");
  venueId = made.venue.id;
  otherVenueId = other.venue.id;
  await getDb().prepare("UPDATE venues SET published_at = datetime('now') WHERE id IN (?, ?)").run(venueId, otherVenueId);
  manager = await staff(venueId, "manager");
  desk = await staff(venueId, "desk");
  outsider = await staff(otherVenueId, "manager");
});

describe("asking", () => {
  it("dates in the future, 7 to 90 days, on or before the end, not over a suspension; an optional reason; the venue's queue", async () => {
    const u = await adult();
    const m = await member(u, { until: day(100) });
    const ask = (from: string, until: string, reason?: string) => askToFreeze(u.id, { membershipId: m.id, from, until, ...(reason !== undefined ? { reason } : {}) });
    expect(await ask(today(), day(10))).toMatchObject({ ok: false, code: "FRZ_FROM_FUTURE", status: 400 });
    expect(await ask(day(5), day(4))).toMatchObject({ ok: false, code: "FRZ_DATES" });
    expect(await ask(day(1), day(6))).toMatchObject({ ok: false, code: "FRZ_LENGTH", vars: { min: 7, max: 90 } });
    expect(await ask(day(1), day(91))).toMatchObject({ ok: false, code: "FRZ_LENGTH" });
    expect(await ask(day(101), day(110))).toMatchObject({ ok: false, code: "FRZ_AFTER_END", vars: { until: day(100) } });
    expect(await ask(day(1), day(10), "x".repeat(301))).toMatchObject({ ok: false, code: "FRZ_REASON" });
    // Over a suspension the venue already made.
    expect((await suspendMembership(mgr(), m.id, { from: day(20), until: day(25), reason: "Renovation of the studio" })).ok).toBe(true);
    expect(await ask(day(15), day(22))).toMatchObject({ ok: false, code: "FRZ_OVERLAP", vars: { from: day(20) } });
    const ok = await ask(day(30), day(36), "Knee surgery");
    expect(ok).toMatchObject({ ok: true, request: { status: "open", from: day(30), until: day(36), days: 7, reason: "Knee surgery", requestedAs: "holder" } });
    const queue = await freezeQueue(venueId);
    expect(queue.open.map((r) => r.membershipCode)).toContain(m.code);
    expect((await freezeQueue(otherVenueId)).open).toEqual([]);
  });

  it("the plan's own limits where a manager set them", async () => {
    const plan = await createPlan(venueId, { name: "Short freezes", months: 12, price: 300, freezeDays: { min: 14, max: 30 } });
    if (!plan.ok) throw new Error(plan.error);
    expect(plan.plan).toMatchObject({ freezeMinDays: 14, freezeMaxDays: 30 });
    expect(await createPlan(venueId, { name: "Odd", months: 1, price: 10, freezeDays: { min: 40, max: 30 } })).toMatchObject({ ok: false });
    const u = await adult();
    const m = await member(u, { planId: plan.plan.id });
    expect((await freezableFor(u.id)).find((f) => f.membershipId === m.id)?.limits).toEqual({ min: 14, max: 30 });
    expect(await askToFreeze(u.id, { membershipId: m.id, from: day(2), until: day(11) })).toMatchObject({ ok: false, code: "FRZ_LENGTH", vars: { min: 14, max: 30 } });
    expect(await askToFreeze(u.id, { membershipId: m.id, from: day(2), until: day(15) })).toMatchObject({ ok: true });
  });

  it("one open request per membership; withdrawn while open, then asked again; somebody else's or an ended one refused", async () => {
    const u = await adult();
    const m = await member(u);
    const first = await askToFreeze(u.id, { membershipId: m.id, from: day(3), until: day(12) });
    if (!first.ok) throw new Error(first.error);
    expect(await askToFreeze(u.id, { membershipId: m.id, from: day(40), until: day(50) })).toMatchObject({ ok: false, code: "FRZ_OPEN", status: 409 });
    const stranger = await adult("Stranger");
    expect(await askToFreeze(stranger.id, { membershipId: m.id, from: day(40), until: day(50) })).toMatchObject({ ok: false, code: "FRZ_NOT_FOUND", status: 404 });
    expect(await withdrawFreeze(stranger.id, first.request.id)).toMatchObject({ ok: false, code: "FRZ_NOT_FOUND" });
    expect(await withdrawFreeze(u.id, first.request.id)).toMatchObject({ ok: true, request: { status: "withdrawn" } });
    expect(await withdrawFreeze(u.id, first.request.id)).toMatchObject({ ok: false, code: "FRZ_CLOSED" });
    expect(await decideFreeze(mgr(), first.request.id, { decision: "approve" })).toMatchObject({ ok: false, code: "FRZ_CLOSED" });
    expect(await askToFreeze(u.id, { membershipId: m.id, from: day(40), until: day(50) })).toMatchObject({ ok: true });
    await getDb().prepare("UPDATE memberships SET status = 'void' WHERE id = ?").run(m.id);
    const again = await adult();
    const ended = await member(again);
    await getDb().prepare("UPDATE memberships SET status = 'void' WHERE id = ?").run(ended.id);
    expect(await askToFreeze(again.id, { membershipId: ended.id, from: day(3), until: day(12) })).toMatchObject({ ok: false, code: "FRZ_NOT_ACTIVE" });
  });

  it("tells the venue by its alert email only where it asked to hear of changes", async () => {
    await setBookingAlerts(venueId, { email: "desk@freezegym.test" });
    await setChangeAlerts(venueId, { changes: false });
    const u = await adult();
    const m = await member(u);
    expect((await askToFreeze(u.id, { membershipId: m.id, from: day(3), until: day(12) })).ok).toBe(true);
    expect(await mailsTo("desk@freezegym.test")).toEqual([]);
    await setChangeAlerts(venueId, { changes: true });
    const v = await adult();
    const m2 = await member(v);
    expect((await askToFreeze(v.id, { membershipId: m2.id, from: day(3), until: day(12) })).ok).toBe(true);
    const mails = await mailsTo("desk@freezegym.test");
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ kind: "staff_alert", subject: `A member asks to freeze membership ${m2.code}` });
    await setChangeAlerts(venueId, { changes: false });
  });
});

describe("deciding", () => {
  it("approving applies the suspension (its checks, the holder's email, the log); the member's reason is not copied into it", async () => {
    const u = await adult();
    const m = await member(u);
    const asked = await askToFreeze(u.id, { membershipId: m.id, from: day(5), until: day(14), reason: "Travelling for work" });
    if (!asked.ok) throw new Error(asked.error);
    const done = await decideFreeze(mgr(), asked.request.id, { decision: "approve" });
    expect(done).toMatchObject({ ok: true, request: { status: "approved", decidedBy: manager.name } });
    const s = await suspensionOn(m.id, day(7));
    expect(s).toMatchObject({ from: day(5), until: day(14) });
    expect(s!.reason).not.toContain("Travelling");
    expect(done.ok && done.request.suspensionId).toBe(s!.id);
    // The holder's account had the suspension's own email: one message, not two.
    const mails = await mailsTo(u.email);
    expect(mails.filter((x) => x.kind === "account_email")).toHaveLength(1);
    expect(mails[0].body).toContain(day(5));
    const log = await listActivity([venueId]);
    expect(log.some((e) => e.action === "membership.freeze_approved")).toBe(true);
    expect(log.some((e) => e.action === "membership.suspended")).toBe(true);
    // Approved: it shows on the account as such.
    expect((await freezableFor(u.id)).find((f) => f.membershipId === m.id)?.request).toMatchObject({ status: "approved" });
  });

  it("declining needs a reason, which the member is told by email in their language", async () => {
    const u = await adult();
    await getDb().prepare("UPDATE users SET locale = 'ms' WHERE id = ?").run(u.id);
    const m = await member(u);
    const asked = await askToFreeze(u.id, { membershipId: m.id, from: day(5), until: day(14) });
    if (!asked.ok) throw new Error(asked.error);
    expect(await decideFreeze(mgr(), asked.request.id, { decision: "decline" })).toMatchObject({ ok: false, code: "FRZ_DECLINE_REASON" });
    expect(await decideFreeze(mgr(), asked.request.id, { decision: "maybe" })).toMatchObject({ ok: false, code: "FRZ_DECISION" });
    const done = await decideFreeze(mgr(), asked.request.id, { decision: "decline", reason: "Peak season: no freezes in December" });
    expect(done).toMatchObject({ ok: true, request: { status: "declined", declineReason: "Peak season: no freezes in December" } });
    expect(await suspensionOn(m.id, day(7))).toBeNull();
    const mails = await mailsTo(u.email);
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toBe("Permintaan anda untuk membekukan keahlian di Freeze Gym");
    expect(mails[0].body).toContain("Peak season: no freezes in December");
  });

  it("a request whose first day has passed is not approved; the venue suspends by hand instead", async () => {
    const u = await adult();
    const m = await member(u);
    const asked = await askToFreeze(u.id, { membershipId: m.id, from: day(5), until: day(14) });
    if (!asked.ok) throw new Error(asked.error);
    await getDb().prepare("UPDATE membership_freeze_requests SET starts_on = ? WHERE id = ?").run(today(), asked.request.id);
    expect(await decideFreeze(mgr(), asked.request.id, { decision: "approve" })).toMatchObject({ ok: false, code: "FRZ_PAST", status: 409 });
  });

  it("through the routes: the desk reads the queue but is refused deciding; another venue's manager is refused; the manager decides", async () => {
    const u = await adult();
    const m = await member(u);
    const asked = await myRoute.POST(req("http://localhost/api/my/membership/freeze", "POST", u.cookie, { membershipId: m.id, from: day(8), until: day(20), reason: "Exams" }));
    expect(asked.status).toBe(201);
    const { request } = (await asked.json()) as { request: { id: number } };
    expect(((await (await myRoute.GET(req("http://localhost/api/my/membership/freeze", "GET", u.cookie))).json()) as { memberships: { membershipId: number; request: { status: string } }[] }).memberships.find((x) => x.membershipId === m.id)?.request.status).toBe("open");
    expect((await myRoute.GET(req("http://localhost/api/my/membership/freeze", "GET", null))).status).toBe(401);
    const seen = await queueRoute.GET(req(`http://localhost/api/admin/membership-freezes?venueId=${venueId}`, "GET", desk.cookie));
    expect(seen.status).toBe(200);
    expect(((await seen.json()) as { open: { id: number; reason: string }[] }).open.find((r) => r.id === request.id)?.reason).toBe("Exams");
    expect(managerOnly("POST", `/api/admin/membership-freezes/${request.id}`)).toBe(true);
    const byDesk = await decideVia(desk, request.id, { decision: "approve" });
    expect(byDesk.status).toBe(403);
    expect((await queueRoute.GET(req(`http://localhost/api/admin/membership-freezes?venueId=${venueId}`, "GET", outsider.cookie))).status).toBe(403);
    expect((await decideVia(outsider, request.id, { decision: "approve" })).status).toBe(403);
    const ok = await decideVia(manager, request.id, { decision: "approve" });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { membership: { suspensions: { from: string }[] } }).membership.suspensions.map((s) => s.from)).toContain(day(8));
    // Withdrawing by the route: nothing open is left to withdraw.
    expect((await myRoute.DELETE(req(`http://localhost/api/my/membership/freeze?id=${request.id}`, "DELETE", u.cookie))).status).toBe(409);
  });
});

describe("a child's own membership", () => {
  it("a guardian asks for it; a co-guardian who did not buy it may too, and hears the decision; an under-18 account does not ask", async () => {
    const mum = await adult("Mum");
    const dad = await adult("Dad");
    const kid = await addManaged(mum.id, { displayName: "Irfan Hakim", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok) throw new Error(kid.error);
    const { code } = (await createInvite(mum, kid.person.id, "guardian")) as { code: string };
    const accepted = await acceptInvite(dad, { code, relationship: "parent", authority: true });
    if (!accepted.ok) throw new Error(JSON.stringify(accepted));
    const m = await member(mum, { participantId: kid.person.id });
    expect((await freezableFor(dad.id)).find((f) => f.membershipId === m.id)).toMatchObject({ forName: "Irfan Hakim" });
    const asked = await askToFreeze(dad.id, { membershipId: m.id, from: day(4), until: day(12) });
    expect(asked).toMatchObject({ ok: true, request: { requestedAs: "guardian", holderParticipantName: "Irfan Hakim" } });
    if (!asked.ok) throw new Error(asked.error);
    expect((await decideFreeze(mgr(), asked.request.id, { decision: "approve" })).ok).toBe(true);
    // Mum's account bought it and has the suspension's email; Dad, who asked, hears it was approved.
    expect((await mailsTo(dad.email)).map((x) => x.subject)).toEqual(["Your request to freeze your membership at Freeze Gym is approved"]);
    expect((await mailsTo(mum.email)).filter((x) => x.body.includes(day(4)))).toHaveLength(1);

    const teen = await adult("Teen");
    await getDb().prepare("INSERT INTO player_profiles (user_id, adult) VALUES (?, 0) ON CONFLICT (user_id) DO UPDATE SET adult = 0").run(teen.id);
    const own = await member(teen);
    expect(await askToFreeze(teen.id, { membershipId: own.id, from: day(4), until: day(12) })).toMatchObject({ ok: false, code: "FRZ_ADULT", status: 403 });
  });
});

describe("the member's reason", () => {
  it("is in the account's export, cleared on erasure, and cleared 90 days after the request closed", async () => {
    const u = await adult();
    const m = await member(u);
    const asked = await askToFreeze(u.id, { membershipId: m.id, from: day(4), until: day(12), reason: "Pregnancy" });
    if (!asked.ok) throw new Error(asked.error);
    const data = await exportCustomerData(u.id);
    expect(data?.membershipFreezeRequests).toEqual([expect.objectContaining({ membership: m.code, reason: "Pregnancy", status: "open" })]);
    // Closed long ago: the retention run clears the reason, keeping the dates and outcome.
    await decideFreeze(mgr(), asked.request.id, { decision: "decline", reason: "Not this month" });
    await getDb().prepare("UPDATE membership_freeze_requests SET closed_at = now() - interval '91 days' WHERE id = ?").run(asked.request.id);
    await pruneOldData();
    const row = (await getDb().prepare("SELECT reason, status, starts_on FROM membership_freeze_requests WHERE id = ?").get(asked.request.id)) as { reason: string | null; status: string; starts_on: string };
    expect(row).toEqual({ reason: null, status: "declined", starts_on: day(4) });
    // Erased (the membership is not the account's, so it may close): an open request withdrawn, its reason gone, no longer naming the account.
    // Sold at the counter on the account's proved number, not linked to it: the account asks as its holder.
    const v = await adult();
    const m2 = await member(v, { userId: null });
    const open = await askToFreeze(v.id, { membershipId: m2.id, from: day(4), until: day(12), reason: "Moving house" });
    if (!open.ok) throw new Error(open.error);
    expect(await eraseCustomer(v.id)).toMatchObject({ ok: true });
    const gone = (await getDb().prepare("SELECT reason, status, requested_by_user_id FROM membership_freeze_requests WHERE id = ?").get(open.request.id)) as Record<string, unknown>;
    expect(gone).toEqual({ reason: null, status: "withdrawn", requested_by_user_id: null });
  });
});
