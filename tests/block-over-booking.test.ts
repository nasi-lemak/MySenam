import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { DELETE as unblock, POST as block } from "../src/app/api/admin/blocks/route";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { createResources } from "../src/lib/resources";
import { createBooking, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import type { Court } from "../src/lib/types";

/**
 * Blocking a court over a booking (OPS-6; docs/architecture/http-api.md): a block goes around what is booked, never
 * over it. Where nothing could be blocked because a booking holds the time, the route refuses with 409 and the
 * bookings' codes rather than answering 200 `{changed: 0}`; where part could, `around` names what it went around;
 * the activity log has `block.added` only when something was blocked, and `block.removed` only when something was
 * released.
 */

let venueId: number;
let court: Court;
let cookie: string;
let code: string;
const date = addDays(todayISO(), 5);
const TEN = 10 * 60;

const req = (method: string, body: unknown) =>
  new NextRequest("http://localhost/api/admin/blocks", {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.21", cookie },
    body: JSON.stringify(body),
  });

const logged = async (action: string) => (await listActivity([venueId], { limit: 200 })).filter((a) => a.action === action).length;

beforeAll(async () => {
  const v = await createVenue({ name: "Block Hall", area: "Cheras", address: "1 Jalan Sekat", phone: "0312349999", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  const made = await createResources({ venueId, sport: "badminton", count: 1, offPeakRate: 20, peakRate: 30 });
  if (!made.ok) throw new Error(made.error);
  court = made.courts[0];
  const booked = await createBooking({ courtId: court.id, date, start: TEN, end: TEN + 60, name: "Booked Player", phone: "0161112222" });
  if (!booked.ok) throw new Error(booked.error);
  code = booked.booking.code;
  const m = await createAdmin({ name: "Mona Manager", email: "mona@blocks.test", password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error("admin");
  cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(m.admin.id)).token}`;
});

describe("blocking a court where it is booked", () => {
  it("refuses with 409 and the booking's code when the whole time asked is booked, and logs nothing", async () => {
    const res = await block(req("POST", { courtId: court.id, date, start: TEN, end: TEN + 60, reason: "Net repair" }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body).toMatchObject({ code: "BLOCKED_BY_BOOKINGS", bookings: [code] });
    expect(body.error).toContain(code);
    // A schedule column (hours) is refused the same way.
    const byHour = await block(req("POST", { courtId: court.id, date, hours: [10] }));
    expect(byHour.status).toBe(409);
    expect(await byHour.json()).toMatchObject({ bookings: [code] });
    expect(await logged("block.added")).toBe(0);
    const blocks = await getDb().prepare("SELECT COUNT(*) AS n FROM blocks WHERE court_id = ?").get(court.id);
    expect(Number((blocks as { n: number }).n)).toBe(0);
  });

  it("blocks around a booking when part of the time is free, naming what it went around, and logs it once", async () => {
    const res = await block(req("POST", { courtId: court.id, date, start: TEN - 60, end: TEN + 120 }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.changed).toBeGreaterThan(0);
    expect(body.around).toEqual([code]);
    expect(await logged("block.added")).toBe(1);
  });

  it("names no booking when free time is blocked", async () => {
    const res = await block(req("POST", { courtId: court.id, date, start: 15 * 60, end: 16 * 60 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ around: [] });
    expect(await logged("block.added")).toBe(2);
  });

  it("logs a release only when block time was taken off", async () => {
    const nothing = await unblock(req("DELETE", { courtId: court.id, date, start: 20 * 60, end: 21 * 60 }));
    expect(nothing.status).toBe(200);
    expect((await nothing.json()).changed).toBe(0);
    expect(await logged("block.removed")).toBe(0);
    const released = await unblock(req("DELETE", { courtId: court.id, date, start: 15 * 60, end: 16 * 60 }));
    expect((await released.json()).changed).toBeGreaterThan(0);
    expect(await logged("block.removed")).toBe(1);
  });
});
