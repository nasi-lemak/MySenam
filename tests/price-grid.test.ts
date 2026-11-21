import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { setCourtRates } from "../src/lib/dated-changes";
import { addHoliday } from "../src/lib/peak";
import { priceGrid } from "../src/lib/price-grid";
import { closeVenueDay, createCourt, createVenue, getCourt, quoteFor, updateCourt } from "../src/lib/store";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";
import * as gridRoute from "../src/app/api/admin/price-grid/route";

/**
 * The week's prices managers see where they set them (docs/features/pricing.md#a-weeks-prices): each hour priced
 * by the function the quote and the booking price by, so it says what checkout will charge.
 */

const ZONE = "Asia/Kuala_Lumpur";
const at = (h: number) => h * 60;
let venueId: number;
let courtId: number;
let plainCourt: number;
let monday: string;

beforeAll(async () => {
  const made = await createVenue({ name: "Grid Club", area: "PJ", address: "x", phone: "0312349393", openMin: at(8), closeMin: at(22) });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const c = await createCourt({ venueId, name: "Court A", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  const p = await createCourt({ venueId, name: "Court B", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  if (!c.ok || !p.ok) throw new Error("court");
  courtId = c.court.id;
  plainCourt = p.court.id;
  expect((await updateCourt(courtId, { memberOffPeakRate: 15, memberPeakRate: 25 })).ok).toBe(true);
  monday = addDays(todayISO(ZONE), 7);
  while (dayOfWeek(monday) !== 1) monday = addDays(monday, 1);
});

describe("a week's prices", () => {
  it("prices every open hour as the quote does, public and member", async () => {
    const done = await priceGrid({ courtId, from: monday });
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    const { grid } = done;
    expect(grid.days.map((d) => d.weekday)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(grid.rows.map((r) => r.start)).toEqual(Array.from({ length: 14 }, (_, i) => at(8 + i)));
    expect(grid.members).toBe(true);
    for (const row of grid.rows)
      for (const [i, cell] of row.cells.entries()) {
        const q = await quoteFor({ courtId, date: grid.days[i].date, start: row.start, minutes: 60 });
        if (!q.ok) throw new Error(q.error);
        expect(cell?.public).toBe(q.quote.court);
      }
    // Monday 10:00 off-peak, 19:00 peak (6 PM to midnight on weekdays); Saturday all day at peak.
    const ten = grid.rows.find((r) => r.start === at(10))!;
    const seven = grid.rows.find((r) => r.start === at(19))!;
    expect(ten.cells[0]).toEqual({ public: 20, member: 15, peak: false });
    expect(seven.cells[0]).toEqual({ public: 30, member: 25, peak: true });
    expect(ten.cells[5]).toEqual({ public: 30, member: 25, peak: true });
  });

  it("shows no member price where members pay the same", async () => {
    const done = await priceGrid({ courtId: plainCourt, from: monday });
    if (!done.ok) throw new Error(done.error);
    expect(done.grid.members).toBe(false);
    expect(done.grid.rows.every((r) => r.cells.every((c) => c === null || c.member === null))).toBe(true);
  });

  it("marks a holiday, priced like the weekend, and a day the venue is shut", async () => {
    const tuesday = addDays(monday, 1);
    const wednesday = addDays(monday, 2);
    expect((await addHoliday(venueId, { date: tuesday, name: "Hari Raya" })).ok).toBe(true);
    expect((await closeVenueDay(venueId, wednesday, "Floor works")).ok).toBe(true);
    const done = await priceGrid({ courtId, from: monday });
    if (!done.ok) throw new Error(done.error);
    expect(done.grid.days[1]).toMatchObject({ date: tuesday, holiday: "Hari Raya", closed: false });
    expect(done.grid.days[2]).toMatchObject({ date: wednesday, closed: true, holiday: null });
    const ten = done.grid.rows.find((r) => r.start === at(10))!;
    expect(ten.cells[1]).toEqual({ public: 30, member: 25, peak: true });
    expect(ten.cells[2]).toBeNull();
  });

  it("prices each date at the rates set for it", async () => {
    const from = addDays(monday, 7);
    expect((await setCourtRates((await getCourt(plainCourt))!, { from: addDays(from, 3), offPeakRate: 24, peakRate: 34 })).ok).toBe(true);
    const done = await priceGrid({ courtId: plainCourt, from });
    if (!done.ok) throw new Error(done.error);
    const ten = done.grid.rows.find((r) => r.start === at(10))!;
    expect(ten.cells.map((c) => c?.public)).toEqual([20, 20, 20, 24, 24, 34, 34]);
  });
});

describe("the route", () => {
  it("answers the venue's staff, desk included, and nobody else's", async () => {
    const desk = await createAdmin({ name: "Gina Desk", email: "gina@grid.test", password: "desk-password-1", venueId, role: "desk" });
    const other = await createVenue({ name: "Elsewhere", area: "PJ", address: "z", phone: "0312349494" });
    if (!desk.ok || !other.ok) throw new Error("setup");
    const stranger = await createAdmin({ name: "Sam Stranger", email: "sam@elsewhere.test", password: "manager-pass-3", venueId: other.venue.id });
    if (!stranger.ok) throw new Error("stranger");
    const ask = async (adminId: number, query: string) =>
      gridRoute.GET(new NextRequest(`http://localhost/api/admin/price-grid?${query}`, { headers: { cookie: `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(adminId)).token}` } }));
    const ok = await ask(desk.admin.id, `courtId=${courtId}&from=${monday}`);
    expect(ok.status).toBe(200);
    expect((await ok.json()).grid).toMatchObject({ courtId, courtName: "Court A", members: true });
    expect((await ask(stranger.admin.id, `courtId=${courtId}&from=${monday}`)).status).toBe(403);
    expect((await ask(desk.admin.id, `courtId=${courtId}&from=nope`)).status).toBe(400);
  });
});
