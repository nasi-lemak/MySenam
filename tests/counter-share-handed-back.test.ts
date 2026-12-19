import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { joinReviewed, leaveReviewed, payShareReviewed } from "./helpers/game-share";
import { createAdmin } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { cashUp } from "../src/lib/cash-up";
import { counterOwed, staffCancel, staffCancelTerms, type CancellingStaff } from "../src/lib/counter-refunds";
import { getDb } from "../src/lib/db";
import { bookingSale } from "../src/lib/documents";
import { openGame } from "../src/lib/games";
import { savePaymentSettings, settleBill } from "../src/lib/payments";
import { cancelBooking, createBooking, findBookingByCode, listVenues, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * M33: a player's share handed back after the host paid the rest at the counter. One rule with a host who paid online:
 * the host owes the share, what they paid at the counter stays on a receipt of its own (in that day's till, with who took
 * it), and it goes back at the counter with the booking if the booking is cancelled.
 */

let n = 0;
let slot = 0;
let venueId: number;
let courtId: number;
let manager: CancellingStaff;

async function person(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name: `${name} ${n}`, email: `cs${n}@counter-share.test`, phone: `01340${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

let billNumber = 0;
function fakeBillplz() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const id = `cshare${++billNumber}`;
      return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
    })
  );
}
const lastBill = () => `cshare${billNumber}`;

beforeAll(async () => {
  const venue = (await listVenues())[0];
  venueId = venue.id;
  courtId = venue.courts[0].id;
  const saved = await savePaymentSettings(venueId, { apiKey: "api-key-cs", collectionId: "colcs", xSignatureKey: "S-cs", sandbox: true, enabled: true });
  if (!saved.ok) throw new Error(saved.error);
  const m = await createAdmin({ name: "Mina Manager", email: "mina@counter-share.test", password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error(m.error);
  manager = { id: m.admin.id, name: m.admin.name, role: "manager" };
});

afterEach(() => vi.unstubAllGlobals());

/** A game with one paid share of 6, the rest paid by the host in cash at the counter, and that player gone. */
async function counterPaidThenLeft() {
  fakeBillplz();
  const host = await person("Host");
  slot++;
  const made = await createBooking({ courtId, date: addDays(todayISO(), 3 + (slot % 8)), hours: [9 + slot], name: host.name, phone: host.phone, userId: host.id });
  if (!made.ok) throw new Error("booking");
  const b = made.booking;
  const game = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 6, autoAccept: true });
  if (!game.ok) throw new Error(game.error);
  const a = await person("Player");
  expect(await joinReviewed(a, game.game.id)).toMatchObject({ ok: true });
  expect(await payShareReviewed(a, game.game.id)).toMatchObject({ ok: true });
  await settleBill({ billId: lastBill(), paid: true, paidAt: null });
  const rest = b.totalPrice - 6;
  expect((await setPaymentStatus(b.code, true, "cash", "manager", { id: manager.id!, name: manager.name })).ok).toBe(true);
  const paidAt = ((await getDb().prepare("SELECT paid_at FROM bookings WHERE id = ?").get(b.id)) as { paid_at: string }).paid_at;
  expect(await leaveReviewed(a.id, game.game.id)).toMatchObject({ ok: true });
  return { host, b, rest, paidAt };
}

describe("a share handed back after the host paid at the counter", () => {
  it("leaves the host owing just that share, their cash on a receipt of its own in that day's till", async () => {
    const { b, rest, paidAt } = await counterPaidThenLeft();
    const row = (await getDb()
      .prepare(
        `SELECT payment_status, paid_via, (total_price - shares_paid)::float AS due, counter_part::float AS part, counter_part_via AS via, counter_part_at AS at
           FROM bookings WHERE id = ?`
      )
      .get(b.id)) as { payment_status: string; paid_via: string | null; due: number; part: number; via: string; at: string };
    expect(row).toEqual({ payment_status: "unpaid", paid_via: null, due: 6, part: rest, via: "cash", at: paidAt });

    const receipt = (await getDb()
      .prepare("SELECT total::float AS total, paid_via, issued_at, staff_id, staff_name FROM receipts WHERE kind = 'receipt' AND source = ?")
      .get(`booking-part:${b.id}:counter-1`)) as { total: number; paid_via: string; issued_at: string; staff_id: number; staff_name: string } | undefined;
    expect(receipt).toMatchObject({ total: rest, paid_via: "Cash", staff_id: manager.id, staff_name: manager.name });
    expect(receipt!.issued_at.slice(0, 16)).toBe(paidAt.replace("T", " ").slice(0, 16));

    // The till still holds what was taken that day, with who took it: the stored receipt stands where the booking's own did.
    const number = ((await getDb().prepare("SELECT number FROM receipts WHERE source = ?").get(`booking-part:${b.id}:counter-1`)) as { number: string }).number;
    const day = await cashUp(venueId, todayISO(), manager.id);
    expect(day.entries.filter((e) => e.number === number)).toEqual([
      expect.objectContaining({ type: "Receipt", method: "cash", gross: rest, staffName: manager.name }),
    ]);

    // The booking's receipt, once the share is paid, says what was paid earlier at the counter, not that other players paid it.
    const sale = await bookingSale(b.id);
    expect(sale?.lines.find((l) => l.description === "Paid earlier at the counter, on its own receipt")?.amount).toBe(-rest);
    expect(sale?.lines.some((l) => l.description === "Paid by other players, on their own receipts")).toBe(false);
  });

  it("gives back the cash paid earlier and the share paid since, at the counter, when staff cancel", async () => {
    const { b, rest } = await counterPaidThenLeft();
    expect((await setPaymentStatus(b.code, true, "cash", "manager", { id: manager.id!, name: manager.name })).ok).toBe(true);
    const booking = (await findBookingByCode(b.code))!;
    const terms = await staffCancelTerms(booking, "manager");
    expect(terms).toMatchObject({ how: "counter", paid: 6, counterPart: rest });
    expect(terms.options.find((o) => o.outcome === "back")?.refund).toBe(b.totalPrice);

    const done = await staffCancel(b.code, manager, { outcome: "back", expectRefund: b.totalPrice });
    expect(done.result.ok).toBe(true);
    expect(done.settled?.paidOut).toEqual({ amount: b.totalPrice, via: "cash" });
    const out = (await getDb().prepare("SELECT COALESCE(SUM(amount), 0)::float AS total FROM counter_payouts WHERE booking_id = ?").get(b.id)) as { total: number };
    expect(out.total).toBe(b.totalPrice);
    // The receipt for the cash paid earlier is credited once, for all of it.
    const credited = (await getDb()
      .prepare("SELECT COALESCE(SUM(total), 0)::float AS total FROM receipts WHERE kind = 'credit_note' AND credits_id = (SELECT id FROM receipts WHERE source = ?)")
      .get(`booking-part:${b.id}:counter-1`)) as { total: number };
    expect(credited.total).toBe(rest);
  });

  it("is owed back at the counter when the host cancels without paying the share", async () => {
    const { host, b, rest } = await counterPaidThenLeft();
    expect((await cancelBooking(b.code, host.phone)).ok).toBe(true);
    const owed = (await getDb()
      .prepare("SELECT amount::float AS amount, via, cause FROM counter_refunds_owed WHERE booking_id = ? AND settled_at IS NULL")
      .all(b.id)) as { amount: number; via: string; cause: string }[];
    expect(owed).toEqual([{ amount: rest, via: "cash", cause: "customer_cancelled" }]);
    expect((await counterOwed([venueId], "manager")).some((o) => o.bookingCode === b.code && Math.abs(o.amount - rest) < 0.005)).toBe(true);
    // Nothing is owed online for it: the host's money went into the till, not the gateway.
    const online = (await getDb()
      .prepare(
        `SELECT COALESCE(SUM(p.refund_due), 0)::float AS due FROM online_payments p JOIN online_payment_bookings pb ON pb.payment_id = p.id
          WHERE pb.booking_id = ? AND p.purpose = 'booking'`
      )
      .get(b.id)) as { due: number };
    expect(online.due).toBe(0);
  });
});
