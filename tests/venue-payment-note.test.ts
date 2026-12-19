import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { createResources } from "../src/lib/resources";
import { createBookingSeries, createVenue, getVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { venueChangeDetail } from "../src/lib/venue-changes";
import * as venueRoute from "../src/app/api/admin/venues/[id]/route";
import { myBookingView } from "../src/lib/my-booking-view";

/**
 * A venue's own words on how to pay it (B320; docs/features/payments-and-credit.md#how-to-pay-the-venue): set by a
 * manager in the venue's details, optional and short, logged as every change to them is, and carried to where a customer
 * reads a booking still to pay at the counter (what My Booking shows of it).
 */

let venue: number;
let court: number;
let cookie: string;
let n = 0;

const req = (url: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": `10.69.${++n % 250}.${n % 200}`, ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const patch = (body: unknown) =>
  venueRoute.PATCH(req(`http://localhost/api/admin/venues/${venue}`, "PATCH", body, { cookie }), { params: Promise.resolve({ id: String(venue) }) });

beforeAll(async () => {
  const v = await createVenue({ name: "Pay Note Courts", area: "Ampang", address: "2 Jalan Ujian", phone: "03-4251 7788" });
  if (!v.ok) throw new Error("venue");
  venue = v.venue.id;
  const r = await createResources({ venueId: venue, sport: "badminton", name: "Court A", offPeakRate: 20, peakRate: 20 });
  if (!r.ok) throw new Error(r.error);
  court = r.courts[0].id;
  const admin = await createAdmin({ name: "Mona Manager", email: "mona@paynote.test", password: "a long enough password", venueId: venue, role: "manager" });
  if (!admin.ok) throw new Error(admin.error);
  cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(admin.admin.id)).token}`;
});

describe("the venue's note on how to pay it", () => {
  it("is nothing until a manager writes it, is kept trimmed and logged, and blank clears it", async () => {
    expect((await getVenue(venue))?.paymentNote ?? null).toBeNull();
    const saved = await patch({ paymentNote: "  DuitNow to 012-345 6789, or cash at the front desk  " });
    expect(saved.status).toBe(200);
    expect((await saved.json()).venue.paymentNote).toBe("DuitNow to 012-345 6789, or cash at the front desk");
    expect((await getVenue(venue))?.paymentNote).toBe("DuitNow to 012-345 6789, or cash at the front desk");
    const logged = (await getDb()
      .prepare("SELECT detail FROM staff_actions WHERE venue_id = ? AND action = 'settings.changed' ORDER BY id DESC LIMIT 1")
      .all(venue)) as { detail: string }[];
    expect(logged[0]?.detail).toBe(venueChangeDetail(["paymentNote"]));
    // Other details saved later leave it as it is.
    expect((await patch({ address: "3 Jalan Ujian" })).status).toBe(200);
    expect((await getVenue(venue))?.paymentNote).toBe("DuitNow to 012-345 6789, or cash at the front desk");
    // Too long, or not words: refused, and nothing changes.
    expect((await patch({ paymentNote: "x".repeat(301) })).status).toBe(400);
    expect((await patch({ paymentNote: 5 })).status).toBe(400);
    expect((await getVenue(venue))?.paymentNote).toBe("DuitNow to 012-345 6789, or cash at the front desk");
    // Emptied: nothing again.
    expect((await patch({ paymentNote: "   " })).status).toBe(200);
    expect((await getVenue(venue))?.paymentNote ?? null).toBeNull();
  });

  it("goes with what My Booking shows of a booking", async () => {
    expect((await patch({ paymentNote: "Cash or DuitNow at the counter before play" })).status).toBe(200);
    const made = await createBookingSeries({ courtId: court, date: addDays(todayISO(), 3), start: 600, end: 660, weeks: 1, name: "Kay Payer", phone: "0161112233" });
    if (!made.ok) throw new Error(made.error);
    expect((await myBookingView(made.bookings[0])).venue.paymentNote).toBe("Cash or DuitNow at the counter before play");
  });
});
