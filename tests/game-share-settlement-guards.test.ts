/**
 * Share money that can only be owed back is never counted towards the court, and never invited (commercial-readiness
 * audit of 18 December 2026, G1, G2, G5): a page paid after the host called the game off, a share larger than what is
 * left on the court, and an old page for a share the host has since changed.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { payShareReviewed, joinReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { cancelGame, editGame, myGames, openGame } from "../src/lib/games";
import { savePaymentSettings, settleBill } from "../src/lib/payments";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

let n = 0, courtId: number, venueId: number, slot = 0, billNumber = 0;
async function player(name = "Player"): Promise<User> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `z${n}@audit.my`, phone: `01240${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}
async function hostGame(share: number | ((total: number) => number), spots = 2) {
  const host = await player("Host");
  slot++;
  const b = await createBooking({ courtId, date: addDays(todayISO(), 2 + (slot % 10)), hours: [8 + Math.floor(slot / 10)], name: host.name, phone: host.phone, userId: host.id });
  if (!b.ok) throw new Error("booking");
  const s = typeof share === "function" ? share(b.booking.totalPrice) : share;
  const made = await openGame(host.id, { bookingCode: b.booking.code, spots, level: null, share: s, autoAccept: true });
  if (!made.ok) throw new Error(made.error);
  return { host, booking: b.booking, game: made.game, share: s };
}
function fakeBillplz() {
  vi.stubGlobal("fetch", vi.fn(async () => { const id = `zz${++billNumber}`; return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` }); }));
}
const lastBill = () => `zz${billNumber}`;

beforeAll(async () => {
  const venue = (await listVenues())[0];
  venueId = venue.id;
  courtId = venue.courts[0].id;
  await savePaymentSettings(venueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
});
afterEach(() => vi.unstubAllGlobals());

describe("share settlement guards", () => {
  it("owes back a share paid after the host called the game off, and counts nothing towards the court (G1)", async () => {
    fakeBillplz();
    const { host, game, booking } = await hostGame(5);
    const a = await player();
    await joinReviewed(a, game.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    const bill = lastBill();
    expect(await cancelGame(host.id, game.id)).toMatchObject({ ok: true });
    await settleBill({ billId: bill, paid: true, paidAt: null });
    const db = getDb();
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(bill)).toEqual({ due: 5 });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(booking.id)).toEqual({ shares: 0 });
    expect((await myGames(a.id)).playing.find((g) => g.id === game.id)?.mine?.paid ?? false).toBe(false);
    // And no new page is opened for it.
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: false, status: 409 });
  });

  it("opens no page for a share larger than what is left on the court, and says to pay at the counter (G2)", async () => {
    fakeBillplz();
    const { game } = await hostGame((t) => Math.round(t * 0.6 * 100) / 100, 2);
    const [a, c] = [await player(), await player()];
    await joinReviewed(a, game.id);
    await joinReviewed(c, game.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    await settleBill({ billId: lastBill(), paid: true, paidAt: null });
    const pages = billNumber;
    expect(await payShareReviewed(c, game.id)).toMatchObject({ ok: false, code: "SHARE_OVER_BALANCE", status: 409 });
    expect(billNumber).toBe(pages);
  });

  it("owes back an old page for a share the host has since changed, counting nothing (G5)", async () => {
    fakeBillplz();
    const { host, game, booking } = await hostGame(5);
    const a = await player();
    await joinReviewed(a, game.id);
    expect(await payShareReviewed(a, game.id)).toMatchObject({ ok: true });
    const bill = lastBill();
    const db = getDb();
    // Older than the day during which a pending page stops the share being edited.
    await db.prepare("UPDATE online_payments SET created_at = datetime('now', '-2 days') WHERE bill_id = ?").run(bill);
    expect((await editGame(host.id, game.id, { share: 0 })).ok).toBe(true);
    await settleBill({ billId: bill, paid: true, paidAt: null });
    expect(await db.prepare("SELECT refund_due::float AS due FROM online_payments WHERE bill_id = ?").get(bill)).toEqual({ due: 5 });
    expect(await db.prepare("SELECT shares_paid::float AS shares FROM bookings WHERE id = ?").get(booking.id)).toEqual({ shares: 0 });
  });
});
