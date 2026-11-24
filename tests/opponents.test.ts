import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.sg";
process.env.MYSENAM_COUNTRY = "SG";

import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { editGame, NOTE_CONTACT, openGame } from "../src/lib/games";
import { setCancelPolicy } from "../src/lib/cancel-policy";
import { documentFor } from "../src/lib/documents";
import { contextOf } from "../src/lib/message-contexts";
import {
  answerRequest,
  askToPlay,
  bookerListingOf,
  findOpponents,
  forgetOpponentsOfUser,
  LISTINGS_PER_DAY,
  listForOpponent,
  mayFind,
  myRequests,
  opponentListing,
  REQUESTS_PER_DAY,
  withdrawListing,
  withdrawRequest,
} from "../src/lib/opponents";
import { savePaymentSettings, settleBill, startBookingPayment, startSplitPayment } from "../src/lib/payments";
import { blockPlayer, reportPlayer } from "../src/lib/player-safety";
import { saveProfile } from "../src/lib/player-profiles";
import { bookerSplit, splitBooking, splitByToken } from "../src/lib/splits";
import { adminCancelBooking, cancelBooking, createBooking, createCourt, createVenue, findBooking } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Finding an opposing team for a booked pitch (ADR 0091; docs/features/matchmaking.md#finding-an-opponent; lib/opponents.ts):
 * listed only on a team sport's confirmed booking still to come, by its booker, a declared adult; found only by declared
 * adults, never across a block; asked, accepted (the others told it was taken), declined and withdrawn under the booking's
 * lock; half the court made a share through the split and paid online to the venue, or free to join with no money; notes
 * without contact details; rate limits on listing and asking.
 */

let n = 0;
let venueId: number;
let futsal: number;
let badminton: number;
let cashFutsal: number;
let slot = 0;

function fakeStripe() {
  let bill = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method?: string } = {}) => {
      if (init.method === "POST") {
        const id = `cs_test_opp${++bill}_${Date.now()}`;
        return Response.json({ id, url: `https://checkout.stripe.com/c/pay/${id}` });
      }
      const id = decodeURIComponent(url.split("/").pop()!);
      return Response.json({ id, payment_status: "paid", status: "complete", payment_intent: `pi_${id}` });
    })
  );
}
const billOf = (url: string) => url.split("/").pop()!;

async function player(profile: Record<string, unknown> | null = { adult: true }, name?: string): Promise<User> {
  n++;
  const made = await registerUser({ name: name ?? `Kapten ${n} Lim`, email: `cap${n}@opp.sg`, phone: `9300${String(n).padStart(4, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (profile) {
    const saved = await saveProfile(made.user.id, profile);
    if (!saved.ok) throw new Error(saved.error);
  }
  return made.user;
}

async function booking(who: User, court = futsal, daysAhead = 3) {
  slot++;
  const b = await createBooking({
    courtId: court,
    date: addDays(todayISO(), daysAhead + Math.floor(slot / 12)),
    hours: [8 + (slot % 12)],
    name: who.name,
    phone: who.phone,
    userId: who.id,
  });
  if (!b.ok) throw new Error(b.error);
  return b.booking;
}

async function listed(booker: User, money: "half" | "free" = "free", court = futsal) {
  const b = await booking(booker, court);
  const made = await listForOpponent(booker.id, { bookingCode: b.code, teamName: "Harimau FC", level: "intermediate", note: "Friendly, bring bibs", money });
  if (!made.ok) throw new Error(made.error);
  return { b, listing: made.listing };
}

async function asked(captain: User, listingId: number, team = `Team ${captain.id}`) {
  const r = await askToPlay(captain.id, listingId, { teamName: team });
  if (!r.ok) throw new Error(r.error);
  return r.request;
}

const mails = async (u: User) =>
  (await getDb().prepare("SELECT body FROM messages WHERE recipient = ? ORDER BY id").all(u.email)) as { body: string }[];

beforeAll(async () => {
  const made = await createVenue({ name: "Arena Futsal", area: "Jurong", address: "x", phone: "61230000" });
  const plain = await createVenue({ name: "Cash Pitch", area: "Bedok", address: "x", phone: "61230001" });
  if (!made.ok || !plain.ok) throw new Error("venue");
  const pitch = await createCourt({ venueId: made.venue.id, name: "Pitch 1", sport: "futsal", offPeakRate: 80, peakRate: 80 });
  const court = await createCourt({ venueId: made.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 30, peakRate: 30 });
  const cash = await createCourt({ venueId: plain.venue.id, name: "Pitch C", sport: "futsal", offPeakRate: 60, peakRate: 60 });
  if (!pitch.ok || !court.ok || !cash.ok) throw new Error("court");
  venueId = made.venue.id;
  futsal = pitch.court.id;
  badminton = court.court.id;
  cashFutsal = cash.court.id;
  const saved = await savePaymentSettings(made.venue.id, { credentials: { secretKey: "rk_test_oppkey12345678", webhookSecret: "whsec_opp1234567890" }, sandbox: true, enabled: true });
  if (!saved.ok) throw new Error(saved.error);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
afterAll(() => {
  delete process.env.MYSENAM_COUNTRY;
});

describe("listing a booking as looking for an opponent", () => {
  it("is for the booker of a confirmed booking of a team sport still to come, a declared adult", async () => {
    const booker = await player();
    const b = await booking(booker);
    const input = { bookingCode: b.code, teamName: "Harimau FC", money: "free" };
    // Somebody else's booking, or a minor's, or an account that has not said.
    expect(await listForOpponent((await player()).id, input)).toMatchObject({ ok: false, code: "OPP_NOT_YOURS", status: 404 });
    const minor = await player({ adult: false });
    expect(await listForOpponent(minor.id, { ...input, bookingCode: (await booking(minor)).code })).toMatchObject({ ok: false, code: "OPP_ADULT", status: 403 });
    const unsaid = await player(null);
    expect(await listForOpponent(unsaid.id, { ...input, bookingCode: (await booking(unsaid)).code })).toMatchObject({ ok: false, code: "OPP_ADULT" });
    // Not a team sport.
    expect(await listForOpponent(booker.id, { ...input, bookingCode: (await booking(booker, badminton)).code })).toMatchObject({ ok: false, code: "OPP_NOT_TEAM" });
    // Cancelled.
    const gone = await booking(booker);
    expect(await cancelBooking(gone.code, gone.phone)).toMatchObject({ ok: true });
    expect(await listForOpponent(booker.id, { ...input, bookingCode: gone.code })).toMatchObject({ ok: false, code: "OPP_BOOKING" });
    // What is typed.
    expect(await listForOpponent(booker.id, { ...input, teamName: "X" })).toMatchObject({ ok: false, code: "OPP_TEAM_NAME" });
    expect(await listForOpponent(booker.id, { ...input, money: "all" })).toMatchObject({ ok: false, code: "OPP_MONEY" });
    expect(await listForOpponent(booker.id, { ...input, level: "pro" })).toMatchObject({ ok: false, code: "OPP_LEVEL" });

    const made = await listForOpponent(booker.id, { ...input, level: "advanced", note: "Five a side, friendly" });
    expect(made).toMatchObject({ ok: true, listing: { teamName: "Harimau FC", level: "advanced", money: "free", half: null, status: "open", requests: [] } });
    // One row per booking.
    expect(await listForOpponent(booker.id, input)).toMatchObject({ ok: false, code: "OPP_LISTED" });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM opponent_listings WHERE booking_id = ?").get(b.id)) as { n: number }).toEqual({ n: 1 });
  });

  it("refuses phone numbers and email addresses in the note", async () => {
    const booker = await player();
    const b = await booking(booker);
    for (const note of ["WhatsApp me 012-345 6789", "call +65 9123 4567", "email cap@example.com"])
      expect(await listForOpponent(booker.id, { bookingCode: b.code, teamName: "Harimau FC", note, money: "free" })).toMatchObject({ ok: false, code: "NOTE_CONTACT" });
    // A score or a time is not a number to call.
    expect(await listForOpponent(booker.id, { bookingCode: b.code, teamName: "Harimau FC", note: "Last time 5-3, kick off 8.30", money: "free" })).toMatchObject({ ok: true });
  });

  it("is never also an open game", async () => {
    const booker = await player();
    const { b } = await listed(booker);
    expect(await openGame(booker.id, { bookingCode: b.code, spots: 2, level: null, share: 0, autoAccept: true })).toMatchObject({ ok: false, code: "OPP_IS_LISTED" });
    const other = await booking(booker);
    const g = await openGame(booker.id, { bookingCode: other.code, spots: 2, level: null, share: 0, autoAccept: true });
    expect(g.ok).toBe(true);
    expect(await listForOpponent(booker.id, { bookingCode: other.code, teamName: "Harimau FC", money: "free" })).toMatchObject({ ok: false, code: "OPP_GAME" });
  });

  it("is limited to a few a day per account", async () => {
    const booker = await player();
    for (let i = 0; i < LISTINGS_PER_DAY; i++) await listed(booker);
    const b = await booking(booker);
    expect(await listForOpponent(booker.id, { bookingCode: b.code, teamName: "Harimau FC", money: "free" })).toMatchObject({ ok: false, code: "OPP_LIST_LIMIT", status: 429 });
  });
});

describe("finding one", () => {
  it("is for declared adults, never shows your own, and filters by activity, area and date", async () => {
    const booker = await player();
    const { b, listing } = await listed(booker);
    const viewer = await player();
    expect(await mayFind(viewer.id)).toBe(true);
    expect(await mayFind((await player({ adult: false })).id)).toBe(false);
    expect(await mayFind((await player(null)).id)).toBe(false);
    const all = await findOpponents(viewer.id);
    expect(all.find((l) => l.id === listing.id)).toMatchObject({ teamName: "Harimau FC", sport: "futsal", venueName: "Arena Futsal", myRequest: null });
    // Nothing about the booker before a match: no name, no code.
    expect(JSON.stringify(all.find((l) => l.id === listing.id))).not.toContain(booker.name.split(" ")[0]);
    expect(JSON.stringify(all.find((l) => l.id === listing.id))).not.toContain(b.code);
    expect((await findOpponents(booker.id)).some((l) => l.id === listing.id)).toBe(false);
    expect((await findOpponents(viewer.id, { sport: "futsal", area: "jurong", date: b.date })).some((l) => l.id === listing.id)).toBe(true);
    expect((await findOpponents(viewer.id, { area: "Bedok" })).some((l) => l.id === listing.id)).toBe(false);
    expect((await findOpponents(viewer.id, { sport: "football" })).some((l) => l.id === listing.id)).toBe(false);
    expect((await findOpponents(viewer.id, { date: addDays(b.date, 1) })).some((l) => l.id === listing.id)).toBe(false);
    expect(await opponentListing(viewer.id, listing.id)).toMatchObject({ id: listing.id });
    expect(await opponentListing(booker.id, listing.id)).toBeNull();
  });

  it("hides a listing once its booker says they are under 18, and once the booking has started", async () => {
    const booker = await player();
    const { b, listing } = await listed(booker);
    const viewer = await player();
    await saveProfile(booker.id, { adult: false });
    expect((await findOpponents(viewer.id)).some((l) => l.id === listing.id)).toBe(false);
    expect(await opponentListing(viewer.id, listing.id)).toBeNull();
    await saveProfile(booker.id, { adult: true });
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${addDays(b.date, 1)}T12:00:00Z`) });
    expect((await findOpponents(viewer.id)).some((l) => l.id === listing.id)).toBe(false);
    expect(await askToPlay(viewer.id, listing.id, { teamName: "Late FC" })).toMatchObject({ ok: false, code: "OPP_NOT_FOUND" });
    expect(await withdrawListing(booker.id, listing.id)).toMatchObject({ ok: false, code: "OPP_STARTED" });
  });

  it("never across a block, either way: not seen, not asked, a request waiting turned down", async () => {
    const booker = await player();
    const { listing } = await listed(booker);
    const pest = await player();
    const r = await asked(pest, listing.id);
    // Asking is coming across each other: the booker can block (and report) the captain who asked.
    expect(await reportPlayer(booker.id, { userId: pest.id, reason: "spam" })).toEqual({ ok: true });
    expect(await blockPlayer(booker.id, pest.id)).toEqual({ ok: true });
    expect((await bookerListingOf(booker.id, listing.bookingCode))!.requests.find((q) => q.id === r.id)).toMatchObject({ status: "declined" });
    expect((await findOpponents(pest.id)).some((l) => l.id === listing.id)).toBe(false);
    expect(await opponentListing(pest.id, listing.id)).toBeNull();
    // The same answer as a listing that is not there.
    expect(await askToPlay(pest.id, listing.id, { teamName: "Pest FC" })).toMatchObject({ ok: false, code: "OPP_NOT_FOUND" });
    // And the other way round: somebody who blocked the booker no longer sees their listings.
    const other = await player();
    const second = await listed(booker);
    await asked(other, second.listing.id);
    expect(await blockPlayer(other.id, booker.id)).toEqual({ ok: true });
    expect((await findOpponents(other.id)).some((l) => l.id === second.listing.id)).toBe(false);
    expect((await bookerListingOf(booker.id, second.listing.bookingCode))!.requests[0]).toMatchObject({ status: "withdrawn" });
  });
});

describe("asking, accepting, declining, withdrawing", () => {
  it("asks once with a team name; the booker accepts one and the others are told it was taken", async () => {
    const booker = await player({ adult: true }, "Aina Binti Lim");
    const { listing } = await listed(booker);
    const [a, b, c] = [await player({ adult: true }, "Ravi a/l Kumar"), await player(), await player()];
    expect(await askToPlay((await player({ adult: false })).id, listing.id, { teamName: "Junior FC" })).toMatchObject({ ok: false, code: "OPP_ADULT" });
    expect(await askToPlay(booker.id, listing.id, { teamName: "Me FC" })).toMatchObject({ ok: false, code: "OPP_OWN" });
    expect(await askToPlay(a.id, listing.id, { teamName: "" })).toMatchObject({ ok: false, code: "OPP_TEAM_NAME" });
    const ra = await asked(a, listing.id, "Singa United");
    // Asking again changes nothing: one row per captain.
    expect((await asked(a, listing.id, "Singa United")).id).toBe(ra.id);
    const rb = await asked(b, listing.id);
    const rc = await asked(c, listing.id);
    expect((await mails(booker)).some((m) => m.body.includes("Singa United"))).toBe(true);
    expect((await findOpponents(a.id)).find((l) => l.id === listing.id)!.myRequest).toEqual({ id: ra.id, status: "requested" });

    // Only the booker answers.
    expect(await answerRequest(a.id, rb.id, "accept")).toMatchObject({ ok: false, code: "OPP_NOT_FOUND" });
    expect(await answerRequest(booker.id, rc.id, "decline")).toMatchObject({ ok: true });
    expect(await askToPlay(c.id, listing.id, { teamName: "Again FC" })).toMatchObject({ ok: false, code: "OPP_DECLINED" });
    const done = await answerRequest(booker.id, ra.id, "accept");
    if (!done.ok) throw new Error(done.error);
    expect(done.listing.status).toBe("matched");
    expect(done.listing.requests.find((q) => q.id === ra.id)).toMatchObject({ status: "accepted", captain: "Ravi K." });
    expect(done.listing.requests.find((q) => q.id === rb.id)).toMatchObject({ status: "taken", captain: null });
    // One match per booking.
    expect(await answerRequest(booker.id, rb.id, "accept")).toMatchObject({ ok: false, code: "OPP_REQUEST_GONE" });
    expect((await mails(b)).some((m) => m.body.includes("has chosen another team"))).toBe(true);
    expect((await mails(c)).some((m) => m.body.includes("has said no"))).toBe(true);
    expect((await mails(a)).some((m) => m.body.includes("captain Aina L."))).toBe(true);
    // The matched captain sees the booker's team and first name and initial; the listing is no longer listed.
    const mine = await myRequests(a.id);
    expect(mine.find((r) => r.id === ra.id)).toMatchObject({ status: "accepted", opponent: { teamName: "Harimau FC", captain: "Aina L.", userId: booker.id }, share: null });
    expect((await findOpponents(b.id)).some((l) => l.id === listing.id)).toBe(false);

    // Their conversation: the two captains, by their teams' names; a request never accepted is no conversation.
    const ctx = await contextOf("opponent_match", ra.id);
    expect(ctx?.seats).toEqual([
      { userId: booker.id, from: { c: "Harimau FC" } },
      { userId: a.id, from: { c: "Singa United" } },
    ]);
    expect(ctx?.info.ended).toBe(false);
    expect(await contextOf("opponent_match", rb.id)).toBeNull();
  });

  it("the opposing captain withdraws a match before the start: the booker is told and the booking is listed again", async () => {
    const booker = await player();
    const { listing } = await listed(booker);
    const a = await player();
    const ra = await asked(a, listing.id, "Singa United");
    await answerRequest(booker.id, ra.id, "accept");
    expect(await withdrawRequest(booker.id, ra.id)).toMatchObject({ ok: false, code: "OPP_NOT_FOUND" });
    expect(await withdrawRequest(a.id, ra.id)).toEqual({ ok: true });
    expect(await withdrawRequest(a.id, ra.id)).toMatchObject({ ok: false, code: "OPP_REQUEST_GONE" });
    const after = (await bookerListingOf(booker.id, listing.bookingCode))!;
    expect(after.status).toBe("open");
    expect(after.requests[0]).toMatchObject({ status: "withdrawn", captain: null });
    expect((await mails(booker)).some((m) => m.body.includes("Singa United has withdrawn"))).toBe(true);
    // The conversation stays to read, ended.
    expect((await contextOf("opponent_match", ra.id))?.info.ended).toBe(true);
    // Asking again after withdrawing is allowed.
    expect(await askToPlay(a.id, listing.id, { teamName: "Singa United" })).toMatchObject({ ok: true, request: { status: "requested" } });
  });

  it("the booker stops looking: everybody waiting or matched is told; the booking stays theirs", async () => {
    const booker = await player();
    const { b, listing } = await listed(booker);
    const [a, w] = [await player(), await player()];
    const ra = await asked(a, listing.id);
    await answerRequest(booker.id, ra.id, "accept");
    const other = await listed(booker);
    const rw = await asked(w, other.listing.id);
    expect(await withdrawListing(a.id, listing.id)).toMatchObject({ ok: false, code: "OPP_NOT_FOUND" });
    expect(await withdrawListing(booker.id, listing.id)).toEqual({ ok: true });
    expect(await withdrawListing(booker.id, other.listing.id)).toEqual({ ok: true });
    expect((await myRequests(a.id)).find((r) => r.id === ra.id)).toMatchObject({ status: "withdrawn" });
    expect((await myRequests(w.id)).find((r) => r.id === rw.id)).toMatchObject({ status: "closed" });
    expect((await mails(a)).some((m) => m.body.includes("has withdrawn from your match"))).toBe(true);
    expect((await mails(w)).some((m) => m.body.includes("no longer looking"))).toBe(true);
    expect((await findBooking(b.code, b.phone))!.status).toBe("confirmed");
    // Listing it again opens the same row afresh.
    const again = await listForOpponent(booker.id, { bookingCode: b.code, teamName: "Harimau B", money: "free" });
    expect(again).toMatchObject({ ok: true, listing: { id: listing.id, teamName: "Harimau B", status: "open" } });
  });

  it("the booking cancelled ends the listing, and those asking or matched are told", async () => {
    const booker = await player();
    const { b, listing } = await listed(booker);
    const [a, w] = [await player(), await player()];
    const ra = await asked(a, listing.id);
    const rw = await asked(w, listing.id);
    await answerRequest(booker.id, ra.id, "accept");
    // w was told it was taken; ask a second listing to see a waiting request closed.
    expect(await cancelBooking(b.code, b.phone)).toMatchObject({ ok: true });
    expect((await getDb().prepare("SELECT status FROM opponent_listings WHERE id = ?").get(listing.id)) as { status: string }).toEqual({ status: "cancelled" });
    expect((await myRequests(a.id)).find((r) => r.id === ra.id)).toMatchObject({ status: "withdrawn" });
    expect((await mails(a)).some((m) => m.body.includes("was cancelled"))).toBe(true);
    expect((await getDb().prepare("SELECT status FROM opponent_requests WHERE id = ?").get(rw.id)) as { status: string }).toEqual({ status: "taken" });
  });

  it("limits how many teams one captain asks in a day", async () => {
    const captain = await player();
    for (let i = 0; i < REQUESTS_PER_DAY; i++) await asked(captain, (await listed(await player())).listing.id);
    const last = await listed(await player());
    expect(await askToPlay(captain.id, last.listing.id, { teamName: "Busy FC" })).toMatchObject({ ok: false, code: "OPP_ASK_LIMIT", status: 429 });
  });

  it("an account closing withdraws its match, and the booker's listing is open again", async () => {
    const booker = await player();
    const { listing } = await listed(booker);
    const a = await player();
    const ra = await asked(a, listing.id);
    await answerRequest(booker.id, ra.id, "accept");
    await forgetOpponentsOfUser(a.id);
    expect((await bookerListingOf(booker.id, listing.bookingCode))!.status).toBe("open");
  });
});

describe("money", () => {
  it("free to join moves no money: no share, no split, no payment", async () => {
    const booker = await player();
    const { b, listing } = await listed(booker, "free");
    const a = await player();
    const ra = await asked(a, listing.id);
    const done = await answerRequest(booker.id, ra.id, "accept");
    expect(done).toMatchObject({ ok: true, listing: { share: null } });
    expect(await getDb().prepare("SELECT 1 FROM booking_splits WHERE booking_id = ?").get(b.id)).toBeUndefined();
    expect((await myRequests(a.id)).find((r) => r.id === ra.id)!.share).toBeNull();
    expect((await findBooking(b.code, b.phone))!).toMatchObject({ sharesPaid: 0, paymentStatus: "unpaid" });
  });

  it("they pay half: on acceptance a share for half the price, paid online to the venue towards the booking", async () => {
    fakeStripe();
    const booker = await player();
    const { b, listing } = await listed(booker, "half");
    expect(listing).toMatchObject({ money: "half", half: 40 });
    // The booker's own split waits: the half is the opposing team's, and none is shown to the booker as a link for friends (B87).
    expect(await splitBooking(b.code, b.phone, 3)).toMatchObject({ ok: false, status: 409 });
    expect(await bookerSplit(b.code, b.phone)).toEqual({ waits: "opponent" });
    const a = await player();
    expect((await findOpponents(a.id)).find((l) => l.id === listing.id)).toMatchObject({ money: "half", half: 40 });
    const ra = await asked(a, listing.id);
    const done = await answerRequest(booker.id, ra.id, "accept");
    if (!done.ok) throw new Error(done.error);
    expect(done.listing.share).toMatchObject({ amount: 40, paid: false });
    const mine = (await myRequests(a.id)).find((r) => r.id === ra.id)!;
    expect(mine.share).toMatchObject({ amount: 40, paid: false });
    expect(mine.share!.path).toMatch(/^\/split\/[\w-]+$/);
    expect((await mails(a)).some((m) => m.body.includes("Pay your half"))).toBe(true);

    const token = mine.share!.path.split("/").pop()!;
    expect(await splitByToken(token)).toMatchObject({ parts: 2, share: 40, paid: 0, closed: null });
    const started = await startSplitPayment(token, { name: "Ravi", phone: "93001234", email: "ravi@example.sg" });
    if (!started.ok) throw new Error(started.error);
    expect(started.amount).toBe(40);
    await settleBill({ billId: billOf(started.url), paid: true, paidAt: null });
    // Paid to the venue, towards the booker's booking, which stays the booker's.
    expect((await findBooking(b.code, b.phone))!).toMatchObject({ sharesPaid: 40, paymentStatus: "unpaid", status: "confirmed" });
    expect((await myRequests(a.id)).find((r) => r.id === ra.id)!.share).toMatchObject({ paid: true });
    expect((await bookerListingOf(booker.id, b.code))!.share).toMatchObject({ amount: 40, paid: true });
    // The half stays the share fixed on acceptance once paid, never half of what is left (B87: it read RM20); the
    // booker's split panel still has nothing of the opposing team's share to offer friends.
    expect((await bookerListingOf(booker.id, b.code))!.half).toBe(40);
    expect((await myRequests(a.id)).find((r) => r.id === ra.id)!.listing.half).toBe(40);
    expect(await bookerSplit(b.code, b.phone)).toEqual({ waits: "opponent" });

    // Withdrawing: the half is owed back by the venue, the booking owes it again, the link takes no more.
    expect(await withdrawRequest(a.id, ra.id)).toEqual({ ok: true });
    const paid = (await getDb().prepare("SELECT refund_due FROM online_payments WHERE payer_name = 'Ravi'").get()) as { refund_due: string };
    expect(Number(paid.refund_due)).toBe(40);
    expect((await findBooking(b.code, b.phone))!.sharesPaid).toBe(0);
    expect(await splitByToken(token)).toMatchObject({ closed: "withdrawn" });
    expect(await startSplitPayment(token, { name: "Ravi", phone: "93001234" })).toMatchObject({ ok: false, status: 409 });
    expect((await mails(a)).some((m) => m.body.includes("refunded by the venue"))).toBe(true);

    // Another team accepted later gets a share of its own, with its own link; the old one stays closed.
    const c = await player();
    const rc = await asked(c, listing.id);
    const again = await answerRequest(booker.id, rc.id, "accept");
    expect(again).toMatchObject({ ok: true, listing: { share: { amount: 40, paid: false } } });
    const cToken = (await myRequests(c.id)).find((r) => r.id === rc.id)!.share!.path.split("/").pop()!;
    expect(cToken).not.toBe(token);
    expect(await splitByToken(token)).toMatchObject({ closed: "withdrawn" });
    expect(await splitByToken(cToken)).toMatchObject({ closed: null, paid: 0, share: 40 });
  });

  it("a payment page left open by a team that withdrew never counts towards the next team's half: it is owed back to its payer", async () => {
    fakeStripe();
    const booker = await player();
    const { b, listing } = await listed(booker, "half");
    const [first, second] = [await player(), await player()];
    const r1 = await asked(first, listing.id);
    await answerRequest(booker.id, r1.id, "accept");
    const oldToken = (await myRequests(first.id)).find((r) => r.id === r1.id)!.share!.path.split("/").pop()!;
    // The first captain opens the payment page, then withdraws before paying.
    const stale = await startSplitPayment(oldToken, { name: "Stale Payer", phone: "93005555" });
    if (!stale.ok) throw new Error(stale.error);
    expect(await withdrawRequest(first.id, r1.id)).toEqual({ ok: true });
    // The next team is accepted at once, the old page still open: a split of its own, not held up by the old page.
    const r2 = await asked(second, listing.id);
    expect(await answerRequest(booker.id, r2.id, "accept")).toMatchObject({ ok: true, listing: { share: { amount: 40, paid: false } } });
    const newToken = (await myRequests(second.id)).find((r) => r.id === r2.id)!.share!.path.split("/").pop()!;
    expect(newToken).not.toBe(oldToken);
    // The old page is paid after all: owed back to its payer at once, counting towards nothing.
    await settleBill({ billId: billOf(stale.url), paid: true, paidAt: null });
    const late = (await getDb().prepare("SELECT status, amount, refund_due FROM online_payments WHERE payer_name = 'Stale Payer'").get()) as {
      status: string;
      amount: string;
      refund_due: string;
    };
    expect(late.status).toBe("paid");
    expect(Number(late.refund_due)).toBe(Number(late.amount));
    expect((await findBooking(b.code, b.phone))!).toMatchObject({ sharesPaid: 0, paymentStatus: "unpaid" });
    expect(await splitByToken(newToken)).toMatchObject({ paid: 0, closed: null });
    expect((await bookerListingOf(booker.id, b.code))!.share).toMatchObject({ amount: 40, paid: false });
    // The new team's own payment counts.
    const theirs = await startSplitPayment(newToken, { name: "Second Captain", phone: "93006666" });
    if (!theirs.ok) throw new Error(theirs.error);
    await settleBill({ billId: billOf(theirs.url), paid: true, paidAt: null });
    expect((await findBooking(b.code, b.phone))!.sharesPaid).toBe(40);
  });

  it("they pay half is refused, saying why, where the splits' own rules do not allow it", async () => {
    const booker = await player();
    // The venue does not take payment online.
    const cash = await booking(booker, cashFutsal);
    expect(await listForOpponent(booker.id, { bookingCode: cash.code, teamName: "Harimau FC", money: "half" })).toMatchObject({ ok: false, code: "OPP_HALF_OFFLINE" });
    expect(await listForOpponent(booker.id, { bookingCode: cash.code, teamName: "Harimau FC", money: "free" })).toMatchObject({ ok: true });
    // Paid already.
    const paid = await booking(booker);
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(paid.id);
    expect(await listForOpponent(booker.id, { bookingCode: paid.code, teamName: "Harimau FC", money: "half" })).toMatchObject({ ok: false, code: "OPP_HALF_PAID" });
    // Split with friends already.
    const split = await booking(booker);
    expect(await splitBooking(split.code, split.phone, 3)).toMatchObject({ ok: true });
    expect(await listForOpponent(booker.id, { bookingCode: split.code, teamName: "Harimau FC", money: "half" })).toMatchObject({ ok: false, code: "OPP_HALF_SPLIT" });
    // Paid between listing and accepting: the acceptance is refused and nothing changes.
    const later = await listed(booker, "half");
    const a = await player();
    const ra = await asked(a, later.listing.id);
    await getDb().prepare("UPDATE bookings SET payment_status = 'paid' WHERE id = ?").run(later.b.id);
    expect(await answerRequest(booker.id, ra.id, "accept")).toMatchObject({ ok: false, code: "OPP_HALF_PAID" });
    expect((await bookerListingOf(booker.id, later.b.code))!).toMatchObject({ status: "open", requests: [{ status: "requested" }] });
  });
});

describe("the booker cancelling late, with an opposing team paying half", () => {
  let cutoff: number;
  /** Late from now on: the venue's cutoff thirty days ahead, and the share of what was paid it keeps past it. */
  async function lateTerms(keep: number) {
    cutoff = ((await getDb().prepare("SELECT cancel_cutoff_hours FROM venues WHERE id = ?").get(venueId)) as { cancel_cutoff_hours: number }).cancel_cutoff_hours;
    await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = 720 WHERE id = ?").run(venueId);
    await setCancelPolicy(venueId, { lateKeep: keep });
  }
  afterEach(async () => {
    await setCancelPolicy(venueId, {});
    if (cutoff !== undefined) await getDb().prepare("UPDATE venues SET cancel_cutoff_hours = ? WHERE id = ?").run(cutoff, venueId);
  });

  /** A booking of 80 matched with a team who paid their half of 40 online; the booker pays the rest online if asked. */
  async function matchedAndPaid(keep: number, bookerPays: boolean) {
    fakeStripe();
    await lateTerms(keep);
    const booker = await player();
    const { b, listing } = await listed(booker, "half");
    const a = await player();
    const r = await asked(a, listing.id);
    await answerRequest(booker.id, r.id, "accept");
    const token = (await myRequests(a.id)).find((x) => x.id === r.id)!.share!.path.split("/").pop()!;
    const payer = `Half ${n}`;
    const half = await startSplitPayment(token, { name: payer, phone: "93007777" });
    if (!half.ok) throw new Error(half.error);
    await settleBill({ billId: billOf(half.url), paid: true, paidAt: null });
    if (bookerPays) {
      const rest = await startBookingPayment({ codes: [b.code], phone: b.phone });
      if (!rest.ok) throw new Error(rest.error);
      expect(rest.amount).toBe(40);
      await settleBill({ billId: billOf(rest.url), paid: true, paidAt: null });
      expect((await findBooking(b.code, b.phone))!.paymentStatus).toBe("paid");
    }
    return { b, payer };
  }
  const half = async (payer: string) =>
    (await getDb().prepare("SELECT id, refund_due::float AS due FROM online_payments WHERE payer_name = ?").get(payer)) as { id: number; due: number };
  const bookersOwn = async (bookingId: number) =>
    (await getDb()
      .prepare(
        `SELECT COALESCE(SUM(p.refund_due), 0)::float AS due FROM online_payments p JOIN online_payment_bookings pb ON pb.payment_id = p.id
          WHERE pb.booking_id = ? AND p.purpose = 'booking' AND p.status = 'paid'`
      )
      .get(bookingId)) as { due: number };

  it("gives the opposing team all of its half back; the booker who paid nothing loses nothing, and the venue keeps nothing", async () => {
    const { b, payer } = await matchedAndPaid(50, false);
    const cancelled = await cancelBooking(b.code, b.phone);
    expect(cancelled).toMatchObject({ ok: true, kept: 0 });
    const theirs = await half(payer);
    expect(theirs.due).toBe(40);
    // Its receipt credited in full, through the split's own path.
    const receipt = (await documentFor(`payment:${theirs.id}`))!;
    expect(await documentFor(`credit:${receipt.id}`)).toMatchObject({ kind: "credit_note", total: 40 });
  });

  it("takes what the venue keeps of everything paid out of the booker's own refund, up to what the booker paid", async () => {
    // Half kept of the 80 paid is 40: all of the booker's 40, none of the opposing team's.
    const all = await matchedAndPaid(50, true);
    expect(await cancelBooking(all.b.code, all.b.phone)).toMatchObject({ ok: true, kept: 40 });
    expect((await half(all.payer)).due).toBe(40);
    expect((await bookersOwn(all.b.id)).due).toBe(0);
  });

  it("a quarter kept of 80 is 20, from the booker's 40; the opposing team still gets all 40 back", async () => {
    const some = await matchedAndPaid(25, true);
    expect(await cancelBooking(some.b.code, some.b.phone)).toMatchObject({ ok: true, kept: 20 });
    expect((await half(some.payer)).due).toBe(40);
    expect((await bookersOwn(some.b.id)).due).toBe(20);
  });

  it("the venue cancelling gives both back what its own rules give, as before", async () => {
    const venue = await matchedAndPaid(50, true);
    expect(await adminCancelBooking(venue.b.code)).toMatchObject({ ok: true });
    expect((await half(venue.payer)).due).toBe(40);
    expect((await bookersOwn(venue.b.id)).due).toBe(40);
  });
});

describe("an open game's note", () => {
  it("refuses a phone number or an email when a game is opened or its note changed, in the listing's words; an older note stands", async () => {
    const host = await player();
    const b = await booking(host);
    const opened = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 0, autoAccept: true, note: "WhatsApp 012-345 6789" });
    expect(opened).toMatchObject({ ok: false, code: "NOTE_CONTACT", status: 400, error: NOTE_CONTACT });
    const fine = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 0, autoAccept: true, note: "Kick off 8.30, score 5-3 last week" });
    if (!fine.ok) throw new Error(fine.error);
    expect(await editGame(host.id, fine.game.id, { note: "mail me: host@example.com" })).toMatchObject({ ok: false, code: "NOTE_CONTACT" });
    expect(await editGame(host.id, fine.game.id, { note: "Bring a dark shirt" })).toMatchObject({ ok: true, game: { note: "Bring a dark shirt" } });
    // A note written before the rule is left alone: other changes still go through, and it stays as it was.
    await getDb().prepare("UPDATE open_games SET note = ? WHERE id = ?").run("old: 012-345 6789", fine.game.id);
    expect(await editGame(host.id, fine.game.id, { spots: 3 })).toMatchObject({ ok: true, game: { spots: 3, note: "old: 012-345 6789" } });
    expect(await editGame(host.id, fine.game.id, { spots: 4, note: "old: 012-345 6789" })).toMatchObject({ ok: true });
    // The listing's note is refused in the same words.
    const listedNote = await listForOpponent(host.id, { bookingCode: (await booking(host)).code, teamName: "Harimau FC", note: "012-345 6789", money: "free" });
    expect(listedNote).toMatchObject({ ok: false, code: "NOTE_CONTACT", error: NOTE_CONTACT });
  });
});
