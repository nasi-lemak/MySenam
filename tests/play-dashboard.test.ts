import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import type { MyMatch } from "../src/lib/my-matches";

// Competitions come from `myMatches`, which has its own tests (tests/my-matches.test.ts); here only how they are read.
let matches: MyMatch[] = [];
vi.mock("../src/lib/my-matches", () => ({ myMatches: vi.fn(async () => matches) }));

import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { askToJoin, openGame } from "../src/lib/games";
import { closeGroup, createGroup, joinGroup } from "../src/lib/groups";
import { myMatches } from "../src/lib/my-matches";
import { PLAY_DASHBOARD_MAX, playDashboard } from "../src/lib/play-dashboard";
import { blockPlayer } from "../src/lib/player-safety";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { translator, type Phrase } from "../src/lib/i18n";

/**
 * "Your play" (lib/play-dashboard.ts): only what waits on the person or comes next, each with its words, a link to
 * where it is answered and a day; nothing for somebody with nothing on; at most eight.
 */

let n = 0;
let courtId: number;
let slot = 0;

async function player(name = "Player"): Promise<User> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `dash${n}@play.my`, phone: `01933${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

async function hostGame(host: User, daysAhead?: number) {
  slot++;
  const b = await createBooking({ courtId, date: addDays(todayISO(), daysAhead ?? 1 + (slot % 12)), hours: [8 + Math.floor(slot / 12)], name: host.name, phone: host.phone, userId: host.id });
  if (!b.ok) throw new Error(b.error);
  const g = await openGame(host.id, { bookingCode: b.booking.code, spots: 3, level: null, share: 5, autoAccept: false });
  if (!g.ok) throw new Error(g.error);
  return { game: g.game, booking: b.booking };
}

const place = (gameId: number, userId: number, status: string, invitedBy: number | null, expiresIn: string | null) =>
  getDb()
    .prepare(`INSERT INTO open_game_players (game_id, user_id, status, invited_by, expires_at) VALUES (?, ?, ?, ?, ${expiresIn ? `datetime('now', '${expiresIn}')` : "NULL"})`)
    .run(gameId, userId, status, invitedBy);

function match(over: Partial<MyMatch> & Pick<MyMatch, "key" | "action">): MyMatch {
  return {
    kind: "ladder",
    event: "Club Ladder",
    venueName: "Hall",
    timeZone: "Asia/Kuala_Lumpur",
    forName: null,
    asPartner: false,
    opponent: "Somebody",
    date: null,
    startMin: null,
    minutes: null,
    court: null,
    link: `/ladders/1#${over.key}`,
    ...over,
  };
}

beforeAll(async () => {
  courtId = (await listVenues())[0].courts[0].id;
});
beforeEach(() => {
  matches = [];
});

describe("your play", () => {
  it("is empty for somebody with nothing on, and reads competitions as the account page does", async () => {
    const someone = await player();
    expect(await playDashboard(someone.id)).toEqual({ items: [], more: false });
    expect(myMatches).toHaveBeenCalledWith(someone.id);
  });

  it("shows a host the next game and people asking to join it, naming nobody", async () => {
    const host = await player("Host");
    const asker = await player("Asker");
    const { game, booking } = await hostGame(host);
    const asked = await askToJoin(asker, game.id);
    expect(asked.ok).toBe(true);
    const { items } = await playDashboard(host.id);
    expect(items.map((i) => [i.kind, i.attention, i.link, i.date])).toEqual([
      ["join_requests", true, `/games?game=${game.id}`, booking.date],
      ["next_game", false, `/games?game=${game.id}`, booking.date],
    ]);
    expect(items[0].vars).toEqual({ venue: expect.any(String), n: 1 });
    expect(JSON.stringify(items)).not.toContain(asker.name);
    // The words are in every language the label names.
    const t = translator("en");
    expect(t(items[0].label as Phrase, items[0].vars)).toMatch(/^1 asking to join your game at /);
  });

  it("shows invitations and offers still standing; not lapsed ones, called-off games, games that have started, or across a block", async () => {
    const host = await player("Host");
    const guest = await player("Guest");
    const a = await hostGame(host);
    const b = await hostGame(host);
    const lapsed = await hostGame(host);
    const off = await hostGame(host);
    const started = await hostGame(host);
    await place(a.game.id, guest.id, "invited", host.id, "+1 day");
    await place(b.game.id, guest.id, "offered", null, "+1 hour");
    await place(lapsed.game.id, guest.id, "invited", host.id, "-1 hour");
    await place(off.game.id, guest.id, "invited", host.id, "+1 day");
    await getDb().prepare("UPDATE open_games SET status = 'cancelled' WHERE id = ?").run(off.game.id);
    await place(started.game.id, guest.id, "accepted", null, null);
    await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(addDays(todayISO(), -1), started.booking.id);
    const kinds = (await playDashboard(guest.id)).items.map((i) => `${i.kind}:${i.link}`).sort();
    expect(kinds).toEqual([`game_invitation:/games?game=${a.game.id}`, `game_offer:/games?game=${b.game.id}`].sort());

    // Blocking the host withdraws the invitation, so it goes from the list too (lib/player-safety.ts).
    expect((await blockPlayer(guest.id, host.id)).ok).toBe(true);
    expect((await playDashboard(guest.id)).items.map((i) => i.kind)).toEqual(["game_offer"]);
  });

  it("shows an organiser who is asking to join a group, and a standing invitation to one; not a closed group", async () => {
    const organiser = await player("Organiser");
    const asker = await player("Asker");
    const made = await createGroup(organiser.id, { name: "Friday Smash", sport: "badminton" });
    if (!made.ok) throw new Error(made.error);
    expect((await joinGroup(asker.id, made.group.id)).ok).toBe(true);
    const invited = await player("Invited");
    await getDb().prepare("INSERT INTO group_members (group_id, user_id, status) VALUES (?, ?, 'invited')").run(made.group.id, invited.id);
    expect((await playDashboard(organiser.id)).items).toEqual([
      expect.objectContaining({ kind: "group_requests", label: "pdash.groupRequests", vars: { group: "Friday Smash", n: 1 }, link: `/games/groups/${made.group.id}`, sport: "badminton" }),
    ]);
    expect((await playDashboard(invited.id)).items.map((i) => i.kind)).toEqual(["group_invitation"]);
    await closeGroup(organiser.id, made.group.id);
    expect((await playDashboard(organiser.id)).items).toEqual([]);
    expect((await playDashboard(invited.id)).items).toEqual([]);
  });

  it("turns competition matches into what to answer and what comes next, the next match and fixture once each", async () => {
    const me = await player();
    const day = addDays(todayISO(), 3);
    matches = [
      match({ key: "ladder-1", action: { kind: "respond", by: `${addDays(todayISO(), 2)}T10:00:00.000Z` } }),
      match({ key: "ladder-2", action: { kind: "arrange", by: addDays(todayISO(), 5) } }),
      match({ key: "league-3", kind: "league", action: { kind: "confirm", by: addDays(todayISO(), 1) }, forName: "Mia" }),
      match({ key: "team_league-4", kind: "team_league", action: { kind: "report" }, date: todayISO() }),
      match({ key: "tournament-5", kind: "tournament", action: { kind: "play" }, date: day, startMin: 600 }),
      match({ key: "tournament-6", kind: "tournament", action: { kind: "play" }, date: addDays(day, 1) }),
      match({ key: "team_league-7", kind: "team_league", action: { kind: "play" }, date: addDays(day, 2) }),
      match({ key: "team_league-8", kind: "team_league", action: { kind: "play" }, date: addDays(day, 3) }),
      match({ key: "ladder-9", action: { kind: "waiting" } }),
      match({ key: "ladder-10", action: { kind: "disputed" } }),
    ];
    const { items, more } = await playDashboard(me.id);
    expect(more).toBe(false);
    expect(items.map((i) => [i.kind, i.date])).toEqual([
      ["result_to_report", todayISO()],
      ["result_to_confirm", addDays(todayISO(), 1)],
      ["challenge_to_answer", addDays(todayISO(), 2)],
      ["match_to_arrange", addDays(todayISO(), 5)],
      ["next_match", day],
      ["next_fixture", addDays(day, 2)],
    ]);
    expect(items[1]).toMatchObject({ forName: "Mia", link: "/ladders/1#league-3", vars: { event: "Club Ladder", venue: "Hall" } });
    expect(JSON.stringify(items)).not.toContain("Somebody");
  });

  it("keeps to eight, what needs an answer first", async () => {
    const host = await player("Host");
    const guest = await player("Guest");
    const own = await hostGame(guest);
    // Each kind is read five at most: seven invitations give five.
    for (let i = 0; i < 7; i++) await place((await hostGame(host)).game.id, guest.id, "invited", host.id, "+1 day");
    for (let i = 0; i < 3; i++) await place((await hostGame(host)).game.id, guest.id, "offered", null, "+1 hour");
    const { items, more } = await playDashboard(guest.id);
    expect(items).toHaveLength(PLAY_DASHBOARD_MAX);
    expect(more).toBe(true);
    expect(items.filter((i) => i.kind === "game_invitation")).toHaveLength(5);
    expect(items.every((i) => i.attention)).toBe(true);
    expect(items.some((i) => i.link === `/games?game=${own.game.id}`)).toBe(false);
  });
});
