import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { bookingLinkToken } from "../src/lib/booking-access";
import { BOOKING_LINK_HEADER } from "../src/lib/booking-phone";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { resetRateLimits } from "../src/lib/rate-limit";
import { accountHasBooking, createBooking, createBookingSeries, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { POST as claim } from "../src/app/api/bookings/claim/route";
import * as bookingsRoute from "../src/app/api/bookings/route";

/**
 * S71 (the journey walk of 19 December 2026, VP1): a guest books with a phone number only, then makes an account in the
 * same browser, which has no checked number (no SMS is set up). The device still holds each booking's own signed link
 * (lib/device-bookings.ts), which already lets its holder see and change the booking whole (S38); with it, the signed-in
 * account may add the booking to itself. S52's exclusions hold: a booking naming a participant, or with an email another
 * account has confirmed, is never claimed; and the link is taken from the request's body only.
 */

const ZONE = "Asia/Kuala_Lumpur";
const day = (k: number) => addDays(todayISO(ZONE), k);
let n = 0;
let slot = 0;
let court: number;
const phone = () => `0179${String(++n).padStart(6, "0")}`;

const req = (cookie: string | null, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest("http://localhost/api/bookings/claim", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.71.${++n % 250}.${n % 200}`, ...(cookie ? { cookie } : {}), ...headers },
    body: JSON.stringify(body),
  });

async function adult(name: string, ph = phone()) {
  const made = await registerUser({ name: `${name} ${++n}`, email: `s71-${n}@claim.test`, phone: ph, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, phone: ph, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function guest(ph: string, email?: string) {
  const made = await createBooking({ courtId: court, date: day(3 + Math.floor(slot / 12)), hours: [8 + (slot++ % 12)], name: "Aina", phone: ph, ...(email ? { email } : {}) });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

const linkFor = (b: { code: string; date: string }) => bookingLinkToken(b.code, b.date);

beforeAll(async () => {
  resetRateLimits();
  const v = await createVenue({ name: "S71 Arena", area: "Shah Alam", address: "1 Jalan S71", phone: "0355550071", openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!c.ok) throw new Error(c.error);
  court = c.court.id;
});

describe("adding a guest booking to an account by its own signed link (S71)", () => {
  it("puts it on an account with no checked number, the rest of its weekly series with it", async () => {
    // A new account, its number never checked: by code alone it is told to check it first (S52), as the walk found.
    const me = await adult("New");
    const b = await guest(phone());
    const byCode = await claim(req(me.cookie, { code: b.code }));
    expect(byCode.status).toBe(409);
    expect(await accountHasBooking(me.id, b.id)).toBe(false);

    const res = await claim(req(me.cookie, { code: b.code, token: linkFor(b) }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, code: b.code });
    expect(await accountHasBooking(me.id, b.id)).toBe(true);
    const row = (await getDb().prepare("SELECT user_id, claimed_by_user_id FROM bookings WHERE id = ?").get(b.id)) as Record<string, unknown>;
    expect(row).toMatchObject({ user_id: null, claimed_by_user_id: me.id });

    const weekly = await createBookingSeries({ courtId: court, date: day(5), hours: [21], weeks: 3, name: "Aina", phone: phone() });
    if (!weekly.ok) throw new Error(weekly.error);
    expect((await claim(req(me.cookie, { code: weekly.bookings[0].code, token: linkFor(weekly.bookings[0]) }))).status).toBe(200);
    for (const w of weekly.bookings) expect(await accountHasBooking(me.id, w.id)).toBe(true);
  });

  it("gives the one refusal for a link that is not this booking's own, run out, or sent anywhere but the body", async () => {
    const me = await adult("Other");
    const b = await guest(phone());
    const another = await guest(phone());
    const answers = new Set<string>();
    for (const token of [linkFor(another), "1.0123456789abcdef0123456789abcdef", "x".repeat(101)]) {
      const res = await claim(req(me.cookie, { code: b.code, token }));
      answers.add(`${res.status} ${JSON.stringify(await res.json())}`);
    }
    // A link that has run out: the signature is good, its time is past.
    const past = Date.now() - 400 * 86_400_000;
    const expired = await claim(req(me.cookie, { code: b.code, token: bookingLinkToken(b.code, addDays(todayISO(ZONE), -400), past) }));
    answers.add(`${expired.status} ${JSON.stringify(await expired.json())}`);
    const nosuch = await claim(req(me.cookie, { code: "MS-NOSUCH", token: linkFor(b) }));
    answers.add(`${nosuch.status} ${JSON.stringify(await nosuch.json())}`);
    expect([...answers]).toHaveLength(1);
    expect([...answers][0]).toMatch(/^404 .*BOOKING_CLAIM_REFUSED/);
    // The link in its header proves nothing to this route: it is answered as a claim by code (no checked number).
    expect((await claim(req(me.cookie, { code: b.code }, { [BOOKING_LINK_HEADER]: linkFor(b) }))).status).toBe(409);
    expect(await accountHasBooking(me.id, b.id)).toBe(false);
    // Signed out, nothing.
    expect((await claim(req(null, { code: b.code, token: linkFor(b) }))).status).toBe(401);
  });

  it("keeps S52's exclusions: never a booking naming a participant, one under another account's proved address, or another account's", async () => {
    const me = await adult("Holder");
    // Under the address another account has proved: that account's already.
    const proved = await adult("Proved");
    await getDb().prepare("UPDATE users SET email_confirmed_at = datetime('now') WHERE id = ?").run(proved.id);
    const underTheirAddress = await guest(phone(), proved.email);
    // Made with an account.
    const owner = await adult("Owner");
    const madeWithAccount = await createBooking({ courtId: court, date: day(9), hours: [6], name: owner.name, phone: owner.phone, userId: owner.id });
    if (!madeWithAccount.ok) throw new Error(madeWithAccount.error);
    // Naming a child, booked by their parent's account online, then on the parent's number as a guest booking would be.
    const parent = await adult("Parent");
    const kid = await addManaged(parent.id, { displayName: "Siti", relationship: "parent", authority: true }, parent.name);
    if (!kid.ok) throw new Error(kid.error);
    const made = await bookingsRoute.POST(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.71.250.1", cookie: parent.cookie },
        body: JSON.stringify({ courtId: court, date: day(11), start: 7 * 60, end: 8 * 60, name: parent.name, phone: parent.phone, participantIds: [kid.person.id] }),
      })
    );
    expect(made.status).toBe(201);
    const child = ((await made.json()) as { booking: { id: number; code: string; date: string } }).booking;
    // Taken off the parent's account, as a counter booking on the number would be: still naming the child.
    await getDb().prepare("UPDATE bookings SET user_id = NULL WHERE id = ?").run(child.id);

    // Claimed by somebody already.
    const first = await adult("First");
    const taken = await guest(phone());
    expect((await claim(req(first.cookie, { code: taken.code, token: linkFor(taken) }))).status).toBe(200);

    for (const b of [underTheirAddress, madeWithAccount.booking, child, taken]) {
      const res = await claim(req(me.cookie, { code: b.code, token: linkFor(b) }));
      expect(res.status).toBe(404);
      expect(((await res.json()) as { code: string }).code).toBe("BOOKING_CLAIM_REFUSED");
      expect(await accountHasBooking(me.id, b.id)).toBe(false);
    }
  });

  it("counts in the lookup's limit, as a claim by number does", async () => {
    resetRateLimits();
    const me = await adult("Busy");
    const b = await guest(phone());
    const ip = { "x-forwarded-for": "10.71.251.9" };
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      const res = await claim(
        new NextRequest("http://localhost/api/bookings/claim", { method: "POST", headers: { "content-type": "application/json", cookie: me.cookie, ...ip }, body: JSON.stringify({ code: b.code, token: "1.0123456789abcdef0123456789abcdef" }) })
      );
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 20).every((s) => s === 404)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});
