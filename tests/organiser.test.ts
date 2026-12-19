import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { payShareReviewed, joinReviewed, leaveReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { NextRequest } from "next/server";
import { GET as seriesGet } from "../src/app/api/games/series/route";
import { POST as seriesPost } from "../src/app/api/games/series/[id]/route";
import { getDb } from "../src/lib/db";
import { carryOn, mySeries, nextWeeks, RUN_OUT_DAYS, seriesToCarryInto, startSeries, weeklyBookings } from "../src/lib/game-series";
import { cancelGame, editGame, gameById, gamePlayers, openGame } from "../src/lib/games";
import { createGroup, decideMember, joinGroup } from "../src/lib/groups";
import { savePaymentSettings, settleBill } from "../src/lib/payments";
import { saveProfile } from "../src/lib/player-profiles";
import { setHouseRules } from "../src/lib/house-rules";
import { nudgeRollCall, rollCallOf } from "../src/lib/roll-call";
import { createBooking, createBookingSeries, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import type { Sport } from "../src/lib/types";

/**
 * A regular group's organiser (docs/features/matchmaking.md#weekly-games, #roll-call-for-a-groups-games,
 * #changing-a-game-after-it-opens): reminding those who have not answered a roll call, once; a weekly game carried on
 * into the next weekly booking with its settings and group; ended weekly games no longer listed; changing a game's
 * places, share, level and note under its lock, never a share somebody has paid; and the host told who left.
 */

let n = 0;
let courtId: number;
/** Weekly bookings go on a court of their own, so they never meet the one-off ones. */
let weeklyCourtId: number;
let weeklyHour = 7;
let venueId: number;
let sport: Sport;
let slot = 0;

async function player(profile: Record<string, unknown> = { adult: true }): Promise<User> {
  n++;
  const made = await registerUser({ name: `Org${n} Player`, email: `org${n}@week.my`, phone: `01380${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  const saved = await saveProfile(made.user.id, profile);
  if (!saved.ok) throw new Error(saved.error);
  return made.user;
}

async function group(organiser: User, members: User[]) {
  const made = await createGroup(organiser.id, { name: `Tuesday eight ${++n}`, sport });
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

/** A weekly booking of the host's, from `from` days ahead, at an hour of its own. */
async function weekly(host: User, from: number, weeks: number, hour?: number) {
  const at = hour ?? ++weeklyHour;
  const made = await createBookingSeries({ courtId: weeklyCourtId, date: addDays(todayISO(), from), hours: [at], weeks, name: host.name, phone: host.phone, userId: host.id });
  if (!made.ok) throw new Error(made.error);
  return { ...made, hour: at };
}

/** Every booking of a booking series moved `days` (back, when negative): a weekly booking that ran earlier. */
async function shift(seriesCode: string, days: number) {
  const rows = (await getDb().prepare("SELECT id, date FROM bookings WHERE series_code = ?").all(seriesCode)) as { id: number; date: string }[];
  for (const r of rows) await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(addDays(r.date, days), r.id);
}

const mailTo = async (u: User) =>
  (await getDb().prepare("SELECT body, params, dedupe_key FROM messages WHERE recipient = ? ORDER BY id").all(u.email)) as { body: string; params: string; dedupe_key: string | null }[];

beforeAll(async () => {
  const v = (await listVenues()).find((x) => x.courts.length > 0)!;
  venueId = v.id;
  courtId = v.courts[0].id;
  weeklyCourtId = v.courts[1].id;
  sport = ((await getDb().prepare("SELECT sport FROM courts WHERE id = ?").get(courtId)) as { sport: Sport }).sport;
});

afterEach(() => vi.unstubAllGlobals());

describe("reminding those who have not answered a roll call", () => {
  it("emails each unanswered member once, in the outbox, and refuses a second reminder", async () => {
    const host = await player();
    const [a, b, c] = [await player(), await player(), await player()];
    const g = await group(host, [a, b, c]);
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 4, level: null, share: 5, autoAccept: false, rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    // a is in, b is out, c has not answered.
    expect((await joinReviewed(a, opened.game.id)).ok).toBe(true);
    expect((await leaveReviewed(b.id, opened.game.id)).ok).toBe(true);
    const before = { a: (await mailTo(a)).length, b: (await mailTo(b)).length, c: (await mailTo(c)).length };

    // Only its host can.
    expect(await nudgeRollCall(a.id, opened.game.id)).toMatchObject({ ok: false, status: 404 });
    const done = await nudgeRollCall(host.id, opened.game.id);
    expect(done).toMatchObject({ ok: true, reminded: 1 });
    expect((await mailTo(a)).length).toBe(before.a);
    expect((await mailTo(b)).length).toBe(before.b);
    const toC = await mailTo(c);
    expect(toC.length).toBe(before.c + 1);
    const reminder = toC.at(-1)!;
    expect(reminder.params).toContain("is waiting for your answer: are you in?");
    expect(reminder.params).toContain(`${g.name}'s roll call`);
    expect(reminder.params).toContain(`/games?game=${opened.game.id}`);
    expect(reminder.dedupe_key).toMatch(/^roll-call-nudge:\d+$/);

    // Once a game: the host sees when, and a second is refused in a sentence of its own.
    expect((await rollCallOf(opened.game.id))!.nudgedAt).not.toBeNull();
    expect(await nudgeRollCall(host.id, opened.game.id)).toMatchObject({ ok: false, code: "ROLL_CALL_NUDGED", error: "You have reminded them already: a roll call is reminded once." });
    expect((await mailTo(c)).length).toBe(before.c + 1);
  });

  it("is refused before the roll call goes, and when everybody has answered", async () => {
    const host = await player();
    const a = await player();
    const g = await group(host, [a]);
    const plain = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 0, autoAccept: true });
    if (!plain.ok) throw new Error(plain.error);
    expect(await nudgeRollCall(host.id, plain.game.id)).toMatchObject({ ok: false, code: "ROLL_CALL_NOT_SENT" });
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 0, autoAccept: true, rollCallGroupId: g.id });
    if (!opened.ok) throw new Error(opened.error);
    expect((await joinReviewed(a, opened.game.id)).ok).toBe(true);
    expect(await nudgeRollCall(host.id, opened.game.id)).toMatchObject({ ok: false, code: "ROLL_CALL_ALL_ANSWERED" });
    // Nothing was spent: the reminder is still there to use.
    expect((await rollCallOf(opened.game.id))!.nudgedAt).toBeNull();
  });
});

describe("a weekly game that keeps going", () => {
  it("is carried on into the next weekly booking with its settings and group, and offers that booking first", async () => {
    // A venue taking bookings a month ahead, so the next weeks can be booked while these still run.
    expect((await setHouseRules(venueId, { aheadDays: 30 })).ok).toBe(true);
    onTestFinished(async () => void (await setHouseRules(venueId, {})));
    const host = await player();
    const member = await player();
    const g = await group(host, [member]);
    const first = await weekly(host, 1, 2);
    const started = await startSeries(host.id, {
      bookingCode: first.bookings[0].code,
      spots: 3,
      level: "intermediate",
      share: 7,
      autoAccept: false,
      note: "Bring a shuttle",
      groupId: g.id,
    });
    if (!started.ok) throw new Error(started.error);

    // Before the next weekly booking is made: the weekly game offers it, the same court and time from the week after.
    const [listed] = (await mySeries(host.id)).filter((s) => s.id === started.series.id);
    const lastDate = addDays(todayISO(), 8);
    expect(listed.next).toMatchObject({ date: addDays(lastDate, 7), weeks: 8, from: null });
    expect(listed.next!.link).toBe(
      `/venue/${venueId}?sport=${sport}&date=${addDays(lastDate, 7)}&court=${weeklyCourtId}&start=${first.hour * 60}&minutes=60&weeks=8`
    );
    expect(listed.carryOn).toBeNull();

    // The host books the next weeks: it fits, and is offered to carry on.
    const next = await weekly(host, 15, 2, first.hour);
    expect((await weeklyBookings(host.id)).map((w) => w.seriesCode)).toContain(next.seriesCode);
    expect((await mySeries(host.id)).find((s) => s.id === started.series.id)!.carryOn).toBe(next.bookings[0].code);

    // Only the host's own weekly booking, into the host's own weekly game.
    const other = await player();
    expect(await carryOn(other.id, started.series.id, next.bookings[0].code)).toMatchObject({ ok: false, status: 404 });
    const theirs = await weekly(other, 3, 2);
    expect(await carryOn(host.id, started.series.id, theirs.bookings[0].code)).toMatchObject({ ok: false, error: "That is not one of your bookings." });
    expect(await carryOn(host.id, started.series.id, (await booking(host)).code)).toMatchObject({ ok: false });

    const carried = await carryOn(host.id, started.series.id, next.bookings[0].code);
    if (!carried.ok) throw new Error(carried.error);
    expect(carried.series.games).toHaveLength(4);
    const games = carried.series.games.filter((x) => x.date >= addDays(todayISO(), 15));
    expect(games).toHaveLength(2);
    for (const x of games) {
      expect(x).toMatchObject({ seriesId: started.series.id, spots: 3, level: "intermediate", share: 7, note: "Bring a shuttle", status: "open" });
      expect((await rollCallOf(x.id))?.groupId).toBe(g.id);
    }
    // One weekly game, not two; the booking is no longer offered, and cannot be carried or started again.
    expect((await mySeries(host.id)).filter((s) => s.id === started.series.id)).toHaveLength(1);
    expect((await weeklyBookings(host.id)).map((w) => w.seriesCode)).not.toContain(next.seriesCode);
    expect(await carryOn(host.id, started.series.id, next.bookings[1].code)).toMatchObject({ ok: false, error: "Those weekly bookings are already a weekly game." });
    expect(await startSeries(host.id, { bookingCode: next.bookings[0].code, spots: 2, level: null, share: 5, autoAccept: false })).toMatchObject({
      ok: false,
      error: "Those weekly bookings are already a weekly game.",
    });
  });

  it("is offered to carry on in one tap from the next weekly booking just made, to its host only (B304)", async () => {
    expect((await setHouseRules(venueId, { aheadDays: 30 })).ok).toBe(true);
    onTestFinished(async () => void (await setHouseRules(venueId, {})));
    const host = await player();
    const first = await weekly(host, 1, 2);
    const started = await startSeries(host.id, { bookingCode: first.bookings[0].code, spots: 3, level: null, share: 5, autoAccept: false, title: "Tuesday smash" });
    if (!started.ok) throw new Error(started.error);
    // A weekly booking at another time carries nothing on.
    const elsewhere = await weekly(host, 15, 2);
    expect(await seriesToCarryInto(host.id, elsewhere.seriesCode!)).toBeNull();
    // The next weeks, booked as a renewal books them: the same court and time, after its last date.
    const next = await weekly(host, 15, 2, first.hour);
    expect(await seriesToCarryInto(host.id, next.seriesCode!)).toEqual({
      seriesId: started.series.id,
      bookingCode: next.bookings[0].code,
      title: "Tuesday smash",
      groupName: null,
    });
    // Nobody else's, by code alone.
    const other = await player();
    expect(await seriesToCarryInto(other.id, next.seriesCode!)).toBeNull();

    // The confirmation asks the route, then carries it on with the answer, in one tap.
    const cookie = async (u: User) => `${SESSION_COOKIE}=${(await createSession(u.id)).token}`;
    const ask = async (u: User | null, code: string) =>
      seriesGet(new NextRequest(`http://localhost/api/games/series?carryInto=${encodeURIComponent(code)}`, { headers: u ? { cookie: await cookie(u) } : {} }));
    expect((await ask(null, next.seriesCode!)).status).toBe(401);
    expect(await (await ask(other, next.seriesCode!)).json()).toEqual({ carry: null });
    expect(await (await ask(host, "not a code!")).json()).toEqual({ carry: null });
    const { carry } = await (await ask(host, next.seriesCode!)).json();
    expect(carry).toMatchObject({ seriesId: started.series.id, bookingCode: next.bookings[0].code });
    const carried = await seriesPost(
      new NextRequest(`http://localhost/api/games/series/${carry.seriesId}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: await cookie(host) },
        body: JSON.stringify({ action: "carryOn", bookingCode: carry.bookingCode }),
      }),
      { params: Promise.resolve({ id: String(carry.seriesId) }) }
    );
    expect(carried.status).toBe(200);
    expect((await carried.json()).series.games).toHaveLength(4);
    // Carried on: not offered again.
    expect(await (await ask(host, next.seriesCode!)).json()).toEqual({ carry: null });
  });

  it("says when the next weeks can be booked while they are further ahead than the venue takes bookings", async () => {
    const host = await player();
    const made = await weekly(host, 2, 2);
    const started = await startSeries(host.id, { bookingCode: made.bookings[0].code, spots: 2, level: null, share: 5, autoAccept: false });
    if (!started.ok) throw new Error(started.error);
    const next = await nextWeeks(host.id, started.series.id);
    // Last date in 9 days, so the next in 16: two days past the 14 a booking can be made ahead here.
    expect(next).toMatchObject({ date: addDays(todayISO(), 16), link: null, from: addDays(todayISO(), 2) });
  });

  it("stops being listed once it has run out, after a while to carry it on, or once ended", async () => {
    const host = await player();
    const recent = await weekly(host, 1, 2);
    const longAgo = await weekly(host, 1, 2);
    const a = await startSeries(host.id, { bookingCode: recent.bookings[0].code, spots: 2, level: null, share: 5, autoAccept: false });
    const b = await startSeries(host.id, { bookingCode: longAgo.bookings[0].code, spots: 2, level: null, share: 5, autoAccept: false });
    if (!a.ok || !b.ok) throw new Error("series");
    // One ran out a few days ago; the other longer ago than RUN_OUT_DAYS.
    await shift(recent.seriesCode!, -12);
    await shift(longAgo.seriesCode!, -(RUN_OUT_DAYS + 10));
    const listed = await mySeries(host.id);
    expect(listed.map((s) => s.id)).toEqual([a.series.id]);
    expect(listed[0].games.every((x) => x.date < todayISO())).toBe(true);
    // Its last date four days ago: the next weeks from three days ahead.
    expect(listed[0].next?.date).toBe(addDays(todayISO(), 3));
  });
});

describe("changing a game once it is open", () => {
  it("never takes fewer places than are taken, and passes more to whoever waits", async () => {
    const host = await player();
    const [a, b, c] = [await player(), await player(), await player()];
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 0, autoAccept: true, waitlist: true });
    if (!opened.ok) throw new Error(opened.error);
    for (const p of [a, b, c]) expect((await joinReviewed(p, opened.game.id)).ok).toBe(true);
    expect((await gamePlayers(opened.game.id)).map((p) => p.status)).toEqual(["accepted", "accepted", "waitlisted"]);
    expect(await editGame(host.id, opened.game.id, { spots: 1 })).toMatchObject({
      ok: false,
      code: "GAME_EDIT_FEWER",
      vars: { n: 2 },
      error: "2 players are in or hold a place already: no fewer places than that.",
    });
    expect((await gameById(opened.game.id))!.spots).toBe(2);
    // Only the host.
    expect(await editGame(a.id, opened.game.id, { spots: 3 })).toMatchObject({ ok: false, status: 404 });
    const more = await editGame(host.id, opened.game.id, { spots: 3, level: "beginner", note: "  Friendly doubles " });
    expect(more).toMatchObject({ ok: true, game: { spots: 3, level: "beginner", note: "Friendly doubles" } });
    // The one waiting is held the new place, as a freed one would be.
    expect((await gamePlayers(opened.game.id)).find((p) => p.userId === c.id)?.status).toBe("offered");
  });

  it("tells those in it of a new share, and never changes one somebody has paid", async () => {
    const host = await player();
    const [a, b] = [await player(), await player()];
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 3, level: null, share: 6, autoAccept: true });
    if (!opened.ok) throw new Error(opened.error);
    expect((await joinReviewed(a, opened.game.id)).ok).toBe(true);
    const before = (await mailTo(a)).length;
    expect(await editGame(host.id, opened.game.id, { share: 8 })).toMatchObject({ ok: true, game: { share: 8 } });
    const told = (await mailTo(a)).slice(before);
    expect(told).toHaveLength(1);
    expect(told[0].params).toContain("to RM8.00 (it was RM6.00)");
    // Saving the same share again tells nobody anything new.
    expect((await editGame(host.id, opened.game.id, { share: 8, note: "x" })).ok).toBe(true);
    expect((await mailTo(a)).length).toBe(before + 1);

    expect((await joinReviewed(b, opened.game.id)).ok).toBe(true);
    await getDb().prepare("UPDATE open_game_players SET paid_at = datetime('now') WHERE game_id = ? AND user_id = ?").run(opened.game.id, b.id);
    expect(await editGame(host.id, opened.game.id, { share: 5 })).toMatchObject({ ok: false, code: "GAME_EDIT_PAID" });
    expect((await gameById(opened.game.id))!.share).toBe(8);
    // Everything else may still change.
    expect(await editGame(host.id, opened.game.id, { spots: 4, note: "Court 3 tonight" })).toMatchObject({ ok: true, game: { spots: 4, note: "Court 3 tonight", share: 8 } });
  });

  it("changes a weekly game's date alone, or it and every later date, each checked on its own", async () => {
    const host = await player();
    const made = await weekly(host, 1, 3);
    const started = await startSeries(host.id, { bookingCode: made.bookings[0].code, spots: 2, level: null, share: 5, autoAccept: true });
    if (!started.ok) throw new Error(started.error);
    const [w1, w2, w3] = started.series.games;
    const only = await editGame(host.id, w2.id, { note: "Just this week" });
    expect(only).toMatchObject({ ok: true, later: { changed: 0 } });
    expect((await gameById(w3.id))!.note).toBeNull();

    // Somebody paid in week 3: its share stays, and that is said.
    const a = await player();
    expect((await joinReviewed(a, w3.id)).ok).toBe(true);
    await getDb().prepare("UPDATE open_game_players SET paid_at = datetime('now') WHERE game_id = ?").run(w3.id);
    const later = await editGame(host.id, w2.id, { share: 6 }, { later: true });
    expect(later).toMatchObject({ ok: true, later: { changed: 0, skipped: [{ date: w3.date, reason: "Somebody has paid their share, or is paying it: the share stays as it is." }] } });
    expect([(await gameById(w1.id))!.share, (await gameById(w2.id))!.share, (await gameById(w3.id))!.share]).toEqual([5, 6, 5]);
    expect(await editGame(host.id, w1.id, { spots: 4 }, { later: true })).toMatchObject({ ok: true, later: { changed: 2 } });
    expect([(await gameById(w2.id))!.spots, (await gameById(w3.id))!.spots]).toEqual([4, 4]);
  });

  it("is refused once called off", async () => {
    const host = await player();
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 2, level: null, share: 5, autoAccept: true });
    if (!opened.ok) throw new Error(opened.error);
    expect((await cancelGame(host.id, opened.game.id)).ok).toBe(true);
    expect(await editGame(host.id, opened.game.id, { spots: 3 })).toMatchObject({ ok: false, error: "That game is already called off." });
  });
});

describe("the host told who left", () => {
  it("names them, says the place is free again and where to find somebody, and that a paid share is the venue's to refund", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    let bill = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ id: `org${++bill}`, url: `https://www.billplz-sandbox.com/bills/org${bill}` }))
    );
    const host = await player();
    const [a, b] = [await player(), await player()];
    const opened = await openGame(host.id, { bookingCode: (await booking(host)).code, spots: 3, level: null, share: 5, autoAccept: true });
    if (!opened.ok) throw new Error(opened.error);
    for (const p of [a, b]) expect((await joinReviewed(p, opened.game.id)).ok).toBe(true);
    expect((await payShareReviewed(a, opened.game.id)).ok).toBe(true);
    await settleBill({ billId: `org${bill}`, paid: true, paidAt: null });

    expect((await leaveReviewed(a.id, opened.game.id)).ok).toBe(true);
    const paidLeft = (await mailTo(host)).at(-1)!;
    expect(paidLeft.params).toContain(`${a.name.split(" ")[0]} left your game`);
    expect(paidLeft.params).toContain("Their place is free again.");
    expect(paidLeft.params).toContain("had paid a share of RM5.00: the venue refunds it to them, and your booking owes it again.");
    expect(paidLeft.params).toContain("see Suggested players, or make a link to share");
    expect(paidLeft.params).toContain(`/games?game=${opened.game.id}`);

    expect((await leaveReviewed(b.id, opened.game.id)).ok).toBe(true);
    const unpaidLeft = (await mailTo(host)).at(-1)!;
    expect(unpaidLeft.params).toContain(`${b.name.split(" ")[0]} left your game`);
    expect(unpaidLeft.params).not.toContain("refunds");
  });
});
