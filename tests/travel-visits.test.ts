import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import * as deskRoute from "../src/app/api/admin/entries/route";
import * as settingsRoute from "../src/app/api/admin/travel-visits/route";
import * as selfRoute from "../src/app/api/entries/route";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { updatePolicy } from "../src/lib/booking-policy";
import { getDb } from "../src/lib/db";
import { admitEntry, checkOutEntry, entryOptions, entryResource, publicEntries, type AdmitInput } from "../src/lib/entries";
import { createPlan } from "../src/lib/membership-plans";
import { createAtVenue } from "../src/lib/participants";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createResources } from "../src/lib/resources";
import { createVenue, sellMembership } from "../src/lib/store";
import { kmBetween, setTravelVisits, travelSetting, TRAVEL_MIN_KM } from "../src/lib/travel-visits";

/**
 * Travel visits (ADR 0087; docs/features/venue-operations.md#travel-visits;
 * lib/travel-visits.ts): venues that each turn it on let one another's members
 * in while they are away from home, a few days a month each, with no money
 * between them. Only somebody's own membership that lets them in at home with
 * no booking, held at a venue taking part of another business, at least
 * TRAVEL_MIN_KM from every branch of it; a day is one visit, at any branch of
 * the host's business; the admitting branch's number caps the business's
 * calendar month; a members-only host lets them in as a visiting member, a
 * private venue takes no part; every other check of an ordinary admission
 * stays.
 */

// A fixed calendar, so a month's count never runs over a month's end: 10 March 2027, 10 AM in Kuala Lumpur.
const DAY = (d: number) => `2027-03-${String(d).padStart(2, "0")}`;
const at = (date: string) => vi.setSystemTime(new Date(`${date}T02:00:00Z`));

const KL = { lat: 3.139, lng: 101.687 };
const PJ = { lat: 3.107, lng: 101.607 }; // about 9 km from KL
const IPOH = { lat: 4.597, lng: 101.09 }; // about 175 km from KL
const RAWANG = { lat: 3.409, lng: 101.687 }; // 30 km north of KL: near home
const PENANG = { lat: 5.414, lng: 100.329 }; // about 300 km from KL
const MELAKA = { lat: 2.19, lng: 102.25 }; // about 120 km from KL

let n = 0;
const phone = () => `0177${String(++n).padStart(6, "0")}`;

interface Gym {
  venueId: number;
  floor: number;
  manager: { id: number; name: string };
  plan: number;
}

async function gym(name: string, place: { lat: number; lng: number } | null, opts: { selfCheckIn?: boolean; businessId?: number } = {}): Promise<Gym> {
  const v = await createVenue({ name, area: name.split(" ")[0], address: `1 ${name}`, phone: "0312340000", openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  const venueId = v.venue.id;
  if (place) await getDb().prepare("UPDATE venues SET lat = ?, lng = ? WHERE id = ?").run(place.lat, place.lng, venueId);
  if (opts.businessId) await getDb().prepare("UPDATE venues SET business_id = ? WHERE id = ?").run(opts.businessId, venueId);
  const made = await createResources({ venueId, sport: "gym", count: 1, offPeakRate: 10, peakRate: 10, capacity: 20, maxPlayers: 6 });
  if (!made.ok) throw new Error(made.error);
  const floor = made.courts[0].id;
  expect((await updatePolicy({ court: floor }, { entryMode: true, entryPrice: 15, entrySelfCheckIn: opts.selfCheckIn === true })).ok).toBe(true);
  const m = await createAdmin({ name: `${name} Manager`, email: `m${++n}@travel.test`, password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error("admin");
  const plan = await createPlan(venueId, { name: "Monthly", months: 1, price: 100, admitsEntry: true });
  if (!plan.ok) throw new Error("plan");
  return { venueId, floor, manager: { id: m.admin.id, name: m.admin.name }, plan: plan.plan.id };
}

async function member(home: Gym, who: { name: string; phone: string }, tierId = home.plan) {
  const sold = await sellMembership({ venueId: home.venueId, holderName: who.name, holderPhone: who.phone, startsOn: DAY(1), expiresOn: "2027-05-31", price: 100, adminId: home.manager.id, tierId });
  if (!sold.ok) throw new Error(sold.error);
  return sold.membership;
}

const desk = (host: Gym, who: { name: string; phone: string; participantId?: number | null }, by: AdmitInput["by"] = { kind: "travel" }) =>
  admitEntry({ courtId: host.floor, person: { participantId: who.participantId ?? null, name: who.name, phone: who.phone }, by, channel: "desk", staff: host.manager });

const optionsAt = async (host: Gym, who: { phone: string; participantId?: number | null }, channel: "desk" | "self" = "desk", userId?: number) =>
  entryOptions((await entryResource(host.floor))!, { participantId: who.participantId ?? null, name: "Anyone", phone: who.phone, userId }, channel);

const out = async (host: Gym, entryId: number) => expect((await checkOutEntry(host.venueId, entryId)).ok).toBe(true);

const req = (url: string, init: { method?: string; body?: unknown; cookie?: string; phone?: string } = {}) =>
  new NextRequest(`http://localhost${url}`, {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${n % 250}`, ...(init.cookie ? { cookie: init.cookie } : {}), ...(init.phone ? { "X-Booking-Phone": init.phone } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });

let kl: Gym; // home, taking part
let ipoh: Gym; // host, taking part, two days a month, self check-in
let pj: Gym; // taking part, but next door to KL
let unplaced: Gym; // no place on the map
const traveller = { name: "Tara Traveller", phone: "" };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(DAY(10));
  kl = await gym("Kuala Lumpur Lift", KL);
  ipoh = await gym("Ipoh Iron", IPOH, { selfCheckIn: true });
  pj = await gym("Petaling Pump", PJ);
  unplaced = await gym("Nowhere Gym", null);
  traveller.phone = phone();
  await member(kl, traveller);
});

afterEach(async () => {
  at(DAY(10));
  await resetRateLimits();
});

afterAll(() => vi.useRealTimers());

describe("taking part", () => {
  it("is off for every venue until it turns it on, and nobody comes in on a travel visit", async () => {
    expect(await travelSetting(ipoh.venueId)).toEqual({ perMonth: null, located: true, private: false });
    expect((await optionsAt(ipoh, traveller)).travel).toBeNull();
    expect(await desk(ipoh, traveller)).toMatchObject({ ok: false, code: "NBK_NO_TRAVEL" });
  });

  it("asks a number of days a month from one to eight, and a place on the map", async () => {
    for (const bad of [0, 9, 2.5, "4"]) expect(await setTravelVisits(kl.venueId, bad)).toMatchObject({ ok: false, code: "TRAVEL_VISITS" });
    expect(await setTravelVisits(unplaced.venueId, 4)).toMatchObject({ ok: false, code: "TRAVEL_NEEDS_PLACE" });
    expect(await setTravelVisits(unplaced.venueId, null)).toMatchObject({ ok: true });
    expect(TRAVEL_MIN_KM).toBe(50);
    expect(kmBetween(KL, PJ)).toBeLessThan(TRAVEL_MIN_KM);
    expect(kmBetween(KL, RAWANG)).toBeGreaterThan(25);
    expect(kmBetween(KL, RAWANG)).toBeLessThan(TRAVEL_MIN_KM);
    expect(kmBetween(KL, IPOH)).toBeGreaterThan(150);
  });

  it("needs both sides in: the host alone lets nobody in, the home alone neither", async () => {
    expect((await setTravelVisits(ipoh.venueId, 2)).ok).toBe(true);
    expect((await optionsAt(ipoh, traveller)).travel).toBeNull();
    expect((await setTravelVisits(kl.venueId, 4)).ok).toBe(true);
    expect((await setTravelVisits(pj.venueId, 4)).ok).toBe(true);
    expect((await optionsAt(ipoh, traveller)).travel).toMatchObject({ home: { id: kl.venueId, name: "Kuala Lumpur Lift" }, perMonth: 2, used: 0, visitedToday: false });
  });
});

describe("a member on a trip", () => {
  it("comes in at the desk on their membership at home, recorded as a travel visit, nothing sold", async () => {
    const admitted = await desk(ipoh, traveller);
    expect(admitted).toMatchObject({ ok: true, admittedBy: "travel", travel: { home: { id: kl.venueId }, used: 1, perMonth: 2 } });
    if (!admitted.ok) return;
    expect(admitted.receipt).toBeUndefined();
    const row = (await getDb().prepare("SELECT admitted_by, home_venue_id, membership_id, sale_id FROM entries WHERE id = ?").get(admitted.id)) as Record<string, unknown>;
    expect(row).toMatchObject({ admitted_by: "travel", home_venue_id: kl.venueId, sale_id: null });
    expect(row.membership_id).not.toBeNull();
    // Out and back in the same day: still one day.
    await out(ipoh, admitted.id);
    const again = await desk(ipoh, traveller);
    expect(again).toMatchObject({ ok: true, travel: { used: 1 } });
    if (again.ok) await out(ipoh, again.id);
  });

  it("is let in on as many days a month as the host says, then refused until the next month", async () => {
    at(DAY(12));
    const second = await desk(ipoh, traveller);
    expect(second).toMatchObject({ ok: true, travel: { used: 2, perMonth: 2 } });
    if (second.ok) await out(ipoh, second.id);
    at(DAY(20));
    expect((await optionsAt(ipoh, traveller)).travel).toMatchObject({ used: 2, perMonth: 2, visitedToday: false });
    expect(await desk(ipoh, traveller)).toMatchObject({ ok: false, code: "NBK_TRAVEL_USED", vars: { count: 2 } });
    // A walk-in, paid at the desk, is still there for them.
    expect((await optionsAt(ipoh, traveller)).walkIn).toBe(15);
    at("2027-04-02");
    const april = await desk(ipoh, traveller);
    expect(april).toMatchObject({ ok: true, travel: { used: 1 } });
    if (april.ok) await out(ipoh, april.id);
  });

  it("is never let in near home: not next door to its own venue, nor near another branch of its business", async () => {
    expect((await optionsAt(pj, traveller)).travel).toBeNull();
    expect(await desk(pj, traveller)).toMatchObject({ ok: false, code: "NBK_NO_TRAVEL" });
    // Thirty kilometres is still near home: a second gym an easy drive away, not a trip.
    const rawang = await gym("Rawang Reps", RAWANG);
    expect((await setTravelVisits(rawang.venueId, 4)).ok).toBe(true);
    expect((await optionsAt(rawang, traveller)).travel).toBeNull();
    // A chain with a branch in Ipoh: its Kuala Lumpur member is at home there.
    const chain = (await getDb().prepare("INSERT INTO businesses (name) VALUES ('Chain Fitness') RETURNING id").get()) as { id: number };
    const chainKl = await gym("Kuala Chain", KL, { businessId: chain.id });
    await gym("Ipoh Chain", { lat: 4.6, lng: 101.08 }, { businessId: chain.id });
    expect((await setTravelVisits(chainKl.venueId, 4)).ok).toBe(true);
    const chained = { name: "Chan Chain", phone: phone() };
    await member(chainKl, chained);
    expect((await optionsAt(ipoh, chained)).travel).toBeNull();
  });

  it("is not a way into another branch of one's own business, which honours the membership as ever", async () => {
    const biz = (await getDb().prepare("INSERT INTO businesses (name) VALUES ('Two Towns Gym') RETURNING id").get()) as { id: number };
    const a = await gym("Kuala Two", KL, { businessId: biz.id });
    const b = await gym("Ipoh Two", IPOH, { businessId: biz.id });
    expect((await setTravelVisits(a.venueId, 4)).ok).toBe(true);
    expect((await setTravelVisits(b.venueId, 4)).ok).toBe(true);
    const own = { name: "Owen Own", phone: phone() };
    await member(a, own);
    const options = await optionsAt(b, own);
    expect(options.travel).toBeNull();
    expect(options.membership).not.toBeNull();
  });

  it("asks a membership that lets them in at home with no booking, active, of their own; never a child's", async () => {
    const supporter = { name: "Sam Supporter", phone: phone() };
    const plain = await createPlan(kl.venueId, { name: "Supporter", months: 1, price: 30 });
    if (!plain.ok) throw new Error("plan");
    await member(kl, supporter, plain.plan.id);
    expect((await optionsAt(ipoh, supporter)).travel).toBeNull();
    const child = await createAtVenue({
      venueId: ipoh.venueId,
      admin: ipoh.manager,
      displayName: "Kid Traveller",
      guardian: { name: traveller.name, phone: traveller.phone, relationship: "parent", authority: true },
    });
    if (!child.ok) throw new Error(child.error);
    expect((await optionsAt(ipoh, { phone: traveller.phone, participantId: child.participant.id })).travel).toBeNull();
    expect(await desk(ipoh, { name: "Kid Traveller", phone: traveller.phone, participantId: child.participant.id })).toMatchObject({ ok: false });
  });

  it("stops at once when either side stops taking part", async () => {
    const other = { name: "Olive Other", phone: phone() };
    await member(kl, other);
    expect((await optionsAt(ipoh, other)).travel).not.toBeNull();
    expect((await setTravelVisits(kl.venueId, null)).ok).toBe(true);
    expect(await desk(ipoh, other)).toMatchObject({ ok: false, code: "NBK_NO_TRAVEL" });
    expect((await setTravelVisits(kl.venueId, 4)).ok).toBe(true);
    expect((await setTravelVisits(ipoh.venueId, null)).ok).toBe(true);
    expect(await desk(ipoh, other)).toMatchObject({ ok: false, code: "NBK_NO_TRAVEL" });
    expect((await setTravelVisits(ipoh.venueId, 2)).ok).toBe(true);
  });
});

describe("checking themself in", () => {
  it("online, on the account's proved number only, and says what is left", async () => {
    const p = phone();
    const made = await registerUser({ name: "Siti Self", email: `self${n}@travel.test`, phone: p, password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    const cookie = `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}`;
    await member(kl, { name: "Siti Self", phone: p });
    // Not proved yet: nothing of the membership elsewhere is offered online.
    let page = (await (await selfRoute.GET(req(`/api/entries?courtId=${ipoh.floor}`, { cookie }))).json()) as { mine: { travel: unknown } };
    expect(page.mine.travel).toBeNull();
    await getDb().prepare("UPDATE users SET verified_phone = phone, phone_verified_at = now() WHERE id = ?").run(made.user.id);
    page = (await (await selfRoute.GET(req(`/api/entries?courtId=${ipoh.floor}`, { cookie }))).json()) as { mine: { travel: unknown } };
    expect(page.mine.travel).toMatchObject({ home: { name: "Kuala Lumpur Lift" }, used: 0, perMonth: 2 });
    const res = await selfRoute.POST(req("/api/entries", { method: "POST", cookie, body: { courtId: ipoh.floor, by: "travel" } }));
    expect(res.status).toBe(201);
    expect(((await res.json()) as { admission: unknown }).admission).toMatchObject({ admittedBy: "travel", travel: { used: 1, perMonth: 2 } });
  });
});

describe("what the venue sees", () => {
  it("says on its page that it takes travel visits, and how many days", async () => {
    const [floor] = await publicEntries(ipoh.venueId);
    expect(floor.travelVisits).toBe(2);
    const [home] = await publicEntries(unplaced.venueId);
    expect(home.travelVisits).toBeNull();
  });

  it("lets the desk read how it stands and a manager change it, logged; counts this month, never who", async () => {
    at(DAY(20));
    const d = await createAdmin({ name: "Dee Desk", email: `desk${++n}@travel.test`, password: "a long enough password", venueId: ipoh.venueId, role: "desk" });
    if (!d.ok) throw new Error("admin");
    const deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(d.admin.id)).token}`;
    const managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(ipoh.manager.id)).token}`;
    const read = await settingsRoute.GET(req(`/api/admin/travel-visits?venueId=${ipoh.venueId}`, { cookie: deskCookie }));
    expect(read.status).toBe(200);
    // Here on the 10th and 12th of March (the traveller) and on the 10th (Siti): three visits.
    expect(await read.json()).toMatchObject({ setting: { perMonth: 2, located: true }, month: { hosted: 3, away: 0 }, rules: { minKm: TRAVEL_MIN_KM, maxVisits: 8 }, mayChange: false });
    const home = (await (await settingsRoute.GET(req(`/api/admin/travel-visits?venueId=${kl.venueId}`, { cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(kl.manager.id)).token}` }))).json()) as {
      month: { away: number };
    };
    expect(home.month.away).toBe(3);
    const refused = await settingsRoute.POST(req("/api/admin/travel-visits", { method: "POST", cookie: deskCookie, body: { venueId: ipoh.venueId, perMonth: 5 } }));
    expect(refused.status).toBe(403);
    const changed = await settingsRoute.POST(req("/api/admin/travel-visits", { method: "POST", cookie: managerCookie, body: { venueId: ipoh.venueId, perMonth: 5 } }));
    expect(changed.status).toBe(200);
    expect(await travelSetting(ipoh.venueId)).toMatchObject({ perMonth: 5 });
    expect((await listActivity([ipoh.venueId])).some((a) => a.detail?.includes("Travel visits: taking part, 5 days a month"))).toBe(true);
    // Another venue's manager is turned away.
    const stranger = await settingsRoute.GET(req(`/api/admin/travel-visits?venueId=${ipoh.venueId}`, { cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(kl.manager.id)).token}` }));
    expect(stranger.status).toBe(403);
  });

  it("the desk admits on a travel visit and logs where the member is from", async () => {
    const managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(ipoh.manager.id)).token}`;
    const visitor = { name: "Vera Visitor", phone: phone() };
    await member(kl, visitor);
    const look = (await (await deskRoute.GET(req(`/api/admin/entries?venueId=${ipoh.venueId}&courtId=${ipoh.floor}`, { cookie: managerCookie, phone: visitor.phone }))).json()) as {
      customer: { travel: unknown };
    };
    expect(look.customer.travel).toMatchObject({ home: { name: "Kuala Lumpur Lift" }, used: 0 });
    const res = await deskRoute.POST(
      req("/api/admin/entries", { method: "POST", cookie: managerCookie, body: { venueId: ipoh.venueId, courtId: ipoh.floor, phone: visitor.phone, name: visitor.name, by: "travel" } })
    );
    expect(res.status).toBe(201);
    expect((await listActivity([ipoh.venueId])).some((a) => a.detail?.includes("a travel visit, member at Kuala Lumpur Lift (1 of 5 this month)"))).toBe(true);
  });
});

describe("a members-only host", () => {
  it("lets a member from elsewhere in on a travel visit, at the desk and by themself, and nobody else in without its own membership", async () => {
    const host = await gym("Penang Members", PENANG, { selfCheckIn: true });
    await getDb().prepare("UPDATE venues SET access = 'members' WHERE id = ?").run(host.venueId);
    expect((await setTravelVisits(host.venueId, 3)).ok).toBe(true);
    const visitor = { name: "Mira Member", phone: phone() };
    await member(kl, visitor);
    const admitted = await desk(host, visitor);
    expect(admitted).toMatchObject({ ok: true, admittedBy: "travel", travel: { home: { id: kl.venueId }, used: 1, perMonth: 3 } });
    if (admitted.ok) await out(host, admitted.id);
    // A stranger, with no membership here or in the arrangement, is refused as ever, even paying.
    const stranger = { name: "Stan Stranger", phone: phone() };
    expect(await desk(host, stranger, { kind: "walk_in", via: "cash" })).toMatchObject({ ok: false, code: "R9_NOT_MEMBER" });
    expect(await desk(host, stranger)).toMatchObject({ ok: false });
    // By themself, signed in on the proved number.
    const p = phone();
    const made = await registerUser({ name: "Pia Proved", email: `proved${n}@travel.test`, phone: p, password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    await getDb().prepare("UPDATE users SET verified_phone = phone, phone_verified_at = now() WHERE id = ?").run(made.user.id);
    await member(kl, { name: "Pia Proved", phone: p });
    const cookie = `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}`;
    const res = await selfRoute.POST(req("/api/entries", { method: "POST", cookie, body: { courtId: host.floor, by: "travel" } }));
    expect(res.status).toBe(201);
    // Asking to come in on a membership here, which they do not hold, is still turned away.
    const own = await selfRoute.POST(req("/api/entries", { method: "POST", cookie, body: { courtId: host.floor, by: "membership" } }));
    expect(own.status).toBeGreaterThanOrEqual(400);
  });
});

describe("a private venue", () => {
  it("cannot take part, and one that turns private stops letting visitors in and its members out at once", async () => {
    const closed = await gym("Melaka Private", MELAKA);
    await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(closed.venueId);
    expect(await setTravelVisits(closed.venueId, 4)).toMatchObject({ ok: false, code: "TRAVEL_PRIVATE" });
    expect(await travelSetting(closed.venueId)).toMatchObject({ perMonth: null, private: true });

    // Taking part while public, then private: as host it offers nothing, and its own members get nothing elsewhere.
    const was = await gym("Melaka Open", { lat: 2.2, lng: 102.24 });
    expect((await setTravelVisits(was.venueId, 4)).ok).toBe(true);
    const visitor = { name: "Vic Visitor", phone: phone() };
    await member(kl, visitor);
    const theirs = { name: "Hana Home", phone: phone() };
    await member(was, theirs);
    expect((await optionsAt(was, visitor)).travel).not.toBeNull();
    expect((await optionsAt(ipoh, theirs)).travel).not.toBeNull();
    await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(was.venueId);
    expect((await optionsAt(was, visitor)).travel).toBeNull();
    expect(await desk(was, visitor)).toMatchObject({ ok: false });
    expect((await optionsAt(ipoh, theirs)).travel).toBeNull();
    expect(await travelSetting(was.venueId)).toMatchObject({ perMonth: 4, private: true });
    const [floor] = await publicEntries(was.venueId);
    expect(floor.travelVisits).toBeNull();
    // Leaving still works, so a private venue can clear the number it had.
    expect((await setTravelVisits(was.venueId, null)).ok).toBe(true);
  });
});

describe("a host with several branches", () => {
  it("gives each visitor one allowance across the business: each branch's own number caps the days visited at any of them", async () => {
    const biz = (await getDb().prepare("INSERT INTO businesses (name) VALUES ('Northern Iron') RETURNING id").get()) as { id: number };
    const a = await gym("Penang North", PENANG, { businessId: biz.id });
    const b = await gym("Ipoh North", { lat: 4.59, lng: 101.1 }, { businessId: biz.id });
    expect((await setTravelVisits(a.venueId, 2)).ok).toBe(true);
    expect((await setTravelVisits(b.venueId, 3)).ok).toBe(true);
    const visitor = { name: "Bea Branches", phone: phone() };
    await member(kl, visitor);

    at(DAY(3));
    const first = await desk(a, visitor);
    expect(first).toMatchObject({ ok: true, travel: { used: 1, perMonth: 2 } });
    if (first.ok) await out(a, first.id);
    // The other branch the same day: the same day, not another visit.
    const sameDay = await desk(b, visitor);
    expect(sameDay).toMatchObject({ ok: true, travel: { used: 1, perMonth: 3 } });
    if (sameDay.ok) await out(b, sameDay.id);

    at(DAY(4));
    const second = await desk(b, visitor);
    expect(second).toMatchObject({ ok: true, travel: { used: 2, perMonth: 3 } });
    if (second.ok) await out(b, second.id);

    at(DAY(5));
    // Two days at the business: the branch allowing two says that is all; the one allowing three lets one more in.
    expect((await optionsAt(a, visitor)).travel).toMatchObject({ used: 2, perMonth: 2 });
    expect(await desk(a, visitor)).toMatchObject({ ok: false, code: "NBK_TRAVEL_USED", vars: { count: 2 } });
    const third = await desk(b, visitor);
    expect(third).toMatchObject({ ok: true, travel: { used: 3, perMonth: 3 } });
    if (third.ok) await out(b, third.id);

    at(DAY(6));
    expect(await desk(b, visitor)).toMatchObject({ ok: false, code: "NBK_TRAVEL_USED", vars: { count: 3 } });
    // Each branch still counts only its own guests in its month.
    expect(await travelSetting(a.venueId)).toMatchObject({ perMonth: 2 });
  });
});
