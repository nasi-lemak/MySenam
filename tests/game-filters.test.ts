import { beforeAll, describe, expect, it, vi } from "vitest";
import { joinReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { findGames, gameVenues, openGame, openGameCounts, type OpenGame } from "../src/lib/games";
import { saveProfile } from "../src/lib/player-profiles";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { gameFiltersSearch, moreFiltersOn, NO_FILTERS, readGameFilters, readNarrowing } from "../src/components/games/game-filters";
import { GET as listGames } from "../src/app/api/games/route";

/**
 * Finding open games by price, places free and venue (docs/features/matchmaking.md#finding-open-games; the owner's brief
 * of 12 December 2026, item 17): in the address and the API query, and applied in the one query that finds the games,
 * before any limit. The price is what joining costs each player (its share, or nothing where the court is paid in full
 * and takes no shares); places free are those nobody has or holds, not requests, places held or anybody waiting.
 */

let n = 0;
let slot = 0;
let venueA: { id: number; court: number };
let venueB: { id: number; court: number };
const ids = (games: OpenGame[]) => games.map((g) => g.id);

async function person(): Promise<User> {
  n++;
  const made = await registerUser({ name: `Filter${n} Player`, email: `filter-${n}@players.my`, phone: `01390${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

/** A game opened at `venue`, `day` days ahead, with its share and settings. */
async function hosted(venue: { court: number }, over: Partial<Parameters<typeof openGame>[1]> = {}, day = 3, hour?: number) {
  const host = await person();
  slot++;
  const made = await createBooking({ courtId: venue.court, date: addDays(todayISO(), day), hours: [hour ?? 9 + (slot % 12)], name: host.name, phone: host.phone, userId: host.id });
  if (!made.ok) throw new Error(made.error);
  const opened = await openGame(host.id, { bookingCode: made.booking.code, spots: 3, level: null, share: 0, autoAccept: true, ...over });
  if (!opened.ok) throw new Error(opened.error);
  return opened.game;
}

beforeAll(async () => {
  const withCourts = (await listVenues()).filter((v) => v.courts.length > 0);
  // Two venues whose first courts take the same sport, so the sport is never what tells them apart.
  venueA = { id: withCourts[0].id, court: withCourts[0].courts[0].id };
  venueB = { id: withCourts[1].id, court: withCourts[1].courts[0].id };
});

describe("the choices in the address", () => {
  it("reads and writes the venue, the price and the places free, leaving out what is not understood", () => {
    const q = new URLSearchParams("sport=badminton&venue=4&price=12.5&places=2&game=9");
    const f = readGameFilters(q, 15);
    expect(f).toMatchObject({ sport: "badminton", venue: 4, price: 12.5, places: 2 });
    expect(gameFiltersSearch(f, q)).toBe("?game=9&sport=badminton&venue=4&price=12.5&places=2");
    expect(moreFiltersOn(f)).toBe(3);
    expect(readGameFilters(new URLSearchParams("venue=x&price=-1&places=0"), 15)).toMatchObject({ venue: null, price: null, places: null });
    expect(readNarrowing(new URLSearchParams("price=free")).bad).toBe("price");
    expect(readNarrowing(new URLSearchParams("price=0")).price).toBe(0);
    expect(gameFiltersSearch({ ...NO_FILTERS, price: 0 }, new URLSearchParams())).toBe("?price=0");
  });
});

describe("finding games by what joining costs", () => {
  it("finds free games and those whose court is paid in full as free, and those within the most asked; never the dearer", async () => {
    const free = await hosted(venueA, { share: 0 }, 4);
    const cheap = await hosted(venueA, { share: 4 }, 4);
    const dear = await hosted(venueA, { share: 9 }, 4);
    const courtPaid = await hosted(venueA, { share: 12 }, 4);
    // The host paid the whole court after the game opened: shares are closed, so joining costs nothing (B113).
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(courtPaid.bookingId);
    const date = addDays(todayISO(), 4);
    const found = async (maxPrice: number) => ids(await findGames({ date, maxPrice, limit: 200 }));
    expect(await found(0)).toEqual(expect.arrayContaining([free.id, courtPaid.id]));
    expect(await found(0)).not.toContain(cheap.id);
    expect(await found(5)).toEqual(expect.arrayContaining([free.id, cheap.id, courtPaid.id]));
    expect(await found(5)).not.toContain(dear.id);
    // The court paid one says so on its card: no share is asked of anybody.
    expect((await findGames({ date, maxPrice: 0, limit: 200 })).find((g) => g.id === courtPaid.id)).toMatchObject({ share: 12, courtPaid: true });
  });

  it("filters before any limit, so a match after many others is found", async () => {
    // Six dearer games earlier the same day, and the one free game last.
    const day = 11;
    for (let hour = 9; hour < 15; hour++) await hosted(venueA, { share: 10 }, day, hour);
    const late = await hosted(venueA, { share: 0 }, day, 18);
    const date = addDays(todayISO(), day);
    expect(ids(await findGames({ date, limit: 1 }))).not.toContain(late.id);
    expect(ids(await findGames({ date, maxPrice: 0, limit: 1 }))).toEqual([late.id]);
  });
});

describe("finding games by places free", () => {
  it("counts only places nobody has or holds: not requests, places held or anybody waiting", async () => {
    const date = addDays(todayISO(), 5);
    // Three places: one taken, one held for the next in line: one free.
    const held = await hosted(venueB, { spots: 3, waitlist: true }, 5);
    await joinReviewed(await person(), held.id);
    const offered = await person();
    await getDb()
      .prepare("INSERT INTO open_game_players (game_id, user_id, status, expires_at) VALUES (?, ?, 'offered', datetime('now', '+1 hour'))")
      .run(held.id, offered.id);
    // Three places, two asking where the host decides: a request holds no place, so three are free.
    const asked = await hosted(venueB, { spots: 3, autoAccept: false }, 5);
    await joinReviewed(await person(), asked.id);
    await joinReviewed(await person(), asked.id);
    // Full, with somebody waiting: listed for its waiting list, with no place free.
    const full = await hosted(venueB, { spots: 1, waitlist: true }, 5);
    await joinReviewed(await person(), full.id);
    await joinReviewed(await person(), full.id);
    const found = async (minPlaces?: number) => ids(await findGames({ date, minPlaces, venueIds: [venueB.id], limit: 200 }));
    expect(await found()).toEqual(expect.arrayContaining([held.id, asked.id, full.id]));
    expect(await found(1)).toEqual(expect.arrayContaining([held.id, asked.id]));
    expect(await found(1)).not.toContain(full.id);
    expect(await found(2)).toContain(asked.id);
    expect(await found(2)).not.toContain(held.id);
  });
});

describe("finding games at one venue", () => {
  it("finds only that venue's games, and offers the venues with games for the other choices", async () => {
    const date = addDays(todayISO(), 6);
    const atA = await hosted(venueA, {}, 6);
    const atB = await hosted(venueB, {}, 6);
    expect(ids(await findGames({ date, venueId: venueA.id, limit: 200 }))).toContain(atA.id);
    expect(ids(await findGames({ date, venueId: venueA.id, limit: 200 }))).not.toContain(atB.id);
    const venues = await gameVenues({ date });
    expect(venues.map((v) => v.id)).toEqual(expect.arrayContaining([venueA.id, venueB.id]));
    // The counts for the date strip honour the venue chosen.
    const counts = await openGameCounts({ venueId: venueB.id });
    expect(counts.venues.map((v) => v.id)).toEqual([venueB.id]);
  });

  it("is carried by the API query, which refuses a choice it does not understand", async () => {
    const date = addDays(todayISO(), 7);
    const atA = await hosted(venueA, { share: 0 }, 7);
    const atB = await hosted(venueB, { share: 0 }, 7);
    const get = (q: string) => listGames(new NextRequest(`http://localhost/api/games?${q}`));
    const res = await get(`date=${date}&venue=${venueB.id}&price=0&places=1`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { games: OpenGame[]; venues: { id: number }[] };
    expect(ids(body.games)).toContain(atB.id);
    expect(ids(body.games)).not.toContain(atA.id);
    // The venues offered are those for the other choices, the venue chosen apart.
    expect(body.venues.map((v) => v.id)).toEqual(expect.arrayContaining([venueA.id, venueB.id]));
    for (const bad of ["venue=abc", "price=free", "places=0"]) expect((await get(bad)).status).toBe(400);
  });
});
