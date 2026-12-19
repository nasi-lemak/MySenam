import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { joinReviewed, leaveReviewed, backInReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { extendSeries, mySeries, setSeriesGroup, startSeries } from "../src/lib/game-series";
import { findGames, gamePlayers, invitePlayer, invitesToday, myGames, openGame, openGameOn } from "../src/lib/games";
import { closeGroup, createGroup, decideMember, joinGroup, leaveGroup } from "../src/lib/groups";
import { saveProfile } from "../src/lib/player-profiles";
import { backIn, NOT_YOUR_GROUP, ROLL_CALL_DAYS, rollCallOf, sendDueRollCalls, sendRollCall } from "../src/lib/roll-call";
import { createBooking, createBookingSeries, listUserBookings, listVenues } from "../src/lib/store";
import { addDays, slotStartsAt, todayISO } from "../src/lib/time";
import type { Sport } from "../src/lib/types";

/**
 * Roll call for a group's games (ADR 0089; docs/features/matchmaking.md#roll-call-for-a-groups-games; lib/roll-call.ts):
 * a game, or a weekly game, tied to a group its host is in; each member invited by the ordinary invitation, standing
 * until the game starts; in is taking it up, out is turning it down and stays an answer; out may become in until the
 * start; a weekly game's dates each get theirs once near; the usual checks of who may be invited all stand.
 */

let n = 0;
let courtId: number;
let sport: Sport;
let slot = 0;

async function player(profile: Record<string, unknown> = { adult: true }): Promise<User> {
  n++;
  const made = await registerUser({ name: `Roll ${n} Caller`, email: `rc${n}@roll.my`, phone: `01370${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  const saved = await saveProfile(made.user.id, profile);
  if (!saved.ok) throw new Error(saved.error);
  return made.user;
}

/** A group organised by `organiser`, with each of `members` in it (both sides agreeing). */
async function group(organiser: User, members: User[]) {
  const made = await createGroup(organiser.id, { name: `Tuesday crowd ${++n}`, sport });
  if (!made.ok) throw new Error(made.error);
  for (const m of members) {
    await joinGroup(m.id, made.group.id);
    const row = (await getDb().prepare("SELECT id FROM group_members WHERE group_id = ? AND user_id = ?").get(made.group.id, m.id)) as { id: number };
    const ok = await decideMember(organiser.id, row.id, "accept");
    if (!ok.ok) throw new Error(ok.error);
  }
  return made.group;
}

async function booking(host: User, daysAhead = 3) {
  slot++;
  const b = await createBooking({
    courtId,
    date: addDays(todayISO(), daysAhead + Math.floor(slot / 12)),
    hours: [8 + (slot % 12)],
    name: host.name,
    phone: host.phone,
    userId: host.id,
  });
  if (!b.ok) throw new Error(b.error);
  return b.booking;
}

const status = async (gameId: number, userId: number) => (await gamePlayers(gameId)).find((p) => p.userId === userId)?.status;

beforeAll(async () => {
  const v = (await listVenues()).find((x) => x.courts.length > 0)!;
  courtId = v.courts[0].id;
  sport = ((await getDb().prepare("SELECT sport FROM courts WHERE id = ?").get(courtId)) as { sport: Sport }).sport;
});

afterEach(() => vi.useRealTimers());

describe("a one-off game with a roll call", () => {
  it("invites every member of the host's group but the host, standing until the start, past the usual per-game limit, once", async () => {
    const host = await player();
    const members = await Promise.all(Array.from({ length: 6 }, () => player()));
    const g = await group(host, members);
    const b = await booking(host);
    const opened = await openGame(host.id, { bookingCode: b.code, spots: 1, level: null, share: 5, autoAccept: false, visibility: "private", rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    const players = await gamePlayers(opened.game.id);
    // Six invitations for one place: more than the three a place an ordinary game holds out.
    expect(players.map((p) => p.userId).sort()).toEqual(members.map((m) => m.id).sort());
    expect(players.every((p) => p.status === "invited")).toBe(true);
    const start = slotStartsAt(opened.game.date, opened.game.startHour, opened.game.timeZone).toISOString().slice(0, 19).replace("T", " ");
    expect(players.every((p) => p.expiresAt === start)).toBe(true);
    expect(await rollCallOf(opened.game.id)).toMatchObject({ groupId: g.id, groupName: g.name });
    expect((await rollCallOf(opened.game.id))!.sentAt).not.toBeNull();
    // Once: a second roll call sends nothing.
    expect(await sendRollCall(opened.game.id)).toBe(0);
    expect(await gamePlayers(opened.game.id)).toHaveLength(6);
    // Nor does it spend the host's own invitations for the day.
    expect(await invitesToday(host.id)).toBe(0);
    // Each member's email names the group and says the invitation stands until the start, not the usual 48 hours.
    const mail = (await getDb().prepare("SELECT body FROM messages WHERE recipient = ? ORDER BY id DESC").get(members[0].email)) as { body: string };
    expect(mail.body).toContain(`It is ${g.name}'s roll call: say I'm in or I'm out under My games, any time before the game starts.`);
    expect(mail.body).not.toContain("48 hours");
  });

  it("marks the host's booking as a game's, so the account page offers the game rather than splitting the cost", async () => {
    const host = await player();
    const b = await booking(host);
    expect((await listUserBookings(host.id)).find((x) => x.code === b.code)?.openGameId).toBeNull();
    const opened = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 5, autoAccept: false });
    if (!opened.ok) throw new Error(opened.error);
    expect((await listUserBookings(host.id)).find((x) => x.code === b.code)?.openGameId).toBe(opened.game.id);
    expect(await openGameOn(b.id)).toBe(opened.game.id);
  });

  it("goes only to a group the host is in and that is open", async () => {
    const host = await player();
    const other = await player();
    const theirs = await group(other, [await player()]);
    expect(await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 5, autoAccept: false, rollCallGroupId: theirs.id })).toMatchObject({
      ok: false,
      error: NOT_YOUR_GROUP,
    });
    const mine = await group(host, [await player()]);
    expect((await closeGroup(host.id, mine.id)).ok).toBe(true);
    expect(await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 5, autoAccept: false, rollCallGroupId: mine.id })).toMatchObject({
      ok: false,
      error: NOT_YOUR_GROUP,
    });
  });

  it("keeps every check of who may be invited: nobody across a block, nobody under 18 to an adults-only game", async () => {
    const host = await player();
    const blocked = await player();
    const young = await player({ adult: false });
    const fine = await player();
    const g = await group(host, [blocked, young, fine]);
    await getDb().prepare("INSERT INTO player_blocks (blocker_id, blocked_id) VALUES (?, ?)").run(blocked.id, host.id);
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 3, level: null, share: 5, autoAccept: false, adultsOnly: true, rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    expect((await gamePlayers(opened.game.id)).map((p) => p.userId)).toEqual([fine.id]);
  });

  it("is never shown on a listed game: a group's name is for its members", async () => {
    const host = await player();
    const g = await group(host, [await player()]);
    const b = await booking(host);
    const opened = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 5, autoAccept: false, rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    const listed = (await findGames({ date: b.date, limit: 200 })).find((x) => x.id === opened.game.id);
    expect(listed).toBeDefined();
    expect(listed!.rollCall).toBeUndefined();
    expect(JSON.stringify(listed)).not.toContain(g.name);
    expect((await myGames(host.id)).hosting.find((x) => x.id === opened.game.id)?.rollCall).toMatchObject({ groupName: g.name });
  });
});

describe("in or out", () => {
  it("in takes a place on the host's yes; out stays an answer, shown to the one who gave it, who may be in after all", async () => {
    const host = await player();
    const [a, b, c] = [await player(), await player(), await player()];
    const g = await group(host, [a, b, c]);
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 5, autoAccept: false, waitlist: true, rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    const id = opened.game.id;

    // In: the host's own invitation is their yes, even where the host decides.
    expect((await joinReviewed(a, id)).ok).toBe(true);
    expect(await status(id, a.id)).toBe("accepted");
    // Out: turned down, and still there as an answer.
    expect((await leaveReviewed(b.id, id)).ok).toBe(true);
    expect(await status(id, b.id)).toBe("left");
    const theirs = (await myGames(b.id)).playing.find((x) => x.id === id);
    expect(theirs).toMatchObject({ mine: { status: "left" }, rollCall: { groupName: g.name } });

    // In after all: the last place.
    expect((await backInReviewed(b, id)).ok).toBe(true);
    expect(await status(id, b.id)).toBe("accepted");
    // Full: the next to change their mind goes on the waiting list the game keeps.
    expect((await leaveReviewed(c.id, id)).ok).toBe(true);
    expect((await backInReviewed(c, id)).ok).toBe(true);
    expect(await status(id, c.id)).toBe("waitlisted");
    // In twice is refused as any second join, and out again is out.
    expect((await backInReviewed(a, id)).ok).toBe(false);
  });

  it("in after all to a game with a share needs the terms the page shows, as any join does, and holds no place without them", async () => {
    const host = await player();
    const [a] = [await player()];
    const g = await group(host, [a]);
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 5, autoAccept: true, waitlist: false, rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    const id = opened.game.id;
    expect((await leaveReviewed(a.id, id)).ok).toBe(true);
    expect(await backIn(a, id)).toMatchObject({ ok: false, code: "GAME_JOIN_TERMS_CHANGED", status: 409 });
    expect(await backIn(a, id, { termsVersion: "stale" })).toMatchObject({ ok: false, code: "GAME_JOIN_TERMS_CHANGED" });
    expect(await status(id, a.id)).toBe("left");
    expect((await backInReviewed(a, id)).ok).toBe(true);
    expect(await status(id, a.id)).toBe("accepted");
  });

  it("in after all is refused where it would be refused to anybody, leaving them out as they were", async () => {
    const host = await player();
    const [a, b] = [await player(), await player()];
    const g = await group(host, [a, b]);
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 1, level: null, share: 5, autoAccept: false, waitlist: false, rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    const id = opened.game.id;
    expect((await joinReviewed(a, id)).ok).toBe(true);
    expect((await leaveReviewed(b.id, id)).ok).toBe(true);
    expect(await backInReviewed(b, id)).toMatchObject({ ok: false, error: "That game is full." });
    expect(await status(id, b.id)).toBe("left");
    // Somebody who has left the group is no longer part of its roll call.
    expect((await leaveReviewed(a.id, id)).ok).toBe(true);
    expect((await leaveGroup(b.id, g.id)).ok).toBe(true);
    expect(await backInReviewed(b, id)).toMatchObject({ ok: false, status: 404 });
  });

  it("is only for a roll call's invitation: somebody who left an ordinary game, or turned down one sent by hand, asks again as anybody does", async () => {
    const host = await player();
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 5, autoAccept: true });
    if (!opened.ok) throw new Error(opened.error);
    const p = await player();
    expect((await joinReviewed(p, opened.game.id)).ok).toBe(true);
    expect((await leaveReviewed(p.id, opened.game.id)).ok).toBe(true);
    expect(await backInReviewed(p, opened.game.id)).toMatchObject({ ok: false, status: 404 });
    expect((await myGames(p.id)).playing.find((x) => x.id === opened.game.id)).toBeUndefined();

    // A game with a roll call, and a player invited to it by hand (not in the group), who said no.
    const member = await player();
    const g = await group(host, [member]);
    const withGroup = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 5, autoAccept: false, rollCallGroupId: g.id });
    if (!withGroup.ok) throw new Error(withGroup.error);
    const friend = await player();
    await getDb().prepare("INSERT INTO player_profiles (user_id, adult, invitable) VALUES (?, 1, 1) ON CONFLICT (user_id) DO UPDATE SET invitable = 1").run(friend.id);
    expect((await invitePlayer(host.id, withGroup.game.id, friend.id)).ok).toBe(true);
    expect(await invitesToday(host.id)).toBe(1);
    expect((await leaveReviewed(friend.id, withGroup.game.id)).ok).toBe(true);
    expect(await backInReviewed(friend, withGroup.game.id)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("somebody who joins the group after the roll call went", () => {
  it("is invited to the group's games still to come, as the roll call would have; anybody already answering keeps their answer", async () => {
    const host = await player();
    const early = await player();
    const g = await group(host, [early]);
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 3, level: null, share: 5, autoAccept: false, visibility: "private", rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    expect((await leaveReviewed(early.id, opened.game.id)).ok).toBe(true);
    // A late member, asking and let in by the organiser.
    const late = await player();
    expect((await joinGroup(late.id, g.id)).ok).toBe(true);
    expect(await status(opened.game.id, late.id)).toBeUndefined(); // asking is not being in the group
    const row = (await getDb().prepare("SELECT id FROM group_members WHERE group_id = ? AND user_id = ?").get(g.id, late.id)) as { id: number };
    expect((await decideMember(host.id, row.id, "accept")).ok).toBe(true);
    expect(await status(opened.game.id, late.id)).toBe("invited");
    const start = slotStartsAt(opened.game.date, opened.game.startHour, opened.game.timeZone).toISOString().slice(0, 19).replace("T", " ");
    expect((await gamePlayers(opened.game.id)).find((p) => p.userId === late.id)?.expiresAt).toBe(start);
    // The member who said out is still out, and the host's daily invitations are untouched.
    expect(await status(opened.game.id, early.id)).toBe("left");
    expect(await invitesToday(host.id)).toBe(0);
  });

  it("is not invited to a weekly date whose roll call has not gone yet, nor by a host who has left the group", async () => {
    const host = await player();
    const g = await group(host, [await player()]);
    const notYet = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 5, autoAccept: false, visibility: "private", rollCallGroupId: g.id, seriesId: null });
    if (!notYet.ok) throw new Error(notYet.error);
    await getDb().prepare("UPDATE open_games SET roll_call_at = NULL WHERE id = ?").run(notYet.game.id);
    const late = await player();
    await joinGroup(late.id, g.id);
    const row = (await getDb().prepare("SELECT id FROM group_members WHERE group_id = ? AND user_id = ?").get(g.id, late.id)) as { id: number };
    expect((await decideMember(host.id, row.id, "accept")).ok).toBe(true);
    expect(await status(notYet.game.id, late.id)).toBeUndefined();

    // A game hosted by a member who has since left the group invites nobody new to it.
    const organiser = await player();
    const member = await player();
    const g2 = await group(organiser, [member]);
    const theirs = await openGame(member.id, { bookingCode: (await booking(member)).code, spots: 2, level: null, share: 5, autoAccept: false, visibility: "private", rollCallGroupId: g2.id });
    if (!theirs.ok) throw new Error(theirs.error);
    expect((await leaveGroup(member.id, g2.id)).ok).toBe(true);
    const later = await player();
    await joinGroup(later.id, g2.id);
    const row2 = (await getDb().prepare("SELECT id FROM group_members WHERE group_id = ? AND user_id = ?").get(g2.id, later.id)) as { id: number };
    expect((await decideMember(organiser.id, row2.id, "accept")).ok).toBe(true);
    expect(await status(theirs.game.id, later.id)).toBeUndefined();
  });
});

describe("a weekly game with a roll call", () => {
  async function weekly(host: User, weeks = 3) {
    slot++;
    const hour = 8 + (slot % 12);
    const made = await createBookingSeries({ courtId, date: addDays(todayISO(), 2), hours: [hour], weeks, name: host.name, phone: host.phone, userId: host.id });
    if (!made.ok) throw new Error("series");
    return { ...made, hour };
  }

  it("sends each week's roll call once its game is near, never all the weeks at once", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
    const host = await player();
    const [a, b] = [await player(), await player()];
    const g = await group(host, [a, b]);
    const made = await weekly(host);
    const started = await startSeries(host.id, { bookingCode: made.bookings[0].code, spots: 3, level: null, share: 4, autoAccept: false, groupId: g.id });
    if (!started.ok) throw new Error(started.error);
    expect(started.series.group).toEqual({ id: g.id, name: g.name });
    const [first, second, third] = started.series.games;
    // This week's (two days away) went at once; the next weeks' wait.
    expect((await gamePlayers(first.id)).map((p) => p.status)).toEqual(["invited", "invited"]);
    expect(await gamePlayers(second.id)).toHaveLength(0);
    expect(await gamePlayers(third.id)).toHaveLength(0);
    expect(await sendDueRollCalls()).toBe(0);

    // A week on: the second week's is due, and only it.
    vi.setSystemTime(new Date(Date.now() + 7 * 24 * 3600_000));
    expect(ROLL_CALL_DAYS).toBe(6);
    expect(await sendDueRollCalls()).toBe(1);
    expect(await gamePlayers(second.id)).toHaveLength(2);
    expect(await gamePlayers(third.id)).toHaveLength(0);
    expect(await sendDueRollCalls()).toBe(0);
  });

  it("can change or drop its group; dates whose roll call went keep it, and new dates follow the group", async () => {
    const host = await player();
    const g = await group(host, [await player()]);
    const other = await group(host, [await player()]);
    const made = await weekly(host);
    const started = await startSeries(host.id, { bookingCode: made.bookings[0].code, spots: 3, level: null, share: 4, autoAccept: false, groupId: g.id });
    if (!started.ok) throw new Error(started.error);
    const changed = await setSeriesGroup(host.id, started.series.id, other.id);
    expect(changed).toMatchObject({ ok: true, series: { group: { id: other.id } } });
    const [first, second] = started.series.games;
    expect((await rollCallOf(first.id))?.groupId).toBe(g.id);
    expect((await rollCallOf(second.id))?.groupId).toBe(other.id);
    expect(await setSeriesGroup(host.id, started.series.id, null)).toMatchObject({ ok: true, series: { group: null } });
    expect(await rollCallOf(second.id)).toBeNull();
    expect(await setSeriesGroup(host.id, started.series.id, (await group(await player(), [])).id)).toMatchObject({ ok: false, error: NOT_YOUR_GROUP });

    // A date added later is opened with the series' group.
    expect((await setSeriesGroup(host.id, started.series.id, g.id)).ok).toBe(true);
    const extra = await createBookingSeries({ courtId, date: addDays(todayISO(), 5), hours: [made.hour], weeks: 1, name: host.name, phone: host.phone, userId: host.id });
    if (!extra.ok) throw new Error(extra.error);
    await getDb().prepare("UPDATE bookings SET series_code = ? WHERE id = ?").run(made.seriesCode, extra.bookings[0].id);
    expect(await extendSeries()).toBe(1);
    const latest = (await mySeries(host.id)).find((s) => s.id === started.series.id)!.games.at(-1)!;
    expect((await rollCallOf(latest.id))?.groupId).toBe(g.id);
  });

  it("is refused a group the host is not in", async () => {
    const host = await player();
    const theirs = await group(await player(), []);
    const made = await weekly(host, 2);
    expect(await startSeries(host.id, { bookingCode: made.bookings[0].code, spots: 3, level: null, share: 4, autoAccept: false, groupId: theirs.id })).toMatchObject({
      ok: false,
      error: NOT_YOUR_GROUP,
    });
  });
});
