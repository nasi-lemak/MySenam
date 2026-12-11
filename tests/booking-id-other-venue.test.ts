import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { POST as signWaiverRoute } from "../src/app/api/admin/waiver/sign/route";
import { POST as checkConcessionRoute } from "../src/app/api/admin/concessions/check/route";
import { POST as chargeRoute } from "../src/app/api/admin/accounts/charge/route";

/**
 * Staff routes that find a booking by its id (S39): another venue's booking answers exactly as an id that does not
 * exist (404, *Booking not found.*), as the routes by code have since 10 December 2026, so staff at one venue never
 * learn that an id is a booking at another; and nothing is written or logged for it. Their own venue's booking is
 * still found.
 */

let seq = 0;
let venueA: number;
let venueB: number;
let mineId: number;
let theirsId: number;
let unknownId: number;
let deskA: string;

async function staff(venueId: number, role: "manager" | "desk") {
  const made = await createAdmin({ name: `Staff ${++seq}`, email: `staff${seq}@by-id.test`, password: "a long enough password", venueId, role });
  if (!made.ok) throw new Error(made.error);
  return `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}`;
}

beforeAll(async () => {
  const a = await createVenue({ name: "Own Hall", area: "PJ", address: "1 Jalan Satu", phone: "0312345611" });
  const b = await createVenue({ name: "Other Hall", area: "KL", address: "2 Jalan Dua", phone: "0312345612" });
  if (!a.ok || !b.ok) throw new Error("venue");
  venueA = a.venue.id;
  venueB = b.venue.id;
  const courtA = await createCourt({ venueId: venueA, name: "A1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  const courtB = await createCourt({ venueId: venueB, name: "B1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!courtA.ok || !courtB.ok) throw new Error("court");
  const date = addDays(todayISO(), 3);
  const mine = await createBooking({ courtId: courtA.court.id, date, hours: [10], name: "Own Player", phone: "0161230001" });
  const theirs = await createBooking({ courtId: courtB.court.id, date, hours: [10], name: "Their Player", phone: "0161230002" });
  if (!mine.ok || !theirs.ok) throw new Error("booking");
  mineId = mine.booking.id;
  theirsId = theirs.booking.id;
  unknownId = theirsId + 10_000;
  deskA = await staff(venueA, "desk");
});

const post = (handler: (req: NextRequest) => Promise<Response>, path: string, body: unknown, cookie = deskA) =>
  handler(new NextRequest(`http://localhost${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) }));

const answer = async (res: Response) => ({ status: res.status, body: await res.json() });

const ROUTES: [string, (req: NextRequest) => Promise<Response>, string, (id: number) => Record<string, unknown>][] = [
  ["waiver/sign", signWaiverRoute, "/api/admin/waiver/sign", (id) => ({ bookingId: id })],
  ["concessions/check", checkConcessionRoute, "/api/admin/concessions/check", (id) => ({ bookingId: id, outcome: "seen" })],
  ["accounts/charge", chargeRoute, "/api/admin/accounts/charge", (id) => ({ bookingId: id, accountId: 1 })],
];

describe("another venue's booking id at the staff routes by id", () => {
  for (const [name, handler, path, body] of ROUTES) {
    it(`${name}: answered as an unknown id, 404 with the same words`, async () => {
      const unknown = await answer(await post(handler, path, body(unknownId)));
      const theirs = await answer(await post(handler, path, body(theirsId)));
      expect(unknown).toEqual({ status: 404, body: { error: "Booking not found." } });
      expect(theirs).toEqual(unknown);
    });
  }

  it("writes and logs nothing for the other venue's booking", async () => {
    const signed = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM waiver_signatures WHERE booking_id = ?").get(theirsId)) as { n: number };
    expect(Number(signed.n)).toBe(0);
    const theirs = (await getDb().prepare("SELECT account_id FROM bookings WHERE id = ?").get(theirsId)) as { account_id: number | null };
    expect(theirs.account_id).toBeNull();
    expect(await listActivity([venueA, venueB], { limit: 200 })).toEqual([]);
  });

  it("still finds the venue's own booking (the waiver route answers past the lookup)", async () => {
    const own = await post(signWaiverRoute, "/api/admin/waiver/sign", { bookingId: mineId });
    // Own Hall asks for no waiver: refused for that, not as an unknown booking.
    expect(own.status).toBe(409);
  });
});
