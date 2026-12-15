import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import * as eventsRoute from "../src/app/api/admin/door-events/route";
import { POST as checkRoute } from "../src/app/api/v1/entry/check/route";
import { POST as exitRoute } from "../src/app/api/v1/entry/exit/route";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { createApiKey } from "../src/lib/api-keys";
import { registerUser } from "../src/lib/auth";
import { updatePolicy } from "../src/lib/booking-policy";
import { getDb } from "../src/lib/db";
import { doorEvents } from "../src/lib/door-events";
import { admitEntry, openEntries, selfPerson } from "../src/lib/entries";
import { makeEntryCode } from "../src/lib/entry-codes";
import { reverseEntry, REVERSAL_WINDOW_MINUTES } from "../src/lib/entry-reversals";
import { createPlan } from "../src/lib/membership-plans";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createResources } from "../src/lib/resources";
import { createVenue, getCourt, issuePass, sellMembership } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { setTravelVisits, travelOption } from "../src/lib/travel-visits";

/**
 * Reversing a door's admission the person could not go through (ADR 0105; lib/entry-reversals.ts; B178), and the desk's
 * recent door events (lib/door-events.ts): exactly what the admission spent given back, once, under the entry's lock, within
 * the window, refused where a door saw the person afterwards or they were let in again; the view for the venue's own staff
 * only, with nobody's number, email or credential in it.
 */

let n = 0;
const today = todayISO();

interface Gym {
  venueId: number;
  floor: number;
  other: number;
  plan: number;
  key: string;
  manager: { id: number; name: string };
  managerCookie: string;
  deskCookie: string;
}

async function gym(name: string, place?: { lat: number; lng: number }): Promise<Gym> {
  const v = await createVenue({ name, area: "Petaling Jaya", address: `${++n} Jalan Balik`, phone: `0313${String(n).padStart(6, "0")}`, openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  const venueId = v.venue.id;
  if (place) await getDb().prepare("UPDATE venues SET lat = ?, lng = ? WHERE id = ?").run(place.lat, place.lng, venueId);
  const r = await createResources({ venueId, sport: "gym", count: 2, offPeakRate: 10, peakRate: 10, capacity: 10, maxPlayers: 6 });
  if (!r.ok) throw new Error(r.error);
  for (const c of r.courts) expect((await updatePolicy({ court: c.id }, { entryMode: true, entryPrice: 0, entrySelfCheckIn: true })).ok).toBe(true);
  const plan = await createPlan(venueId, { name: "Monthly", months: 1, price: 100, admitsEntry: true });
  if (!plan.ok) throw new Error(plan.error);
  const key = await createApiKey(venueId, { name: "Turnstile", scope: "entry", ownership: "venue" }, null);
  if (!key.ok) throw new Error(key.error);
  const m = await createAdmin({ name: `${name} Manager`, email: `m${++n}@reverse.test`, password: "a long enough password", venueId, role: "manager" });
  const d = await createAdmin({ name: `${name} Desk`, email: `d${++n}@reverse.test`, password: "a long enough password", venueId, role: "desk" });
  if (!m.ok || !d.ok) throw new Error("admin");
  return {
    venueId,
    floor: r.courts[0].id,
    other: r.courts[1].id,
    plan: plan.plan.id,
    key: key.key,
    manager: { id: m.admin.id, name: m.admin.name },
    managerCookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(m.admin.id)).token}`,
    deskCookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(d.admin.id)).token}`,
  };
}

async function customer(name: string) {
  const phone = `0178${String(++n).padStart(6, "0")}`;
  const made = await registerUser({ name, email: `rev${n}@example.my`, phone, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET verified_phone = phone, phone_verified_at = now() WHERE id = ?").run(made.user.id);
  return { id: made.user.id, name, phone, email: `rev${n}@example.my`, code: await makeEntryCode(made.user.id) };
}

async function pass(g: Gym, who: { id: number; name: string; phone: string }, dayPass = false) {
  const made = await issuePass({
    venueId: g.venueId,
    name: dayPass ? "Day pass" : "Ten visits",
    entries: dayPass ? 1 : 10,
    entryMinutes: null,
    price: dayPass ? 25 : 100,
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
  return made.pass;
}

const left = async (passId: number) =>
  Number(((await getDb().prepare("SELECT entries + COALESCE((SELECT SUM(delta) FROM pass_entries WHERE pass_id = ?), 0) AS n FROM passes WHERE id = ?").get(passId, passId)) as { n: number }).n);
const dayUsed = async (passId: number) => ((await getDb().prepare("SELECT day_used_on::text AS d FROM passes WHERE id = ?").get(passId)) as { d: string | null }).d;

let ip = 1;
const devicePost = (url: string, key: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip++ % 250}` },
    body: JSON.stringify(body),
  });
/** The door lets them in on the record: the entry's id. */
async function throughDoor(g: Gym, code: string, door = g.floor): Promise<number> {
  const res = await checkRoute(devicePost("/api/v1/entry/check", g.key, { credential: code, door, record: true }));
  const body = (await res.json()) as { allow: boolean; recorded: boolean; reason: string };
  expect(body, JSON.stringify(body)).toMatchObject({ allow: true, recorded: true });
  const row = (await getDb().prepare("SELECT id FROM entries WHERE venue_id = ? AND channel = 'device' ORDER BY id DESC LIMIT 1").get(g.venueId)) as { id: number };
  return row.id;
}

const staff = (g: Gym) => ({ id: g.manager.id, name: g.manager.name });
const req = (url: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
  new NextRequest(`http://localhost${url}`, {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${ip++ % 250}`, ...(init.cookie ? { cookie: init.cookie } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });

let g: Gym;
beforeAll(async () => {
  g = await gym("Reverse Gym");
});
afterEach(async () => {
  await resetRateLimits();
});

describe("reversing a door's admission", () => {
  it("gives a pass's entry back once, stops the entry counting, and is logged by whoever did it", async () => {
    const who = await customer("Nur Aisyah Binti Ali");
    const p = await pass(g, who);
    const entryId = await throughDoor(g, who.code);
    expect(await left(p.id)).toBe(9);
    expect((await openEntries(g.venueId)).some((e) => e.id === entryId)).toBe(true);

    const res = await eventsRoute.POST(req("/api/admin/door-events", { method: "POST", cookie: g.deskCookie, body: { venueId: g.venueId, entryId, reason: "door_did_not_open" } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, already: false, restored: "pass_entry", reason: "door_did_not_open", pass: { code: p.code, remaining: 10 } });
    expect(await left(p.id)).toBe(10);
    expect((await openEntries(g.venueId)).some((e) => e.id === entryId)).toBe(false);
    const entry = (await getDb().prepare("SELECT out_reason, checked_out_at FROM entries WHERE id = ?").get(entryId)) as { out_reason: string; checked_out_at: unknown };
    expect(entry.out_reason).toBe("reversed");
    expect(entry.checked_out_at).not.toBeNull();
    const log = (await listActivity([g.venueId])).filter((a) => a.action === "entry.reversed");
    expect(log.length).toBe(1);
    expect(log[0]).toMatchObject({ adminName: "Reverse Gym Desk" });

    // Pressed again: the first reversal is the answer, nothing given back twice, logged once.
    const again = await eventsRoute.POST(req("/api/admin/door-events", { method: "POST", cookie: g.managerCookie, body: { venueId: g.venueId, entryId, reason: "turned_back" } }));
    expect(await again.json()).toMatchObject({ ok: true, already: true, restored: "pass_entry", reason: "door_did_not_open" });
    expect(await left(p.id)).toBe(10);
    expect((await listActivity([g.venueId])).filter((a) => a.action === "entry.reversed").length).toBe(1);
    // Scanned again afterwards, the person is let in afresh and the pass spent again.
    await throughDoor(g, who.code);
    expect(await left(p.id)).toBe(9);
  });

  it("two members of staff at once: one reversal, one entry given back", async () => {
    const who = await customer("Siti Rahmah");
    const p = await pass(g, who);
    const entryId = await throughDoor(g, who.code);
    const [a, b] = await Promise.all([
      reverseEntry(g.venueId, entryId, { reason: "door_did_not_open" }, staff(g)),
      reverseEntry(g.venueId, entryId, { reason: "answer_lost" }, { id: null, name: "Another" }),
    ]);
    expect(a.ok && b.ok).toBe(true);
    expect([a, b].filter((r) => r.ok && !r.already).length).toBe(1);
    expect([a, b].filter((r) => r.ok && r.already).length).toBe(1);
    expect(await left(p.id)).toBe(10);
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM entry_reversals WHERE entry_id = ?").get(entryId)) as { n: number }).n).toBe(1);
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM pass_entries WHERE entry_id = ? AND delta > 0").get(entryId)) as { n: number }).n).toBe(1);
  });

  it(`stops ${REVERSAL_WINDOW_MINUTES} minutes after the admission`, async () => {
    const who = await customer("Tan Mei Ling");
    const p = await pass(g, who);
    const entryId = await throughDoor(g, who.code);
    const late = await reverseEntry(g.venueId, entryId, { reason: "turned_back" }, staff(g), () => new Date(Date.now() + (REVERSAL_WINDOW_MINUTES * 60 + 5) * 1000));
    expect(late).toMatchObject({ ok: false, code: "ENTRY_REVERSE_TOO_LATE" });
    expect(await left(p.id)).toBe(9);
    const inTime = await reverseEntry(g.venueId, entryId, { reason: "turned_back" }, staff(g), () => new Date(Date.now() + (REVERSAL_WINDOW_MINUTES * 60 - 30) * 1000));
    expect(inTime).toMatchObject({ ok: true, already: false });
  });

  it("frees a day pass's day where this admission used it", async () => {
    const who = await customer("Lim Wei");
    const day = await pass(g, who, true);
    const entryId = await throughDoor(g, who.code);
    expect(await dayUsed(day.id)).toBe(today);
    expect(await left(day.id)).toBe(0);
    expect(await reverseEntry(g.venueId, entryId, { reason: "door_did_not_open" }, staff(g))).toMatchObject({ ok: true, restored: "day_pass_day" });
    expect(await dayUsed(day.id)).toBeNull();
    expect(await left(day.id)).toBe(1);
    // Scanned again, the day pass is spent afresh.
    await throughDoor(g, who.code, g.other);
    expect(await dayUsed(day.id)).toBe(today);
  });

  it("a day pass's later door entry the same day spent nothing: reversing it gives nothing back", async () => {
    const who = await customer("Chong Kah Wai");
    const day = await pass(g, who, true);
    const first = await throughDoor(g, who.code);
    // Out by the exit (so in), then in again by the door: the second spends nothing (the day is used).
    await exitRoute(devicePost("/api/v1/entry/exit", g.key, { credential: who.code, door: g.floor }));
    const second = await throughDoor(g, who.code);
    expect(await left(day.id)).toBe(0);
    expect(await reverseEntry(g.venueId, second, { reason: "turned_back" }, staff(g))).toMatchObject({ ok: true, restored: "nothing" });
    expect(await dayUsed(day.id)).toBe(today);
    expect(await left(day.id)).toBe(0);
    // The first was followed by an exit: the person was inside.
    expect(await reverseEntry(g.venueId, first, { reason: "turned_back" }, staff(g))).toMatchObject({ ok: false, code: "ENTRY_REVERSE_EXITED" });
  });

  it("a membership's admission: nothing was spent, the entry stops counting", async () => {
    const who = await customer("Ahmad Faiz");
    const sold = await sellMembership({ venueId: g.venueId, holderName: who.name, holderPhone: who.phone, startsOn: today, expiresOn: addDays(today, 30), price: 100, adminId: g.manager.id, tierId: g.plan, userId: who.id });
    expect(sold.ok).toBe(true);
    const entryId = await throughDoor(g, who.code);
    expect(await reverseEntry(g.venueId, entryId, { reason: "scanned_by_mistake" }, staff(g))).toMatchObject({ ok: true, restored: "nothing" });
    expect((await openEntries(g.venueId)).some((e) => e.id === entryId)).toBe(false);
  });

  it("refuses where a door saw them after it, they were let in again, or it was not a door's", async () => {
    const who = await customer("Raj Kumar");
    await pass(g, who);
    const a = await throughDoor(g, who.code);
    // Let through again by a door (already in): the entry was used.
    const again = await checkRoute(devicePost("/api/v1/entry/check", g.key, { credential: who.code, door: g.floor, record: true }));
    expect(await again.json()).toMatchObject({ allow: true, reason: "already_in", recorded: false });
    expect(await reverseEntry(g.venueId, a, { reason: "door_did_not_open" }, staff(g))).toMatchObject({ ok: false, code: "ENTRY_REVERSE_USED_AFTER" });

    const who2 = await customer("Priya Devi");
    const p2 = await pass(g, who2);
    const b = await throughDoor(g, who2.code);
    await exitRoute(devicePost("/api/v1/entry/exit", g.key, { credential: who2.code, door: g.floor }));
    expect(await reverseEntry(g.venueId, b, { reason: "door_did_not_open" }, staff(g))).toMatchObject({ ok: false, code: "ENTRY_REVERSE_EXITED" });
    expect(await left(p2.id)).toBe(9);

    // The desk's own entry is checked out, never reversed.
    const who3 = await customer("Wong Ah Kow");
    const p3 = await pass(g, who3);
    const desk = await admitEntry({ courtId: g.floor, person: (await selfPerson(who3.id))!, by: { kind: "pass", passId: p3.id }, channel: "desk", staff: g.manager });
    if (!desk.ok) throw new Error(desk.error);
    expect(await reverseEntry(g.venueId, desk.id, { reason: "door_did_not_open" }, staff(g))).toMatchObject({ ok: false, code: "ENTRY_REVERSE_NOT_DOOR" });
    // A reason from the list, and a note for "something else".
    const who4 = await customer("Mei Fong");
    await pass(g, who4);
    const c = await throughDoor(g, who4.code);
    expect(await reverseEntry(g.venueId, c, { reason: "because" }, staff(g))).toMatchObject({ ok: false, code: "ENTRY_REVERSE_REASON" });
    expect(await reverseEntry(g.venueId, c, { reason: "other" }, staff(g))).toMatchObject({ ok: false, code: "ENTRY_REVERSE_NOTE" });
    expect(await reverseEntry(g.venueId, c, { reason: "other", note: "  Gate jammed   half way " }, staff(g))).toMatchObject({ ok: true, note: "Gate jammed half way" });
  });

  it("is the venue's own staff's: another venue's manager, or another venue's entry, is refused", async () => {
    const elsewhere = await gym("Other Gym");
    const who = await customer("Hafiz Rahman");
    const p = await pass(g, who);
    const entryId = await throughDoor(g, who.code);
    const stranger = await eventsRoute.POST(req("/api/admin/door-events", { method: "POST", cookie: elsewhere.managerCookie, body: { venueId: g.venueId, entryId, reason: "door_did_not_open" } }));
    expect(stranger.status).toBe(403);
    // Asked as their own venue's, the entry is not there.
    const wrongVenue = await eventsRoute.POST(req("/api/admin/door-events", { method: "POST", cookie: elsewhere.managerCookie, body: { venueId: elsewhere.venueId, entryId, reason: "door_did_not_open" } }));
    expect(wrongVenue.status).toBe(409);
    expect(await wrongVenue.json()).toMatchObject({ code: "ENTRY_REVERSE_NOT_FOUND" });
    const signedOut = await eventsRoute.POST(req("/api/admin/door-events", { method: "POST", body: { venueId: g.venueId, entryId, reason: "door_did_not_open" } }));
    expect(signedOut.status).toBe(401);
    expect(await left(p.id)).toBe(9);
  });

  it("a travel visit's day no longer counts once reversed", async () => {
    const home = await gym("Home Lift", { lat: 3.139, lng: 101.687 });
    const host = await gym("Far Iron", { lat: 4.597, lng: 101.09 });
    expect((await setTravelVisits(home.venueId, 2)).ok).toBe(true);
    expect((await setTravelVisits(host.venueId, 2)).ok).toBe(true);
    const who = await customer("Tara Traveller");
    const sold = await sellMembership({ venueId: home.venueId, holderName: who.name, holderPhone: who.phone, startsOn: today, expiresOn: addDays(today, 30), price: 100, adminId: home.manager.id, tierId: home.plan, userId: who.id });
    expect(sold.ok).toBe(true);
    const entryId = await throughDoor(host, who.code);
    expect(((await getDb().prepare("SELECT admitted_by FROM entries WHERE id = ?").get(entryId)) as { admitted_by: string }).admitted_by).toBe("travel");
    const visits = async () =>
      Number(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM entries WHERE admitted_by = 'travel' AND phone_key(phone) = phone_key(?) AND out_reason IS DISTINCT FROM 'reversed'").get(who.phone)) as { n: number }).n);
    const option = async () => travelOption((await getCourt(host.floor))!, (await selfPerson(who.id))!, "self", today, "Asia/Kuala_Lumpur");
    expect(await visits()).toBe(1);
    expect(await option()).toMatchObject({ used: 1, visitedToday: true });
    expect(await reverseEntry(host.venueId, entryId, { reason: "door_did_not_open" }, staff(host))).toMatchObject({ ok: true, restored: "travel_visit" });
    expect(await visits()).toBe(0);
    // The month's count the next admission reads gives the day back: two allowed, two still left.
    expect(await option()).toMatchObject({ used: 0, visitedToday: false, perMonth: 2 });
  });
});

describe("the desk's recent door events", () => {
  it("lists granted, denied, exits and reversals newest first, with first name and initial only, and nothing secret", async () => {
    const v = await gym("Events Gym");
    const who = await customer("Nur Aisyah Binti Ali");
    await pass(v, who);
    const entryId = await throughDoor(v, who.code);
    await checkRoute(devicePost("/api/v1/entry/check", v.key, { credential: "mse_" + "z".repeat(32), door: v.floor }));
    await reverseEntry(v.venueId, entryId, { reason: "door_did_not_open", note: "Arm stuck" }, staff(v));

    const res = await eventsRoute.GET(req(`/api/admin/door-events?venueId=${v.venueId}`, { cookie: v.deskCookie }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const text = await res.text();
    const body = JSON.parse(text) as { hasDoor: boolean; events: { kind: string; person: string | null; reason: string; reversal: unknown; reversible: unknown; door: { id: number } | null }[] };
    expect(body.hasDoor).toBe(true);
    expect(body.events.map((e) => e.kind)).toEqual(["reversed", "denied", "granted"]);
    expect(body.events[0]).toMatchObject({ person: "Nur A.", reason: "door_did_not_open", reversal: { restored: "pass_entry", note: "Arm stuck", by: "Events Gym Manager" } });
    expect(body.events[1]).toMatchObject({ reason: "unknown_credential", person: null });
    expect(body.events[2]).toMatchObject({ person: "Nur A.", reversible: null, reversal: { restored: "pass_entry" }, door: { id: v.floor } });
    // Never the number, the email, the full name, the entry code or the key.
    for (const secret of [who.phone, who.email, "Binti Ali", who.code, v.key, "z".repeat(32)]) expect(text).not.toContain(secret);

    // Filters: kind and door.
    const denied = (await (await eventsRoute.GET(req(`/api/admin/door-events?venueId=${v.venueId}&kind=denied`, { cookie: v.deskCookie }))).json()) as { events: unknown[] };
    expect(denied.events.length).toBe(1);
    const otherDoor = (await (await eventsRoute.GET(req(`/api/admin/door-events?venueId=${v.venueId}&door=${v.other}`, { cookie: v.deskCookie }))).json()) as { events: unknown[] };
    expect(otherDoor.events.length).toBe(0);
    const bad = await eventsRoute.GET(req(`/api/admin/door-events?venueId=${v.venueId}&kind=everything`, { cookie: v.deskCookie }));
    expect(bad.status).toBe(400);
  });

  it("offers a reversal for an admission still in its window, and pages back through older events", async () => {
    const v = await gym("Paging Gym");
    const who = await customer("Aminah Yusof");
    await pass(v, who);
    await throughDoor(v, who.code);
    const zone = "Asia/Kuala_Lumpur";
    const first = await doorEvents(v.venueId, zone, { date: todayISO(zone) });
    expect(first.events[0]).toMatchObject({ kind: "granted", recorded: true });
    expect(first.events[0].reversible).toMatchObject({ until: expect.any(String) });
    // Twenty minutes on, no longer.
    const later = await doorEvents(v.venueId, zone, { date: todayISO(zone) }, new Date(Date.now() + 20 * 60_000));
    expect(later.events[0].reversible).toMatchObject({ why: "ENTRY_REVERSE_TOO_LATE" });

    for (let i = 0; i < 5; i++) await checkRoute(devicePost("/api/v1/entry/check", v.key, { credential: "mse_" + String(i).repeat(32), door: v.floor }));
    const seen: string[] = [];
    let before: string | null = null;
    do {
      const page = await doorEvents(v.venueId, zone, { date: todayISO(zone), before, limit: 2 });
      seen.push(...page.events.map((e) => e.id));
      before = page.next;
    } while (before);
    expect(seen.length).toBe(6);
    expect(new Set(seen).size).toBe(6);
  });

  it("is for the venue's own desk and managers only, and says when a venue has no door", async () => {
    const v = await gym("Private Gym");
    const elsewhere = await gym("Nosy Gym");
    expect((await eventsRoute.GET(req(`/api/admin/door-events?venueId=${v.venueId}`, { cookie: elsewhere.deskCookie }))).status).toBe(403);
    expect((await eventsRoute.GET(req(`/api/admin/door-events?venueId=${v.venueId}`, { cookie: elsewhere.managerCookie }))).status).toBe(403);
    expect((await eventsRoute.GET(req(`/api/admin/door-events?venueId=${v.venueId}`))).status).toBe(401);
    expect((await eventsRoute.GET(req(`/api/admin/door-events?venueId=${v.venueId}`, { cookie: v.managerCookie }))).status).toBe(200);
    const noDoor = await createVenue({ name: "No Door Hall", area: "PJ", address: "9 Jalan Tiada", phone: "0319999999" });
    if (!noDoor.ok) throw new Error(noDoor.error);
    const m = await createAdmin({ name: "No Door Manager", email: "nodoor@reverse.test", password: "a long enough password", venueId: noDoor.venue.id, role: "manager" });
    if (!m.ok) throw new Error("admin");
    const res = await eventsRoute.GET(req(`/api/admin/door-events?venueId=${noDoor.venue.id}`, { cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(m.admin.id)).token}` }));
    expect(await res.json()).toEqual({ hasDoor: false });
  });
});
