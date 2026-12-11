import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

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
import { createCourt, createVenue, getPass, getWalletBalance, issuePass, topUpWallet } from "../src/lib/store";
import { attemptFingerprint, attemptState, callerDigest, claimAttempt, flagStoppedAttempts, STOPPED_ATTEMPTS_ALERT } from "../src/lib/booking-attempts";
import { phoneKey } from "../src/lib/phone";
import { addDays, todayISO } from "../src/lib/time";
import { POST as book } from "../src/app/api/bookings/route";

/**
 * Recovering a booking attempt (B124; ADR 0102; lib/booking-attempts.ts, lib/attempt-fence.ts, migration 0394). Each booking
 * a request makes is linked to its key in the transaction that makes it; a retry reads what was really made from those
 * links. Covered here: the answer lost, the process killed after booking, the answer that cannot be stored, several
 * servers at once, a weekly booking and several courts stopped part-way, payment and a pass already taken, a replay,
 * the same key with other choices, the owners' alert, and the clean-up keeping what stopped part-way.
 *
 * "The process died" is a statement made to throw where the route would have gone on: everything committed before it
 * stands, nothing after it runs, and the request's own clean-up (`finally`) runs as it would on a crash it survived.
 */

let venueId: number;
const courts: number[] = [];
let managerId: number;
let n = 0;
let ip = 0;
const date = addDays(todayISO(), 6);
const key = () => `test-recovery-${String(++n).padStart(4, "0")}-${Math.random().toString(36).slice(2, 10)}`;
const guestPhone = () => `0128900${String(++n).padStart(3, "0")}`;

async function customer() {
  const made = await registerUser({ name: `Recovery ${++n}`, email: `recovery${n}@attempts.test`, phone: `0177500${String(n).padStart(3, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

type Answer = Record<string, unknown> & {
  booking: { code: string; paidVia?: string | null };
  bookings: { id: number; code: string; date: string; paymentStatus: string; paidVia?: string | null }[];
  code?: string;
  vars?: Record<string, string | number>;
};

const post = async (body: Record<string, unknown>, cookie = "") => {
  const res = await book(
    new NextRequest("http://localhost/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${++ip % 250}`, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({ date, ...body }),
    })
  );
  return { status: res.status, body: (await res.json()) as Answer };
};

const countFor = async (phone: string) =>
  ((await getDb().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE phone_key = phone_key(?) AND status <> 'cancelled'").get(phone)) as { n: number }).n;

/** Bookings of this number that stand linked to no attempt: never any, whatever stopped where. */
const unlinked = async (phone: string) =>
  (
    (await getDb()
      .prepare(
        "SELECT COUNT(*)::int AS n FROM bookings b WHERE b.phone_key = phone_key(?) AND NOT EXISTS (SELECT 1 FROM booking_attempt_bookings l WHERE l.booking_id = b.id)"
      )
      .get(phone)) as { n: number }
  ).n;

/** The attempt's request last showed it was at work `ms` ago. */
async function quiet(attemptKey: string, ms: number) {
  await getDb()
    .prepare("UPDATE booking_attempts SET created_at = now() - (?::int * interval '1 millisecond'), touched_at = now() - (?::int * interval '1 millisecond') WHERE key = ?")
    .run(ms, ms, attemptKey);
}
const THREE_MINUTES = 3 * 60_000;

/**
 * The `nth` statement matching `match` from now on throws, as a process killed there would stop: one that writes the
 * customer's language on the bookings comes after every booking is made and paid, and before the request is settled.
 */
function diesAt(match: RegExp, nth = 1) {
  const db = getDb();
  const real = db.prepare.bind(db);
  let seen = 0;
  return vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
    if (match.test(sql) && ++seen === nth) {
      const died = async () => Promise.reject(new Error("process died"));
      return { get: died, all: died, run: died } as never;
    }
    return real(sql);
  });
}
const AFTER_PAYING = /UPDATE bookings SET locale = \?/;

afterEach(() => {
  vi.restoreAllMocks();
});

const attemptRow = async (attemptKey: string) =>
  (await getDb()
    .prepare("SELECT booking_ids, settled_at, flagged_at, plan, keep_until::text AS keep_until FROM booking_attempts WHERE key = ?")
    .get(attemptKey)) as { booking_ids: string | null; settled_at: string | null; flagged_at: string | null; plan: string | null; keep_until: string | null } | undefined;

const alertDetail = async () =>
  ((await getDb().prepare("SELECT last_detail FROM system_alerts WHERE key = ?").get(STOPPED_ATTEMPTS_ALERT)) as { last_detail: string } | undefined)?.last_detail ?? null;

beforeAll(async () => {
  const made = await createVenue({ name: "Recovery Hall", area: "Klang", address: "2 Jalan Cuba", phone: "0333330001" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  for (const name of ["Court 1", "Court 2", "Court 3", "Court 4", "Court 5", "Court 6"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error(c.error);
    courts.push(c.court.id);
  }
  const admin = await createAdmin({ name: "Rina", email: "recovery-mgr@attempts.test", password: "a long enough password", venueId, role: "manager" });
  if (!admin.ok) throw new Error(admin.error);
  managerId = admin.admin.id;
});

describe("each booking linked to its attempt, in the transaction that makes it", () => {
  it("links every booking a request makes, and the answer's bookings are those linked", async () => {
    const who = await customer();
    const phone = who.phone;
    const attemptKey = key();
    const first = await post({ courtId: courts[0], sport: "badminton", start: 8 * 60, end: 9 * 60, weeks: 3, name: who.name, phone, attemptKey }, who.cookie);
    expect(first.status).toBe(201);
    const links = (await getDb().prepare("SELECT booking_id FROM booking_attempt_bookings WHERE attempt_key = ? ORDER BY booking_id").all(attemptKey)) as { booking_id: number }[];
    expect(links.map((l) => Number(l.booking_id))).toEqual(first.body.bookings.map((b) => b.id));
    expect(await attemptState(attemptKey)).toBe("completed");
    expect(await unlinked(phone)).toBe(0);
  });

  it("a link that cannot be written undoes its booking: nothing stands, the key is given back, and the retry books once", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[0], sport: "badminton", start: 10 * 60, end: 11 * 60, name: "Lina Test", phone, attemptKey };
    diesAt(/INSERT INTO booking_attempt_bookings/);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect(await countFor(phone)).toBe(0);
    expect(await attemptRow(attemptKey)).toBeUndefined();
    const retry = await post(body);
    expect(retry.status).toBe(201);
    expect(await countFor(phone)).toBe(1);
    expect(await unlinked(phone)).toBe(0);
  });

  it("a booking refused in its own transaction (the time taken) leaves no link, and gives the key back", async () => {
    const attemptKey = key();
    expect((await post({ courtId: courts[1], sport: "badminton", start: 10 * 60, end: 11 * 60, name: "First Test", phone: guestPhone() })).status).toBe(201);
    const phone = guestPhone();
    const refused = await post({ courtId: courts[1], sport: "badminton", start: 10 * 60, end: 11 * 60, name: "Lina Test", phone, attemptKey });
    expect(refused.status).toBe(409);
    expect(await getDb().prepare("SELECT 1 FROM booking_attempt_bookings WHERE attempt_key = ?").get(attemptKey)).toBeUndefined();
    expect(await attemptRow(attemptKey)).toBeUndefined();
  });
});

describe("the process killed after booking", () => {
  it("is still at work at first, then said to have stopped: its booking named, nothing booked again, the owners told", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[2], sport: "badminton", start: 8 * 60, end: 9 * 60, name: "Lina Test", phone, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    // The booking committed and stands, linked; the key was kept.
    expect(await countFor(phone)).toBe(1);
    expect(await unlinked(phone)).toBe(0);
    // A retry at once: still being made, as far as anybody can tell (without the route's 20-second wait).
    expect(await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0, fingerprint: attemptFingerprint({ date, ...body }) })).toEqual({ state: "busy" });
    expect(await attemptState(attemptKey)).toBe("processing");
    // Three minutes on: unresolved, said as such, never as done.
    await quiet(attemptKey, THREE_MINUTES);
    const later = await post(body);
    expect(later.status).toBe(409);
    expect(later.body.code).toBe("ATTEMPT_UNRESOLVED");
    const code = later.body.bookings[0].code;
    expect(later.body.vars).toEqual({ codes: code });
    expect(String(later.body.error)).toContain(code);
    expect(later.body.link).toMatch(new RegExp(`^/my-booking\\?code=${code}&t=`));
    expect(later.body.replayed).toBeUndefined();
    expect(await countFor(phone)).toBe(1);
    // Flagged, and the owners told which booking stands and that none of it is known paid.
    expect((await attemptRow(attemptKey))?.flagged_at).not.toBeNull();
    expect(await alertDetail()).toContain(code);
    expect(await alertDetail()).toContain("Recovery Hall");
    // Again: the same, nothing more booked.
    const again = await post(body);
    expect(again.body.code).toBe("ATTEMPT_UNRESOLVED");
    expect(await countFor(phone)).toBe(1);
  });

  it("is found by the scheduler's look even when the customer never comes back", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    diesAt(AFTER_PAYING);
    await expect(post({ courtId: courts[2], sport: "badminton", start: 9 * 60, end: 10 * 60, name: "Lina Test", phone, attemptKey })).rejects.toThrow("process died");
    vi.restoreAllMocks();
    // Not yet: it may still be at work.
    await flagStoppedAttempts();
    expect((await attemptRow(attemptKey))?.flagged_at).toBeNull();
    await quiet(attemptKey, THREE_MINUTES);
    expect(await flagStoppedAttempts()).toBeGreaterThanOrEqual(1);
    expect((await attemptRow(attemptKey))?.flagged_at).not.toBeNull();
    const code = ((await getDb().prepare("SELECT code FROM bookings WHERE phone_key = phone_key(?)").get(phone)) as { code: string }).code;
    expect(await alertDetail()).toContain(code);
    // Flagged once: the next look tells nothing new of it.
    expect(await flagStoppedAttempts({ key: attemptKey })).toBe(0);
  });
});

describe("an answer that cannot be stored", () => {
  /** The next `n` statements writing an attempt's answer fail (and, with `settled`, the mark that every step was done). */
  function answersFail(n: number, settled = false) {
    return diesAtEach(settled ? /UPDATE booking_attempts SET (booking_ids|settled_at)/ : /UPDATE booking_attempts SET booking_ids/, n);
  }
  function diesAtEach(match: RegExp, times: number) {
    const db = getDb();
    const real = db.prepare.bind(db);
    let left = times;
    return vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      if (left > 0 && match.test(sql)) {
        left--;
        const failed = async () => Promise.reject(new Error("stored answer refused"));
        return { get: failed, all: failed, run: failed } as never;
      }
      return real(sql);
    });
  }

  it("where the request finished, the retry answers with its bookings rebuilt from their links, and keeps that answer", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[3], sport: "badminton", start: 8 * 60, end: 9 * 60, name: "Lina Test", phone, attemptKey };
    answersFail(2);
    const first = await post(body);
    vi.restoreAllMocks();
    expect(first.status).toBe(201);
    expect((await attemptRow(attemptKey))?.booking_ids).toBeNull();
    expect((await attemptRow(attemptKey))?.settled_at).not.toBeNull();
    await quiet(attemptKey, 30_000);
    const again = await post(body);
    expect(again.status).toBe(201);
    expect(again.body.replayed).toBe(true);
    expect(again.body.rebuilt).toBe(true);
    expect(again.body.booking.code).toBe(first.body.booking.code);
    expect(again.body.skipped).toEqual([]);
    expect(await countFor(phone)).toBe(1);
    // Kept from now on.
    expect((await attemptRow(attemptKey))?.booking_ids).toBe(JSON.stringify([first.body.bookings[0].id]));
  });

  it("where not even its finish could be written, the retry says it is unresolved and names the booking, booking nothing", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[3], sport: "badminton", start: 9 * 60, end: 10 * 60, name: "Lina Test", phone, attemptKey };
    answersFail(3, true);
    const first = await post(body);
    vi.restoreAllMocks();
    // The customer had the answer.
    expect(first.status).toBe(201);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ATTEMPT_UNRESOLVED");
    expect(again.body.bookings.map((b) => b.code)).toEqual([first.body.booking.code]);
    expect(await countFor(phone)).toBe(1);
  });
});

describe("several servers given the same attempt", () => {
  it("three at once make one booking, and all three are answered with it", async () => {
    const phone = guestPhone();
    const body = { venueId, sport: "badminton", start: 11 * 60, end: 12 * 60, name: "Lina Test", phone, attemptKey: key() };
    const answers = await Promise.all([post(body), post(body), post(body)]);
    expect(answers.map((a) => a.status)).toEqual([201, 201, 201]);
    expect(new Set(answers.map((a) => a.body.booking.code)).size).toBe(1);
    expect(await countFor(phone)).toBe(1);
  });

  it("two retries of a request that failed with nothing booked: one takes the key over and books, the other is answered with it", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[4], sport: "badminton", start: 8 * 60, end: 9 * 60, name: "Lina Test", phone, attemptKey };
    const dead = await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0, fingerprint: attemptFingerprint({ date, ...body }) });
    expect(dead.state).toBe("claimed");
    await quiet(attemptKey, 60_000);
    expect(await attemptState(attemptKey)).toBe("failed");
    const [a, b] = await Promise.all([post(body), post(body)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.booking.code).toBe(b.body.booking.code);
    expect([a.body.replayed, b.body.replayed].filter(Boolean)).toHaveLength(1);
    expect(await countFor(phone)).toBe(1);
  });
});

describe("a weekly booking stopped part-way", () => {
  it("names the weeks made and the week not, never calls it done, and books nothing more under the key", async () => {
    const who = await customer();
    const phone = who.phone;
    const attemptKey = key();
    // The second week is somebody else's.
    expect((await post({ courtId: courts[5], sport: "badminton", date: addDays(date, 7), start: 8 * 60, end: 9 * 60, name: "Other Test", phone: guestPhone() })).status).toBe(201);
    const body = { courtId: courts[5], sport: "badminton", start: 8 * 60, end: 9 * 60, weeks: 3, skipConflicts: true, name: who.name, phone, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect(await countFor(phone)).toBe(2);
    expect(await unlinked(phone)).toBe(0);
    expect(JSON.parse((await attemptRow(attemptKey))!.plan!)).toEqual([date, addDays(date, 7), addDays(date, 14)]);
    await quiet(attemptKey, THREE_MINUTES);
    expect(await attemptState(attemptKey)).toBe("partial");
    const again = await post(body, who.cookie);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ATTEMPT_PARTIAL");
    expect(again.body.vars).toMatchObject({ made: 2, of: 3, missing: addDays(date, 7) });
    expect(again.body.bookings.map((b) => b.date)).toEqual([date, addDays(date, 14)]);
    expect(String(again.body.vars?.codes)).toBe(again.body.bookings.map((b) => b.code).join(", "));
    expect(await countFor(phone)).toBe(2);
    expect(await alertDetail()).toContain("2 of 3 bookings made");
  });

  it("finished but its answer lost: answered with the weeks made and the week skipped named, never as all three", async () => {
    const who = await customer();
    const phone = who.phone;
    const attemptKey = key();
    expect((await post({ courtId: courts[5], sport: "badminton", date: addDays(date, 7), start: 9 * 60, end: 10 * 60, name: "Other Test", phone: guestPhone() })).status).toBe(201);
    const body = { courtId: courts[5], sport: "badminton", start: 9 * 60, end: 10 * 60, weeks: 3, skipConflicts: true, name: who.name, phone, attemptKey };
    const db = getDb();
    const real = db.prepare.bind(db);
    vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      if (/UPDATE booking_attempts SET booking_ids/.test(sql)) {
        const failed = async () => Promise.reject(new Error("stored answer refused"));
        return { get: failed, all: failed, run: failed } as never;
      }
      return real(sql);
    });
    const first = await post(body, who.cookie);
    vi.restoreAllMocks();
    expect(first.status).toBe(201);
    expect(first.body.bookings).toHaveLength(2);
    await quiet(attemptKey, 30_000);
    const again = await post(body, who.cookie);
    expect(again.status).toBe(201);
    expect(again.body.bookings.map((b) => b.code)).toEqual(first.body.bookings.map((b) => b.code));
    expect(again.body.skipped).toEqual([{ date: addDays(date, 7), reason: "not booked" }]);
    expect(await countFor(phone)).toBe(2);
  });
});

describe("several courts booked as one", () => {
  it("are made all together or not at all: one court taken leaves none booked, nothing linked, and the key given back", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    expect((await post({ courtId: courts[2], sport: "badminton", start: 12 * 60, end: 13 * 60, name: "Other Test", phone: guestPhone() })).status).toBe(201);
    const refused = await post({ courtId: courts[0], moreCourts: [courts[1], courts[2]], sport: "badminton", start: 12 * 60, end: 13 * 60, name: "Team Test", phone, attemptKey });
    expect(refused.status).toBe(409);
    expect(await countFor(phone)).toBe(0);
    expect(await attemptRow(attemptKey)).toBeUndefined();
  });

  it("stopped after they were made: every court named, none booked again", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[0], moreCourts: [courts[1], courts[3]], sport: "badminton", start: 13 * 60, end: 14 * 60, name: "Team Test", phone, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect(await countFor(phone)).toBe(3);
    expect(await unlinked(phone)).toBe(0);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ATTEMPT_UNRESOLVED");
    expect(again.body.bookings).toHaveLength(3);
    expect(await countFor(phone)).toBe(3);
  });
});

describe("payment or a pass already taken", () => {
  async function pass(phone: string, holderName = "Lina Test") {
    const sold = await issuePass({ venueId, sport: "badminton", name: "Ten hours", entries: 10, price: 100, holderName, holderPhone: phone, expiresOn: addDays(todayISO(), 90), adminId: managerId });
    if (!sold.ok) throw new Error(sold.error);
    return sold.pass;
  }

  it("a pass that paid every week before the request stopped is spent once, and never again by a retry", async () => {
    const who = await customer();
    const phone = who.phone;
    const held = await pass(phone, who.name);
    const attemptKey = key();
    const body = { courtId: courts[4], sport: "badminton", start: 10 * 60, end: 11 * 60, weeks: 2, name: who.name, phone, payWithPasses: [held.code], attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect((await getPass(held.code))!.remaining).toBe(8);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body, who.cookie);
    expect(again.body.code).toBe("ATTEMPT_UNRESOLVED");
    expect(again.body.bookings.map((b) => [b.paymentStatus, b.paidVia])).toEqual([
      ["paid", "pass"],
      ["paid", "pass"],
    ]);
    await post(body, who.cookie);
    expect((await getPass(held.code))!.remaining).toBe(8);
    expect(await countFor(phone)).toBe(2);
    expect(await alertDetail()).toContain("2 of 2 paid");
  });

  it("stopped between two weeks' payment: the first paid, the second not, said so to the customer and the owners; the pass spent once", async () => {
    const who = await customer();
    const phone = who.phone;
    const held = await pass(phone, who.name);
    const attemptKey = key();
    const body = { courtId: courts[4], sport: "badminton", start: 11 * 60, end: 12 * 60, weeks: 2, name: who.name, phone, payWithPasses: [held.code], attemptKey };
    // The second week's entry is never spent: the process dies there.
    diesAt(/INSERT INTO pass_entries/, 2);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect((await getPass(held.code))!.remaining).toBe(9);
    expect(await unlinked(phone)).toBe(0);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body, who.cookie);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ATTEMPT_UNRESOLVED");
    expect(again.body.bookings.map((b) => b.paymentStatus)).toEqual(["paid", "unpaid"]);
    expect(await alertDetail()).toContain("1 of 2 paid");
    expect((await getPass(held.code))!.remaining).toBe(9);
    expect(await countFor(phone)).toBe(2);
  });

  it("credit taken before the request stopped is taken once", async () => {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[5], sport: "badminton", start: 12 * 60, end: 13 * 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body, who.cookie);
    expect(again.body.code).toBe("ATTEMPT_UNRESOLVED");
    expect(again.body.bookings[0].paidVia).toBe("credit");
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect(await countFor(who.phone)).toBe(1);
  });

  it("answered and sent again, a pass's booking is given back as paid and the pass is not spent again", async () => {
    const phone = guestPhone();
    const held = await pass(phone);
    const body = { courtId: courts[3], sport: "badminton", start: 14 * 60, end: 15 * 60, name: "Lina Test", phone, payWithPasses: [held.code], attemptKey: key() };
    const first = await post(body);
    expect(first.status).toBe(201);
    const again = await post(body);
    expect(again.status).toBe(201);
    expect(again.body.replayed).toBe(true);
    expect(again.body.booking.paidVia).toBe("pass");
    expect((await getPass(held.code))!.remaining).toBe(9);
  });
});

describe("the same key with other choices", () => {
  it("is refused once anything was booked under it, neither answered with the first's booking nor booked again", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[1], sport: "badminton", start: 14 * 60, end: 15 * 60, name: "Lina Test", phone, attemptKey };
    expect((await post(body)).status).toBe(201);
    const other = await post({ ...body, start: 15 * 60, end: 16 * 60 });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe("ATTEMPT_KEY_REUSED");
    expect(other.body.booking).toBeUndefined();
    const paidOtherwise = await post({ ...body, payFromWallet: true });
    expect(paidOtherwise.body.code).toBe("ATTEMPT_KEY_REUSED");
    expect(await countFor(phone)).toBe(1);
  });

  it("but a name or email corrected, the number written another way, or the shown total, change nothing: answered with the booking", async () => {
    const phone = guestPhone();
    const body = { courtId: courts[1], sport: "badminton", start: 16 * 60, end: 17 * 60, name: "Lina Test", phone, attemptKey: key() };
    const first = await post(body);
    expect(first.status).toBe(201);
    const again = await post({ ...body, name: "Lina Tester", email: "lina@attempts.test", phone: `${phone.slice(0, 3)} ${phone.slice(3)}`, marketing: false });
    expect(again.status).toBe(201);
    expect(again.body.booking.code).toBe(first.body.booking.code);
    expect(await countFor(phone)).toBe(1);
  });

  it("is refused at once while the first is at work, without waiting for it", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[1], sport: "badminton", start: 17 * 60, end: 18 * 60, name: "Lina Test", phone, attemptKey };
    expect((await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0, fingerprint: attemptFingerprint({ date, ...body }) })).state).toBe("claimed");
    const started = Date.now();
    const other = await post({ ...body, weeks: 2 });
    expect(other.body.code).toBe("ATTEMPT_KEY_REUSED");
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("may take over a key whose request failed with nothing booked, as a refused one may be used again", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[1], sport: "badminton", start: 18 * 60, end: 19 * 60, name: "Lina Test", phone, attemptKey };
    await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0, fingerprint: "an-earlier-choice" });
    await quiet(attemptKey, 60_000);
    const took = await post(body);
    expect(took.status).toBe(201);
    expect(await countFor(phone)).toBe(1);
  });

  it("the digest is of the material choices only", () => {
    const base = { courtId: 1, date: "2027-01-04", start: 480, end: 540, name: "A", phone: "012-345 6789", weeks: 1, attemptKey: "x".repeat(16) };
    expect(attemptFingerprint(base)).toBe(attemptFingerprint({ ...base, name: "B", email: "b@x.test", expectedTotal: 2000, weeks: undefined, addons: [], promoCode: "", attemptKey: "y".repeat(16) }));
    expect(attemptFingerprint(base)).toBe(attemptFingerprint({ ...base, phone: "0123456789" }));
    for (const change of [{ courtId: 2 }, { date: "2027-01-05" }, { start: 540 }, { weeks: 2 }, { players: 3 }, { participantIds: [7] }, { payFromWallet: true }, { payWithPasses: ["P-1"] }, { addons: [{ addonId: 1, quantity: 1 }] }, { promoCode: "SAVE" }, { moreCourts: [3] }, { phone: "0199999999" }])
      expect(attemptFingerprint({ ...base, ...change })).not.toBe(attemptFingerprint(base));
  });
});

describe("the clean-up", () => {
  it("keeps an attempt stopped part-way past the two days, until the day after the last date it was for; its bookings stay", async () => {
    const who = await customer();
    const phone = who.phone;
    const attemptKey = key();
    diesAt(AFTER_PAYING);
    await expect(post({ courtId: courts[3], sport: "badminton", start: 16 * 60, end: 17 * 60, weeks: 2, name: who.name, phone, attemptKey }, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    // Three days on and never flagged (no scheduler, no retry): kept.
    await quiet(attemptKey, 3 * 24 * 60 * 60_000);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeDefined();
    // Flagged: still kept while its last date is ahead.
    await flagStoppedAttempts({ key: attemptKey });
    expect((await attemptRow(attemptKey))?.keep_until).toBe(addDays(date, 8));
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeDefined();
    expect(await attemptState(attemptKey)).toBe("unresolved");
    // Past it: deleted, its bookings untouched.
    await getDb().prepare("UPDATE booking_attempts SET keep_until = CURRENT_DATE - 1 WHERE key = ?").run(attemptKey);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeUndefined();
    expect(await countFor(phone)).toBe(2);
  });

  it("deletes after two days an attempt with nothing standing under it, and an answered one", async () => {
    const phone = guestPhone();
    const failed = key();
    await claimAttempt(failed, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0 });
    const answered = key();
    expect((await post({ courtId: courts[3], sport: "badminton", start: 17 * 60, end: 18 * 60, name: "Lina Test", phone, attemptKey: answered })).status).toBe(201);
    for (const k of [failed, answered]) await quiet(k, 3 * 24 * 60 * 60_000);
    await pruneOldData();
    expect(await attemptRow(failed)).toBeUndefined();
    expect(await attemptRow(answered)).toBeUndefined();
    expect(await countFor(phone)).toBe(1);
  });
});
