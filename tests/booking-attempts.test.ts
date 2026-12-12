import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createAdmin } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { pruneOldData } from "../src/lib/privacy";
import { createBooking, createCourt, createVenue, getWalletBalance, topUpWallet } from "../src/lib/store";
import { callerDigest, claimAttempt, releaseAttempt } from "../src/lib/booking-attempts";
import { AttemptSuperseded, underAttempt } from "../src/lib/attempt-fence";
import { phoneKey } from "../src/lib/phone";
import { addDays, todayISO } from "../src/lib/time";
import { POST as book } from "../src/app/api/bookings/route";

/**
 * A booking sent twice books once (audit DSC-01; lib/booking-attempts.ts, migration 0391). The booking form sends one
 * `attemptKey` per choice, the same on every retry: the same key again (an answer lost on the way back) answers with the
 * booking already made; another key is another booking; two at once with one key make one booking. Weekly and
 * several-court bookings made by one request come back whole. Paying from credit says what paid (audit FAM-05). Once a
 * booking is made its key is never given back, even where its answer cannot be stored (B124); a key whose request died
 * with nothing booked is taken over by a retry after the wait, and the first, should it still be at work, books nothing.
 * Recovery after a request stops part-way, the fingerprint and the clean-up: tests/booking-attempt-recovery.test.ts.
 */

let venueId: number;
const courts: number[] = [];
let managerId: number;
let n = 0;
let ip = 0;
const date = addDays(todayISO(), 5);
const key = () => `test-attempt-${String(++n).padStart(4, "0")}-${Math.random().toString(36).slice(2, 10)}`;
const guestPhone = () => `0128800${String(++n).padStart(3, "0")}`;

async function customer() {
  const made = await registerUser({ name: `Attempt ${++n}`, email: `attempt${n}@attempts.test`, phone: `0177400${String(n).padStart(3, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

const post = async (body: Record<string, unknown>, cookie = "") => {
  const res = await book(
    new NextRequest("http://localhost/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${++ip % 250}`, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({ date, ...body }),
    })
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> & { booking: { code: string; paidVia?: string | null }; bookings: { code: string }[] } };
};

const countFor = async (phone: string) =>
  ((await getDb().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE phone_key = phone_key(?) AND status <> 'cancelled'").get(phone)) as { n: number }).n;

beforeAll(async () => {
  const made = await createVenue({ name: "Attempt Hall", area: "Klang", address: "1 Jalan Cuba", phone: "0333330000" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  for (const name of ["Court 1", "Court 2", "Court 3", "Court 4"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error(c.error);
    courts.push(c.court.id);
  }
  const admin = await createAdmin({ name: "Mira", email: "attempt-mgr@attempts.test", password: "a long enough password", venueId, role: "manager" });
  if (!admin.ok) throw new Error(admin.error);
  managerId = admin.admin.id;
});

describe("the same attempt sent again", () => {
  it("answers with the booking already made, in the first answer's shape, and books nothing more", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    // Any court: on a second, unkeyed try this is exactly what booked a second court (DSC-01).
    const body = { venueId, sport: "badminton", start: 8 * 60, end: 9 * 60, name: "Dina Test", phone, attemptKey };
    const first = await post(body);
    expect(first.status).toBe(201);
    const again = await post(body);
    expect(again.status).toBe(201);
    expect(again.body.booking.code).toBe(first.body.booking.code);
    expect(again.body.bookings.map((b) => b.code)).toEqual(first.body.bookings.map((b) => b.code));
    expect(again.body.replayed).toBe(true);
    // The rest of the answer as it was: where, and its own link (made again, never kept with the attempt).
    expect(again.body.venue).toEqual(first.body.venue);
    expect(again.body.link).toMatch(new RegExp(`^/my-booking\\?code=${first.body.booking.code}&t=`));
    expect(await countFor(phone)).toBe(1);
  });

  it("with another key books again, as a new attempt", async () => {
    const phone = guestPhone();
    const body = { venueId, sport: "badminton", start: 9 * 60, end: 10 * 60, name: "Dina Test", phone };
    const first = await post({ ...body, attemptKey: key() });
    const second = await post({ ...body, attemptKey: key() });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.booking.code).not.toBe(first.body.booking.code);
    expect(await countFor(phone)).toBe(2);
  });

  it("twice at once makes one booking, and both are answered with it", async () => {
    const phone = guestPhone();
    const body = { venueId, sport: "badminton", start: 10 * 60, end: 11 * 60, name: "Dina Test", phone, attemptKey: key() };
    const [a, b] = await Promise.all([post(body), post(body)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.booking.code).toBe(b.body.booking.code);
    expect(await countFor(phone)).toBe(1);
  });

  it("gives back a weekly booking's every week", async () => {
    const who = await customer();
    const body = { courtId: courts[0], sport: "badminton", start: 18 * 60, end: 19 * 60, weeks: 3, name: who.name, phone: who.phone, attemptKey: key() };
    const first = await post(body, who.cookie);
    expect(first.status).toBe(201);
    expect(first.body.bookings).toHaveLength(3);
    const again = await post(body, who.cookie);
    expect(again.status).toBe(201);
    expect(again.body.bookings.map((b) => b.code)).toEqual(first.body.bookings.map((b) => b.code));
    expect(again.body.seriesCode).toBe(first.body.seriesCode);
    expect(await countFor(who.phone)).toBe(3);
  });

  it("gives back every court of several booked as one", async () => {
    const phone = guestPhone();
    const body = { courtId: courts[1], moreCourts: [courts[2], courts[3]], sport: "badminton", start: 12 * 60, end: 13 * 60, name: "Team Test", phone, attemptKey: key() };
    const first = await post(body);
    expect(first.status).toBe(201);
    expect(first.body.bookings).toHaveLength(3);
    const again = await post(body);
    expect(again.body.bookings.map((b) => b.code)).toEqual(first.body.bookings.map((b) => b.code));
    expect(again.body.courtNames).toEqual(first.body.courtNames);
    expect(await countFor(phone)).toBe(3);
  });

  it("refused, gives its key back: the next try with it tries again", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    // Taken already: refused, nothing booked.
    const taken = guestPhone();
    expect((await post({ courtId: courts[0], sport: "badminton", start: 14 * 60, end: 15 * 60, name: "First Test", phone: taken })).status).toBe(201);
    const refused = await post({ courtId: courts[0], sport: "badminton", start: 14 * 60, end: 15 * 60, name: "Dina Test", phone, attemptKey });
    expect(refused.status).toBe(409);
    const booked = await post({ courtId: courts[0], sport: "badminton", start: 15 * 60, end: 16 * 60, name: "Dina Test", phone, attemptKey });
    expect(booked.status).toBe(201);
    expect(await countFor(phone)).toBe(1);
  });

  it("from another caller books nothing and gives nothing of the first's back", async () => {
    const attemptKey = key();
    const first = await post({ venueId, sport: "badminton", start: 16 * 60, end: 17 * 60, name: "Dina Test", phone: guestPhone(), attemptKey });
    expect(first.status).toBe(201);
    const other = guestPhone();
    const stranger = await post({ venueId, sport: "badminton", start: 16 * 60, end: 17 * 60, name: "Someone Else", phone: other, attemptKey });
    expect(stranger.status).toBe(409);
    expect(stranger.body).toMatchObject({ code: "ATTEMPT_KEY_TAKEN" });
    expect(stranger.body.booking).toBeUndefined();
    expect(await countFor(other)).toBe(0);
  });

  it("refuses a key that is not one", async () => {
    const res = await post({ venueId, sport: "badminton", start: 17 * 60, end: 18 * 60, name: "Dina Test", phone: guestPhone(), attemptKey: "short" });
    expect(res.status).toBe(400);
  });
});

describe("an answer that cannot be stored after booking (B124)", () => {
  /** Make the next `n` statements that store an attempt's answer fail, as a database refusing the write would. */
  function storesFail(n: number, match = /UPDATE booking_attempts SET booking_ids/) {
    const db = getDb();
    const real = db.prepare.bind(db);
    let left = n;
    return vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      if (left > 0 && match.test(sql)) {
        left--;
        return { get: async () => Promise.reject(new Error("stored answer refused")), all: async () => Promise.reject(new Error("stored answer refused")), run: async () => Promise.reject(new Error("stored answer refused")) } as never;
      }
      return real(sql);
    });
  }

  it("still answers the booking, and a retry with the key returns that booking rather than booking again", async () => {
    const phone = guestPhone();
    const body = { courtId: courts[2], sport: "badminton", start: 16 * 60, end: 17 * 60, name: "Dina Test", phone, attemptKey: key() };
    const spy = storesFail(1);
    let first: Awaited<ReturnType<typeof post>>;
    try {
      first = await post(body);
    } finally {
      spy.mockRestore();
    }
    expect(first.status).toBe(201);
    expect(await countFor(phone)).toBe(1);
    const again = await post(body);
    expect(again.status).toBe(201);
    expect(again.body.replayed).toBe(true);
    expect(again.body.booking.code).toBe(first.body.booking.code);
    expect(again.body.link).toMatch(new RegExp(`^/my-booking\\?code=${first.body.booking.code}&t=`));
    expect(await countFor(phone)).toBe(1);
  });

  it("where nothing of it can be stored, keeps the key held: a retry books nothing", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[3], sport: "badminton", start: 16 * 60, end: 17 * 60, name: "Dina Test", phone, attemptKey };
    const spy = storesFail(2);
    let first: Awaited<ReturnType<typeof post>>;
    try {
      first = await post(body);
    } finally {
      spy.mockRestore();
    }
    // The booking stands and is answered.
    expect(first.status).toBe(201);
    // The key is still the first request's: the same caller is told it is busy (without the route's 20-second wait), never given it to book with.
    const busy = await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0 });
    expect(busy.state).toBe("busy");
    // With the booking that stands, for the customer to be told it is theirs (B150).
    expect((busy as { bookings?: { code: string }[] }).bookings?.map((b) => b.code)).toEqual([first!.body.booking.code]);
    expect(await countFor(phone)).toBe(1);
  });
});

describe("a request that dies after claiming its key (B124)", () => {
  /** A claim left as a request that died leaves it, made to look `ms` old. */
  async function deadClaim(attemptKey: string, phone: string, ms = 60_000) {
    const claim = await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0 });
    expect(claim.state).toBe("claimed");
    await getDb().prepare("UPDATE booking_attempts SET created_at = now() - (?::int * interval '1 millisecond') WHERE key = ?").run(ms, attemptKey);
    return claim as { state: "claimed"; claim: string };
  }

  it("with nothing booked, lets a retry later than the wait book, once", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    await deadClaim(attemptKey, phone);
    const body = { courtId: courts[0], sport: "badminton", start: 11 * 60, end: 12 * 60, name: "Dina Test", phone, attemptKey };
    const retry = await post(body);
    expect(retry.status).toBe(201);
    expect(await countFor(phone)).toBe(1);
    // Another try with the key is answered with that booking, booking nothing more.
    const again = await post(body);
    expect(again.status).toBe(201);
    expect(again.body.replayed).toBe(true);
    expect(again.body.booking.code).toBe(retry.body.booking.code);
    expect(await countFor(phone)).toBe(1);
  });

  it("still within the wait, is not taken over: the retry is told it is busy", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    await deadClaim(attemptKey, phone, 1_000);
    expect(await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0 })).toEqual({ state: "busy" });
  });

  it("taken over, the first request, still at work after all, books nothing and gives back nothing of the retry's", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const first = await deadClaim(attemptKey, phone);
    const second = await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0 });
    expect(second.state).toBe("claimed");
    const booking = { courtId: courts[1], date, hours: [11], name: "Dina Test", phone };
    // The first wakes and books: refused by the fence, its booking undone.
    await expect(underAttempt(attemptKey, first.claim, () => createBooking(booking))).rejects.toBeInstanceOf(AttemptSuperseded);
    expect(await countFor(phone)).toBe(0);
    expect(await getDb().prepare("SELECT 1 FROM booking_attempt_bookings WHERE attempt_key = ?").get(attemptKey)).toBeUndefined();
    // Its giving the key back leaves the retry's claim alone.
    await releaseAttempt(attemptKey, first.claim);
    expect(await getDb().prepare("SELECT 1 FROM booking_attempts WHERE key = ?").get(attemptKey)).toBeTruthy();
    // The retry books.
    expect(await underAttempt(attemptKey, (second as { claim: string }).claim, () => createBooking(booking))).toMatchObject({ ok: true });
    expect(await countFor(phone)).toBe(1);
  });

  it("with something booked but no answer kept, is never taken over, however old: a retry books nothing and is told what stands", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const first = await deadClaim(attemptKey, phone, 0);
    // The first booked, then died before its answer was kept.
    const made = await underAttempt(attemptKey, first.claim, () => createBooking({ courtId: courts[2], date, hours: [11], name: "Dina Test", phone }));
    expect(made).toMatchObject({ ok: true });
    // Its booking is linked to the key, written with it.
    expect(await getDb().prepare("SELECT booking_id FROM booking_attempt_bookings WHERE attempt_key = ?").all(attemptKey)).toEqual([
      { booking_id: (made as { booking: { id: number } }).booking.id },
    ]);
    // Just booked: still at work as far as anybody can tell, said with what it has made so far.
    const busy = await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0 });
    expect(busy.state).toBe("busy");
    expect((busy as { bookings?: { code: string }[] }).bookings?.map((b) => b.code)).toEqual([(made as { booking: { code: string } }).booking.code]);
    await getDb().prepare("UPDATE booking_attempts SET created_at = now() - interval '1 hour', touched_at = now() - interval '1 hour' WHERE key = ?").run(attemptKey);
    // Quiet for an hour: stopped part-way, its booking named, nothing booked again.
    const later = await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0 });
    expect(later.state).toBe("unresolved");
    expect((later as { bookings: { code: string }[] }).bookings.map((b) => b.code)).toEqual([(made as { booking: { code: string } }).booking.code]);
    expect(await countFor(phone)).toBe(1);
  });
});

describe("what paid", () => {
  it("says credit paid it and what is left, first time and again", async () => {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const body = { courtId: courts[1], sport: "badminton", start: 19 * 60, end: 20 * 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey: key() };
    const first = await post(body, who.cookie);
    expect(first.status).toBe(201);
    expect(first.body.booking.paidVia).toBe("credit");
    expect(first.body.paidWith).toEqual({ how: "credit", balance: await getWalletBalance(who.id, venueId) });
    const again = await post(body, who.cookie);
    expect(again.body.booking.paidVia).toBe("credit");
    expect(again.body.paidWith).toEqual(first.body.paidWith);
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
  });
});

describe("kept seven days (B124)", () => {
  it("is answered again for seven days, deleted by the daily retention run once older, and holds no name or number", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    expect((await post({ venueId, sport: "badminton", start: 20 * 60, end: 21 * 60, name: "Dina Test", phone, attemptKey })).status).toBe(201);
    const row = (await getDb().prepare("SELECT caller, booking_ids, answer FROM booking_attempts WHERE key = ?").get(attemptKey)) as { caller: string; booking_ids: string; answer: string };
    expect(row.caller).toMatch(/^[0-9a-f]{64}$/);
    expect(`${row.answer}${row.booking_ids}`).not.toContain("Dina Test");
    expect(`${row.answer}${row.booking_ids}`).not.toContain(phone);
    // Nor the booking's signed link, a key to it.
    expect(row.answer).not.toContain("my-booking");
    // Three days on (past the two days it used to be kept): still answered again.
    await getDb().prepare("UPDATE booking_attempts SET created_at = now() - interval '3 days', answered_at = now() - interval '3 days' WHERE key = ?").run(attemptKey);
    await pruneOldData();
    expect(await getDb().prepare("SELECT 1 FROM booking_attempts WHERE key = ?").get(attemptKey)).toBeDefined();
    await getDb().prepare("UPDATE booking_attempts SET created_at = now() - interval '8 days', answered_at = now() - interval '8 days' WHERE key = ?").run(attemptKey);
    await pruneOldData();
    expect(await getDb().prepare("SELECT 1 FROM booking_attempts WHERE key = ?").get(attemptKey)).toBeUndefined();
  });
});
