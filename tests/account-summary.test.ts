import { beforeAll, describe, expect, it, vi } from "vitest";
import { joinReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { GET as summaryRoute } from "../src/app/api/my/summary/route";
import { GET as bookingsRoute } from "../src/app/api/my/bookings/route";
import { POST as myCancelRoute } from "../src/app/api/my/bookings/cancel/route";
import { ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { openGame } from "../src/lib/games";
import { addManaged } from "../src/lib/managed-people";
import { createBooking, createCourt, createVenue, getBookingById, topUpWallet } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * The account hub's first screen in one answer (`GET /api/my/summary`, lib/account-summary.ts; FAM-15, SYS-P2): the
 * account's bookings and the headlines of its money and family, so nothing on the page waits on another request; and
 * the cancel preview on the account (`POST /api/my/bookings/cancel` with `preview`), which says where the money goes
 * and the open game cancelling calls off, with how many players are told (FAM-07, PLY-06), writing nothing.
 */

let courtId: number;
let venueId: number;
let adminId: number;
let n = 0;

async function account(name: string): Promise<User & { cookie: string }> {
  n++;
  const made = await registerUser({ name, email: `sum${n}@example.my`, phone: `01250${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

const get = (handler: (req: NextRequest) => Promise<Response>, url: string, cookie: string | null) =>
  handler(new NextRequest(`http://localhost${url}`, { headers: cookie ? { cookie } : {} }));
const post = (url: string, cookie: string, body: object) =>
  myCancelRoute(new NextRequest(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) }));

async function book(who: User, hour: number) {
  const made = await createBooking({ courtId, date: addDays(todayISO(), 4), hours: [hour], name: who.name, phone: who.phone, userId: who.id });
  if (!made.ok) throw new Error(JSON.stringify(made));
  return made.booking;
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  adminId = ((await getDb().prepare("SELECT id FROM admins ORDER BY id LIMIT 1").get()) as { id: number }).id;
  const venue = await createVenue({ name: "Summary Hall", area: "PJ", address: "2 Jalan Ringkas", phone: "0312340000" });
  if (!venue.ok) throw new Error("venue");
  venueId = venue.venue.id;
  const court = await createCourt({ venueId, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!court.ok) throw new Error("court");
  courtId = court.court.id;
});

describe("the account's summary", () => {
  it("is the account's alone: asked signed out, it is refused", async () => {
    const res = await get(summaryRoute, "/api/my/summary", null);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("holds the bookings, as the bookings route lists them, and the money and family headlines, never cached", async () => {
    const me = await account("Summary Mum");
    const mine = await book(me, 9);
    const topped = await topUpWallet({ userId: me.id, amount: 30, adminId, venueId });
    if (!topped.ok) throw new Error(topped.error);
    const added = await addManaged(me.id, { displayName: "Arjun", birthYear: 2016, relationship: "parent", authority: true });
    expect(added).toMatchObject({ ok: true });

    const res = await get(summaryRoute, "/api/my/summary", me.cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = await res.json();
    expect(body.user).toMatchObject({ id: me.id, name: "Summary Mum" });
    expect(body.user.passwordHash).toBeUndefined();
    expect(body.bookings.map((b: { code: string }) => b.code)).toEqual([mine.code]);
    const listed = await (await get(bookingsRoute, "/api/my/bookings", me.cookie)).json();
    expect(listed.bookings.map((b: { code: string }) => b.code)).toEqual([mine.code]);
    expect(body.money.credit.reduce((s: number, c: { balance: number }) => s + c.balance, 0)).toBe(30);
    expect(body.money).toMatchObject({ passes: 0, memberships: 0 });
    expect(body.money.receipts).toBeGreaterThanOrEqual(1);
    expect(body.family).toEqual({ people: 1, toAnswer: 0 });
  });
});

describe("the cancel preview on the account", () => {
  it("names the open game cancelling calls off, with the players told, and writes nothing", async () => {
    const host = await account("Summary Host");
    const guest = await account("Summary Guest");
    const booking = await book(host, 11);
    const opened = await openGame(host.id, { bookingCode: booking.code, spots: 2, level: null, share: 5, autoAccept: false });
    if (!opened.ok) throw new Error(opened.error);

    let res = await post("/api/my/bookings/cancel", host.cookie, { bookingId: booking.id, preview: true });
    expect(res.status).toBe(200);
    expect((await res.json()).preview).toMatchObject({ refund: 0, how: "none", game: { id: opened.game.id, told: 0 } });

    expect(await joinReviewed(guest, opened.game.id)).toMatchObject({ ok: true });
    res = await post("/api/my/bookings/cancel", host.cookie, { bookingId: booking.id, preview: true });
    expect((await res.json()).preview.game).toEqual({ id: opened.game.id, told: 1 });
    expect((await getBookingById(booking.id))!.status).toBe("confirmed");

    // Another account's booking is not previewed.
    const other = await post("/api/my/bookings/cancel", guest.cookie, { bookingId: booking.id, preview: true });
    expect(other.status).toBeGreaterThanOrEqual(400);
    expect((await other.json()).preview).toBeUndefined();
  });

  it("has no game on a booking without one", async () => {
    const me = await account("Summary Plain");
    const booking = await book(me, 13);
    const res = await post("/api/my/bookings/cancel", me.cookie, { bookingId: booking.id, preview: true });
    expect((await res.json()).preview.game).toBeNull();
  });
});
