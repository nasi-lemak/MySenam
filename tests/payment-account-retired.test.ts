import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as callback } from "../src/app/api/payments/[provider]/callback/route";
import { xSignature } from "../src/lib/billplz";
import { getDb } from "../src/lib/db";
import { forgetRetiredPaymentAccounts, removePaymentSettings, savePaymentSettings, startBookingPayment } from "../src/lib/payments";
import { createBooking, getBookingById, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * M32: a page opened before the venue replaced its keys, connected another gateway or removed its account was paid in
 * the venue's own gateway account. It is checked with the keys it was opened with, kept seven days, and recorded; a
 * venue that says the old keys may have leaked keeps none, so nothing signed with them is believed.
 */

let venueId: number;
let courtId: number;
let n = 0;
let bills = 0;

function fakeBillplz() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const id = `ret${++bills}`;
      return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
    })
  );
}

const connect = (key: string, extra: Record<string, unknown> = {}) =>
  savePaymentSettings(venueId, { apiKey: "api-key-retired", collectionId: "colret", xSignatureKey: key, sandbox: true, enabled: true, ...extra });

/** A booking with a payment page opened under the account as it stands, both dated an hour back. */
async function pageOpened(): Promise<{ bookingId: number; billId: string }> {
  fakeBillplz();
  n++;
  const phone = `01350${String(n).padStart(5, "0")}`;
  const made = await createBooking({ courtId, date: addDays(todayISO(), 4 + (n % 6)), hours: [7 + n], name: `Payer ${n}`, phone });
  if (!made.ok) throw new Error("booking");
  expect(await startBookingPayment({ codes: [made.booking.code], phone })).toMatchObject({ ok: true });
  const billId = `ret${bills}`;
  // The account was saved, and the page opened, before what the test does next.
  await getDb().prepare("UPDATE venue_payment_accounts SET updated_at = datetime('now', '-2 hours') WHERE venue_id = ?").run(venueId);
  await getDb().prepare("UPDATE online_payments SET created_at = datetime('now', '-1 hours') WHERE bill_id = ?").run(billId);
  return { bookingId: made.booking.id, billId };
}

/** Billplz's callback for a paid bill, signed with `key`. */
async function paidCallback(billId: string, key: string): Promise<number> {
  const sen = String(Math.round(((await getDb().prepare("SELECT amount::float AS amount FROM online_payments WHERE bill_id = ?").get(billId)) as { amount: number }).amount * 100));
  const fields: Record<string, string> = { id: billId, collection_id: "colret", paid: "true", amount: sen, paid_amount: sen, paid_at: new Date().toISOString(), state: "paid" };
  fields.x_signature = xSignature(fields, key);
  const res = await callback(
    new NextRequest("http://localhost/api/payments/billplz/callback", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    }),
    { params: Promise.resolve({ provider: "billplz" }) }
  );
  return res.status;
}

const paid = async (bookingId: number) => (await getBookingById(bookingId))?.paymentStatus;
const retiredRows = async () =>
  Number(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM retired_payment_accounts WHERE venue_id = ?").get(venueId)) as { n: number }).n);

beforeAll(async () => {
  const venue = (await listVenues())[0];
  venueId = venue.id;
  courtId = venue.courts[0].id;
});

afterEach(async () => {
  vi.unstubAllGlobals();
  // Each case starts from no account, and none kept.
  await removePaymentSettings(venueId, { revoke: true });
});

describe("a payment page opened before the venue changed its payment account", () => {
  it("is recorded when paid after the venue replaced its keys, checked with the keys it was opened with", async () => {
    expect((await connect("S-old-1")).ok).toBe(true);
    const page = await pageOpened();
    expect((await connect("S-new-1")).ok).toBe(true);
    expect(await retiredRows()).toBe(1);
    // Signed with the new key, a page opened with the old one is not believed; with the old one, it is.
    expect(await paidCallback(page.billId, "S-new-1")).toBe(400);
    expect(await paid(page.bookingId)).toBe("unpaid");
    expect(await paidCallback(page.billId, "S-old-1")).toBe(200);
    expect(await paid(page.bookingId)).toBe("paid");
    // A page opened since is checked with the new keys only.
    const later = await pageOpened();
    expect(await paidCallback(later.billId, "S-old-1")).toBe(400);
    expect(await paidCallback(later.billId, "S-new-1")).toBe(200);
    expect(await paid(later.bookingId)).toBe("paid");
  });

  it("is recorded when paid after the venue removed its account", async () => {
    expect((await connect("S-old-2")).ok).toBe(true);
    const page = await pageOpened();
    await removePaymentSettings(venueId);
    expect(await paidCallback(page.billId, "S-old-2")).toBe(200);
    expect(await paid(page.bookingId)).toBe("paid");
  });

  it("is not believed once the venue says the old keys may have leaked", async () => {
    expect((await connect("S-old-3")).ok).toBe(true);
    const replaced = await pageOpened();
    expect((await connect("S-new-3", { revokeOld: true })).ok).toBe(true);
    expect(await retiredRows()).toBe(0);
    expect(await paidCallback(replaced.billId, "S-old-3")).toBe(400);
    expect(await paid(replaced.bookingId)).toBe("unpaid");

    const removed = await pageOpened();
    await removePaymentSettings(venueId, { revoke: true });
    expect(await retiredRows()).toBe(0);
    expect(await paidCallback(removed.billId, "S-new-3")).toBe(400);
    expect(await paid(removed.bookingId)).toBe("unpaid");
  });

  it("keeps the old keys seven days at most, and none when nothing about the account changed", async () => {
    expect((await connect("S-old-4")).ok).toBe(true);
    // Turning online payment off and on keeps the same keys: nothing to retire.
    expect((await connect("", { enabled: false })).ok).toBe(true);
    expect((await connect("", { enabled: true })).ok).toBe(true);
    expect(await retiredRows()).toBe(0);
    const page = await pageOpened();
    expect((await connect("S-new-4")).ok).toBe(true);
    const kept = (await getDb()
      .prepare("SELECT EXTRACT(EPOCH FROM (keep_until::timestamp - retired_at::timestamp))::int AS kept FROM retired_payment_accounts WHERE venue_id = ?")
      .get(venueId)) as { kept: number };
    expect(Number(kept.kept)).toBe(7 * 24 * 60 * 60);
    // Past its days, it is no longer used and the scheduler deletes it, keys and all.
    await getDb().prepare("UPDATE retired_payment_accounts SET keep_until = datetime('now', '-1 minutes')").run();
    expect(await paidCallback(page.billId, "S-old-4")).toBe(400);
    expect(await forgetRetiredPaymentAccounts()).toBe(1);
    expect(await retiredRows()).toBe(0);
  });
});
