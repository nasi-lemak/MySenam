import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { releaseExpiredHolds, setHoldPolicy } from "../src/lib/holds";
import { guardianEntrant, type Entrant } from "../src/lib/competition-entrants";
import { answer, challenge, challengeForBookingForm, createLadder, join, joinAs, ladderHousekeeping, withdraw, type LadderInput } from "../src/lib/ladders";
import { addManaged } from "../src/lib/managed-people";
import { savePaymentSettings, settleBill, startBookingPayment } from "../src/lib/payments";
import { createCourt, findBooking, listVenues, setPaymentStatus } from "../src/lib/store";
import { challengeBookingHref } from "../src/lib/booking-address";
import { addDays, todayISO } from "../src/lib/time";
import { POST as book } from "../src/app/api/bookings/route";

/**
 * A ladder challenge's booking that attaches itself (docs/features/tournaments.md#court-time-and-booking-for-a-challenge; migration 0361).
 * *Book a court* carries the challenge's id to the booking form; a booking a player in it makes there keeps the challenge until it is
 * confirmed — at once when free or paid later, once paid where the venue holds bookings for payment — and is then attached through
 * `attachBooking`, with all its checks. Attaching holds nothing and never changes the booking; a refusal leaves an ordinary booking.
 */

vi.setConfig({ testTimeout: 60_000 });

let adminId: number;
/** The ladder's venue, which takes bookings on trust (paid at the counter). */
let venueId: number;
let paidCourt: number;
let freeCourt: number;
/** Another venue, which holds a booking made online until it is paid. */
let heldVenueId: number;
let heldCourt: number;
let n = 0;
let slot = 0;

async function person(name = "Lad"): Promise<User> {
  n++;
  const made = await registerUser({ name: `${name} Attach${n}`, email: `la${n}@ladder.test`, phone: `01382${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string; code?: string }): T {
  if (!r.ok) throw new Error(`${r.error} (${r.code ?? ""})`);
  return r.value;
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  adminId = (await listAdmins())[0].id;
  const [venue, other] = await listVenues();
  venueId = venue.id;
  heldVenueId = other.id;
  const paid = await createCourt({ venueId, name: "Ladder paid", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  const free = await createCourt({ venueId, name: "Ladder free", sport: "badminton", offPeakRate: 0, peakRate: 0 });
  const held = await createCourt({ venueId: heldVenueId, name: "Ladder held", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!paid.ok || !free.ok || !held.ok) throw new Error("court");
  paidCourt = paid.court.id;
  freeCourt = free.court.id;
  heldCourt = held.court.id;
  const saved = await savePaymentSettings(heldVenueId, { apiKey: "api-key-1234", collectionId: "col123", xSignatureKey: "S-key", sandbox: true, enabled: true });
  if (!saved.ok) throw new Error(saved.error);
  expect(await setHoldPolicy(heldVenueId, { on: true, minutes: 10 })).toMatchObject({ ok: true, policy: { active: true } });
});

afterEach(() => vi.unstubAllGlobals());

/** A ladder of three adults at `at`; the challenger (player 3) challenges player 2, who accepts unless `accept` is false. */
async function accepted(at = venueId, over: Partial<LadderInput> & { accept?: boolean } = {}) {
  n++;
  const { accept = true, ...input } = over;
  const l = ok(await createLadder({ venueId: at, name: `Attach Ladder ${n}`, sport: "badminton", teamSize: 1, level: null, ...input }, adminId));
  const people: { user: User; id: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const user = await person();
    people.push({ user, id: ok(await join(user, l.id, { adult: true })).playerId });
  }
  const [, top, low] = people;
  const made = ok(await challenge(low.user.id, l.id, low.id, top.id, {}));
  if (accept) ok(await answer(top.user.id, made.id, { accept: true }));
  return { l, challenger: low, challenged: top, challengeId: made.id };
}

/** A booking through the ordinary booking route, signed in, with the challenge's id as the booking form sends it. */
async function bookFor(user: User | null, courtId: number, ladderChallengeId?: unknown) {
  slot++;
  const res = await book(
    new NextRequest("http://localhost/api/bookings", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": `10.61.${slot % 250}.${(slot * 7) % 250}`,
        ...(user ? { cookie: `${SESSION_COOKIE}=${(await createSession(user.id)).token}` } : {}),
      },
      body: JSON.stringify({
        courtId,
        date: addDays(todayISO(), 2 + (slot % 9)),
        hours: [8 + (Math.floor(slot / 9) % 12)],
        name: user?.name ?? "Walk In",
        phone: user?.phone ?? "0138299999",
        ...(ladderChallengeId !== undefined ? { ladderChallengeId } : {}),
      }),
    })
  );
  return { status: res.status, body: await res.json() };
}

const attached = async (challengeId: number) =>
  (await getDb().prepare("SELECT booking_id FROM ladder_challenge_bookings WHERE challenge_id = ? AND dropped_at IS NULL").all(challengeId)) as { booking_id: number }[];
const kept = async (bookingId: number) =>
  (await getDb().prepare("SELECT challenge_id, settled_at, outcome FROM ladder_booking_challenges WHERE booking_id = ?").get(bookingId)) as
    | { challenge_id: number; settled_at: string | null; outcome: string | null }
    | undefined;
const mail = async (to: string) => (await getDb().prepare("SELECT subject, body FROM messages WHERE recipient = ? ORDER BY id").all(to)) as { subject: string; body: string }[];
const count = async (sql: string) => ((await getDb().prepare(sql).get()) as { n: number }).n;
const holdsNow = async () => ({
  blocks: await count("SELECT COUNT(*)::int AS n FROM blocks"),
  ladderHolds: await count("SELECT COUNT(*)::int AS n FROM ladder_court_holds"),
});
const row = async (id: number) =>
  (await getDb().prepare("SELECT status, total_price, payment_status, hold_until FROM bookings WHERE id = ?").get(id)) as { status: string; total_price: number; payment_status: string; hold_until: string | null };

/** A fake Billplz that hands out a bill. */
function fakeGateway() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const id = `ladderbill${++n}`;
      return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
    })
  );
}
async function payOnline(code: string, phone: string) {
  fakeGateway();
  expect((await startBookingPayment({ codes: [code], phone })).ok).toBe(true);
  const bill = (await getDb().prepare("SELECT bill_id FROM online_payments ORDER BY id DESC LIMIT 1").get()) as { bill_id: string };
  return settleBill({ billId: bill.bill_id, paid: true, paidAt: null });
}

describe("Book a court carries the challenge, and the form says whom it is for", () => {
  it("adds the challenge's id to the venue page's address", () => {
    const href = challengeBookingHref("/venue/7?sport=badminton", { id: 42, agreedOn: "2026-12-03", agreedMin: 19 * 60 }, 45);
    expect(Object.fromEntries(new URL(href, "https://x.test").searchParams)).toEqual({ challenge: "42", sport: "badminton", date: "2026-12-03", court: "any", start: String(19 * 60), minutes: "45" });
    expect(challengeBookingHref("/venue/7?sport=badminton", { id: 42, agreedOn: null, agreedMin: null }, 45)).toBe("/venue/7?sport=badminton&challenge=42");
  });

  it("names the opponent as the ladder shows them, to a player in it only, on an accepted challenge at this venue", async () => {
    const { challenger, challenged, challengeId } = await accepted();
    expect(await challengeForBookingForm(challenger.user.id, challengeId, venueId)).toEqual({ id: challengeId, opponent: challenged.user.name, sport: "badminton" });
    expect(await challengeForBookingForm(challenged.user.id, challengeId, venueId)).toMatchObject({ opponent: challenger.user.name });
    expect(await challengeForBookingForm((await person()).id, challengeId, venueId)).toBeNull();
    expect(await challengeForBookingForm(challenger.user.id, challengeId, heldVenueId)).toBeNull();
    const pending = await accepted(venueId, { accept: false });
    expect(await challengeForBookingForm(pending.challenger.user.id, pending.challengeId, venueId)).toBeNull();
  });
});

describe("a booking made for a challenge is attached once it is confirmed", () => {
  it("free: confirmed at once, attached as its code would be, and nothing is held or changed", async () => {
    const { challenger, challengeId } = await accepted();
    const before = await holdsNow();
    const made = await bookFor(challenger.user, freeCourt, challengeId);
    expect(made.status).toBe(201);
    expect(made.body.ladderChallenge).toEqual({ state: "attached" });
    expect(await attached(challengeId)).toEqual([{ booking_id: made.body.booking.id }]);
    expect(await kept(made.body.booking.id)).toMatchObject({ challenge_id: challengeId, outcome: "attached" });
    expect(await row(made.body.booking.id)).toMatchObject({ status: "confirmed", total_price: 0, hold_until: null });
    expect(await holdsNow()).toEqual(before);
  });

  it("paid later at the counter: confirmed at once and attached, still unpaid at its own price", async () => {
    const { challenger, challenged, challengeId } = await accepted();
    const made = await bookFor(challenger.user, paidCourt, challengeId);
    expect(made.body.ladderChallenge).toEqual({ state: "attached" });
    expect(await row(made.body.booking.id)).toMatchObject({ status: "confirmed", total_price: 20, payment_status: "unpaid", hold_until: null });
    // The other player is told, as for a code added.
    expect((await mail(challenged.user.email)).some((m) => m.subject.includes("A court is booked for your challenge"))).toBe(true);
    // Paid at the counter afterwards: nothing more happens to the challenge.
    expect(await setPaymentStatus(made.body.booking.code, true, "cash")).toMatchObject({ ok: true });
    expect(await attached(challengeId)).toHaveLength(1);
  });

  it("held for payment: kept, not attached, until the gateway confirms it; then attached", async () => {
    const { challenger, challenged, challengeId } = await accepted(heldVenueId);
    const made = await bookFor(challenger.user, heldCourt, challengeId);
    expect(made.status).toBe(201);
    expect(made.body.holdUntil).not.toBeNull();
    expect(made.body.ladderChallenge).toEqual({ state: "pending" });
    expect(await attached(challengeId)).toEqual([]);
    // The scheduler leaves a held booking alone.
    await ladderHousekeeping();
    expect(await attached(challengeId)).toEqual([]);
    const settled = await payOnline(made.body.booking.code, challenger.user.phone);
    expect(settled?.newlyPaid.map((b) => b.id)).toEqual([made.body.booking.id]);
    expect(await attached(challengeId)).toEqual([{ booking_id: made.body.booking.id }]);
    expect(await kept(made.body.booking.id)).toMatchObject({ outcome: "attached" });
    expect(await findBooking(made.body.booking.code, challenger.user.phone)).toMatchObject({ status: "confirmed", paymentStatus: "paid", holdUntil: null });
    expect((await mail(challenged.user.email)).some((m) => m.subject.includes("A court is booked for your challenge"))).toBe(true);
  });

  it("held, then paid at the counter: the scheduler attaches it once", async () => {
    const { challenger, challengeId } = await accepted(heldVenueId);
    const made = await bookFor(challenger.user, heldCourt, challengeId);
    expect(made.body.ladderChallenge).toEqual({ state: "pending" });
    expect(await setPaymentStatus(made.body.booking.code, true, "cash")).toMatchObject({ ok: true });
    await ladderHousekeeping();
    await ladderHousekeeping();
    expect(await attached(challengeId)).toEqual([{ booking_id: made.body.booking.id }]);
  });

  it("held and let go unpaid: nothing is attached, ever", async () => {
    const { challenger, challengeId } = await accepted(heldVenueId);
    const made = await bookFor(challenger.user, heldCourt, challengeId);
    await getDb().prepare("UPDATE bookings SET hold_until = datetime('now', '-1 minutes') WHERE id = ?").run(made.body.booking.id);
    await releaseExpiredHolds();
    await ladderHousekeeping();
    expect(await attached(challengeId)).toEqual([]);
    expect(await kept(made.body.booking.id)).toMatchObject({ outcome: "cancelled" });
  });
});

describe("a junior ladder: the guardian books for the child's challenge", () => {
  it("names the other child as the public sees them, and attaches the guardian's booking", async () => {
    n++;
    const l = ok(await createLadder({ venueId, name: `Junior Attach ${n}`, sport: "badminton", teamSize: 1, level: null, audience: "juniors" }, adminId));
    const places: { mum: User; id: number }[] = [];
    for (const name of ["Aina Binti Lim", "Hana Binti Musa"]) {
      const mum = await person("Mum");
      const kid = await addManaged(mum.id, { displayName: name, relationship: "parent", authority: true }, mum.name);
      if (!kid.ok) throw new Error("kid");
      places.push({ mum, id: ok(await joinAs((await guardianEntrant(mum, kid.person.id)) as Entrant, l.id)).playerId });
    }
    const [top, low] = places;
    const made = ok(await challenge(low.mum.id, l.id, low.id, top.id, {}));
    ok(await answer(top.mum.id, made.id, { accept: true }));
    // The child's full name is never shown: the ladder's short form (lib/public-names.ts).
    expect(await challengeForBookingForm(low.mum.id, made.id, venueId)).toMatchObject({ opponent: "Aina L." });
    const booked = await bookFor(low.mum, freeCourt, made.id);
    expect(booked.body.ladderChallenge).toEqual({ state: "attached" });
    expect(await attached(made.id)).toEqual([{ booking_id: booked.body.booking.id }]);
  });
});

describe("refused at confirmation: an ordinary booking, and the player is told why", () => {
  it("somebody who is not a player in the challenge: the id is ignored", async () => {
    const { challengeId } = await accepted();
    const stranger = await person();
    const made = await bookFor(stranger, paidCourt, challengeId);
    expect(made.status).toBe(201);
    expect(made.body.ladderChallenge).toBeNull();
    expect(await kept(made.body.booking.id)).toBeUndefined();
    expect(await attached(challengeId)).toEqual([]);
    // Nor a booking made by nobody signed in.
    const guest = await bookFor(null, paidCourt, challengeId);
    expect(guest.status).toBe(201);
    expect(guest.body.ladderChallenge).toBeNull();
  });

  it("a challenge not open to a booking: refused with the code's reason, the booking stands", async () => {
    const pending = await accepted(venueId, { accept: false });
    const made = await bookFor(pending.challenger.user, paidCourt, pending.challengeId);
    expect(made.status).toBe(201);
    expect(made.body.ladderChallenge).toMatchObject({ state: "refused", code: "LD_BK_NOT_OPEN" });
    expect(await row(made.body.booking.id)).toMatchObject({ status: "confirmed" });
  });

  it("a challenge withdrawn while the booking was held: not attached once paid, and the booker is told by message", async () => {
    const { challenger, challengeId } = await accepted(heldVenueId);
    const made = await bookFor(challenger.user, heldCourt, challengeId);
    ok(await withdraw(challenger.user.id, challengeId));
    await payOnline(made.body.booking.code, challenger.user.phone);
    expect(await attached(challengeId)).toEqual([]);
    expect(await kept(made.body.booking.id)).toMatchObject({ outcome: "LD_BK_NOT_OPEN" });
    expect(await findBooking(made.body.booking.code, challenger.user.phone)).toMatchObject({ status: "confirmed", paymentStatus: "paid" });
    const told = (await mail(challenger.user.email)).filter((m) => m.subject.includes("was not added to your challenge"));
    expect(told).toHaveLength(1);
    expect(told[0].body).toContain(made.body.booking.code);
    expect(told[0].body).toContain("once the challenge is accepted");
  });

  it("a booking at another venue: refused as its code would be (LD_BK_VENUE)", async () => {
    const { challenger, challengeId } = await accepted();
    // The other venue holds for payment: paid online, then checked.
    const made = await bookFor(challenger.user, heldCourt, challengeId);
    expect(made.body.ladderChallenge).toEqual({ state: "pending" });
    await payOnline(made.body.booking.code, challenger.user.phone);
    expect(await kept(made.body.booking.id)).toMatchObject({ outcome: "LD_BK_VENUE" });
    expect(await attached(challengeId)).toEqual([]);
    expect((await mail(challenger.user.email)).some((m) => m.subject.includes("was not added to your challenge"))).toBe(true);
  });

  it("an id that is not a number is refused as a malformed request", async () => {
    const user = await person();
    expect((await bookFor(user, paidCourt, "12")).status).toBe(400);
    expect((await bookFor(user, paidCourt, -3)).status).toBe(400);
  });
});
