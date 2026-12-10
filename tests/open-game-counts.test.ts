import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { findGames, gameDays, openGame, openGameCounts } from "../src/lib/games";
import { createBooking, listVenues } from "../src/lib/store";
import { perSportShare, PLAY_GAMES_SHOWN } from "../src/components/play/play-hub";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Finding open games filters and counts in the database (B121, docs/features/matchmaking.md#play-the-hub): the Play hub
 * once read the first 200 games and sifted them by sport, so a sport whose games all came after the 200th had no chip
 * and was said to have none. Now each sport is counted by one grouped query, each sport's taste is read for itself, and
 * games already begun are left out in the query, not after it.
 */

let host: User;
let template: { bookingId: number; gameId: number };
const today = todayISO();

/** Copies of a row of `table`, `n` of them (`i` from 1), with some columns given as SQL over `i`: the rest as the row has them. */
async function copies(table: string, id: number, n: number, set: Record<string, string>): Promise<number[]> {
  const db = getDb();
  const cols = ((await db.prepare("SELECT column_name FROM information_schema.columns WHERE table_name = ? AND column_name <> 'id' AND is_generated = 'NEVER' AND column_default IS DISTINCT FROM 'nextval' ORDER BY ordinal_position").all(table)) as { column_name: string }[]).map(
    (c) => c.column_name
  );
  const rows = (await db
    .prepare(`INSERT INTO ${table} (${cols.join(", ")}) SELECT ${cols.map((c) => set[c] ?? `t.${c}`).join(", ")} FROM ${table} t, generate_series(1, ?) AS i WHERE t.id = ? RETURNING id`)
    .all(n, id)) as { id: number }[];
  return rows.map((r) => Number(r.id));
}

/** `n` more open games like the template, of `sport`, from `fromDay` days ahead, twenty a day; returns their ids. */
async function moreGames(n: number, sport: string, fromDay: number, prefix: string): Promise<number[]> {
  const bookings = await copies("bookings", template.bookingId, n, {
    code: `'${prefix}' || i`,
    sport: `'${sport}'`,
    date: `to_char(?::date + ((i - 1) / 20 + ${fromDay}) * interval '1 day', 'YYYY-MM-DD')`.replace("?", `'${today}'`),
    start_min: "360 + ((i - 1) % 20) * 45",
    end_min: "405 + ((i - 1) % 20) * 45",
  });
  const games: number[] = [];
  for (const b of bookings) games.push(...(await copies("open_games", template.gameId, 1, { booking_id: String(b) })));
  return games;
}

async function queries<T>(read: () => Promise<T>): Promise<{ value: T; queries: number }> {
  const spy = vi.spyOn(getDb(), "prepare");
  const value = await read();
  const n = spy.mock.calls.length;
  spy.mockRestore();
  return { value, queries: n };
}

/** The hub's games for a sport or for all, as src/app/play/page.tsx reads them. */
async function hub(sport: string | null) {
  const counts = await openGameCounts({});
  const sports = Object.keys(counts.sports);
  const games = sport
    ? await findGames({ sport: sport as never, limit: PLAY_GAMES_SHOWN + 1, forUser: host.id })
    : await findGames({ limit: PLAY_GAMES_SHOWN + 1, perSport: perSportShare(sports.length), forUser: host.id });
  return { sports, games };
}

beforeAll(async () => {
  const made = await registerUser({ name: "Hafiz Host", email: "hub-host@play.my", phone: "0124099001", password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  host = made.user;
  const court = (await listVenues())[0].courts[0];
  const booked = await createBooking({ courtId: court.id, date: addDays(today, 1), hours: [8], name: host.name, phone: host.phone, userId: host.id });
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  await getDb().prepare("UPDATE bookings SET sport = 'badminton' WHERE id = ?").run(booked.booking.id);
  const game = await openGame(host.id, { bookingCode: booked.booking.code, spots: 3, level: null, share: 5, autoAccept: true });
  if (!game.ok) throw new Error(game.error);
  template = { bookingId: booked.booking.id, gameId: game.game.id };
});

describe("open games filtered and counted in the database (B121)", () => {
  it("gives a sport whose first game is beyond the 200th its chip and its games, in a fixed number of queries", async () => {
    await moreGames(9, "badminton", 1, "SMALL-");
    const small = await queries(() => hub("badminton"));
    const smallAll = await queries(() => hub(null));
    expect(small.value.sports).toEqual(["badminton"]);

    // 230 badminton games over the next twelve days, then one tennis game after all of them.
    await moreGames(220, "badminton", 1, "BUSY-");
    const [tennis] = await moreGames(1, "tennis", 13, "TENNIS-");
    const counts = await openGameCounts({});
    expect(counts.sports).toEqual({ badminton: 230, tennis: 1 });
    expect(counts.days[addDays(today, 13)]).toBe(1);

    const chosen = await queries(() => hub("tennis"));
    expect(chosen.value.sports.sort()).toEqual(["badminton", "tennis"]);
    expect(chosen.value.games.map((g) => g.id)).toEqual([tennis]);
    // All sports: each sport's soonest, so the tennis game is in the taste too.
    const all = await queries(() => hub(null));
    expect(all.value.games.map((g) => g.sport)).toContain("tennis");
    expect(all.value.games.filter((g) => g.sport === "badminton")).toHaveLength(perSportShare(2));
    // The same queries for 10 games as for 231.
    expect(chosen.queries).toBe(small.queries);
    expect(all.queries).toBe(smallAll.queries);

    // The date strip counts every day, however many games there are (it used to give up past 200).
    const days = await gameDays({});
    expect(Object.values(days).reduce((a, b) => a + b, 0)).toBe(231);
    // And /games' own list is still soonest first, sixty at most.
    const list = await findGames({});
    expect(list).toHaveLength(60);
    expect(list[0].date <= list[59].date).toBe(true);
  });

  it("leaves out a game already begun, in the query, so it is never counted", async () => {
    const [begun] = await moreGames(1, "squash", 0, "BEGUN-");
    // Today at midnight: begun, whenever the test runs.
    await getDb().prepare("UPDATE bookings SET date = ?, start_min = 0, end_min = 60 WHERE id = (SELECT booking_id FROM open_games WHERE id = ?)").run(today, begun);
    expect((await openGameCounts({})).sports.squash).toBeUndefined();
    expect((await findGames({ sport: "squash" as never })).map((g) => g.id)).toEqual([]);
    // Tomorrow it is still to come.
    await getDb().prepare("UPDATE bookings SET date = ? WHERE id = (SELECT booking_id FROM open_games WHERE id = ?)").run(addDays(today, 1), begun);
    expect((await openGameCounts({})).sports.squash).toBe(1);
  });
});
