import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest, NextResponse } from "next/server";
import { POST as checkRoute } from "../src/app/api/v1/entry/check/route";
import { POST as exitRoute } from "../src/app/api/v1/entry/exit/route";
import { GET as occupancyGet } from "../src/app/api/v1/occupancy/route";
import { POST as selfCheckInRoute } from "../src/app/api/checkin/route";
import { GET as bookingsGet } from "../src/app/api/v1/bookings/route";
import * as codeRoute from "../src/app/api/my/entry-code/route";
import { createAdmin } from "../src/lib/admin-auth";
import { apiCaller, createApiKey, listApiKeys } from "../src/lib/api-keys";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { updatePolicy } from "../src/lib/booking-policy";
import { getDb } from "../src/lib/db";
import { admitEntry, entryDecision, openEntries } from "../src/lib/entries";
import { entryCheck } from "../src/lib/entry-devices";
import { entryCodeStatus, makeEntryCode, showOrMakeEntryCode, userForEntryCode } from "../src/lib/entry-codes";
import { createPlan } from "../src/lib/membership-plans";
import { suspendMembership } from "../src/lib/membership-suspensions";
import { eraseCustomer, exportCustomerData } from "../src/lib/privacy";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createResources } from "../src/lib/resources";
import { accessGivenTo, createBooking, createVenue, recordInduction, sellMembership, setPaymentStatus, updateCourt, updateVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { setWaiver } from "../src/lib/waivers";

/**
 * A venue's own door, turnstile or gate asking MySenam whether a person may come in now, and telling it who went out (ADR 0090;
 * lib/entry-devices.ts, lib/entry-codes.ts): the self check-in's and the door code's own rules, never a second set; a key that
 * reaches nothing else and that no other key stands in for; no personal data in an answer; every answer logged.
 */

let manager: { id: number; name: string };
let n = 0;
const today = todayISO();

interface Place {
  venueId: number;
  gym: number;
  planId: number;
  key: string;
}

/** A venue with a gym floor taking entries (self check-in on), a plan that admits, and a key for its door. */
async function place(name: string): Promise<Place> {
  const v = await createVenue({ name, area: "Petaling Jaya", address: `${++n} Jalan Pintu`, phone: `0312${String(n).padStart(6, "0")}`, openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  const r = await createResources({ venueId: v.venue.id, sport: "gym", count: 1, offPeakRate: 10, peakRate: 10, capacity: 10, maxPlayers: 6 });
  if (!r.ok) throw new Error(r.error);
  const gym = r.courts[0].id;
  expect((await updatePolicy({ court: gym }, { entryMode: true, entryPrice: 0, entrySelfCheckIn: true })).ok).toBe(true);
  const plan = await createPlan(v.venue.id, { name: "Gym monthly", months: 1, price: 100, admitsEntry: true });
  if (!plan.ok) throw new Error(plan.error);
  const key = await createApiKey(v.venue.id, { name: "Front turnstile", scope: "entry", ownership: "venue" }, null);
  if (!key.ok) throw new Error(key.error);
  return { venueId: v.venue.id, gym, planId: plan.plan.id, key: key.key };
}

async function customer(name: string) {
  const phone = `0177${String(++n).padStart(6, "0")}`;
  const made = await registerUser({ name, email: `door${n}@example.my`, phone, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET verified_phone = phone, phone_verified_at = now() WHERE id = ?").run(made.user.id);
  return { id: made.user.id, name, phone, email: `door${n}@example.my`, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function member(p: Place, who: { id: number; name: string; phone: string }) {
  const sold = await sellMembership({ venueId: p.venueId, holderName: who.name, holderPhone: who.phone, startsOn: today, expiresOn: addDays(today, 30), price: 100, adminId: manager.id, tierId: p.planId, userId: who.id });
  if (!sold.ok) throw new Error(sold.error);
  return sold.membership;
}

let ip = 1;
const post = (url: string, key: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip++ % 250}` },
    body: JSON.stringify(body),
  });
async function check(p: Place, body: Record<string, unknown>) {
  const res = await checkRoute(post("/api/v1/entry/check", p.key, body));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

beforeAll(async () => {
  const anchor = await createVenue({ name: "Door Anchor", area: "PJ", address: "0 Jalan Pintu", phone: "0312000000" });
  if (!anchor.ok) throw new Error(anchor.error);
  const m = await createAdmin({ name: "Mira Manager", email: "manager@door.test", password: "a long enough password", venueId: anchor.venue.id, role: "manager" });
  if (!m.ok) throw new Error("admin");
  manager = { id: m.admin.id, name: m.admin.name };
});

afterEach(async () => {
  vi.useRealTimers();
  await resetRateLimits();
});

describe("a key for a door or turnstile", () => {
  it("calls the entry endpoints and nothing else; no other key calls them", async () => {
    const p = await place("Scope Gym");
    expect(p.key).toMatch(/^ms_e_/);
    const read = await createApiKey(p.venueId, { name: "Desk screen", scope: "read", ownership: "venue" }, null);
    if (!read.ok) throw new Error(read.error);
    // The door's key reads no bookings, and no venue (the MCP server connects with `availability`).
    const bookings = await bookingsGet(new NextRequest(`http://localhost/api/v1/bookings?from=${today}&to=${today}`, { headers: { authorization: `Bearer ${p.key}` } }));
    expect(bookings.status).toBe(403);
    expect(((await bookings.json()) as { error: string }).error).toContain("door or turnstile");
    const asMcp = await apiCaller(new NextRequest("http://localhost/api/mcp", { headers: { authorization: `Bearer ${p.key}` } }), "availability");
    expect(asMcp instanceof NextResponse && asMcp.status).toBe(403);
    // A read key (or a write key) lets nobody in.
    const byRead = await checkRoute(post("/api/v1/entry/check", read.key, { credential: "mse_" + "x".repeat(32) }));
    expect(byRead.status).toBe(403);
    const exitByRead = await exitRoute(post("/api/v1/entry/exit", read.key, { credential: "mse_" + "x".repeat(32) }));
    expect(exitByRead.status).toBe(403);
    // A lights controller's occupancy key lets nobody in and closes nobody's entry, and the door's key sees no occupancy.
    const lights = await createApiKey(p.venueId, { name: "Court lights", scope: "occupancy", ownership: "venue" }, null);
    if (!lights.ok) throw new Error(lights.error);
    for (const route of [checkRoute, exitRoute]) {
      const res = await route(post(route === checkRoute ? "/api/v1/entry/check" : "/api/v1/entry/exit", lights.key, { credential: "mse_" + "x".repeat(32), door: p.gym, record: true }));
      expect(res.status).toBe(403);
    }
    const occ = await occupancyGet(new NextRequest(`http://localhost/api/v1/occupancy?from=${today}&to=${today}`, { headers: { authorization: `Bearer ${p.key}` } }));
    expect(occ.status).toBe(403);
    expect(await getDb().prepare("SELECT 1 FROM entry_device_events WHERE venue_id = ?").all(p.venueId)).toEqual([]);
    // A malformed request.
    expect((await check(p, {})).status).toBe(400);
    expect((await check(p, { credential: "mse_x", record: "yes" })).status).toBe(400);
  });

  it("has a door's budget: 600 a minute per key, then 429", async () => {
    const p = await place("Busy Gym");
    const ask = () => apiCaller(new NextRequest("http://localhost/api/v1/entry/check", { method: "POST", headers: { authorization: `Bearer ${p.key}` } }), "entry");
    for (let i = 0; i < 600; i++) expect((await ask()) instanceof NextResponse).toBe(false);
    const over = await ask();
    expect(over instanceof NextResponse && over.status).toBe(429);
  }, 120_000);

  it("bound to one door answers for that door only, whatever a request names, in and out (migration 0460)", async () => {
    const p = await place("Bound Gym");
    const second = await createResources({ venueId: p.venueId, sport: "gym", count: 1, offPeakRate: 10, peakRate: 10, capacity: 10, maxPlayers: 6 });
    if (!second.ok) throw new Error(second.error);
    const studio = second.courts[0].id;
    expect((await updatePolicy({ court: studio }, { entryMode: true, entryPrice: 0, entrySelfCheckIn: true })).ok).toBe(true);
    // Only a door's key takes a door, and only one of the venue's own.
    const elsewhere = await place("Bound Elsewhere");
    expect(await createApiKey(p.venueId, { name: "Lights", scope: "occupancy", door: p.gym }, null)).toMatchObject({ ok: false, error: "Only a key for a door or turnstile can be bound to a door." });
    expect(await createApiKey(p.venueId, { name: "Stolen door", scope: "entry", door: elsewhere.gym }, null)).toMatchObject({ ok: false, error: "That door is not one of this venue's courts or resources." });
    const made = await createApiKey(p.venueId, { name: "Studio reader", scope: "entry", ownership: "venue", door: String(studio) }, null);
    if (!made.ok) throw new Error(made.error);
    expect(made.record.entryCourtId).toBe(studio);
    expect((await listApiKeys(p.venueId)).find((k) => k.id === made.record.id)).toMatchObject({ entryCourtId: studio });
    expect((await listApiKeys(p.venueId)).find((k) => k.prefix === p.key.slice(0, 10))).toMatchObject({ entryCourtId: null });
    const bound: Place = { ...p, key: made.key };
    const who = await customer("Bina Bound");
    await member(p, who);
    const code = await makeEntryCode(who.id);
    // Another door named, or none: the gym floor is not this key's door, and nobody is let in there on the record.
    expect((await check(bound, { credential: code, door: p.gym, record: true })).body).toEqual({ allow: false, reason: "wrong_door" });
    expect(await openEntries(p.venueId)).toEqual([]);
    // No door named: the key's own door, never the venue's first that admits.
    const ok = await check(bound, { credential: code, record: true });
    expect(ok.body).toMatchObject({ allow: true, reason: "membership", recorded: true });
    expect((await openEntries(p.venueId)).map((e) => e.courtId)).toEqual([studio]);
    // The venue-wide key still answers for any door; the bound one cannot close an entry by naming another.
    expect((await check(p, { credential: code, door: p.gym, record: true })).body).toMatchObject({ allow: true, recorded: true });
    expect(await openEntries(p.venueId)).toHaveLength(2);
    const wrongOut = await exitRoute(post("/api/v1/entry/exit", bound.key, { credential: code, door: p.gym }));
    expect(await wrongOut.json()).toEqual({ allow: true, reason: "not_in" });
    expect(await openEntries(p.venueId)).toHaveLength(2);
    // Out by its own door (named or not): only that door's entry closes.
    const out = await exitRoute(post("/api/v1/entry/exit", bound.key, { credential: code }));
    expect(await out.json()).toEqual({ allow: true, reason: "checked_out" });
    expect((await openEntries(p.venueId)).map((e) => e.courtId)).toEqual([p.gym]);
    const logged = (await getDb().prepare("SELECT court_id, action, reason FROM entry_device_events WHERE key_id = ? ORDER BY id").all(made.record.id)) as Record<string, unknown>[];
    expect(logged).toEqual([
      { court_id: null, action: "check", reason: "wrong_door" },
      { court_id: studio, action: "check", reason: "membership" },
      { court_id: null, action: "exit", reason: "not_in" },
      { court_id: studio, action: "exit", reason: "checked_out" },
    ]);
  });
});

describe("an entry with no set time at the door", () => {
  it("lets a member in by their entry code, with only a short name and until when, and logs it without personal data", async () => {
    const p = await place("Iron Den");
    const who = await customer("Nur Aisyah Rahman");
    await member(p, who);
    const code = await makeEntryCode(who.id);
    const { status, body } = await check(p, { credential: code, door: p.gym });
    expect(status).toBe(200);
    expect(body).toMatchObject({ allow: true, reason: "membership", name: "Nur A." });
    expect(Date.parse(body.until as string)).toBeGreaterThan(Date.now());
    const said = JSON.stringify(body);
    for (const secret of [who.phone, who.email, "Rahman", "Aisyah", code]) expect(said).not.toContain(secret);
    // Asked, not recorded: nobody is in yet.
    expect(await openEntries(p.venueId)).toEqual([]);
    const logged = (await getDb().prepare("SELECT * FROM entry_device_events WHERE venue_id = ? ORDER BY id").all(p.venueId)) as Record<string, unknown>[];
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ action: "check", allowed: true, reason: "membership", user_id: who.id, court_id: p.gym, recorded: false });
    expect(Object.keys(logged[0]).sort()).toEqual(["action", "allowed", "at", "booking_id", "court_id", "entry_id", "id", "key_id", "reason", "recorded", "user_id", "venue_id"]);
  });

  it("with record: true lets them in on the record (channel device), the desk sees it, and the exit closes it", async () => {
    const p = await place("Record Gym");
    const who = await customer("Farid Osman");
    await member(p, who);
    const code = await makeEntryCode(who.id);
    const first = await check(p, { credential: code, door: p.gym, record: true });
    expect(first.body).toMatchObject({ allow: true, reason: "membership", recorded: true });
    const inNow = await openEntries(p.venueId);
    expect(inNow).toHaveLength(1);
    expect(inNow[0]).toMatchObject({ courtId: p.gym, channel: "device", admittedBy: "membership" });
    // Through the door again while in: open, nothing new recorded.
    const again = await check(p, { credential: code, door: p.gym, record: true });
    expect(again.body).toMatchObject({ allow: true, reason: "already_in", recorded: false });
    expect(await openEntries(p.venueId)).toHaveLength(1);
    // An invalid explicit door never expands an exit into a venue-wide checkout.
    const other = await place("Wrong Exit Gym");
    const wrong = await exitRoute(post("/api/v1/entry/exit", p.key, { credential: code, door: other.gym }));
    expect(await wrong.json()).toEqual({ allow: true, reason: "not_in" });
    expect(await openEntries(p.venueId)).toHaveLength(1);
    // Out by the door: the entry closes, so occupancy is right without the longest stay.
    const out = await exitRoute(post("/api/v1/entry/exit", p.key, { credential: code, door: p.gym }));
    expect(await out.json()).toEqual({ allow: true, reason: "checked_out" });
    expect(await openEntries(p.venueId)).toEqual([]);
    const row = (await getDb().prepare("SELECT out_reason, channel FROM entries WHERE venue_id = ?").get(p.venueId)) as { out_reason: string; channel: string };
    expect(row).toEqual({ out_reason: "device_exit", channel: "device" });
    // Out again: nothing to close, still let out.
    const twice = await exitRoute(post("/api/v1/entry/exit", p.key, { credential: code }));
    expect(await twice.json()).toEqual({ allow: true, reason: "not_in" });
    const unknown = await exitRoute(post("/api/v1/entry/exit", p.key, { credential: "nonsense" }));
    expect(await unknown.json()).toEqual({ allow: true, reason: "unknown_credential" });
  });

  it("refuses with a reason: no membership, an expired one, a suspended one", async () => {
    const p = await place("Refusing Gym");
    const none = await customer("Nobody Here");
    expect((await check(p, { credential: await makeEntryCode(none.id), door: p.gym })).body).toEqual({ allow: false, reason: "nothing_admits" });
    const lapsed = await customer("Lapsed Lim");
    const ended = await member(p, lapsed);
    await getDb().prepare("UPDATE memberships SET starts_on = ?, expires_on = ? WHERE id = ?").run(addDays(today, -40), addDays(today, -10), ended.id);
    expect((await check(p, { credential: await makeEntryCode(lapsed.id), door: p.gym })).body).toEqual({ allow: false, reason: "nothing_admits" });
    const paused = await customer("Paused Priya");
    const m = await member(p, paused);
    expect((await suspendMembership(manager, m.id, { from: today, until: addDays(today, 2), reason: "Behaviour review" })).ok).toBe(true);
    const refused = await check(p, { credential: await makeEntryCode(paused.id), door: p.gym, record: true });
    expect(refused.body).toEqual({ allow: false, reason: "nothing_admits" });
    expect(await openEntries(p.venueId)).toEqual([]);
  });

  it("refuses where the venue's waiver is not agreed, and at another venue's door", async () => {
    const p = await place("Waiver Gym");
    const other = await place("Other Gym");
    const who = await customer("Wira Waiver");
    await member(p, who);
    const code = await makeEntryCode(who.id);
    expect((await setWaiver(p.venueId, "Lifting is at your own risk. Use the collars and ask for a spotter.")).ok).toBe(true);
    expect((await check(p, { credential: code, door: p.gym })).body).toEqual({ allow: false, reason: "waiver_needed" });
    // Another venue's resource is not this key's door, and its own door does not know them.
    expect((await check(p, { credential: code, door: other.gym })).body).toEqual({ allow: false, reason: "wrong_door" });
    expect((await check(other, { credential: code, door: other.gym })).body).toEqual({ allow: false, reason: "nothing_admits" });
  });

  it("when nobody is on the counter, asks the induction, the same for the door and the self check-in (one function)", async () => {
    const p = await place("Night Gym");
    const who = await customer("Owl Ong");
    await member(p, who);
    const code = await makeEntryCode(who.id);
    expect((await updateVenue(p.venueId, { staffedFrom: 0, staffedTo: 0 })).ok).toBe(true);
    expect((await check(p, { credential: code, door: p.gym, record: true })).body).toEqual({ allow: false, reason: "induction_needed" });
    const self = await admitEntry({ courtId: p.gym, person: { participantId: null, name: who.name, phone: who.phone, userId: who.id }, by: { kind: "membership" }, channel: "self" });
    expect(self).toMatchObject({ ok: false, code: "NBK_INDUCTION" });
    // The desk is somebody standing there: no induction asked.
    const desk = await entryDecision({ courtId: p.gym, person: { participantId: null, name: who.name, phone: who.phone }, by: { kind: "membership" }, channel: "desk" });
    expect(desk).toMatchObject({ ok: true });
    expect((await recordInduction({ venueId: p.venueId, phone: who.phone, name: who.name })).ok).toBe(true);
    expect((await check(p, { credential: code, door: p.gym, record: true })).body).toMatchObject({ allow: true, reason: "membership", recorded: true });
  });

  it("a code made new replaces the old one at once, and erasure stops it", async () => {
    const p = await place("Rotate Gym");
    const who = await customer("Rina Rotate");
    await member(p, who);
    const old = await makeEntryCode(who.id);
    expect(await showOrMakeEntryCode(who.id)).toBe(old);
    const fresh = await makeEntryCode(who.id);
    expect(fresh).not.toBe(old);
    expect((await check(p, { credential: old, door: p.gym })).body).toEqual({ allow: false, reason: "unknown_credential" });
    expect((await check(p, { credential: fresh, door: p.gym })).body).toMatchObject({ allow: true });
    // Only its hash and a sealed copy are kept.
    const row = (await getDb().prepare("SELECT token_hash, sealed FROM entry_codes WHERE user_id = ?").get(who.id)) as { token_hash: string; sealed: string };
    expect(JSON.stringify(row)).not.toContain(fresh);
    // The export says it has one, never the code; erasure stops it and unlinks the door's log.
    const data = await exportCustomerData(who.id);
    expect(JSON.stringify(data)).not.toContain(fresh);
    expect((data as unknown as { entryCode: unknown }).entryCode).toMatchObject({ madeAt: expect.any(String) });
    expect((data as unknown as { doorEvents: unknown[] }).doorEvents.length).toBeGreaterThan(0);
    // An account with nothing live to keep it is erased: its code stops, and the door's log no longer names it.
    const gone = await customer("Erin Erased");
    const goneCode = await makeEntryCode(gone.id);
    expect((await check(p, { credential: goneCode, door: p.gym })).body).toEqual({ allow: false, reason: "nothing_admits" });
    expect((await eraseCustomer(gone.id)).ok).toBe(true);
    expect(await userForEntryCode(goneCode)).toBeNull();
    expect((await check(p, { credential: goneCode, door: p.gym })).body).toEqual({ allow: false, reason: "unknown_credential" });
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM entry_device_events WHERE user_id = ?").get(gone.id)) as { n: number }).n).toBe(0);
  });

  it("answers in the same number of queries however many members the venue has, the code found by one indexed lookup", async () => {
    const p = await place("Counted Gym");
    const who = await customer("Quinn Query");
    await member(p, who);
    const code = await makeEntryCode(who.id);
    const db = getDb();
    const keyId = ((await db.prepare("SELECT id FROM venue_api_keys WHERE venue_id = ?").get(p.venueId)) as { id: number }).id;
    const count = async () => {
      const spy = vi.spyOn(db, "prepare");
      await entryCheck({ venueId: p.venueId, keyId, credential: code, door: p.gym });
      const sqls = spy.mock.calls.map((c) => String(c[0]));
      spy.mockRestore();
      return sqls;
    };
    const before = await count();
    for (let i = 0; i < 15; i++) {
      const other = await customer(`Other Member ${i}`);
      await member(p, other);
      await makeEntryCode(other.id);
    }
    const after = await count();
    expect(after.length).toBe(before.length);
    expect(before.length).toBeLessThanOrEqual(30);
    expect(before.filter((q) => /FROM entry_codes WHERE token_hash = \?/.test(q))).toHaveLength(1);
  });
});

describe("a booking at the door", () => {
  /** A booking on a resource of `p`'s venue running from `hour` today, made half an hour before it with the clock held there. */
  async function bookNow(courtId: number, who: { id?: number; phone: string; name: string }, hour = 12) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${today}T${String(hour - 1).padStart(2, "0")}:30:00+08:00`));
    const made = await createBooking({ courtId, date: today, hours: [hour], name: who.name, phone: who.phone, ...(who.id ? { userId: who.id } : {}) });
    if (!made.ok) throw new Error(made.error);
    vi.setSystemTime(new Date(`${today}T${String(hour).padStart(2, "0")}:15:00+08:00`));
    return made.booking;
  }

  async function doorCourt(p: Place) {
    const r = await createResources({ venueId: p.venueId, sport: "badminton", count: 1, offPeakRate: 15, peakRate: 25 });
    if (!r.ok) throw new Error(r.error);
    return r.courts[0].id;
  }

  it("while the counter is staffed: the QR link's rules (the window), recorded as the customer's own arrival", async () => {
    const p = await place("Staffed Courts");
    const court = await doorCourt(p);
    const booking = await bookNow(court, { phone: "0123000001", name: "Siti Badminton" });
    const ok = await check(p, { credential: `https://book.example.my/checkin/${booking.checkInToken}`, door: court, record: true });
    expect(ok.body).toMatchObject({ allow: true, reason: "booking", name: "Siti B.", recorded: true });
    expect(JSON.stringify(ok.body)).not.toContain("0123000001");
    expect(await accessGivenTo(booking.id)).toBe("self_checked_in");
    const source = (await getDb().prepare("SELECT source FROM check_ins WHERE booking_id = ?").get(booking.id)) as { source: string };
    expect(source.source).toBe("device");
    // Another of the venue's courts is not its door; past its end it is over.
    expect((await check(p, { credential: booking.checkInToken!, door: p.gym })).body).toEqual({ allow: false, reason: "wrong_door" });
    vi.setSystemTime(new Date(`${today}T13:05:00+08:00`));
    expect((await check(p, { credential: booking.checkInToken!, door: court })).body).toEqual({ allow: false, reason: "over" });
    // Out by the door.
    vi.setSystemTime(new Date(`${today}T12:50:00+08:00`));
    const wrongExit = await exitRoute(post("/api/v1/entry/exit", p.key, { credential: booking.checkInToken!, door: p.gym }));
    expect(await wrongExit.json()).toEqual({ allow: true, reason: "unknown_credential" });
    const out = await exitRoute(post("/api/v1/entry/exit", p.key, { credential: booking.checkInToken! }));
    expect(await out.json()).toEqual({ allow: true, reason: "checked_out" });
  });

  it("the booking's QR, scanned by anybody, tells them what the check-in page shows and nothing more", async () => {
    const p = await place("Quiet Courts");
    const court = await doorCourt(p);
    const booking = await bookNow(court, { phone: "0123000077", name: "Laila Binti Private" });
    const res = await selfCheckInRoute(
      new NextRequest("http://localhost/api/checkin", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.251" }, body: JSON.stringify({ token: booking.checkInToken }) })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { booking: Record<string, unknown> };
    expect(body.booking).toEqual({ code: booking.code, date: booking.date, startHour: booking.startHour, endHour: booking.endHour, name: "Laila" });
    const said = JSON.stringify(body);
    for (const secret of ["0123000077", "Private", "Binti", booking.checkInToken!, "totalPrice", "paymentStatus", "email"]) expect(said).not.toContain(secret);
  });

  it("while nobody is on the counter: the door code's rules (unmanned, induction, paid, window)", async () => {
    const p = await place("Night Courts");
    const court = await doorCourt(p);
    expect((await updateCourt(court, { unmanned: true, accessCode: "4821" })).ok).toBe(true);
    expect((await updateVenue(p.venueId, { staffedFrom: 0, staffedTo: 0 })).ok).toBe(true);
    const who = { phone: "0123000002", name: "Hafiz Malam" };
    const booking = await bookNow(court, who);
    const asked = () => check(p, { credential: booking.checkInToken!, door: court });
    expect((await asked()).body).toEqual({ allow: false, reason: "induction_needed" });
    expect((await recordInduction({ venueId: p.venueId, phone: who.phone, name: who.name })).ok).toBe(true);
    expect((await asked()).body).toEqual({ allow: false, reason: "unpaid" });
    await setPaymentStatus(booking.code, true, "cash");
    expect((await asked()).body).toMatchObject({ allow: true, reason: "booking", name: "Hafiz M." });
    vi.setSystemTime(new Date(`${today}T10:30:00+08:00`));
    expect((await asked()).body).toEqual({ allow: false, reason: "too_early" });
    // A court that is not unmanned is the desk's when nobody is there.
    const staffedOnly = await doorCourt(p);
    const other = await bookNow(staffedOnly, { phone: "0123000003", name: "Desk Only" });
    await setPaymentStatus(other.code, true, "cash");
    expect((await check(p, { credential: other.checkInToken!, door: staffedOnly })).body).toEqual({ allow: false, reason: "desk_only" });
  });

  it("the account's entry code finds its booking on that door, and is offered for a booking today", async () => {
    const p = await place("Account Courts");
    const court = await doorCourt(p);
    const who = await customer("Bella Booker");
    expect((await entryCodeStatus(who.id)).offered).toBe(false);
    const booking = await bookNow(court, who);
    expect(booking.id).toBeGreaterThan(0);
    const status = await entryCodeStatus(who.id);
    expect(status).toMatchObject({ offered: true, venues: ["Account Courts"], on: false });
    const code = await makeEntryCode(who.id);
    expect((await check(p, { credential: code, door: court })).body).toMatchObject({ allow: true, reason: "booking", name: "Bella B." });
    // Another venue's booking QR at this door says nothing about it.
    const other = await place("Elsewhere Courts");
    const elsewhere = await bookNow(await doorCourt(other), { phone: "0123000009", name: "Somebody Else" });
    expect((await check(p, { credential: elsewhere.checkInToken! })).body).toEqual({ allow: false, reason: "unknown_credential" });
    // A booking's short code is not a credential.
    expect((await check(p, { credential: booking.code })).body).toEqual({ allow: false, reason: "unknown_credential" });
  });
});

describe("the account's entry code", () => {
  it("is shown only where a door takes it, as a QR of the code itself, and made new on asking", async () => {
    const p = await place("Shown Gym");
    const who = await customer("Shown Sam");
    const req = (method: string, body?: unknown) =>
      new NextRequest("http://localhost/api/my/entry-code", { method, headers: { cookie: who.cookie, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    expect(await (await codeRoute.GET(req("GET"))).json()).toMatchObject({ offered: false });
    expect((await codeRoute.POST(req("POST", {}))).status).toBe(403);
    await member(p, who);
    const shown = await codeRoute.POST(req("POST", {}));
    expect(shown.headers.get("cache-control")).toContain("no-store");
    const body = (await shown.json()) as { code: string; qr: string; venues: string[] };
    expect(body.code).toMatch(/^mse_/);
    expect(body.qr).toContain("<svg");
    expect(body.venues).toEqual(["Shown Gym"]);
    const again = (await (await codeRoute.POST(req("POST", {}))).json()) as { code: string };
    expect(again.code).toBe(body.code);
    const fresh = (await (await codeRoute.POST(req("POST", { new: true }))).json()) as { code: string };
    expect(fresh.code).not.toBe(body.code);
    expect(await userForEntryCode(body.code)).toBeNull();
    // The status never carries the code.
    expect(JSON.stringify(await (await codeRoute.GET(req("GET"))).json())).not.toContain(fresh.code);
  });
});
