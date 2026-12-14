import { describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { registerUser } from "../src/lib/auth";
import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { GET as fillRead, POST as fillApprove } from "../src/app/api/admin/court-fill/route";
import { rateLimitSubject } from "../src/lib/rate-limit";
import { getDb } from "../src/lib/db";
import { saveProfile } from "../src/lib/player-profiles";
import { savePlayIntent, removePlayIntent } from "../src/lib/play-intents";
import { demandBand, setVenueDemandConsent, venueDemandBand } from "../src/lib/court-fill-demand";
import { approveFillOffer, courtFillOffers, courtFillReport, fillDateAllowed } from "../src/lib/court-fill";
import { createVenue, createCourt, createBooking, quotePromo } from "../src/lib/store";
import { createOutage } from "../src/lib/outages";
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
      const cheaper = await createCourt({ venueId, name: "Court B", sport, offPeakRate: 35, peakRate: 55 });
      if (!cheaper.ok) throw new Error(cheaper.error);
      const shut = await createCourt({ venueId, name: "Court C", sport, offPeakRate: 30, peakRate: 50 });
      if (!shut.ok) throw new Error(shut.error);
      const manager = await createAdmin({ name: "Fill manager", email: "fill-manager@example.my", password: "example password", venueId });
      if (!manager.ok) throw new Error(manager.error);
      const admin = manager.admin;
      // A court out of use that day is neither free nor open (the booking board's own outage rule).
      expect((await createOutage({ courtId: shut.court.id, startsOn: date, endsOn: date, adminId: admin.id })).ok).toBe(true);
      expect(await courtFillReport({ ...admin, role: "desk" }, venueId, sport, date)).toBeNull();
      expect(await courtFillReport({ ...admin, venueIds: [] }, venueId, sport, date)).toBeNull();
      const report = (await courtFillReport(admin, venueId, sport, date))!;
      expect(report.demand).toBe("5–9");
      // Every free court-hour, not one result per start: two open courts from 08:00 to 23:00.
      expect(report.bookable).toBe(true);
      expect(report.openCourtHours).toBe(2 * 15);
      expect(report.freeCourtHours).toBe(2 * report.slots.length);
      expect(report.slots.every(s => s.freeCourts === 2)).toBe(true);
      expect(JSON.stringify(report)).not.toContain(users[0].email);
      expect(JSON.stringify(report)).not.toContain(users[0].request);
      const slot = report.slots.find(s => s.offPeak)!;
      expect(slot).toBeTruthy();
      // The cheapest free court is quoted, as the board prices it.
      expect(slot.courtName).toBe("Court B");
      expect(slot.total).toBe(35);
      expect(report.slots.find(s => !s.offPeak)?.total).toBe(55);
      const input = { venueId, sport, date, startMin: slot.startMin, percent: 10, expectedTotal: slot.total! };
      expect(await approveFillOffer({ ...admin, role: "desk" }, input)).toBeNull();
      expect(await approveFillOffer(admin, { ...input, percent: 100 })).toBeNull();
      expect(await approveFillOffer(admin, { ...input, expectedTotal: slot.total! + 1 })).toBeNull();
      const peakSlot = report.slots.find(s => !s.offPeak)!;
      expect(await approveFillOffer(admin, { ...input, startMin: peakSlot.startMin, expectedTotal: peakSlot.total! })).toBeNull();
      const messagesBefore = await db.prepare("SELECT COUNT(*)::int AS n FROM marketing_campaigns").get();
      const offer = (await approveFillOffer(admin, input))!;
      expect(offer.code).toMatch(/^FILL-/);
      // Good for as many bookings as courts were free, one each.
      expect(offer.maxUses).toBe(2);
      expect(await approveFillOffer(admin, input)).toBeNull();
      const q = { venueId, code: offer.code, sport, date, hours: 1, startMin: slot.startMin, endMin: slot.startMin + 60, price: slot.total! };
      expect((await quotePromo(q)).ok).toBe(true);
      expect((await quotePromo({ ...q, startMin: q.startMin + 60, endMin: q.endMin + 60 })).ok).toBe(false);
      expect((await quotePromo({ ...q, date: addDays(date, 1) })).ok).toBe(false);
      expect(await db.prepare("SELECT COUNT(*)::int AS n FROM marketing_campaigns").get()).toEqual(messagesBefore);
      const u = users[0];
      const booking = await createBooking({ courtId: c.court.id, date, start: slot.startMin, minutes: 60, userId: u.id, name: u.name, phone: u.phone, email: u.email });
      expect(booking.ok).toBe(true);
      const after = (await courtFillReport(admin, venueId, sport, date))!;
      expect(after.freeCourtHours).toBe(report.freeCourtHours - 1);
      expect(after.slots.find(s => s.startMin === slot.startMin)).toMatchObject({ freeCourts: 1, courtName: "Court B", offer: { code: offer.code } });
      const second = await createBooking({ courtId: cheaper.court.id, date, start: slot.startMin, minutes: 60, userId: users[1].id, name: users[1].name, phone: users[1].phone, email: users[1].email });
      expect(second.ok).toBe(true);
      expect((await courtFillReport(admin, venueId, sport, date))!.slots.some(s => s.startMin === slot.startMin)).toBe(false);
      expect((await courtFillOffers(admin, venueId, sport, date))[0].code).toBe(offer.code);
      await removePlayIntent(users[4].id, users[4].request);
      expect(await venueDemandBand(area, sport, date)).toBeNull();
    } finally { vi.unstubAllEnvs(); }
  });

  it("counts a manager's reads of empty hours in Fill's own limit, not the group plans' votes", async () => {
    vi.stubEnv("MYSENAM_MARKETPLACE", "on");
    try {
      const v = await createVenue({ name: "Fill limit venue", area: "Fill limit area", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
      if (!v.ok) throw new Error(v.error);
      const manager = await createAdmin({ name: "Fill limit manager", email: "fill-limit-manager@example.my", password: "example password", venueId: v.venue.id });
      if (!manager.ok) throw new Error(manager.error);
      const cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(manager.admin.id)).token}`;
      const read = () => fillRead(new NextRequest(`http://localhost/api/admin/court-fill?venueId=${v.venue.id}&sport=badminton&date=${addDays(todayISO(), 1)}`, { headers: { cookie } }));
      expect((await read()).status).not.toBe(429);
      // The group plans' vote bucket for this account is no part of it; Fill's own, used up, is.
      for (let i = 0; i < 40; i++) await rateLimitSubject("planVote", `court-fill-read:${manager.admin.id}`);
      expect((await read()).status).not.toBe(429);
      for (let i = 0; i < 30; i++) await rateLimitSubject("courtFillRead", `admin:${manager.admin.id}`);
      expect((await read()).status).toBe(429);
    } finally { vi.unstubAllEnvs(); }
  });

  it("answers a manager for their own venue only, and never the desk", async () => {
    vi.stubEnv("MYSENAM_MARKETPLACE", "on");
    try {
      const mine = await createVenue({ name: "Fill own venue", area: "Fill own area", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
      const theirs = await createVenue({ name: "Fill their venue", area: "Fill their area", address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
      if (!mine.ok || !theirs.ok) throw new Error("venue");
      const cookieOf = async (role: "manager" | "desk") => {
        const made = await createAdmin({ name: "Fill " + role, email: `fill-scope-${role}@example.my`, password: "example password", venueId: mine.venue.id, role });
        if (!made.ok) throw new Error(made.error);
        return `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}`;
      };
      const manager = await cookieOf("manager");
      const desk = await cookieOf("desk");
      const date = addDays(todayISO(), 1);
      const read = (cookie: string, venueId: number) => fillRead(new NextRequest(`http://localhost/api/admin/court-fill?venueId=${venueId}&sport=badminton&date=${date}`, { headers: { cookie } }));
      const approve = (cookie: string, venueId: number) => fillApprove(new NextRequest("http://localhost/api/admin/court-fill", {
        method: "POST", headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ venueId, sport: "badminton", date, startMin: 600, percent: 10, expectedTotal: 30, confirmed: true }),
      }));
      expect((await read(manager, theirs.venue.id)).status).toBe(403);
      expect((await approve(manager, theirs.venue.id)).status).toBe(403);
      expect((await read(desk, mine.venue.id)).status).toBe(403);
      expect((await approve(desk, mine.venue.id)).status).toBe(403);
    } finally { vi.unstubAllEnvs(); }
  });
});
