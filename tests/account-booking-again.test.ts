import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { accountHasBooking, createBooking, createCourt, createVenue, listUserBookings } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as again } from "../src/app/api/bookings/again/route";
import { POST as cancelMoved } from "../src/app/api/my/bookings/cancel-moved/route";

/**
 * Book again and a moved lesson's cancellation answer for every booking the account lists as its own
 * (`ACCOUNT_BOOKING`), as cancelling from the account does: here a guest booking under the account's
 * confirmed email (commercial-readiness audit, PJ1). Somebody else's account is still told nothing.
 */

let court: number;
let n = 0;
const today = () => todayISO("Asia/Kuala_Lumpur");

beforeAll(async () => {
  const v = await createVenue({ name: "Again Courts", area: "PJ", address: "x", phone: "0312345678" });
  if (!v.ok) throw new Error("venue");
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error("court");
  court = c.court.id;
});

async function account(email: string, phone: string) {
  const u = await registerUser({ name: "Aina", email, phone, password: "a long enough password" });
  if (!u.ok) throw new Error(u.error);
  await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(u.user.id);
  return { user: u.user, cookie: `${SESSION_COOKIE}=${(await createSession(u.user.id)).token}` };
}

/** A guest booking made with an email, then an account signed up with that email, its booking now in the past. */
async function guestThenAccount() {
  const email = `aina${++n}@again.test`;
  const phone = `017123${String(4000 + n)}`;
  const made = await createBooking({ courtId: court, date: addDays(today(), 3), hours: [9 + n], name: "Aina", phone, email });
  if (!made.ok) throw new Error(made.error);
  const me = await account(email, phone);
  await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(addDays(today(), -3), made.booking.id);
  expect(await accountHasBooking(me.user.id, made.booking.id)).toBe(true);
  expect((await listUserBookings(me.user.id)).map((b) => b.code)).toContain(made.booking.code);
  return { booking: made.booking, me };
}

const askAgain = (code: string, cookie: string) =>
  again(new NextRequest(`http://localhost/api/bookings/again?code=${code}`, { headers: { cookie, "x-forwarded-for": `10.1.1.${n}` } }));

describe("Book again from the account", () => {
  it("answers for a booking the account holds through its confirmed email, and not for another account", async () => {
    const { booking, me } = await guestThenAccount();
    const res = await askAgain(booking.code, me.cookie);
    expect(res.status).toBe(200);
    expect(typeof (await res.json()).url).toBe("string");
    const stranger = await account(`stranger${n}@again.test`, `018765${String(4000 + n)}`);
    expect((await askAgain(booking.code, stranger.cookie)).status).toBe(404);
  });
});

describe("a moved lesson's cancellation from the account", () => {
  it("finds a booking the account holds through its confirmed email (refused only because it is no moved lesson), and not another account's", async () => {
    const { booking, me } = await guestThenAccount();
    const ask = (cookie: string) =>
      cancelMoved(new NextRequest("http://localhost/api/my/bookings/cancel-moved", {
        method: "POST", headers: { cookie, "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ bookingId: booking.id }),
      }));
    const mine = await ask(me.cookie);
    expect(mine.status).not.toBe(404);
    const stranger = await account(`other${n}@again.test`, `019765${String(4000 + n)}`);
    expect((await ask(stranger.cookie)).status).toBe(404);
  });
});
