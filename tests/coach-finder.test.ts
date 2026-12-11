import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { addTimeOff, retireCoach, saveCoach } from "../src/lib/coaching";
import { hasPublicCoaching, MOST_COACHES, publicCoaches } from "../src/lib/coach-finder";
import { setCoachChoice } from "../src/lib/lesson-coaches";
import { getDb } from "../src/lib/db";
import { createVenue } from "../src/lib/store";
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

describe("finding coaching across venues", () => {
  it("lists the active coaches at venues in public lists, by venue and name, with only what a venue's page shows", async () => {
    const all = await publicCoaches();
    expect(all.map((c) => c.name)).toEqual(["Ana Lim", "Ben Tan", "Chin Off"]);
    const first = all[0];
    // What the venue's own page shows of a coach, and the venue: no link, hours, time off or anything else of theirs.
    expect(Object.keys(first).sort()).toEqual(["bio", "id", "name", "rate", "sports", "venueArea", "venueAssigns", "venueId", "venueName"]);
    expect(first).toMatchObject({ id: ana, name: "Ana Lim", bio: "Former state player.", sports: ["tennis", "badminton"], rate: 80, venueId: bangsar, venueName: "Bangsar Racquet", venueArea: "Bangsar", venueAssigns: false });
    expect(await hasPublicCoaching()).toBe(true);
  });

  it("on a storefront, only its own venues", async () => {
    expect((await publicCoaches({ venueIds: [cheras] })).map((c) => c.id)).toEqual([ben, off]);
    expect(await publicCoaches({ venueIds: [] })).toEqual([]);
    expect(await hasPublicCoaching([hidden])).toBe(false);
  });

  it("on a day, only those taking lessons that weekday and not off that day", async () => {
    expect((await publicCoaches({ date: day })).map((c) => c.id)).toEqual([ana]);
  });

  it("near a place, within the distance, nearest first, each saying how far", async () => {
    const near = await publicCoaches({ near: { lat: 3.13, lng: 101.67, km: 5 } });
    expect(near.map((c) => c.id)).toEqual([ana]);
    expect(near[0].distanceKm).toBe(0);
    const wider = await publicCoaches({ near: { lat: 3.13, lng: 101.67, km: 25 } });
    expect(wider.map((c) => c.id)).toEqual([ana, ben, off]);
  });

  it("says where the venue assigns the coach, so a lesson is booked for the activity", async () => {
    expect((await setCoachChoice(cheras, "venue")).ok).toBe(true);
    try {
      expect((await publicCoaches({ venueIds: [cheras] })).every((c) => c.venueAssigns)).toBe(true);
    } finally {
      await setCoachChoice(cheras, "customer");
    }
  });

  it("answers by activity and area, counting each choice with the others applied", async () => {
    const tennis = await ask("?sport=tennis");
    expect(tennis.coaches.map((c: { id: number }) => c.id)).toEqual([ana]);
    // Every activity coached, counted in the area chosen (none here); every area, for the activity chosen.
    expect(tennis.sports).toEqual([
      { sport: "badminton", count: 3 },
      { sport: "tennis", count: 1 },
    ]);
    expect(tennis.areas).toEqual([{ area: "Bangsar", count: 1 }]);
    const cherasOnly = await ask("?area=Cheras");
    expect(cherasOnly.coaches.map((c: { id: number }) => c.id)).toEqual([ben, off]);
    expect(cherasOnly.sports).toEqual([{ sport: "badminton", count: 2 }]);
    expect((await ask(`?date=${day}&sport=badminton`)).coaches.map((c: { id: number }) => c.id)).toEqual([ana]);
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
    expect(second.coaches.map((c: { id: number }) => c.id)).toEqual([ids.at(-1)]);
    expect(second.total).toBe(MOST_COACHES + 1);
    expect(second.next).toBeNull();
    // Every one reached once, by venue then name.
    expect([...first.coaches, ...second.coaches].map((c: { id: number }) => c.id)).toEqual(ids);
  });
});
