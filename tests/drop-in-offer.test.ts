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

  it("with an activity chosen, shows up to four of that activity's own places, not those of the top four for all (B128)", async () => {
    // Five places letting people in for both: the offer for all activities takes each place once, for the first.
    const both: number[] = [];
    for (const name of ["Dual One", "Dual Two", "Dual Three", "Dual Four", "Dual Five"]) {
      const id = await venue(name);
      for (const sport of ["bouldering", "gym"]) {
        const r = await resource(id, sport, 8);
        expect((await updatePolicy({ court: r }, { entryMode: true, entryPrice: 12 })).ok).toBe(true);
      }
      both.push(id);
    }
    forgetDropInOffer();
    const ids = { venueIds: both };
    const all = await dropInOffer(ids);
    expect(all.sports.sort()).toEqual(["bouldering", "gym"]);
    const second = all.sports.find((s) => !all.places.some((p) => p.sport === s))!;
    // What the page used to show for it: the top four for all, filtered to it, which is none.
    expect(all.places.filter((p) => p.sport === second)).toEqual([]);
    const scoped = await dropInOffer({ ...ids, sport: second });
    expect(scoped.places).toHaveLength(4);
    expect(scoped.places.every((p) => p.sport === second && both.includes(p.venue.id))).toBe(true);
    // The ways in are the same, whichever activity is chosen; one nobody lets people in for has no places.
    expect(scoped.sports.sort()).toEqual(all.sports.sort());
    expect((await dropInOffer({ ...ids, sport: "badminton" })).places).toEqual([]);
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

describe("a day pass beside walking in, in search (item 38)", () => {
  it("lists matching online day passes cheapest first, including the homepage offer, but excludes offline products", async () => {
    const { savePaymentSettings } = await import("../src/lib/payments");
    const { createPassProduct } = await import("../src/lib/pass-products");
    const { getDb } = await import("../src/lib/db");
    const sells = await venue("Day Pass Gym");
    const floor = await resource(sells, "climbing", 12);
    expect((await updatePolicy({ court: floor }, { entryMode: true, entryPrice: 15 })).ok).toBe(true);
    const saved = await savePaymentSettings(sells, { provider: "billplz", apiKey: "api-key-day", collectionId: "colday", xSignatureKey: "sig-day-pass-key", sandbox: true, enabled: true });
    if (!saved.ok) throw new Error(saved.error);
    const product = async (name: string, price: number, over: Record<string, unknown> = {}) => {
      const made = await createPassProduct(sells, { name, kind: "session", entries: 1, price, validDays: 30, scope: "participant", dayPass: true, soldOnline: true, ...over }, null);
      if (!made.ok) throw new Error(made.error);
      return made.product.id;
    };
    await product("Counter day pass", 10, { soldOnline: false });
    await product("Swim day pass", 12, { sport: "swimming" });
    const cheapest = await product("Climb day", 25);
    const second = await product("Weekend day", 30);
    await product("Ten climbs", 120, { dayPass: false, entries: 10 });
    const retired = await product("Old day", 20);
    await getDb().prepare("UPDATE pass_products SET retired_at = now() WHERE id = ?").run(retired);
    // Another venue letting people in, with day passes but no way to pay online: nothing to buy there.
    const offline = await venue("Offline Wall");
    const wall = await resource(offline, "climbing", 12);
    expect((await updatePolicy({ court: wall }, { entryMode: true, entryPrice: 15 })).ok).toBe(true);
    await getDb()
      .prepare("INSERT INTO pass_products (venue_id, name, kind, entries, scope, price, valid_days, sold_online, day_pass) VALUES (?, 'Offline day', 'session', 1, 'participant', 9, 1, TRUE, TRUE)")
      .run(offline);

    const { walkIns } = await searchShape({ sport: "climbing", date: todayISO(), venueIds: [sells, offline] });
    expect(walkIns.find((w) => w.venue.id === sells)?.dayPass).toEqual({ productId: cheapest, name: "Climb day", price: 25, validDays: 30 });
    expect(walkIns.find((w) => w.venue.id === sells)?.dayPasses).toEqual([
      { productId: cheapest, name: "Climb day", price: 25, validDays: 30 },
      { productId: second, name: "Weekend day", price: 30, validDays: 30 },
    ]);
    const home = await dropInOffer({ venueIds: [sells, offline], sport: "climbing" });
    expect(home.places.find((w) => w.venue.id === sells)?.dayPass?.productId).toBe(cheapest);
    expect(home.places.find((w) => w.venue.id === offline)?.dayPasses).toBeUndefined();
    expect(walkIns.find((w) => w.venue.id === sells)?.price).toBe(15);
    expect(walkIns.find((w) => w.venue.id === offline)).toBeDefined();
    expect(walkIns.find((w) => w.venue.id === offline)?.dayPass).toBeUndefined();
  });
});
