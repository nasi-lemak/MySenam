import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { joinReviewed, leaveReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb, transactionStats } from "../src/lib/db";
import { decide, gameForViewer, gamePlayers, INVITES_PER_DAY, inviteByEmail, invitesToday, myGames, openGame, setPlayerLevel } from "../src/lib/games";
import { createGroup, decideMember, groupView, inviteToGroup, joinGroup } from "../src/lib/groups";
import { acceptPlayerInvitation, openEmailInvitations } from "../src/lib/player-invitations";
import { blockPlayer } from "../src/lib/player-safety";
import { playerProfile, saveProfile } from "../src/lib/player-profiles";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import type { Sport } from "../src/lib/types";
import * as gameRoute from "../src/app/api/games/[id]/route";
import * as groupRoute from "../src/app/api/groups/[id]/route";
import * as acceptRoute from "../src/app/api/player-invitations/route";

/**
 * Inviting a player to an open game or a group by email says nothing about
 * the address: not whether an account holds it, whose it is or whether they
 * may be invited (the owner's decision of 27 October 2026;
 * docs/architecture/security.md#no-account-enumeration). The address is
 * emailed a single-use link; the host sees "invited (email)" until the
 * account signed in with that address accepts it, and the rules on who may be
 * invited (ADR 0016) are applied then.
 */

type Person = User & { cookie: string };
let n = 0;
let courtId: number;
let sport: Sport;
let slot = 0;

async function person(profile?: Record<string, unknown>): Promise<Person> {
  n++;
  const made = await registerUser({ name: `Invitee${n} Person`, email: `gi7-${n}@players.my`, phone: `01370${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (profile) {
    const saved = await saveProfile(made.user.id, profile);
    if (!saved.ok) throw new Error(saved.error);
  }
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function hostGame(over: Partial<Parameters<typeof openGame>[1]> = {}, by?: Person) {
  const host = by ?? (await person({ adult: true }));
  slot++;
  const made = await createBooking({
    courtId,
    date: addDays(todayISO(), 2 + (slot % 10)),
    hours: [8 + Math.floor(slot / 10)],
    name: host.name,
    phone: host.phone,
    userId: host.id,
  });
  if (!made.ok) throw new Error("booking");
  const opened = await openGame(host.id, { bookingCode: made.booking.code, spots: 3, level: null, share: 0, autoAccept: false, ...over });
  if (!opened.ok) throw new Error(opened.error);
  return { host, game: opened.game };
}

function req(url: string, method: string, cookie: string | null, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const inviteToGameRoute = (who: Person, gameId: number, email: string) =>
  gameRoute.POST(req(`http://localhost/api/games/${gameId}`, "POST", who.cookie, { action: "invite", email }), params(gameId));
const inviteToGroupRoute = (who: Person, groupId: number, email: string) =>
  groupRoute.POST(req(`http://localhost/api/groups/${groupId}`, "POST", who.cookie, { action: "invite", email }), params(groupId));
const accept = (who: Person | null, token: unknown) => acceptRoute.POST(req("http://localhost/api/player-invitations", "POST", who?.cookie ?? null, { token }));

/** The emails queued to this address. */
async function mailsTo(email: string) {
  return (await getDb()
    .prepare("SELECT id, subject, body, kind, venue_id FROM messages WHERE channel = 'email' AND lower(recipient) = lower(?) ORDER BY id")
    .all(email)) as { id: number; subject: string; body: string; kind: string; venue_id: number | null }[];
}

/** The token in the last invitation emailed to this address. */
async function tokenFor(email: string): Promise<string> {
  const match = /player-invitation\?token=([A-Za-z0-9_-]+)/.exec((await mailsTo(email)).at(-1)?.body ?? "");
  if (!match) throw new Error(`no invitation emailed to ${email}`);
  return match[1];
}

const statusOf = async (gameId: number, userId: number) =>
  ((await getDb().prepare("SELECT status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(gameId, userId)) as { status: string } | undefined)?.status;
const memberOf = async (groupId: number, userId: number) =>
  ((await getDb().prepare("SELECT status FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, userId)) as { status: string } | undefined)?.status;

beforeAll(async () => {
  const v = (await listVenues()).find((x) => x.courts.length > 0)!;
  courtId = v.courts[0].id;
  sport = ((await getDb().prepare("SELECT sport FROM courts WHERE id = ?").get(courtId)) as { sport: Sport }).sport;
});

beforeEach(() => resetRateLimits());

describe("email invitation payment review", () => {
  const review = (who: Person | null, token: unknown) => acceptRoute.POST(req("http://localhost/api/player-invitations", "POST", who?.cookie ?? null, { token, preview: true }));
  const acceptReviewed = (who: Person, token: string, termsVersion: string) => acceptRoute.POST(req("http://localhost/api/player-invitations", "POST", who.cookie, { token, termsVersion }));

  it("previews only for the intended recipient and does not use the invitation", async () => {
    const { host, game } = await hostGame({ share: 5, visibility: "private" });
    const intended = await person({ adult: true, invitable: true });
    const other = await person({ adult: true, invitable: true });
    expect((await inviteToGameRoute(host, game.id, intended.email)).status).toBe(200);
    const token = await tokenFor(intended.email);
    expect((await review(null, token)).status).toBe(401);
    const wrong = await review(other, token);
    const missing = await review(other, "x".repeat(32));
    expect(wrong.status).toBe(404);
    expect(await wrong.json()).toEqual(await missing.json());
    const valid = await review(intended, token);
    expect(valid.status).toBe(200);
    expect(valid.headers.get("cache-control")).toContain("no-store");
    const { preview } = await valid.json();
    expect(preview).toMatchObject({ kind: "game", share: 5, venue: game.venueName, version: expect.any(String) });
    expect(preview).not.toHaveProperty("bookingCode");
    expect(preview).not.toHaveProperty("players");
    expect(preview).not.toHaveProperty("hostId");
    expect(await statusOf(game.id, intended.id)).toBeUndefined();
    expect(await statusOf(game.id, other.id)).toBeUndefined();
    expect((await review(intended, token)).status).toBe(200);
  });

  it("requires review for paid invitations and rejects stale terms without spending the token", async () => {
    const { host, game } = await hostGame({ share: 5 });
    const intended = await person({ adult: true, invitable: true });
    expect((await inviteToGameRoute(host, game.id, intended.email)).status).toBe(200);
    const token = await tokenFor(intended.email);
    const first = (await (await review(intended, token)).json()).preview;
    expect(first.share).toBe(5);
    const unreviewed = await accept(intended, token);
    expect(unreviewed.status).toBe(409);
    expect(await unreviewed.json()).toMatchObject({ code: "GAME_INVITATION_TERMS_CHANGED" });
    await getDb().prepare("UPDATE open_games SET share = ? WHERE id = ?").run(6, game.id);
    const stale = await acceptReviewed(intended, token, first.version);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: "GAME_INVITATION_TERMS_CHANGED" });
    expect(await statusOf(game.id, intended.id)).toBeUndefined();
    const fresh = (await (await review(intended, token)).json()).preview;
    expect(fresh.share).toBe(6);
    expect(fresh.version).not.toBe(first.version);
    const result = await acceptReviewed(intended, token, fresh.version);
    expect(result.status).toBe(200);
    expect(await statusOf(game.id, intended.id)).toBe("accepted");
  });
});

describe("inviting to a game by email", () => {
  it("answers the same, does the same work and queues the same email whether or not an account holds the address", async () => {
    const { host, game } = await hostGame({ spots: 10 });
    const willing = await person({ adult: true, invitable: true });
    const stranger = await person({ adult: true });
    const minor = await person({ adult: false });
    const nobody = "nobody-gi7@nowhere.my";

    const answers: { status: number; body: unknown; keys: string[] }[] = [];
    const statements: number[] = [];
    for (const email of [willing.email, stranger.email, minor.email, nobody]) {
      const before = transactionStats().queries;
      const res = await inviteToGameRoute(host, game.id, email);
      statements.push(transactionStats().queries - before);
      const body = (await res.json()) as { game: Record<string, unknown> };
      answers.push({ status: res.status, body, keys: Object.keys(body.game).sort() });
    }
    // The same status, keys and body for every address, but for the count of invitations already out, which nobody sees.
    for (const a of answers) {
      expect(a.status).toBe(200);
      expect(a.keys).toEqual(answers[0].keys);
      expect(a.body).toEqual(answers[0].body);
    }
    // The same statements run for an account that may be invited, one that may not, a minor, and no account.
    expect(new Set(statements).size).toBe(1);
    // Nobody is put in the game by an address; each address is sent the same email, belonging to no venue.
    for (const u of [willing, stranger, minor]) expect(await statusOf(game.id, u.id)).toBeUndefined();
    const mails = await Promise.all([willing.email, stranger.email, minor.email, nobody].map(mailsTo));
    for (const m of mails) {
      expect(m).toHaveLength(1);
      expect(m[0]).toMatchObject({ kind: "account_email", venue_id: null, subject: mails[0][0].subject });
      expect(m[0].body.replace(/token=[A-Za-z0-9_-]+/, "")).toBe(mails[0][0].body.replace(/token=[A-Za-z0-9_-]+/, ""));
      // Written from what the host gave and the game, never from whoever holds the address.
      for (const u of [willing, stranger, minor]) expect(m[0].body).not.toContain(u.name.split(" ")[0]);
    }
    // Only a hash of the link is kept.
    const token = await tokenFor(nobody);
    const kept = (await getDb().prepare("SELECT token_hash, email_hash FROM player_invitations WHERE game_id = ?").all(game.id)) as { token_hash: string; email_hash: string }[];
    expect(kept).toHaveLength(4);
    expect(JSON.stringify(kept)).not.toContain(token);
    expect(JSON.stringify(kept)).not.toContain("nowhere.my");
  });

  it("shows the host 'invited (email)' and nobody's name until the invitation is accepted", async () => {
    const { host, game } = await hostGame();
    const willing = await person({ adult: true, invitable: true });
    await inviteByEmail(host.id, game.id, willing.email);
    await inviteByEmail(host.id, game.id, "nobody-host-view@nowhere.my");

    const view = (await gameForViewer(game.id, host.id))!;
    expect(view.players).toEqual([]);
    expect(view.emailInvites).toHaveLength(2);
    expect(Object.keys(view.emailInvites![0]).sort()).toEqual(["expiresAt", "id"]);
    const seen = JSON.stringify(view);
    expect(seen).not.toContain(willing.name.split(" ")[0]);
    expect(seen).not.toContain(`"userId":${willing.id}`);
    expect((await myGames(host.id)).hosting.find((g) => g.id === game.id)?.emailInvites).toHaveLength(2);
    // The route the host's page reads says no more.
    const res = await gameRoute.GET(req(`http://localhost/api/games/${game.id}`, "GET", host.cookie), params(game.id));
    expect(JSON.stringify(await res.json())).not.toContain(willing.name.split(" ")[0]);

    // Accepted, signed in with that address: now they are in the game, under their own name.
    const res2 = await accept(willing, await tokenFor(willing.email));
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ kind: "game", gameId: game.id, status: "accepted" });
    const after = (await gameForViewer(game.id, host.id))!;
    expect(after.players).toEqual([expect.objectContaining({ userId: willing.id, status: "accepted", invited: true })]);
    expect(after.emailInvites).toHaveLength(1);
  });

  it("counts every one sent against the daily limit, whoever holds the address, and an accepted one once", async () => {
    const { host, game } = await hostGame({ spots: 10 });
    const willing = await person({ adult: true, invitable: true });
    expect(await invitesToday(host.id)).toBe(0);
    await inviteByEmail(host.id, game.id, "nobody-count-1@nowhere.my");
    expect(await invitesToday(host.id)).toBe(1);
    await inviteByEmail(host.id, game.id, willing.email);
    expect(await invitesToday(host.id)).toBe(2);
    expect((await accept(willing, await tokenFor(willing.email))).status).toBe(200);
    expect(await invitesToday(host.id)).toBe(2);

    // At the limit, the next address is refused the same way, whoever holds it.
    await getDb()
      .prepare(
        `INSERT INTO player_invitations (game_id, invited_by, token_hash, email_hash, expires_at)
         SELECT ?, ?, 'filler-' || g, 'filler-' || g, datetime('now', '+1 day') FROM generate_series(1, ?) AS g`
      )
      .run(game.id, host.id, INVITES_PER_DAY - 2);
    const other = await person({ adult: true, invitable: true });
    const a = await inviteToGameRoute(host, game.id, other.email);
    const b = await inviteToGameRoute(host, game.id, "nobody-count-2@nowhere.my");
    expect(a.status).toBe(429);
    expect(b.status).toBe(429);
    expect(await a.json()).toEqual(await b.json());
    expect(await mailsTo(other.email)).toHaveLength(0);
  });

  it("refuses only what is about the inviter, the game or what was typed", async () => {
    const { host, game } = await hostGame();
    expect(await inviteByEmail(host.id, game.id, "not an address")).toMatchObject({ ok: false, status: 400, code: "INVITE_EMAIL_INVALID" });
    expect(await inviteByEmail(host.id, game.id, host.email.toUpperCase())).toMatchObject({ ok: false, status: 400, code: "INVITE_EMAIL_SELF" });
    const outsider = await person({ adult: true });
    expect(await inviteByEmail(outsider.id, game.id, "x-gi7@nowhere.my")).toMatchObject({ ok: false, status: 404 });
    // A private game: only its host invites.
    const { host: privateHost, game: secret } = await hostGame({ visibility: "private", autoAccept: true });
    const inside = await person({ adult: true, invitable: true });
    await inviteByEmail(privateHost.id, secret.id, inside.email);
    await accept(inside, await tokenFor(inside.email));
    expect(await inviteByEmail(inside.id, secret.id, "y-gi7@nowhere.my")).toMatchObject({ ok: false, status: 403 });
  });

  it("is spent once, works only for the account with that address, runs out, and is replaced by inviting again", async () => {
    const { host, game } = await hostGame({ spots: 4 });
    const willing = await person({ adult: true, invitable: true });
    const other = await person({ adult: true, invitable: true });

    await inviteByEmail(host.id, game.id, willing.email);
    const first = await tokenFor(willing.email);
    await inviteByEmail(host.id, game.id, willing.email.toUpperCase());
    const second = await tokenFor(willing.email);
    expect(second).not.toBe(first);

    const invalid = { error: expect.any(String), code: "PLAYER_INVITATION_INVALID" };
    // Replaced; another account's; made up: all the same answer.
    const replaced = await accept(willing, first);
    const notTheirs = await accept(other, second);
    const madeUp = await accept(willing, "x".repeat(32));
    for (const r of [replaced, notTheirs, madeUp]) expect(r.status).toBe(404);
    const bodies = await Promise.all([replaced, notTheirs, madeUp].map((r) => r.json()));
    for (const b of bodies) expect(b).toMatchObject(invalid);
    expect(bodies[1]).toEqual(bodies[2]);
    expect(await statusOf(game.id, other.id)).toBeUndefined();

    // The right account, once.
    expect((await accept(willing, second)).status).toBe(200);
    expect(await statusOf(game.id, willing.id)).toBe("accepted");
    expect((await accept(willing, second)).status).toBe(404);

    // Run out.
    const late = await person({ adult: true, invitable: true });
    await inviteByEmail(host.id, game.id, late.email);
    await getDb().prepare("UPDATE player_invitations SET expires_at = datetime('now', '-1 minutes') WHERE used_at IS NULL AND cancelled_at IS NULL AND game_id = ?").run(game.id);
    expect((await accept(late, await tokenFor(late.email))).status).toBe(404);
    expect(await gameForViewer(game.id, host.id)).toMatchObject({ emailInvites: [] });

    // Signed out: asked to sign in, and nothing is spent.
    const fresh = await person({ adult: true, invitable: true });
    await inviteByEmail(host.id, game.id, fresh.email);
    expect((await accept(null, await tokenFor(fresh.email))).status).toBe(401);
    expect((await accept(fresh, await tokenFor(fresh.email))).status).toBe(200);
  });

  it("leads to its own game only, and is not a way into a group", async () => {
    const { host, game } = await hostGame();
    const { game: otherGame } = await hostGame();
    const willing = await person({ adult: true, invitable: true });
    await inviteByEmail(host.id, game.id, willing.email);
    expect(await acceptPlayerInvitation(willing, await tokenFor(willing.email))).toMatchObject({ ok: true, kind: "game", gameId: game.id });
    expect(await statusOf(otherGame.id, willing.id)).toBeUndefined();
    expect(await getDb().prepare("SELECT 1 FROM group_members WHERE user_id = ?").get(willing.id)).toBeUndefined();
  });

  it("applies the rules on who may be invited when it is accepted, and says what the invitee can do (ADR 0119)", async () => {
    const { host, game } = await hostGame({ spots: 6 });
    // An address the account never confirmed: the invitation is not taken as agreement (ADR 0119).
    const stranger = await person({ adult: true });
    const minor = await person({ adult: false });
    const unsaid = await person();
    const nope = await accept(stranger, "y".repeat(32));
    const nopeBody = await nope.json();
    for (const [who, status, code] of [
      [stranger, 403, "PLAYER_INVITATION_CONFIRM_EMAIL"],
      [minor, 403, "PLAYER_INVITATION_UNDER_18"],
      [unsaid, 409, "PLAYER_INVITATION_AGE"],
    ] as const) {
      await inviteByEmail(host.id, game.id, who.email);
      const res = await accept(who, await tokenFor(who.email));
      expect(res.status).toBe(status);
      expect(await res.json()).toMatchObject({ code });
      expect(await statusOf(game.id, who.id)).toBeUndefined();
    }

    // Somebody the host has come across here is a declared adult the host may invite.
    const known = await person({ adult: true });
    await joinReviewed(known, game.id);
    await decide(host.id, (await gamePlayers(game.id)).find((p) => p.userId === known.id)!.id, "accept");
    const { game: next } = await hostGame({ spots: 4 }, host);
    await inviteByEmail(host.id, next.id, known.email);
    expect(await accept(known, await tokenFor(known.email)).then((r) => r.json())).toEqual({ kind: "game", gameId: next.id, status: "accepted" });

    // Blocked: refused the same way.
    expect(await blockPlayer(known.id, host.id)).toMatchObject({ ok: true });
    const { game: third } = await hostGame({}, host);
    await inviteByEmail(host.id, third.id, known.email);
    expect(await accept(known, await tokenFor(known.email)).then((r) => r.json())).toEqual(nopeBody);

    // A minor, only through a community group both are in.
    const group = await createGroup(host.id, { name: "Juniors gi7", sport });
    if (!group.ok) throw new Error(group.error);
    await joinGroup(minor.id, group.group.id);
    const row = (await getDb().prepare("SELECT id FROM group_members WHERE group_id = ? AND user_id = ?").get(group.group.id, minor.id)) as { id: number };
    await decideMember(host.id, row.id, "accept");
    await inviteByEmail(host.id, game.id, minor.email);
    expect(await accept(minor, await tokenFor(minor.email)).then((r) => r.json())).toEqual({ kind: "game", gameId: game.id, status: "accepted" });

    // An adults-only game: a declared adult only, refused the same way otherwise.
    const { game: adults } = await hostGame({ adultsOnly: true }, host);
    await inviteByEmail(host.id, adults.id, minor.email);
    expect(await accept(minor, await tokenFor(minor.email)).then((r) => r.json())).toEqual(nopeBody);
  });

  it("from a player in the game is still a request where the host decides", async () => {
    const { host, game } = await hostGame({ spots: 4, autoAccept: false });
    const inside = await person({ adult: true });
    await setPlayerLevel(inside.id, sport, "intermediate");
    await joinReviewed(inside, game.id);
    await decide(host.id, (await gamePlayers(game.id))[0].id, "accept");
    const friend = await person({ adult: true, invitable: true });
    expect(await inviteByEmail(inside.id, game.id, friend.email)).toMatchObject({ ok: true });
    expect(await accept(friend, await tokenFor(friend.email)).then((r) => r.json())).toEqual({ kind: "game", gameId: game.id, status: "requested" });
  });

  it("is not spent when the game is full, and takes a place freed later", async () => {
    const { host, game } = await hostGame({ spots: 1, autoAccept: true });
    const willing = await person({ adult: true, invitable: true });
    await inviteByEmail(host.id, game.id, willing.email);
    const token = await tokenFor(willing.email);
    const first = await person({ adult: true });
    await joinReviewed(first, game.id);
    const full = await accept(willing, token);
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({ error: "That game is full." });
    await leaveReviewed(first.id, game.id);
    expect(await accept(willing, token).then((r) => r.json())).toEqual({ kind: "game", gameId: game.id, status: "accepted" });
  });

  it("lets only one of two invitees have the last place, under the game's lock", async () => {
    for (const waitlist of [false, true]) {
      const { host, game } = await hostGame({ spots: 1, autoAccept: false, waitlist });
      const people = await Promise.all([person({ adult: true, invitable: true }), person({ adult: true, invitable: true }), person({ adult: true, invitable: true })]);
      for (const p of people) await inviteByEmail(host.id, game.id, p.email);
      const tokens = await Promise.all(people.map((p) => tokenFor(p.email)));
      const results = await Promise.all(people.map((p, i) => acceptPlayerInvitation(p, tokens[i])));
      const statuses = await Promise.all(people.map((p) => statusOf(game.id, p.id)));
      expect(statuses.filter((s) => s === "accepted")).toHaveLength(1);
      expect(results.filter((r) => r.ok && r.kind === "game" && r.status === "accepted")).toHaveLength(1);
      if (waitlist) expect(statuses.filter((s) => s === "waitlisted")).toHaveLength(2);
      else {
        expect(results.filter((r) => !r.ok && r.error === "That game is full.")).toHaveLength(2);
        expect(statuses.filter((s) => s === undefined)).toHaveLength(2);
      }
      const counted = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM open_game_players WHERE game_id = ?").get(game.id)) as { n: number };
      expect(counted.n).toBe(waitlist ? 3 : 1);
    }
  });
});

describe("inviting to a group by email", () => {
  it("answers the same and queues the same email whatever the address, and shows the organiser no name", async () => {
    const organiser = await person({ adult: true });
    const made = await createGroup(organiser.id, { name: "Futsal gi7", sport, privacy: "private" });
    if (!made.ok) throw new Error(made.error);
    const id = made.group.id;
    const willing = await person({ adult: true, invitable: true });
    const stranger = await person({ adult: true });
    const minor = await person({ adult: false });

    const answers: { status: number; body: { group: Record<string, unknown> } }[] = [];
    const statements: number[] = [];
    for (const email of [willing.email, stranger.email, minor.email, "nobody-group@nowhere.my"]) {
      const before = transactionStats().queries;
      const res = await inviteToGroupRoute(organiser, id, email);
      statements.push(transactionStats().queries - before);
      answers.push({ status: res.status, body: (await res.json()) as { group: Record<string, unknown> } });
    }
    for (const a of answers) {
      expect(a.status).toBe(200);
      expect(Object.keys(a.body.group).sort()).toEqual(Object.keys(answers[0].body.group).sort());
      expect(a.body.group.roster).toEqual(answers[0].body.group.roster);
    }
    // One more "invited (email)" each time, and nothing else differs.
    expect(answers.map((a) => (a.body.group.emailInvites as unknown[]).length)).toEqual([1, 2, 3, 4]);
    expect(new Set(statements).size).toBe(1);
    for (const u of [willing, stranger, minor]) {
      expect(await memberOf(id, u.id)).toBeUndefined();
      expect(await mailsTo(u.email)).toHaveLength(1);
      expect(JSON.stringify(answers.at(-1)!.body)).not.toContain(u.name.split(" ")[0]);
    }
    expect((await mailsTo("nobody-group@nowhere.my"))[0]).toMatchObject({ kind: "account_email", venue_id: null });
    // A private group is not seen by those invited by email, until they accept.
    expect(await groupView(id, willing.id)).toBeNull();
  });

  it("makes a declared adult who opted in a member on accepting, and tells anybody else what they can do", async () => {
    const organiser = await person({ adult: true });
    const made = await createGroup(organiser.id, { name: "Wednesday gi7", sport, capacity: 3 });
    if (!made.ok) throw new Error(made.error);
    const id = made.group.id;
    const willing = await person({ adult: true, invitable: true });
    const stranger = await person({ adult: true });
    const minor = await person({ adult: false, invitable: false });
    for (const [who, code] of [[stranger, "PLAYER_INVITATION_CONFIRM_EMAIL"], [minor, "PLAYER_INVITATION_UNDER_18"]] as const) {
      await inviteToGroup(organiser.id, id, who.email);
      const res = await accept(who, await tokenFor(who.email));
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code });
      expect(await memberOf(id, who.id)).toBeUndefined();
    }
    expect(await invitesToday(organiser.id)).toBe(2);
    await inviteToGroup(organiser.id, id, willing.email);
    const token = await tokenFor(willing.email);
    expect(await accept(willing, token).then((r) => r.json())).toEqual({ kind: "group", groupId: id, name: "Wednesday gi7" });
    expect(await memberOf(id, willing.id)).toBe("member");
    expect((await accept(willing, token)).status).toBe(404);
    expect(await invitesToday(organiser.id)).toBe(3);
    // Now on the roster by first name, as members are.
    expect((await groupView(id, organiser.id))?.roster?.map((r) => r.userId)).toContain(willing.id);
    expect((await groupView(id, organiser.id))?.emailInvites).toHaveLength(2);
  });

  it("shows the organiser the address they typed, sealed at rest, to nobody else, and forgets it once accepted (B298)", async () => {
    const organiser = await person({ adult: true });
    const made = await createGroup(organiser.id, { name: "Address gi7", sport, capacity: 5 });
    if (!made.ok) throw new Error(made.error);
    const id = made.group.id;
    const willing = await person({ adult: true, invitable: true });
    await inviteToGroup(organiser.id, id, willing.email);
    await inviteToGroup(organiser.id, id, "Typo-Address@nowhere.my");
    const view = (await groupView(id, organiser.id))!;
    expect(view.emailInvites?.map((x) => x.address)).toEqual([willing.email, "Typo-Address@nowhere.my"]);
    // The route the organiser's page reads carries it; nothing else about who holds the address.
    const res = await groupRoute.GET(req(`http://localhost/api/groups/${id}`, "GET", organiser.cookie), params(id));
    const seen = JSON.stringify(await res.json());
    expect(seen).toContain("Typo-Address@nowhere.my");
    expect(seen).not.toContain(willing.name.split(" ")[0]);
    // Anybody else asking for the same list gets no address.
    expect((await openEmailInvitations({ groupId: id }, willing.id)).every((x) => x.address === undefined)).toBe(true);
    expect((await openEmailInvitations({ groupId: id })).every((x) => x.address === undefined)).toBe(true);
    const kept = JSON.stringify(await getDb().prepare("SELECT * FROM player_invitations WHERE group_id = ?").all(id));
    expect(kept.toLowerCase()).not.toContain("nowhere.my");
    expect(kept).not.toContain(willing.email);
    // Accepted: the member is on the roster under their name, and the address is no longer kept.
    expect((await accept(willing, await tokenFor(willing.email))).status).toBe(200);
    const used = (await getDb().prepare("SELECT address_sealed FROM player_invitations WHERE group_id = ? AND used_at IS NOT NULL").get(id)) as { address_sealed: string | null };
    expect(used.address_sealed).toBeNull();
    expect((await groupView(id, organiser.id))?.emailInvites?.map((x) => x.address)).toEqual(["Typo-Address@nowhere.my"]);
  });

  it("is not spent on a full group", async () => {
    const organiser = await person({ adult: true });
    const made = await createGroup(organiser.id, { name: "Pair gi7", sport, capacity: 2 });
    if (!made.ok) throw new Error(made.error);
    const id = made.group.id;
    const a = await person({ adult: true, invitable: true });
    const b = await person({ adult: true, invitable: true });
    await inviteToGroup(organiser.id, id, a.email);
    await inviteToGroup(organiser.id, id, b.email);
    expect((await accept(a, await tokenFor(a.email))).status).toBe(200);
    const full = await accept(b, await tokenFor(b.email));
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({ error: "That group is full." });
    expect(await memberOf(id, b.id)).toBeUndefined();
    expect((await groupView(id, organiser.id))?.emailInvites).toHaveLength(1);
  });
});

/**
 * ADR 0119: an invitation emailed to the account's own confirmed address, accepted by its holder, is their agreement
 * with that one sender for that one game or group: no "Let any host invite me" needed, nothing about it changed, and
 * nobody else's link works. A player who has not said their age is asked for it; one under 18 is still invited only
 * through a group both sides agreed to.
 */
describe("accepting an invitation sent to your own address", () => {
  const review = (who: Person, token: string) => acceptRoute.POST(req("http://localhost/api/player-invitations", "POST", who.cookie, { token, preview: true }));
  const confirm = async (who: Person) => {
    await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(who.id);
    return who;
  };
  const settings = async (who: Person) => {
    const p = await playerProfile(who.id);
    return { adult: p.adult, invitable: p.invitable, discoverable: p.discoverable };
  };

  it("lets a declared adult with a confirmed address accept a stranger's game invitation, changing none of their settings", async () => {
    const { host, game } = await hostGame({ spots: 4 });
    const friend = await confirm(await person({ adult: true }));
    await inviteByEmail(host.id, game.id, friend.email);
    const token = await tokenFor(friend.email);
    expect((await review(friend, token)).status).toBe(200);
    expect(await accept(friend, token).then((r) => r.json())).toEqual({ kind: "game", gameId: game.id, status: "accepted" });
    expect(await statusOf(game.id, friend.id)).toBe("accepted");
    // Not made invitable or findable by anybody: the setting is as it was.
    expect(await settings(friend)).toEqual({ adult: true, invitable: false, discoverable: false });
  });

  it("counts as agreement only with a sender who is a declared adult: a child's or an undeclared sender's link gets the one answer (B175)", async () => {
    for (const sender of [await person({ adult: false }), await person()]) {
      const made = await createGroup(sender.id, { name: `Sender gi7 ${sender.id}`, sport, privacy: "private" });
      if (!made.ok) continue;
      const friend = await confirm(await person({ adult: true }));
      await inviteToGroup(sender.id, made.group.id, friend.email);
      const token = await tokenFor(friend.email);
      const refused = await accept(friend, token);
      expect(refused.status).toBe(404);
      expect(await memberOf(made.group.id, friend.id)).not.toBe("member");
    }
  });

  it("does the same for a group's invitation", async () => {
    const organiser = await person({ adult: true });
    const made = await createGroup(organiser.id, { name: "Own address gi7", sport, privacy: "private" });
    if (!made.ok) throw new Error(made.error);
    const friend = await confirm(await person({ adult: true }));
    await inviteToGroup(organiser.id, made.group.id, friend.email);
    const token = await tokenFor(friend.email);
    expect(await review(friend, token).then((r) => r.json())).toEqual({ preview: { kind: "group" } });
    expect(await accept(friend, token).then((r) => r.json())).toMatchObject({ kind: "group", groupId: made.group.id });
    expect(await memberOf(made.group.id, friend.id)).toBe("member");
    expect(await settings(friend)).toEqual({ adult: true, invitable: false, discoverable: false });
  });

  it("refuses somebody else's link in the same words as now, and leaves it for its own address", async () => {
    const { host, game } = await hostGame({ spots: 4 });
    const intended = await confirm(await person({ adult: true }));
    const other = await confirm(await person({ adult: true, invitable: true }));
    const nopeBody = await (await accept(other, "q".repeat(32))).json();
    await inviteByEmail(host.id, game.id, intended.email);
    const token = await tokenFor(intended.email);
    for (const res of [await review(other, token), await accept(other, token)]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual(nopeBody);
    }
    expect(nopeBody).toMatchObject({ code: "PLAYER_INVITATION_INVALID" });
    expect(await statusOf(game.id, other.id)).toBeUndefined();
    expect(await accept(intended, token).then((r) => r.json())).toMatchObject({ kind: "game", status: "accepted" });
  });

  it("answers a block as it answers no invitation at all", async () => {
    const { host, game } = await hostGame({ spots: 4 });
    const friend = await confirm(await person({ adult: true }));
    const nopeBody = await (await accept(friend, "w".repeat(32))).json();
    expect(await blockPlayer(friend.id, host.id, { related: true })).toMatchObject({ ok: true });
    await inviteByEmail(host.id, game.id, friend.email);
    const res = await accept(friend, await tokenFor(friend.email));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(nopeBody);
  });

  it("asks a player who has not said their age for it, records it as declared, then lets them accept", async () => {
    const { host, game } = await hostGame({ spots: 4 });
    const friend = await confirm(await person());
    await inviteByEmail(host.id, game.id, friend.email);
    const token = await tokenFor(friend.email);
    const asked = await review(friend, token);
    expect(asked.status).toBe(409);
    expect(await asked.json()).toMatchObject({ code: "PLAYER_INVITATION_AGE" });
    // The invitation is kept for after the answer.
    expect((await accept(friend, token)).status).toBe(409);
    expect(await saveProfile(friend.id, { adult: true })).toMatchObject({ ok: true });
    expect((await review(friend, token)).status).toBe(200);
    expect(await accept(friend, token).then((r) => r.json())).toMatchObject({ kind: "game", status: "accepted" });
    expect(await settings(friend)).toEqual({ adult: true, invitable: false, discoverable: false });
  });

  it("still refuses a declared minor outside a group, and says how they can be invited", async () => {
    const { host, game } = await hostGame({ spots: 4 });
    const minor = await confirm(await person({ adult: false }));
    await inviteByEmail(host.id, game.id, minor.email);
    const token = await tokenFor(minor.email);
    for (const res of [await review(minor, token), await accept(minor, token)]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "PLAYER_INVITATION_UNDER_18", error: expect.stringContaining("community group") });
    }
    expect(await statusOf(game.id, minor.id)).toBeUndefined();
    const organiser = await person({ adult: true });
    const made = await createGroup(organiser.id, { name: "Minor gi7", sport, privacy: "private" });
    if (!made.ok) throw new Error(made.error);
    await inviteToGroup(organiser.id, made.group.id, minor.email);
    expect(await accept(minor, await tokenFor(minor.email)).then((r) => r.json())).toMatchObject({ code: "PLAYER_INVITATION_UNDER_18" });
    expect(await memberOf(made.group.id, minor.id)).toBeUndefined();
  });

  it("asks an unconfirmed address to be confirmed, keeping the invitation", async () => {
    const { host, game } = await hostGame({ spots: 4 });
    const friend = await person({ adult: true });
    await inviteByEmail(host.id, game.id, friend.email);
    const token = await tokenFor(friend.email);
    expect(await accept(friend, token).then((r) => r.json())).toMatchObject({ code: "PLAYER_INVITATION_CONFIRM_EMAIL" });
    await confirm(friend);
    expect(await accept(friend, token).then((r) => r.json())).toMatchObject({ kind: "game", status: "accepted" });
  });
});
