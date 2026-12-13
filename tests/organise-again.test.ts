import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { againSettings, gameById, gamePlayers, openGame, organiseAgainLink } from "../src/lib/games";
import { playDashboard } from "../src/lib/play-dashboard";
import { blockPlayer } from "../src/lib/player-safety";
import { saveProfile } from "../src/lib/player-profiles";
import { createBooking, createBookingSeries, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * *Organise again* (docs/features/matchmaking.md#organise-again): an old game's booking booked again on the next free
 * matching time, the hosting form filled from the old game's settings, the price and share worked out afresh, nothing of
 * its money, players, invitations, attendance or results copied, and its players invited again only when the host asks,
 * each by the invitation rules as they stand now.
 */

let n = 0;
let venueId: number;
let courts: number[];

async function player(name: string, profile?: Record<string, unknown>): Promise<User & { cookie: string }> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `oa${n}@again.my`, phone: `01391${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (profile) {
    const saved = await saveProfile(made.user.id, profile);
    if (!saved.ok) throw new Error(saved.error);
  }
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

const req = (url: string, cookie: string | null, body?: unknown) =>
  new NextRequest(url, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.7.${n}.1`, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  const venue = (await listVenues())[0];
  venueId = venue.id;
  courts = venue.courts.filter((c) => c.sport === "badminton").map((c) => c.id);
});

/**
 * A game played three days ago on the first badminton court at `hour`, with its settings, a share, four in it (one a
 * child, one later marked as not coming, one who blocked the host since) and one who left.
 */
async function playedGame(hour: number) {
  const host = await player("Again Host", { adult: true });
  const made = await createBooking({ courtId: courts[0], date: addDays(todayISO(), 2), hours: [hour], name: host.name, phone: host.phone, userId: host.id });
  if (!made.ok) throw new Error(made.error);
  const opened = await openGame(host.id, {
    bookingCode: made.booking.code,
    spots: 5,
    level: "intermediate",
    share: 6,
    autoAccept: true,
    note: "Friendly, all welcome",
    visibility: "private",
    waitlist: false,
    intensity: "casual",
    title: "Friday night casual badminton",
    format: "doubles",
    equipment: ["shuttles_provided", "indoor_shoes"],
  });
  if (!opened.ok) throw new Error(opened.error);
  const game = opened.game;
  const [came, alsoCame, blocker, noShow, child, leaver] = [
    await player("Came", { adult: true }),
    await player("Also Came", { adult: true }),
    await player("Blocker", { adult: true }),
    await player("No Show", { adult: true }),
    await player("Child", { adult: false }),
    await player("Leaver", { adult: true }),
  ];
  // Private: each is invited in, then takes the place.
  const db = getDb();
  for (const p of [came, alsoCame, blocker, noShow, child, leaver])
    await db.prepare("INSERT INTO open_game_players (game_id, user_id, status) VALUES (?, ?, 'accepted')").run(game.id, p.id);
  await db.prepare("UPDATE open_game_players SET status = 'left' WHERE game_id = ? AND user_id = ?").run(game.id, leaver.id);
  // Played three days ago: its booking moved into the past, one player marked as not coming, and a share paid.
  await db
    .prepare("UPDATE bookings SET date = ?, starts_at = starts_at - INTERVAL '5 days', ends_at = ends_at - INTERVAL '5 days', total_price = 999 WHERE id = ?")
    .run(addDays(todayISO(), -3), game.bookingId);
  await db.prepare("UPDATE open_game_players SET no_show = 1 WHERE game_id = ? AND user_id = ?").run(game.id, noShow.id);
  await db.prepare("UPDATE open_game_players SET paid_at = datetime('now') WHERE game_id = ? AND user_id = ?").run(game.id, came.id);
  expect((await blockPlayer(blocker.id, host.id)).ok).toBe(true);
  return { host, game: (await gameById(game.id))!, came, alsoCame, blocker, noShow, child, leaver };
}

describe("organising a game again", () => {
  it("fills the form from the old game's settings for its host alone, never its share, players or results", async () => {
    const { host, game, came } = await playedGame(9);
    expect(await againSettings(came.id, game.id)).toBeNull();
    const settings = await againSettings(host.id, game.id);
    expect(settings).toEqual({
      gameId: game.id,
      sport: "badminton",
      venueName: game.venueName,
      date: addDays(todayISO(), -3),
      spots: 5,
      level: "intermediate",
      intensity: "casual",
      autoAccept: true,
      waitlist: false,
      visibility: "private",
      who: "anyone",
      adultsOnly: false,
      note: "Friendly, all welcome",
      title: "Friday night casual badminton",
      format: "doubles",
      equipment: ["shuttles_provided", "indoor_shoes"],
      // In it at the end and not marked as not coming: Came, Also Came, Blocker, Child. Counted, never named.
      players: 4,
    });
    for (const never of ["share", "players_list", "payOnline", "bookingCode", "joined"]) expect(settings).not.toHaveProperty(never);

    // Through the route: the host's, and nobody else's.
    const route = await import("../src/app/api/games/[id]/again/route");
    const params = { params: Promise.resolve({ id: String(game.id) }) };
    expect((await route.GET(req(`http://localhost/api/games/${game.id}/again?prefill=1`, null), params)).status).toBe(401);
    expect((await route.GET(req(`http://localhost/api/games/${game.id}/again?prefill=1`, came.cookie), params)).status).toBe(404);
    const mine = await route.GET(req(`http://localhost/api/games/${game.id}/again?prefill=1`, host.cookie), params);
    expect(mine.status).toBe(200);
    expect(mine.headers.get("cache-control")).toContain("no-store");
    expect((await mine.json()).settings).toMatchObject({ title: "Friday night casual badminton", players: 4 });
  });

  it("suggests the next free matching time on the same weekday, passing over one already taken, and leads on to hosting", async () => {
    const { host, game, came } = await playedGame(10);
    expect(await organiseAgainLink(came.id, game.id)).toBeNull();
    // The same weekday next week, at the same hour, is taken on the old court: another court that day is suggested.
    const next = addDays(game.date, 7);
    const other = await player("Taken", { adult: true });
    const taken = await createBooking({ courtId: courts[0], date: next, hours: [10], name: other.name, phone: other.phone, userId: other.id });
    if (!taken.ok) throw new Error(taken.error);
    const url = await organiseAgainLink(host.id, game.id);
    expect(url).toMatch(new RegExp(`^/venue/${venueId}\\?`));
    const q = new URLSearchParams(url!.split("?")[1]);
    expect(q.get("date")).toBe(next);
    expect(q.get("court")).not.toBe(String(courts[0]));
    expect(q.get("start")).toBe(String(10 * 60));
    expect(q.get("minutes")).toBe("60");
    expect(q.get("host")).toBe("1");
    expect(q.get("again")).toBe(String(game.id));
    // A court booked whole counts no players: no places in the address.
    expect(q.has("places")).toBe(false);

    const route = await import("../src/app/api/games/[id]/again/route");
    const res = await route.GET(req(`http://localhost/api/games/${game.id}/again`, host.cookie), { params: Promise.resolve({ id: String(game.id) }) });
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe(url);
  });

  it("opens the new game at the new booking's own price, copying nothing, and invites only when asked, only those who may be", async () => {
    const { host, game, came, alsoCame, blocker, noShow, child, leaver } = await playedGame(11);
    const url = (await organiseAgainLink(host.id, game.id))!;
    const q = new URLSearchParams(url.split("?")[1]);
    // The host books the time suggested, priced afresh: the old booking's price (999 here) has nothing to do with it.
    const booked = await createBooking({ courtId: Number(q.get("court")), date: q.get("date")!, hours: [Number(q.get("start")) / 60], name: host.name, phone: host.phone, userId: host.id });
    if (!booked.ok) throw new Error(booked.error);
    expect(booked.booking.totalPrice).not.toBe(999);
    expect(booked.booking.totalPrice).toBeGreaterThan(0);

    const settings = (await againSettings(host.id, game.id))!;
    const route = await import("../src/app/api/games/route");
    const open = (body: Record<string, unknown>) => route.POST(req("http://localhost/api/games", host.cookie, body));
    const form = {
      bookingCode: booked.booking.code,
      spots: settings.spots,
      level: settings.level,
      share: 0,
      autoAccept: settings.autoAccept,
      note: settings.note,
      who: settings.who,
      visibility: settings.visibility,
      waitlist: settings.waitlist,
      intensity: settings.intensity,
      adultsOnly: settings.adultsOnly,
      title: settings.title,
      format: settings.format,
      equipment: settings.equipment,
    };
    // Opened without asking to invite: nobody is invited, and nobody from the old game is in it.
    const quiet = await open(form);
    expect(quiet.status).toBe(201);
    const quietBody = await quiet.json();
    expect(quietBody.invited).toBeUndefined();
    expect(quietBody.game).toMatchObject({ joined: 0, held: 0, waiting: 0, title: "Friday night casual badminton", format: "doubles", status: "open" });
    expect(await gamePlayers(quietBody.game.id)).toEqual([]);
    const paid = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM open_game_players WHERE game_id = ? AND paid_at IS NOT NULL").get(quietBody.game.id)) as { n: number };
    expect(paid.n).toBe(0);

    // Another booking at the suggested time on another court, opened again asking to invite: those who may be are invited.
    const second = await createBooking({ courtId: courts.find((c) => c !== Number(q.get("court")))!, date: q.get("date")!, hours: [Number(q.get("start")) / 60], name: host.name, phone: host.phone, userId: host.id });
    if (!second.ok) throw new Error(second.error);
    const asked = await open({ ...form, bookingCode: second.booking.code, inviteFrom: game.id });
    expect(asked.status).toBe(201);
    const askedBody = await asked.json();
    // Came and Also Came. Never the one who blocked the host, the one marked as not coming, the child (no group both
    // agreed to), or the one who left.
    expect(askedBody.invited).toBe(2);
    const rows = await gamePlayers(askedBody.game.id);
    expect(rows.map((r) => r.userId).sort()).toEqual([came.id, alsoCame.id].sort());
    expect(rows.every((r) => r.status === "invited" && !r.paid)).toBe(true);
    for (const p of [blocker, noShow, child, leaver]) expect(rows.find((r) => r.userId === p.id)).toBeUndefined();
    // The old game is left exactly as it was.
    expect(await gameById(game.id)).toMatchObject({ joined: game.joined, status: game.status });
  });

  it("B166: a weekly series invites eligible previous players only to its first game, and a retry does not invite again", async () => {
    const { host, game, came, alsoCame } = await playedGame(14);
    const booked = await createBookingSeries({ courtId: courts[0], date: addDays(todayISO(), 5), weeks: 2, hours: [14], name: host.name, phone: host.phone, userId: host.id });
    if (!booked.ok) throw new Error(booked.error);
    const route = await import("../src/app/api/games/series/route");
    const body = { bookingCode: booked.bookings[1].code, spots: 5, level: null, share: 0, inviteFrom: game.id };
    const open = () => route.POST(req("http://localhost/api/games/series", host.cookie, body));
    const res = await open();
    expect(res.status).toBe(201);
    const answer = await res.json();
    expect(answer.invited).toBe(2);
    expect(answer.series.games).toHaveLength(2);
    const [first, later] = answer.series.games;
    expect(first.date < later.date).toBe(true);
    const players = await gamePlayers(first.id);
    expect(players.map((p) => p.userId).sort()).toEqual([came.id, alsoCame.id].sort());
    expect(players.every((p) => p.status === "invited" && !p.paid)).toBe(true);
    expect(await gamePlayers(later.id)).toEqual([]);
    expect((await open()).status).toBe(400);
    expect(await gamePlayers(first.id)).toHaveLength(2);
    expect(await gamePlayers(later.id)).toEqual([]);
  });

  it("invites nobody from a game that is not the host's own", async () => {
    const { game } = await playedGame(12);
    const intruder = await player("Intruder", { adult: true });
    const b = await createBooking({ courtId: courts[1], date: addDays(todayISO(), 5), hours: [12], name: intruder.name, phone: intruder.phone, userId: intruder.id });
    if (!b.ok) throw new Error(b.error);
    const route = await import("../src/app/api/games/route");
    const res = await route.POST(req("http://localhost/api/games", intruder.cookie, { bookingCode: b.booking.code, spots: 2, level: null, share: 0, inviteFrom: game.id }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.invited).toBeUndefined();
    expect(await gamePlayers(body.game.id)).toEqual([]);
  });

  it("offers the last game hosted on Play once it has been played", async () => {
    const { host, game, came } = await playedGame(13);
    expect((await playDashboard(host.id)).lastHosted).toEqual({ gameId: game.id, sport: "badminton", venueName: game.venueName, date: game.date });
    // A player in it is not its host: nothing to organise again.
    expect((await playDashboard(came.id)).lastHosted).toBeUndefined();
  });
});
