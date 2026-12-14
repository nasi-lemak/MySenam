import { describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { registerUser } from "../src/lib/auth";
import { createAdmin } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { saveProfile } from "../src/lib/player-profiles";
import { savePlayIntent, removePlayIntent } from "../src/lib/play-intents";
import { demandBand, setVenueDemandConsent, venueDemandBand } from "../src/lib/court-fill-demand";
import { approveFillOffer, courtFillOffers, courtFillReport, fillDateAllowed } from "../src/lib/court-fill";
import { createVenue, createCourt, createBooking, quotePromo } from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import type { PlayIntent } from "../src/lib/play-intent";

describe("Fill My Empty Courts", () => {
  it("suppresses small cohorts and accepts only dates in the bounded window", () => {
    expect([0, 1, 4, 5, 9, 10, 19, 20, 49, 50].map(demandBand)).toEqual([null, null, null, "5–9", "5–9", "10–19", "10–19", "20–49", "20–49", "50+"]);
    const today = todayISO();
    expect(fillDateAllowed(today, today)).toBe(true);
    expect(fillDateAllowed(addDays(today, 6), today)).toBe(true);
    expect(fillDateAllowed(addDays(today, 7), today)).toBe(false);
    expect(fillDateAllowed(addDays(today, -1), today)).toBe(false);
  });

  it("keeps consent separate, counts distinct accounts, and creates only manager-approved restricted offers", async () => {
    vi.stubEnv("MYSENAM_MARKETPLACE", "on");
    try {
      const db = getDb();
      const area = "Fill test area";
      const sport = "badminton";
      const today = todayISO();
      const date = Array.from({ length: 6 }, (_, i) => addDays(today, i + 1)).find(d => dayOfWeek(d) > 0 && dayOfWeek(d) < 6)!;
      const base: PlayIntent = { area, sport, date, fromHour: 9, toHour: 16, minutes: 60, people: 2, maxShare: 25 };
      const users: { id: number; email: string; name: string; phone: string; request: string }[] = [];
      for (let i = 0; i < 6; i++) {
        const made = await registerUser({ name: "Fill player " + i, email: `fill-player-${i}@example.my`, phone: "017555040" + i, password: "example password" });
        if (!made.ok) throw new Error(made.error);
        const u = made.user;
        await db.prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(u.id);
        const profile = await saveProfile(u.id, { adult: i < 5 });
        if (!profile.ok) throw new Error(profile.error);
        const request = (await savePlayIntent(u.id, base))!;
        users.push({ ...u, request });
      }
      expect(await venueDemandBand(area, sport, date)).toBeNull();
      for (const u of users.slice(0, 4)) expect(await setVenueDemandConsent(u.id, u.request, true)).toBe(true);
      expect(await venueDemandBand(area, sport, date)).toBeNull();
      const duplicate = (await savePlayIntent(users[0].id, { ...base, fromHour: 10 }))!;
      await setVenueDemandConsent(users[0].id, duplicate, true);
      expect(await venueDemandBand(area, sport, date)).toBeNull();
      expect(await setVenueDemandConsent(users[0].id, users[4].request, true)).toBe(false);
      expect(await setVenueDemandConsent(users[5].id, users[5].request, true)).toBe(false);
      expect(await setVenueDemandConsent(users[4].id, users[4].request, true)).toBe(true);
      expect(await venueDemandBand(area, sport, date)).toBe("5–9");
      expect(await venueDemandBand(area, "tennis", date)).toBeNull();
      await setVenueDemandConsent(users[4].id, users[4].request, false);
      expect(await venueDemandBand(area, sport, date)).toBeNull();
      await setVenueDemandConsent(users[4].id, users[4].request, true);

      const v = await createVenue({ name: "Fill venue", area, address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
      if (!v.ok) throw new Error(v.error);
      const venueId = v.venue.id;
      const c = await createCourt({ venueId, name: "Court A", sport, offPeakRate: 40, peakRate: 60 });
      if (!c.ok) throw new Error(c.error);
      const manager = await createAdmin({ name: "Fill manager", email: "fill-manager@example.my", password: "example password", venueId });
      if (!manager.ok) throw new Error(manager.error);
      const admin = manager.admin;
      expect(await courtFillReport({ ...admin, role: "desk" }, venueId, sport, date)).toBeNull();
      expect(await courtFillReport({ ...admin, venueIds: [] }, venueId, sport, date)).toBeNull();
      const report = (await courtFillReport(admin, venueId, sport, date))!;
      expect(report.demand).toBe("5–9");
      expect(report.sampledHours).toBeGreaterThan(0);
      expect(JSON.stringify(report)).not.toContain(users[0].email);
      expect(JSON.stringify(report)).not.toContain(users[0].request);
      const slot = report.slots.find(s => s.offPeak)!;
      expect(slot).toBeTruthy();
      const input = { venueId, sport, date, startMin: slot.startMin, percent: 10, expectedTotal: slot.total };
      expect(await approveFillOffer({ ...admin, role: "desk" }, input)).toBeNull();
      expect(await approveFillOffer(admin, { ...input, percent: 100 })).toBeNull();
      expect(await approveFillOffer(admin, { ...input, expectedTotal: slot.total + 1 })).toBeNull();
      const messagesBefore = await db.prepare("SELECT COUNT(*)::int AS n FROM marketing_campaigns").get();
      const offer = (await approveFillOffer(admin, input))!;
      expect(offer.code).toMatch(/^FILL-/);
      expect(await approveFillOffer(admin, input)).toBeNull();
      const q = { venueId, code: offer.code, sport, date, hours: 1, startMin: slot.startMin, endMin: slot.startMin + 60, price: slot.total };
      expect((await quotePromo(q)).ok).toBe(true);
      expect((await quotePromo({ ...q, startMin: q.startMin + 60, endMin: q.endMin + 60 })).ok).toBe(false);
      expect((await quotePromo({ ...q, date: addDays(date, 1) })).ok).toBe(false);
      expect(await db.prepare("SELECT COUNT(*)::int AS n FROM marketing_campaigns").get()).toEqual(messagesBefore);
      const u = users[0];
      const booking = await createBooking({ courtId: c.court.id, date, start: slot.startMin, minutes: 60, userId: u.id, name: u.name, phone: u.phone, email: u.email });
      expect(booking.ok).toBe(true);
      expect((await courtFillReport(admin, venueId, sport, date))!.slots.some(s => s.startMin === slot.startMin)).toBe(false);
      expect((await courtFillOffers(admin, venueId, sport, date))[0].code).toBe(offer.code);
      await removePlayIntent(users[4].id, users[4].request);
      expect(await venueDemandBand(area, sport, date)).toBeNull();
    } finally { vi.unstubAllEnvs(); }
  });
});
