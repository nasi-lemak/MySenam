import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { demandReport } from "../src/lib/demand-report";
import { getDb } from "../src/lib/db";
import { authenticateAdmin, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { applyPromo, createBooking, createCourt, createPromoCode, createVenue, adminCancelBooking, joinSlotWaitlist } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

describe("recorded promotion and queue demand", () => {
  it("attributes standing uses and queue statuses to service dates and the actual venue", async () => {
    await ensureBootstrapAdmin();
    const adminId = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!.id;
    const date = addDays(todayISO(), 4);
    const make = async (name: string) => {
      const v = await createVenue({ name, area: "Ipoh", address: "Test address", phone: "0555551234", openHour: 8, closeHour: 22 });
      if (!v.ok) throw new Error(v.error);
      const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
      if (!c.ok) throw new Error(c.error);
      return { venueId: v.venue.id, courtId: c.court.id };
    };
    const a = await make("Demand A");
    const b = await make("Demand B");
    const book = async (courtId: number, hour: number, phone: string) => {
      const result = await createBooking({ courtId, date, hours: [hour], name: "Player", phone });
      if (!result.ok) throw new Error(result.error);
      return result.booking;
    };
    for (const venueId of [a.venueId, b.venueId]) {
      const p = await createPromoCode({ venueId, code: "DEMAND10", description: "Ten percent", kind: "percent", value: 10, validFrom: todayISO(), validTo: addDays(date, 7), adminId });
      if (!p.ok) throw new Error(p.error);
    }
    const first = await book(a.courtId, 10, "0125552101");
    const test = await book(a.courtId, 11, "0125552102");
    const cancelled = await book(a.courtId, 12, "0125552103");
    const other = await book(b.courtId, 10, "0125552104");
    for (const x of [first, test, cancelled, other]) expect(await applyPromo(x.id, "DEMAND10")).toMatchObject({ ok: true });
    await getDb().prepare("UPDATE bookings SET test = false WHERE id IN (?, ?, ?)").run(first.id, cancelled.id, other.id);
    await getDb().prepare("UPDATE bookings SET test = true WHERE id = ?").run(test.id);
    await adminCancelBooking(cancelled.code);
    for (const [courtId, phone, status] of [[a.courtId, "0125552201", "expired"], [a.courtId, "0125552202", "claimed"], [b.courtId, "0125552203", "waiting"]] as const) {
      const result = await joinSlotWaitlist({ courtId, date, startHour: 10, endHour: 11, name: "Waiting player", phone });
      if (!result.ok) throw new Error(result.error);
      await getDb().prepare("UPDATE waitlist SET status = ? WHERE id = ?").run(status, result.entry.id);
    }
    const report = await demandReport(a.venueId, date, date);
    expect(report.promotionCount).toBe(1);
    expect(report.promotions).toEqual([expect.objectContaining({ code: "DEMAND10", bookings: 1, discount: 2, bookedValue: 18 })]);
    expect(report.queues).toEqual([{ courtId: a.courtId, courtName: "Court 1", kind: "slot", waiting: 0, offered: 0, claimed: 1, expired: 1, cancelled: 0, expiredDates: 1, lastExpiredDate: date }]);
    expect((await demandReport(b.venueId, date, date)).queues).toEqual([expect.objectContaining({ courtId: b.courtId, waiting: 1, expired: 0 })]);
    expect(await demandReport(a.venueId, addDays(date, 1), addDays(date, 1))).toEqual({ promotions: [], promotionCount: 0, queues: [] });
    expect(JSON.stringify(report)).not.toContain("012555");
  });
});
