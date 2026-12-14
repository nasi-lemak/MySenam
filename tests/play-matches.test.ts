import { describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { openGame, setPlayerLevel } from "../src/lib/games";
import { saveProfile } from "../src/lib/player-profiles";
import { savePlayIntent, removePlayIntent } from "../src/lib/play-intents";
import { commonPlay, matchableIntent } from "../src/lib/play-match-rules";
import { acceptPlayMatch, linkPlayMatchGame, myMatchConsent, myPlayMatches, playMatchNoticeStillAllowed, proposePlayMatches, setPlayMatchConsent } from "../src/lib/play-matches";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import type { PlayIntent } from "../src/lib/play-intent";

const intent = (): PlayIntent => ({ sport: "badminton", area: "Petaling Jaya", date: addDays(todayISO(), 2),
  fromHour: 18, toHour: 20, minutes: 60, people: 1, maxShare: 25 });

async function player(n: number, adult: boolean) {
  const made = await registerUser({ name: `Match player ${n}`, email: `play-match-${n}@example.my`, phone: `017555030${n}`, password: "an example password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(made.user.id);
  const profile = await saveProfile(made.user.id, { adult });
  if (!profile.ok) throw new Error(profile.error);
  return made.user;
}

describe("Intelligent play matching", () => {
  it("uses the intersection of exact dates, areas, sport, duration, start windows and individual budgets", () => {
    const a = intent();
    expect(commonPlay(a, { ...a, fromHour: 19, toHour: 22, maxShare: 20 })).toEqual({ ...a, fromHour: 19, toHour: 20, people: 2, maxShare: 20 });
    expect(commonPlay(a, { ...a, fromHour: 21, toHour: 22 })).toBeNull();
    expect(commonPlay(a, { ...a, date: addDays(todayISO(), 3) })).toBeNull();
    expect(commonPlay(a, { ...a, area: "Shah Alam" })).toBeNull();
    expect(commonPlay(a, { ...a, minutes: 90 })).toBeNull();
    expect(commonPlay(a, { ...a, sport: "tennis" })).toBeNull();
    expect(matchableIntent({ ...a, people: 2 })).toBe(false);
    expect(matchableIntent({ ...a, maxShare: null })).toBe(false);
    expect(matchableIntent({ ...a, sport: "football" })).toBe(false);
  });

  it("requires separate consent, protects the pair, rechecks eligibility and hands off only after mutual acceptance", async () => {
    vi.stubEnv("MYSENAM_MARKETPLACE", "on");
    try {
      const db = getDb();
      const a = await player(1, true);
      const b = await player(2, true);
      const outsider = await player(3, false);
      const venue = await createVenue({ name: "Matching venue", area: intent().area, address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
      if (!venue.ok) throw new Error("venue");
      const court = await createCourt({ venueId: venue.venue.id, name: "Matching court", sport: "badminton", offPeakRate: 30, peakRate: 40 });
      if (!court.ok) throw new Error("court");
      const aId = (await savePlayIntent(a.id, intent()))!;
      const bId = (await savePlayIntent(b.id, { ...intent(), fromHour: 19 }))!;
      const outsiderId = (await savePlayIntent(outsider.id, intent()))!;
      expect(await proposePlayMatches()).toBe(0);
      expect(await setPlayMatchConsent(outsider.id, outsiderId, true)).toBe(false);
      expect(await setPlayMatchConsent(b.id, aId, true)).toBe(false);
      expect(await setPlayMatchConsent(a.id, aId, true)).toBe(true);
      expect(await proposePlayMatches()).toBe(0);
      expect(await setPlayMatchConsent(b.id, bId, true)).toBe(true);
      await db.prepare("INSERT INTO player_blocks (blocker_id, blocked_id) VALUES (?, ?)").run(b.id, a.id);
      expect(await proposePlayMatches()).toBe(0);
      await db.prepare("DELETE FROM player_blocks WHERE blocker_id = ? AND blocked_id = ?").run(b.id, a.id);
      await setPlayerLevel(a.id, "badminton", "beginner");
      await setPlayerLevel(b.id, "badminton", "competitive");
      expect(await proposePlayMatches()).toBe(0);
      await setPlayerLevel(b.id, "badminton", "beginner");
      expect(await proposePlayMatches()).toBe(1);
      expect(await proposePlayMatches()).toBe(0);
      const ma = (await myPlayMatches(a.id))[0];
      const mb = (await myPlayMatches(b.id))[0];
      expect(ma.id).toBe(mb.id);
      expect(ma.organiser).not.toBe(mb.organiser);
      expect(ma.startMin).toBeGreaterThanOrEqual(19 * 60);
      expect(ma.quotedTotal).toBeLessThanOrEqual(50);
      expect(ma.bookHref).toBeNull();
      expect(mb.gameHref).toBeNull();
      expect(await myPlayMatches(outsider.id)).toEqual([]);
      expect(JSON.stringify(ma)).not.toContain(b.email);
      expect(JSON.stringify(ma)).not.toContain(b.phone);
      expect(JSON.stringify(ma)).not.toContain(bId);
      expect(await acceptPlayMatch(outsider.id, ma.id)).toBe(false);
      expect(await linkPlayMatchGame(a.id, ma.id, 12345)).toBe(false);
      const notice = await db.prepare("SELECT dedupe_key FROM messages WHERE recipient = ? AND dedupe_key LIKE 'play-match:%'").get(a.email) as { dedupe_key: string };
      expect(await playMatchNoticeStillAllowed(notice.dedupe_key, a.email)).toBe(true);
      expect(await playMatchNoticeStillAllowed(notice.dedupe_key, b.email)).toBe(false);
      expect(await acceptPlayMatch(a.id, ma.id)).toBe(true);
      expect((await myPlayMatches(a.id))[0].bothAccepted).toBe(false);
      expect(await playMatchNoticeStillAllowed(notice.dedupe_key, a.email)).toBe(false);
      expect(await acceptPlayMatch(b.id, ma.id)).toBe(true);
      const organiser = ma.organiser ? a : b;
      const guest = ma.organiser ? b : a;
      const ready = (await myPlayMatches(organiser.id))[0];
      expect(ready.bothAccepted).toBe(true);
      expect(ready.bookHref).toContain("/venue/");
      expect((await myPlayMatches(guest.id))[0].bookHref).toBeNull();
      const booked = await createBooking({ courtId: court.court.id, date: ready.date, start: ready.startMin, minutes: ready.minutes,
        name: organiser.name, phone: organiser.phone, email: organiser.email, userId: organiser.id });
      if (!booked.ok) throw new Error(JSON.stringify(booked));
      await db.prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(booked.booking.id);
      const game = await openGame(organiser.id, { bookingCode: booked.booking.code, spots: 1, level: null, share: 0, autoAccept: false, visibility: "public" });
      if (!game.ok) throw new Error(JSON.stringify(game));
      expect(await linkPlayMatchGame(guest.id, ma.id, game.game.id)).toBe(false);
      expect(await linkPlayMatchGame(organiser.id, ma.id, game.game.id)).toBe(true);
      expect((await myPlayMatches(guest.id))[0].gameHref).toBe(`/games?game=${game.game.id}`);
      await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(booked.booking.id);
      expect((await myPlayMatches(guest.id))[0].gameHref).toBeNull();
      await removePlayIntent(a.id, aId);
      expect(await myPlayMatches(b.id)).toEqual([]);
      expect(await myMatchConsent(b.id)).toEqual({ id: bId, consumed: true });
      expect(await proposePlayMatches()).toBe(0);
      expect(await setPlayMatchConsent(b.id, bId, false)).toBe(true);
      expect(await myMatchConsent(b.id)).toBeNull();
      expect(await db.prepare("SELECT id FROM play_match_proposals WHERE id = ?").get(ma.id)).toBeUndefined();
    } finally { vi.unstubAllEnvs(); }
  });
});
