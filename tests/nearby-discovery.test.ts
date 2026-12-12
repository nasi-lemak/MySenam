import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), redirect: () => {}, notFound: () => {} }));

import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { registerUser } from "../src/lib/auth";
import { updatePolicy } from "../src/lib/booking-policy";
import { getDb } from "../src/lib/db";
import { findGames, openGame } from "../src/lib/games";
import { createResources } from "../src/lib/resources";
import { createBooking, createClassSessions, createVenue, dropInOffer, forgetDropInOffer } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as classesRoute } from "../src/app/api/classes/route";

/**
 * Nearby discovery (docs/features/discovery.md#near-somewhere): with a place the visitor chose (typed, or the phone's
 * own position given), the games, classes and places to drop in are those within its distance, ordered by it, as the
 * venue list is: on /games and /classes each day's nearest first; on the front page's few, the nearest first whatever
 * the day. Nothing is near anything without a place chosen: the lists stay soonest first.
 */

// Kuantan, far from the starter venues, and venues at about 0, 3, 8 and 55 km north of it.
const HERE = { lat: 3.8, lng: 103.3 };
const AWAY = { near: 0, mid: 0.03, far: 0.07, out: 0.5 };
const D1 = addDays(todayISO(), 2);
const D2 = addDays(todayISO(), 3);

const venues: Record<keyof typeof AWAY, { id: number; court: number; gym: number }> = {} as never;
const games: Record<string, number> = {};
let n = 0;

async function host() {
  n++;
  const made = await registerUser({ name: `Host ${n}`, email: `near${n}@game.my`, phone: `01240${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

async function game(label: string, at: keyof typeof AWAY, date: string, hour: number) {
  const h = await host();
  const b = await createBooking({ courtId: venues[at].court, date, hours: [hour], name: h.name, phone: h.phone, userId: h.id });
  if (!b.ok) throw new Error(b.error);
  const made = await openGame(h.id, { bookingCode: b.booking.code, spots: 2, level: null, share: 10, autoAccept: true });
  if (!made.ok) throw new Error(made.error);
  games[label] = made.game.id;
}

const ids = () => Object.values(venues).map((v) => v.id);
const label = (id: number) => Object.entries(games).find(([, g]) => g === id)?.[0];

beforeAll(async () => {
  for (const [key, dLat] of Object.entries(AWAY) as [keyof typeof AWAY, number][]) {
    const v = await createVenue({ name: `Near ${key}`, area: "Kuantan", address: `1 ${key} Road`, phone: "0955550000", openMin: 0, closeMin: 24 * 60 });
    if (!v.ok) throw new Error(v.error);
    await getDb().prepare("UPDATE venues SET lat = ?, lng = ? WHERE id = ?").run(HERE.lat + dLat, HERE.lng, v.venue.id);
    const court = await createResources({ venueId: v.venue.id, sport: "badminton", count: 1, offPeakRate: 20, peakRate: 20 });
    const gym = await createResources({ venueId: v.venue.id, sport: "gym", count: 1, offPeakRate: 10, peakRate: 10, capacity: 10 });
    if (!court.ok || !gym.ok) throw new Error("resources");
    venues[key] = { id: v.venue.id, court: court.courts[0].id, gym: gym.courts[0].id };
  }
  // On the first day the farthest is soonest; the nearest has one each day.
  await game("far-d1", "far", D1, 8);
  await game("mid-d1", "mid", D1, 9);
  await game("near-d1", "near", D1, 10);
  await game("near-d2", "near", D2, 8);
  await game("out-d1", "out", D1, 7);
  for (const [key, hour] of [["far", 8], ["mid", 9], ["near", 10], ["out", 7]] as const) {
    const made = await createClassSessions({ courtId: venues[key].court, name: `Class ${key}`, instructor: "Siti", date: D1, startHour: hour + 6, endHour: hour + 7, capacity: 1, price: 25 });
    if (!made.ok) throw new Error(made.error);
  }
  for (const key of ["near", "far", "out"] as const) expect((await updatePolicy({ court: venues[key].gym }, { entryMode: true, entryPrice: 8 })).ok).toBe(true);
});

describe("open games near a place", () => {
  it("are those within its distance, each day's nearest first, with how far", async () => {
    const found = await findGames({ venueIds: ids(), near: { ...HERE, km: 10 } });
    expect(found.map((g) => label(g.id))).toEqual(["near-d1", "mid-d1", "far-d1", "near-d2"]);
    expect(found.map((g) => g.distanceKm)).toEqual([0, 3.3, 7.8, 0]);
  });

  it("are the nearest first whatever the day, for the front page's few", async () => {
    const found = await findGames({ venueIds: ids(), near: { ...HERE, km: 10 }, nearestFirst: true, limit: 3 });
    expect(found.map((g) => label(g.id))).toEqual(["near-d1", "near-d2", "mid-d1"]);
  });

  it("stay soonest first with no place chosen, and nothing says how far", async () => {
    const found = await findGames({ venueIds: ids() });
    expect(found.map((g) => label(g.id))).toEqual(["out-d1", "far-d1", "mid-d1", "near-d1", "near-d2"]);
    expect(found.every((g) => g.distanceKm === undefined)).toBe(true);
  });
});

describe("classes near a place", () => {
  it("are those within its distance, each day's nearest first, through the page's own route", async () => {
    const res = await classesRoute(new NextRequest(`http://localhost/api/classes?near=${HERE.lat},${HERE.lng}&km=10&date=${D1}`));
    const body = (await res.json()) as { classes: { name: string; distanceKm?: number }[] };
    const mine = body.classes.filter((c) => c.name.startsWith("Class "));
    expect(mine.map((c) => c.name)).toEqual(["Class near", "Class mid", "Class far"]);
    expect(mine.map((c) => c.distanceKm)).toEqual([0, 3.3, 7.8]);
    const anywhere = (await (await classesRoute(new NextRequest(`http://localhost/api/classes?date=${D1}`))).json()) as { classes: { name: string }[] };
    expect(anywhere.classes.filter((c) => c.name.startsWith("Class ")).map((c) => c.name)).toEqual(["Class far", "Class mid", "Class near", "Class out"].sort((a, b) => order(a) - order(b)));
  });
});

/** The classes' start times, for their order with no place: the out one at 13:00 first. */
const order = (name: string) => ({ "Class out": 13, "Class far": 14, "Class mid": 15, "Class near": 16 })[name] ?? 0;

describe("places to drop in near a place", () => {
  it("are those within its distance, nearest first, kept apart from the offer anywhere", async () => {
    forgetDropInOffer();
    const near = await dropInOffer({ venueIds: ids(), near: { ...HERE, km: 10 } });
    expect(near.places.map((p) => [p.venue.id, p.distanceKm])).toEqual([
      [venues.near.id, 0],
      [venues.far.id, 7.8],
    ]);
    const closer = await dropInOffer({ venueIds: ids(), near: { ...HERE, km: 5 } });
    expect(closer.places.map((p) => p.venue.id)).toEqual([venues.near.id]);
    const anywhere = await dropInOffer({ venueIds: ids() });
    expect(anywhere.places.map((p) => p.venue.id).sort()).toEqual([venues.near.id, venues.far.id, venues.out.id].sort());
    expect(anywhere.places.every((p) => p.distanceKm === undefined)).toBe(true);
    // The activity chosen too.
    expect((await dropInOffer({ venueIds: ids(), sport: "gym", near: { ...HERE, km: 10 } })).places.map((p) => p.venue.id)).toEqual([venues.near.id, venues.far.id]);
  });
});

describe("the front page near a place", () => {
  it("draws its games, classes and places to drop in from within the distance chosen, nearest first, each saying how far", async () => {
    forgetDropInOffer();
    const { default: HomePage } = await import("../src/app/page");
    const page = async (q: Record<string, string>) => renderToStaticMarkup((await HomePage({ searchParams: Promise.resolve(q) })) as never);
    const near = await page({ near: `${HERE.lat},${HERE.lng}`, km: "10", where: "Kuantan" });
    const section = (html: string, id: string) => html.slice(html.indexOf(`data-testid="${id}"`), html.indexOf("</ul>", html.indexOf(`data-testid="${id}"`)));
    const gamesShown = section(near, "home-games");
    expect(gamesShown.indexOf("Near near")).toBeGreaterThan(-1);
    expect(gamesShown).not.toContain("Near out");
    expect(gamesShown.indexOf("Near near")).toBeLessThan(gamesShown.indexOf("Near mid"));
    const classesShown = section(near, "home-classes");
    expect(classesShown).not.toContain("Class out");
    expect(classesShown.indexOf("Class near")).toBeLessThan(classesShown.indexOf("Class mid"));
    expect(classesShown).toContain("3.3 km");
    const dropIns = section(near, "home-dropins");
    expect(dropIns).not.toContain("Near out");
    expect(dropIns).toContain("7.8 km");
    // The lists in full open near the same place.
    expect(near).toContain(`href="/games?near=${HERE.lat}%2C${HERE.lng}&amp;km=10&amp;where=Kuantan"`);
    expect(near).toContain(`href="/classes?near=${HERE.lat}%2C${HERE.lng}&amp;km=10&amp;where=Kuantan"`);
    // No place chosen: nothing is near anything.
    const anywhere = await page({});
    expect(section(anywhere, "home-classes")).not.toContain(" km");
  });
});
