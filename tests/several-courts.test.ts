import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { setDatedRatesTogether, setRatesTogether } from "../src/lib/court-batches";
import { listCourtChanges, setCourtRates } from "../src/lib/dated-changes";
import { createOutage, createOutages, listOutages } from "../src/lib/outages";
import { setCourtActivities } from "../src/lib/resources";
import { createBooking, createCourt, createVenue, getBookingById, getCourt, quoteFor, updateCourt } from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import * as courtsRoute from "../src/app/api/admin/courts/route";
import * as courtChangesRoute from "../src/app/api/admin/courts/[id]/changes/route";
import * as outagesRoute from "../src/app/api/admin/outages/route";

/**
 * Changing every court of a sport at once (docs/features/pricing.md#several-courts-at-once): the rates table, rates
 * from a date and taking courts out of service. Each court goes through the function that changes one court, all in
 * one transaction: every court takes the change or none does, and only the venue's manager may make it.
 */

const ZONE = "Asia/Kuala_Lumpur";
const at = (h: number) => h * 60;
let n = 0;
const phone = () => `0178${String(++n).padStart(6, "0")}`;
const day = (d: number) => addDays(todayISO(ZONE), d);

let venueId: number;
let otherVenueId: number;
let badminton: number[];
let squash: number;
let foreign: number;
let managerCookie: string;
let deskCookie: string;
let otherManagerCookie: string;

const req = (url: string, method: string, cookie: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": `10.63.${++n % 250}.${n % 200}`, cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const rates = async (id: number) => {
  const c = (await getCourt(id))!;
  return [c.offPeakRate, c.peakRate, c.memberOffPeakRate, c.memberPeakRate];
};

beforeAll(async () => {
  const made = await createVenue({ name: "Many Courts", area: "PJ", address: "x", phone: "0312349191", openMin: at(8), closeMin: at(22) });
  const other = await createVenue({ name: "Next Door", area: "PJ", address: "y", phone: "0312349292", openMin: at(8), closeMin: at(22) });
  if (!made.ok || !other.ok) throw new Error("venue");
  venueId = made.venue.id;
  otherVenueId = other.venue.id;
  badminton = [];
  for (let i = 1; i <= 3; i++) {
    const c = await createCourt({ venueId, name: `Court ${i}`, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    badminton.push(c.court.id);
  }
  const s = await createCourt({ venueId, name: "Squash 1", sport: "squash", offPeakRate: 25, peakRate: 35 });
  const f = await createCourt({ venueId: otherVenueId, name: "Their court", sport: "badminton", offPeakRate: 15, peakRate: 25 });
  if (!s.ok || !f.ok) throw new Error("court");
  squash = s.court.id;
  foreign = f.court.id;
  const manager = await createAdmin({ name: "Mira Manager", email: "mira@many.test", password: "manager-pass-1", venueId });
  const desk = await createAdmin({ name: "Dina Desk", email: "dina@many.test", password: "desk-password-1", venueId, role: "desk" });
  const otherManager = await createAdmin({ name: "Nora Next", email: "nora@next.test", password: "manager-pass-2", venueId: otherVenueId });
  if (!manager.ok || !desk.ok || !otherManager.ok) throw new Error("staff");
  managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(manager.admin.id)).token}`;
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
  otherManagerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(otherManager.admin.id)).token}`;
});

describe("the same rates for every court of a sport", () => {
  it("saves them on each court, logged court by court, and the booking prices by them", async () => {
    const res = await courtsRoute.PATCH(req("http://localhost/api/admin/courts", "PATCH", managerCookie, { venueId, courtIds: badminton, offPeakRate: 22, peakRate: 32, memberOffPeakRate: 18, memberPeakRate: null }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.courts).toHaveLength(3);
    for (const id of badminton) expect(await rates(id)).toEqual([22, 32, 18, null]);
    // The other sport is left alone.
    expect(await rates(squash)).toEqual([25, 35, null, null]);
    // A weekday, so 10:00 is off-peak (a weekend is peak all day).
    let weekday = day(3);
    while ([0, 6].includes(dayOfWeek(weekday))) weekday = addDays(weekday, 1);
    const q = await quoteFor({ courtId: badminton[2], date: weekday, start: at(10), minutes: 60 });
    expect(q).toMatchObject({ ok: true, quote: { court: 22 } });
    const log = (await listActivity([venueId])).filter((e) => e.action === "court.changed" && (e.detail ?? "").includes("3 courts at once"));
    expect(log).toHaveLength(3);
  });

  it("changes none of them when one court refuses, and says which", async () => {
    // Court 2's member rate is above the public rate asked for: refused there, as changing that court alone would be.
    expect((await updateCourt(badminton[1], { memberOffPeakRate: 20 })).ok).toBe(true);
    const before = await Promise.all(badminton.map(rates));
    const done = await setRatesTogether(venueId, badminton, { offPeakRate: 19 });
    expect(done).toMatchObject({ ok: false, error: "The off-peak member rate is higher than the public one.", court: "Court 2", courtId: badminton[1] });
    expect(await Promise.all(badminton.map(rates))).toEqual(before);

    const res = await courtsRoute.PATCH(req("http://localhost/api/admin/courts", "PATCH", managerCookie, { venueId, courtIds: badminton, offPeakRate: 19 }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ court: "Court 2", error: "The off-peak member rate is higher than the public one." });
    expect(await Promise.all(badminton.map(rates))).toEqual(before);
  });

  it("checks each rate as one court's change does", async () => {
    const res = await courtsRoute.PATCH(req("http://localhost/api/admin/courts", "PATCH", managerCookie, { venueId, courtIds: badminton, peakRate: -1 }));
    expect(res.status).toBe(400);
    expect((await courtsRoute.PATCH(req("http://localhost/api/admin/courts", "PATCH", managerCookie, { venueId, courtIds: [] , peakRate: 30 }))).status).toBe(400);
    expect((await courtsRoute.PATCH(req("http://localhost/api/admin/courts", "PATCH", managerCookie, { venueId, courtIds: badminton }))).status).toBe(409);
  });

  it("is a manager's, for courts of their own venue only", async () => {
    const before = await rates(badminton[0]);
    expect((await courtsRoute.PATCH(req("http://localhost/api/admin/courts", "PATCH", deskCookie, { venueId, courtIds: badminton, peakRate: 40 }))).status).toBe(403);
    // Another venue's manager, naming this venue or slipping these courts in with their own.
    expect((await courtsRoute.PATCH(req("http://localhost/api/admin/courts", "PATCH", otherManagerCookie, { venueId, courtIds: badminton, peakRate: 40 }))).status).toBe(403);
    expect((await courtsRoute.PATCH(req("http://localhost/api/admin/courts", "PATCH", otherManagerCookie, { venueId: otherVenueId, courtIds: [foreign, badminton[0]], peakRate: 40 }))).status).toBe(404);
    expect(await rates(badminton[0])).toEqual(before);
    expect(await rates(foreign)).toEqual([15, 25, null, null]);
  });
});

describe("rates from a date for every court of a sport", () => {
  it("sets each court's own change, with other activities' rates where a court offers them", async () => {
    expect((await setCourtActivities(badminton[0], [{ sport: "pickleball", offPeakRate: 10, peakRate: 10 }])).ok).toBe(true);
    // A weekday, so 10:00 is off-peak (a weekend is peak all day).
    let from = day(20);
    while ([0, 6].includes(dayOfWeek(from))) from = addDays(from, 1);
    const res = await courtChangesRoute.POST(
      req(`http://localhost/api/admin/courts/${badminton[0]}/changes`, "POST", managerCookie, {
        kind: "rates", from, offPeakRate: 26, peakRate: 36, activities: [{ sport: "pickleball", offPeakRate: 12, peakRate: 12 }], alsoCourtIds: badminton.slice(1),
      }),
      { params: Promise.resolve({ id: String(badminton[0]) }) }
    );
    expect(res.status).toBe(201);
    expect((await res.json()).changes).toHaveLength(3);
    const listed = await listCourtChanges(venueId);
    for (const id of badminton) expect(listed.find((l) => l.courtId === id)?.rates).toMatchObject([{ from, offPeakRate: 26, peakRate: 36 }]);
    expect(listed.find((l) => l.courtId === badminton[0])?.rates[0].activities).toEqual([{ sport: "pickleball", offPeakRate: 12, peakRate: 12 }]);
    expect(listed.find((l) => l.courtId === badminton[1])?.rates[0].activities).toEqual([]);
    // Priced by the date booked, court by court.
    expect(await quoteFor({ courtId: badminton[2], date: from, start: at(10), minutes: 60 })).toMatchObject({ ok: true, quote: { court: 26 } });
  });

  it("saves none when one court already has a change from that date", async () => {
    const from = day(25);
    expect((await setCourtRates((await getCourt(badminton[2]))!, { from, offPeakRate: 40, peakRate: 40 })).ok).toBe(true);
    const done = await setDatedRatesTogether(await Promise.all(badminton.map(async (id) => (await getCourt(id))!)), { from, offPeakRate: 27, peakRate: 37 });
    expect(done).toMatchObject({ ok: false, court: "Court 3", error: `There is already a change from ${from}. Change that one instead.` });
    const listed = await listCourtChanges(venueId);
    expect(listed.find((l) => l.courtId === badminton[0])?.rates.some((r) => r.from === from)).toBe(false);
    expect(listed.find((l) => l.courtId === badminton[1])?.rates.some((r) => r.from === from)).toBe(false);
  });

  it("is refused for the desk and for another venue's courts", async () => {
    const body = { kind: "rates", from: day(30), offPeakRate: 28, peakRate: 38, alsoCourtIds: [foreign] };
    const ctx = { params: Promise.resolve({ id: String(badminton[0]) }) };
    expect((await courtChangesRoute.POST(req(`http://localhost/api/admin/courts/${badminton[0]}/changes`, "POST", deskCookie, body), ctx)).status).toBe(403);
    expect((await courtChangesRoute.POST(req(`http://localhost/api/admin/courts/${badminton[0]}/changes`, "POST", managerCookie, body), { params: Promise.resolve({ id: String(badminton[0]) }) })).status).toBe(404);
    expect((await listCourtChanges(venueId)).find((l) => l.courtId === badminton[0])?.rates.some((r) => r.from === day(30))).toBe(false);
  });
});

describe("taking every court of a sport out of service", () => {
  it("takes them all out for the same days", async () => {
    const done = await createOutages({ courtIds: badminton, startsOn: day(40), endsOn: day(41), reason: "Floor varnish", adminId: 1 });
    expect(done).toMatchObject({ ok: true, cancelled: 0 });
    if (!done.ok) return;
    expect(done.outages.map((o) => o.courtId).sort()).toEqual([...badminton].sort());
  });

  it("takes none out when one court cannot go, and says which", async () => {
    expect((await createOutage({ courtId: badminton[1], startsOn: day(50), endsOn: day(50), adminId: 1 })).ok).toBe(true);
    const done = await createOutages({ courtIds: badminton, startsOn: day(49), endsOn: day(51), adminId: 1 });
    expect(done).toMatchObject({ ok: false, court: "Court 2" });
    const out = await listOutages([venueId]);
    expect(out.filter((o) => o.startsOn === day(49))).toEqual([]);
  });

  it("lists what is booked on every court together, each with its court, and cancels it all only when told", async () => {
    const a = await createBooking({ courtId: badminton[0], date: day(6), start: at(10), minutes: 60, name: "Hana", phone: phone() });
    const b = await createBooking({ courtId: badminton[2], date: day(6), start: at(12), minutes: 60, name: "Ivy", phone: phone() });
    if (!a.ok || !b.ok) throw new Error("booking");
    const body = { courtIds: badminton, startsOn: day(6), endsOn: day(6), reason: "Leak" };
    const res = await outagesRoute.POST(req("http://localhost/api/admin/outages", "POST", managerCookie, body));
    expect(res.status).toBe(409);
    const refused = await res.json();
    expect(refused.affected.map((x: { court: string; ref: string }) => [x.court, x.ref])).toEqual([["Court 1", a.booking.code], ["Court 3", b.booking.code]]);
    expect((await listOutages([venueId])).filter((o) => o.startsOn === day(6))).toEqual([]);

    const done = await outagesRoute.POST(req("http://localhost/api/admin/outages", "POST", managerCookie, { ...body, cancelAffected: true }));
    expect(done.status).toBe(201);
    expect(await done.json()).toMatchObject({ cancelled: 2 });
    expect((await getBookingById(a.booking.id))?.status).toBe("cancelled");
    expect((await getBookingById(b.booking.id))?.status).toBe("cancelled");
    expect((await listOutages([venueId])).filter((o) => o.startsOn === day(6))).toHaveLength(3);
  });

  it("is refused for the desk and for courts of two venues", async () => {
    const body = { courtIds: badminton, startsOn: day(70), endsOn: day(70) };
    expect((await outagesRoute.POST(req("http://localhost/api/admin/outages", "POST", deskCookie, body))).status).toBe(403);
    expect((await outagesRoute.POST(req("http://localhost/api/admin/outages", "POST", managerCookie, { ...body, courtIds: [badminton[0], foreign] }))).status).toBe(403);
    expect((await outagesRoute.POST(req("http://localhost/api/admin/outages", "POST", otherManagerCookie, { ...body, courtIds: [foreign, badminton[0]] }))).status).toBe(403);
    expect((await listOutages([venueId, otherVenueId])).filter((o) => o.startsOn === day(70))).toEqual([]);
  });
});
