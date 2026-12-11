import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { openGame } from "../src/lib/games";
import { createResources } from "../src/lib/resources";
import { cancelUserBooking, createBooking, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import {
  PLAY_HISTORY_DAYS,
  PLAY_SPORT_COOKIE,
  playSportCookie,
  PLAY_KIND_MIN,
  playSportDefault,
  readPlaySportCookie,
  recentPlay,
  recentPlaySports,
} from "../src/lib/sport-preference";

/**
 * The sport Play and Games open on (lib/sport-preference.ts, D2 in docs/features/matchmaking.md): the address, then
 * the person's own recent play (games joined or hosted, competitions entered, courts booked), then the last sport
 * chosen by hand (the `ms_play_sport` cookie), then all sports; every value checked against what is offered.
 */

let n = 0;
const courts: Record<string, number> = {};
let venueId = 0;
let slot = 0;

async function account() {
  const made = await registerUser({ name: `Player ${++n}`, email: `pref${n}@example.my`, phone: `01811${String(10000 + n)}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

/** A booking of its own, on a day and hour nobody else has, within the next fortnight. */
async function book(sport: string, who: { id: number; name: string; phone: string }) {
  slot++;
  const made = await createBooking({ courtId: courts[sport], date: addDays(todayISO(), 1 + (slot % 12)), hours: [7 + Math.floor(slot / 12)], name: who.name, phone: who.phone, userId: who.id });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

async function tournament(sport: string, startsOn: string) {
  const row = (await getDb()
    .prepare(
      `INSERT INTO tournaments (venue_id, name, sport, format, max_entries, starts_on, ends_on, start_min, end_min)
       VALUES (?, ?, ?, 'knockout', 16, ?, ?, 540, 1080) RETURNING id`
    )
    .get(venueId, `Open ${slot++}`, sport, startsOn, startsOn)) as { id: number };
  return row.id;
}

const OFFERED = ["badminton", "tennis", "pickleball"];

beforeAll(async () => {
  const v = await createVenue({ name: "Preference Hall", area: "Ipoh", address: "1 Jalan Main", phone: "0512340000", openMin: 6 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  for (const sport of OFFERED) {
    const made = await createResources({ venueId, sport, count: 1, offPeakRate: 20, peakRate: 20 });
    if (!made.ok) throw new Error(made.error);
    courts[sport] = made.courts[0].id;
  }
});

describe("the cookie", () => {
  it("holds a sport's id or all, and nothing else", () => {
    expect(PLAY_SPORT_COOKIE).toBe("ms_play_sport");
    expect(readPlaySportCookie("badminton")).toBe("badminton");
    expect(readPlaySportCookie("sepak_takraw")).toBe("sepak_takraw");
    expect(readPlaySportCookie("all")).toBe("all");
    for (const bad of [undefined, null, "", "Badminton", "<script>", "a".repeat(41), "x;y", 7]) expect(readPlaySportCookie(bad)).toBeNull();
    expect(playSportCookie("tennis")).toBe("ms_play_sport=tennis; path=/; max-age=15811200; samesite=lax");
    expect(playSportCookie(null)).toMatch(/^ms_play_sport=all;/);
    expect(() => playSportCookie("not a sport")).toThrow();
  });
});

describe("the sport Play and Games open on", () => {
  it("is all sports for somebody new, signed out or in, with no cookie", async () => {
    expect(await playSportDefault({ offered: OFFERED })).toEqual({ sport: null, source: "all" });
    const someone = await account();
    expect(await playSportDefault({ viewerId: someone.id, offered: OFFERED })).toEqual({ sport: null, source: "all" });
  });

  it("follows the address first: a sport offered, or all sports asked for; one not offered is passed over", async () => {
    const regular = await account();
    await book("tennis", regular);
    await book("tennis", regular);
    const base = { viewerId: regular.id, cookie: "badminton", offered: OFFERED };
    expect(await playSportDefault({ ...base, url: "pickleball" })).toEqual({ sport: "pickleball", source: "url" });
    expect(await playSportDefault({ ...base, url: "all" })).toEqual({ sport: null, source: "url" });
    expect(await playSportDefault({ ...base, url: "" })).toEqual({ sport: null, source: "url" });
    expect(await playSportDefault({ ...base, url: "squash" })).toEqual({ sport: "tennis", source: "history" });
    expect(await playSportDefault({ ...base, url: "<b>" })).toEqual({ sport: "tennis", source: "history" });
    expect(await playSportDefault({ ...base, url: null })).toEqual({ sport: "tennis", source: "history" });
  });

  it("then the sport the person has played most lately, over the sport they last chose by hand", async () => {
    const regular = await account();
    await book("tennis", regular);
    await book("tennis", regular);
    await book("badminton", regular);
    expect(await playSportDefault({ viewerId: regular.id, cookie: "badminton", offered: OFFERED })).toEqual({ sport: "tennis", source: "history" });
    expect(await playSportDefault({ viewerId: regular.id, cookie: "all", offered: OFFERED })).toEqual({ sport: "tennis", source: "history" });
    // Not offered where the page lists: the next established sport, else the choice by hand.
    expect(await playSportDefault({ viewerId: regular.id, cookie: "pickleball", offered: ["badminton", "pickleball"] })).toEqual({ sport: "pickleball", source: "chosen" });
    expect(await playSportDefault({ viewerId: regular.id, offered: [] })).toEqual({ sport: null, source: "all" });
  });

  it("counts a sport only once it is established, and then the last choice by hand, all sports included", async () => {
    const once = await account();
    await book("tennis", once);
    expect(await playSportDefault({ viewerId: once.id, cookie: "pickleball", offered: OFFERED })).toEqual({ sport: "pickleball", source: "chosen" });
    expect(await playSportDefault({ viewerId: once.id, cookie: "all", offered: OFFERED })).toEqual({ sport: null, source: "chosen" });
    expect(await playSportDefault({ cookie: "pickleball", offered: OFFERED })).toEqual({ sport: "pickleball", source: "chosen" });
    // A cookie for a sport not offered here, or not a sport at all, is ignored.
    expect(await playSportDefault({ cookie: "squash", offered: OFFERED })).toEqual({ sport: null, source: "all" });
    expect(await playSportDefault({ cookie: "x;admin=1", offered: OFFERED })).toEqual({ sport: null, source: "all" });
  });

  it("reads games joined and hosted, and competitions entered, as play; not what was cancelled, withdrawn or long ago", async () => {
    const player = await account();
    const host = await account();
    // Two pickleball games joined, one hosted (its booking is the host's, counted once).
    for (let i = 0; i < 2; i++) {
      const b = await book("pickleball", host);
      const g = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 5, autoAccept: false });
      if (!g.ok) throw new Error(g.error);
      await getDb().prepare("INSERT INTO open_game_players (game_id, user_id, status) VALUES (?, ?, 'accepted')").run(g.game.id, player.id);
    }
    const own = await book("badminton", player);
    const hosted = await openGame(player.id, { bookingCode: own.code, spots: 2, level: null, share: 5, autoAccept: false });
    if (!hosted.ok) throw new Error(hosted.error);
    expect(await recentPlaySports(player.id)).toEqual([
      { sport: "pickleball", times: 2, latest: expect.any(String) },
      { sport: "badminton", times: 1, latest: own.date },
    ]);
    expect((await recentPlaySports(host.id)).find((p) => p.sport === "pickleball")?.times).toBe(2);

    // Two tennis tournaments entered (one withdrawn) and a box league place.
    const entrant = await account();
    const soon = addDays(todayISO(), 10);
    await getDb().prepare("INSERT INTO tournament_entries (tournament_id, user_id, name) VALUES (?, ?, 'A')").run(await tournament("tennis", soon), entrant.id);
    await getDb().prepare("INSERT INTO tournament_entries (tournament_id, user_id, name, status) VALUES (?, ?, 'A', 'withdrawn')").run(await tournament("tennis", soon), entrant.id);
    const league = (await getDb().prepare("INSERT INTO leagues (venue_id, name, sport) VALUES (?, 'Box', 'tennis') RETURNING id").get(venueId)) as { id: number };
    await getDb().prepare("INSERT INTO league_players (league_id, user_id, name) VALUES (?, ?, 'A')").run(league.id, entrant.id);
    // Cancelled, and long ago: not counted.
    await cancelUserBooking(entrant.id, (await book("badminton", entrant)).id);
    const old = await book("badminton", entrant);
    await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(addDays(todayISO(), -PLAY_HISTORY_DAYS - 5), old.id);
    await book("badminton", entrant);
    expect(await recentPlaySports(entrant.id)).toEqual([
      { sport: "tennis", times: 2, latest: soon },
      { sport: "badminton", times: 1, latest: expect.any(String) },
    ]);
    expect(await playSportDefault({ viewerId: entrant.id, offered: OFFERED })).toEqual({ sport: "tennis", source: "history" });
  });
});

describe("a default for each activity (B122)", () => {
  it("opens each activity on the person's own play of it, then on their play of every activity together", async () => {
    // Badminton courts and games, three times; one tennis tournament entered; nothing on a ladder.
    const both = await account();
    for (let i = 0; i < 3; i++) await book("badminton", both);
    const soon = addDays(todayISO(), 12);
    await getDb().prepare("INSERT INTO tournament_entries (tournament_id, user_id, name) VALUES (?, ?, 'B')").run(await tournament("tennis", soon), both.id);
    const played = await recentPlay(both.id);
    expect(played.byKind.games).toEqual([{ sport: "badminton", times: 3, latest: expect.any(String) }]);
    expect(played.byKind.tournaments).toEqual([{ sport: "tennis", times: 1, latest: soon }]);
    expect(played.byKind.ladders).toEqual([]);
    expect(played.all.map((p) => [p.sport, p.times])).toEqual([["badminton", 3], ["tennis", 1]]);

    const base = { viewerId: both.id, cookie: "pickleball", offered: OFFERED };
    // The tournaments view opens on the sport of their own entries, not on the badminton they play most.
    expect(await playSportDefault({ ...base, kind: "tournaments" })).toEqual({ sport: "tennis", source: "activity" });
    expect(await playSportDefault({ ...base, kind: "games" })).toEqual({ sport: "badminton", source: "activity" });
    // An activity they have not played falls back to every activity together, as D2 did; then the choice by hand.
    expect(await playSportDefault({ ...base, kind: "ladders" })).toEqual({ sport: "badminton", source: "history" });
    expect(await playSportDefault(base)).toEqual({ sport: "badminton", source: "history" });
    expect(await playSportDefault({ ...base, kind: "tournaments", offered: ["badminton", "pickleball"] })).toEqual({ sport: "badminton", source: "history" });
    // The address still comes first.
    expect(await playSportDefault({ ...base, kind: "tournaments", url: "pickleball" })).toEqual({ sport: "pickleball", source: "url" });
  });

  it("needs a game's sport played twice, as every activity does, and a competition's once", async () => {
    expect(PLAY_KIND_MIN).toEqual({ games: 2, tournaments: 1, leagues: 1, ladders: 1 });
    const once = await account();
    await book("tennis", once);
    expect(await playSportDefault({ viewerId: once.id, cookie: "pickleball", offered: OFFERED, kind: "games" })).toEqual({ sport: "pickleball", source: "chosen" });
    const league = (await getDb().prepare("INSERT INTO leagues (venue_id, name, sport) VALUES (?, 'Box B', 'badminton') RETURNING id").get(venueId)) as { id: number };
    await getDb().prepare("INSERT INTO league_players (league_id, user_id, name) VALUES (?, ?, 'C')").run(league.id, once.id);
    expect(await playSportDefault({ viewerId: once.id, cookie: "pickleball", offered: OFFERED, kind: "leagues" })).toEqual({ sport: "badminton", source: "activity" });
    expect(await playSportDefault({ viewerId: once.id, cookie: "pickleball", offered: OFFERED, kind: "games" })).toEqual({ sport: "pickleball", source: "chosen" });
  });
});
