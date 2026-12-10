import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { GET as search } from "../src/app/api/search/route";
import { createResources } from "../src/lib/resources";
import { createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Why a court search found nothing, where it is not the time (docs/features/discovery.md#search-defaults-and-empty-results):
 * nobody in the area offers the activity at all, or no booking of it here takes that many people, with the most one
 * does. Otherwise nothing is claimed, and the page says to try another time.
 */

const AREA = "Kampar";
const tomorrow = addDays(todayISO(), 1);

type Answer = { results: unknown[]; walkIns: unknown[]; why: string | null; most?: number };
const ask = async (query: string): Promise<Answer> => {
  const res = await search(new NextRequest(`http://localhost/api/search?area=${encodeURIComponent(AREA)}&date=${tomorrow}&${query}`));
  expect(res.status).toBe(200);
  return (await res.json()) as Answer;
};

beforeAll(async () => {
  const v = await createVenue({ name: "Kampar Pool", area: AREA, address: "1 Jalan Kolam", phone: "0355550001", openMin: 6 * 60, closeMin: 22 * 60 });
  if (!v.ok) throw new Error(v.error);
  // Lanes taking four people in one booking.
  const made = await createResources({ venueId: v.venue.id, sport: "swimming", count: 2, offPeakRate: 4, peakRate: 4, capacity: 4, maxPlayers: 4 });
  if (!made.ok) throw new Error(made.error);
  // A squash court, held whole, at the same venue.
  const court = await createResources({ venueId: v.venue.id, sport: "squash", count: 1, offPeakRate: 20, peakRate: 20 });
  if (!court.ok) throw new Error(court.error);
});

describe("why nothing was found", () => {
  it("says nobody in the area offers the activity at all", async () => {
    const body = await ask("sport=futsal");
    expect(body.results).toEqual([]);
    expect(body.why).toBe("noVenue");
  });

  it("claims no such thing where a must-have narrowed the search", async () => {
    expect((await ask("sport=futsal&has=parking")).why).toBeNull();
  });

  it("says no booking here takes so many people, and the most one does", async () => {
    const body = await ask("sport=swimming&people=6");
    expect(body.results).toEqual([]);
    expect(body).toMatchObject({ why: "party", most: 4 });
  });

  it("never blames the number of people where a court held whole takes any number", async () => {
    // Before the venue opens: nothing free, but not for being six.
    const body = await ask("sport=squash&people=6&from=05:00&to=05:00");
    expect(body.results).toEqual([]);
    expect(body.why).toBeNull();
  });

  it("says nothing when something was found", async () => {
    const body = await ask("sport=swimming&people=2");
    expect(body.results.length).toBeGreaterThan(0);
    expect(body.why).toBeNull();
    expect(body.most).toBeUndefined();
  });
});
