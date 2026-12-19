import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { payShareReviewed, joinReviewed, leaveReviewed, joinWithFriendReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { decide, expireHolds, findGames, gameById, gameTimeChanged, gameForViewer, myGames, openGame, PAIR_NO_ROOM, PAIR_NO_ROOM_HOST, withdrawEmailInvitation } from "../src/lib/games";
import { createGroup, decideMember, joinGroup } from "../src/lib/groups";
import { acceptPlayerInvitation, previewPlayerInvitation, declinePlayerInvitation } from "../src/lib/player-invitations";
import { blockPlayer } from "../src/lib/player-safety";
import { saveProfile } from "../src/lib/player-profiles";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createBooking, createCourt, listVenues, updateCourt } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import type { Sport } from "../src/lib/types";
import * as gameRoute from "../src/app/api/games/[id]/route";

/**
 * Joining a game with a friend (docs/features/matchmaking.md#joining-with-a-friend; the owner's brief of 12 December
 * 2026, item 16): two people, one request. Both places are free together under the game's row lock, or the pair is
 * refused; the friend is invited by email through the one invitation path and accepts, and pays, on their own; the
 * rules on who may be invited and who may play apply to the friend; declining, withdrawing or running out passes the
 * kept place on to whoever waits.
 */

type Person = User & { cookie: string };
let n = 0;
let courtId: number;
let sport: Sport;
let perHead: number;
let slot = 0;

async function person(profile?: Record<string, unknown>): Promise<Person> {
  n++;
  const made = await registerUser({ name: `Pair${n} Player`, email: `pair-${n}@players.my`, phone: `01380${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (profile) {
    const saved = await saveProfile(made.user.id, profile);
    if (!saved.ok) throw new Error(saved.error);
  }
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

/** A friend who may be invited by anybody: a declared adult who opted in to invitations (ADR 0016). */
const friendly = () => person({ adult: true, invitable: true });

async function hostGame(over: Partial<Parameters<typeof openGame>[1]> = {}, opts: { court?: number; players?: number } = {}) {
  const host = await person({ adult: true });
  slot++;
  const made = await createBooking({
    courtId: opts.court ?? courtId,
    date: addDays(todayISO(), 2 + (slot % 10)),
    hours: [9 + Math.floor(slot / 10)],
    name: host.name,
    phone: host.phone,
    userId: host.id,
    ...(opts.players ? { players: opts.players } : {}),
  });
  if (!made.ok) throw new Error(made.error);
  const opened = await openGame(host.id, { bookingCode: made.booking.code, spots: 3, level: null, share: 0, autoAccept: true, ...over });
  if (!opened.ok) throw new Error(opened.error);
  return { host, game: opened.game };
}

async function mailsTo(email: string) {
  return (await getDb().prepare("SELECT subject, body FROM messages WHERE channel = 'email' AND lower(recipient) = lower(?) ORDER BY id").all(email)) as {
    subject: string;
    body: string;
  }[];
}
async function tokenFor(email: string): Promise<string> {
  const match = /player-invitation\?token=([A-Za-z0-9_-]+)/.exec((await mailsTo(email)).at(-1)?.body ?? "");
  if (!match) throw new Error(`no invitation emailed to ${email}`);
  return match[1];
}
const statusOf = async (gameId: number, userId: number) =>
  ((await getDb().prepare("SELECT status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(gameId, userId)) as { status: string } | undefined)?.status;
/** The places taken as the game's lock counts them, against the places it looks for. */
async function places(gameId: number) {
  const g = (await gameById(gameId))!;
  return { spots: g.spots, joined: g.joined, held: g.held, taken: g.joined + g.held };
}
const invitationOf = async (gameId: number, invitedBy: number) =>
  (await getDb().prepare("SELECT id FROM player_invitations WHERE game_id = ? AND invited_by = ? ORDER BY id DESC LIMIT 1").get(gameId, invitedBy)) as
    | { id: number }
    | undefined;

beforeAll(async () => {
  const v = (await listVenues()).find((x) => x.courts.length > 0)!;
  courtId = v.courts[0].id;
  sport = ((await getDb().prepare("SELECT sport FROM courts WHERE id = ?").get(courtId)) as { sport: Sport }).sport;
  const pitch = await createCourt({ venueId: v.id, name: "Pair pitch", sport: "futsal", offPeakRate: 10, peakRate: 10 });
  if (!pitch.ok) throw new Error("pitch");
  perHead = pitch.court.id;
  expect((await updateCourt(perHead, { perPlayer: true })).ok).toBe(true);
});

beforeEach(() => resetRateLimits());

describe("joining a game with a friend, where the host lets everybody in", () => {
  it("takes the requester in and keeps the friend's place with theirs; the friend confirms on their own, and nothing of theirs is paid", async () => {
    const { game } = await hostGame({ spots: 3, share: 8 });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    expect(await statusOf(game.id, me.id)).toBe("accepted");
    // Two places taken: the requester's, and the friend's kept for them.
    expect(await places(game.id)).toMatchObject({ spots: 3, joined: 1, held: 1 });
    expect((await gameForViewer(game.id, me.id))?.mine?.friend).toMatchObject({ state: "kept" });
    // The friend is emailed a link, never looked up; nothing is in their name until they say yes.
    expect((await mailsTo(friend.email)).at(-1)?.body).toContain("You decide, and pay any share, yourself");
    expect(await statusOf(game.id, friend.id)).toBeUndefined();
    expect(await payShareReviewed(friend, game.id)).toMatchObject({ ok: false, status: 404 });
    // Nothing is charged to the requester for the friend: no payment of any kind was started.
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM online_payments").get()) as { n: number }).n).toBe(0);

    // A paid game is accepted on the terms the friend reviewed.
    const preview = await previewPlayerInvitation(friend, await tokenFor(friend.email));
    expect(await acceptPlayerInvitation(friend, await tokenFor(friend.email), preview && "version" in preview ? preview.version : undefined)).toMatchObject({ ok: true, kind: "game", status: "accepted" });
    expect(await places(game.id)).toMatchObject({ joined: 2, held: 0 });
    expect((await gameForViewer(game.id, me.id))?.mine?.friend).toMatchObject({ state: "in" });
  });

  it("refuses a pair where fewer than two places are free, changing nothing; a pair never joins the waiting list", async () => {
    const { game } = await hostGame({ spots: 2, waitlist: true });
    expect(await joinReviewed(await person({ adult: true }), game.id)).toMatchObject({ ok: true });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toEqual({ ok: false, error: PAIR_NO_ROOM, code: "GAME_PAIR_NO_ROOM", status: 409 });
    expect(await statusOf(game.id, me.id)).toBeUndefined();
    expect(await invitationOf(game.id, me.id)).toBeUndefined();
    expect(await mailsTo(friend.email)).toEqual([]);
  });

  it("is not offered in a private game: the host invites each player there", async () => {
    const { host, game } = await hostGame({ visibility: "private" });
    const outsider = await person({ adult: true });
    expect(await joinWithFriendReviewed(outsider, game.id, "someone@players.my")).toMatchObject({ ok: false, status: 404 });
    const invited = await person({ adult: true, invitable: true });
    const { invitePlayer } = await import("../src/lib/games");
    expect(await invitePlayer(host.id, game.id, invited.id)).toMatchObject({ ok: true });
    expect(await joinWithFriendReviewed(invited, game.id, "someone@players.my")).toMatchObject({ ok: false, code: "GAME_PAIR_PRIVATE" });
  });

  it("holds both places or neither when pairs and players ask at once, and never puts more in than the game has", async () => {
    const { game } = await hostGame({ spots: 3 });
    const pairs = await Promise.all([1, 2].map(() => person({ adult: true })));
    const friends = await Promise.all([1, 2].map(() => friendly()));
    const single = await person({ adult: true });
    const answers = await Promise.all([
      joinWithFriendReviewed(pairs[0], game.id, friends[0].email),
      joinWithFriendReviewed(pairs[1], game.id, friends[1].email),
      joinReviewed(single, game.id),
    ]);
    const after = await places(game.id);
    expect(after.taken).toBeLessThanOrEqual(3);
    // At most one pair fits beside the single player; a pair refused left nothing behind.
    expect(answers.slice(0, 2).filter((a) => a.ok).length).toBeLessThanOrEqual(1);
    for (const [i, a] of answers.slice(0, 2).entries()) if (!a.ok) expect(await invitationOf(game.id, pairs[i].id)).toBeUndefined();
    // Whatever won, the friend kept a place takes it, and the game is then exactly full.
    const won = answers.slice(0, 2).findIndex((a) => a.ok);
    if (won >= 0) {
      expect(await acceptPlayerInvitation(friends[won], await tokenFor(friends[won].email))).toMatchObject({ ok: true, status: "accepted" });
      expect(await places(game.id)).toMatchObject({ joined: 3, held: 0 });
    }
    expect(await joinReviewed(await person({ adult: true }), game.id)).toMatchObject({ ok: false });
  });

  it("stays within a court priced per player: the pair fills the booking's players and nobody is let in beyond them (B151)", async () => {
    // A booking for three, the host included: a game of two more.
    const { game } = await hostGame({ spots: 2 }, { court: perHead, players: 3 });
    expect(game.spots).toBe(2);
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    // The friend's place is kept: a third person is refused while it is.
    expect(await joinReviewed(await person({ adult: true }), game.id)).toEqual({ ok: false, error: "That game is full." });
    expect(await joinWithFriendReviewed(await person({ adult: true }), game.id, (await friendly()).email)).toMatchObject({ ok: false, code: "GAME_PAIR_NO_ROOM" });
    expect(await acceptPlayerInvitation(friend, await tokenFor(friend.email))).toMatchObject({ ok: true, status: "accepted" });
    expect(await places(game.id)).toMatchObject({ spots: 2, joined: 2, held: 0 });
    // The booking's price and players are as sold.
    expect(await getDb().prepare("SELECT players FROM bookings WHERE id = ?").get(game.bookingId)).toMatchObject({ players: 3 });
  });
});

describe("releasing a friend's kept place", () => {
  it("passes it on when the friend says they cannot play, and tells the requester", async () => {
    const { game } = await hostGame({ spots: 2, waitlist: true });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    const waiting = await person({ adult: true });
    expect(await joinReviewed(waiting, game.id)).toMatchObject({ ok: true });
    expect(await statusOf(game.id, waiting.id)).toBe("waitlisted");
    expect(await declinePlayerInvitation(friend, await tokenFor(friend.email))).toEqual({ ok: true });
    // The place goes to whoever waited, held for them as any freed place is.
    expect(await statusOf(game.id, waiting.id)).toBe("offered");
    expect((await mailsTo(me.email)).some((m) => m.subject.startsWith("Your friend can't play"))).toBe(true);
    expect((await gameForViewer(game.id, me.id))?.mine?.friend).toMatchObject({ state: "ended" });
    // The link is spent.
    expect(await acceptPlayerInvitation(friend, await tokenFor(friend.email))).toMatchObject({ ok: false, code: "PLAYER_INVITATION_INVALID" });
  });

  it("passes it on when the requester withdraws the friend's invitation, or leaves", async () => {
    const { game } = await hostGame({ spots: 2, waitlist: true });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    const waiting = await person({ adult: true });
    await joinReviewed(waiting, game.id);
    const inv = (await invitationOf(game.id, me.id))!;
    expect(await withdrawEmailInvitation(me.id, game.id, inv.id)).toMatchObject({ ok: true, changed: true });
    expect(await statusOf(game.id, waiting.id)).toBe("offered");

    // Leaving ends a friend's invitation still out, and the place goes on.
    const second = await hostGame({ spots: 2, waitlist: true });
    const me2 = await person({ adult: true });
    const friend2 = await friendly();
    expect(await joinWithFriendReviewed(me2, second.game.id, friend2.email)).toMatchObject({ ok: true });
    const token = await tokenFor(friend2.email);
    expect(await leaveReviewed(me2.id, second.game.id)).toMatchObject({ ok: true });
    expect(await places(second.game.id)).toMatchObject({ joined: 0, held: 0 });
    expect(await acceptPlayerInvitation(friend2, token)).toMatchObject({ ok: false, code: "PLAYER_INVITATION_INVALID" });
  });

  it("passes it on once when it runs out", async () => {
    const { game } = await hostGame({ spots: 2, waitlist: true });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    const waiting = await person({ adult: true });
    await joinReviewed(waiting, game.id);
    await getDb().prepare("UPDATE player_invitations SET expires_at = datetime('now', '-1 minute') WHERE game_id = ? AND invited_by = ?").run(game.id, me.id);
    // No longer counted the moment it ran out, before anything tidies it up.
    expect(await places(game.id)).toMatchObject({ joined: 1, held: 0 });
    expect(await expireHolds()).toMatchObject({ friends: 1 });
    expect(await statusOf(game.id, waiting.id)).toBe("offered");
    expect(await expireHolds()).toMatchObject({ friends: 0 });
  });
});

describe("a pair where the host decides", () => {
  it("is one request: the friend's yes joins it, and the host's yes takes both in", async () => {
    const { host, game } = await hostGame({ spots: 3, autoAccept: false });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    expect(await statusOf(game.id, me.id)).toBe("requested");
    // A request holds no place, as any request: nothing is kept until the host says yes.
    expect(await places(game.id)).toMatchObject({ joined: 0, held: 0 });
    expect(await acceptPlayerInvitation(friend, await tokenFor(friend.email))).toMatchObject({ ok: true, status: "requested" });
    const players = (await myGames(host.id)).hosting.find((g) => g.id === game.id)!.players!;
    const lead = players.find((p) => p.userId === me.id)!;
    const theirs = players.find((p) => p.userId === friend.id)!;
    expect(theirs.pairOf).toBe(lead.id);
    // Accepting either accepts both.
    expect(await decide(host.id, theirs.id, "accept")).toMatchObject({ ok: true });
    expect(await statusOf(game.id, me.id)).toBe("accepted");
    expect(await statusOf(game.id, friend.id)).toBe("accepted");
  });

  it("takes both places or neither, and declining declines both and ends the friend's invitation", async () => {
    const { host, game } = await hostGame({ spots: 2, autoAccept: false });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    const token = await tokenFor(friend.email);
    // Somebody else asked and was let in first: one place left for a pair.
    const other = await person({ adult: true });
    await joinReviewed(other, game.id);
    const rowOf = async (userId: number) => ((await getDb().prepare("SELECT id FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, userId)) as { id: number }).id;
    expect(await decide(host.id, await rowOf(other.id), "accept")).toMatchObject({ ok: true });
    expect(await decide(host.id, await rowOf(me.id), "accept")).toEqual({ ok: false, error: PAIR_NO_ROOM_HOST });
    expect(await statusOf(game.id, me.id)).toBe("requested");
    expect(await decide(host.id, await rowOf(me.id), "decline")).toMatchObject({ ok: true });
    expect(await statusOf(game.id, me.id)).toBe("declined");
    expect(await acceptPlayerInvitation(friend, token)).toMatchObject({ ok: false, code: "PLAYER_INVITATION_INVALID" });
  });

  it("keeps the friend's place from the host's yes when the friend has not answered yet", async () => {
    const { host, game } = await hostGame({ spots: 2, autoAccept: false });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    const row = ((await getDb().prepare("SELECT id FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, me.id)) as { id: number }).id;
    expect(await decide(host.id, row, "accept")).toMatchObject({ ok: true });
    expect(await places(game.id)).toMatchObject({ joined: 1, held: 1 });
    // The game is full to everybody else, and the friend's yes takes the place kept.
    const late = await person({ adult: true });
    await joinReviewed(late, game.id);
    expect(await statusOf(game.id, late.id)).not.toBe("accepted");
    expect(await acceptPlayerInvitation(friend, await tokenFor(friend.email))).toMatchObject({ ok: true, status: "accepted" });
  });

  it("withdraws the pair's request for both when the requester withdraws, the friend told", async () => {
    const { game } = await hostGame({ spots: 3, autoAccept: false });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    expect(await acceptPlayerInvitation(friend, await tokenFor(friend.email))).toMatchObject({ ok: true, status: "requested" });
    expect(await leaveReviewed(me.id, game.id)).toMatchObject({ ok: true });
    expect(await statusOf(game.id, friend.id)).toBe("left");
    expect((await mailsTo(friend.email)).at(-1)?.subject).toMatch(/^Request withdrawn/);
  });
});

describe("the rules on who may play apply to the friend", () => {
  it("accepts a declared adult friend’s own consent without changing discovery preferences, but refuses blocked friends and releases their place", async () => {
    // Not opted in to invitations, and never come across the requester: a stranger to them here (ADR 0016).
    const a = await hostGame({ spots: 3 });
    const me = await person({ adult: true });
    const stranger = await person({ adult: true });
    expect(await joinWithFriendReviewed(me, a.game.id, stranger.email)).toMatchObject({ ok: true });
    const before = await getDb().prepare("SELECT discoverable, invitable FROM player_profiles WHERE user_id = ?").get(stranger.id);
    // Their own yes counts only at an address the account has confirmed (ADR 0119); until then it is kept for them.
    expect(await acceptPlayerInvitation(stranger, await tokenFor(stranger.email))).toMatchObject({ ok: false, code: "PLAYER_INVITATION_CONFIRM_EMAIL" });
    expect(await places(a.game.id)).toMatchObject({ joined: 1, held: 1 });
    await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(stranger.id);
    expect(await acceptPlayerInvitation(stranger, await tokenFor(stranger.email))).toMatchObject({ ok: true, status: "accepted" });
    expect(await getDb().prepare("SELECT discoverable, invitable FROM player_profiles WHERE user_id = ?").get(stranger.id)).toEqual(before);
    expect(await places(a.game.id)).toMatchObject({ joined: 2, held: 0 });

    // Blocked by the host.
    const c = await hostGame({ spots: 2, waitlist: true });
    const me3 = await person({ adult: true });
    const blocked = await friendly();
    await getDb().prepare("INSERT INTO player_blocks (blocker_id, blocked_id) VALUES (?, ?)").run(c.host.id, blocked.id);
    expect(await joinWithFriendReviewed(me3, c.game.id, blocked.email)).toMatchObject({ ok: true });
    const waiting = await person({ adult: true });
    await joinReviewed(waiting, c.game.id);
    const token = await tokenFor(blocked.email);
    expect(await acceptPlayerInvitation(waiting, token)).toMatchObject({ ok: false, code: "PLAYER_INVITATION_INVALID" });
    expect(await statusOf(c.game.id, waiting.id)).toBe("waitlisted");
    const refused = await Promise.all([acceptPlayerInvitation(blocked, token), acceptPlayerInvitation(blocked, token)]);
    for (const result of refused) expect(result).toMatchObject({ ok: false, code: "PLAYER_INVITATION_INVALID" });
    expect(await statusOf(c.game.id, waiting.id)).toBe("offered");
    expect(await statusOf(c.game.id, blocked.id)).toBeUndefined();
    expect((await gameForViewer(c.game.id, me3.id))?.mine?.friend).toMatchObject({ state: "ended" });
    expect(await places(c.game.id)).toMatchObject({ joined: 1, held: 1 });
  });

  it("lets a child join with somebody only through a community group both agreed to, and never into a game for adults", async () => {
    const { game } = await hostGame({ spots: 3 });
    const adultsOnly = await hostGame({ spots: 3, adultsOnly: true });
    const me = await person({ adult: true });
    const child = await person({ adult: false });
    expect(await joinWithFriendReviewed(me, game.id, child.email)).toMatchObject({ ok: true });
    // Refused, with what a child can do (ADR 0119), and the kept place passed on.
    expect(await acceptPlayerInvitation(child, await tokenFor(child.email))).toMatchObject({ ok: false, code: "PLAYER_INVITATION_UNDER_18" });
    expect(await places(game.id)).toMatchObject({ joined: 1, held: 0 });
    await leaveReviewed(me.id, game.id);

    const group = await createGroup(me.id, { name: "Juniors pair", sport });
    if (!group.ok) throw new Error(group.error);
    await joinGroup(child.id, group.group.id);
    const member = (await getDb().prepare("SELECT id FROM group_members WHERE group_id = ? AND user_id = ?").get(group.group.id, child.id)) as { id: number };
    expect(await decideMember(me.id, member.id, "accept")).toMatchObject({ ok: true });
    resetRateLimits();
    // An adults-only game: the group does not make a child an adult.
    expect(await joinWithFriendReviewed(me, adultsOnly.game.id, child.email)).toMatchObject({ ok: true });
    expect(await acceptPlayerInvitation(child, await tokenFor(child.email))).toMatchObject({ ok: false, code: "PLAYER_INVITATION_INVALID" });
    expect(await joinWithFriendReviewed(me, game.id, child.email)).toMatchObject({ ok: true });
    expect(await acceptPlayerInvitation(child, await tokenFor(child.email))).toMatchObject({ ok: true, status: "accepted" });
  });

  it("refuses a requester the game would refuse, before anything is sent", async () => {
    const { game } = await hostGame({ spots: 3 });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await blockPlayer(game.hostId, me.id, { related: true })).toMatchObject({ ok: true });
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: false });
    expect(await mailsTo(friend.email)).toEqual([]);
  });
});

describe("pair invitation expiry after a time change (B176)", () => {
  it("carries a live shortened hold to a later start, capped at the original 24 hours, and never revives expired holds", async () => {
    const { game } = await hostGame({ spots: 3 });
    const me = await person({ adult: true });
    const friend = await friendly();
    expect(await joinWithFriendReviewed(me, game.id, friend.email)).toMatchObject({ ok: true });
    const inv = (await invitationOf(game.id, me.id))!;
    const db = getDb();
    // Simulate the earlier start having shortened the original invitation deadline.
    await db.prepare("UPDATE player_invitations SET expires_at = datetime('now', '+10 minutes') WHERE id = ?").run(inv.id);
    await gameTimeChanged(game.id);
    expect(await db.prepare("SELECT expires_at = datetime(created_at, '+24 hours') AS full_window FROM player_invitations WHERE id = ?").get(inv.id)).toMatchObject({ full_window: true });
    await db.prepare("UPDATE player_invitations SET expires_at = datetime('now', '-1 minute') WHERE id = ?").run(inv.id);
    await gameTimeChanged(game.id);
    expect(await db.prepare("SELECT expires_at < datetime('now') AS expired FROM player_invitations WHERE id = ?").get(inv.id)).toMatchObject({ expired: true });
    expect(await acceptPlayerInvitation(friend, await tokenFor(friend.email))).toMatchObject({ ok: false, code: "PLAYER_INVITATION_INVALID" });
  });
});

describe("the request on the page", () => {
  it("joins with a friend through the game's own address, and the list counts the kept place as taken", async () => {
    const { game } = await hostGame({ spots: 3 });
    const me = await person({ adult: true });
    const friend = await friendly();
    const res = await gameRoute.POST(
      new NextRequest(`http://localhost/api/games/${game.id}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: me.cookie },
        body: JSON.stringify({ action: "joinWithFriend", email: friend.email }),
      }),
      { params: Promise.resolve({ id: String(game.id) }) }
    );
    expect(res.status).toBe(200);
    // One place free: found asking for one, not for two (docs/features/matchmaking.md#finding-open-games).
    const ids = async (minPlaces: number) => (await findGames({ minPlaces, venueIds: undefined, limit: 200 })).map((g) => g.id);
    expect(await ids(1)).toContain(game.id);
    expect(await ids(2)).not.toContain(game.id);
  });
});
