import { beforeAll, describe, expect, it } from "vitest";
import { joinReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { cancelGame, decide, gamePlayers, openGame } from "../src/lib/games";
import { toUtcStamp } from "../src/lib/booking-links";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as calendar } from "../src/app/api/games/[id]/calendar/route";

/**
 * A game's calendar entry (B303; docs/features/matchmaking.md): its host and a player who is in it add it to a
 * calendar, or open Google Calendar's form; signed out, the link from the *You're in* email signs in and goes back to
 * the game's card; anybody else, a game called off or none, one 404. Nothing in it names a booking code or a player.
 */

let n = 0;
let courtId: number;

beforeAll(async () => {
  courtId = (await listVenues())[0].courts[0].id;
});

async function player(name = "Player"): Promise<User & { cookie: string }> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `cal${n}@game.my`, phone: `01231${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  const session = await createSession(made.user.id);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${session.token}` };
}

async function hostGame() {
  const host = await player("Host");
  const made = await createBooking({ courtId, date: addDays(todayISO(), 3 + n), hours: [9], name: host.name, phone: host.phone, userId: host.id });
  if (!made.ok) throw new Error("booking");
  const game = await openGame(host.id, { bookingCode: made.booking.code, spots: 2, level: null, share: 10, autoAccept: false });
  if (!game.ok) throw new Error(game.error);
  return { host, booking: made.booking, game: game.game };
}

const ask = (id: number, cookie?: string, format = "ics") =>
  calendar(new NextRequest(`http://localhost/api/games/${id}/calendar?format=${format}`, { headers: cookie ? { cookie } : {} }), { params: Promise.resolve({ id: String(id) }) });

describe("a game's calendar entry", () => {
  it("is the host's and an accepted player's, in UTC from the venue's zone, with no code or name", async () => {
    const { host, booking, game } = await hostGame();
    const res = await ask(game.id, host.cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const ics = await res.text();
    expect(ics).toContain(`DTSTART:${toUtcStamp(game.date, game.startHour, game.timeZone)}`);
    expect(ics).toContain(`DTEND:${toUtcStamp(game.date, game.endHour, game.timeZone)}`);
    expect(ics).toContain(`SUMMARY:${game.courtName} @ ${game.venueName}`.slice(0, 60));
    expect(ics).not.toContain(booking.code);
    expect(ics).not.toContain(host.name);

    const friend = await player("Friend");
    expect((await joinReviewed(friend, game.id)).ok).toBe(true);
    // Only asked: not theirs yet.
    expect((await ask(game.id, friend.cookie)).status).toBe(404);
    const row = (await gamePlayers(game.id)).find((p) => p.userId === friend.id)!;
    expect((await decide(host.id, row.id, "accept")).ok).toBe(true);
    expect((await ask(game.id, friend.cookie)).status).toBe(200);
    const google = await ask(game.id, friend.cookie, "google");
    expect(google.status).toBe(303);
    expect(google.headers.get("location")).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&/);

    // The same entry each time: one identity per game.
    const uid = (text: string) => text.match(/UID:(\S+)/)?.[1];
    expect(uid(await (await ask(game.id, friend.cookie)).text())).toBe(uid(ics));
  });

  it("signs a signed-out reader in, then back to the game; refuses anybody else, a game called off and a format it has not", async () => {
    const { host, game } = await hostGame();
    const out = await ask(game.id);
    expect(out.status).toBe(303);
    expect(out.headers.get("location")).toBe(`/login?next=${encodeURIComponent(`/games?game=${game.id}`)}`);
    const stranger = await player("Stranger");
    const refused = await ask(game.id, stranger.cookie);
    expect(refused.status).toBe(404);
    expect((await ask(999999, stranger.cookie)).status).toBe(404);
    expect(await refused.json()).toEqual(await (await ask(999999, stranger.cookie)).json());
    expect((await ask(game.id, host.cookie, "outlook")).status).toBe(400);
    expect((await cancelGame(host.id, game.id)).ok).toBe(true);
    expect((await ask(game.id, host.cookie)).status).toBe(404);
  });

  it("goes up a sequence when the game's time has changed, so an entry imported again replaces the old", async () => {
    const { host, game } = await hostGame();
    const seq = async () => (await (await ask(game.id, host.cookie)).text()).match(/SEQUENCE:(\d+)/)?.[1];
    expect(await seq()).toBe("0");
    // A change of time applied (as lib/game-moves.ts records one; the move itself is tested there).
    await getDb()
      .prepare(
        `INSERT INTO game_moves (game_id, booking_id, kind, from_date, from_start_min, from_end_min, to_date, to_start_min, to_end_min, status)
          VALUES (?, ?, 'proposal', ?, 540, 600, ?, 540, 600, 'applied')`
      )
      .run(game.id, game.bookingId, game.date, game.date);
    expect(await seq()).toBe("1");
  });
});
