import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { createAdmin, getAdminById } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { pruneOldData } from "../src/lib/privacy";
import { newAttemptKey, attemptKeyCanStart, isAttemptKeyFormat, MAX_CLOCK_AHEAD_MS } from "../src/lib/attempt-key";
import { createBooking, createCourt, createVenue, getPass, getWalletBalance, issuePass, payBookingFromWallet, topUpWallet } from "../src/lib/store";
import {
  ATTEMPT_MAX_RECOVERIES,
  attemptFingerprint,
  attemptState,
  callerDigest,
  claimAttempt,
  flagStoppedAttempt,
  reconcileStoppedAttempts,
  recoverStoppedAttempt,
  recoverStoppedAttempts,
  STOPPED_ATTEMPTS_ALERT,
  stoppedAttemptWorklist,
  reconcileVenueAttempt,
} from "../src/lib/booking-attempts";
import { clearAlert } from "../src/lib/alerts";
import { setHoldPolicy } from "../src/lib/holds";
import { savePaymentSettings } from "../src/lib/payments";
import { addBooker, saveAccount } from "../src/lib/accounts";
import { phoneKey } from "../src/lib/phone";
import { addDays, todayISO } from "../src/lib/time";
import { POST as book } from "../src/app/api/bookings/route";

/**
 * Recovering a booking attempt (B124, B150; ADR 0103; lib/booking-attempts.ts, lib/attempt-fence.ts, migrations 0394 and
 * 0397). Each booking a request makes is linked to its key in the transaction that makes it; a retry reads what was really
 * made from those links, and a request that stopped after booking is finished by the app where that is safe, or left to a
 * person. Covered here: the answer lost, the process killed after booking and at each step after it, the answer that
 * cannot be stored, several servers at once, two recoveries and a recovery racing a retry or the request itself woken, a
 * recovery that fails part-way, a weekly booking and several courts stopped part-way, payment by a pass, credit and an
 * account each written once, the hold of a venue that asks payment online, what is left to a person and why, the owners'
 * alert and the venue's managers, the same key with other choices, and the clean-up: seven days to replay, a stopped one
 * kept until reconciled.
 *
 * "The process died" is a statement made to throw where the route would have gone on: everything committed before it
 * stands, nothing after it runs, and the request's own clean-up (`finally`) runs as it would on a crash it survived.
 */

let venueId: number;
const courts: number[] = [];
let managerId: number;
/** A venue that asks for payment online to hold a booking, for 15 minutes. */
let holdCourt: number;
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
  booking: { id: number; code: string; paidVia?: string | null };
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
    .prepare(
      `SELECT booking_ids, settled_at, flagged_at, plan, keep_until::text AS keep_until, after_booking, priced_at, recoveries, stop_reason, resolved_how
         FROM booking_attempts WHERE key = ?`
    )
    .get(attemptKey)) as
    | {
        booking_ids: string | null;
        settled_at: string | null;
        flagged_at: string | null;
        plan: string | null;
        keep_until: string | null;
        after_booking: string | null;
        priced_at: string | null;
        recoveries: number;
        stop_reason: string | null;
        resolved_how: string | null;
      }
    | undefined;

/** The ids of the bookings linked to an attempt. */
const linkedIds = async (attemptKey: string) =>
  ((await getDb().prepare("SELECT booking_id FROM booking_attempt_bookings WHERE attempt_key = ? ORDER BY booking_id").all(attemptKey)) as { booking_id: number }[]).map((r) =>
    Number(r.booking_id)
  );

/** What the ledgers hold for a booking: credit taken (lines), pass entries spent (lines), and how it stands. */
async function ledger(bookingId: number) {
  const db = getDb();
  const credit = ((await db.prepare("SELECT COUNT(*)::int AS n FROM wallet_entries WHERE booking_id = ? AND amount < 0").get(bookingId)) as { n: number }).n;
  const passes = ((await db.prepare("SELECT COUNT(*)::int AS n FROM pass_entries WHERE booking_id = ? AND delta < 0").get(bookingId)) as { n: number }).n;
  const b = (await db.prepare("SELECT status, payment_status, paid_via, account_id, hold_until FROM bookings WHERE id = ?").get(bookingId)) as {
    status: string;
    payment_status: string;
    paid_via: string | null;
    account_id: number | null;
    hold_until: string | null;
  };
  return { credit, passes, ...b };
}

/** Mail queued for the venue's managers about this attempt. */
const managerMail = async (attemptKey: string) =>
  (await getDb().prepare("SELECT recipient, subject, body FROM messages WHERE dedupe_key LIKE ? ORDER BY id").all(`booking-attempt-stopped:${attemptKey}:%`)) as {
    recipient: string;
    subject: string;
    body: string;
  }[];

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
  const h = await createVenue({ name: "Holding Hall", area: "PJ", address: "3 Jalan Cuba", phone: "0333330002" });
  if (!h.ok) throw new Error("venue");
  const hc = await createCourt({ venueId: h.venue.id, name: "Court H", sport: "badminton", offPeakRate: 30, peakRate: 30 });
  if (!hc.ok) throw new Error(hc.error);
  holdCourt = hc.court.id;
  const saved = await savePaymentSettings(h.venue.id, { apiKey: "api-key-1234", collectionId: "col123", xSignatureKey: "S-key", sandbox: true, enabled: true });
  if (!saved.ok) throw new Error(saved.error);
  const hold = await setHoldPolicy(h.venue.id, { on: true, minutes: 15 });
  if (!hold.ok) throw new Error(hold.error);
  const o = await createVenue({ name: "Other Hall", area: "Shah Alam", address: "4 Jalan Cuba", phone: "0333330003" });
  if (!o.ok) throw new Error("venue");
  // Another venue's manager, who hears nothing of the first's.
  const other = await createAdmin({ name: "Osman", email: "other-mgr@attempts.test", password: "a long enough password", venueId: o.venue.id, role: "manager" });
  if (!other.ok) throw new Error(other.error);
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

describe("the process killed after booking, finished by the app (B150)", () => {
  it("is still at work at first; two minutes on the retry finishes it and is answered with its booking, nothing booked again, nobody alerted", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[2], sport: "badminton", start: 8 * 60, end: 9 * 60, name: "Lina Test", phone, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    // The booking committed and stands, linked; the key was kept; its terms were settled before it died.
    expect(await countFor(phone)).toBe(1);
    expect(await unlinked(phone)).toBe(0);
    expect((await attemptRow(attemptKey))?.priced_at).not.toBeNull();
    // What it was to do after booking is on the attempt, without the name or number.
    const after = JSON.parse((await attemptRow(attemptKey))!.after_booking!) as Record<string, unknown>;
    expect(after).toEqual({ pay: null, online: true, locale: "en", byHand: [] });
    // A retry at once: still being made, as far as anybody can tell (without the route's 20-second wait).
    // Said with the booking it has made so far, so the customer can be told it is theirs (B150).
    const busy = await claimAttempt(attemptKey, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0, fingerprint: attemptFingerprint({ date, ...body }) });
    expect(busy.state).toBe("busy");
    expect((busy as { bookings?: { id: number }[] }).bookings?.map((b) => b.id)).toEqual(await linkedIds(attemptKey));
    expect(await attemptState(attemptKey)).toBe("processing");
    // Three minutes on: finished by the retry, and answered with the booking as a completed attempt is.
    await quiet(attemptKey, THREE_MINUTES);
    expect(await attemptState(attemptKey)).toBe("unresolved");
    const later = await post(body);
    expect(later.status).toBe(201);
    expect(later.body.replayed).toBe(true);
    expect(later.body.recovered).toBe(true);
    const code = later.body.booking.code;
    expect(later.body.link).toMatch(new RegExp(`^/my-booking\\?code=${code}&t=`));
    expect(await countFor(phone)).toBe(1);
    const row = await attemptRow(attemptKey);
    expect(row?.resolved_how).toBe("recovered");
    expect(row?.flagged_at).toBeNull();
    expect(await attemptState(attemptKey)).toBe("completed");
    // The language it was made in, which the request did not get to write.
    expect(((await getDb().prepare("SELECT locale FROM bookings WHERE code = ?").get(code)) as { locale: string }).locale).toBe("en");
    // Nobody is told of a request the app finished.
    expect((await alertDetail()) ?? "").not.toContain(code);
    expect(await managerMail(attemptKey)).toEqual([]);
    // Again: the same, nothing more booked.
    const again = await post(body);
    expect(again.status).toBe(201);
    expect(again.body.booking.code).toBe(code);
    expect(await countFor(phone)).toBe(1);
  });

  it("is finished by the scheduler even when the customer never comes back", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[2], sport: "badminton", start: 9 * 60, end: 10 * 60, name: "Lina Test", phone, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    // Not yet: it may still be at work.
    await recoverStoppedAttempts();
    expect((await attemptRow(attemptKey))?.settled_at).toBeNull();
    expect(await attemptState(attemptKey)).toBe("processing");
    await quiet(attemptKey, THREE_MINUTES);
    expect((await recoverStoppedAttempts()).recovered).toBeGreaterThanOrEqual(1);
    expect(await attemptState(attemptKey)).toBe("completed");
    expect((await attemptRow(attemptKey))?.flagged_at).toBeNull();
    // Looked at again: nothing more to do.
    expect(await recoverStoppedAttempt(attemptKey)).toBe("not_stopped");
    const replay = await post(body);
    expect(replay.status).toBe(201);
    expect(replay.body.replayed).toBe(true);
    expect(await countFor(phone)).toBe(1);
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

  it("where not even its finish could be written, the retry two minutes on finishes it and answers with the booking, booking nothing", async () => {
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
    expect(again.status).toBe(201);
    expect(again.body.recovered).toBe(true);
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
  it("finished by the app: answered with the weeks made and the week skipped as taken named, never as all three, nothing more booked", async () => {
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
    expect(again.status).toBe(201);
    expect(again.body.recovered).toBe(true);
    expect(again.body.bookings.map((b) => b.date)).toEqual([date, addDays(date, 14)]);
    expect(again.body.skipped).toEqual([{ date: addDays(date, 7), reason: "not booked" }]);
    expect(await countFor(phone)).toBe(2);
  });

  it("left to a person: names the weeks made and the week not, never calls it done, and books nothing more under the key", async () => {
    const who = await customer();
    const phone = who.phone;
    const attemptKey = key();
    expect((await post({ courtId: courts[5], sport: "badminton", date: addDays(date, 7), start: 10 * 60, end: 11 * 60, name: "Other Test", phone: guestPhone() })).status).toBe(201);
    const body = { courtId: courts[5], sport: "badminton", start: 10 * 60, end: 11 * 60, weeks: 3, skipConflicts: true, name: who.name, phone, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    // As a request with a step the app does not finish itself (a renewal, payment at the counter) records it.
    await getDb().prepare("UPDATE booking_attempts SET after_booking = jsonb_set(after_booking::jsonb, '{byHand}', '[\"renewal\"]')::text WHERE key = ?").run(attemptKey);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body, who.cookie);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ATTEMPT_PARTIAL");
    expect(again.body.vars).toMatchObject({ made: 2, of: 3, missing: addDays(date, 7) });
    expect(again.body.bookings.map((b) => b.date)).toEqual([date, addDays(date, 14)]);
    expect(String(again.body.vars?.codes)).toBe(again.body.bookings.map((b) => b.code).join(", "));
    expect(await countFor(phone)).toBe(2);
    expect(await alertDetail()).toContain("2 of 3 bookings made");
    expect((await attemptRow(attemptKey))?.stop_reason).toBe("by_hand");
    // Said to the customer booking by booking: the date, time and court, that it stands and is not paid, the week not
    // booked, that the venue has been told (B150; components/StoppedBooking.tsx).
    expect(again.body.stopped).toMatchObject({ kind: "partial", escalated: true, of: 3, missing: [addDays(date, 7)], asked: null, timeZone: "Asia/Kuala_Lumpur" });
    expect((again.body.stopped as { bookings: Record<string, unknown>[] }).bookings.map((b) => [b.date, b.startMin, b.endMin, b.court, b.status, b.payment, b.paymentStarted])).toEqual([
      [date, 600, 660, "Court 6", "confirmed", "unpaid", false],
      [addDays(date, 14), 600, 660, "Court 6", "confirmed", "unpaid", false],
    ]);
    expect(again.body.link).toMatch(/^\/my-booking\?code=/);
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

  it("stopped after they were made: finished, every court answered, none booked again", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: courts[0], moreCourts: [courts[1], courts[3]], sport: "badminton", start: 13 * 60, end: 14 * 60, name: "Team Test", phone, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect(await countFor(phone)).toBe(3);
    expect(await unlinked(phone)).toBe(0);
    expect(JSON.parse((await attemptRow(attemptKey))!.after_booking!)).toMatchObject({ group: true });
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body);
    expect(again.status).toBe(201);
    expect(again.body.bookings).toHaveLength(3);
    expect(await countFor(phone)).toBe(3);
  });
});

describe("money and entitlements, each written once (B150)", () => {
  async function pass(phone: string, holderName = "Lina Test") {
    const sold = await issuePass({ venueId, sport: "badminton", name: "Ten hours", entries: 10, price: 100, holderName, holderPhone: phone, expiresOn: addDays(todayISO(), 90), adminId: managerId });
    if (!sold.ok) throw new Error(sold.error);
    return sold.pass;
  }

  it("a pass that paid every week before the request stopped is spent once, never again by the app or a retry", async () => {
    const who = await customer();
    const phone = who.phone;
    const held = await pass(phone, who.name);
    const attemptKey = key();
    const body = { courtId: courts[4], sport: "badminton", start: 10 * 60, end: 11 * 60, weeks: 2, name: who.name, phone, payWithPasses: [held.code], attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect((await getPass(held.code))!.remaining).toBe(8);
    // The pass named by its id, never its code.
    const after = (await attemptRow(attemptKey))!.after_booking!;
    expect(JSON.parse(after)).toMatchObject({ pay: "pass", passes: [held.id] });
    expect(after).not.toContain(held.code);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body, who.cookie);
    expect(again.status).toBe(201);
    expect(again.body.bookings.map((b) => [b.paymentStatus, b.paidVia])).toEqual([
      ["paid", "pass"],
      ["paid", "pass"],
    ]);
    await post(body, who.cookie);
    expect((await getPass(held.code))!.remaining).toBe(8);
    for (const id of await linkedIds(attemptKey)) expect((await ledger(id)).passes).toBe(1);
    expect(await countFor(phone)).toBe(2);
  });

  it("stopped between two weeks' payment: the app pays the second week with the pass, each week's entry written once", async () => {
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
    expect((await recoverStoppedAttempts()).recovered).toBeGreaterThanOrEqual(1);
    expect((await getPass(held.code))!.remaining).toBe(8);
    for (const id of await linkedIds(attemptKey)) expect(await ledger(id)).toMatchObject({ passes: 1, credit: 0, payment_status: "paid", paid_via: "pass" });
    const again = await post(body, who.cookie);
    expect(again.status).toBe(201);
    expect(again.body.bookings.map((b) => b.paymentStatus)).toEqual(["paid", "paid"]);
    expect((await getPass(held.code))!.remaining).toBe(8);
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
    expect(again.status).toBe(201);
    expect(again.body.bookings[0].paidVia).toBe("credit");
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect((await ledger(again.body.bookings[0].id)).credit).toBe(1);
    expect(await countFor(who.phone)).toBe(1);
  });

  it("credit asked for and not yet taken when the request stopped: the app takes it, once", async () => {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[5], sport: "badminton", start: 13 * 60, end: 14 * 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey };
    diesAt(/INSERT INTO wallet_entries/);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect(await getWalletBalance(who.id, venueId)).toBe(50);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body, who.cookie);
    expect(again.status).toBe(201);
    expect(again.body.bookings[0]).toMatchObject({ paymentStatus: "paid", paidVia: "credit" });
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect((await ledger(again.body.bookings[0].id)).credit).toBe(1);
    // Sent again and looked at again: nothing more taken.
    await post(body, who.cookie);
    await recoverStoppedAttempts();
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
  });

  it("credit asked for that does not cover it: left unpaid, as the request itself would have, and finished", async () => {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 5, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[5], sport: "badminton", start: 14 * 60, end: 15 * 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey };
    diesAt(/UPDATE booking_attempts SET priced_at/);
    // The mark that its terms were settled is never fatal: the request goes on, refuses the credit, and answers.
    const first = await post(body, who.cookie);
    vi.restoreAllMocks();
    expect(first.status).toBe(201);
    expect(first.body.walletErrorCode).toBe("NOT_ENOUGH_CREDIT");
    expect(await getWalletBalance(who.id, venueId)).toBe(5);
    const stopped = key();
    const body2 = { ...body, start: 15 * 60, end: 16 * 60, attemptKey: stopped };
    diesAt(AFTER_PAYING);
    await expect(post(body2, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await quiet(stopped, THREE_MINUTES);
    expect(await recoverStoppedAttempt(stopped)).toBe("recovered");
    expect(await ledger((await linkedIds(stopped))[0])).toMatchObject({ credit: 0, payment_status: "unpaid" });
    expect(await getWalletBalance(who.id, venueId)).toBe(5);
  });

  it("on a company account, charged before its terms were settled: finished without paying or holding, on the account once", async () => {
    const who = await customer();
    await getDb().prepare("UPDATE users SET verified_phone = phone WHERE id = ?").run(who.id);
    const acc = await saveAccount(venueId, { name: "Sekolah Cuba", email: "accounts@sekolah.test" });
    if (!acc.ok) throw new Error(acc.error);
    const booker = await addBooker(venueId, acc.account.id, { name: who.name, phone: who.phone });
    if (!booker.ok) throw new Error(booker.error);
    const attemptKey = key();
    const body = { courtId: courts[0], sport: "badminton", start: 15 * 60, end: 16 * 60, name: who.name, phone: who.phone, chargeTo: acc.account.id, attemptKey };
    diesAt(AFTER_PAYING);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body, who.cookie);
    expect(again.status).toBe(201);
    expect(await ledger(again.body.bookings[0].id)).toMatchObject({ account_id: acc.account.id, payment_status: "unpaid", credit: 0, passes: 0, hold_until: null });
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

describe("at a venue that holds bookings for payment online (B150)", () => {
  it("stopped before its hold: held from when it was made, so a retry within the venue's minutes can still pay", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: holdCourt, sport: "badminton", start: 8 * 60, end: 9 * 60, name: "Lina Test", phone, attemptKey };
    diesAt(/SET hold_until = LEAST\(datetime\('now'/);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    const [id] = await linkedIds(attemptKey);
    expect((await ledger(id)).hold_until).toBeNull();
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body);
    expect(again.status).toBe(201);
    const made = (await getDb().prepare("SELECT datetime(created_at, '+15 minutes') AS h FROM bookings WHERE id = ?").get(id)) as { h: string };
    expect(await ledger(id)).toMatchObject({ status: "confirmed", payment_status: "unpaid", hold_until: made.h });
    // Looked at again: the hold is not moved.
    await recoverStoppedAttempts();
    expect((await ledger(id)).hold_until).toBe(made.h);
  });

  it("stopped before its hold and found after the hold would have run out: let go, as an unpaid hold is", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: holdCourt, sport: "badminton", start: 10 * 60, end: 11 * 60, name: "Lina Test", phone, attemptKey };
    diesAt(/SET hold_until = LEAST\(datetime\('now'/);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    const [id] = await linkedIds(attemptKey);
    await getDb().prepare("UPDATE bookings SET created_at = datetime('now', '-20 minutes') WHERE id = ?").run(id);
    await quiet(attemptKey, 20 * 60_000);
    expect(await recoverStoppedAttempt(attemptKey)).toBe("recovered");
    expect(await ledger(id)).toMatchObject({ status: "cancelled", payment_status: "unpaid" });
    // The court is free again.
    expect((await post({ ...body, phone: guestPhone(), attemptKey: key() })).status).toBe(201);
  });

  it("an online payment started for a booking still unpaid: left to a person, the gateway not guessed at", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: holdCourt, sport: "badminton", start: 12 * 60, end: 13 * 60, name: "Lina Test", phone, attemptKey };
    diesAt(/SET hold_until = LEAST\(datetime\('now'/);
    await expect(post(body)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    const [id] = await linkedIds(attemptKey);
    const pay = (await getDb()
      .prepare("INSERT INTO online_payments (provider, bill_id, url, venue_id, amount) VALUES ('billplz', ?, 'https://pay.example/x', (SELECT venue_id FROM courts WHERE id = ?), 30) RETURNING id")
      .get(`bill-${attemptKey}`, holdCourt)) as { id: number };
    await getDb().prepare("INSERT INTO online_payment_bookings (payment_id, booking_id) VALUES (?, ?)").run(pay.id, id);
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ATTEMPT_UNRESOLVED");
    expect((await attemptRow(attemptKey))?.stop_reason).toBe("online_payment");
    // The customer is told the booking stands, a payment was started and is not confirmed (never to pay again), and the venue was told.
    expect(again.body.stopped).toMatchObject({ kind: "unresolved", escalated: true, missing: [], of: null });
    expect((again.body.stopped as { bookings: Record<string, unknown>[] }).bookings).toEqual([
      expect.objectContaining({ date, startMin: 720, endMin: 780, court: "Court H", status: "confirmed", payment: "unpaid", paymentStarted: true, holdUntil: null }),
    ]);
    expect(await ledger(id)).toMatchObject({ status: "confirmed", hold_until: null });
  });
});

describe("two at once: never twice (B150)", () => {
  /** A request asking for credit that died before taking it, quiet three minutes. */
  async function stoppedBeforeCredit(start: number) {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[1], sport: "badminton", start, end: start + 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey };
    diesAt(/INSERT INTO wallet_entries/);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await quiet(attemptKey, THREE_MINUTES);
    return { who, attemptKey, body, id: (await linkedIds(attemptKey))[0] };
  }

  it("two recoveries (two servers): one finishes it, the other does nothing; the credit taken once", async () => {
    const { who, attemptKey, id } = await stoppedBeforeCredit(8 * 60);
    const outcomes = await Promise.all([recoverStoppedAttempt(attemptKey), recoverStoppedAttempt(attemptKey)]);
    expect(outcomes.filter((o) => o === "recovered")).toHaveLength(1);
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect((await ledger(id)).credit).toBe(1);
    expect(Number((await attemptRow(attemptKey))?.recoveries)).toBe(1);
  });

  it("the scheduler on two servers at once: finished once", async () => {
    const { who, attemptKey, id } = await stoppedBeforeCredit(9 * 60);
    await Promise.all([recoverStoppedAttempts(), recoverStoppedAttempts()]);
    expect(await attemptState(attemptKey)).toBe("completed");
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect((await ledger(id)).credit).toBe(1);
  });

  it("the app finishing it while the customer sends it again: both see one booking, paid once", async () => {
    const { who, attemptKey, body, id } = await stoppedBeforeCredit(11 * 60);
    const [, retry] = await Promise.all([recoverStoppedAttempt(attemptKey), post(body, who.cookie)]);
    expect(retry.status).toBe(201);
    expect(retry.body.booking.id).toBe(id);
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect((await ledger(id)).credit).toBe(1);
    expect(await countFor(who.phone)).toBe(1);
  });

  it("two retries at once: one finishes it, both are answered with it, paid once", async () => {
    const { who, body, id } = await stoppedBeforeCredit(19 * 60);
    const [a, b] = await Promise.all([post(body, who.cookie), post(body, who.cookie)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.booking.id).toBe(id);
    expect(b.body.booking.id).toBe(id);
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect((await ledger(id)).credit).toBe(1);
  });

  it("the app finishing it while the request itself wakes and pays: the credit taken once", async () => {
    const { who, attemptKey, id } = await stoppedBeforeCredit(20 * 60);
    // What the woken request does next is pay the booking from credit (its own transaction, under the booking's lock).
    const [outcome, woke] = await Promise.all([recoverStoppedAttempt(attemptKey), payBookingFromWallet(id)]);
    expect(outcome).toBe("recovered");
    expect(woke.ok === false ? woke.code : "paid").toMatch(/paid|ALREADY_PAID/);
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect((await ledger(id)).credit).toBe(1);
  });
});

describe("a recovery that stops part-way (B150)", () => {
  async function stoppedBeforeCredit(start: number) {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[2], sport: "badminton", start, end: start + 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey };
    diesAt(/INSERT INTO wallet_entries/);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await quiet(attemptKey, THREE_MINUTES);
    return { who, attemptKey, body, id: (await linkedIds(attemptKey))[0] };
  }

  // Each step of the app's own run: taking the credit, writing the language, marking it finished.
  it.each([
    ["taking the credit", /INSERT INTO wallet_entries/, 13 * 60],
    ["keeping the language", /UPDATE bookings SET locale = \?/, 14 * 60],
    ["marking it finished", /UPDATE booking_attempts SET settled_at = now\(\), booking_ids/, 15 * 60],
  ])("stopped while %s: undone whole, and the next run finishes it, the credit taken once", async (_step, at, start) => {
    const { who, attemptKey, id } = await stoppedBeforeCredit(start);
    diesAt(at);
    await expect(recoverStoppedAttempt(attemptKey)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    // Nothing of it stands: no credit taken, not finished; it was taken over, so it is quiet again before the next try.
    expect(await getWalletBalance(who.id, venueId)).toBe(50);
    expect(await ledger(id)).toMatchObject({ credit: 0, payment_status: "unpaid" });
    expect((await attemptRow(attemptKey))?.settled_at).toBeNull();
    expect(await attemptState(attemptKey)).toBe("processing");
    expect(await recoverStoppedAttempt(attemptKey)).toBe("busy");
    await quiet(attemptKey, THREE_MINUTES);
    expect(await recoverStoppedAttempt(attemptKey)).toBe("recovered");
    expect(await getWalletBalance(who.id, venueId)).toBe(50 - 20);
    expect((await ledger(id)).credit).toBe(1);
    expect(Number((await attemptRow(attemptKey))?.recoveries)).toBe(2);
  });

  it("a scheduler run in which one fails goes on with the others and then says it failed", async () => {
    // Whatever earlier cases left, finished first, so the one that fails is this one.
    await recoverStoppedAttempts();
    const { attemptKey } = await stoppedBeforeCredit(16 * 60);
    diesAt(/UPDATE bookings SET locale = \?/);
    await expect(recoverStoppedAttempts()).rejects.toThrow(/could not be finished/);
    vi.restoreAllMocks();
    expect((await attemptRow(attemptKey))?.settled_at).toBeNull();
  });

  it(`after ${ATTEMPT_MAX_RECOVERIES} tries it is left to a person`, async () => {
    const { attemptKey, id } = await stoppedBeforeCredit(17 * 60);
    await getDb().prepare("UPDATE booking_attempts SET recoveries = ? WHERE key = ?").run(ATTEMPT_MAX_RECOVERIES, attemptKey);
    expect(await recoverStoppedAttempt(attemptKey)).toBe("escalated");
    expect((await attemptRow(attemptKey))?.stop_reason).toBe("failed");
    expect((await ledger(id)).credit).toBe(0);
  });
});

describe("left to a person (B150, B124)", () => {
  it("stopped before its terms were settled (putting on a discount): said unresolved, the owners and the venue's managers told why, nothing paid", async () => {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[3], sport: "badminton", start: 18 * 60, end: 19 * 60, name: who.name, phone: who.phone, payFromWallet: true, promoCode: "NOSUCHCODE", attemptKey };
    diesAt(/UPPER\(p\.code\) = UPPER/);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    expect(await countFor(who.phone)).toBe(1);
    expect((await attemptRow(attemptKey))?.priced_at).toBeNull();
    await quiet(attemptKey, THREE_MINUTES);
    const again = await post(body, who.cookie);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ATTEMPT_UNRESOLVED");
    const code = again.body.bookings[0].code;
    expect((await attemptRow(attemptKey))?.stop_reason).toBe("terms");
    expect(await getWalletBalance(who.id, venueId)).toBe(50);
    // The owners: the venue, the code, and why the app left it.
    expect(await alertDetail()).toContain(code);
    expect(await alertDetail()).toContain("Recovery Hall");
    expect(await alertDetail()).toContain("before its coach, extras, discount, price check or account charge");
    // This venue's managers, once, with its code; the other venue's, nothing.
    const mail = await managerMail(attemptKey);
    expect(mail.map((m) => m.recipient)).toEqual(["recovery-mgr@attempts.test"]);
    expect(mail[0].subject).toContain(code);
    expect(mail[0].body).toContain(code);
    expect(mail[0].body).not.toContain(who.phone);
    // Looked at again, by the scheduler or another retry: not taken up again, not told twice.
    await recoverStoppedAttempts();
    expect(await post(body, who.cookie)).toMatchObject({ status: 409 });
    expect(await managerMail(attemptKey)).toHaveLength(1);
    expect(await getWalletBalance(who.id, venueId)).toBe(50);
  });

  it("from before the steps after booking were recorded: left to a person", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    diesAt(AFTER_PAYING);
    await expect(post({ courtId: courts[4], sport: "badminton", start: 18 * 60, end: 19 * 60, name: "Lina Test", phone, attemptKey })).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await getDb().prepare("UPDATE booking_attempts SET after_booking = NULL, priced_at = NULL WHERE key = ?").run(attemptKey);
    await quiet(attemptKey, THREE_MINUTES);
    expect(await recoverStoppedAttempt(attemptKey)).toBe("escalated");
    expect((await attemptRow(attemptKey))?.stop_reason).toBe("unknown");
    expect(await managerMail(attemptKey)).toHaveLength(1);
  });

  it("Dealt with on the owners' alert reconciles every request it named; one flagged after it was raised stays, and the alert is raised again for it", async () => {
    const stop = async (start: number) => {
      const attemptKey = key();
      diesAt(AFTER_PAYING);
      await expect(post({ courtId: courts[4], sport: "badminton", start, end: start + 60, name: "Lina Test", phone: guestPhone(), attemptKey })).rejects.toThrow("process died");
      vi.restoreAllMocks();
      await quiet(attemptKey, THREE_MINUTES);
      return attemptKey;
    };
    const a = await stop(19 * 60);
    const b = await stop(20 * 60);
    expect(await flagStoppedAttempt(a, "by_hand")).toBe(true);
    expect(await flagStoppedAttempt(a, "by_hand")).toBe(false);
    expect(await flagStoppedAttempt(b, "by_hand")).toBe(true);
    // The alert was last raised before `b` was flagged, as when it is flagged after the owner read the alert.
    await getDb().prepare("UPDATE booking_attempts SET flagged_at = now() - interval '2 minutes' WHERE key = ?").run(a);
    await getDb().prepare("UPDATE system_alerts SET last_at = datetime('now', '-1 minutes') WHERE key = ?").run(STOPPED_ATTEMPTS_ALERT);
    expect(await reconcileStoppedAttempts()).toBeGreaterThanOrEqual(1);
    await clearAlert(STOPPED_ATTEMPTS_ALERT);
    expect((await attemptRow(a))?.resolved_how).toBe("owner");
    expect((await attemptRow(b))?.resolved_how).toBeNull();
    // Still answered as it stands: the bookings named, nothing booked.
    expect(await attemptState(a)).toBe("unresolved");
    // The scheduler raises the alert again for what is not reconciled.
    await recoverStoppedAttempts();
    expect(await alertDetail()).not.toBeNull();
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

describe("venue managers review interrupted requests one at a time (B150)", () => {
  it("scopes the worklist, rejects stale evidence and concurrent repeats, and leaves money and other requests alone", async () => {
    const manager = await getAdminById(managerId);
    if (!manager) throw new Error("manager");
    const cases: { key: string; phone: string; bookingId: number }[] = [];
    for (const start of [8 * 60, 9 * 60]) {
      const attemptKey = key();
      const phone = guestPhone();
      diesAt(AFTER_PAYING);
      await expect(post({ courtId: courts[3], sport: "badminton", date: addDays(date, 1), start, end: start + 60, name: "Review Test", phone, attemptKey })).rejects.toThrow("process died");
      vi.restoreAllMocks();
      await quiet(attemptKey, THREE_MINUTES);
      expect(await flagStoppedAttempt(attemptKey, "by_hand")).toBe(true);
      const [bookingId] = await linkedIds(attemptKey);
      cases.push({ key: attemptKey, phone, bookingId });
    }
    // Other tests can leave flagged rows. Narrow the representative ids to the two made here.
    const work = await stoppedAttemptWorklist(manager);
    const first = work.items.find(x => x.bookingId === cases[0].bookingId);
    expect(first).toBeDefined();
    if (!first) throw new Error("missing review");
    expect(JSON.stringify(first)).not.toContain(cases[0].key);
    expect(JSON.stringify(first)).not.toContain(cases[0].phone);
    expect(JSON.stringify(first)).not.toContain("Review Test");
    expect(first.venueId).toBe(venueId);
    const desk = { ...manager, role: "desk" as const };
    const outside = { ...manager, venueId: -1, venueIds: [-1] };
    expect((await stoppedAttemptWorklist(desk)).items).toEqual([]);
    expect((await stoppedAttemptWorklist(outside)).items).toEqual([]);
    expect(await reconcileVenueAttempt(desk, first.bookingId, first.revision)).toBe("not_found");
    expect(await reconcileVenueAttempt(outside, first.bookingId, first.revision)).toBe("not_found");
    expect(await reconcileVenueAttempt(manager, first.bookingId, "0".repeat(64))).toBe("changed");
    const before = await ledger(first.bookingId);
    const results = await Promise.all([reconcileVenueAttempt(manager, first.bookingId, first.revision), reconcileVenueAttempt(manager, first.bookingId, first.revision)]);
    expect(results.filter(x => x === "done")).toHaveLength(1);
    expect((await attemptRow(cases[0].key))?.resolved_how).toBe("manager");
    expect((await attemptRow(cases[1].key))?.resolved_how).toBeNull();
    expect(await ledger(first.bookingId)).toEqual(before);
    expect(await countFor(cases[0].phone)).toBe(1);
    const audits = await getDb().prepare("SELECT admin_id, venue_id FROM staff_actions WHERE action = 'booking.attempt_reconciled' AND booking_code = ?").all(first.bookings[0].code);
    expect(audits).toEqual([{ admin_id: managerId, venue_id: venueId }]);
    expect((await stoppedAttemptWorklist(manager)).items.some(x => x.bookingId === first.bookingId)).toBe(false);
  });
});

describe("a manager of one branch and desk at another (B150)", () => {
  it("sees the requests of the branch they manage however many the other branch has waiting", async () => {
    const manager = await getAdminById(managerId);
    if (!manager) throw new Error("manager");
    const attemptKey = key();
    diesAt(AFTER_PAYING);
    await expect(post({ courtId: courts[3], sport: "badminton", date: addDays(date, 1), start: 10 * 60, end: 11 * 60, name: "Review Test", phone: guestPhone(), attemptKey })).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await quiet(attemptKey, THREE_MINUTES);
    expect(await flagStoppedAttempt(attemptKey, "by_hand")).toBe(true);
    const [mine] = await linkedIds(attemptKey);
    // A branch where they are desk, with more stopped requests than the page holds, each flagged before theirs.
    const d = await createVenue({ name: "Desk Branch", area: "Klang", address: "5 Jalan Cuba", phone: "0333330004" });
    if (!d.ok) throw new Error("venue");
    const dc = await createCourt({ venueId: d.venue.id, name: "Court D", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!dc.ok) throw new Error(dc.error);
    const theirs: string[] = [];
    for (let i = 0; i < 21; i++) {
      const on = addDays(date, 2 + Math.floor(i / 7));
      const b = await createBooking({ courtId: dc.court.id, date: on, hours: [8 + (i % 7)], name: "Desk Test", phone: guestPhone() });
      if (!b.ok) throw new Error(b.error);
      const k = key();
      theirs.push(k);
      await getDb().prepare("INSERT INTO booking_attempts (key, caller, flagged_at, stop_reason) VALUES (?, 'test', now() - interval '1 day', 'by_hand')").run(k);
      await getDb().prepare("INSERT INTO booking_attempt_bookings (attempt_key, booking_id, made_for, claim) VALUES (?, ?, ?, 'test')").run(k, b.booking.id, on);
    }
    try {
      const both = { ...manager, venueIds: [venueId, d.venue.id], heldBranches: [{ venueId, role: "manager" as const }, { venueId: d.venue.id, role: "desk" as const }] };
      const work = await stoppedAttemptWorklist(both);
      expect(work.items.some((x) => x.bookingId === mine)).toBe(true);
      expect(work.items.every((x) => x.venueId === venueId)).toBe(true);
    } finally {
      for (const k of theirs) await getDb().prepare("DELETE FROM booking_attempts WHERE key = ?").run(k);
      await getDb().prepare("UPDATE booking_attempts SET resolved_at = now(), resolved_how = 'owner' WHERE key = ?").run(attemptKey);
    }
  });
});

describe("the clean-up (B124: seven days to replay, a stopped one kept until reconciled)", () => {
  /** An attempt's every time moved back `days` days, as if it were that old. */
  const age = async (attemptKey: string, days: number) =>
    getDb()
      .prepare(
        `UPDATE booking_attempts SET created_at = created_at - (?::int * interval '1 day'), touched_at = touched_at - (?::int * interval '1 day'),
                answered_at = answered_at - (?::int * interval '1 day'), settled_at = settled_at - (?::int * interval '1 day'),
                resolved_at = resolved_at - (?::int * interval '1 day')
          WHERE key = ?`
      )
      .run(days, days, days, days, days, attemptKey);

  it("an answered legacy attempt replays at six days; after pruning, even an any-court retry is refused", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { venueId, sport: "badminton", start: 20 * 60, end: 21 * 60, name: "Lina Test", phone, attemptKey };
    const first = await post(body);
    expect(first.status).toBe(201);
    await age(attemptKey, 6);
    await pruneOldData();
    const within = await post(body);
    expect(within.status).toBe(201);
    expect(within.body.replayed).toBe(true);
    expect(within.body.booking.code).toBe(first.body.booking.code);
    await age(attemptKey, 2);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeUndefined();
    // The full replay row is gone, but a minimal retirement marker blocks even a new allocation.
    const after = await post(body);
    expect(after.status).toBe(409);
    expect(after.body.code).toBe("ATTEMPT_KEY_EXPIRED");
    expect(after.body.booking).toBeUndefined();
    const marker = await getDb().prepare("SELECT expires_at > now() AS live FROM booking_attempt_tombstones WHERE key_digest = encode(sha256(convert_to(?, 'UTF8')), 'hex')").get(attemptKey);
    expect(marker).toMatchObject({ live: true });
    const repeats = await Promise.all([post(body), post(body)]);
    expect(repeats.map((r) => r.body.code)).toEqual(["ATTEMPT_KEY_EXPIRED", "ATTEMPT_KEY_EXPIRED"]);
    expect(await countFor(phone)).toBe(1);
  });

  it("rejects expired or implausibly future versioned keys even without a stored attempt", async () => {
    const phone = guestPhone();
    const body = { venueId, sport: "badminton", start: 20 * 60, end: 21 * 60, name: "Lina Test", phone };
    const old = `v1-${Date.now() - 8 * 86_400_000}-${key()}`;
    const future = `v1-${Date.now() + 2 * 86_400_000}-${key()}`;
    for (const attemptKey of [old, future]) {
      const after = await post({ ...body, attemptKey });
      expect(after.status).toBe(409);
      expect(after.body.code).toBe("ATTEMPT_KEY_EXPIRED");
      expect(await attemptRow(attemptKey)).toBeUndefined();
    }
    expect(await countFor(phone)).toBe(0);
  });

  it("keeps the existing replay and refuses a versioned key after the full record is pruned", async () => {
    const phone = guestPhone();
    const attemptKey = newAttemptKey();
    const body = { venueId, sport: "badminton", start: 20 * 60, end: 21 * 60, name: "Lina Test", phone, attemptKey };
    const first = await post(body);
    expect(first.status).toBe(201);
    expect((await post(body)).body.booking.code).toBe(first.body.booking.code);
    await age(attemptKey, 8);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeUndefined();
    expect((await post(body)).body.code).toBe("ATTEMPT_KEY_EXPIRED");
    expect(await countFor(phone)).toBe(1);
    // The marker outlives the day a key's time may run ahead of the server, so a fast phone's key never starts again.
    const marker = (await getDb()
      .prepare("SELECT expires_at > now() + (? * interval '1 millisecond') AS outlives FROM booking_attempt_tombstones WHERE key_digest = encode(sha256(convert_to(?, 'UTF8')), 'hex')")
      .get(MAX_CLOCK_AHEAD_MS, attemptKey)) as { outlives: boolean };
    expect(marker.outlives).toBe(true);
  });

  it("books from a phone whose clock runs hours fast (the key's time is the browser's)", async () => {
    const phone = guestPhone();
    const attemptKey = `v1-${Date.now() + 3 * 60 * 60_000}-${key()}`;
    const made = await post({ venueId, sport: "badminton", date: addDays(date, 2), start: 20 * 60, end: 21 * 60, name: "Fast Clock", phone, attemptKey });
    expect(made.status).toBe(201);
    expect(await countFor(phone)).toBe(1);
  });

  it("versioned keys accept the seven-day boundary and a day's clock allowance, but not malformed versions", () => {
    const now = 1_800_000_000_000;
    const issued = (ms: number) => `v1-${ms}-abcdefghijklmnop`;
    expect(attemptKeyCanStart(issued(now - 7 * 86_400_000), now)).toBe(true);
    expect(attemptKeyCanStart(issued(now - 7 * 86_400_000 - 1), now)).toBe(false);
    expect(attemptKeyCanStart(issued(now + 86_400_000), now)).toBe(true);
    expect(attemptKeyCanStart(issued(now + 86_400_001), now)).toBe(false);
    expect(isAttemptKeyFormat("v1-invalid-abcdefghijklmnop")).toBe(false);
    expect(isAttemptKeyFormat(newAttemptKey())).toBe(true);
  });

  it("a finished one is kept seven days from when it was finished, however long ago it was made", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    diesAt(AFTER_PAYING);
    await expect(post({ courtId: courts[3], sport: "badminton", start: 21 * 60, end: 22 * 60, name: "Lina Test", phone, attemptKey })).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await quiet(attemptKey, 5 * 24 * 60 * 60_000);
    expect(await recoverStoppedAttempt(attemptKey)).toBe("recovered");
    await age(attemptKey, 6);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeDefined();
    await age(attemptKey, 2);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeUndefined();
    expect(await countFor(phone)).toBe(1);
  });

  it("an attempt stopped part-way is kept past every window until it is reconciled; then seven days more, and not before the day after its last date", async () => {
    const who = await customer();
    const phone = who.phone;
    const attemptKey = key();
    diesAt(AFTER_PAYING);
    await expect(post({ courtId: courts[3], sport: "badminton", start: 16 * 60, end: 17 * 60, weeks: 2, name: who.name, phone, attemptKey }, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    // Three days on and never looked at (no scheduler, no retry): kept.
    await quiet(attemptKey, 3 * 24 * 60 * 60_000);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeDefined();
    // Left to a person: kept, even long past its last date, while nobody has reconciled it.
    expect(await flagStoppedAttempt(attemptKey, "by_hand")).toBe(true);
    expect((await attemptRow(attemptKey))?.keep_until).toBe(addDays(date, 8));
    await age(attemptKey, 400);
    await getDb().prepare("UPDATE booking_attempts SET keep_until = CURRENT_DATE - 1 WHERE key = ?").run(attemptKey);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeDefined();
    expect(await attemptState(attemptKey)).toBe("unresolved");
    // Reconciled by the owner: kept seven days more.
    await getDb().prepare("UPDATE system_alerts SET last_at = datetime('now') WHERE key = ?").run(STOPPED_ATTEMPTS_ALERT);
    expect(await reconcileStoppedAttempts()).toBeGreaterThanOrEqual(1);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeDefined();
    await getDb().prepare("UPDATE booking_attempts SET resolved_at = now() - interval '8 days' WHERE key = ?").run(attemptKey);
    // And not while its last date is ahead.
    await getDb().prepare("UPDATE booking_attempts SET keep_until = CURRENT_DATE + 1 WHERE key = ?").run(attemptKey);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeDefined();
    await getDb().prepare("UPDATE booking_attempts SET keep_until = CURRENT_DATE - 1 WHERE key = ?").run(attemptKey);
    await pruneOldData();
    expect(await attemptRow(attemptKey)).toBeUndefined();
    // Its bookings untouched.
    expect(await countFor(phone)).toBe(2);
  });

  it("deletes after two days an attempt with nothing standing under it, and keeps an answered one", async () => {
    const phone = guestPhone();
    const failed = key();
    await claimAttempt(failed, callerDigest({ phoneKey: phoneKey(phone) }), { waitMs: 0 });
    const answered = key();
    expect((await post({ courtId: courts[3], sport: "badminton", start: 17 * 60, end: 18 * 60, name: "Lina Test", phone, attemptKey: answered })).status).toBe(201);
    for (const k of [failed, answered]) await age(k, 3);
    await pruneOldData();
    expect(await attemptRow(failed)).toBeUndefined();
    expect(await attemptRow(answered)).toBeDefined();
    expect(await countFor(phone)).toBe(1);
  });
});

describe("a slow request, and the app taking over between its steps (B150)", () => {
  // A day of its own, so none of these clashes with the cases above.
  const day = addDays(date, 2);
  /**
   * The request pauses after its terms are settled (as a slow server would between two steps), and `meanwhile` runs then:
   * the original then goes on to its next step, as it would after the pause.
   */
  function pausesAfterPricing(meanwhile: (attemptKey: string) => Promise<void>) {
    const db = getDb();
    const real = db.prepare.bind(db);
    let done = false;
    return vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      const stmt = real(sql);
      if (done || !/UPDATE booking_attempts SET priced_at/.test(sql)) return stmt;
      done = true;
      return {
        ...stmt,
        get: stmt.get.bind(stmt),
        all: stmt.all.bind(stmt),
        run: async (...args: unknown[]) => {
          const out = await stmt.run(...(args as never[]));
          await meanwhile(String(args[0]));
          return out;
        },
      } as never;
    });
  }

  it("quiet for less than the two minutes between steps: not taken over, and it finishes itself, the credit taken once", async () => {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[4], date: day, sport: "badminton", start: 8 * 60, end: 9 * 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey };
    let outcome: string | null = null;
    pausesAfterPricing(async (k) => {
      // A hundred seconds between two steps: slow, but within the two minutes the app waits before taking a request for stopped.
      await quiet(k, 100_000);
      outcome = await recoverStoppedAttempt(k);
    });
    const first = await post(body, who.cookie);
    vi.restoreAllMocks();
    expect(outcome).toBe("busy");
    expect(first.status).toBe(201);
    expect(first.body.recovered).toBeUndefined();
    const id = first.body.booking.id;
    expect(await ledger(id)).toMatchObject({ credit: 1, payment_status: "paid", paid_via: "credit" });
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect(Number((await attemptRow(attemptKey))?.recoveries)).toBe(0);
    expect(await managerMail(attemptKey)).toEqual([]);
  });

  it("quiet past the two minutes: the app finishes it, and the request, going on, does no step of it again and keeps no answer over the app's", async () => {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[4], date: day, sport: "badminton", start: 9 * 60, end: 10 * 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey };
    let outcome: string | null = null;
    pausesAfterPricing(async (k) => {
      await quiet(k, THREE_MINUTES);
      outcome = await recoverStoppedAttempt(k);
    });
    const first = await post(body, who.cookie);
    vi.restoreAllMocks();
    expect(outcome).toBe("recovered");
    // The request found the attempt no longer its own at its next step (paying): it did nothing more and said so.
    expect(first.status).toBe(409);
    expect(first.body.code).toBe("ATTEMPT_BUSY");
    const [id] = await linkedIds(attemptKey);
    expect(await ledger(id)).toMatchObject({ credit: 1, payment_status: "paid", paid_via: "credit" });
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect((await attemptRow(attemptKey))?.resolved_how).toBe("recovered");
    // The app's answer stands: a retry is answered with it, nothing booked or paid again; nobody alerted.
    const again = await post(body, who.cookie);
    expect(again.status).toBe(201);
    expect(again.body.recovered).toBe(true);
    expect(again.body.booking.id).toBe(id);
    expect(await countFor(who.phone)).toBe(1);
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
    expect(await managerMail(attemptKey)).toEqual([]);
  });

  it("at a venue that holds for payment: the hold the app put, from when it was made, is not moved by the request going on", async () => {
    const phone = guestPhone();
    const attemptKey = key();
    const body = { courtId: holdCourt, date: day, sport: "badminton", start: 14 * 60, end: 15 * 60, name: "Lina Test", phone, attemptKey };
    pausesAfterPricing(async (k) => {
      // Made five minutes ago, as a slow request's booking would have been.
      await getDb().prepare("UPDATE bookings SET created_at = datetime('now', '-5 minutes') WHERE id IN (SELECT booking_id FROM booking_attempt_bookings WHERE attempt_key = ?)").run(k);
      await quiet(k, THREE_MINUTES);
      expect(await recoverStoppedAttempt(k)).toBe("recovered");
    });
    const first = await post(body);
    vi.restoreAllMocks();
    expect(first.status).toBe(409);
    expect(first.body.code).toBe("ATTEMPT_BUSY");
    const [id] = await linkedIds(attemptKey);
    const made = (await getDb().prepare("SELECT datetime(created_at, '+15 minutes') AS h FROM bookings WHERE id = ?").get(id)) as { h: string };
    expect(await ledger(id)).toMatchObject({ status: "confirmed", payment_status: "unpaid", hold_until: made.h });
  });

  it("told it is being finished, with what stands, when the app could not finish it this time (nobody told yet)", async () => {
    const who = await customer();
    await topUpWallet({ userId: who.id, amount: 50, adminId: managerId, venueId });
    const attemptKey = key();
    const body = { courtId: courts[4], date: day, sport: "badminton", start: 11 * 60, end: 12 * 60, name: who.name, phone: who.phone, payFromWallet: true, attemptKey };
    diesAt(/INSERT INTO wallet_entries/);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await quiet(attemptKey, THREE_MINUTES);
    // The retry's own run of it fails part-way: still the app's to finish.
    diesAt(/UPDATE bookings SET locale = \?/);
    const again = await post(body, who.cookie);
    vi.restoreAllMocks();
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ATTEMPT_BUSY");
    expect(again.body.stopped).toMatchObject({ kind: "processing", escalated: false, asked: "credit", missing: [] });
    expect((again.body.stopped as { bookings: Record<string, unknown>[] }).bookings).toEqual([
      expect.objectContaining({ date: day, startMin: 660, endMin: 720, court: "Court 5", status: "confirmed", payment: "unpaid", paymentStarted: false }),
    ]);
    expect(again.body.link).toMatch(/^\/my-booking\?code=/);
    expect((await attemptRow(attemptKey))?.flagged_at).toBeNull();
    expect(await managerMail(attemptKey)).toEqual([]);
    // Then finished, the credit taken once.
    await quiet(attemptKey, THREE_MINUTES);
    expect((await post(body, who.cookie)).status).toBe(201);
    expect(await getWalletBalance(who.id, venueId)).toBe(30);
  });
});

describe("who is told of a request left to a person (B124)", () => {
  it("the platform's owners and that venue's managers only: not its front desk, not another venue's managers, and nothing of the customer", async () => {
    const desk = await createAdmin({ name: "Dewi Desk", email: "recovery-desk@attempts.test", password: "a long enough password", venueId, role: "desk" });
    if (!desk.ok) throw new Error(desk.error);
    const who = await customer();
    const attemptKey = key();
    const body = { courtId: courts[3], date: addDays(date, 2), sport: "badminton", start: 20 * 60, end: 21 * 60, name: who.name, phone: who.phone, promoCode: "NOSUCHCODE", attemptKey };
    diesAt(/UPPER\(p\.code\) = UPPER/);
    await expect(post(body, who.cookie)).rejects.toThrow("process died");
    vi.restoreAllMocks();
    await quiet(attemptKey, THREE_MINUTES);
    expect((await post(body, who.cookie)).body.code).toBe("ATTEMPT_UNRESOLVED");
    // Every message about it, to anybody: this venue's manager's alone.
    const mail = await managerMail(attemptKey);
    expect(mail.map((m) => m.recipient)).toEqual(["recovery-mgr@attempts.test"]);
    for (const m of mail) {
      expect(m.body).not.toContain(who.phone);
      expect(m.body).not.toContain(who.name);
      expect(m.body).not.toContain("Other Hall");
    }
    // The owners' alert: venues and codes, no customer's name or number.
    const detail = (await alertDetail()) ?? "";
    expect(detail).toContain("Recovery Hall");
    expect(detail).not.toContain(who.phone);
    expect(detail).not.toContain(who.name);
  });
});
