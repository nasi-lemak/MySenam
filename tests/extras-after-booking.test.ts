import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { joinReviewed, leaveReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { GET as extrasGet, POST as extrasPost } from "../src/app/api/bookings/extras/route";
import { GET as deskGet, POST as deskPost } from "../src/app/api/admin/bookings/extras/route";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { addExtras, extrasState, purchasesOn } from "../src/lib/addon-purchases";
import { attachAddons, createAddon } from "../src/lib/addons";
import { salesJournal } from "../src/lib/accounting";
import { listActivity } from "../src/lib/activity";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { counterOwed, previewStaffCancel, settleOwed, staffCancel } from "../src/lib/counter-refunds";
import { getDb } from "../src/lib/db";
import { openGame } from "../src/lib/games";
import { savePaymentSettings, settleBill } from "../src/lib/payments";
import { resetRateLimits } from "../src/lib/rate-limit";
import { venueReport } from "../src/lib/reports";
import { cancelBooking, createBooking, createCourt, createVenue, findBookingByCode } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { PAID_VIA_LABELS } from "../src/lib/types";
import { withPhone, asBooker } from "./helpers/booking-phone";

/**
 * Extras added after booking (docs/features/payments-and-credit.md#extras-added-after-booking; the team's decisions of
 * 23 November 2026): by the customer from My Booking, by a player in an open game for themselves, and by the desk at the
 * counter; within the stock left for the booking's hours; paid online where the venue takes payment online, else at the
 * counter, on a receipt of its own (`addon:<id>`); credited and given back with the booking by its rules.
 */

let venueId: number;
let onlineVenueId: number;
let courtId: number;
let onlineCourtId: number;
let racket: number;
let tube: number;
let onlineRacket: number;
let deskCookie: string;
let day = 0;
let n = 0;
const phone = () => `0188${String(++n).padStart(6, "0")}`;
const staff = { id: null as number | null, name: "Dina Desk", role: "manager" as const };

// The booker's own requests carry the booking's signed link, as My Booking sends it (S38).
const req = (method: string, url: string, body?: unknown, cookie?: string) =>
  asBooker(
    new NextRequest(`http://localhost${url}`, {
      method,
      headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${n % 250}`, ...(cookie ? { cookie } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    body,
    cookie
  );

async function booked(on = courtId, opts: { userId?: number; name?: string; ph?: string; date?: string } = {}) {
  const k = day++;
  const date = opts.date ?? addDays(todayISO(), 3 + (k % 10));
  const made = await createBooking({ courtId: on, date, hours: [opts.date ? 18 : 8 + Math.floor(k / 10)], name: opts.name ?? "Siti", phone: opts.ph ?? phone(), ...(opts.userId ? { userId: opts.userId } : {}) });
  if (!made.ok) throw new Error(made.error);
  return made.booking;
}

let billNumber = 0;
function fakeBillplz() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const id = `xa${++billNumber}`;
      return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}` });
    })
  );
}

async function player(name: string): Promise<User> {
  const made = await registerUser({ name, email: `${name.toLowerCase().replace(/\W/g, "")}${++n}@xa.my`, phone: phone(), password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user;
}

const receiptOf = async (purchaseId: number) =>
  (await getDb().prepare("SELECT number, total::float AS total, paid_via, staff_name FROM receipts WHERE kind = 'receipt' AND source = ?").get(`addon:${purchaseId}`)) as
    | { number: string; total: number; paid_via: string; staff_name: string | null }
    | undefined;
const creditOf = async (purchaseId: number) =>
  (await getDb()
    .prepare("SELECT n.total::float AS total FROM receipts r JOIN receipts n ON n.kind = 'credit_note' AND n.credits_id = r.id WHERE r.source = ?")
    .get(`addon:${purchaseId}`)) as { total: number } | undefined;

beforeAll(async () => {
  resetRateLimits();
  for (const [name, set] of [
    ["Counter Hall", (v: number, c: number) => ((venueId = v), (courtId = c))],
    ["Online Hall", (v: number, c: number) => ((onlineVenueId = v), (onlineCourtId = c))],
  ] as const) {
    const v = await createVenue({ name, area: "PJ", address: "1 Jalan", phone: "0312345678" });
    if (!v.ok) throw new Error("venue");
    const c = await createCourt({ venueId: v.venue.id, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    set(v.venue.id, c.court.id);
  }
  const r = await createAddon(venueId, { name: "Racket", kind: "rental", price: 5, stock: 2 });
  const s = await createAddon(venueId, { name: "Shuttle tube", kind: "sale", price: 12 });
  const o = await createAddon(onlineVenueId, { name: "Racket", kind: "rental", price: 6, stock: 4 });
  if (!r.ok || !s.ok || !o.ok) throw new Error("addons");
  [racket, tube, onlineRacket] = [r.value.id, s.value.id, o.value.id];
  await savePaymentSettings(onlineVenueId, { apiKey: "key-123", collectionId: "col-123", xSignatureKey: "sig-123", sandbox: true, enabled: true });
  const desk = await createAdmin({ name: "Dina Desk", email: "desk@xa.my", password: "a long enough password", role: "desk", venueId });
  if (!desk.ok) throw new Error(desk.error);
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
});

afterEach(() => vi.unstubAllGlobals());

describe("the customer, from My Booking", () => {
  it("adds extras owed at the counter at a venue that takes no payment online; the desk takes them by the method chosen, on a receipt of their own", async () => {
    const b = await booked();
    const state = await (await extrasGet(withPhone(req("GET", `/api/bookings/extras?code=${b.code}`), b.phone))).json();
    expect(state).toMatchObject({ open: true, payOnline: false, purchases: [] });
    expect(state.offered.map((a: { name: string }) => a.name).sort()).toEqual(["Racket", "Shuttle tube"]);

    const res = await extrasPost(req("POST", "/api/bookings/extras", { code: b.code, phone: b.phone, chosen: [{ addonId: racket, quantity: 1 }, { addonId: tube, quantity: 1 }] }));
    expect(res.status).toBe(200);
    const { purchase } = await res.json();
    expect(purchase).toMatchObject({ status: "owed", amount: 17, receipt: null });
    // The booking's own price and receipt stay as sold.
    expect((await findBookingByCode(b.code))!.totalPrice).toBe(b.totalPrice);
    // Paying online is refused here: the counter takes it.
    const pay = await extrasPost(req("POST", "/api/bookings/extras", { code: b.code, phone: b.phone, action: "pay", purchaseId: purchase.id }));
    expect(pay.status).toBe(409);
    expect((await pay.json()).code).toBe("XA_PAY_OFFLINE");

    // A wrong phone sees nothing.
    expect((await extrasGet(withPhone(req("GET", `/api/bookings/extras?code=${b.code}`), "0100000000"))).status).toBe(404);

    // The desk: no method preselected, so none is refused.
    const none = await deskPost(req("POST", "/api/admin/bookings/extras", { code: b.code, action: "collect", purchaseId: purchase.id }, deskCookie));
    expect(none.status).toBe(400);
    const taken = await deskPost(req("POST", "/api/admin/bookings/extras", { code: b.code, action: "collect", purchaseId: purchase.id, via: "qr" }, deskCookie));
    expect(taken.status).toBe(200);
    expect((await taken.json()).purchase).toMatchObject({ status: "paid", via: "qr" });
    expect(await receiptOf(purchase.id)).toMatchObject({ total: 17, paid_via: PAID_VIA_LABELS.qr, staff_name: "Dina Desk" });
    expect((await listActivity([venueId])).some((a) => a.action === "booking.extras_paid" && a.bookingCode === b.code)).toBe(true);
    // In the sales journal under the booking's heading, and in the period report apart from the booking figures.
    const today = todayISO();
    const journal = await salesJournal(venueId, addDays(today, -1), addDays(today, 1));
    expect(journal.some((r) => r.ref.startsWith("receipt:") && r.category === "Court hire" && r.gross === 17)).toBe(true);
    expect((await venueReport(venueId, b.date, b.date))!.extrasAdded).toEqual({ purchases: 1, collected: 17 });
  });

  it("takes off extras still owed, freeing the rental; paid ones stay", async () => {
    const b = await booked();
    const added = await addExtras(b.id, [{ addonId: racket, quantity: 2 }], { kind: "customer" });
    if (!added.ok) throw new Error(added.error);
    const removed = await extrasPost(req("POST", "/api/bookings/extras", { code: b.code, phone: b.phone, action: "remove", purchaseId: added.purchase.id }));
    expect(removed.status).toBe(200);
    expect(await purchasesOn(b.id)).toEqual([]);
    // Both rackets are free again.
    expect((await addExtras(b.id, [{ addonId: racket, quantity: 2 }], { kind: "desk", via: "cash", staff })).ok).toBe(true);
    const paid = (await purchasesOn(b.id))[0];
    expect(await extrasPost(req("POST", "/api/bookings/extras", { code: b.code, phone: b.phone, action: "remove", purchaseId: paid.id }))).toMatchObject({ status: 409 });
  });

  it("is held to the rentals left for the booking's hours, counting extras chosen at booking and added later", async () => {
    const date = addDays(todayISO(), 2);
    const first = await booked(courtId, { date });
    expect((await attachAddons(first.id, [{ addonId: racket, quantity: 1 }])).ok).toBe(true);
    const c2 = await createCourt({ venueId, name: "Court 2", sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c2.ok) throw new Error("court");
    const second = await booked(c2.court.id, { date });
    expect((await extrasState(second.id, "customer"))!.offered.find((a) => a.id === racket)!.left).toBe(1);
    const tooMany = await addExtras(second.id, [{ addonId: racket, quantity: 2 }], { kind: "customer" });
    expect(tooMany).toMatchObject({ ok: false, code: "ADDON_FEW_LEFT" });
    expect((await addExtras(second.id, [{ addonId: racket, quantity: 1 }], { kind: "customer" })).ok).toBe(true);
    // The owed one holds its racket: none left now, for anybody.
    expect(await addExtras(first.id, [{ addonId: racket, quantity: 1 }], { kind: "desk", via: "cash", staff })).toMatchObject({ ok: false, code: "ADDON_SOLD_OUT" });
    // An extra the venue does not offer here is refused.
    expect(await addExtras(second.id, [{ addonId: onlineRacket, quantity: 1 }], { kind: "customer" })).toMatchObject({ ok: false, code: "ADDON_NOT_OFFERED" });
  });

  it("pays online where the venue takes payment online, on a receipt of its own, and is owed back on its payment when the booking is cancelled", async () => {
    fakeBillplz();
    const b = await booked(onlineCourtId);
    const added = await extrasPost(req("POST", "/api/bookings/extras", { code: b.code, phone: b.phone, chosen: [{ addonId: onlineRacket, quantity: 2 }] }));
    const body = await added.json();
    expect(body.state.payOnline).toBe(true);
    const pay = await extrasPost(req("POST", "/api/bookings/extras", { code: b.code, phone: b.phone, action: "pay", purchaseId: body.purchase.id }));
    expect(pay.status).toBe(200);
    expect((await pay.json()).url).toContain("billplz");
    await settleBill({ billId: `xa${billNumber}`, paid: true, paidAt: null });
    const [p] = await purchasesOn(b.id);
    expect(p).toMatchObject({ status: "paid", via: "online" });
    expect(await receiptOf(p.id)).toMatchObject({ total: 12, paid_via: "Online (Billplz)" });

    expect((await cancelBooking(b.code, b.phone)).ok).toBe(true);
    expect(await creditOf(p.id)).toMatchObject({ total: 12 });
    const payment = (await getDb().prepare("SELECT refund_due::float AS due FROM online_payments WHERE addon_purchase_id = ?").get(p.id)) as { due: number };
    expect(payment.due).toBe(12);
  });

  it("money paid online after the counter took it is owed back, with no second receipt", async () => {
    fakeBillplz();
    const b = await booked(onlineCourtId);
    const added = await addExtras(b.id, [{ addonId: onlineRacket, quantity: 1 }], { kind: "customer" });
    if (!added.ok) throw new Error(added.error);
    await extrasPost(req("POST", "/api/bookings/extras", { code: b.code, phone: b.phone, action: "pay", purchaseId: added.purchase.id }));
    const { collectAddonPurchase } = await import("../src/lib/addon-purchases");
    expect((await collectAddonPurchase(added.purchase.id, onlineVenueId, "cash", staff)).ok).toBe(true);
    await settleBill({ billId: `xa${billNumber}`, paid: true, paidAt: null });
    const row = (await getDb().prepare("SELECT refund_due::float AS due, amount::float AS amount FROM online_payments WHERE addon_purchase_id = ?").get(added.purchase.id)) as { due: number; amount: number };
    expect(row.due).toBe(row.amount);
    expect(await receiptOf(added.purchase.id)).toMatchObject({ paid_via: "Cash" });
  });
});

describe("cancelled with the booking, by the booking's rules", () => {
  it("the customer cancelling: unpaid extras are no longer owed; counter-paid ones are credited and owed back at the counter, a row of their own", async () => {
    const b = await booked();
    const owed = await addExtras(b.id, [{ addonId: tube, quantity: 1 }], { kind: "customer" });
    const paid = await addExtras(b.id, [{ addonId: racket, quantity: 1 }], { kind: "desk", via: "cash", staff });
    if (!owed.ok || !paid.ok) throw new Error("add");
    expect((await cancelBooking(b.code, b.phone)).ok).toBe(true);
    const status = (await getDb().prepare("SELECT id, status FROM addon_purchases WHERE booking_id = ? ORDER BY id").all(b.id)) as { id: number; status: string }[];
    expect(status.map((s) => s.status)).toEqual(["cancelled", "paid"]);
    expect(await creditOf(paid.purchase.id)).toMatchObject({ total: 5 });
    const row = (await counterOwed([venueId], "manager")).find((o) => o.extras?.purchaseId === paid.purchase.id)!;
    expect(row).toMatchObject({ amount: 5, via: "cash" });
    expect(row.creditNote).toBeTruthy();
    const settled = await settleOwed(row.id, "back", staff);
    expect(settled.ok).toBe(true);
    const payout = (await getDb().prepare("SELECT amount::float AS amount, via FROM counter_payouts WHERE addon_purchase_id = ?").get(paid.purchase.id)) as { amount: number; via: string };
    expect(payout).toEqual({ amount: 5, via: "cash" });
  });

  it("staff cancelling at the desk see them in what goes back and hand them back by the method they were taken", async () => {
    const b = await booked();
    const paid = await addExtras(b.id, [{ addonId: tube, quantity: 2 }], { kind: "desk", via: "card", staff });
    if (!paid.ok) throw new Error(paid.error);
    const preview = await previewStaffCancel(b.code, "manager");
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.preview.extras).toBe(24);
    expect(preview.preview.options.find((o) => o.outcome === "back")!.refund).toBe(24);
    const { result } = await staffCancel(b.code, staff, { outcome: "back" });
    expect(result.ok).toBe(true);
    const payout = (await getDb().prepare("SELECT amount::float AS amount, via FROM counter_payouts WHERE addon_purchase_id = ?").get(paid.purchase.id)) as { amount: number; via: string };
    expect(payout).toEqual({ amount: 24, via: "card" });
    expect(await creditOf(paid.purchase.id)).toMatchObject({ total: 24 });
  });
});

describe("a player in an open game", () => {
  async function game() {
    const host = await player("Hana Host");
    const b = await booked(courtId, { userId: host.id, name: host.name, ph: host.phone });
    const made = await openGame(host.id, { bookingCode: b.code, spots: 2, level: null, share: 5, autoAccept: true });
    if (!made.ok) throw new Error(made.error);
    const p = await player("Pak Player");
    expect((await joinReviewed(p, made.game.id)).ok).toBe(true);
    const cookie = `${SESSION_COOKIE}=${(await createSession(p.id)).token}`;
    return { b, game: made.game, p, cookie };
  }

  it("adds extras for themselves, on their own receipt; the host's booking is not changed and the host does not see them", async () => {
    const { b, game: g, cookie } = await game();
    const res = await extrasPost(req("POST", "/api/bookings/extras", { gameId: g.id, chosen: [{ addonId: tube, quantity: 1 }] }, cookie));
    expect(res.status).toBe(200);
    const { purchase } = await res.json();
    expect(purchase).toMatchObject({ status: "owed", boughtBy: "player", amount: 12 });
    expect((await findBookingByCode(b.code))!.totalPrice).toBe(b.totalPrice);
    expect(await purchasesOn(b.id, "customer")).toEqual([]);
    expect((await (await extrasGet(req("GET", `/api/bookings/extras?gameId=${g.id}`, undefined, cookie))).json()).purchases).toHaveLength(1);
    // The desk takes it; the receipt is the player's.
    const taken = await deskPost(req("POST", "/api/admin/bookings/extras", { code: b.code, action: "collect", purchaseId: purchase.id, via: "cash" }, deskCookie));
    expect(taken.status).toBe(200);
    const r = (await getDb().prepare("SELECT customer_name FROM receipts WHERE source = ?").get(`addon:${purchase.id}`)) as { customer_name: string };
    expect(r.customer_name).toMatch(/^Pak Player/);
    // Signed out, or not in the game: nothing.
    expect((await extrasGet(req("GET", `/api/bookings/extras?gameId=${g.id}`))).status).toBe(401);
  });

  it("leaving the game before it starts gives their extras back in full; unpaid ones are no longer owed", async () => {
    const { b, game: g, p } = await game();
    const owed = await addExtras(b.id, [{ addonId: tube, quantity: 1 }], { kind: "player", userId: p.id });
    const paid = await addExtras(b.id, [{ addonId: racket, quantity: 1 }], { kind: "player", userId: p.id });
    if (!owed.ok || !paid.ok) throw new Error("add");
    const { collectAddonPurchase } = await import("../src/lib/addon-purchases");
    expect((await collectAddonPurchase(paid.purchase.id, venueId, "transfer", staff)).ok).toBe(true);
    expect((await leaveReviewed(p.id, g.id)).ok).toBe(true);
    const status = (await getDb().prepare("SELECT status FROM addon_purchases WHERE booking_id = ? ORDER BY id").all(b.id)) as { status: string }[];
    expect(status.map((s) => s.status)).toEqual(["cancelled", "given_back"]);
    expect(await creditOf(paid.purchase.id)).toMatchObject({ total: 5 });
    expect((await counterOwed([venueId], "manager")).find((o) => o.extras?.purchaseId === paid.purchase.id)).toMatchObject({ amount: 5, via: "transfer", cause: "place_withdrawn" });
    // No longer in the game: refused.
    expect(await addExtras(b.id, [{ addonId: tube, quantity: 1 }], { kind: "player", userId: p.id })).toMatchObject({ ok: false, code: "XA_NOT_IN_GAME" });
  });
});

describe("the desk at the counter", () => {
  it("adds extras to any booking, taken at once by the method chosen (none preselected), logged", async () => {
    const b = await booked();
    const state = await (await deskGet(req("GET", `/api/admin/bookings/extras?code=${b.code}`, undefined, deskCookie))).json();
    expect(state.offered).toHaveLength(2);
    const refused = await deskPost(req("POST", "/api/admin/bookings/extras", { code: b.code, chosen: [{ addonId: tube, quantity: 1 }] }, deskCookie));
    expect(refused.status).toBe(400);
    expect((await refused.json()).code).toBe("XA_METHOD");
    const res = await deskPost(req("POST", "/api/admin/bookings/extras", { code: b.code, chosen: [{ addonId: tube, quantity: 1 }], via: "transfer" }, deskCookie));
    expect(res.status).toBe(200);
    const { purchase } = await res.json();
    expect(purchase).toMatchObject({ status: "paid", via: "transfer", boughtBy: "desk" });
    expect(await receiptOf(purchase.id)).toMatchObject({ total: 12, paid_via: "Bank transfer" });
    expect((await listActivity([venueId])).some((a) => a.action === "booking.extras_added" && a.bookingCode === b.code)).toBe(true);
    // The customer sees it on My Booking with its receipt.
    expect((await purchasesOn(b.id, "customer"))[0].receiptUrl).toMatch(/^\/receipt\//);
  });
});
