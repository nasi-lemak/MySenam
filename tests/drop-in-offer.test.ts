import { describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { updatePolicy } from "../src/lib/booking-policy";
import { createResources } from "../src/lib/resources";
import { createVenue, dropInOffer, forgetDropInOffer, searchShape } from "../src/lib/store";
import { addDays, slotStartsAt, todayISO } from "../src/lib/time";

/**
 * What the front page offers to *Drop in* for (ADR 0096, lib/store.ts `dropInOffer`): only activities some venue really
 * lets people walk in for (a resource with places and its booking rules' entry on), found as court search finds them,
 * with a few of those places; nothing when there is none, so the way in is not offered.
 */

async function venue(name: string) {
  const v = await createVenue({ name, area: "Petaling Jaya", address: `1 ${name}`, phone: "0355550000", openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  return v.venue.id;
}

async function resource(venueId: number, sport: string, capacity: number) {
  const made = await createResources({ venueId, sport, count: 1, offPeakRate: 10, peakRate: 10, capacity });
  if (!made.ok) throw new Error(made.error);
  return made.courts[0].id;
}

describe("dropping in, on the front page", () => {
  it("offers nothing while no venue lets people walk in, a court or a pool sold by the hour included", async () => {
    const hall = await venue("Court Hall");
    await resource(hall, "badminton", 1);
    await resource(hall, "swimming", 6);
    forgetDropInOffer();
    expect(await dropInOffer()).toEqual({ sports: [], places: [] });
  });

  it("offers the activities and places that let people in, with the day, hours and desk price, never how full", async () => {
    const gym = await venue("Lift Gym");
    const floor = await resource(gym, "gym", 10);
    expect((await updatePolicy({ court: floor }, { entryMode: true, entryPrice: 8 })).ok).toBe(true);
    const members = await venue("Members Floor");
    const own = await resource(members, "gym", 5);
    expect((await updatePolicy({ court: own }, { entryMode: true })).ok).toBe(true);
    forgetDropInOffer();
    const offer = await dropInOffer();
    expect(offer.sports).toEqual(["gym"]);
    expect(offer.places.map((p) => p.venue.name).sort()).toEqual(["Lift Gym", "Members Floor"]);
    const lift = offer.places.find((p) => p.venue.id === gym)!;
    expect(lift).toMatchObject({ sport: "gym", date: todayISO(), price: 8 });
    expect(offer.places.find((p) => p.venue.id === members)!.price).toBeNull();
    expect(offer.places.every((p) => !("level" in p))).toBe(true);
    // A storefront's own venues only.
    expect((await dropInOffer({ venueIds: [members] })).places.map((p) => p.venue.id)).toEqual([members]);
    const hallOnly = (await dropInOffer({ venueIds: [] })).sports;
    expect(hallOnly).toEqual([]);
  });

  it("is kept ten minutes, so a venue's change shows once that has passed", async () => {
    const later = await venue("Climb Wall");
    const wall = await resource(later, "climbing", 8);
    expect((await updatePolicy({ court: wall }, { entryMode: true, entryPrice: 20 })).ok).toBe(true);
    expect((await dropInOffer()).sports).toEqual(["gym"]);
    forgetDropInOffer();
    expect((await dropInOffer()).sports.sort()).toEqual(["climbing", "gym"]);
  });

  it("leaves out a place once it has shut for the day: tomorrow is offered instead", async () => {
    const early = await createVenue({ name: "Early Pool", area: "Bangsar", address: "2 Early", phone: "0355550001", openMin: 7 * 60, closeMin: 20 * 60 });
    if (!early.ok) throw new Error(early.error);
    const lanes = await resource(early.venue.id, "swimming", 12);
    expect((await updatePolicy({ court: lanes }, { entryMode: true, entryPrice: 5 })).ok).toBe(true);
    const today = todayISO();
    vi.useFakeTimers({ toFake: ["Date"], now: slotStartsAt(today, 19) });
    try {
      expect((await searchShape({ sport: "swimming", date: today })).walkIns.map((w) => w.venue.id)).toEqual([early.venue.id]);
      vi.setSystemTime(slotStartsAt(today, 20.5));
      expect((await searchShape({ sport: "swimming", date: today })).walkIns).toEqual([]);
      forgetDropInOffer();
      const pool = (await dropInOffer({ venueIds: [early.venue.id] })).places;
      expect(pool.map((p) => [p.venue.id, p.date])).toEqual([[early.venue.id, addDays(today, 1)]]);
    } finally {
      vi.useRealTimers();
    }
  });
});
