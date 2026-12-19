import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { payShareReviewed, joinReviewed, leaveReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

const sent: { to: string; subject: string; text: string }[] = [];
// Programme emails are queued (lib/outbox.ts, emailPlayer); each one queued is also noted here, as sent.
vi.mock("../src/lib/outbox", async (original) => {
  const real = await original<typeof import("../src/lib/outbox")>();
  return {
    ...real,
    emailPlayer: async (input: Parameters<typeof real.emailPlayer>[0]) => {
      await real.emailPlayer(input);
      const { getDb } = await import("../src/lib/db");
      const queued = (await getDb()
        .prepare("SELECT recipient, subject, body FROM messages WHERE kind = 'programme' ORDER BY id DESC LIMIT 1")
        .get()) as { recipient: string; subject: string; body: string } | undefined;
      if (queued) sent.push({ to: queued.recipient, subject: queued.subject, text: queued.body });
    },
  };
});

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { closeIfReady } from "../src/lib/game-recruitment";
import { setRecruitmentTargets } from "../src/lib/game-recruitment-targets";
import { getDb } from "../src/lib/db";
import {
  askToJoin,
  closeGame,
  decide,
  editGame,
  expireSharePaymentHolds,
  remindSharePaymentHolds,
  findGames,
  gameById,
  joinWithFriend,
  previewGameLeave,
  gameForViewer,
  remindPlayers,
  leaveGame,
  MAX_NO_SHOWS,
  myGames,
  openGame,
  setPlayerLevel,
  suggestedShare,
  unpayShare,
} from "../src/lib/games";
import { parseGamePaymentPolicy, setVenueGamePaymentPolicy, venueGamePaymentPolicy } from "../src/lib/game-payment-policy";
import { chooseGamePaymentWindow, GAME_SHARE_DEADLINES_READY, parseGamePaymentWindow, setVenueGamePaymentWindow, venueGamePaymentWindow } from "../src/lib/game-payment-window";
import { recordDispute, savePaymentSettings, settleBill, startBookingPayment, startSharePayment } from "../src/lib/payments";
import { applyReplacementAllocation, reviewReplacementAllocation, REPLACEMENT_REFUND_READY } from "../src/lib/game-replacement-refund-transaction";
import { reviewReplacementReversal } from "../src/lib/game-replacement-refund-reversals";
import { region, shortDate } from "../src/lib/region";
import { classifyProposedWithdrawal, parseGameWithdrawalPreference, setVenueGameWithdrawalPreference, venueGameWithdrawalPreference } from "../src/lib/game-withdrawal-cutoff";
import { recordGameShareConsent, reviewGameShareTerms } from "../src/lib/game-share-cancellation-consent";
import { calculateHostFinancialExposure, hostFinancialExposureOf } from "../src/lib/game-financial-exposure";
import { eraseCustomer } from "../src/lib/privacy";
import { adminCancelBooking, cancelBooking, createBooking, listVenues } from "../src/lib/store";
import { addDays, slotStartsAt, todayISO } from "../src/lib/time";

/** Player matching: open a booking to others, who ask to join and pay their share to the venue. */

let n = 0;
let courtId: number;
let venueId: number;
let slot = 0;

async function player(name = "Player"): Promise<User> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `p${n}@game.my`, phone: `01230${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

/** A booking of the host's own, a few days out, at an hour nobody else has. */
async function booking(host: User) {
  slot++;
  const made = await createBooking({
    courtId,
    date: addDays(todayISO(), 2 + (slot % 10)),
    hours: [8 + Math.floor(slot / 10)],
    name: host.name,
    phone: host.phone,
    userId: host.id,
  });
  if (!made.ok) throw new Error("booking");
  return made.booking;
}

async function hostGame(over: Partial<Parameters<typeof openGame>[1]> = {}) {
  const host = await player("Host");
  const b = await booking(host);
  const made = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 10, autoAccept: false, ...over });
  if (!made.ok) throw new Error(made.error);
  return { host, booking: b, game: made.game };
}

/** A Billplz that hands out bills. */
let billNumber = 0;
function fakeBillplz() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const id = `share${++billNumber}`;
      return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
    })
  );
}
const lastBill = () => `share${billNumber}`;

beforeAll(async () => {
  const venue = (await listVenues())[0];
  venueId = venue.id;
  courtId = venue.courts[0].id;
});

afterEach(() => vi.unstubAllGlobals());

describe("opening a game", () => {
  it("is for your own upcoming booking, once", async () => {
    const host = await player();
    const other = await player();
    const b = await booking(host);
    const input = { bookingCode: b.code, spots: 3, level: "intermediate" as const, share: 6, autoAccept: false };
    expect(await openGame(other.id, input)).toMatchObject({ ok: false, status: 404 });
    expect(await openGame(host.id, { ...input, spots: 0 })).toMatchObject({ ok: false });
    expect(await openGame(host.id, { ...input, share: 9999 })).toMatchObject({ ok: false });
    const made = await openGame(host.id, input);
    expect(made).toMatchObject({ ok: true, game: { spots: 3, level: "intermediate", share: 6, joined: 0, status: "open" } });
    expect(await openGame(host.id, input)).toMatchObject({ ok: false, error: "That booking is already open to other players." });
  });

  it("suggests a share that splits the court evenly", () => {
    expect(suggestedShare(30, 3)).toBe(7.5);
    expect(suggestedShare(25, 2)).toBe(8.5);
  });
});

describe("venue paid-game admission rules", () => {
  it("validates the settings, with no restrictions by default", async () => {
    expect(await venueGamePaymentPolicy(venueId)).toEqual({ allowPaidGames: true, requireOnlinePayments: false, minHostDepositPercent: 0 });
    expect(parseGamePaymentPolicy({ allowPaidGames: true, requireOnlinePayments: false, minHostDepositPercent: 99 })).not.toBeNull();
    for (const value of [-1, 100, 0.5, "25", null]) {
      expect(parseGamePaymentPolicy({ allowPaidGames: true, requireOnlinePayments: false, minHostDepositPercent: value })).toBeNull();
    }
  });

  it("blocks new paid games and conversion from free to paid, without rewriting existing paid games", async () => {
    const previous = (await venueGamePaymentPolicy(venueId))!;
    const existing = await hostGame({ share: 3 });
    try {
      await setVenueGamePaymentPolicy(venueId, { ...previous, allowPaidGames: false });
      const host = await player("Host");
      const b = await booking(host);
      const input = { bookingCode: b.code, spots: 1, level: null, share: 3, autoAccept: true };
      expect(await openGame(host.id, input)).toMatchObject({ ok: false, code: "GAME_VENUE_PAID_DISABLED" });
      const made = await openGame(host.id, { ...input, share: 0 });
      expect(made.ok).toBe(true);
      if (!made.ok) throw new Error(made.error);
      expect(await editGame(host.id, made.game.id, { share: 3 })).toMatchObject({ ok: false, code: "GAME_VENUE_PAID_DISABLED" });
      expect(await editGame(existing.host.id, existing.game.id, { note: "Still going ahead" })).toMatchObject({ ok: true, game: { share: 3 } });
    } finally {
      await setVenueGamePaymentPolicy(venueId, previous);
    }
  });

  it("requires recorded host money, not promised player shares, for a minimum deposit", async () => {
    const previous = (await venueGamePaymentPolicy(venueId))!;
    try {
      await setVenueGamePaymentPolicy(venueId, { ...previous, minHostDepositPercent: 25 });
      const host = await player("Host");
      const b = await booking(host);
      const input = { bookingCode: b.code, spots: 1, level: null, share: 3, autoAccept: true };
      expect(await openGame(host.id, input)).toMatchObject({ ok: false, code: "GAME_VENUE_DEPOSIT_REQUIRED", vars: { percent: 25 } });
      // Synthetic recorded deposit: the actual payment provider flow is covered separately.
      const deposit = Math.ceil(Math.round(b.totalPrice * 100) * 0.25) / 100;
      await getDb().prepare("UPDATE bookings SET deposit_paid = ?, shares_paid = ? WHERE id = ?").run(deposit, deposit, b.id);
      expect(await openGame(host.id, input)).toMatchObject({ ok: true });
    } finally {
      await setVenueGamePaymentPolicy(venueId, previous);
    }
  });
});

describe("venue player payment window preference", () => {
  it("validates window boundaries and keeps ineligible games exempt", () => {
    expect(parseGamePaymentWindow({ minutes: null })).toEqual({ minutes: null });
    expect(parseGamePaymentWindow({ minutes: 5 })).toEqual({ minutes: 5 });
    expect(parseGamePaymentWindow({ minutes: 1440 })).toEqual({ minutes: 1440 });
    for (const minutes of [undefined, 0, 4, 1441, 5.5, "30"]) expect(parseGamePaymentWindow({ minutes })).toBeNull();
    const eligible = { ready: true, minutes: 30, share: 5, courtPaid: false, online: true, demo: false, rollCall: false };
    expect(chooseGamePaymentWindow(eligible)).toBe(30);
    for (const exemption of [{ ready: false }, { minutes: null }, { share: 0 }, { courtPaid: true }, { online: false }, { demo: true }, { rollCall: true }]) {
      expect(chooseGamePaymentWindow({ ...eligible, ...exemption })).toBeNull();
    }
  });

  it("saves an opt-in preference without activating any existing or new game while rollout is blocked", async () => {
    expect(GAME_SHARE_DEADLINES_READY).toBe(false);
    const previous = (await venueGamePaymentWindow(venueId))!;
    const original = await hostGame({ share: 5 });
    try {
      expect(await setVenueGamePaymentWindow(venueId, { minutes: 30 })).toBe(true);
      expect(await venueGamePaymentWindow(venueId)).toEqual({ minutes: 30 });
      const created = await hostGame({ share: 5 });
      const free = await hostGame({ share: 0 });
      for (const game of [original.game, created.game, free.game]) {
        expect(await getDb().prepare("SELECT share_payment_minutes FROM open_games WHERE id = ?").get(game.id)).toEqual({ share_payment_minutes: null });
      }
    } finally {
      await setVenueGamePaymentWindow(venueId, previous);
    }
  });
});

describe("joining", () => {
  it("tells the host who asked, with the level they gave, and writes the game's date in words (B299)", async () => {
    const { host, game } = await hostGame({ spots: 2 });
    const a = await player("Siti Aminah");
    await setPlayerLevel(a.id, game.sport, "intermediate");
    const b = await player("Bala");
    sent.length = 0;
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
    const told = sent.at(-1)!;
    expect(told.to).toBe(host.email);
    expect(told.subject).toMatch(/^Siti wants to join your game, /);
    expect(told.text).toContain("Siti has asked to join your game");
    expect(told.text).toContain("The level they gave for this sport: Intermediate.");
    // The date in words, as a booking's email writes it, never the stored ISO date.
    expect(told.subject).not.toContain(game.date);
    expect(told.subject).toContain(shortDate(game.date, "en", true));
    expect(told.text).not.toContain(a.phone);
    expect(told.text).not.toContain("Aminah");
    // No level given: none said.
    expect((await joinReviewed(b, game.id)).ok).toBe(true);
    expect(sent.at(-1)!.subject).toMatch(/^Bala wants to join your game, /);
    expect(sent.at(-1)!.text).not.toContain("The level they gave");
  });

  it("gives the player let in the game's calendar entry and the way there in the You're in email (B300)", async () => {
    const { host, game } = await hostGame({ spots: 2 });
    const a = await player();
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
    const row = (await myGames(host.id)).hosting.find((g) => g.id === game.id)!.players!.find((p) => p.userId === a.id)!;
    sent.length = 0;
    expect((await decide(host.id, row.id, "accept")).ok).toBe(true);
    const told = sent.at(-1)!;
    expect(told.to).toBe(a.email);
    expect(told.subject).toMatch(/^You're in: /);
    expect(told.text).toMatch(new RegExp(`Add it to your calendar: \\S+/api/games/${game.id}/calendar\\?format=ics`));
    expect(told.text).toMatch(new RegExp(`Getting there: \\S+/venue/${game.venueId}#getting-here`));
  });

  it("is asking; the host says yes or no; full is full", async () => {
    const { host, game } = await hostGame({ spots: 1 });
    const a = await player();
    const b = await player();
    sent.length = 0;
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
    expect(sent.at(-1)?.to).toBe(host.email);
    expect(await joinReviewed(a, game.id)).toMatchObject({ ok: false, error: "You have asked already." });
    expect((await joinReviewed(b, game.id)).ok).toBe(true);

    const { hosting } = await myGames(host.id);
    const asked = hosting.find((g) => g.id === game.id)!.players!;
    expect(asked.map((p) => p.status)).toEqual(["requested", "requested"]);
    // Only first names, never a phone number.
    expect(JSON.stringify(asked)).not.toContain(a.phone);
    expect(asked[0].name).toBe("Player");

    expect((await decide(host.id, asked[0].id, "accept")).ok).toBe(true);
    expect(sent.at(-1)?.to).toBe(a.email);
    expect(await decide(host.id, asked[1].id, "accept")).toMatchObject({ ok: false, error: "The game is full." });
    expect((await decide(host.id, asked[1].id, "decline")).ok).toBe(true);
    // Somebody else's game is not theirs to decide.
    expect(await decide(a.id, asked[1].id, "accept")).toMatchObject({ ok: false, status: 404 });

    // Full games are not listed.
    expect((await findGames({})).some((g) => g.id === game.id)).toBe(false);
  });

  it("is straight in where the host lets everybody in, and out again by leaving", async () => {
    const { game } = await hostGame({ autoAccept: true });
    const a = await player();
    expect((await joinReviewed(a, game.id)).ok && (await myGames(a.id)).playing[0].mine?.status).toBe("accepted");
    expect((await leaveReviewed(a.id, game.id)).ok).toBe(true);
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
  });

  it("is not for the host, nor once the host has closed it", async () => {
    const { host, game } = await hostGame();
    expect(await joinReviewed(host, game.id)).toMatchObject({ ok: false, error: "It is your own game." });
    expect((await closeGame(host.id, game.id)).ok).toBe(true);
    expect(await joinReviewed(await player(), game.id)).toMatchObject({ ok: false });
  });

  it(`stops after ${MAX_NO_SHOWS} no-shows`, async () => {
    const flake = await player("Flake");
    for (let i = 0; i < MAX_NO_SHOWS; i++) {
      const { host, game, booking: b } = await hostGame({ autoAccept: true });
      expect((await joinReviewed(flake, game.id)).ok).toBe(true);
      // The game has been and gone.
      await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(addDays(todayISO(), -1), b.id);
      const me = (await myGames(host.id)).hosting.find((g) => g.id === game.id)!.players![0];
      // A mark needs a reason since ADR 0072 (this call used to need none).
      expect((await decide(host.id, me.id, "no_show", { reason: "Did not turn up" })).ok).toBe(true);
    }
    const { game } = await hostGame();
    expect(await joinReviewed(flake, game.id)).toMatchObject({ ok: false, error: expect.stringContaining("missed") });
  });
});

describe("finding games", () => {
  it("by sport, level and distance, saying which are yours", async () => {
    const { host, game } = await hostGame({ level: "advanced" });
    const listed = await findGames({ forUser: host.id });
    expect(listed.find((g) => g.id === game.id)?.yours).toBe(true);
    expect((await findGames({ level: "beginner" })).some((g) => g.id === game.id)).toBe(false);
    expect((await findGames({ level: "advanced" })).some((g) => g.id === game.id)).toBe(true);
    await setPlayerLevel(host.id, (await findGames({})).find((g) => g.id === game.id)!.sport, "advanced");
    expect((await findGames({})).find((g) => g.id === game.id)?.hostLevel).toBe("advanced");
    // Near the venue, and not near Kota Kinabalu.
    const v = (await listVenues()).find((x) => x.id === venueId)!;
    expect((await findGames({ near: { lat: v.lat!, lng: v.lng!, km: 5 } })).some((g) => g.id === game.id)).toBe(true);
    expect((await findGames({ near: { lat: 5.98, lng: 116.07, km: 50 } })).some((g) => g.id === game.id)).toBe(false);
  });
});

describe("proposed player withdrawal cutoff", () => {
  it("validates boundaries and classifies exact cutoff and session start in venue time", () => {
    expect(parseGameWithdrawalPreference({ cutoffMinutes: null })).toEqual({ cutoffMinutes: null });
    for (const cutoffMinutes of [15, 10080]) expect(parseGameWithdrawalPreference({ cutoffMinutes })).toEqual({ cutoffMinutes });
    for (const cutoffMinutes of [undefined, 0, 14, 10081, 15.5, "120"]) expect(parseGameWithdrawalPreference({ cutoffMinutes })).toBeNull();
    const session = { date: "2027-01-15", startHour: 20, timeZone: "Asia/Kuala_Lumpur" };
    const cutoff = "2027-01-15T10:00:00.000Z";
    expect(classifyProposedWithdrawal(120, session, new Date("2027-01-15T09:59:59.999Z"))).toEqual({ timing: "early", cutoffAt: cutoff });
    expect(classifyProposedWithdrawal(120, session, new Date(cutoff))).toEqual({ timing: "late", cutoffAt: cutoff });
    expect(classifyProposedWithdrawal(120, session, new Date("2027-01-15T12:00:00.000Z"))).toEqual({ timing: "started", cutoffAt: cutoff });
    expect(classifyProposedWithdrawal(null, session, new Date("2027-01-15T11:59:00.000Z"))).toEqual({ timing: "early", cutoffAt: null });
  });

  it("snapshots proposals only for new eligible games and never changes their existing refund entitlement", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    fakeBillplz();
    const previous = (await venueGameWithdrawalPreference(venueId))!;
    const db = getDb();
    const snapshot = (id: number) => db.prepare("SELECT proposed_withdrawal_cutoff_minutes AS minutes FROM open_games WHERE id = ?").get(id);
    try {
      expect(await setVenueGameWithdrawalPreference(venueId, { cutoffMinutes: 120 })).toBe(true);
      const original = await hostGame({ share: 5, autoAccept: true });
      expect(await snapshot(original.game.id)).toEqual({ minutes: 120 });
      expect(await setVenueGameWithdrawalPreference(venueId, { cutoffMinutes: 1440 })).toBe(true);
      expect(await snapshot(original.game.id)).toEqual({ minutes: 120 });
      const next = await hostGame({ share: 5 });
      expect(await snapshot(next.game.id)).toEqual({ minutes: 1440 });
      const free = await hostGame({ share: 0 });
      expect(await snapshot(free.game.id)).toEqual({ minutes: null });
      expect(await setVenueGameWithdrawalPreference(venueId, { cutoffMinutes: null })).toBe(true);
      const off = await hostGame({ share: 5 });
      expect(await snapshot(off.game.id)).toEqual({ minutes: null });
      const p = await player();
      await joinReviewed(p, original.game.id);
      await payShareReviewed(p, original.game.id);
      const bill = lastBill();
      await settleBill({ billId: bill, paid: true, paidAt: null });
      // Even if the proposal would classify departure as late, the existing refund rule remains.
      await db.prepare("UPDATE open_games SET proposed_withdrawal_cutoff_minutes = 10080 WHERE id = ?").run(original.game.id);
      expect(await leaveReviewed(p.id, original.game.id)).toMatchObject({ ok: true });
      expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(bill)).toEqual({ due: 5 });
    } finally {
      await setVenueGameWithdrawalPreference(venueId, previous);
    }
  });
});

describe("shares", () => {
  it("are paid to the venue towards the booking; the host owes the rest", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player();
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: false, status: 404 });
    await joinReviewed(a, game.id);
    const started = await payShareReviewed(a, game.id);
    expect(started).toMatchObject({ ok: true, amount: 5 });
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    expect((await myGames(a.id)).playing[0].mine?.paid).toBe(true);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: false, error: "Your share is paid already." });

    // The host pays what is left, not the whole court.
    const hostPays = await startBookingPayment({ codes: [b.code], phone: host.phone });
    expect(hostPays).toMatchObject({ ok: true, amount: b.totalPrice - 5 });
  });

  it("counts only one of two checkout pages paid for the same player", async () => {
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player();
    await joinReviewed(a, game.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    const oldBill = lastBill();
    // The old provider page can still be payable after it is no longer reusable.
    await getDb().prepare("UPDATE online_payments SET created_at = datetime('now', '-2 days') WHERE bill_id = ?").run(oldBill);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true, reused: false });
    const newBill = lastBill();
    expect(newBill).not.toBe(oldBill);
    await settleBill({ billId: newBill, paid: true, paidAt: null });
    await settleBill({ billId: oldBill, paid: true, paidAt: null });
    await settleBill({ billId: oldBill, paid: true, paidAt: null });
    const db = getDb();
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 5 });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(oldBill)).toEqual({ due: 5 });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(newBill)).toEqual({ due: 0 });
    expect((await myGames(a.id)).playing[0].mine?.paid).toBe(true);
    expect(await startBookingPayment({ codes: [b.code], phone: host.phone })).toMatchObject({ ok: true, amount: b.totalPrice - 5 });
  });

  it("owes back a share if the remaining court balance became smaller than the bill", async () => {
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player();
    await joinReviewed(a, game.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    const bill = lastBill();
    // Model a booking whose counted payments now leave just two units outstanding.
    const counted = b.totalPrice - 2;
    await getDb().prepare("UPDATE bookings SET shares_paid = ? WHERE id = ?").run(counted, b.id);
    await settleBill({ billId: bill, paid: true, paidAt: null });
    expect(await getDb().prepare("SELECT payment_status, shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ payment_status: "unpaid", shares: counted });
    expect(await getDb().prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(bill)).toEqual({ due: 5 });
    expect((await myGames(a.id)).playing[0].mine?.paid).toBe(false);
    expect(await startBookingPayment({ codes: [b.code], phone: host.phone })).toMatchObject({ ok: true, amount: 2 });
  });

  it("are owed back when the player leaves or the booking goes", async () => {
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 4 });
    const [a, c] = [await player(), await player()];
    for (const p of [a, c]) {
      await joinReviewed(p, game.id);
      await payShareReviewed(p, game.id);
      await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    }
    await leaveReviewed(a.id, game.id);
    sent.length = 0;
    expect((await cancelBooking(b.code, host.phone)).ok).toBe(true);
    const owed = (await getDb()
      .prepare("SELECT SUM(refund_due)::float AS owed FROM online_payments WHERE purpose = 'share' AND venue_id = ? AND bill_id IN (?, ?)")
      .get(venueId, `share${billNumber - 1}`, `share${billNumber}`)) as { owed: number };
    expect(owed.owed).toBe(8);
    // The player still in heard it is off; the one who left did not need to.
    expect(sent.map((m) => m.to)).toEqual([c.email]);
    expect((await findGames({})).some((g) => g.id === game.id)).toBe(false);
  });

  it("handed back to a player who leaves, are owed by the host again", async () => {
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 6 });
    const a = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    expect(await startBookingPayment({ codes: [b.code], phone: host.phone })).toMatchObject({ ok: true, amount: b.totalPrice - 6 });
    await leaveReviewed(a.id, game.id);
    // The venue gives the 6 back, so it is not off the host's part any more.
    expect(await startBookingPayment({ codes: [b.code], phone: host.phone })).toMatchObject({ ok: true, amount: b.totalPrice });
  });

  it("only deducts the remaining share after a previously accounted partial refund", async () => {
    fakeBillplz();
    const { game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player(), other = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    const aBill = lastBill();
    await settleBill({ billId: aBill, paid: true, paidAt: null });
    await joinReviewed(other, game.id);
    await payShareReviewed(other, game.id);
    const otherBill = lastBill();
    await settleBill({ billId: otherBill, paid: true, paidAt: null });
    const db = getDb();
    // Model a prior, already-accounted RM2 return, such as a partial chargeback.
    // This is a ledger fixture, not a provider integration test.
    await db.prepare("UPDATE online_payments SET refund_due = 2, refunded = 2 WHERE bill_id = ?").run(aBill);
    await unpayShare(b.id, 2);
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 8 });
    expect(await leaveReviewed(a.id, game.id)).toMatchObject({ ok: true });
    expect(await db.prepare("SELECT refund_due::float AS due, refunded::float AS refunded FROM online_payments WHERE bill_id = ?").get(aBill)).toEqual({ due: 5, refunded: 2 });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(otherBill)).toEqual({ due: 0 });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 5 });
    expect(await leaveReviewed(a.id, game.id)).toMatchObject({ ok: false });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 5 });
  });

  it("uses a lost dispute to satisfy an existing share refund before deducting more from the booking", async () => {
    fakeBillplz();
    const { game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player(), other = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    const bill = lastBill();
    await settleBill({ billId: bill, paid: true, paidAt: null });
    await joinReviewed(other, game.id);
    await payShareReviewed(other, game.id);
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    const db = getDb();
    // An existing RM2 refund obligation, already deducted but not yet returned.
    await db.prepare("UPDATE online_payments SET refund_due = 2 WHERE bill_id = ?").run(bill);
    await unpayShare(b.id, 2);
    const payment = (await db.prepare("SELECT provider FROM online_payments WHERE bill_id = ?").get(bill)) as { provider: string };
    const lost = (id: string, amountMinor: number) => recordDispute(payment.provider, bill, {
      disputeId: bill + "-" + id, paymentRef: bill, amountMinor, reason: "general", status: "lost", dueBy: null, outcome: "lost",
    });
    const shares = () => db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id);
    const refund = () => db.prepare("SELECT refund_due::float AS due, refunded::float AS returned FROM online_payments WHERE bill_id = ?").get(bill);
    await lost("first", 100);
    expect(await shares()).toEqual({ shares: 8 });
    expect(await refund()).toEqual({ due: 2, returned: 1 });
    await lost("second", 300);
    expect(await shares()).toEqual({ shares: 6 });
    expect(await refund()).toEqual({ due: 4, returned: 4 });
    await lost("second", 300);
    expect(await shares()).toEqual({ shares: 6 });
    await lost("third", 100);
    expect(await shares()).toEqual({ shares: 5 });
    expect(await refund()).toEqual({ due: 5, returned: 5 });
    expect((await myGames(a.id)).playing[0].mine?.paid).toBe(false);
    expect((await myGames(other.id)).playing[0].mine?.paid).toBe(true);
  });

  it("does not unpay a later reservation when an earlier fully owed-back share is disputed", async () => {
    fakeBillplz();
    const { game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    const oldBill = lastBill();
    await settleBill({ billId: oldBill, paid: true, paidAt: null });
    await leaveReviewed(a.id, game.id);
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    const newBill = lastBill();
    expect(newBill).not.toBe(oldBill);
    await settleBill({ billId: newBill, paid: true, paidAt: null });
    const db = getDb();
    const payment = (await db.prepare("SELECT provider FROM online_payments WHERE bill_id = ?").get(oldBill)) as { provider: string };
    await recordDispute(payment.provider, oldBill, {
      disputeId: oldBill + "-lost", paymentRef: oldBill, amountMinor: 500, reason: "general", status: "lost", dueBy: null, outcome: "lost",
    });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 5 });
    expect(await db.prepare("SELECT refund_due::float AS due, refunded::float AS returned FROM online_payments WHERE bill_id = ?").get(oldBill)).toEqual({ due: 5, returned: 5 });
    expect((await myGames(a.id)).playing[0].mine?.paid).toBe(true);
  });

  it("binds dormant replacement allocations to distinct, same-game payment generations and rejects reuse", async () => {
    fakeBillplz();
    const { game } = await hostGame({ autoAccept: true, share: 5 });
    const original = await player(), replacement = await player();
    const db = getDb();
    // Tag test payments explicitly: the independent reservation-generation settlement PR is not merged.
    async function paidPlace(user: User, gameId: number) {
      expect(await joinReviewed(user, gameId)).toMatchObject({ ok: true });
      expect(await payShareReviewed(user, gameId)).toMatchObject({ ok: true });
      const bill = lastBill();
      await settleBill({ billId: bill, paid: true, paidAt: null });
      const place = (await db.prepare("SELECT id, share_generation FROM open_game_players WHERE game_id = ? AND user_id = ?").get(gameId, user.id)) as { id: number; share_generation: number };
      const payment = (await db.prepare("UPDATE online_payments SET game_share_generation = ? WHERE bill_id = ? RETURNING id").get(place.share_generation, bill)) as { id: number };
      return { playerId: place.id, generation: place.share_generation, paymentId: payment.id };
    }
    const a = await paidPlace(original, game.id);
    await leaveReviewed(original.id, game.id);
    const b = await paidPlace(replacement, game.id);
    const unrelated = await hostGame({ autoAccept: true, share: 5 });
    const c = await paidPlace(await player(), unrelated.game.id);
    const insert = (first: typeof a, next: typeof a, allocated = 500) =>
      db.prepare(
        `INSERT INTO game_replacement_refund_allocations
          (game_id, original_player_id, original_generation, original_payment_id,
           replacement_player_id, replacement_generation, replacement_payment_id, currency,
           original_paid_minor, original_refund_due_before_minor, replacement_paid_minor, allocated_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'MYR', 500, 0, 500, ?)`
      ).run(game.id, first.playerId, first.generation, first.paymentId, next.playerId, next.generation, next.paymentId, allocated);
    // These direct SQL fixtures test schema constraints only, not a live allocation.
    await expect(insert(a, c)).rejects.toThrow();
    await expect(insert(a, { ...b, generation: b.generation + 1 })).rejects.toThrow();
    await expect(insert(a, { ...b, paymentId: c.paymentId })).rejects.toThrow();
    await expect(insert(a, a)).rejects.toThrow();
    await expect(insert(a, b, 501)).rejects.toThrow();
    expect((await insert(a, b)).changes).toBe(1);
    await expect(insert(a, b)).rejects.toThrow();
    expect(await db.prepare("SELECT COUNT(*)::int AS n FROM game_replacement_refund_allocations WHERE game_id = ?").get(game.id)).toEqual({ n: 1 });
    // No payment or refund side effects are attached to these records.
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE id = ?").get(b.paymentId)).toEqual({ due: 0 });
  });

  it("reviews a synthetic retained-share candidate without writes and keeps allocation disabled", async () => {
    fakeBillplz();
    const { game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const original = await player(), replacement = await player();
    const db = getDb();
    await joinReviewed(original, game.id);
    await payShareReviewed(original, game.id);
    const oldBill = lastBill();
    await settleBill({ billId: oldBill, paid: true, paidAt: null });
    await leaveReviewed(original.id, game.id);
    // Synthetic retained-share fixture. No approved policy or provider refund
    // is being created here: restore the original counted amount only in this test.
    const a = (await db.prepare("SELECT id, share_generation, decided_at FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, original.id)) as { id: number; share_generation: number; decided_at: string };
    const old = (await db.prepare("UPDATE online_payments SET game_share_generation = ?, refund_due = 0 WHERE bill_id = ? RETURNING id").get(a.share_generation, oldBill)) as { id: number };
    await db.prepare("UPDATE bookings SET shares_paid = 5 WHERE id = ?").run(b.id);
    await joinReviewed(replacement, game.id);
    await payShareReviewed(replacement, game.id);
    const nextBill = lastBill();
    const p = (await db.prepare("SELECT share_generation FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, replacement.id)) as { share_generation: number };
    // Simulate the callback's claimed-payment state before ordinary settlement.
    const next = (await db.prepare("UPDATE online_payments SET game_share_generation = ?, status = 'paid', paid_at = datetime('now') WHERE bill_id = ? RETURNING id").get(p.share_generation, nextBill)) as { id: number };
    const candidate = (await db.prepare(
      `INSERT INTO game_replacement_refund_candidates
        (game_id, original_payment_id, replacement_payment_id, policy_version, original_consented_at,
         replacement_consented_at, cutoff_at, departed_at, session_starts_at, original_counted_minor)
       VALUES (?, ?, ?, 'synthetic-v1', ?, ?, ?, ?, ?, 500) RETURNING id`
    ).get(game.id, old.id, next.id, a.decided_at, a.decided_at, a.decided_at, a.decided_at, slotStartsAt(game.date, game.startHour, game.timeZone).toISOString())) as { id: number };
    expect(REPLACEMENT_REFUND_READY).toBe(false);
    expect(await reviewReplacementAllocation(candidate.id, next.id)).toMatchObject({
      ok: true, additionalRefund: 500, netBookingIncrease: 0, countedAfterReplacement: 500,
    });
    expect(await applyReplacementAllocation(candidate.id, next.id)).toEqual({ ok: false, reason: "disabled" });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 5 });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE id = ?").get(old.id)).toEqual({ due: 0 });
    expect(await db.prepare("SELECT COUNT(*)::int AS n FROM game_replacement_refund_allocations WHERE game_id = ?").get(game.id)).toEqual({ n: 0 });
    expect(await reviewReplacementAllocation(candidate.id, old.id)).toEqual({ ok: false, reason: "ineligible" });
    await db.prepare("UPDATE online_payments SET refund_due = 1 WHERE id = ?").run(old.id);
    expect(await reviewReplacementAllocation(candidate.id, next.id)).toEqual({ ok: false, reason: "ineligible" });
  });

  it("reviews a replacement withdrawal without reducing the original refund or deducting the balance twice", async () => {
    fakeBillplz();
    const { game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const original = await player(), replacement = await player();
    const db = getDb();
    async function paidPlace(user: User) {
      expect(await joinReviewed(user, game.id)).toMatchObject({ ok: true });
      expect(await payShareReviewed(user, game.id)).toMatchObject({ ok: true });
      const bill = lastBill();
      await settleBill({ billId: bill, paid: true, paidAt: null });
      const place = (await db.prepare("SELECT id, share_generation FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, user.id)) as { id: number; share_generation: number };
      const payment = (await db.prepare("UPDATE online_payments SET game_share_generation = ? WHERE bill_id = ? RETURNING id").get(place.share_generation, bill)) as { id: number };
      return { ...place, paymentId: payment.id };
    }
    const a = await paidPlace(original);
    await leaveReviewed(original.id, game.id);
    const r = await paidPlace(replacement);
    // Synthetic post-allocation ledger: existing refund and replacement contribution
    // already recorded, with the same net position as an approved allocation.
    const allocation = (await db.prepare(
      `INSERT INTO game_replacement_refund_allocations
        (game_id, original_player_id, original_generation, original_payment_id,
         replacement_player_id, replacement_generation, replacement_payment_id, currency,
         original_paid_minor, original_refund_due_before_minor, replacement_paid_minor, allocated_minor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 500, 0, 500, 500) RETURNING id`
    ).get(game.id, a.id, a.share_generation, a.paymentId, r.id, r.share_generation, r.paymentId, region().currency.code)) as { id: number };
    expect(await reviewReplacementReversal(game.id, allocation.id)).toMatchObject({
      ok: true, originalProtectedRefund: 500, replacementLostContribution: 0,
    });
    expect(await leaveReviewed(replacement.id, game.id)).toMatchObject({ ok: true });
    const reviewed = await reviewReplacementReversal(game.id, allocation.id);
    expect(reviewed).toMatchObject({
      ok: true, originalProtectedRefund: 500, originalRecordedRefundDue: 500,
      replacementLostContribution: 500, hostOutstanding: Math.round(b.totalPrice * 100),
    });
    expect(await reviewReplacementReversal(game.id, allocation.id)).toEqual(reviewed);
    expect(await reviewReplacementReversal(game.id + 100000, allocation.id)).toBeNull();
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 0 });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE id = ?").get(a.paymentId)).toEqual({ due: 5 });
  });

  it("handed back after the host paid the rest online, leave the host owing just that share", async () => {
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 6 });
    const a = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    const rest = b.totalPrice - 6;
    expect(await startBookingPayment({ codes: [b.code], phone: host.phone })).toMatchObject({ ok: true, amount: rest });
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    const hostBill = lastBill();

    await leaveReviewed(a.id, game.id);
    // The venue handed the 6 back, so the booking is 6 short: the host owes it, and only it.
    const row = (await getDb()
      .prepare("SELECT payment_status, (total_price - shares_paid)::float AS due FROM bookings WHERE id = ?")
      .get(b.id)) as { payment_status: string; due: number };
    expect(row).toEqual({ payment_status: "unpaid", due: 6 });
    expect(await startBookingPayment({ codes: [b.code], phone: host.phone })).toMatchObject({ ok: true, amount: 6 });
    // What the host did pay stays on the books, on a receipt of its own.
    const hostPayment = (await getDb().prepare("SELECT id FROM online_payments WHERE bill_id = ?").get(hostBill)) as { id: number };
    const receipt = (await getDb()
      .prepare("SELECT total::float AS total FROM receipts WHERE kind = 'receipt' AND source = ?")
      .get(`booking-part:${b.id}:${hostPayment.id}`)) as { total: number } | undefined;
    expect(receipt?.total).toBe(rest);

    // Called off now: the host's part is owed back, and its receipt credited.
    expect((await cancelBooking(b.code, host.phone)).ok).toBe(true);
    const owed = (await getDb().prepare("SELECT refund_due::float AS due FROM online_payments WHERE id = ?").get(hostPayment.id)) as { due: number };
    expect(owed.due).toBe(rest);
    const credited = (await getDb()
      .prepare("SELECT COUNT(*)::int AS n FROM receipts WHERE kind = 'credit_note' AND credits_ref = (SELECT number FROM receipts WHERE source = ?)")
      .get(`booking-part:${b.id}:${hostPayment.id}`)) as { n: number };
    expect(credited.n).toBe(1);
  });

  it("arriving after the player left is owed back at once", async () => {
    fakeBillplz();
    const { game } = await hostGame({ autoAccept: true, share: 3 });
    const a = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    await leaveReviewed(a.id, game.id);
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    const row = (await getDb().prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(lastBill())) as { due: number };
    expect(row.due).toBe(3);
  });

  it("does not reuse or count a checkout from a previous accepted place", async () => {
    fakeBillplz();
    const { game, booking: b } = await hostGame({ autoAccept: true, share: 3 });
    const a = await player();
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    const oldBill = lastBill();
    expect((await leaveReviewed(a.id, game.id)).ok).toBe(true);
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true, reused: false });
    const currentBill = lastBill();
    expect(currentBill).not.toBe(oldBill);
    await settleBill({ billId: oldBill, paid: true, paidAt: null });
    const db = getDb();
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(oldBill)).toEqual({ due: 3 });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 0 });
    expect((await myGames(a.id)).playing[0].mine?.paid).toBe(false);
    await settleBill({ billId: currentBill, paid: true, paidAt: null });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 3 });
    expect((await myGames(a.id)).playing[0].mine?.paid).toBe(true);
  });

  it("does not reuse or apply a legacy checkout without a reservation generation", async () => {
    fakeBillplz();
    const { game, booking: b } = await hostGame({ autoAccept: true, share: 3 });
    const a = await player();
    await joinReviewed(a, game.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    const legacy = lastBill();
    const db = getDb();
    await db.prepare("UPDATE online_payments SET game_share_generation = NULL WHERE bill_id = ?").run(legacy);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true, reused: false });
    const fresh = lastBill();
    expect(fresh).not.toBe(legacy);
    await settleBill({ billId: legacy, paid: true, paidAt: null });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(legacy)).toEqual({ due: 3 });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 0 });
    await settleBill({ billId: fresh, paid: true, paidAt: null });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 3 });
  });

  it("releases an overdue unpaid place and offers it to the waiting player", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 3, spots: 1, waitlist: true });
    const db = getDb();
    await db.prepare("UPDATE open_games SET share_payment_minutes = 30 WHERE id = ?").run(game.id);
    const a = await player(), waiting = await player();
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
    const deadline = await db.prepare("SELECT share_payment_deadline FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, a.id);
    expect(deadline).toMatchObject({ share_payment_deadline: expect.anything() });
    expect((await joinReviewed(waiting, game.id)).ok).toBe(true);
    expect((await myGames(waiting.id)).playing.find(g => g.id === game.id)?.mine?.status).toBe("waitlisted");
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    const bill = lastBill();
    await db.prepare("UPDATE open_game_players SET share_payment_deadline = now() - interval '1 minute' WHERE game_id = ? AND user_id = ?").run(game.id, a.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: false, status: 409 });
    await settleBill({ billId: bill, paid: true, paidAt: null });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(bill)).toEqual({ due: 3 });
    expect(await expireSharePaymentHolds()).toBe(1);
    expect(await expireSharePaymentHolds()).toBe(0);
    expect(await db.prepare("SELECT status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, a.id)).toEqual({ status: "expired" });
    expect((await myGames(waiting.id)).playing.find(g => g.id === game.id)?.mine?.status).toBe("offered");
    expect(await db.prepare("SELECT status, shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ status: "confirmed", shares: 0 });
    const notices = await db.prepare("SELECT recipient FROM messages WHERE dedupe_key LIKE 'game-share-expired:%' AND recipient IN (?, ?) ORDER BY recipient").all(a.email, host.email);
    expect(notices).toEqual([a.email, host.email].sort().map(recipient => ({ recipient })));
  });

  it("queues a deadline notice and at most one reminder, then stops reminding when paid", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    fakeBillplz();
    const { game } = await hostGame({ autoAccept: true, share: 3, spots: 1 });
    const db = getDb();
    await db.prepare("UPDATE open_games SET share_payment_minutes = 30 WHERE id = ?").run(game.id);
    const a = await player();
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
    const messages = async (pattern: string) => await db.prepare("SELECT COUNT(*)::int AS n FROM messages WHERE recipient = ? AND dedupe_key LIKE ?").get(a.email, pattern);
    expect(await messages("game-share-due:%")).toEqual({ n: 1 });
    expect(await remindSharePaymentHolds()).toBe(0);
    await db.prepare("UPDATE open_game_players SET share_payment_deadline = now() + interval '8 minutes' WHERE game_id = ? AND user_id = ?").run(game.id, a.id);
    expect(await remindSharePaymentHolds()).toBe(1);
    expect(await remindSharePaymentHolds()).toBe(0);
    expect(await messages("game-share-reminder:%")).toEqual({ n: 1 });
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    expect(await remindSharePaymentHolds()).toBe(0);
    expect(await messages("game-share-reminder:%")).toEqual({ n: 1 });
  });

  it("does not expire a paid share or a place where the court is already paid", async () => {
    fakeBillplz();
    const { game, booking: b, host } = await hostGame({ autoAccept: true, share: 3, spots: 2 });
    const db = getDb();
    await db.prepare("UPDATE open_games SET share_payment_minutes = 30 WHERE id = ?").run(game.id);
    const a = await player(), other = await player();
    await joinReviewed(a, game.id);
    await joinReviewed(other, game.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    expect(await startBookingPayment({ codes: [b.code], phone: host.phone })).toMatchObject({ ok: true });
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    await db.prepare("UPDATE open_game_players SET share_payment_deadline = now() - interval '1 minute' WHERE game_id = ?").run(game.id);
    expect(await expireSharePaymentHolds()).toBe(0);
    expect((await gameById(game.id))?.joined).toBe(2);
    expect(await db.prepare("SELECT payment_status FROM bookings WHERE id = ?").get(b.id)).toEqual({ payment_status: "paid" });
  });

  it("covering the whole court leave nothing for the host to pay", async () => {
    fakeBillplz();
    const { game, booking: b } = await hostGame({ autoAccept: true, spots: 1 });
    await getDb().prepare("UPDATE open_games SET share = ? WHERE id = ?").run(b.totalPrice, game.id);
    const a = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    const row = (await getDb().prepare("SELECT payment_status FROM bookings WHERE id = ?").get(b.id)) as { payment_status: string };
    expect(row.payment_status).toBe("paid");
  });
});

describe("voluntary withdrawal financial review", () => {
  it("shows only the player's own recorded share refund and does not change their place on preview", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player(), outsider = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    const bill = lastBill();
    await settleBill({ billId: bill, paid: true, paidAt: null });
    expect(await previewGameLeave(outsider.id, game.id)).toBeNull();
    expect(await previewGameLeave(host.id, game.id)).toBeNull();
    const quote = (await previewGameLeave(a.id, game.id))!;
    expect(quote).toMatchObject({ refundAmount: 5, pendingPayment: false, version: expect.any(String) });
    const db = getDb();
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(bill)).toEqual({ due: 0 });
    expect(await leaveGame(a.id, game.id, {})).toMatchObject({ ok: false, code: "GAME_LEAVE_REVIEW_REQUIRED" });
    expect(await db.prepare("SELECT status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, a.id)).toEqual({ status: "accepted" });
    expect(await leaveGame(a.id, game.id, { version: quote.version })).toMatchObject({ ok: true });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(bill)).toEqual({ due: 5 });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(b.id)).toEqual({ shares: 0 });
  });

  it("requires another review if a pending checkout settles while the player is deciding", async () => {
    fakeBillplz();
    const { game } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player();
    await joinReviewed(a, game.id);
    await payShareReviewed(a, game.id);
    const pending = (await previewGameLeave(a.id, game.id))!;
    expect(pending).toMatchObject({ refundAmount: 0, pendingPayment: true });
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    expect(await leaveGame(a.id, game.id, { version: pending.version })).toMatchObject({ ok: false, code: "GAME_LEAVE_REVIEW_REQUIRED", status: 409 });
    const paid = (await previewGameLeave(a.id, game.id))!;
    expect(paid).toMatchObject({ refundAmount: 5, pendingPayment: false });
    expect(paid.version).not.toBe(pending.version);
    expect(await leaveGame(a.id, game.id, { version: paid.version })).toMatchObject({ ok: true });
  });
});

describe("a court already paid in full (B113)", () => {
  /** The host pays the whole of what the booking still owes online, as the venue's own page takes it. */
  async function payCourt(host: User, code: string) {
    const paying = await startBookingPayment({ codes: [code], phone: host.phone });
    if (!paying.ok) throw new Error(paying.error);
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
  }
  const sharePayments = async (gameId: number) =>
    ((await getDb()
      .prepare("SELECT COUNT(*)::int AS n FROM online_payments op JOIN open_game_players p ON p.id = op.game_player_id WHERE p.game_id = ?")
      .get(gameId)) as { n: number }).n;

  it("takes no shares: a game with one is refused on it, in words that send nobody to the host; a game free to join opens", async () => {
    fakeBillplz();
    const host = await player("Host");
    const b = await booking(host);
    await payCourt(host, b.code);
    const refused = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 5, autoAccept: true });
    expect(refused).toMatchObject({ ok: false, code: "GAME_COURT_PAID", status: 409 });
    expect(refused.ok ? "" : refused.error).toMatch(/paid already/);
    expect(refused.ok ? "" : refused.error).not.toMatch(/host/i);
    const free = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 0, autoAccept: true });
    expect(free).toMatchObject({ ok: true, game: { share: 0, courtPaid: true } });
  });

  it("paid after the game opened: a share not yet started is refused before any payment is begun, and the game says shares are closed", async () => {
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player();
    await joinReviewed(a, game.id);
    expect((await gameById(game.id))?.courtPaid).toBe(false);
    await payCourt(host, b.code);
    const bills = billNumber;
    const before = await sharePayments(game.id);
    const refused = await payShareReviewed(a, game.id);
    expect(refused).toMatchObject({ ok: false, code: "SHARE_COURT_PAID", status: 409 });
    expect(refused.ok ? "" : refused.error).not.toMatch(/host/i);
    // No payment page asked for, none recorded.
    expect(billNumber).toBe(bills);
    expect(await sharePayments(game.id)).toBe(before);
    expect(await gameById(game.id)).toMatchObject({ share: 5, courtPaid: true });
    // The share cannot be raised again on a paid court; it may come down to nothing.
    expect(await editGame(host.id, game.id, { share: 4 })).toMatchObject({ ok: false, code: "GAME_COURT_PAID" });
    expect(await editGame(host.id, game.id, { share: 0 })).toMatchObject({ ok: true, game: { share: 0 } });
  });
});

describe("leaving the platform", () => {
  it("takes a player out of games to come, and their own games with their bookings", async () => {
    const { host, game } = await hostGame({ autoAccept: true });
    const a = await player();
    await joinReviewed(a, game.id);
    sent.length = 0;
    expect((await eraseCustomer(a.id)).ok).toBe(true);
    expect(sent.map((m) => m.to)).toEqual([host.email]);

    const second = await hostGame({ autoAccept: true });
    const b = await player();
    await joinReviewed(b, second.game.id);
    sent.length = 0;
    expect((await eraseCustomer(second.host.id)).ok).toBe(true);
    expect(sent.map((m) => m.to)).toEqual([b.email]);
  });
});

describe("staff cancelling the booking", () => {
  it("calls the game off too", async () => {
    const { game, booking: b } = await hostGame();
    expect((await adminCancelBooking(b.code)).ok).toBe(true);
    expect((await findGames({})).some((g) => g.id === game.id)).toBe(false);
  });
});

describe("joining with reviewed terms", () => {
  it("rejects missing or changed paid terms before creating a place, then accepts the current version", async () => {
    const { game } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player();
    expect(await askToJoin(a, game.id, {})).toMatchObject({ ok: false, code: "GAME_JOIN_TERMS_CHANGED", status: 409 });
    await getDb().prepare("UPDATE open_games SET share = 6 WHERE id = ?").run(game.id);
    expect(await askToJoin(a, game.id, { termsVersion: game.joinTermsVersion })).toMatchObject({ ok: false, code: "GAME_JOIN_TERMS_CHANGED" });
    expect(await getDb().prepare("SELECT 1 FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, a.id)).toBeUndefined();
    const fresh = (await gameById(game.id))!;
    expect(fresh.joinTermsVersion).not.toBe(game.joinTermsVersion);
    expect(await askToJoin(a, game.id, { termsVersion: fresh.joinTermsVersion })).toMatchObject({ ok: true });
  });

  it("does not create a friend invitation or reserve either place on stale terms", async () => {
    const { game } = await hostGame({ autoAccept: true, share: 5, spots: 2 });
    const a = await player();
    await getDb().prepare("UPDATE open_games SET share = 6 WHERE id = ?").run(game.id);
    expect(await joinWithFriend(a, game.id, "friend-reviewed@example.com", { termsVersion: game.joinTermsVersion })).toMatchObject({ ok: false, code: "GAME_JOIN_TERMS_CHANGED", status: 409 });
    expect(await getDb().prepare("SELECT 1 FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, a.id)).toBeUndefined();
    expect(await getDb().prepare("SELECT 1 FROM player_invitations WHERE game_id = ? AND invited_by = ?").get(game.id, a.id)).toBeUndefined();
  });

  it("preserves an offered waitlist place when the price changed before taking it", async () => {
    const { game } = await hostGame({ autoAccept: true, share: 5, spots: 1, waitlist: true });
    const a = await player(), waiting = await player();
    await joinReviewed(a, game.id);
    await joinReviewed(waiting, game.id);
    await leaveReviewed(a.id, game.id);
    const offered = (await gameById(game.id))!;
    await getDb().prepare("UPDATE open_games SET share = 6 WHERE id = ?").run(game.id);
    expect(await askToJoin(waiting, game.id, { termsVersion: offered.joinTermsVersion })).toMatchObject({ ok: false, code: "GAME_JOIN_TERMS_CHANGED" });
    expect(await getDb().prepare("SELECT status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, waiting.id)).toEqual({ status: "offered" });
    const fresh = (await gameById(game.id))!;
    expect(await askToJoin(waiting, game.id, { termsVersion: fresh.joinTermsVersion })).toMatchObject({ ok: true });
  });
});

describe("explicit current share refund terms", () => {
  it("records only an affirmative current version for the player's own reservation", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    const { host, game } = await hostGame({ autoAccept: true, share: 5 });
    const p = await player(), stranger = await player();
    await joinReviewed(p, game.id);
    expect(await reviewGameShareTerms(host.id, game.id)).toBeNull();
    expect(await reviewGameShareTerms(stranger.id, game.id)).toBeNull();
    const first = (await reviewGameShareTerms(p.id, game.id))!;
    expect(first).toMatchObject({ policy: "full-refund-before-start-v1", share: 5, version: expect.any(String) });
    const db = getDb();
    const count = () => db.prepare("SELECT COUNT(*)::int AS n FROM game_share_cancellation_consents s JOIN open_game_players p ON p.id = s.player_id WHERE p.game_id = ?").get(game.id);
    expect(await count()).toEqual({ n: 0 });
    expect(await recordGameShareConsent(p.id, game.id, first.version, false)).toBeNull();
    expect(await recordGameShareConsent(stranger.id, game.id, first.version, true)).toBeNull();
    await db.prepare("UPDATE open_games SET share = 6 WHERE id = ?").run(game.id);
    expect(await recordGameShareConsent(p.id, game.id, first.version, true)).toBeNull();
    expect(await count()).toEqual({ n: 0 });
    const fresh = (await reviewGameShareTerms(p.id, game.id))!;
    expect(fresh.version).not.toBe(first.version);
    expect(await recordGameShareConsent(p.id, game.id, fresh.version, true)).toMatchObject({ policy: first.policy, share: 6 });
    expect(await recordGameShareConsent(p.id, game.id, fresh.version, true)).not.toBeNull();
    expect(await count()).toEqual({ n: 1 });
    await leaveReviewed(p.id, game.id);
    await joinReviewed(p, game.id);
    expect(await recordGameShareConsent(p.id, game.id, fresh.version, true)).toBeNull();
    const rejoined = (await reviewGameShareTerms(p.id, game.id))!;
    expect(rejoined.version).not.toBe(fresh.version);
    expect(await recordGameShareConsent(p.id, game.id, rejoined.version, true)).not.toBeNull();
    expect(await count()).toEqual({ n: 2 });
  });

  it("requires explicit current terms at the public payment API and preserves full refund rights", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    fakeBillplz();
    const { game } = await hostGame({ autoAccept: true, share: 5 });
    const p = await player();
    await joinReviewed(p, game.id);
    const cookie = `${SESSION_COOKIE}=${(await createSession(p.id)).token}`;
    const route = await import("../src/app/api/games/[id]/route");
    const post = (body: object, signedIn = true) => route.POST(
      new NextRequest(`http://localhost/api/games/${game.id}`, {
        method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.8.13.1", ...(signedIn ? { cookie } : {}) },
        body: JSON.stringify(body),
      }), { params: Promise.resolve({ id: String(game.id) }) });
    expect((await post({ action: "shareTerms" }, false)).status).toBe(401);
    const preview = await post({ action: "shareTerms" });
    expect(preview.status).toBe(200);
    expect(preview.headers.get("cache-control")).toBe("private, no-store");
    const { terms } = await preview.json();
    const before = billNumber;
    expect((await post({ action: "pay" })).status).toBe(409);
    expect((await post({ action: "pay", termsVersion: terms.version, confirmed: false })).status).toBe(409);
    expect(billNumber).toBe(before);
    const paid = await post({ action: "pay", termsVersion: terms.version, confirmed: true });
    expect(paid.status).toBe(200);
    expect(billNumber).toBe(before + 1);
    const bill = lastBill();
    const db = getDb();
    expect(await db.prepare(
      "SELECT s.terms_version FROM online_payments op JOIN game_share_cancellation_consents s ON s.id = op.game_share_consent_id WHERE op.bill_id = ?"
    ).get(bill)).toEqual({ terms_version: terms.version });
    const reused = await startSharePayment(p, game.id, { version: terms.version, confirmed: true });
    expect(reused).toMatchObject({ ok: true, reused: true });
    expect(billNumber).toBe(before + 1);
    // Change the snapshot without changing the share amount (a synthetic session change).
    const originalDate = (await db.prepare("SELECT b.date FROM bookings b JOIN open_games g ON g.booking_id = b.id WHERE g.id = ?").get(game.id)) as { date: string };
    await db.prepare("UPDATE bookings SET date = ? WHERE id = (SELECT booking_id FROM open_games WHERE id = ?)").run(addDays(originalDate.date, 21), game.id);
    try {
      const changed = (await reviewGameShareTerms(p.id, game.id))!;
      expect(changed.version).not.toBe(terms.version);
      expect(await startSharePayment(p, game.id, { version: changed.version, confirmed: true })).toMatchObject({ ok: false, code: "GAME_SHARE_CHECKOUT_TERMS_CHANGED" });
      expect(billNumber).toBe(before + 1);
      expect(await db.prepare(
        "SELECT s.terms_version FROM online_payments op JOIN game_share_cancellation_consents s ON s.id = op.game_share_consent_id WHERE op.bill_id = ?"
      ).get(bill)).toEqual({ terms_version: terms.version });
    } finally {
      await db.prepare("UPDATE bookings SET date = ? WHERE id = (SELECT booking_id FROM open_games WHERE id = ?)").run(originalDate.date, game.id);
    }
    await settleBill({ billId: bill, paid: true, paidAt: null });
    await leaveReviewed(p.id, game.id);
    expect(await getDb().prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(bill)).toEqual({ due: 5 });
  });
});

describe("host financial exposure", () => {
  it("uses recorded coverage, caps projected contributions, and excludes host deposits from share refund risk", () => {
    const facts = { total: 100, counted: 60, deposit: 20, paid: false, share: 25, unpaidAccepted: 2, canProject: true, refundableShares: 50 };
    expect(calculateHostFinancialExposure(facts)).toEqual({
      bookingTotal: 100, covered: 60, outstanding: 40, unpaidAccepted: 2,
      possibleAcceptedContribution: 40, outstandingIfAcceptedPay: 0, refundablePlayerShares: 40,
    });
    expect(calculateHostFinancialExposure({ ...facts, paid: true })).toMatchObject({ covered: 100, outstanding: 0, possibleAcceptedContribution: 0 });
    expect(calculateHostFinancialExposure({ ...facts, canProject: false })).toMatchObject({ outstandingIfAcceptedPay: 40, possibleAcceptedContribution: 0 });
    expect(calculateHostFinancialExposure({ ...facts, counted: 101 })).toBeNull();
    expect(calculateHostFinancialExposure({ ...facts, deposit: 61 })).toBeNull();
  });

  it("only exposes host-scoped balances and adjusts them after a paid player leaves", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    fakeBillplz();
    const { host, game, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player(), unpaid = await player(), outsider = await player();
    await joinReviewed(a, game.id);
    await joinReviewed(unpaid, game.id);
    await payShareReviewed(a, game.id);
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    const db = getDb();
    const price = (await db.prepare("SELECT total_price::float AS total FROM bookings WHERE id = ?").get(b.id)) as { total: number };
    const exposure = (await gameForViewer(game.id, host.id))?.financialExposure;
    expect(exposure).toMatchObject({ bookingTotal: price.total, covered: 5, outstanding: price.total - 5,
      unpaidAccepted: 1, possibleAcceptedContribution: Math.min(5, price.total - 5), refundablePlayerShares: 5 });
    expect((await myGames(host.id)).hosting.find(g => g.id === game.id)?.financialExposure).toEqual(exposure);
    expect((await gameForViewer(game.id, a.id))?.financialExposure).toBeUndefined();
    expect((await gameForViewer(game.id, null))?.financialExposure).toBeUndefined();
    expect((await hostFinancialExposureOf(outsider.id, [game.id])).size).toBe(0);
    expect((await myGames(a.id)).playing.find(g => g.id === game.id)?.financialExposure).toBeUndefined();
    await leaveReviewed(a.id, game.id);
    expect((await gameForViewer(game.id, host.id))?.financialExposure).toMatchObject({
      covered: 0, outstanding: price.total, refundablePlayerShares: 0, unpaidAccepted: 1,
    });
  });
});

describe("the routes", () => {
  it("need an account to join, and say where you stand", async () => {
    const { game } = await hostGame();
    const a = await player();
    const cookie = `${SESSION_COOKIE}=${(await createSession(a.id)).token}`;
    const route = await import("../src/app/api/games/[id]/route");
    const post = (headers: Record<string, string>, action: string) =>
      route.POST(
        new NextRequest(`http://localhost/api/games/${game.id}`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "10.8.0.1", ...headers },
          body: JSON.stringify({ action, ...(action === "join" ? { termsVersion: game.joinTermsVersion } : {}) }),
        }),
        { params: Promise.resolve({ id: String(game.id) }) }
      );
    expect((await post({}, "join")).status).toBe(401);
    expect((await post({ cookie }, "dance")).status).toBe(400);
    expect((await post({ cookie }, "join")).status).toBe(200);

    const list = await import("../src/app/api/games/route");
    const res = await list.GET(new NextRequest("http://localhost/api/games", { headers: { cookie } }));
    const body = await res.json();
    expect(body.signedIn).toBe(true);
    expect(body.games.find((g: { id: number }) => g.id === game.id).mine.status).toBe("requested");
  });
});

describe("reminders", () => {
  it("remind each player the day before, once for each time the game is at; never its host, nor somebody who left", async () => {
    const { host, game } = await hostGame({ autoAccept: true, share: 4 });
    const [a, b] = [await player(), await player()];
    expect((await joinReviewed(a, game.id)).ok).toBe(true);
    expect((await joinReviewed(b, game.id)).ok).toBe(true);
    expect((await leaveReviewed(b.id, game.id)).ok).toBe(true);
    const g = (await gameById(game.id))!;
    const start = slotStartsAt(g.date, g.startHour, g.timeZone).getTime();
    // Other games in this file may fall in the same window: only this one's people are looked at.
    const to = (who: User) => sent.filter((m) => m.to === who.email);
    sent.length = 0;
    // More than a day before: nothing yet.
    await remindPlayers(new Date(start - 30 * 3_600_000));
    expect(to(a)).toHaveLength(0);
    await remindPlayers(new Date(start - 12 * 3_600_000));
    expect(to(a)).toHaveLength(1);
    expect(to(a)[0].subject).toMatch(/^Coming up: /);
    expect(to(a)[0].text).toMatch(/share of RM\s?4\.00/);
    expect([...to(host), ...to(b)]).toHaveLength(0);
    // Once only, however often it runs.
    await remindPlayers(new Date(start - 11 * 3_600_000));
    expect(to(a)).toHaveLength(1);
  });

  it("are not sent to somebody who joined within the day before the game", async () => {
    const { game } = await hostGame({ autoAccept: true, share: 0 });
    const late = await player();
    expect((await joinReviewed(late, game.id)).ok).toBe(true);
    const g = (await gameById(game.id))!;
    const start = slotStartsAt(g.date, g.startHour, g.timeZone).getTime();
    // As if they joined two hours before it starts.
    await getDb()
      .prepare("UPDATE open_game_players SET created_at = ? WHERE game_id = ? AND user_id = ?")
      .run(new Date(start - 2 * 3_600_000).toISOString().slice(0, 19).replace("T", " "), game.id, late.id);
    sent.length = 0;
    await remindPlayers(new Date(start - 60 * 60_000));
    expect(sent.filter((m) => m.to === late.email)).toHaveLength(0);
  });
});

describe("checking minimums before stopping recruitment", () => {
  it("persists private advisory targets without closing recruitment and can clear them", async () => {
    const { game, host, booking: b } = await hostGame({ autoAccept: true, share: 0 });
    const a = await player();
    expect(await setRecruitmentTargets(a.id, game.id, 2, 0)).toMatchObject({ ok: false, status: 404 });
    expect(await setRecruitmentTargets(host.id, game.id, game.spots + 2, 0)).toMatchObject({ ok: false, status: 400 });
    expect(await setRecruitmentTargets(host.id, game.id, 2, 1)).toMatchObject({ ok: false, status: 400 });
    expect(await setRecruitmentTargets(host.id, game.id, null, 0)).toMatchObject({ ok: false, status: 400 });
    const targets = { minimumPlayers: 2, minimumPaid: 0 };
    expect(await setRecruitmentTargets(host.id, game.id, 2, 0)).toEqual({ ok: true, targets });
    expect((await gameForViewer(game.id, host.id))?.recruitmentTargets).toEqual(targets);
    expect((await myGames(host.id)).hosting.find(g => g.id === game.id)?.recruitmentTargets).toEqual(targets);
    expect((await gameForViewer(game.id, a.id))?.recruitmentTargets).toBeUndefined();
    expect((await gameForViewer(game.id, null))?.recruitmentTargets).toBeUndefined();
    await joinReviewed(a, game.id);
    expect((await myGames(a.id)).playing.find(g => g.id === game.id)?.recruitmentTargets).toBeUndefined();
    expect((await gameById(game.id))?.status).toBe("open");
    expect(await getDb().prepare("SELECT status FROM bookings WHERE id = ?").get(b.id)).toMatchObject({ status: "confirmed" });
    expect(await setRecruitmentTargets(host.id, game.id, null, null)).toEqual({ ok: true, targets: null });
    expect((await gameForViewer(game.id, host.id))?.recruitmentTargets).toBeUndefined();
  });

  it("refuses other users, malformed targets and pending requests", async () => {
    const { game, host } = await hostGame();
    const a = await player();
    await joinReviewed(a, game.id);
    expect(await closeIfReady(a.id, game.id, 2, 0)).toMatchObject({ ok: false, status: 404 });
    expect(await closeIfReady(host.id, game.id, "2", 0)).toMatchObject({ ok: false, status: 400 });
    expect(await closeIfReady(host.id, game.id, 2, -1)).toMatchObject({ ok: false, status: 400 });
    expect(await closeIfReady(host.id, game.id, 2, 0)).toMatchObject({ ok: false, code: "GAME_NOT_READY" });
    expect((await gameById(game.id))?.status).toBe("open");
  });

  it("rechecks withdrawals and counts the host once on a free game", async () => {
    const { game, host } = await hostGame({ autoAccept: true, share: 0 });
    const a = await player();
    await joinReviewed(a, game.id);
    await leaveReviewed(a.id, game.id);
    expect(await closeIfReady(host.id, game.id, 2, 0)).toMatchObject({ ok: false, code: "GAME_NOT_READY" });
    await joinReviewed(a, game.id);
    expect(await closeIfReady(host.id, game.id, 2, 0)).toMatchObject({ ok: true, game: { status: "closed", joined: 1 } });
    expect(await closeIfReady(host.id, game.id, 2, 0)).toMatchObject({ ok: false, status: 404 });
  });

  it("counts a settled share only after payment and preserves the booking", async () => {
    await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
    fakeBillplz();
    const { game, host, booking: b } = await hostGame({ autoAccept: true, share: 5 });
    const a = await player();
    await joinReviewed(a, game.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    expect(await closeIfReady(host.id, game.id, 2, 1)).toMatchObject({ ok: false, code: "GAME_NOT_READY" });
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    expect(await closeIfReady(host.id, game.id, 2, 1)).toMatchObject({ ok: true, game: { status: "closed" } });
    expect(await getDb().prepare("SELECT status, shares_paid::float AS paid FROM bookings WHERE id = ?").get(b.id))
      .toMatchObject({ status: "confirmed", paid: 5 });
  });
});
