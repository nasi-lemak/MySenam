import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { joinReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

import type { MyMatch } from "../src/lib/my-matches";

// Competitions come from `myMatches`, which has its own tests (tests/my-matches.test.ts); here only how they are read.
let matches: MyMatch[] = [];
vi.mock("../src/lib/my-matches", () => ({ myMatches: vi.fn(async () => matches) }));

import { createAdmin, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { guardianEntrant, isEntrantRefusal } from "../src/lib/competition-entrants";
import { getDb } from "../src/lib/db";
import { openGame } from "../src/lib/games";
import { hostMove, keepPlace, staffMove } from "../src/lib/game-moves";
import { createLadder, join as joinLadder } from "../src/lib/ladders";
import { createLeague, join as joinLeague, startSeason } from "../src/lib/leagues";
import { addManaged } from "../src/lib/managed-people";
import { saveProfile } from "../src/lib/player-profiles";
import { createTournament, enter, enterAs, withdraw, type TournamentInput } from "../src/lib/tournaments";
import { acceptInvitation, createInviteLink, createTeam, teamView } from "../src/lib/teams";
import { createTeamLeague, enterTeam } from "../src/lib/team-leagues";
import { closeGroup, createGroup, joinGroup } from "../src/lib/groups";
import { myMatches } from "../src/lib/my-matches";
import { myCompetitions, PLAY_DASHBOARD_MAX, playDashboard } from "../src/lib/play-dashboard";
import { blockPlayer } from "../src/lib/player-safety";
import { createBooking, createCourt, createVenue, listVenues, rescheduleOptions } from "../src/lib/store";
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

async function adult(name: string): Promise<User> {
  const u = await player(name);
  await saveProfile(u.id, { adult: true });
  return u;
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
    expect(await playDashboard(someone.id)).toEqual({ items: [], more: false, waiting: [], competitions: [], hasMatches: false });
    expect(myMatches).toHaveBeenCalledWith(someone.id);
  });

  it("shows a host the next game and people asking to join it, naming nobody", async () => {
    const host = await player("Host");
    const asker = await player("Asker");
    const { game, booking } = await hostGame(host);
    const asked = await joinReviewed(asker, game.id);
    expect(asked.ok).toBe(true);
    const { items } = await playDashboard(host.id);
    expect(items.map((i) => [i.kind, i.attention, i.link, i.date])).toEqual([
      ["join_requests", true, `/games/mine?game=${game.id}`, booking.date],
      ["next_game", false, `/games/mine?game=${game.id}`, booking.date],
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
    const { items, more, waiting, hasMatches } = await playDashboard(me.id);
    expect(more).toBe(false);
    expect(hasMatches).toBe(true);
    // A deadline is a day to answer "by" (an instant on the venue's clock: 10:00 UTC is 6 PM in Kuala Lumpur); a match's own day is when it is played.
    expect(items.map((i) => [i.kind, i.date, i.dueDate, i.dueMin])).toEqual([
      ["result_to_report", todayISO(), null, null],
      ["result_to_confirm", null, addDays(todayISO(), 1), null],
      ["challenge_to_answer", null, addDays(todayISO(), 2), 18 * 60],
      ["match_to_arrange", null, addDays(todayISO(), 5), null],
      ["next_match", day, null, null],
      ["next_fixture", addDays(day, 2), null, null],
    ]);
    expect(items[1]).toMatchObject({ forName: "Mia", link: "/ladders/1#league-3", vars: { event: "Club Ladder", venue: "Hall" } });
    // A result they reported, for the other side to confirm, is what they wait on, apart.
    expect(waiting.map((i) => [i.kind, i.link, i.attention])).toEqual([["result_waiting", "/ladders/1#ladder-9", false]]);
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

describe("changes of time to answer", () => {
  /** A game with one player in it, and a later start the same day its court is free. */
  async function gameAndLater() {
    const host = await player("Host");
    const guest = await player("Guest");
    const { game, booking } = await hostGame(host);
    await place(game.id, guest.id, "accepted", null, null);
    const later = (await rescheduleOptions(booking.code, booking.date)).filter((o) => o.courtId === courtId && o.startMin >= booking.startMin + 120);
    if (later.length === 0) throw new Error("no free time");
    return { host, guest, game, booking, start: later[0].startMin };
  }

  it("asks a player about the host's new time, by when the hold runs out; gone once they keep their place", async () => {
    const { host, guest, game, booking, start } = await gameAndLater();
    expect(await hostMove(host.id, game.id, { date: booking.date, start })).toMatchObject({ ok: true, outcome: "proposal" });
    const move = (await playDashboard(guest.id)).items.find((i) => i.kind === "game_move")!;
    expect(move).toMatchObject({ attention: true, link: `/games?game=${game.id}`, date: booking.date, newTime: { date: booking.date, startMin: start } });
    expect(move.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(move.dueMin).toEqual(expect.any(Number));
    // The host is not asked.
    expect((await playDashboard(host.id)).items.some((i) => i.kind === "game_move")).toBe(false);
    expect((await keepPlace(guest.id, game.id)).ok).toBe(true);
    expect((await playDashboard(guest.id)).items.some((i) => i.kind === "game_move")).toBe(false);
  });

  it("asks a player to confirm the venue's change by the game's start; gone once they do", async () => {
    await ensureBootstrapAdmin();
    const { guest, game, booking, start } = await gameAndLater();
    const manager = await createAdmin({ name: "Mgr", email: `mgr${n}@play.my`, password: "manager-password-1", venueId: (await listVenues())[0].id, role: "manager" });
    if (!manager.ok) throw new Error(manager.error);
    expect(await staffMove({ id: manager.admin.id, role: "manager" }, booking.code, { date: booking.date, start, courtId }, "Lights out")).toMatchObject({ ok: true, outcome: "venue" });
    const change = (await playDashboard(guest.id)).items.find((i) => i.kind === "venue_change")!;
    expect(change).toMatchObject({ attention: true, link: `/games?game=${game.id}`, date: booking.date, startMin: start, dueDate: booking.date, dueMin: start });
    expect((await keepPlace(guest.id, game.id)).ok).toBe(true);
    expect((await playDashboard(guest.id)).items.some((i) => i.kind === "venue_change")).toBe(false);
  });
});

describe("waiting on others", () => {
  it("keeps their own asking apart from what needs them, and the share owed for their next game until it is paid", async () => {
    const host = await player("Host");
    const guest = await player("Guest");
    const asked = await hostGame(host);
    const playing = await hostGame(host);
    expect((await joinReviewed(guest, asked.game.id)).ok).toBe(true);
    await place(playing.game.id, guest.id, "accepted", null, null);
    const { items, waiting } = await playDashboard(guest.id);
    expect(items.map((i) => i.kind)).toEqual(["next_game"]);
    expect(waiting.map((i) => [i.kind, i.link])).toEqual(
      expect.arrayContaining([
        ["game_asked", `/games?game=${asked.game.id}`],
        ["share_owed", `/games?game=${playing.game.id}`],
      ])
    );
    const owed = waiting.find((i) => i.kind === "share_owed")!;
    expect(owed).toMatchObject({ label: "pdash.shareOwedVenue", vars: { amount: "5.00" }, attention: false });
    expect(translator("en")(owed.label, owed.vars)).toMatch(/^Pay your RM\s?5\.00 share at the venue/);
    // The host owes no share; paid, it is gone.
    expect((await playDashboard(host.id)).waiting).toEqual([]);
    // The court paid in full, the game takes no more shares, and none is asked for (B113).
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(playing.game.bookingId);
    expect((await playDashboard(guest.id)).waiting.map((i) => i.kind)).toEqual(["game_asked"]);
    await getDb().prepare("UPDATE bookings SET payment_status = 'unpaid' WHERE id = ?").run(playing.game.bookingId);
    expect((await playDashboard(guest.id)).waiting.map((i) => i.kind)).toContain("share_owed");
    await getDb().prepare("UPDATE open_game_players SET paid_at = now() WHERE game_id = ? AND user_id = ?").run(playing.game.id, guest.id);
    expect((await playDashboard(guest.id)).waiting.map((i) => i.kind)).toEqual(["game_asked"]);
  });
});

describe("your competitions", () => {
  let ownerId: number;
  let venueId: number;
  const courts: number[] = [];
  beforeAll(async () => {
    await ensureBootstrapAdmin();
    ownerId = (await listAdmins())[0].id;
    const v = await createVenue({ name: "Arena Dash", area: "PJ", address: "x", phone: "0391110077" });
    if (!v.ok) throw new Error("venue");
    venueId = v.venue.id;
    for (const name of ["Court 1", "Court 2"]) {
      const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
      if (!c.ok) throw new Error("court");
      courts.push(c.court.id);
    }
  });

  async function tournament(name: string, startsIn: number) {
    const day = addDays(todayISO(), startsIn);
    const t = await createTournament(
      { venueId, name, sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 21, courtIds: courts } as TournamentInput,
      ownerId
    );
    if (!t.ok) throw new Error(t.error);
    return t.value.id;
  }

  it("lists a tournament entry until it is withdrawn, a box-league place with its box and a ladder rank; a child's to the guardian, named", async () => {
    const mum = await adult("Mum");
    const kid = await addManaged(mum.id, { displayName: "Nur Iman", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok) throw new Error(kid.error);
    const entrant = await guardianEntrant(mum, kid.person.id);
    if (isEntrantRefusal(entrant)) throw new Error(entrant.error);

    const open = await tournament("Dash Open", 10);
    const mine = await enter(mum, open);
    if (!mine.ok) throw new Error(mine.error);
    expect(await enterAs(entrant, await tournament("Junior Dash", 12))).toMatchObject({ ok: true });

    const league = await createLeague({ venueId, name: "Box Dash", sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(todayISO(), 1) }, ownerId);
    if (!league.ok) throw new Error(league.error);
    expect(await joinLeague(mum, league.value.id)).toMatchObject({ ok: true });
    for (const o of [await adult("Box Two"), await adult("Box Three")]) expect(await joinLeague(o, league.value.id)).toMatchObject({ ok: true });
    expect(await startSeason(league.value.id, { startsOn: todayISO() })).toMatchObject({ ok: true });

    const ladder = await createLadder({ venueId, name: "Dash Ladder", sport: "badminton", teamSize: 1, level: null }, ownerId);
    if (!ladder.ok) throw new Error(ladder.error);
    const top = await adult("Top");
    expect(await joinLadder(top, ladder.value.id, { adult: true })).toMatchObject({ ok: true });
    expect(await joinLadder(mum, ladder.value.id, { adult: true })).toMatchObject({ ok: true });

    const list = await myCompetitions(mum.id);
    expect(list.map((c) => [c.kind, c.name, c.forName, c.place.kind])).toEqual([
      ["tournament", "Dash Open", null, "entered"],
      ["tournament", "Junior Dash", "Nur Iman", "entered"],
      ["league", "Box Dash", null, "in_box"],
      ["ladder", "Dash Ladder", null, "ranked"],
    ]);
    expect(list[0]).toMatchObject({ link: `/tournaments/${open}`, venueName: "Arena Dash", sport: "badminton" });
    expect(list[2].place).toMatchObject({ kind: "in_box", box: 1 });
    expect(list[3].place).toEqual({ kind: "ranked", rank: 2, of: 2, canChallenge: 1, frozenUntil: null });
    // The child's place is the guardian's to see: nobody else's list names her.
    expect(JSON.stringify(await myCompetitions(top.id))).not.toContain("Nur Iman");
    // The dashboard carries the same list.
    expect((await playDashboard(mum.id)).competitions).toEqual(list);

    // Withdrawn, the entry drops off.
    expect(await withdraw(mine.value.id)).toMatchObject({ ok: true });
    expect((await myCompetitions(mum.id)).map((c) => c.name)).not.toContain("Dash Open");
  });

  /** A team the captain makes and `members` join by its link, entered in a new league of teams starting `startsIn` days on. */
  async function teamInLeague(captain: User, members: User[], name: string, startsIn: number) {
    const team = await createTeam(captain.id, { name: `${name} Shuttlers`, sport: "badminton" });
    if (!team.ok) throw new Error(team.error);
    for (const m of members) {
      const link = await createInviteLink(captain.id, team.value.id);
      if (!link.ok) throw new Error(link.error);
      const done = await acceptInvitation(m, new URL(link.value.link).searchParams.get("token"), {});
      if (!done.ok) throw new Error(done.error);
    }
    const startsOn = addDays(todayISO(), startsIn);
    const tl = await createTeamLeague({ venueId, name, sport: "badminton", startsOn, endsOn: addDays(startsOn, 100), courtIds: courts }, ownerId);
    if (!tl.ok) throw new Error(tl.error);
    const roster = (await teamView(team.value.id, captain.id))!.roster!.map((m) => m.id);
    const entered = await enterTeam(captain.id, tl.value.id, { teamId: team.value.id, memberIds: roster });
    if (!entered.ok) throw new Error(entered.error);
    return { leagueId: tl.value.id, startsOn };
  }

  /** `partner` accepted as the partner on `holder`'s place in a new league of pairs, or on a ladder place. */
  async function partnerOn(kind: "league" | "ladder", holder: User, partner: User, name: string): Promise<number> {
    let playerId: number;
    if (kind === "league") {
      const league = await createLeague({ venueId, name, sport: "badminton", teamSize: 2, level: null, fee: 0, startsOn: addDays(todayISO(), 5) }, ownerId);
      if (!league.ok) throw new Error(league.error);
      const j = await joinLeague(holder, league.value.id, { partnerName: partner.name });
      if (!j.ok) throw new Error(j.error);
      playerId = j.value.id;
    } else {
      const ladder = await createLadder({ venueId, name, sport: "badminton", teamSize: 2, level: null }, ownerId);
      if (!ladder.ok) throw new Error(ladder.error);
      const j = await joinLadder(holder, ladder.value.id, { adult: true, partnerName: partner.name });
      if (!j.ok) throw new Error(j.error);
      playerId = j.value.playerId;
    }
    await getDb()
      .prepare(
        `INSERT INTO entry_partners (${kind}_player_id, invited_by, token_hash, email_hash, expires_at, accepted_at, user_id)
         VALUES (?, ?, ?, 'x', datetime('now', '+14 days'), datetime('now'), ?)`
      )
      .run(playerId, holder.id, `tok-${kind}-${playerId}-${partner.id}`, partner.id);
    return playerId;
  }

  async function reads<T>(read: () => Promise<T>): Promise<{ value: T; reads: number }> {
    const spy = vi.spyOn(getDb(), "prepare");
    try {
      const value = await read();
      return { value, reads: spy.mock.calls.length };
    } finally {
      spy.mockRestore();
    }
  }

  it("lists a team in a league of teams and a pair's places the account is the partner on, in the same few reads however many places (B126)", async () => {
    const me = await adult("Busy Player");
    const captain = await adult("Team Captain");
    const holder = await adult("Pair Holder");
    const others = [await adult("Box Four"), await adult("Box Five")];

    // One of each: a tournament entry, a box-league place in a season being played, a ladder place, a team, a partner's place.
    expect(await enter(me, await tournament("Busy Open", 14))).toMatchObject({ ok: true });
    const box = await createLeague({ venueId, name: "Busy Box", sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(todayISO(), 1) }, ownerId);
    if (!box.ok) throw new Error(box.error);
    for (const p of [me, ...others]) expect(await joinLeague(p, box.value.id)).toMatchObject({ ok: true });
    expect(await startSeason(box.value.id, { startsOn: todayISO() })).toMatchObject({ ok: true });
    const ladder = await createLadder({ venueId, name: "Busy Ladder", sport: "badminton", teamSize: 1, level: null }, ownerId);
    if (!ladder.ok) throw new Error(ladder.error);
    expect(await joinLadder(others[0], ladder.value.id, { adult: true })).toMatchObject({ ok: true });
    expect(await joinLadder(me, ladder.value.id, { adult: true })).toMatchObject({ ok: true });
    const team = await teamInLeague(captain, [me], "Team Dash", 20);
    await partnerOn("league", holder, me, "Pairs Dash");

    const few = await reads(() => myCompetitions(me.id));
    expect(few.value.map((c) => [c.kind, c.name, c.forName, c.asPartner, c.place.kind])).toEqual([
      ["tournament", "Busy Open", null, false, "entered"],
      ["league", "Busy Box", null, false, "in_box"],
      ["league", "Pairs Dash", null, true, "season_starts"],
      ["ladder", "Busy Ladder", null, false, "ranked"],
      ["team_league", "Team Dash", null, false, "team_entered"],
    ]);
    expect(few.value.find((c) => c.kind === "team_league")).toMatchObject({
      id: team.leagueId,
      link: `/team-leagues/${team.leagueId}`,
      venueName: "Arena Dash",
      place: { kind: "team_entered", team: "Team Dash Shuttlers", starts: team.startsOn },
    });
    expect(few.value.find((c) => c.name === "Busy Ladder")!.place).toEqual({ kind: "ranked", rank: 2, of: 2, canChallenge: 1, frozenUntil: null });
    // The holder sees their own place, not as a partner; the partner is never shown the holder's name.
    expect((await myCompetitions(holder.id)).map((c) => [c.name, c.asPartner])).toEqual([["Pairs Dash", false]]);
    expect(JSON.stringify(few.value)).not.toContain("Pair Holder");

    // More of every kind, a partner's ladder place among them: the same number of reads.
    for (const k of [15, 16]) expect(await enter(me, await tournament(`Busy Open ${k}`, k))).toMatchObject({ ok: true });
    const box2 = await createLeague({ venueId, name: "Busy Box 2", sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(todayISO(), 1) }, ownerId);
    if (!box2.ok) throw new Error(box2.error);
    for (const p of [me, ...others]) expect(await joinLeague(p, box2.value.id)).toMatchObject({ ok: true });
    expect(await startSeason(box2.value.id, { startsOn: todayISO() })).toMatchObject({ ok: true });
    const ladder2 = await createLadder({ venueId, name: "Busy Ladder 2", sport: "badminton", teamSize: 1, level: null }, ownerId);
    if (!ladder2.ok) throw new Error(ladder2.error);
    expect(await joinLadder(me, ladder2.value.id, { adult: true })).toMatchObject({ ok: true });
    await teamInLeague(captain, [me], "Team Dash 2", 25);
    await partnerOn("ladder", holder, me, "Pairs Ladder");

    const many = await reads(() => myCompetitions(me.id));
    expect(many.value.length).toBe(few.value.length + 6);
    expect(many.value.find((c) => c.name === "Pairs Ladder")).toMatchObject({ kind: "ladder", asPartner: true, place: { kind: "ranked", rank: 1, canChallenge: 0 } });
    expect(many.reads).toBe(few.reads);
    // Seven reads of places, then the competitions together: no longer one or more per competition (B126).
    expect(many.reads).toBeLessThanOrEqual(22);
  });
});
