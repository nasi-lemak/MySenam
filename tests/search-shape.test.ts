import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { GET as search } from "../src/app/api/search/route";
import { updatePolicy } from "../src/lib/booking-policy";
import { createResources } from "../src/lib/resources";
import { createBooking, createVenue, type SearchResult, type WalkInResult } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Search follows how an activity is sold, never which one it is
 * (docs/features/discovery.md#walk-in-or-a-time-and-how-many):
 * where a resource lets people in with no set time, the venue is found for the
 * day alone (`walkIns`), with its hours and what a walk-in costs; where one
 * booking counts people (`counted`), `people` asks room for that many and
 * prices them together; a court held whole is found as ever.
 */

const AREA = "Shah Alam";
const tomorrow = addDays(todayISO(), 1);
let liftGym: number;
let membersFloor: number;
let bookedFloor: number;

async function venue(name: string) {
  const v = await createVenue({ name, area: AREA, address: `1 ${name}`, phone: "0355550000", openMin: 6 * 60, closeMin: 22 * 60 });
  if (!v.ok) throw new Error(v.error);
  return v.venue.id;
}

async function resource(venueId: number, sport: string, capacity: number, maxPlayers?: number) {
  const made = await createResources({ venueId, sport, count: 1, offPeakRate: 10, peakRate: 10, capacity, ...(maxPlayers ? { maxPlayers } : {}) });
  if (!made.ok) throw new Error(made.error);
  return made.courts[0].id;
}

type Answer = { results: SearchResult[]; walkIns: WalkInResult[]; counted: boolean; people: number; error?: string };
const ask = async (query: string): Promise<{ status: number; body: Answer }> => {
  const res = await search(new NextRequest(`http://localhost/api/search?area=${encodeURIComponent(AREA)}&${query}`));
  return { status: res.status, body: (await res.json()) as Answer };
};

beforeAll(async () => {
  // A gym letting people in all day at RM8 at the desk, members letting themselves in.
  liftGym = await venue("Lift Gym");
  const floor = await resource(liftGym, "gym", 10);
  expect((await updatePolicy({ court: floor }, { entryMode: true, entryPrice: 8, entrySelfCheckIn: true })).ok).toBe(true);
  await resource(liftGym, "badminton", 1);
  // A floor for members and pass holders only: entry on, no walk-in sold.
  membersFloor = await venue("Members Floor");
  const members = await resource(membersFloor, "gym", 5);
  expect((await updatePolicy({ court: members }, { entryMode: true })).ok).toBe(true);
  // A floor sold only by the hour: never a walk-in. Six to a booking, five places already taken at 10.
  bookedFloor = await venue("Booked Floor");
  const booked = await resource(bookedFloor, "gym", 10, 6);
  for (let i = 0; i < 5; i++) expect((await createBooking({ courtId: booked, date: tomorrow, hours: [10], name: `P${i}`, phone: `01230000${10 + i}` })).ok).toBe(true);
});

describe("walking in, for the day alone", () => {
  it("finds the places letting people in that day, with their hours and what a walk-in costs, and not one sold only by the hour", async () => {
    const { status, body } = await ask(`sport=gym&date=${tomorrow}`);
    expect(status).toBe(200);
    expect(body.walkIns.map((w) => w.venue.name)).toEqual(["Lift Gym", "Members Floor"]);
    const lift = body.walkIns[0];
    expect(lift).toMatchObject({ venue: { id: liftGym, area: AREA }, sport: "gym", openMin: 6 * 60, closeMin: 22 * 60, price: 8, selfCheckIn: true });
    // Not the venue's today: nobody is told how full it is now.
    expect(lift.level).toBeUndefined();
    expect(body.walkIns[1]).toMatchObject({ venue: { id: membersFloor }, price: null, selfCheckIn: false });
    // The times to book are there too: the floor sold by the hour among them.
    expect(body.results.some((r) => r.venue.id === bookedFloor)).toBe(true);
  });

  it("says how full it is now on the venue's own today, while it is open, and never who is there", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // Noon in Kuala Lumpur on the day searched.
      vi.setSystemTime(new Date(`${tomorrow}T04:00:00Z`));
      const { body } = await ask(`sport=gym&date=${tomorrow}`);
      expect(body.walkIns.map((w) => [w.venue.name, w.level])).toEqual([
        ["Lift Gym", "quiet"],
        ["Members Floor", "quiet"],
      ]);
      // Before it opens, nothing is said.
      vi.setSystemTime(new Date(`${tomorrow}T21:00:00Z`));
      const early = await ask(`sport=gym&date=${addDays(tomorrow, 1)}`);
      expect(early.body.walkIns.every((w) => w.level === undefined)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("works out no times when only walking in is asked", async () => {
    const { body } = await ask(`sport=gym&date=${tomorrow}&walkIn=1`);
    expect(body.walkIns).toHaveLength(2);
    expect(body.results).toEqual([]);
  });

  it("finds no walk-in for courts held whole, and counts nobody there", async () => {
    const { body } = await ask(`sport=badminton&date=${tomorrow}`);
    expect(body.walkIns).toEqual([]);
    expect(body.counted).toBe(false);
    expect(body.results.length).toBeGreaterThan(0);
  });
});

describe("how many people", () => {
  const at10 = (body: Answer) => body.results.find((r) => r.venue.id === bookedFloor && r.startMin === 10 * 60);

  it("says a gym floor counts people, and one person finds the hour with five places left, priced for one", async () => {
    const { body } = await ask(`sport=gym&date=${tomorrow}&from=10:00&to=10:00`);
    expect(body.counted).toBe(true);
    expect(body.people).toBe(1);
    expect(at10(body)).toMatchObject({ totalPrice: 10 });
    expect(at10(body)!.forPeople).toBeUndefined();
  });

  it("finds that hour for five, priced for the five together, and not for six", async () => {
    const five = await ask(`sport=gym&date=${tomorrow}&from=10:00&to=10:00&people=5`);
    expect(at10(five.body)).toMatchObject({ totalPrice: 50, forPeople: 5 });
    const six = await ask(`sport=gym&date=${tomorrow}&from=10:00&to=10:00&people=6`);
    expect(at10(six.body)).toBeUndefined();
    // Another hour, all ten places free, takes the six.
    const later = await ask(`sport=gym&date=${tomorrow}&from=11:00&to=11:00&people=6`);
    expect(later.body.results.find((r) => r.venue.id === bookedFloor)).toMatchObject({ totalPrice: 60, forPeople: 6 });
  });

  it("does not offer more than one booking there may take", async () => {
    const { body } = await ask(`sport=gym&date=${tomorrow}&from=11:00&to=11:00&people=7`);
    expect(body.results.find((r) => r.venue.id === bookedFloor)).toBeUndefined();
  });

  it("leaves a court held whole as it is, whoever plays", async () => {
    const one = await ask(`sport=badminton&date=${tomorrow}&from=11:00&to=11:00`);
    const four = await ask(`sport=badminton&date=${tomorrow}&from=11:00&to=11:00&people=4`);
    expect(four.body.results.map((r) => [r.venue.id, r.totalPrice, r.forPeople])).toEqual(one.body.results.map((r) => [r.venue.id, r.totalPrice, undefined]));
  });

  it("refuses a count that is not one to twelve", async () => {
    for (const bad of ["0", "13", "2.5", "lots"]) expect((await ask(`sport=gym&date=${tomorrow}&people=${bad}`)).status).toBe(400);
  });
});
