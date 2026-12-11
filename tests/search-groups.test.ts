import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { GET as quote } from "../src/app/api/quote/route";
import { activityPrices, lowestFree, slotPriceText, startingPriceText } from "../src/lib/activity-prices";
import { translator } from "../src/lib/i18n";
import { savePolicy } from "../src/lib/booking-policy";
import { headedRows } from "../src/lib/court-activities";
import { resetTransactionStats, transactionStats } from "../src/lib/db";
import { createResources, setCourtHeading } from "../src/lib/resources";
import { createBooking, createVenue, getAvailability, searchAvailability, type SearchResult } from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";

/**
 * Kinds of kit under one heading in public search: a result names the
 * heading and lists each kind as itself (its own price, places left and
 * rules), never added up, the same as the venue's grid shows them.
 */

const AREA = "Tasik Utara";
let venueId: number;
let singles: number;
let doubles: number;
let longOnes: number;
let boards: number;
let n = 0;
const phone = () => `0166100${String(++n).padStart(3, "0")}`;
const en = translator("en");

/** A weekday ahead: 9 AM off-peak. */
let date = addDays(todayISO(), 2);
while ([0, 6].includes(dayOfWeek(date))) date = addDays(date, 1);

const at9 = async (): Promise<SearchResult> => {
  const found = await searchAvailability({ sport: "kayak", date, area: AREA, fromHour: 9, toHour: 9 });
  return found.find((r) => r.venue.id === venueId)!;
};

beforeAll(async () => {
  const v = await createVenue({ name: "Tasik Kayak", area: AREA, address: "x", phone: "0388882222" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  const make = async (name: string, capacity: number, rate: number) => {
    const made = await createResources({ venueId, sport: "kayak", name, offPeakRate: rate, peakRate: rate, capacity, maxPlayers: capacity });
    if (!made.ok) throw new Error(made.error);
    return made.courts[0].id;
  };
  singles = await make("Single kayak", 6, 30);
  boards = await make("Paddleboards", 4, 20);
  doubles = await make("Double kayak", 3, 45);
  longOnes = await make("Touring kayak", 2, 60);
  for (const id of [singles, doubles, longOnes]) expect(await setCourtHeading(id, "Kayaks")).toMatchObject({ ok: true });
  // Doubles need a paddling check by staff first; touring kayaks go out for two hours at least.
  await savePolicy({ court: doubles }, { signOff: true });
  await savePolicy({ court: longOnes }, { minLength: 120, lengthStep: 60, defaultLength: 120 });
});

describe("a heading in search", () => {
  it("lists each kind under it as itself: its own price, places and rules", async () => {
    const r = await at9();
    // The venue's cheapest free resource is still the result, and the others still counted as before.
    expect(r.court.id).toBe(boards);
    expect(r.needs).toBeNull();
    expect(r.alsoFree).toBe(2);
    expect(r.groups).toEqual([
      {
        heading: "Kayaks",
        kinds: [
          { courtId: singles, name: "Single kayak", free: true, totalPrice: 30, perPlayer: false, capacity: 6, placesLeft: 6, needs: null },
          { courtId: doubles, name: "Double kayak", free: true, totalPrice: 45, perPlayer: false, capacity: 3, placesLeft: 3, needs: "signOff" },
        ],
      },
    ]);
    // Touring kayaks do not take an hour: not offered for this search.
  });

  it("counts each kind's places apart, never as one pool", async () => {
    expect(await createBooking({ courtId: singles, date, hours: [9], name: "Solo", phone: phone(), players: 4 })).toMatchObject({ ok: true });
    const kinds = (await at9()).groups[0].kinds;
    expect(kinds.map((k) => [k.name, k.placesLeft])).toEqual([
      ["Single kayak", 2],
      ["Double kayak", 3],
    ]);
    // Nothing anywhere sums them: no "5 kayaks free".
    expect(Object.keys((await at9()).groups[0])).toEqual(["heading", "kinds"]);
    // Two singles more, and the singles are full while the doubles are not.
    expect(await createBooking({ courtId: singles, date, hours: [9], name: "Pair", phone: phone(), players: 2 })).toMatchObject({ ok: true });
    const after = (await at9()).groups[0].kinds;
    expect(after.find((k) => k.courtId === singles)).toMatchObject({ free: false, placesLeft: 0 });
    expect(after.find((k) => k.courtId === doubles)).toMatchObject({ free: true, placesLeft: 3 });
  });

  it("is left out when no kind under it is free then", async () => {
    // The doubles taken at the counter, where staff answer for the sign-off.
    await savePolicy({ court: doubles }, {});
    expect(await createBooking({ courtId: doubles, date, hours: [9], name: "Group", phone: phone(), players: 3 })).toMatchObject({ ok: true });
    await savePolicy({ court: doubles }, { signOff: true });
    const r = await at9();
    expect(r.court.name).toBe("Paddleboards");
    expect(r.groups).toEqual([]);
  });

  it("lists a kind that takes the length asked for, at its own price for it", async () => {
    const found = await searchAvailability({ sport: "kayak", date, area: AREA, fromHour: 10, toHour: 10, minutes: 120 });
    const r = found.find((x) => x.venue.id === venueId)!;
    expect(r.groups[0].kinds.map((k) => [k.name, k.totalPrice])).toEqual([
      ["Single kayak", 60],
      ["Double kayak", 90],
      ["Touring kayak", 120],
    ]);
  });

  it("agrees with the venue's grid: the same kinds under the same heading, with the same places and rules", async () => {
    const r = await at9();
    const ten = (await searchAvailability({ sport: "kayak", date, area: AREA, fromHour: 10, toHour: 10 })).find((x) => x.venue.id === venueId)!;
    const day = await getAvailability(venueId, date, "kayak");
    const rows = headedRows(day);
    const under = rows.filter((x) => x.under).map((x) => x.court.name);
    // The grid shows every kind under it; search the ones that take an hour.
    expect(under).toEqual(["Single kayak", "Double kayak", "Touring kayak"]);
    expect(ten.groups[0].kinds.map((k) => k.name)).toEqual(under.filter((name) => name !== "Touring kayak"));
    for (const k of ten.groups[0].kinds) {
      const row = day.find((d) => d.court.id === k.courtId)!;
      const slot = row.slots.find((s) => s.minute === 10 * 60)!;
      expect(k.free).toBe(slot.available);
      expect(k.placesLeft).toBe(slot.capacity - slot.booked);
      expect(k.totalPrice).toBe(slot.rate);
      expect(k.needs).toBe(row.policy.needs);
    }
    expect(day.find((d) => d.court.id === doubles)!.policy.needs).toBe("signOff");
    expect(day.find((d) => d.court.id === singles)!.policy.needs).toBeNull();
    expect(r).toBeTruthy();
  });

  it("costs no more queries than a search without headings", async () => {
    resetTransactionStats();
    await at9();
    const headed = transactionStats().queries;
    for (const id of [singles, doubles, longOnes]) await setCourtHeading(id, null);
    try {
      resetTransactionStats();
      const plain = await at9();
      expect(plain.groups).toEqual([]);
      expect(transactionStats().queries).toBe(headed);
    } finally {
      for (const id of [singles, doubles, longOnes]) await setCourtHeading(id, "Kayaks");
    }
  });
});

/**
 * Prices by what was asked (B141; docs/features/discovery.md#prices-on-a-card). With no date or time, a venue's card
 * says the lowest configured rate as a starting price. For a date and a time, a search card says the lowest price among
 * the resources actually free then, each priced for that slot as the quote prices it: a taken resource's price, however
 * low, is never said, and the price is the one checkout is then quoted.
 */
describe("a card's price for the activity, by what was asked (B141)", () => {
  const AREA2 = "Taman Harga";
  let venue2: number;
  // Off peak / peak: the cheapest off peak is the dearest at peak.
  let courtA: number; // 10 / 30
  let courtB: number; // 20 / 25
  let courtC: number; // 15 / 40
  let ip = 0;
  const ask = async (query: string) => {
    const res = await quote(new NextRequest(`http://localhost/api/quote?${query}`, { headers: { "x-forwarded-for": `198.51.100.${++ip}` } }));
    return { status: res.status, body: await res.json() };
  };
  const search = async (hour: number) => searchAvailability({ sport: "badminton", date, area: AREA2, fromHour: hour, toHour: hour });

  beforeAll(async () => {
    const v = await createVenue({ name: "Dewan Harga", area: AREA2, address: "x", phone: "0388883333" });
    if (!v.ok) throw new Error("venue");
    venue2 = v.venue.id;
    const make = async (name: string, offPeakRate: number, peakRate: number) => {
      const made = await createResources({ venueId: venue2, sport: "badminton", name, offPeakRate, peakRate });
      if (!made.ok) throw new Error(made.error);
      return made.courts[0].id;
    };
    courtA = await make("Court A", 10, 30);
    courtB = await make("Court B", 20, 25);
    courtC = await make("Court C", 15, 40);
    // The cheapest court is taken at 9.
    expect(await createBooking({ courtId: courtA, date, hours: [9], name: "Taken", phone: phone() })).toMatchObject({ ok: true });
  });

  it("with no date or time, is the lowest configured rate, said as a starting price", async () => {
    const courts = (await getAvailability(venue2, date, "badminton")).map((d) => d.court);
    const price = activityPrices(courts).find((p) => p.sport === "badminton")!;
    expect(price).toMatchObject({ from: 10, unit: "whole", noun: "court", count: 3 });
    expect(startingPriceText(en, price)).toBe("from RM10 a court-hour");
  });

  it("with a date and time, is the lowest among the resources free then: the cheapest is taken, so the next one's", async () => {
    const found = await search(9);
    expect(found).toHaveLength(1);
    expect(found[0].court.id).toBe(courtC);
    const lowest = lowestFree(found)!;
    expect(lowest.slot.totalPrice).toBe(15);
    // Court B is free too, at RM20: so "from".
    expect(lowest.varies).toBe(true);
    expect(slotPriceText(en, lowest.slot, lowest.varies)).toBe("from RM15 a court for 1 h");
    // The taken court's RM10 is never said, nor sent.
    expect(JSON.stringify(found)).not.toMatch(/"activityPrice"/);
    expect(found.every((r) => r.court.id !== courtA)).toBe(true);
  });

  it("is priced for the slot asked: at peak, the cheapest free resource is another", async () => {
    const found = await search(19);
    expect(found[0].court.id).toBe(courtB);
    expect(lowestFree(found)!.slot.totalPrice).toBe(25);
    // Two hours at peak: the slot's own price, for its length.
    const two = await searchAvailability({ sport: "badminton", date, area: AREA2, fromHour: 19, toHour: 19, minutes: 120 });
    const lowest = lowestFree(two)!;
    expect(lowest.slot.totalPrice).toBe(50);
    expect(slotPriceText(en, lowest.slot, lowest.varies)).toBe("from RM50 a court for 2 h");
  });

  it("is the quote for that slot, which checkout is charged by", async () => {
    for (const [hour, price] of [
      [9, 15],
      [19, 25],
    ] as const) {
      const found = await search(hour);
      const card = lowestFree(found)!.slot;
      expect(card.totalPrice).toBe(price);
      // The court the card's price is for, and "any court" as the booking sheet asks it.
      const named = await ask(`courtId=${card.court.id}&date=${date}&start=${card.startMin}&minutes=60`);
      const any = await ask(`venueId=${venue2}&sport=badminton&date=${date}&start=${card.startMin}&minutes=60`);
      expect(named.status).toBe(200);
      expect(any.status).toBe(200);
      expect(named.body.total).toBe(card.totalPrice);
      expect(any.body.total).toBe(card.totalPrice);
    }
  });

  it("is said as the price, not from, where only one resource is free then", async () => {
    expect(await createBooking({ courtId: courtB, date, hours: [9], name: "Also taken", phone: phone() })).toMatchObject({ ok: true });
    const lowest = lowestFree(await search(9))!;
    expect(lowest).toMatchObject({ varies: false, slot: { totalPrice: 15 } });
    expect(slotPriceText(en, lowest.slot, lowest.varies)).toBe("RM15 a court for 1 h");
  });
});
