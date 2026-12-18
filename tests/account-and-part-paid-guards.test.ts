import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { chargeToAccount, invoiceById, issueInvoice, saveAccount, takeOffAccount } from "../src/lib/accounts";
import { getDb } from "../src/lib/db";
import { setHoldPolicy } from "../src/lib/holds";
import { savePaymentSettings, settleBill, startBookingPayment } from "../src/lib/payments";
import { createBooking, createCourt, createVenue, findBooking, issuePass, payBookingWithPasses, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { POST as book } from "../src/app/api/bookings/route";

/**
 * Found reviewing counter and online payments together (commercial-readiness audit, CR1 and CR2):
 * - a booking on a company account is paid by the account's invoice, so it is never also paid online, at the counter,
 *   with a pass or as a week of a series (the invoice still asked for it: the venue took the hour twice);
 * - a booking part paid already (a deposit or shares, online) is not paid with a pass or credit, which pay the whole
 *   price (the deposit was kept and the pass charged for all of it).
 */

let venueId: number;
let courtId: number;
let accountId: number;
let n = 0;
const date = addDays(todayISO(), 3);

function fakeBillplz() {
  vi.stubGlobal("fetch", vi.fn(async () => {
    const id = `guardbill${++n}`;
    return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
  }));
}

beforeAll(async () => {
  const made = await createVenue({ name: "Guard Hall", area: "PJ", address: "x", phone: "0300000019" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const court = await createCourt({ venueId, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
  if (!court.ok) throw new Error("court");
  courtId = court.court.id;
  const saved = await savePaymentSettings(venueId, { apiKey: "api-key-1234", collectionId: "col123", xSignatureKey: "S-key", sandbox: true, enabled: true });
  if (!saved.ok) throw new Error(saved.error);
  const a = await saveAccount(venueId, { name: "SK Taman Klang", email: "bursar@sk.edu.my" });
  if (!a.ok) throw new Error(a.error);
  accountId = a.account.id;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function pass(phone: string) {
  const made = await issuePass({ venueId, name: "10 entries", entries: 10, price: 150, holderName: "Aina", holderPhone: phone, expiresOn: addDays(todayISO(), 60), adminId: null });
  const code = (made as { pass?: { code: string }; code?: string }).pass?.code ?? (made as { code?: string }).code;
  if (!code) throw new Error(JSON.stringify(made));
  return code;
}

describe("a booking on a company account", () => {
  it("is paid only by the account's invoice: refused online, at the counter and with a pass, and the invoice is unchanged", async () => {
    const phone = "0129990001";
    const a = await createBooking({ courtId, date, hours: [8], name: "Cikgu Rahim", phone });
    const b = await createBooking({ courtId, date, hours: [9], name: "Cikgu Rahim", phone });
    if (!a.ok || !b.ok) throw new Error("book");
    expect((await chargeToAccount(venueId, accountId, [a.booking.id, b.booking.id])).ok).toBe(true);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${date}T07:00:00+08:00`));
    const invoice = (await issueInvoice(accountId, date.slice(0, 7), { email: false }))!;
    vi.useRealTimers();
    expect(invoice).toMatchObject({ total: 40, due: 40 });

    fakeBillplz();
    expect(await startBookingPayment({ codes: [a.booking.code], phone })).toMatchObject({ ok: false, code: "BOOKING_ON_ACCOUNT", status: 409 });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS c FROM online_payments").get() as { c: number }).c).toBe(0);
    expect(await setPaymentStatus(b.booking.code, true, "cash", "desk", null, venueId)).toMatchObject({ ok: false, code: "BOOKING_ON_ACCOUNT" });
    expect(await payBookingWithPasses(b.booking.id, [await pass(phone)])).toMatchObject({ ok: false, code: "BOOKING_ON_ACCOUNT" });

    for (const code of [a.booking.code, b.booking.code]) expect(await findBooking(code, phone)).toMatchObject({ paymentStatus: "unpaid" });
    expect((await invoiceById(invoice.id))!).toMatchObject({ total: 40, due: 40 });
  });

  it("can still be paid at the counter once taken off the account, before it is invoiced", async () => {
    const phone = "0129990002";
    const c = await createBooking({ courtId, date, hours: [11], name: "Cikgu Lim", phone });
    if (!c.ok) throw new Error("book");
    expect((await chargeToAccount(venueId, accountId, [c.booking.id])).ok).toBe(true);
    expect(await setPaymentStatus(c.booking.code, true, "cash", "desk", null, venueId)).toMatchObject({ ok: false, code: "BOOKING_ON_ACCOUNT" });
    expect(await takeOffAccount(venueId, c.booking.id)).toBe(true);
    expect(await setPaymentStatus(c.booking.code, true, "cash", "desk", null, venueId)).toMatchObject({ ok: true });
  });
});

describe("a booking with a deposit paid online", () => {
  it("is not paid with a pass, which would pay the whole price: the counter takes the rest", async () => {
    expect(await setHoldPolicy(venueId, { on: true, depositPercent: 30 })).toMatchObject({ ok: true });
    const phone = "0192220001";
    const made = await (await book(new NextRequest("http://localhost/api/bookings", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ courtId, date, name: "Aina", email: "aina@example.my", hours: [14], phone }),
    }))).json();
    fakeBillplz();
    expect(await startBookingPayment({ codes: [made.booking.code], phone, deposit: true })).toMatchObject({ ok: true, amount: 6 });
    const bill = (await getDb().prepare("SELECT bill_id FROM online_payments ORDER BY id DESC LIMIT 1").get()) as { bill_id: string };
    await settleBill({ billId: bill.bill_id, paid: true, paidAt: null });
    const before = (await findBooking(made.booking.code, phone))!;
    expect(before).toMatchObject({ paymentStatus: "unpaid", depositPaid: 6, sharesPaid: 6 });

    const code = await pass(phone);
    expect(await payBookingWithPasses(before.id, [code])).toMatchObject({ ok: false, code: "BOOKING_PART_PAID" });
    expect(await findBooking(made.booking.code, phone)).toMatchObject({ paymentStatus: "unpaid", depositPaid: 6 });
    const spent = (await getDb().prepare("SELECT COUNT(*)::int AS c FROM pass_entries WHERE booking_id = ?").get(before.id)) as { c: number };
    expect(spent.c).toBe(0);

    // CR3: the desk's screen still said RM20 when the deposit landed; the tick says what it showed and is refused,
    // then taken for what is due now.
    expect(await setPaymentStatus(made.booking.code, true, "cash", "desk", null, venueId, 2000)).toMatchObject({ ok: false, code: "COUNTER_AMOUNT_CHANGED" });
    expect(await findBooking(made.booking.code, phone)).toMatchObject({ paymentStatus: "unpaid" });
    expect(await setPaymentStatus(made.booking.code, true, "cash", "desk", null, venueId, 1400)).toMatchObject({ ok: true });
    expect(await findBooking(made.booking.code, phone)).toMatchObject({ paymentStatus: "paid", paidVia: "cash", depositPaid: 6 });
  });
});
