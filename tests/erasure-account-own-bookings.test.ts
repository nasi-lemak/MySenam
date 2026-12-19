import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { eraseCustomer, exportCustomerData } from "../src/lib/privacy";
import { accountHasBooking, createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * An account's data download and its closing take every booking the account lists as its holder's own
 * (`ACCOUNT_OWN_BOOKING`): here a guest's booking made under its confirmed email before the account existed. A booking
 * that only shares the phone number stays as it is, the counter's earlier customer's (commercial-readiness audit, PJ2).
 */

let court: number;
const day = (n: number) => addDays(todayISO("Asia/Kuala_Lumpur"), n);

beforeAll(async () => {
  const v = await createVenue({ name: "Erase Courts", area: "PJ", address: "x", phone: "0312345678" });
  if (!v.ok) throw new Error("venue");
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error("court");
  court = c.court.id;
});

describe("closing an account that holds a guest booking under its confirmed email", () => {
  it("downloads it, then cancels and anonymises it; a booking sharing only the number is untouched", async () => {
    const guest = await createBooking({ courtId: court, date: day(5), hours: [10], name: "Siti Rahman", phone: "0179876543", email: "siti@erase.test" });
    if (!guest.ok) throw new Error(guest.error);
    const sharedPhone = await createBooking({ courtId: court, date: day(6), hours: [11], name: "Somebody Else", phone: "0179876543" });
    if (!sharedPhone.ok) throw new Error(sharedPhone.error);
    const u = await registerUser({ name: "Siti Rahman", email: "siti@erase.test", phone: "0179876543", password: "a long enough password" });
    if (!u.ok) throw new Error(u.error);
    await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(u.user.id);
    expect(await accountHasBooking(u.user.id, guest.booking.id)).toBe(true);
    expect(await accountHasBooking(u.user.id, sharedPhone.booking.id)).toBe(false);

    const exported = (await exportCustomerData(u.user.id)) as unknown as { bookings: { code: string }[] };
    const codes = exported.bookings.map((b) => b.code);
    expect(codes).toContain(guest.booking.code);
    expect(codes).not.toContain(sharedPhone.booking.code);

    expect(await eraseCustomer(u.user.id)).toMatchObject({ ok: true });
    const row = (id: number) => getDb().prepare("SELECT status, name, phone, email FROM bookings WHERE id = ?").get(id) as Promise<Record<string, unknown>>;
    const erased = await row(guest.booking.id);
    expect(erased.status).toBe("cancelled");
    expect(erased.name).toBe("(removed)");
    expect(erased.email).not.toBe("siti@erase.test");
    expect(await row(sharedPhone.booking.id)).toMatchObject({ status: "confirmed", name: "Somebody Else", phone: "0179876543" });
  });
});
