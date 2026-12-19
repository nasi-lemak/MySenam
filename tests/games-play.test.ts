import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { joinReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

// Each game email's link, noted as it is queued (lib/outbox.ts emailPlayer).
const links: { userId: number; link: string }[] = [];
vi.mock("../src/lib/outbox", async (original) => {
  const real = await original<typeof import("../src/lib/outbox")>();
  return {
    ...real,
    emailPlayer: async (input: Parameters<typeof real.emailPlayer>[0]) => {
      links.push({ userId: input.userId, link: input.link ?? "" });
      await real.emailPlayer(input);
    },
  };
});

import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { decide, findGames, hostableBookings, myGames, notHostable, openGame } from "../src/lib/games";
import { savePaymentSettings } from "../src/lib/payments";
import { splitBooking } from "../src/lib/splits";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Open games as hosts and players meet them (docs/features/matchmaking.md): a booking is used one way at a time (B112),
 * the bookings a game can be opened on, a player's own games read in a fixed number of queries, and emails that lead to
 * the game they are about.
 */

let n = 0;
let courtId: number;
let venueId: number;
let slot = 0;

async function player(name = "Player"): Promise<User> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `gp${n}@play.my`, phone: `01240${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

async function booking(host: User) {
  slot++;
  const made = await createBooking({
    courtId,
    date: addDays(todayISO(), 2 + (slot % 10)),
    hours: [8 + Math.floor(slot / 10)],
    name: host.name,
    phone: host.phone,
    userId: host.id,
  });
  if (!made.ok) throw new Error(`booking: ${JSON.stringify(made)}`);
  return made.booking;
}

const open = (host: User, code: string) => openGame(host.id, { bookingCode: code, spots: 2, level: null, share: 5, autoAccept: false });

beforeAll(async () => {
  const venue = (await listVenues())[0];
  venueId = venue.id;
  courtId = venue.courts[0].id;
  // Splitting needs a venue that takes payment online (lib/splits.ts splitBar).
  await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
});

afterEach(() => vi.restoreAllMocks());

describe("a booking used one way at a time (B112)", () => {
  it("refuses a game on a booking split with friends, as a split is refused on a booking with a game", async () => {
    const host = await player("Host");
    const split = await booking(host);
    expect(await splitBooking(split.code, split.phone, 3)).toMatchObject({ ok: true });
    expect(await open(host, split.code)).toMatchObject({
      ok: false,
      status: 409,
      code: "GAME_BOOKING_SPLIT",
      error: "That booking is split with friends already, so it cannot also be an open game.",
    });
    expect(await getDb().prepare("SELECT 1 FROM open_games WHERE booking_id = ?").get(split.id)).toBeUndefined();

    // The other way round, as before: a booking with a game is not split.
    const hosted = await booking(host);
    expect(await open(host, hosted.code)).toMatchObject({ ok: true });
    expect(await splitBooking(hosted.code, hosted.phone, 3)).toMatchObject({ ok: false, bar: "game", status: 409 });
  });
});

describe("the bookings a game can be opened on", () => {
  it("are the host's own still to come, not split, not already a game, by the same rules as opening one", async () => {
    const host = await player("Host");
    const other = await player();
    const free = await booking(host);
    const split = await booking(host);
    const hosted = await booking(host);
    const theirs = await booking(other);
    await splitBooking(split.code, split.phone, 2);
    await open(host, hosted.code);
    const codes = await hostableBookings(host.id);
    expect(codes).toContain(free.code);
    expect(codes).not.toContain(split.code);
    expect(codes).not.toContain(hosted.code);
    expect(codes).not.toContain(theirs.code);
    // Each one offered is accepted.
    expect(await open(host, free.code)).toMatchObject({ ok: true });
    expect(await hostableBookings(host.id)).not.toContain(free.code);
    // The others are said with why, in the words opening one would refuse them with; nobody else's is listed.
    const refused = await notHostable(host.id);
    expect(refused.map((r) => r.code).sort()).toEqual([split.code, hosted.code, free.code].sort());
    expect(refused.find((r) => r.code === split.code)).toMatchObject({ errorCode: "GAME_BOOKING_SPLIT" });
    expect(await open(host, split.code)).toMatchObject({ ok: false, error: refused.find((r) => r.code === split.code)!.error });
  });
});

describe("a player's own games, read in a fixed number of queries", () => {
  it("costs the same queries for one game hosted and played as for four", async () => {
    const host = await player("Host");
    const guest = await player("Guest");
    const someone = await player("Other");
    const opened: number[] = [];
    const more = async (count: number) => {
      for (let i = 0; i < count; i++) {
        const made = await open(host, (await booking(host)).code);
        if (!made.ok) throw new Error(made.error);
        opened.push(made.game.id);
        await joinReviewed(guest, made.game.id);
        // Somebody else's game the guest is in too.
        const theirs = await open(someone, (await booking(someone)).code);
        if (!theirs.ok) throw new Error(theirs.error);
        await joinReviewed(guest, theirs.game.id);
      }
    };
    const db = getDb();
    const count = async (read: () => Promise<unknown>) => {
      const spy = vi.spyOn(db, "prepare");
      await read();
      const queries = spy.mock.calls.length;
      spy.mockRestore();
      return queries;
    };

    await more(1);
    const hostOne = await count(() => myGames(host.id));
    const guestOne = await count(() => myGames(guest.id));
    const listOne = await count(() => findGames({ forUser: guest.id }));
    await more(3);
    expect(await count(() => myGames(host.id))).toBe(hostOne);
    expect(await count(() => myGames(guest.id))).toBe(guestOne);
    expect(await count(() => findGames({ forUser: guest.id }))).toBe(listOne);
    // Two games' lists, then one batched read each: players, invites, moves, roll calls, over-cap, and the host's
    // financial summary and recruitment targets (one query each, whatever the number of games).
    expect(hostOne).toBeLessThanOrEqual(9);

    // And says the same as before: who asked, for the host; where they stand, for the player and in the list.
    const { hosting } = await myGames(host.id);
    for (const id of opened) expect(hosting.find((g) => g.id === id)?.players?.map((p) => p.status)).toEqual(["requested"]);
    const { playing } = await myGames(guest.id);
    expect(playing.filter((g) => opened.includes(g.id)).every((g) => g.mine?.status === "requested")).toBe(true);
    const listed = await findGames({ forUser: guest.id, limit: 200 });
    expect(listed.filter((g) => opened.includes(g.id)).every((g) => g.mine?.status === "requested" && !g.yours)).toBe(true);
    expect((await findGames({ forUser: host.id, limit: 200 })).filter((g) => opened.includes(g.id)).every((g) => g.yours && g.mine === null)).toBe(true);
  });
});

describe("game emails", () => {
  it("lead to the game for whoever still has something to do in it, and to the list for somebody out of it", async () => {
    const host = await player("Host");
    const a = await player();
    const b = await player();
    const made = await open(host, (await booking(host)).code);
    if (!made.ok) throw new Error(made.error);
    const id = made.game.id;
    links.length = 0;
    await joinReviewed(a, id);
    await joinReviewed(b, id);
    // The host is told somebody asked: to the game's own card.
    expect(links.filter((l) => l.userId === host.id).map((l) => new URL(l.link).pathname + new URL(l.link).search)).toEqual([`/games?game=${id}`, `/games?game=${id}`]);
    const asked = (await myGames(host.id)).hosting.find((g) => g.id === id)!.players!;
    links.length = 0;
    await decide(host.id, asked.find((p) => p.userId === a.id)!.id, "accept");
    await decide(host.id, asked.find((p) => p.userId === b.id)!.id, "decline");
    const to = (u: User) => links.filter((l) => l.userId === u.id).map((l) => new URL(l.link).pathname + new URL(l.link).search);
    expect(to(a)).toEqual([`/games?game=${id}`]);
    expect(to(b)).toEqual(["/games"]);
  });
});
