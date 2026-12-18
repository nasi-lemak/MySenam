import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { registerUser } from "../src/lib/auth";
import { claim, occupantsOn, release, releaseExpiredOffers } from "../src/lib/claims";
import { getDb, withTransaction } from "../src/lib/db";
import { createGroupPlan } from "../src/lib/group-plans";
import { rangeLiteral } from "../src/lib/interval";
import { createBooking, createCourt, getAdminSlots, getAvailability, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

const zone = "Asia/Kuala_Lumpur";
const span = { start: 600, end: 660 };
let sequence = 0;

// Construct the private source directly. No approval/customer endpoint exists.
async function fixture(expired = false) {
  const n = ++sequence;
  const venue = (await listVenues())[0];
  const made = await createCourt({ venueId: venue.id, name: "Recruitment fixture " + n, sport: "badminton", offPeakRate: 20, peakRate: 30 });
  if (!made.ok) throw new Error(made.error);
  const court = made.court;
  const user = await registerUser({ name: "Host " + n, email: "recruitment-" + n + "@example.my", phone: "017886" + String(n).padStart(4, "0"), password: "an example password" });
  if (!user.ok) throw new Error(user.error);
  const date = addDays(todayISO(zone), 5);
  const planId = await createGroupPlan(user.user.id, {
    choices: { sport: "badminton", area: "", fromHour: 10, toHour: 12, minutes: 60, people: 4 },
    dates: [date, addDays(date, 1)],
  });
  const expiresAt = new Date(Date.now() + (expired ? -1 : 30) * 60_000);
  const createdAt = new Date(expiresAt.getTime() - 30 * 60_000);
  const db = getDb();
  const during = rangeLiteral(date, span.start, span.end, zone);
  // A synthetic approved request is needed now that every hold is bound to
  // approval evidence. These fixtures test the lower-level claim ledger.
  const approval = await db.prepare(`
    INSERT INTO group_plan_recruitment_requests (plan_id, owner_id, venue_id, court_id, proposal_generation, recovery_revision,
      slot_date, start_min, end_min, requested_minutes, requested_at, request_expires_at,
      approved_at, grant_expires_at, resale_minutes, approved_during)
    VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, 30, ?::timestamptz - INTERVAL '1 minute', ?::timestamptz + INTERVAL '10 minutes',
      ?::timestamptz, ?::timestamptz, 120, ?::tstzrange) RETURNING id
  `).get(planId, user.user.id, venue.id, court.id, date, span.start, span.end, createdAt.toISOString(),
    createdAt.toISOString(), createdAt.toISOString(), expiresAt.toISOString(), during) as { id: number };
  const row = await db.prepare(
    "INSERT INTO group_plan_recruitment_holds (approval_request_id, plan_id, owner_id, venue_id, court_id, recovery_revision, during, expires_at, created_at) VALUES (?, ?, ?, ?, ?, 0, ?::tstzrange, ?::timestamptz, ?::timestamptz) RETURNING id"
  ).get(approval.id, planId, user.user.id, venue.id, court.id, during, expiresAt.toISOString(), createdAt.toISOString()) as { id: number };
  const source = { kind: "recruitment" as const, recruitmentHoldId: row.id };
  const request = { court, source, date, span, zone, expiresAt };
  const put = () => withTransaction(() => claim(request));
  const booking = () => createBooking({ courtId: court.id, date, start: span.start, end: span.end, name: "Another player", phone: "012886" + String(n).padStart(4, "0") });
  return { venue, court, date, planId, userId: user.user.id, expiresAt, source, request, put, booking };
}

describe("staged group-plan recruitment claims", () => {
  it("holds actual court time without creating a booking or exposing the plan token", async () => {
    const f = await fixture();
    await f.put();
    const held = (await occupantsOn([f.court], f.date, zone)).get(f.court.id)!;
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ kind: "recruitment", bookingId: null, span });
    expect(JSON.stringify(held)).not.toContain(f.planId);
    const slot = (await getAvailability(f.venue.id, f.date)).find((r) => r.court.id === f.court.id)!.slots.find((s) => s.hour === 10)!;
    expect(slot).toMatchObject({ available: false, booked: 1 });
    const staff = (await getAdminSlots(f.venue.id, f.date)).find((r) => r.court.id === f.court.id)!;
    expect(JSON.stringify(staff)).toContain('"kind":"recruitment"');
    expect(JSON.stringify(staff)).not.toContain(f.planId);
    expect(await f.booking()).toMatchObject({ ok: false });
    expect(await getDb().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE court_id = ?").get(f.court.id)).toMatchObject({ n: 0 });
    expect(await release(f.source)).toBeGreaterThan(0);
    await expect(f.put()).rejects.toMatchObject({ code: "23514" });
    expect(await f.booking()).toMatchObject({ ok: true });
  });

  it("cannot claim time already held by a normal booking", async () => {
    const f = await fixture();
    expect(await f.booking()).toMatchObject({ ok: true });
    await expect(f.put()).rejects.toMatchObject({ code: "23P01" });
  });

  it("stops displaying expired claims and frees the physical ledger on expiry", async () => {
    const f = await fixture(true);
    await f.put();
    expect((await occupantsOn([f.court], f.date, zone)).get(f.court.id)).toEqual([]);
    expect(await releaseExpiredOffers(f.court.id)).toBeGreaterThan(0);
    expect(await getDb().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE plan_id = ?").get(f.planId)).toMatchObject({ release_reason: "expired" });
    expect(await getDb().prepare("SELECT court_id FROM recruitment_freed_court_days WHERE court_id = ? AND slot_date = ?").get(f.court.id, f.date)).toMatchObject({ court_id: f.court.id });
    expect(await f.booking()).toMatchObject({ ok: true });
    expect(await release(f.source)).toBe(0);
  });

  it("clears an expired conflicting claim on ordinary checkout", async () => {
    const f = await fixture(true);
    await f.put();
    expect(await f.booking()).toMatchObject({ ok: true });
    expect(await getDb().prepare("SELECT COUNT(*)::int AS n FROM claims WHERE recruitment_hold_id = ? AND active").get(f.source.recruitmentHoldId)).toMatchObject({ n: 0 });
    expect(await getDb().prepare("SELECT release_reason FROM group_plan_recruitment_requests WHERE plan_id = ?").get(f.planId)).toMatchObject({ release_reason: "expired" });
  });

  it("refuses partial, open-ended, mismatched-expiry and changed-slot claims", async () => {
    const f = await fixture();
    const bad = (overrides: Partial<typeof f.request> & { openEnded?: boolean; onlySpaces?: number[] }) =>
      withTransaction(() => claim({ ...f.request, ...overrides }));
    await expect(bad({ onlySpaces: [] })).rejects.toThrow("whole-court");
    await expect(bad({ openEnded: true })).rejects.toThrow("whole-court");
    await expect(bad({ expiresAt: new Date(f.expiresAt.getTime() + 60_000) })).rejects.toMatchObject({ code: "23503" });
    await expect(bad({ span: { start: 660, end: 720 } })).rejects.toMatchObject({ code: "23503" });
    expect((await occupantsOn([f.court], f.date, zone)).get(f.court.id)).toEqual([]);
  });

  it("keeps one hold record for the lifetime of a plan and erases its capacity on plan deletion", async () => {
    const f = await fixture();
    await f.put();
    const db = getDb();
    await expect(db.prepare(
      "INSERT INTO group_plan_recruitment_holds (approval_request_id, plan_id, owner_id, venue_id, court_id, recovery_revision, during, expires_at, created_at) SELECT approval_request_id, plan_id, owner_id, venue_id, court_id, recovery_revision, during, expires_at, created_at FROM group_plan_recruitment_holds WHERE id = ?"
    ).run(f.source.recruitmentHoldId)).rejects.toMatchObject({ code: "23505" });
    await db.prepare("DELETE FROM group_plans WHERE id = ?").run(f.planId);
    expect((await occupantsOn([f.court], f.date, zone)).get(f.court.id)).toEqual([]);
    expect(await f.booking()).toMatchObject({ ok: true });
  });
});
