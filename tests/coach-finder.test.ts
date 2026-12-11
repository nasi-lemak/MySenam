import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { addTimeOff, retireCoach, saveCoach } from "../src/lib/coaching";
import { findCoaches, hasPublicCoaching, MOST_COACHES, type CoachFilter, type PublicCoach } from "../src/lib/coach-finder";
import { setCoachChoice } from "../src/lib/lesson-coaches";
import { getDb } from "../src/lib/db";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET } from "../src/app/api/coaches/route";

/**
 * Coaching across venues, for the *Classes and coaching* page (DSC-24; docs/features/programmes.md#finding-coaching):
 * the coaches venues show on their own pages, at venues in public lists, with only what those pages show; by activity,
 * area or distance, and a day (those taking lessons that weekday and not off), each choice counted.
 */

const HOURS = (weekdays: number[]) => weekdays.map((weekday) => ({ weekday, from: 9 * 60, until: 18 * 60 }));
let bangsar: number;
let cheras: number;
let hidden: number;
let ana: number;
let ben: number;
let off: number;

async function venue(name: string, area: string, lat: number, lng: number) {
  const made = await createVenue({ name, area, address: `1 ${name}`, phone: "0322223333" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE venues SET lat = ?, lng = ? WHERE id = ?").run(lat, lng, made.venue.id);
  return made.venue.id;
}

async function coach(venueId: number, name: string, sports: string[], weekdays: number[], bio?: string) {
  const saved = await saveCoach(venueId, { name, sports, rate: 80, hours: HOURS(weekdays), ...(bio ? { bio } : {}) });
  if (!saved.ok) throw new Error(saved.error);
  return saved.coach.id;
}

const day = addDays(todayISO(), 3);
const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
const otherDay = (weekday + 1) % 7;

beforeAll(async () => {
  bangsar = await venue("Bangsar Racquet", "Bangsar", 3.13, 101.67);
  cheras = await venue("Cheras Hall", "Cheras", 3.09, 101.74);
  hidden = await venue("Condo Courts", "Bangsar", 3.13, 101.68);
  await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(hidden);
  ana = await coach(bangsar, "Ana Lim", ["tennis", "badminton"], [weekday], "Former state player.");
  ben = await coach(cheras, "Ben Tan", ["badminton"], [otherDay]);
  off = await coach(cheras, "Chin Off", ["badminton"], [weekday]);
  expect((await addTimeOff(off, { from: day, until: day })).ok).toBe(true);
  await coach(hidden, "Private Coach", ["tennis"], [weekday]);
  const gone = await coach(bangsar, "Gone Coach", ["tennis"], [weekday]);
  expect(await retireCoach(gone, bangsar)).toBe(true);
});

const ask = async (query: string) => (await GET(new NextRequest(`http://localhost/api/coaches${query}`))).json();
/** The first page of coaches for these choices. */
const firstPage = async (filter: CoachFilter = {}): Promise<PublicCoach[]> => (await findCoaches(filter)).coaches;

describe("finding coaching across venues", () => {
  it("lists the active coaches at venues in public lists, by venue and name, with only what a venue's page shows", async () => {
    const all = await firstPage();
    expect(all.map((c) => c.name)).toEqual(["Ana Lim", "Ben Tan", "Chin Off"]);
    const first = all[0];
    // What the venue's own page shows of a coach, and the venue: no link, hours, time off or anything else of theirs.
    expect(Object.keys(first).sort()).toEqual(["bio", "id", "name", "rate", "sports", "venueArea", "venueAssigns", "venueId", "venueName"]);
    expect(first).toMatchObject({ id: ana, name: "Ana Lim", bio: "Former state player.", sports: ["tennis", "badminton"], rate: 80, venueId: bangsar, venueName: "Bangsar Racquet", venueArea: "Bangsar", venueAssigns: false });
    expect(await hasPublicCoaching()).toBe(true);
  });

  it("on a storefront, only its own venues", async () => {
    expect((await firstPage({ venueIds: [cheras] })).map((c) => c.id)).toEqual([ben, off]);
    expect(await firstPage({ venueIds: [] })).toEqual([]);
    expect(await hasPublicCoaching([hidden])).toBe(false);
  });

  it("on a day, only those taking lessons that weekday and not off that day", async () => {
    expect((await firstPage({ date: day })).map((c) => c.id)).toEqual([ana]);
  });

  it("near a place, within the distance, nearest first, each saying how far", async () => {
    const near = await firstPage({ near: { lat: 3.13, lng: 101.67, km: 5 } });
    expect(near.map((c) => c.id)).toEqual([ana]);
    expect(near[0].distanceKm).toBe(0);
    const wider = await firstPage({ near: { lat: 3.13, lng: 101.67, km: 25 } });
    expect(wider.map((c) => c.id)).toEqual([ana, ben, off]);
  });

  it("says where the venue assigns the coach, so a lesson is booked for the activity", async () => {
    expect((await setCoachChoice(cheras, "venue")).ok).toBe(true);
    try {
      expect((await firstPage({ venueIds: [cheras] })).every((c) => c.venueAssigns)).toBe(true);
    } finally {
      await setCoachChoice(cheras, "customer");
    }
  });

  it("answers by activity and area, counting each choice with the others applied", async () => {
    const tennis = await ask("?sport=tennis");
    expect(tennis.coaches.map((c: PublicCoach) => c.id)).toEqual([ana]);
    // Every activity coached, counted in the area chosen (none here); every area, for the activity chosen.
    expect(tennis.sports).toEqual([
      { sport: "badminton", count: 3 },
      { sport: "tennis", count: 1 },
    ]);
    expect(tennis.areas).toEqual([{ area: "Bangsar", count: 1 }]);
    const cherasOnly = await ask("?area=Cheras");
    expect(cherasOnly.coaches.map((c: PublicCoach) => c.id)).toEqual([ben, off]);
    expect(cherasOnly.sports).toEqual([{ sport: "badminton", count: 2 }]);
    expect((await ask(`?date=${day}&sport=badminton`)).coaches.map((c: PublicCoach) => c.id)).toEqual([ana]);
    // Near a place, no areas to choose between.
    expect((await ask("?near=3.13,101.67&km=5")).areas).toEqual([]);
    expect(MOST_COACHES).toBeGreaterThan(0);
  });

  it("refuses what it does not understand", async () => {
    expect((await GET(new NextRequest("http://localhost/api/coaches?sport=quidditch"))).status).toBe(400);
    expect((await GET(new NextRequest("http://localhost/api/coaches?date=tomorrow"))).status).toBe(400);
    expect((await GET(new NextRequest("http://localhost/api/coaches?from=-1"))).status).toBe(400);
    expect((await GET(new NextRequest("http://localhost/api/coaches?from=two"))).status).toBe(400);
  });
});

describe("more coaches than one page (B142)", () => {
  it("reaches the 61st coach on the next page, saying how many match", async () => {
    const ampang = await venue("Ampang Squash", "Ampang", 3.15, 101.76);
    const ids: number[] = [];
    for (let i = 1; i <= MOST_COACHES + 1; i++) ids.push(await coach(ampang, `Squash Coach ${String(i).padStart(2, "0")}`, ["squash"], [weekday]));
    const first = await ask("?sport=squash");
    expect(first.coaches).toHaveLength(MOST_COACHES);
    expect(first.total).toBe(MOST_COACHES + 1);
    expect(first.next).toBe(MOST_COACHES);
    const second = await ask(`?sport=squash&from=${first.next}`);
    expect(second.coaches.map((c: PublicCoach) => c.id)).toEqual([ids.at(-1)]);
    expect(second.total).toBe(MOST_COACHES + 1);
    expect(second.next).toBeNull();
    // Every one reached once, by venue then name.
    expect([...first.coaches, ...second.coaches].map((c: PublicCoach) => c.id)).toEqual(ids);
  });
});

/** How many times the database is asked while `read` runs. */
async function queries<T>(read: () => Promise<T>): Promise<{ value: T; queries: number }> {
  const spy = vi.spyOn(getDb(), "prepare");
  try {
    return { value: await read(), queries: spy.mock.calls.length };
  } finally {
    spy.mockRestore();
  }
}

/** Every page of an answer, followed by `next` until none is left, each checked to say the same total. */
async function everyPage(query: string): Promise<{ ids: number[]; total: number; pages: number; first: { sports: { sport: string; count: number }[]; areas: { area: string; count: number }[] } }> {
  const first = await ask(query);
  const ids: number[] = first.coaches.map((c: PublicCoach) => c.id);
  let pages = 1;
  for (let next = first.next; next !== null; pages++) {
    const page = await ask(`${query}${query ? "&" : "?"}from=${next}`);
    expect(page.total).toBe(first.total);
    expect(page.coaches.length).toBeLessThanOrEqual(MOST_COACHES);
    ids.push(...page.coaches.map((c: PublicCoach) => c.id));
    next = page.next;
  }
  return { ids, total: first.total, pages, first };
}

describe("more coaches than were once read (B147)", () => {
  // 1,200 coaches of volleyball at three venues, 400 each, named in order, so venue then name is the order they were
  // made in. Every tenth is retired (the 5th, the 15th…); the odd ones take lessons on `weekday`, the even ones on `otherDay`; the 1,100th
  // alone also coaches table tennis. A private venue's 100 volleyball coaches are never listed nor counted.
  const BULK = 1200;
  let made: { id: number; i: number; venue: number }[] = [];
  let farside: number;
  beforeAll(async () => {
    const venues = [await venue("Zulu Arena A", "Bulkton", 2.95, 101.5), await venue("Zulu Arena B", "Bulkton", 2.96, 101.5)];
    farside = await venue("Zulu Arena C", "Farside", 3.3, 101.9);
    venues.push(farside);
    const condo = await venue("Zulu Condo", "Bulkton", 2.95, 101.51);
    await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(condo);
    made = (await getDb()
      .prepare(
        `INSERT INTO coaches (venue_id, name, sports, rate, active)
         SELECT (?::int[])[((i - 1) / 400) + 1], 'Bulk ' || lpad(i::text, 4, '0'),
                CASE WHEN i = 1100 THEN 'volleyball,table_tennis' ELSE 'volleyball' END, 50, CASE WHEN i % 10 = 5 THEN 0 ELSE 1 END
           FROM generate_series(1, ?::int) AS i
         RETURNING id, venue_id AS venue, substr(name, 6)::int AS i`
      )
      .all(venues, BULK)) as { id: number; i: number; venue: number }[];
    made.sort((a, b) => a.i - b.i);
    await getDb()
      .prepare("INSERT INTO coach_hours (coach_id, weekday, from_min, until_min) SELECT id, CASE WHEN substr(name, 6)::int % 2 = 1 THEN ?::int ELSE ?::int END, 540, 1080 FROM coaches WHERE name LIKE 'Bulk %'")
      .run(weekday, otherDay);
    await getDb()
      .prepare("INSERT INTO coaches (venue_id, name, sports, rate) SELECT ?, 'Hidden ' || i, 'volleyball', 50 FROM generate_series(1, 100) AS i")
      .run(condo);
  });

  const active = () => made.filter((c) => c.i % 10 !== 5);

  it("reaches every matching coach once, past the 500th and the 1,000th, in a fixed order, counting each exactly", async () => {
    const all = await everyPage("?sport=volleyball");
    const expected = active().map((c) => c.id);
    expect(expected).toHaveLength(1080);
    expect(all.total).toBe(1080);
    expect(all.ids).toHaveLength(1080);
    expect(new Set(all.ids).size).toBe(1080);
    // No gap, no repeat, by venue then name: the order they were made in.
    expect(all.ids).toEqual(expected);
    expect(all.pages).toBe(Math.ceil(1080 / MOST_COACHES));
    // The chips: every volleyball coach in reach, table tennis's one, each area's own.
    expect(all.first.sports).toContainEqual({ sport: "volleyball", count: 1080 });
    expect(all.first.sports).toContainEqual({ sport: "table_tennis", count: 1 });
    expect(all.first.areas).toEqual([
      { area: "Bulkton", count: 720 },
      { area: "Farside", count: 360 },
    ]);
  });

  it("finds the 1,100th coach by its activity, alone, on the first page", async () => {
    const tt = await ask("?sport=table_tennis");
    const target = made.find((c) => c.i === 1100)!;
    expect(tt.coaches.map((c: PublicCoach) => c.id)).toEqual([target.id]);
    expect(tt.total).toBe(1);
    expect(tt.next).toBeNull();
    expect(tt.coaches[0]).toMatchObject({ name: "Bulk 1100", venueId: farside, sports: ["volleyball", "table_tennis"] });
    expect(tt.areas).toEqual([{ area: "Farside", count: 1 }]);
  });

  it("applies the area and the day before the page, and counts with them", async () => {
    const date = await everyPage(`?sport=volleyball&area=Farside&date=${day}`);
    const expected = active().filter((c) => c.venue === farside && c.i % 2 === 1).map((c) => c.id);
    expect(expected).toHaveLength(160);
    expect(date.total).toBe(160);
    expect(date.ids).toEqual(expected);
    // Table tennis's one takes lessons on the other day: not counted on this one.
    expect(date.first.sports).toEqual([{ sport: "volleyball", count: 160 }]);
    expect(date.first.areas).toContainEqual({ area: "Farside", count: 160 });
  });

  it("near a place, only those within the distance, nearest first, every page in the same order", async () => {
    // Arenas A and B are 1.1 km apart; C is far away.
    const near = await everyPage("?sport=volleyball&near=2.95,101.5&km=5");
    const expected = [...active().filter((c) => c.i <= 400), ...active().filter((c) => c.i > 400 && c.i <= 800)].map((c) => c.id);
    expect(near.total).toBe(720);
    expect(near.ids).toEqual(expected);
    expect(near.first.areas).toEqual([]);
    const page = await findCoaches({ sport: "volleyball", near: { lat: 2.95, lng: 101.5, km: 5 } }, 400, MOST_COACHES);
    expect(page.coaches[0]).toMatchObject({ venueName: "Zulu Arena B", distanceKm: 1.1 });
  });

  it("asks the database the same few times for 1,200 coaches as for three", async () => {
    const few = await queries(() => findCoaches({ venueIds: [cheras] }));
    const many = await queries(() => findCoaches({ sport: "volleyball" }, 600));
    expect(many.value.coaches).toHaveLength(MOST_COACHES);
    expect(many.queries).toBe(few.queries);
    expect(many.queries).toBeLessThanOrEqual(5);
  });

  it("past the last page, nothing, still saying how many match", async () => {
    const past = await ask("?sport=volleyball&from=5000");
    expect(past).toMatchObject({ coaches: [], total: 1080, next: null });
  });
});

describe("the court's price beside the coach's fee (B148)", () => {
  it("says the venue's lowest configured rate for the activity, as a starting price, read with the page", async () => {
    const kepong = await venue("Kepong Courts", "Kepong", 3.21, 101.63);
    for (const [name, off, peak] of [["K1", 15, 25], ["K2", 18, 18]] as const)
      expect((await createCourt({ venueId: kepong, name, sport: "pickleball", offPeakRate: off, peakRate: peak })).ok).toBe(true);
    expect((await createCourt({ venueId: kepong, name: "T1", sport: "tennis", offPeakRate: 30, peakRate: 30 })).ok).toBe(true);
    const both = await coach(kepong, "Pick Coach", ["pickleball", "tennis"], [weekday]);
    const none = await coach(kepong, "Squash Only", ["squash"], [weekday]);
    const page = await findCoaches({ venueIds: [kepong] });
    // The coach's first activity, unless one is chosen: pickleball from RM15 (some time costs more).
    expect(page.coaches.find((c) => c.id === both)!.court).toEqual({ sport: "pickleball", from: 15, varies: true, unit: "whole", noun: "court" });
    const tennis = await findCoaches({ venueIds: [kepong], sport: "tennis" });
    expect(tennis.coaches.find((c) => c.id === both)!.court).toMatchObject({ sport: "tennis", from: 30 });
    // No court the venue books for the activity: no price, never a made-up one.
    expect(page.coaches.find((c) => c.id === none)).not.toHaveProperty("court");
    // The same reads with courts as without.
    expect((await queries(() => findCoaches({ venueIds: [kepong] }))).queries).toBe((await queries(() => findCoaches({ venueIds: [cheras] }))).queries);
  });
});
