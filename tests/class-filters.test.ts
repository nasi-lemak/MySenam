import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { getDb } from "../src/lib/db";
import { createClassSessions, createCourt, createVenue, hasUpcomingClasses } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * The classes page's choices (ADR 0082): the activities, days and areas that
 * lead to a class, each with how many, counted with the other choices applied;
 * classes near a place with how far; and *Classes* in the navigation only while
 * there is one to find.
 */

const tomorrow = addDays(todayISO(), 1);
const later = addDays(todayISO(), 3);
let bangsar: number;
let ipoh: number;

async function venueWith(name: string, area: string, at: { lat: number; lng: number }, sports: string[]) {
  const v = await createVenue({ name, area, address: `1 Jalan ${area}`, phone: "0312345678", openHour: 7, closeHour: 23 });
  if (!v.ok) throw new Error(v.error);
  await getDb().prepare("UPDATE venues SET lat = ?, lng = ? WHERE id = ?").run(at.lat, at.lng, v.venue.id);
  const courts: Record<string, number> = {};
  for (const sport of sports) {
    const c = await createCourt({ venueId: v.venue.id, name: `${sport} room`, sport, offPeakRate: 10, peakRate: 10, capacity: 12 });
    if (!c.ok) throw new Error(c.error);
    courts[sport] = c.court.id;
  }
  return { id: v.venue.id, courts };
}

async function classAt(courtId: number, date: string, hour: number, name: string) {
  const made = await createClassSessions({ courtId, name, instructor: "Siti", date, startHour: hour, endHour: hour + 1, capacity: 10, price: 25 });
  if (!made.ok) throw new Error(made.error);
}

const ask = async (query = "") => {
  const { GET } = await import("../src/app/api/classes/route");
  const res = await GET(new NextRequest(`http://localhost/api/classes${query}`));
  return (await res.json()) as {
    classes: { name: string; sport: string; date: string; venueArea: string; distanceKm?: number }[];
    sports: { sport: string; count: number }[];
    areas: { area: string; count: number }[];
    days: Record<string, number>;
  };
};

beforeAll(async () => {
  // No class anywhere yet: nothing to find, so the navigation leaves Classes out.
  expect(await hasUpcomingClasses()).toBe(false);
  const b = await venueWith("Bangsar Studio", "Bangsar", { lat: 3.1302, lng: 101.6713 }, ["yoga", "badminton"]);
  const i = await venueWith("Ipoh Hall", "Ipoh", { lat: 4.5975, lng: 101.0901 }, ["yoga"]);
  bangsar = b.id;
  ipoh = i.id;
  await classAt(b.courts.yoga, tomorrow, 8, "Sunrise yoga");
  await classAt(b.courts.yoga, later, 8, "Weekend yoga");
  await classAt(b.courts.badminton, tomorrow, 18, "Badminton clinic");
  await classAt(i.courts.yoga, tomorrow, 9, "Ipoh yoga");
});

describe("the choices on the classes page", () => {
  it("offer only the activities that have classes, each with how many", async () => {
    const all = await ask();
    expect(all.classes.map((c) => c.name).sort()).toEqual(["Badminton clinic", "Ipoh yoga", "Sunrise yoga", "Weekend yoga"]);
    expect(all.sports).toEqual([
      { sport: "yoga", count: 3 },
      { sport: "badminton", count: 1 },
    ]);
    // Venues with courts but no classes (squash, futsal…) are not choices at all.
    expect(all.sports.map((s) => s.sport)).not.toContain("futsal");
  });

  it("count each choice with the others applied: the areas for the activity chosen, the activities for the area chosen", async () => {
    const badminton = await ask("?sport=badminton");
    expect(badminton.classes.map((c) => c.name)).toEqual(["Badminton clinic"]);
    expect(badminton.areas).toEqual([{ area: "Bangsar", count: 1 }]);
    // The activities still all show, so another can be chosen.
    expect(badminton.sports.map((s) => s.sport)).toEqual(["yoga", "badminton"]);

    const inIpoh = await ask("?area=Ipoh");
    expect(inIpoh.classes.map((c) => c.name)).toEqual(["Ipoh yoga"]);
    expect(inIpoh.sports).toEqual([{ sport: "yoga", count: 1 }]);
    expect(inIpoh.areas).toEqual([
      { area: "Bangsar", count: 3 },
      { area: "Ipoh", count: 1 },
    ]);
  });

  it("narrow to one day", async () => {
    const day = await ask(`?date=${later}`);
    expect(day.classes.map((c) => c.name)).toEqual(["Weekend yoga"]);
    expect(day.sports).toEqual([{ sport: "yoga", count: 1 }]);
    expect((await ask("?date=31-12-2026")).classes).toBeUndefined();
  });

  it("near a place: only those within reach, each with how far, and areas no longer asked", async () => {
    // KLCC: Bangsar is about 4 km away, Ipoh about 170.
    const near = await ask("?near=3.1579,101.7116&km=10&area=Ipoh");
    expect(near.classes.map((c) => c.name).sort()).toEqual(["Badminton clinic", "Sunrise yoga", "Weekend yoga"]);
    for (const c of near.classes) expect(c.distanceKm).toBeGreaterThan(3);
    for (const c of near.classes) expect(c.distanceKm).toBeLessThan(6);
    expect(near.areas).toEqual([]);
  });
});

describe("each day's count, for the date strip (ADR 0083)", () => {
  it("counts every day of the fortnight for the other choices, whichever day is chosen", async () => {
    expect((await ask()).days).toEqual({ [tomorrow]: 3, [later]: 1 });
    expect((await ask("?sport=badminton")).days).toEqual({ [tomorrow]: 1 });
    // A day chosen narrows the list, never the other days' counts.
    const chosen = await ask(`?date=${later}`);
    expect(chosen.classes).toHaveLength(1);
    expect(chosen.days).toEqual({ [tomorrow]: 3, [later]: 1 });
  });
});

describe("inviting whoever runs classes to list theirs (ADR 0095)", () => {
  it("is asked of the classes page on MySenam's own site, not on an install of one business", async () => {
    const was = process.env.MYSENAM_MARKETPLACE;
    try {
      process.env.MYSENAM_MARKETPLACE = "on";
      expect(((await ask()) as { listYourClasses?: boolean }).listYourClasses).toBe(true);
      process.env.MYSENAM_MARKETPLACE = "off";
      expect(((await ask()) as { listYourClasses?: boolean }).listYourClasses).toBe(false);
    } finally {
      if (was === undefined) delete process.env.MYSENAM_MARKETPLACE;
      else process.env.MYSENAM_MARKETPLACE = was;
    }
  });
});

describe("Classes in the navigation of a storefront or an install of one business", () => {
  it("is offered while a class is coming up at a venue customers may reach, and not otherwise", async () => {
    expect(await hasUpcomingClasses()).toBe(true);
    // A storefront's own venues only.
    expect(await hasUpcomingClasses([ipoh])).toBe(true);
    expect(await hasUpcomingClasses([])).toBe(false);
    // Cancelled, or only further off than two weeks: nothing to find.
    await getDb().prepare("UPDATE classes SET status = 'cancelled' WHERE court_id IN (SELECT id FROM courts WHERE venue_id = ?)").run(ipoh);
    expect(await hasUpcomingClasses([ipoh])).toBe(false);
    await getDb().prepare("UPDATE classes SET date = ? WHERE court_id IN (SELECT id FROM courts WHERE venue_id = ?)").run(addDays(todayISO(), 30), bangsar);
    expect(await hasUpcomingClasses()).toBe(false);
  });
});
