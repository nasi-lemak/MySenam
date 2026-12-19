import { beforeAll, describe, expect, it } from "vitest";
import { joinReviewed, leaveReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { cancelGame, closeGame, createGameLink, gameById, LINK_MAX_HOURS, openGame, reopenGame } from "../src/lib/games";
import { playersWantedFor } from "../src/lib/game-details";
import { saveProfile } from "../src/lib/player-profiles";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, slotStartsAt, todayISO } from "../src/lib/time";

/**
 * A host's game, from the journey walk of 19 December 2026: stopping taking players is undone by taking them again
 * (B286), under the game's row lock, until the start and never once called off; and a link lasts until the game starts
 * unless the host chooses shorter (B287), never more than fourteen days.
 */

let n = 0;
let courtId: number;
let slot = 0;

async function player(): Promise<User & { cookie: string }> {
  n++;
  const made = await registerUser({ name: `Reopen Player ${n}`, email: `ro${n}@reopen.my`, phone: `01360${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  const saved = await saveProfile(made.user.id, { adult: true });
  if (!saved.ok) throw new Error(saved.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function hostGame(over: Partial<Parameters<typeof openGame>[1]> = {}, days = 2 + (slot % 10)) {
  const host = await player();
  slot++;
  const b = await createBooking({ courtId, date: addDays(todayISO(), days), hours: [8 + slot], name: host.name, phone: host.phone, userId: host.id });
  if (!b.ok) throw new Error("booking");
  const g = await openGame(host.id, { bookingCode: b.booking.code, spots: 1, level: null, share: 10, autoAccept: true, ...over });
  if (!g.ok) throw new Error(g.error);
  return { host, game: g.game };
}

const statusOf = async (gameId: number, userId: number) =>
  ((await getDb().prepare("SELECT status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(gameId, userId)) as { status: string } | undefined)?.status;

beforeAll(async () => {
  const v = (await listVenues()).find((x) => x.courts.length > 0)!;
  courtId = v.courts[0].id;
});

describe("taking players again (B286)", () => {
  it("reopens a game its host stopped, and passes on a place that freed while it was stopped", async () => {
    const { host, game } = await hostGame({ spots: 1, waitlist: true, autoAccept: true });
    const [a, b] = [await player(), await player()];
    await joinReviewed(a, game.id);
    await joinReviewed(b, game.id);
    expect(await statusOf(game.id, b.id)).toBe("waitlisted");
    expect(await closeGame(host.id, game.id)).toMatchObject({ ok: true, game: { status: "closed" } });
    // Stopped: nobody new comes in, and a place that frees waits.
    expect(await joinReviewed(await player(), game.id)).toMatchObject({ ok: false });
    await leaveReviewed(a.id, game.id);
    expect(await statusOf(game.id, b.id)).toBe("waitlisted");
    // Somebody else cannot reopen it; the host can, and the freed place goes to whoever waited.
    expect(await reopenGame(b.id, game.id)).toMatchObject({ ok: false, status: 404 });
    expect(await reopenGame(host.id, game.id)).toMatchObject({ ok: true, game: { status: "open" } });
    expect(await statusOf(game.id, b.id)).toBe("offered");
    // Asked twice, it stays as it is.
    expect(await reopenGame(host.id, game.id)).toMatchObject({ ok: true, game: { status: "open" } });
  });

  it("never reopens a game called off, or one that has started", async () => {
    const off = await hostGame();
    await closeGame(off.host.id, off.game.id);
    expect(await cancelGame(off.host.id, off.game.id)).toMatchObject({ ok: true });
    expect(await reopenGame(off.host.id, off.game.id)).toEqual({ ok: false, error: "That game is already called off." });
    expect((await gameById(off.game.id))!.status).toBe("cancelled");

    const begun = await hostGame();
    await closeGame(begun.host.id, begun.game.id);
    await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(addDays(todayISO(), -1), begun.game.bookingId);
    expect(await reopenGame(begun.host.id, begun.game.id)).toEqual({ ok: false, error: "That game has started." });
    expect((await gameById(begun.game.id))!.status).toBe("closed");
  });

  it("is the host's `reopen` on the game's route", async () => {
    const { host, game } = await hostGame();
    const route = await import("../src/app/api/games/[id]/route");
    const post = (cookie: string, body: object) =>
      route.POST(
        new NextRequest(`http://localhost/api/games/${game.id}`, { method: "POST", headers: { "content-type": "application/json", cookie, "x-forwarded-for": `10.8.${n}.1` }, body: JSON.stringify(body) }),
        { params: Promise.resolve({ id: String(game.id) }) }
      );
    expect((await post(host.cookie, { action: "close" })).status).toBe(200);
    const stranger = await player();
    expect((await post(stranger.cookie, { action: "reopen" })).status).toBe(404);
    const reopened = await post(host.cookie, { action: "reopen" });
    expect(reopened.status).toBe(200);
    expect((await reopened.json()).game).toMatchObject({ id: game.id, status: "open" });
  });
});

describe("how long a game's link lasts (B287)", () => {
  it("lasts until the game starts unless the host chooses shorter, and never past it", async () => {
    const { host, game } = await hostGame({ visibility: "private", autoAccept: false }, 5);
    const start = slotStartsAt(game.date, game.startHour, game.timeZone).toISOString().slice(0, 19).replace("T", " ");
    const until = await createGameLink(host.id, game.id);
    if (!until.ok) throw new Error(until.error);
    expect(until.expiresAt).toBe(start);
    const day = await createGameLink(host.id, game.id, 24);
    if (!day.ok) throw new Error(day.error);
    expect(new Date(`${day.expiresAt.replace(" ", "T")}Z`).getTime() - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);
    expect(day.expiresAt < start).toBe(true);
    expect(await createGameLink(host.id, game.id, LINK_MAX_HOURS + 1)).toMatchObject({ ok: false });
  });
});

describe("players wanted from the format (B288)", () => {
  it("is how many play the format, less the host, within what the booking takes; nothing for a format with no number", () => {
    expect(playersWantedFor("singles")).toBe(1);
    expect(playersWantedFor("doubles")).toBe(3);
    expect(playersWantedFor("mixed_doubles", 10)).toBe(3);
    expect(playersWantedFor("full_court", 4)).toBe(4);
    expect(playersWantedFor("rotation")).toBeNull();
    expect(playersWantedFor("")).toBeNull();
  });
});
