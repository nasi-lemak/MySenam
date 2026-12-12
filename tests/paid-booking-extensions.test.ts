import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { GET as bookingsGet } from "../src/app/api/admin/bookings/route";
import { GET as extendGet, POST as extendPost } from "../src/app/api/admin/bookings/extend/route";
import { salesJournal } from "../src/lib/accounting";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { saveAccount, chargeToAccount } from "../src/lib/accounts";
import { updatePolicy } from "../src/lib/booking-policy";
import { cashUp } from "../src/lib/cash-up";
import { counterOwed, previewStaffCancel, settleOwed, staffCancel, venueCancel } from "../src/lib/counter-refunds";
import { getDb } from "../src/lib/db";
import { bookingSale } from "../src/lib/documents";
import { resetRateLimits } from "../src/lib/rate-limit";
import { bookingMoney } from "../src/lib/reports";
import { createResources } from "../src/lib/resources";
import { cancelBooking, createBooking, createVenue, extendBooking, findBookingByCode, quoteFor, setPaymentStatus, venueHours } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { PAID_VIA_LABELS, type Court } from "../src/lib/types";

/**
 * Extending a booking already paid, at the desk (docs/features/venue-operations.md#more-time-on-a-booking; decided
 * 22 November 2026): the time added priced as the unpaid *Extend* prices it and held under the same checks, taken by the
 * method staff say on a receipt of its own (`booking-extension:<id>`), the booking's own price and receipt as sold; in the
 * day's figures, the sales journal, the cash-up and the period report; given back with the booking when it is cancelled,
 * by the rules of its own counter payment (handed back at the desk, or owed back on the counter list). Part-paid and
 * account bookings: tests/part-paid-account-extensions.test.ts.
 */

let venueId: number;
let court: Court;
let deskCookie: string;
let today: string;
const staff = { id: 0, name: "Dina Desk", role: "manager" as const };
const SIX = 18 * 60;
let day = 2;
let n = 0;
const phone = () => `0177${String(++n).padStart(6, "0")}`;

const req = (method: string, url: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.19", cookie: deskCookie },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

/** A booking 18:00–19:00 on a day of its own, paid at the counter in cash. */
async function paidBooking(opts: { pay?: boolean } = {}) {
  const on = addDays(todayISO(), day++);
  const made = await createBooking({ courtId: court.id, date: on, start: SIX, end: SIX + 60, name: "Paid Player", phone: phone() });
  if (!made.ok) throw new Error(made.error);
  if (opts.pay !== false) expect((await setPaymentStatus(made.booking.code, true, "cash", "manager", null)).ok).toBe(true);
  return (await findBookingByCode(made.booking.code))!;
}

async function difference(on: string): Promise<number> {
  const quote = async (end: number) => {
    const q = await quoteFor({ courtId: court.id, date: on, start: SIX, end });
    if (!q.ok) throw new Error(q.error);
    return q.quote.total;
  };
  return Math.round(((await quote(SIX + 90)) - (await quote(SIX + 60))) * 100) / 100;
}

const extensionReceipt = async (bookingId: number) =>
  (await getDb()
    .prepare(
      `SELECT r.id, r.number, r.total::float AS total, r.paid_via, r.staff_name, e.id AS extension_id
         FROM booking_extensions e JOIN receipts r ON r.kind = 'receipt' AND r.source = 'booking-extension:' || e.id WHERE e.booking_id = ?`
    )
    .get(bookingId)) as { id: number; number: string; total: number; paid_via: string; staff_name: string | null; extension_id: number } | undefined;

const creditNoteOf = async (receiptId: number) =>
  (await getDb().prepare("SELECT id, total::float AS total FROM receipts WHERE kind = 'credit_note' AND credits_id = ?").get(receiptId)) as
    | { id: number; total: number }
    | undefined;

beforeAll(async () => {
  const v = await createVenue({ name: "Overtime Arena", area: "Cheras", address: "3 Jalan Lanjut", phone: "0312340099", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  const made = await createResources({ venueId, sport: "badminton", count: 1, offPeakRate: 20, peakRate: 30 });
  if (!made.ok) throw new Error(made.error);
  court = made.courts[0];
  expect((await updatePolicy({ venue: venueId, sport: "badminton" }, { startEvery: 30, lengthStep: 30, minLength: 60, maxLength: 150 })).ok).toBe(true);
  const d = await createAdmin({ name: "Dina Desk", email: "desk@overtime.test", password: "a long enough password", venueId, role: "desk" });
  if (!d.ok) throw new Error("admin");
  staff.id = d.admin.id;
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(d.admin.id)).token}`;
  today = todayISO((await venueHours(venueId)).zone);
});

afterEach(async () => {
  await resetRateLimits();
});

describe("extending a paid booking", () => {
  it("prices the time as the unpaid Extend does and takes it by the method said, on a receipt of its own", async () => {
    const b = await paidBooking();
    const diff = await difference(b.date);
    expect(diff).toBeGreaterThan(0);

    const preview = await extendBooking(b.code, 30, { preview: true });
    expect(preview).toMatchObject({ ok: true, preview: true, paid: true, priceChange: diff, until: SIX + 90 });
    expect(await getDb().prepare("SELECT 1 FROM booking_extensions WHERE booking_id = ?").get(b.id)).toBeUndefined();

    const done = await extendBooking(b.code, 30, { via: "qr", staff: { id: staff.id, name: staff.name } });
    expect(done).toMatchObject({ ok: true, paid: true, priceChange: diff, until: SIX + 90 });
    // The booking runs on; its price and payment stay as sold.
    expect(await findBookingByCode(b.code)).toMatchObject({ endMin: SIX + 90, totalPrice: b.totalPrice, paymentStatus: "paid", paidVia: "cash" });
    const receipt = (await extensionReceipt(b.id))!;
    expect(receipt).toMatchObject({ total: diff, paid_via: PAID_VIA_LABELS.qr });
    expect(done.ok && done.receipt).toBe(receipt.number);
    // The booking's own receipt keeps the hour it was sold for.
    const sale = (await bookingSale(b.id))!;
    expect(sale.total).toBe(b.totalPrice);
    expect(sale.lines[0].slot).toMatchObject({ startMin: SIX, endMin: SIX + 60 });
  });

  it("is in the sales journal under the booking's heading, and in the cash-up by its own method", async () => {
    const b = await paidBooking();
    const done = await extendBooking(b.code, 60, { via: "card", staff: { id: staff.id, name: staff.name } });
    if (!done.ok) throw new Error(done.error);
    const journal = await salesJournal(venueId, today, today);
    const row = journal.find((r) => r.number === done.receipt);
    expect(row).toMatchObject({ type: "Receipt", category: "Court hire", method: "card", gross: done.priceChange, revenue: true });
    // The booking's own receipt is in it once, at its own price.
    expect(journal.filter((r) => r.ref === `booking:${b.id}`).map((r) => r.gross)).toEqual([b.totalPrice]);
    const till = await cashUp(venueId, today, null);
    expect(till.byMethod.find((m) => m.method === "card")?.taken).toBeGreaterThanOrEqual(done.priceChange);
    expect(till.entries.find((e) => e.number === done.receipt)).toMatchObject({ method: "card", gross: done.priceChange });
  });

  it("keeps every check of the unpaid Extend: the court free under the claims, its rules and its hours", async () => {
    const b = await paidBooking();
    // Somebody booked straight after it: no more time.
    const next = await createBooking({ courtId: court.id, date: b.date, start: SIX + 60, end: SIX + 120, name: "Next", phone: phone() });
    if (!next.ok) throw new Error(next.error);
    expect(await extendBooking(b.code, 30, { via: "cash" })).toMatchObject({ ok: false, code: "EXTEND_TAKEN" });
    expect(await getDb().prepare("SELECT 1 FROM booking_extensions WHERE booking_id = ?").get(b.id)).toBeUndefined();
    const late = await createBooking({ courtId: court.id, date: b.date, start: 22 * 60 - 60, end: 22 * 60 + 30, name: "Late", phone: phone() });
    if (!late.ok) throw new Error(late.error);
    expect((await setPaymentStatus(late.booking.code, true, "cash", "manager", null)).ok).toBe(true);
    expect(await extendBooking(late.booking.code, 60, { via: "cash" })).toMatchObject({ ok: false, code: "HOURS_OUTSIDE_OPENING" });
  });

  it("refuses a booking on an account's invoice already, with the reason (part-paid and account: tests/part-paid-account-extensions.test.ts)", async () => {
    const a = await saveAccount(venueId, { name: "Syarikat Lanjut", email: "lanjut@co.test" });
    if (!a.ok) throw new Error(a.error);
    const charged = await paidBooking({ pay: false });
    expect((await chargeToAccount(venueId, a.account.id, [charged.id])).ok).toBe(true);
    const inv = (await getDb()
      .prepare("INSERT INTO account_invoices (account_id, venue_id, period, issued_on, due_on, total, token) VALUES (?, ?, ?, ?, ?, ?, 'tok-lanjut') RETURNING id")
      .get(a.account.id, venueId, charged.date.slice(0, 7), today, addDays(today, 30), charged.totalPrice)) as { id: number };
    await getDb().prepare("UPDATE bookings SET account_invoice_id = ?, invoiced_amount = total_price WHERE id = ?").run(inv.id, charged.id);
    expect(await extendBooking(charged.code, 30, { via: "cash" })).toMatchObject({ ok: false, code: "EXTEND_ACCOUNT_INVOICED", vars: { name: "Syarikat Lanjut" } });
    expect((await findBookingByCode(charged.code))!.endMin).toBe(SIX + 60);
  });

  it("counts in the day's figures and the period report once taken", async () => {
    const b = await paidBooking();
    const done = await extendBooking(b.code, 30, { via: "transfer", staff: { id: staff.id, name: staff.name } });
    if (!done.ok) throw new Error(done.error);
    const res = await bookingsGet(req("GET", `/api/admin/bookings?date=${b.date}`));
    const body = await res.json();
    const row = body.bookings.find((x: { code: string }) => x.code === b.code);
    expect(row.extensionsPaid).toEqual([expect.objectContaining({ minutes: 30, amount: done.priceChange, via: "transfer", receipt: done.receipt })]);
    expect(body.collected).toBe(Math.round((b.totalPrice + done.priceChange) * 100) / 100);
    expect(body.outstanding).toBe(0);
    const report = await bookingMoney(venueId, b.date, b.date);
    expect(report.collected).toBe(Math.round((b.totalPrice + done.priceChange) * 100) / 100);
    expect(report.collectedBy.find((l) => l.via === "transfer")?.amount).toBe(done.priceChange);
  });
});

describe("the desk's route", () => {
  it("asks for the method, then takes it with who took it on the receipt, logged", async () => {
    const b = await paidBooking();
    const preview = await extendGet(req("GET", `/api/admin/bookings/extend?code=${b.code}&minutes=30`));
    expect(await preview.json()).toMatchObject({ paid: true, until: SIX + 90 });
    const refused = await extendPost(req("POST", "/api/admin/bookings/extend", { code: b.code, minutes: 30 }));
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(await refused.json()).toMatchObject({ code: "EXTEND_PAID_METHOD" });
    const res = await extendPost(req("POST", "/api/admin/bookings/extend", { code: b.code, minutes: 30, via: "cash" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ paid: true, booking: { endMin: SIX + 90, paymentStatus: "paid" } });
    const receipt = (await extensionReceipt(b.id))!;
    expect(body.receipt).toBe(receipt.number);
    expect(receipt.staff_name).toBe("Dina Desk");
    const log = await listActivity([venueId], { bookingCode: b.code });
    expect(log.find((e) => e.action === "booking.extended")?.detail).toContain(`on receipt ${receipt.number}`);
    // Not marked paid a second time.
    expect(log.filter((e) => e.action === "payment.paid")).toHaveLength(0);
  });
});

describe("cancelled after time was added", () => {
  it("by staff at the desk: its receipt credited and the money handed back by the method it was taken", async () => {
    const b = await paidBooking();
    const done = await extendBooking(b.code, 30, { via: "qr", staff: { id: staff.id, name: staff.name } });
    if (!done.ok) throw new Error(done.error);
    const preview = await previewStaffCancel(b.code, "manager");
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.preview.extensions).toBe(done.priceChange);
    expect(preview.preview.options.find((o) => o.outcome === "back")?.refund).toBe(Math.round((b.totalPrice + done.priceChange) * 100) / 100);

    const { result } = await staffCancel(b.code, staff, { outcome: "back" });
    expect(result.ok).toBe(true);
    const receipt = (await extensionReceipt(b.id))!;
    const note = (await creditNoteOf(receipt.id))!;
    expect(note.total).toBe(done.priceChange);
    const payouts = (await getDb()
      .prepare("SELECT amount::float AS amount, via, extension_id, credit_note_id FROM counter_payouts WHERE booking_id = ? ORDER BY id")
      .all(b.id)) as { amount: number; via: string; extension_id: number | null; credit_note_id: number | null }[];
    expect(payouts).toEqual([
      expect.objectContaining({ amount: b.totalPrice, via: "cash", extension_id: null }),
      expect.objectContaining({ amount: done.priceChange, via: "qr", extension_id: receipt.extension_id, credit_note_id: note.id }),
    ]);
    // The till: the QR taken and handed back, the credit note the record of it, not a second refund.
    const till = await cashUp(venueId, today, null);
    expect(till.refunds.handed.filter((h) => h.reference === b.code && h.method === "qr").map((h) => h.amount)).toEqual([done.priceChange]);
  });

  it("by the customer: credited, and owed back at the counter on a row of its own, settled by its own method", async () => {
    const b = await paidBooking();
    const done = await extendBooking(b.code, 30, { via: "card", staff: { id: staff.id, name: staff.name } });
    if (!done.ok) throw new Error(done.error);
    expect((await cancelBooking(b.code, b.phone)).ok).toBe(true);
    const receipt = (await extensionReceipt(b.id))!;
    expect((await creditNoteOf(receipt.id))?.total).toBe(done.priceChange);
    const owed = (await counterOwed([venueId], "manager")).filter((o) => o.bookingId === b.id);
    expect(owed).toHaveLength(2);
    const forTime = owed.find((o) => o.extension)!;
    expect(forTime).toMatchObject({ amount: done.priceChange, via: "card", cause: "customer_cancelled", extension: { minutes: 30 }, byCustomer: true });
    expect(forTime.creditNote).toBeTruthy();
    // Not yet handed back: the credit note is the record, not money out of the card terminal.
    const before = await cashUp(venueId, today, null);
    expect(before.refunds.owed.filter((o) => o.reference === b.code).map((o) => o.amount).sort()).toEqual([b.totalPrice, done.priceChange].sort());

    const settled = await settleOwed(forTime.id, "back", staff);
    expect(settled.ok).toBe(true);
    const payout = (await getDb().prepare("SELECT amount::float AS amount, via FROM counter_payouts WHERE extension_id = ?").get(receipt.extension_id)) as {
      amount: number;
      via: string;
    };
    expect(payout).toEqual({ amount: done.priceChange, via: "card" });
  });

  it("by the venue (a closed day): owed back at the counter as the booking's own counter payment is", async () => {
    const b = await paidBooking();
    const done = await extendBooking(b.code, 30, { via: "cash", staff: { id: staff.id, name: staff.name } });
    if (!done.ok) throw new Error(done.error);
    expect((await venueCancel(b.code, "closure")).ok).toBe(true);
    const owed = (await counterOwed([venueId], "manager")).filter((o) => o.bookingId === b.id);
    expect(owed.find((o) => o.extension)).toMatchObject({ amount: done.priceChange, via: "cash", cause: "closure" });
    expect(owed.find((o) => !o.extension)).toMatchObject({ amount: b.totalPrice, cause: "closure" });
  });
});
