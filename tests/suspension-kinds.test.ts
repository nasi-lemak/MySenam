import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest, NextResponse } from "next/server";
import * as suspensionsRoute from "../src/app/api/admin/suspensions/route";
import { POST as checkRoute } from "../src/app/api/v1/entry/check/route";
import { POST as exitRoute } from "../src/app/api/v1/entry/exit/route";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { apiCaller, createApiKey } from "../src/lib/api-keys";
import { registerUser } from "../src/lib/auth";
import { updatePolicy } from "../src/lib/booking-policy";
import { getDb } from "../src/lib/db";
import { admitEntry, selfPerson } from "../src/lib/entries";
import { makeEntryCode } from "../src/lib/entry-codes";
import { createPlan } from "../src/lib/membership-plans";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createResources } from "../src/lib/resources";
import { createBooking, createVenue, issuePass, sellMembership } from "../src/lib/store";
import { counterSaleRefusal, liftBusiness, liftVenue, suspendBusiness, suspendVenue, venueSuspension } from "../src/lib/suspensions";
import { addDays, todayISO } from "../src/lib/time";

/**
 * The kinds of a venue's suspension at its doors (ADR 0105; lib/suspensions.ts `venueSuspension`, lib/entries.ts
 * `entryRefusal`, lib/entry-devices.ts): a hold for an unpaid invoice (commercial) and the owner's administrative suspension
 * let what customers already hold through the door and sell nothing new; the owner's security suspension lets nobody in by a
 * door, the self check-in or the desk's entry. Each kind on its own venue, and lifting it puts the doors back.
 */

let n = 0;
const today = todayISO();
let ownerCookie: string;

interface Gym {
  venueId: number;
  floor: number;
  court: number;
  plan: number;
  key: string;
  manager: { id: number; name: string };
}

async function gym(name: string): Promise<Gym> {
  const v = await createVenue({ name, area: "Petaling Jaya", address: `${++n} Jalan Gantung`, phone: `0314${String(n).padStart(6, "0")}`, openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  const venueId = v.venue.id;
  const r = await createResources({ venueId, sport: "gym", count: 1, offPeakRate: 10, peakRate: 10, capacity: 10, maxPlayers: 6 });
  if (!r.ok) throw new Error(r.error);
  expect((await updatePolicy({ court: r.courts[0].id }, { entryMode: true, entryPrice: 15, entrySelfCheckIn: true })).ok).toBe(true);
  const courts = await createResources({ venueId, sport: "badminton", count: 1, offPeakRate: 15, peakRate: 25 });
  if (!courts.ok) throw new Error(courts.error);
  const plan = await createPlan(venueId, { name: "Monthly", months: 1, price: 100, admitsEntry: true });
  if (!plan.ok) throw new Error(plan.error);
  const key = await createApiKey(venueId, { name: "Turnstile", scope: "entry", ownership: "venue" }, null);
  if (!key.ok) throw new Error(key.error);
  const m = await createAdmin({ name: `${name} Manager`, email: `m${++n}@kinds.test`, password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error("admin");
  return { venueId, floor: r.courts[0].id, court: courts.courts[0].id, plan: plan.plan.id, key: key.key, manager: { id: m.admin.id, name: m.admin.name } };
}

async function customer(name: string) {
  const phone = `0179${String(++n).padStart(6, "0")}`;
  const made = await registerUser({ name, email: `kind${n}@example.my`, phone, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET verified_phone = phone, phone_verified_at = now() WHERE id = ?").run(made.user.id);
  return { id: made.user.id, name, phone, code: await makeEntryCode(made.user.id) };
}

interface Holders {
  member: Awaited<ReturnType<typeof customer>>;
  passHolder: Awaited<ReturnType<typeof customer>>;
  passId: number;
  dayHolder: Awaited<ReturnType<typeof customer>>;
  walkIn: Awaited<ReturnType<typeof customer>>;
  bookingToken: string;
}

/** A member, a pass holder, a day pass holder, somebody with nothing, and a booking at 12:00 today, all bought before the suspension. */
async function holders(g: Gym): Promise<Holders> {
  const member = await customer("Mei Member");
  const sold = await sellMembership({ venueId: g.venueId, holderName: member.name, holderPhone: member.phone, startsOn: today, expiresOn: addDays(today, 30), price: 100, adminId: g.manager.id, tierId: g.plan, userId: member.id });
  if (!sold.ok) throw new Error(sold.error);
  const passHolder = await customer("Pat Pass");
  const dayHolder = await customer("Dina Day");
  const issue = async (who: { id: number; name: string; phone: string }, dayPass: boolean) => {
    const made = await issuePass({
      venueId: g.venueId,
      name: dayPass ? "Day pass" : "Ten visits",
      entries: dayPass ? 1 : 10,
      entryMinutes: null,
      price: 50,
      holderName: who.name,
      holderPhone: who.phone,
      expiresOn: addDays(today, 30),
      adminId: g.manager.id,
      userId: who.id,
      scope: dayPass ? "participant" : "booking",
      holderParticipantId: null,
      dayPass,
      paidVia: "Cash",
    });
    if (!made.ok) throw new Error(made.error);
    return made.pass.id;
  };
  const passId = await issue(passHolder, false);
  await issue(dayHolder, true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${today}T11:30:00+08:00`));
  const booking = await createBooking({ courtId: g.court, date: today, hours: [12], name: "Bea Booker", phone: `0179${String(++n).padStart(6, "0")}` });
  if (!booking.ok) throw new Error(booking.error);
  vi.useRealTimers();
  return { member, passHolder, passId, dayHolder, walkIn: await customer("Wally Walkin"), bookingToken: booking.booking.checkInToken! };
}

let ip = 1;
const post = (key: string, body: unknown, url = "/api/v1/entry/check") =>
  new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip++ % 250}` },
    body: JSON.stringify(body),
  });
const door = async (g: Gym, credential: string, at = g.floor) => (await (await checkRoute(post(g.key, { credential, door: at, record: true }))).json()) as { allow: boolean; reason: string };
/** The booking's door at 12:15, while it runs. */
async function bookingDoor(g: Gym, token: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${today}T12:15:00+08:00`));
  try {
    return await door(g, token, g.court);
  } finally {
    vi.useRealTimers();
  }
}
const desk = async (g: Gym, who: { id: number }, by: Parameters<typeof admitEntry>[0]["by"], channel: "desk" | "self" = "desk") =>
  admitEntry({ courtId: g.floor, person: (await selfPerson(who.id))!, by, channel, staff: channel === "desk" ? g.manager : null });
const writeKey = async (g: Gym) => {
  const k = await createApiKey(g.venueId, { name: "Booking site", scope: "write", ownership: "venue" }, null);
  if (!k.ok) throw new Error(k.error);
  return k.key;
};

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const owner = (await listAdmins()).find((a) => a.venueId === null && a.businessId === null)!;
  ownerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(owner.id)).token}`;
});
afterEach(async () => {
  vi.useRealTimers();
  await resetRateLimits();
});

/** What customers already hold lets them in; nothing new is sold, through the door or anywhere this change touches. */
async function admitsWhatIsHeld(g: Gym, h: Holders) {
  expect(await door(g, h.member.code)).toMatchObject({ allow: true, reason: "membership" });
  expect(await door(g, h.passHolder.code)).toMatchObject({ allow: true, reason: "pass" });
  expect(await door(g, h.dayHolder.code)).toMatchObject({ allow: true, reason: "day_pass" });
  expect(await bookingDoor(g, h.bookingToken)).toMatchObject({ allow: true, reason: "booking" });
  // Somebody with nothing: a door never sells, the self check-in never sells an entry, and now neither does the desk.
  expect(await door(g, h.walkIn.code)).toMatchObject({ allow: false, reason: "nothing_admits" });
  expect(await desk(g, h.walkIn, { kind: "walk_in", via: "cash" })).toMatchObject({ ok: false, code: "NBK_SUSPENDED_NO_SALE" });
  expect(await desk(g, h.walkIn, { kind: "walk_in", via: "cash" }, "self")).toMatchObject({ ok: false, code: "NBK_SELF_PAID" });
  // Nothing was sold or let in for them.
  expect(await getDb().prepare("SELECT 1 FROM entries WHERE venue_id = ? AND phone_key(phone) = phone_key(?)").all(g.venueId, h.walkIn.phone)).toEqual([]);
  expect(await counterSaleRefusal(g.venueId)).toMatchObject({ code: "FX11_SALES_SUSPENDED" });
  const asWriter = await apiCaller(new NextRequest("http://localhost/api/v1/bookings", { method: "POST", headers: { authorization: `Bearer ${await writeKey(g)}` } }), "write");
  expect(asWriter instanceof NextResponse && asWriter.status).toBe(403);
}

describe("an administrative suspension", () => {
  it("lets held bookings, memberships, passes and day passes in, sells nothing new, and the desk's held entries still work", async () => {
    const g = await gym("Admin Gym");
    const h = await holders(g);
    expect(await suspendVenue(g.venueId, "Complaints under review", "administrative")).toMatchObject({ ok: true });
    expect(await venueSuspension(g.venueId)).toEqual({ kind: "administrative", reason: "Complaints under review" });
    await admitsWhatIsHeld(g, h);
    // Out by the door as ever.
    expect(await (await exitRoute(post(g.key, { credential: h.member.code, door: g.floor }, "/api/v1/entry/exit"))).json()).toEqual({ allow: true, reason: "checked_out" });
    // The desk lets the member in on their membership.
    expect(await desk(g, h.member, { kind: "membership" })).toMatchObject({ ok: true });
  });

  it("is what an owner's suspension recorded before kinds were kept reads as", async () => {
    const g = await gym("Old Suspension Gym");
    await getDb().prepare("UPDATE venues SET suspended_at = now(), suspended_by = 'owner', suspended_reason = 'Old', suspension_kind = NULL WHERE id = ?").run(g.venueId);
    expect(await venueSuspension(g.venueId)).toEqual({ kind: "administrative", reason: "Old" });
  });
});

describe("a hold for an unpaid invoice (commercial)", () => {
  it("lets what customers hold in and sells nothing new", async () => {
    const g = await gym("Owing Gym");
    const h = await holders(g);
    // The state lib/payment-holds.ts writes for an invoice overdue past its grace.
    await getDb().prepare("UPDATE venues SET suspended_at = now(), suspended_by = 'payment', suspended_reason = NULL WHERE id = ?").run(g.venueId);
    expect(await venueSuspension(g.venueId)).toEqual({ kind: "commercial", reason: null });
    await admitsWhatIsHeld(g, h);
  });
});

describe("a security suspension", () => {
  it("lets nobody in by a door, the self check-in or the desk; people can still go out; lifting it puts the doors back", async () => {
    const g = await gym("Locked Gym");
    const h = await holders(g);
    expect(await door(g, h.member.code)).toMatchObject({ allow: true, reason: "membership" });

    const res = await suspensionsRoute.POST(
      new NextRequest("http://localhost/api/admin/suspensions", {
        method: "POST",
        headers: { cookie: ownerCookie, "content-type": "application/json" },
        body: JSON.stringify({ venueId: g.venueId, action: "suspend", kind: "security", reason: "Door keys leaked" }),
      })
    );
    expect(res.status).toBe(200);
    expect(await venueSuspension(g.venueId)).toEqual({ kind: "security", reason: "Door keys leaked" });
    const log = (await listActivity([g.venueId])).find((a) => a.action === "venue.suspended");
    expect(log?.detail).toContain("for security");

    expect(await door(g, h.passHolder.code)).toEqual({ allow: false, reason: "suspended" });
    expect(await door(g, h.dayHolder.code)).toEqual({ allow: false, reason: "suspended" });
    expect(await bookingDoor(g, h.bookingToken)).toEqual({ allow: false, reason: "suspended" });
    // Nothing spent by a refusal.
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM pass_entries WHERE pass_id = ?").get(h.passId)) as { n: number }).n).toBe(0);
    expect(await desk(g, h.passHolder, { kind: "pass", passId: h.passId })).toMatchObject({ ok: false, code: "VENUE_SECURITY_SUSPENDED" });
    expect(await desk(g, h.passHolder, { kind: "pass", passId: h.passId }, "self")).toMatchObject({ ok: false, code: "VENUE_SECURITY_SUSPENDED" });
    // The member let in before it goes out.
    expect(await (await exitRoute(post(g.key, { credential: h.member.code, door: g.floor }, "/api/v1/entry/exit"))).json()).toEqual({ allow: true, reason: "checked_out" });
    // The door's log says why, in words staff read.
    const events = (await getDb().prepare("SELECT reason FROM entry_device_events WHERE venue_id = ? AND NOT allowed").all(g.venueId)) as { reason: string }[];
    expect(events.map((e) => e.reason)).toEqual(["suspended", "suspended", "suspended"]);

    expect(await liftVenue(g.venueId)).toEqual({ ok: true });
    expect(await venueSuspension(g.venueId)).toBeNull();
    expect(await door(g, h.passHolder.code)).toMatchObject({ allow: true, reason: "pass" });
  });

  it("from a whole business holds every branch's doors, and an administrative one there does not", async () => {
    const business = ((await getDb().prepare("INSERT INTO businesses (name) VALUES ('Kinds Group') RETURNING id").get()) as { id: number }).id;
    const g = await gym("Branch Gym");
    await getDb().prepare("UPDATE venues SET business_id = ? WHERE id = ?").run(business, g.venueId);
    const h = await holders(g);
    expect(await suspendBusiness(business, "Gateway compromised", "security")).toMatchObject({ ok: true });
    expect(await venueSuspension(g.venueId)).toEqual({ kind: "security", reason: "Gateway compromised" });
    expect(await door(g, h.member.code)).toEqual({ allow: false, reason: "suspended" });
    expect(await liftBusiness(business)).toEqual({ ok: true });
    expect(await suspendBusiness(business, "Paperwork review", "administrative")).toMatchObject({ ok: true });
    expect(await venueSuspension(g.venueId)).toEqual({ kind: "administrative", reason: "Paperwork review" });
    expect(await door(g, h.member.code)).toMatchObject({ allow: true, reason: "membership" });
  });

  it("is one of two kinds the owner chooses; anything else is refused", async () => {
    const g = await gym("Kindless Gym");
    const res = await suspensionsRoute.POST(
      new NextRequest("http://localhost/api/admin/suspensions", {
        method: "POST",
        headers: { cookie: ownerCookie, "content-type": "application/json" },
        body: JSON.stringify({ venueId: g.venueId, action: "suspend", kind: "commercial", reason: "Pretend invoice" }),
      })
    );
    expect(res.status).toBe(400);
    expect(await venueSuspension(g.venueId)).toBeNull();
  });
});
