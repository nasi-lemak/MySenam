import { describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { POST as intents } from "../src/app/api/my/play-intents/route";
import { myVenueDemandConsents } from "../src/lib/court-fill-demand";
import { getDb } from "../src/lib/db";
import { openGame } from "../src/lib/games";
import { makeItHappen } from "../src/lib/make-it-happen";
import { courtFitsBudget, intentCourtSearch, intentFromQuery, intentQuery, readPlayIntent } from "../src/lib/play-intent";
import { myPlayIntents, prunePlayIntents, removePlayIntent, savePlayIntent } from "../src/lib/play-intents";
import { createBooking, createClassSessions, createCourt, createVenue } from "../src/lib/store";
import { saveProfile } from "../src/lib/player-profiles";
import { addDays, todayISO } from "../src/lib/time";

const sport = "badminton";
const area = "Petaling Jaya";
const input = () => ({ sport, area, date: addDays(todayISO(), 2), fromHour: 18, toHour: 20, minutes: 60, people: 2, maxShare: 25 });
const read = (body: Record<string, unknown>) => readPlayIntent(body, [sport], [area]);

async function user(n: number) {
  const made = await registerUser({ name: `Intent player ${n}`, email: `play-intent-${n}@example.my`, phone: `017555020${n}`, password: "an example password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

describe("Make It Happen", () => {
  it("uses only explicit valid coarse choices and keeps the party budget in cents", () => {
    const data = input();
    const intent = read({ ...data, near: "3.123,101.456", phone: "0123456789", userId: 9 })!;
    expect(intent).toEqual(data);
    expect(read({ ...data, area: "unknown" })).toBeNull();
    expect(read({ ...data, sport: "unknown" })).toBeNull();
    expect(read({ ...data, date: addDays(todayISO(), 15) })).toBeNull();
    expect(read({ ...data, date: addDays(todayISO(), -1) })).toBeNull();
    expect(read({ ...data, fromHour: 21 })).toBeNull();
    expect(read({ ...data, minutes: 20 })).toBeNull();
    expect(read({ ...data, people: 13 })).toBeNull();
    expect(read({ ...data, maxShare: 1.001 })).toBeNull();
    expect(read({ ...data, maxShare: null })).not.toBeNull();
    expect(courtFitsBudget(50, intent)).toBe(true);
    expect(courtFitsBudget(50.01, intent)).toBe(false);
    const query = Object.fromEntries(new URLSearchParams(intentQuery(intent)));
    expect(intentFromQuery(query, [sport], [area])).toEqual(intent);
    expect(intentCourtSearch(intent, true)).toContain("host=1");
    expect(intentCourtSearch(intent)).not.toContain("host=1");
  });

  it("saves an exact request once, isolates accounts, supports withdrawal and prunes expired requests", async () => {
    const a = await user(1);
    const b = await user(2);
    const intent = read(input())!;
    const id = await savePlayIntent(a.id, intent);
    expect(id).toBeTruthy();
    expect(await savePlayIntent(a.id, intent)).toBe(id);
    expect(await myPlayIntents(a.id)).toEqual([{ id, ...intent }]);
    expect(await myPlayIntents(b.id)).toEqual([]);
    await removePlayIntent(b.id, id!);
    expect(await myPlayIntents(a.id)).toHaveLength(1);
    await removePlayIntent(a.id, id!);
    expect(await myPlayIntents(a.id)).toEqual([]);
    const newId = await savePlayIntent(a.id, intent);
    expect(newId).not.toBe(id);
    await getDb().prepare("UPDATE play_intents SET expires_at = now() - INTERVAL '1 second' WHERE id = ?").run(newId);
    expect(await myPlayIntents(a.id)).toEqual([]);
    await prunePlayIntents();
    expect(await getDb().prepare("SELECT id FROM play_intents WHERE id = ?").get(newId)).toBeUndefined();
  });

  it("combines real public games, budget-fitting court times and venues without revealing booking codes", async () => {
    const host = await user(3);
    const venue = await createVenue({ name: "Intent venue", area, address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
    if (!venue.ok) throw new Error("venue");
    const court = await createCourt({ venueId: venue.venue.id, name: "Court 1", sport, offPeakRate: 30, peakRate: 40 });
    if (!court.ok) throw new Error("court");
    const intent = read(input())!;
    const booked = await createBooking({ courtId: court.court.id, date: intent.date, start: 18 * 60, minutes: 60,
      name: host.name, phone: host.phone, email: host.email, userId: host.id });
    if (!booked.ok) throw new Error(JSON.stringify(booked));
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(booked.booking.id);
    const game = await openGame(host.id, { bookingCode: booked.booking.code, spots: 3, level: null, share: 0, autoAccept: false, visibility: "public" });
    if (!game.ok) throw new Error(JSON.stringify(game));
    const hall = await createCourt({ venueId: venue.venue.id, name: "Hall", sport, offPeakRate: 5, peakRate: 8, capacity: 6 });
    if (!hall.ok) throw new Error("hall");
    const lesson = await createClassSessions({ courtId: hall.court.id, name: "Intent clinic", instructor: "Coach", date: intent.date, start: 19 * 60, end: 20 * 60, capacity: 6, price: 20 });
    if (!lesson.ok) throw new Error(JSON.stringify(lesson));
    const found = await makeItHappen(intent, null, [venue.venue.id]);
    expect(found.games.map(g => g.id)).toContain(game.game.id);
    // Classes come from the classes listing, narrowed to the request.
    expect(found.classes).toEqual([expect.objectContaining({ id: lesson.classes[0].id, price: 20, places: 6, href: `/classes?class=${lesson.classes[0].id}` })]);
    expect((await makeItHappen({ ...intent, maxShare: 10 }, null, [venue.venue.id])).classes).toEqual([]);
    expect((await makeItHappen({ ...intent, people: 7 }, null, [venue.venue.id])).classes).toEqual([]);
    expect((await makeItHappen({ ...intent, area: "Elsewhere" }, null, [venue.venue.id])).classes).toEqual([]);
    expect(found.courts.length).toBeGreaterThan(0);
    expect(found.courts.every(c => c.total <= 50)).toBe(true);
    expect(found.venues.map(v => v.id)).toContain(venue.venue.id);
    expect(JSON.stringify(found)).not.toContain(booked.booking.code);
    const smallerBudget = await makeItHappen({ ...intent, maxShare: 0 }, null, [venue.venue.id]);
    expect(smallerBudget.courts).toEqual([]);
    expect(smallerBudget.games.map(g => g.id)).toContain(game.game.id);
    const later = await makeItHappen({ ...intent, fromHour: 19 }, null, [venue.venue.id]);
    expect(later.games).toEqual([]);
    const tooMany = await makeItHappen({ ...intent, people: 4 }, null, [venue.venue.id]);
    expect(tooMany.games).toEqual([]);
    const viewer = await user(4);
    expect((await makeItHappen(intent, viewer.id, [venue.venue.id])).games.map(g => g.id)).toContain(game.game.id);
    // The request names its own area and budget: a profile's far-away point and lower most-per-share do not hide the game.
    expect((await saveProfile(viewer.id, { near: { lat: 1.35, lng: 103.82 }, maxKm: 5, maxShare: 0 })).ok).toBe(true);
    expect((await makeItHappen(intent, viewer.id, [venue.venue.id])).games.map(g => g.id)).toContain(game.game.id);
    await getDb().prepare("INSERT INTO player_blocks (blocker_id, blocked_id) VALUES (?, ?)").run(host.id, viewer.id);
    expect((await makeItHappen(intent, viewer.id, [venue.venue.id])).games).toEqual([]);
    const scopedOut = await makeItHappen(intent, null, []);
    expect(scopedOut.games).toEqual([]);
    expect(scopedOut.courts).toEqual([]);
    await getDb().prepare("UPDATE open_games SET visibility = 'private' WHERE id = ?").run(game.game.id);
    expect((await makeItHappen(intent, null, [venue.venue.id])).games).toEqual([]);
  });

  it("never refuses removing a request or withdrawing it from venues' demand by a rate limit; saving and agreeing are counted", async () => {
    vi.stubEnv("MYSENAM_MARKETPLACE", "on");
    try {
      const venue = await createVenue({ name: "Intent limits venue", area, address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
      if (!venue.ok) throw new Error("venue");
      if (!(await createCourt({ venueId: venue.venue.id, name: "Court L", sport, offPeakRate: 30, peakRate: 40 })).ok) throw new Error("court");
      const player = await user(7);
      await getDb().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(player.id);
      if (!(await saveProfile(player.id, { adult: true })).ok) throw new Error("profile");
      const cookie = `${SESSION_COOKIE}=${(await createSession(player.id)).token}`;
      const post = (body: unknown) => intents(new NextRequest("http://localhost/api/my/play-intents", {
        method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body),
      }));
      const save = { action: "save", consent: true, ...input() };
      const saved = await post(save);
      expect(saved.status).toBe(201);
      const { id } = await saved.json() as { id: string };
      expect((await post({ action: "demand", id, on: true })).status).toBe(200);
      for (let i = 0; i < 8; i++) expect((await post(save)).status).toBe(201);
      // Ten saves and agreements in the hour: the eleventh is refused, but withdrawing and removing never are.
      expect((await post({ action: "demand", id, on: true })).status).toBe(429);
      expect((await post(save)).status).toBe(429);
      for (let i = 0; i < 3; i++) expect((await post({ action: "demand", id, on: false })).status).toBe(200);
      expect(await myVenueDemandConsents(player.id)).toEqual([]);
      expect((await post({ action: "remove", id })).status).toBe(200);
      expect(await myPlayIntents(player.id)).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
