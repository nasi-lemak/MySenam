import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { editGame, findGames, gameById, openGame } from "../src/lib/games";
import { gameFormatsFor, gameKitFor } from "../src/lib/game-details";
import { startSeries } from "../src/lib/game-series";
import { activity } from "../src/lib/activity-registry";
import { createBooking, createBookingSeries, createCourt, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * A game's title, format and what to bring (docs/features/matchmaking.md#a-games-title-format-and-what-to-bring): each
 * optional, checked for the game's activity by data (lib/game-details.ts, the catalogue), the title refused with a phone
 * number or an email in it as a note is, and a game without any of them working as before.
 */

let n = 0;
let badmintonCourt: number;
let pitch: number;
let slot = 0;

async function player(name = "Details"): Promise<User> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `gd${n}@details.my`, phone: `01390${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

async function booked(host: User, courtId = badmintonCourt) {
  slot++;
  const made = await createBooking({ courtId, date: addDays(todayISO(), 2 + (slot % 10)), hours: [8 + Math.floor(slot / 10)], name: host.name, phone: host.phone, userId: host.id });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

beforeAll(async () => {
  const venue = (await listVenues())[0];
  badmintonCourt = venue.courts.find((c) => c.sport === "badminton")!.id;
  const made = await createCourt({ venueId: venue.id, name: "Details Pitch", sport: "football", offPeakRate: 100, peakRate: 100 });
  if (!made.ok) throw new Error("pitch");
  pitch = made.court.id;
});

describe("the choices each activity offers", () => {
  it("come from data: racket words for a racket sport, never for a pitch, and an activity's own where it has them", () => {
    expect(gameFormatsFor("badminton")).toEqual(["singles", "doubles", "mixed_doubles", "rotation"]);
    expect(gameKitFor("badminton")).toContain("shuttles_provided");
    expect(gameKitFor("tennis")).not.toContain("shuttles_provided");
    expect(gameKitFor("table_tennis")).toContain("own_bat");
    expect(gameKitFor("table_tennis")).not.toContain("own_racket");
    // A team sport: no singles or doubles, no racket.
    expect(gameFormatsFor("football")).not.toContain("doubles");
    expect(gameKitFor("football")).toEqual(expect.arrayContaining(["boots", "bibs_provided"]));
    expect(gameKitFor("football")).not.toContain("own_racket");
    expect(gameFormatsFor("basketball")).toEqual(["half_court", "full_court", "rotation", "drills"]);
    // Everything else takes its category's, the same for an operator's own activity of that category.
    expect(gameFormatsFor("netball")).toEqual(gameFormatsFor("futsal"));
    expect(activity("swimming").category).toBe("aquatic");
    expect(gameKitFor("swimming")).toContain("swim_cap");
  });
});

describe("a game's title, format and kit", () => {
  it("are saved, shown on the game and in the list, and kept in the activity's order", async () => {
    const host = await player("Titled Host");
    const b = await booked(host);
    const made = await openGame(host.id, {
      bookingCode: b.code,
      spots: 3,
      level: null,
      share: 0,
      autoAccept: true,
      title: "  Friday night\ncasual badminton ",
      format: "doubles",
      equipment: ["indoor_shoes", "shuttles_provided", "indoor_shoes"],
    });
    if (!made.ok) throw new Error(made.error);
    expect(made.game).toMatchObject({ title: "Friday night casual badminton", format: "doubles", equipment: ["shuttles_provided", "indoor_shoes"] });
    expect((await findGames({ sport: "badminton" })).find((g) => g.id === made.game.id)).toMatchObject({ title: "Friday night casual badminton", format: "doubles" });
  });

  it("are refused when not the activity's own, too long, or the title carries a phone number or an email", async () => {
    const host = await player("Refused Host");
    const b = await booked(host);
    const base = { bookingCode: b.code, spots: 2, level: null, share: 0, autoAccept: true };
    expect(await openGame(host.id, { ...base, format: "half_court" })).toMatchObject({ ok: false, code: "GAME_FORMAT", status: 400 });
    expect(await openGame(host.id, { ...base, format: "nonsense" })).toMatchObject({ ok: false, code: "GAME_FORMAT" });
    expect(await openGame(host.id, { ...base, equipment: ["boots"] })).toMatchObject({ ok: false, code: "GAME_KIT" });
    expect(await openGame(host.id, { ...base, title: "x".repeat(81) })).toMatchObject({ ok: false, code: "GAME_TITLE", vars: { most: 80 } });
    expect(await openGame(host.id, { ...base, title: "Call me 012-345 6789" })).toMatchObject({ ok: false, code: "GAME_TITLE_CONTACT", status: 400 });
    expect(await openGame(host.id, { ...base, title: "Badminton: write to me@example.com" })).toMatchObject({ ok: false, code: "GAME_TITLE_CONTACT" });
    // A score is not a number to call.
    expect(await openGame(host.id, { ...base, title: "Rematch after 21-19 21-17" })).toMatchObject({ ok: true, game: { title: "Rematch after 21-19 21-17" } });
  });

  it("offer a pitch its own words, and refuse a racket's", async () => {
    const host = await player("Pitch Host");
    const b = await booked(host, pitch);
    const base = { bookingCode: b.code, spots: 9, level: null, share: 0, autoAccept: true };
    expect(await openGame(host.id, { ...base, format: "doubles" })).toMatchObject({ ok: false, code: "GAME_FORMAT" });
    expect(await openGame(host.id, { ...base, equipment: ["own_racket"] })).toMatchObject({ ok: false, code: "GAME_KIT" });
    expect(await openGame(host.id, { ...base, format: "small_sided", equipment: ["boots", "bibs_provided"] })).toMatchObject({
      ok: true,
      game: { format: "small_sided", equipment: ["bibs_provided", "boots"] },
    });
  });

  it("leave a game without them working as before, and one opened before them shows none", async () => {
    const host = await player("Plain Host");
    const b = await booked(host);
    const made = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 0, autoAccept: true, note: "Friendly" });
    if (!made.ok) throw new Error(made.error);
    expect(made.game).toMatchObject({ title: null, format: null, equipment: [], note: "Friendly" });
    // As a game from before the columns reads: nothing stored at all.
    await getDb().prepare("UPDATE open_games SET title = NULL, format = NULL, equipment = '{}' WHERE id = ?").run(made.game.id);
    expect(await gameById(made.game.id)).toMatchObject({ title: null, format: null, equipment: [] });
    expect(await editGame(host.id, made.game.id, { level: "beginner" })).toMatchObject({ ok: true, game: { level: "beginner", title: null } });
  });

  it("are changed by the host, each checked; one left as it was is kept as it is", async () => {
    const host = await player("Editing Host");
    const b = await booked(host);
    const made = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 0, autoAccept: true, title: "Sunday doubles", format: "doubles" });
    if (!made.ok) throw new Error(made.error);
    const id = made.game.id;
    expect(await editGame(host.id, id, { title: "Ring 0123456789" })).toMatchObject({ ok: false, code: "GAME_TITLE_CONTACT" });
    expect(await editGame(host.id, id, { equipment: ["boots"] })).toMatchObject({ ok: false, code: "GAME_KIT" });
    expect(await editGame(host.id, id, { equipment: ["own_racket"] })).toMatchObject({ ok: true, game: { title: "Sunday doubles", format: "doubles", equipment: ["own_racket"] } });
    // A format no longer offered for the activity (data changed since) is left alone when something else changes.
    await getDb().prepare("UPDATE open_games SET format = 'half_court' WHERE id = ?").run(id);
    expect(await editGame(host.id, id, { note: "Bring water" })).toMatchObject({ ok: true, game: { note: "Bring water", format: "half_court" } });
    expect(await editGame(host.id, id, { title: null, format: null, equipment: [] })).toMatchObject({ ok: true, game: { title: null, format: null, equipment: [] } });
  });

  it("go through the hosting and change routes", async () => {
    const host = await player("Route Host");
    const cookie = `${SESSION_COOKIE}=${(await createSession(host.id)).token}`;
    const b = await booked(host);
    const route = await import("../src/app/api/games/route");
    const post = (body: unknown) =>
      route.POST(new NextRequest("http://localhost/api/games", { method: "POST", headers: { cookie, "content-type": "application/json", "x-forwarded-for": `10.8.${n}.2` }, body: JSON.stringify(body) }));
    const refused = await post({ bookingCode: b.code, spots: 2, level: null, share: 0, title: "a@b.com" });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ code: "GAME_TITLE_CONTACT" });
    const opened = await post({ bookingCode: b.code, spots: 2, level: null, share: 0, title: "Lunch smash", format: "singles", equipment: ["shuttles_provided"] });
    expect(opened.status).toBe(201);
    const { game } = await opened.json();
    expect(game).toMatchObject({ title: "Lunch smash", format: "singles", equipment: ["shuttles_provided"] });
    const one = await import("../src/app/api/games/[id]/route");
    const edited = await one.POST(
      new NextRequest(`http://localhost/api/games/${game.id}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ action: "edit", format: "rotation" }) }),
      { params: Promise.resolve({ id: String(game.id) }) }
    );
    expect(edited.status).toBe(200);
    expect((await edited.json()).game).toMatchObject({ title: "Lunch smash", format: "rotation" });
  });

  it("carry into a weekly game's dates, its title each date's title", async () => {
    const host = await player("Weekly Host");
    const made = await createBookingSeries({ courtId: badmintonCourt, date: addDays(todayISO(), 3), hours: [22], weeks: 3, name: host.name, phone: host.phone, userId: host.id });
    if (!made.ok) throw new Error("series");
    const started = await startSeries(host.id, { bookingCode: made.bookings[0].code, title: "Thursday club night", spots: 3, level: null, share: 0, autoAccept: true, format: "rotation", equipment: ["own_racket"] });
    if (!started.ok) throw new Error(started.error);
    const games = started.series.games;
    expect(games.length).toBeGreaterThan(1);
    for (const g of games) expect(await gameById(g.id)).toMatchObject({ title: "Thursday club night", format: "rotation", equipment: ["own_racket"] });
  });
});
