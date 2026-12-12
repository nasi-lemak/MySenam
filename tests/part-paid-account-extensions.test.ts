import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { GET as extendGet, POST as extendPost } from "../src/app/api/admin/bookings/extend/route";
import { listActivity } from "../src/lib/activity";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { accountById, chargeToAccount, closeAccount, issueInvoice, saveAccount } from "../src/lib/accounts";
import { updatePolicy } from "../src/lib/booking-policy";
import { cashUp } from "../src/lib/cash-up";
import { setCourtLights } from "../src/lib/court-pricing";
import { setCourtRates } from "../src/lib/dated-changes";
import { getDb } from "../src/lib/db";
import { bookingSale } from "../src/lib/documents";
import { resetRateLimits } from "../src/lib/rate-limit";
import { receiptLineText } from "../src/lib/receipts";
import { venueReport } from "../src/lib/reports";
import { createResources } from "../src/lib/resources";
import { createBooking, createVenue, extendBooking, findBookingByCode, getCourt, setPaymentStatus, venueHours } from "../src/lib/store";
import { translator } from "../src/lib/i18n";
import { addDays, todayISO } from "../src/lib/time";
import type { Court } from "../src/lib/types";

/**
 * More time on a part-paid or account booking at the desk, and lights in time added to a paid one (the owner's brief of
 * 12 December 2026, items 6 and 8; docs/features/venue-operations.md#more-time-on-a-booking). Part-paid: what was paid,
 * its receipts and the cash-up stay as they are, the time added goes on what is still to pay, nothing taken until staff
 * mark it paid. On an account: added to the booking, so it goes on the account's next invoice once; refused, with the
 * reason, once invoiced, closed, past its limit, or for the counter. Staff see the breakdown before they confirm. Two
 * extensions at once add their time and price consistently. Time added is priced by the rules in force on the booking's
 * date as set when it is added (a dated change included); the booking keeps what it was sold at.
 */

let venueId: number;
let court: Court;
let spare: Court;
let deskCookie: string;
let today: string;
const staff = { id: 0, name: "Dina Desk" };
const SIX = 18 * 60;
const SEVEN = 19 * 60;
let day = 2;
let n = 0;
const phone = () => `0179${String(++n).padStart(6, "0")}`;

const req = (method: string, url: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.29", cookie: deskCookie },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

/** A booking 18:00–19:00 (RM30, peak) on a day of its own, unpaid. */
async function booking(on: Court = court) {
  const date = addDays(todayISO(), day++);
  const made = await createBooking({ courtId: on.id, date, start: SIX, end: SIX + 60, name: "Part Player", phone: phone() });
  if (!made.ok) throw new Error(made.error);
  return (await findBookingByCode(made.booking.code))!;
}

const count = async (sql: string, ...args: unknown[]) => Number(((await getDb().prepare(sql).get(...args)) as { n: number | string }).n);
const lightsFee = async (id: number) => Number(((await getDb().prepare("SELECT lights_fee FROM bookings WHERE id = ?").get(id)) as { lights_fee: number | string }).lights_fee);

/** The till as the cash-up sees it today: each method's figures. */
const till = async () => JSON.stringify((await cashUp(venueId, today, null)).byMethod);

beforeAll(async () => {
  const v = await createVenue({ name: "Lanjut Arena", area: "Cheras", address: "4 Jalan Lanjut", phone: "0312340199", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  const made = await createResources({ venueId, sport: "badminton", count: 2, offPeakRate: 30, peakRate: 30 });
  if (!made.ok) throw new Error(made.error);
  // Lights at RM10 an hour from 19:00: thirty minutes more from 19:00 is RM15 of court and RM5 of lights.
  expect((await setCourtLights(made.courts[0].id, { perHour: 10, fromMin: SEVEN })).ok).toBe(true);
  court = (await getCourt(made.courts[0].id))!;
  spare = (await getCourt(made.courts[1].id))!;
  expect((await updatePolicy({ venue: venueId, sport: "badminton" }, { startEvery: 30, lengthStep: 30, minLength: 60, maxLength: 180 })).ok).toBe(true);
  const d = await createAdmin({ name: "Dina Desk", email: "desk@lanjut.test", password: "a long enough password", venueId, role: "desk" });
  if (!d.ok) throw new Error("admin");
  staff.id = d.admin.id;
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(d.admin.id)).token}`;
  today = todayISO((await venueHours(venueId)).zone);
});

afterEach(async () => {
  vi.useRealTimers();
  await resetRateLimits();
});

describe("a part-paid booking", () => {
  it("shows the breakdown, adds the time to what is still to pay, and leaves the deposit, receipts and cash-up as they are until it is paid", async () => {
    const b = await booking();
    // A deposit of RM10 paid online to hold it (lib/holds.ts), on its own receipt.
    await getDb().prepare("UPDATE bookings SET shares_paid = 10, deposit_paid = 10 WHERE id = ?").run(b.id);
    const receiptsBefore = await count("SELECT COUNT(*) AS n FROM receipts WHERE venue_id = ?", venueId);
    const tillBefore = await till();

    const preview = await extendBooking(b.code, 30, { preview: true });
    expect(preview).toMatchObject({
      ok: true,
      preview: true,
      paid: false,
      priceChange: 20,
      until: SEVEN + 30,
      breakdown: { arrangement: "partPaid", originalTotal: 30, paid: 10, deposit: 10, added: 20, lights: 5, revisedTotal: 50, outstanding: 40, paidVia: null },
    });
    expect((await findBookingByCode(b.code))!).toMatchObject({ endMin: SEVEN, totalPrice: 30 });

    const done = await extendBooking(b.code, 30, { staff });
    expect(done).toMatchObject({ ok: true, preview: false, paid: false, priceChange: 20, breakdown: { outstanding: 40 } });
    const now = (await findBookingByCode(b.code))!;
    // The time and its price on the booking; what was paid exactly as it was.
    expect(now).toMatchObject({ endMin: SEVEN + 30, totalPrice: 50, sharesPaid: 10, depositPaid: 10, paymentStatus: "unpaid" });
    expect(await lightsFee(b.id)).toBe(5);
    // No sale of its own, no receipt, nothing in the till: nothing was taken.
    expect(await count("SELECT COUNT(*) AS n FROM booking_extensions WHERE booking_id = ?", b.id)).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM receipts WHERE venue_id = ?", venueId)).toBe(receiptsBefore);
    expect(await till()).toBe(tillBefore);

    // Paid at the counter: the rest, the time added included, and the receipt shows the whole time and its lights.
    expect((await setPaymentStatus(b.code, true, "cash", "desk", { id: staff.id, name: staff.name })).ok).toBe(true);
    const cash = (await cashUp(venueId, today, null)).byMethod.find((m) => m.method === "cash");
    const cashBefore = (JSON.parse(tillBefore) as { method: string; taken: number }[]).find((m) => m.method === "cash")?.taken ?? 0;
    expect(Math.round(((cash?.taken ?? 0) - cashBefore) * 100) / 100).toBe(40);
    const sale = (await bookingSale(b.id))!;
    expect(sale.total).toBe(40);
    expect(sale.lines[0].slot).toMatchObject({ startMin: SIX, endMin: SEVEN + 30 });
    expect(sale.lines.find((l) => l.lights)).toMatchObject({ amount: 5 });
    expect(sale.lines.find((l) => l.description.startsWith("Deposit"))).toMatchObject({ amount: -10 });
  });

  it("paid towards by other players' shares: the route says so, takes the rest only by the method pressed, and logs the breakdown", async () => {
    const b = await booking();
    await getDb().prepare("UPDATE bookings SET shares_paid = 8 WHERE id = ?").run(b.id);
    const preview = await extendGet(req("GET", `/api/admin/bookings/extend?code=${b.code}&minutes=30`));
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ paid: false, breakdown: { arrangement: "partPaid", paid: 8, deposit: 0, revisedTotal: 50, outstanding: 42 } });

    const res = await extendPost(req("POST", "/api/admin/bookings/extend", { code: b.code, minutes: 30, via: "card" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ booking: { paymentStatus: "paid", paidVia: "card", totalPrice: 50 }, priceChange: 20, breakdown: { outstanding: 42 } });
    expect((await findBookingByCode(b.code))!.sharesPaid).toBe(8);
    const log = await listActivity([venueId], { bookingCode: b.code });
    expect(log.find((e) => e.action === "booking.extended")?.detail).toBe("30 minutes more, until 7:30 PM, RM20 more (lights RM5), part-paid: RM30 → RM50, RM8 paid, RM42 still to pay");
    expect(log.find((e) => e.action === "payment.paid")).toBeTruthy();
  });

  it("is still refused while held for a payment online, with the reason", async () => {
    const b = await booking();
    await getDb().prepare("UPDATE bookings SET shares_paid = 5, hold_until = ? WHERE id = ?").run(new Date(Date.now() + 15 * 60_000).toISOString(), b.id);
    expect(await extendBooking(b.code, 30)).toMatchObject({ ok: false, code: "EXTEND_SETTLED" });
    expect((await findBookingByCode(b.code))!).toMatchObject({ endMin: SEVEN, totalPrice: 30 });
  });
});

describe("a booking on a company or school account", () => {
  async function onAccount(limit: number | null = null) {
    const a = await saveAccount(venueId, { name: `Sekolah ${++n}`, email: `pe${n}@school.test`, creditLimit: limit });
    if (!a.ok) throw new Error(a.error);
    const b = await booking();
    expect((await chargeToAccount(venueId, a.account.id, [b.id])).ok).toBe(true);
    return { account: a.account, b };
  }

  it("goes on the account's next invoice with the booking, invoiced once, never taken at the counter", async () => {
    const { account, b } = await onAccount();
    const preview = await extendBooking(b.code, 30, { preview: true });
    expect(preview).toMatchObject({ ok: true, breakdown: { arrangement: "account", account: account.name, originalTotal: 30, paid: 0, added: 20, revisedTotal: 50, outstanding: 50 } });
    expect(await extendBooking(b.code, 30, { via: "cash" })).toMatchObject({ ok: false, code: "EXTEND_ACCOUNT_COUNTER" });
    expect((await findBookingByCode(b.code))!.endMin).toBe(SEVEN);

    const res = await extendPost(req("POST", "/api/admin/bookings/extend", { code: b.code, minutes: 30 }));
    expect(res.status).toBe(200);
    expect((await findBookingByCode(b.code))!).toMatchObject({ endMin: SEVEN + 30, totalPrice: 50, paymentStatus: "unpaid", accountId: account.id });
    expect((await accountById(account.id))!.uninvoiced).toBe(50);
    const log = await listActivity([venueId], { bookingCode: b.code });
    expect(log.find((e) => e.action === "booking.extended")?.detail).toContain(`on ${account.name}'s next invoice (RM30 → RM50)`);

    // The month is invoiced once the session is played: the booking with its time added, once.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${addDays(b.date, 1)}T04:00:00Z`));
    const invoice = await issueInvoice(account.id, b.date.slice(0, 7), { email: false });
    expect(invoice).toMatchObject({ total: 50 });
    expect(Number(((await getDb().prepare("SELECT invoiced_amount FROM bookings WHERE id = ?").get(b.id)) as { invoiced_amount: string }).invoiced_amount)).toBe(50);
    expect(await issueInvoice(account.id, b.date.slice(0, 7), { email: false })).toBeNull();
    expect((await accountById(account.id))!).toMatchObject({ uninvoiced: 0, owing: 50 });
  });

  it("is refused, saying why, once on an invoice, on a closed account, or past the account's limit", async () => {
    const invoiced = await onAccount();
    const inv = (await getDb()
      .prepare(
        `INSERT INTO account_invoices (account_id, venue_id, period, issued_on, due_on, total, tax_amount, token)
         VALUES (?, ?, ?, ?, ?, 30, 0, 'tok-${n}') RETURNING id`
      )
      .get(invoiced.account.id, venueId, today.slice(0, 7), today, addDays(today, 30))) as { id: number };
    await getDb().prepare("UPDATE bookings SET account_invoice_id = ?, invoiced_amount = 30 WHERE id = ?").run(inv.id, invoiced.b.id);
    expect(await extendBooking(invoiced.b.code, 30)).toMatchObject({ ok: false, code: "EXTEND_ACCOUNT_INVOICED", vars: { name: invoiced.account.name } });
    expect(await extendBooking(invoiced.b.code, 30, { preview: true })).toMatchObject({ ok: false, code: "EXTEND_ACCOUNT_INVOICED" });

    const closed = await onAccount();
    expect(await closeAccount(venueId, closed.account.id)).toBe(true);
    expect(await extendBooking(closed.b.code, 30)).toMatchObject({ ok: false, code: "EXTEND_ACCOUNT_CLOSED" });

    // A limit of RM60 with RM30 on it: thirty minutes more (RM20) fits, an hour more (RM40, lights included) does not.
    const limited = await onAccount(60);
    expect(await extendBooking(limited.b.code, 60)).toMatchObject({ ok: false, code: "EXTEND_ACCOUNT_LIMIT", vars: { name: limited.account.name } });
    expect(await extendBooking(limited.b.code, 30)).toMatchObject({ ok: true, priceChange: 20 });

    for (const x of [invoiced, closed]) expect((await findBookingByCode(x.b.code))!).toMatchObject({ endMin: SEVEN, totalPrice: 30 });
  });
});

describe("two extensions of the same booking at once", () => {
  it("part-paid: the time and the price added agree, whichever way they meet", async () => {
    const b = await booking();
    await getDb().prepare("UPDATE bookings SET shares_paid = 10, deposit_paid = 10 WHERE id = ?").run(b.id);
    const results = await Promise.all([extendBooking(b.code, 30, { staff }), extendBooking(b.code, 30, { staff })]);
    const ok = results.filter((r) => r.ok);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    for (const r of results) if (!r.ok) expect(["RESCHEDULE_CHANGED", "EXTEND_TAKEN"]).toContain(r.code);
    const now = (await findBookingByCode(b.code))!;
    // Each thirty minutes from 19:00 is RM20 (RM15 of court, RM5 of lights): never the time once and the price twice.
    expect(now.endMin).toBe(SEVEN + 30 * ok.length);
    expect(now.totalPrice).toBe(30 + 20 * ok.length);
    expect(await lightsFee(b.id)).toBe(5 * ok.length);
    expect(now.sharesPaid).toBe(10);
  });

  it("paid: one receipt per extension that went through, each for what it added", async () => {
    const b = await booking();
    expect((await setPaymentStatus(b.code, true, "cash", "manager", null)).ok).toBe(true);
    const results = await Promise.all([extendBooking(b.code, 30, { via: "qr", staff }), extendBooking(b.code, 30, { via: "qr", staff })]);
    const ok = results.filter((r) => r.ok);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const rows = (await getDb()
      .prepare(
        `SELECT e.minutes, e.amount::float AS amount, r.total::float AS total FROM booking_extensions e
           JOIN receipts r ON r.kind = 'receipt' AND r.source = 'booking-extension:' || e.id WHERE e.booking_id = ? ORDER BY e.id`
      )
      .all(b.id)) as { minutes: number; amount: number; total: number }[];
    expect(rows).toHaveLength(ok.length);
    for (const r of rows) expect(r.total).toBe(r.amount);
    expect((await findBookingByCode(b.code))!).toMatchObject({ endMin: SEVEN + 30 * ok.length, totalPrice: 30 });
  });
});

describe("lights in time added to a paid booking", () => {
  it("are a line of their own on its receipt, in the breakdown and in the period report's lights", async () => {
    const b = await booking();
    expect((await setPaymentStatus(b.code, true, "card", "manager", null)).ok).toBe(true);
    const preview = await extendGet(req("GET", `/api/admin/bookings/extend?code=${b.code}&minutes=30`));
    expect(await preview.json()).toMatchObject({
      paid: true,
      breakdown: { arrangement: "paid", originalTotal: 30, paid: 30, paidVia: "card", added: 20, lights: 5, revisedTotal: 50, outstanding: 20 },
    });
    const done = await extendBooking(b.code, 30, { via: "qr", staff });
    if (!done.ok) throw new Error(done.error);
    const receipt = (await getDb()
      .prepare(
        `SELECT r.lines, r.total::float AS total, e.lights_fee::float AS lights, e.lights_from_min FROM booking_extensions e
           JOIN receipts r ON r.kind = 'receipt' AND r.source = 'booking-extension:' || e.id WHERE e.booking_id = ?`
      )
      .get(b.id)) as { lines: string; total: number; lights: number; lights_from_min: number };
    expect(receipt).toMatchObject({ total: 20, lights: 5, lights_from_min: SEVEN });
    const lines = JSON.parse(receipt.lines) as { description: string; amount: number; lights?: { fromMin: number } }[];
    expect(lines.map((l) => l.amount)).toEqual([15, 5]);
    expect(lines[1]).toMatchObject({ lights: { fromMin: SEVEN } });
    expect(receiptLineText(translator("en"), lines[1])).toBe("Lights from 7:00 PM");
    // The booking's own lights as sold (none before 19:00), and the extension's.
    expect(await lightsFee(b.id)).toBe(0);
    expect((await venueReport(venueId, b.date, b.date))!.lights).toEqual({ bookings: 1, amount: 5 });
  });
});

describe("time added after a change of prices from a date", () => {
  it("is priced by the rules in force on the booking's date when it is added; the booking keeps what it was sold at", async () => {
    const b = await booking(spare);
    expect(b.totalPrice).toBe(30);
    // From the booking's date: peak RM40, and lights RM12 an hour from 19:00 on this court.
    const set = await setCourtRates(spare, { from: b.date, offPeakRate: 30, peakRate: 40, peakLights: { ownPeak: null, lights: { perHour: 12, fromMin: SEVEN } } });
    expect(set.ok).toBe(true);
    expect((await findBookingByCode(b.code))!.totalPrice).toBe(30);
    const done = await extendBooking(b.code, 30, { staff });
    // 19:00–19:30 at the new peak rate (RM20) and lights (RM6); the hour sold stays at RM30.
    expect(done).toMatchObject({ ok: true, priceChange: 26, breakdown: { originalTotal: 30, added: 26, lights: 6, revisedTotal: 56 } });
    expect((await findBookingByCode(b.code))!.totalPrice).toBe(56);
    expect(await lightsFee(b.id)).toBe(6);
  });
});
